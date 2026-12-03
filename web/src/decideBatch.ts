// Lot de la file « À décider » (#41, ADR-0038, D185, D190) : récapitulatif relu, puis envoi en série par les routes
// existantes, une fois par run, jamais deux en vol. Aucune route nouvelle ; une erreur n'arrête pas le lot.

import { ApiError } from './api.ts';
import type { RunDetail } from './api.ts';
import type { BatchApi, DecideItem } from './decideApi.ts';
import { gestureTargets } from './decideModel.ts';
import type { Gesture } from './decideModel.ts';

export interface BatchStep {
  item: DecideItem;
  gesture: Gesture;
  /** Autorisation d'une proposition : numéros accordés. */
  allow?: number[];
  /** Autorisation d'une proposition : empreinte lue au récapitulatif (ADR-0015). */
  expect?: string;
  /** Collecte classée (#77) : empreinte des pièces et ids des pièces à écarter, lus au récapitulatif. */
  pieces?: { fingerprint: string; ids: string[] };
}

export type BatchOutcome = 'started' | 'done' | 'refused' | 'classified' | 'discarded' | 'validated' | 'error' | 'not-launched';

export interface SkippedItem {
  id: string;
  reason: 'unreadable' | 'nothing-grantable' | 'nothing-to-decide';
}

export interface BatchLine {
  /** Run affiché de la ligne. */
  runId: string;
  outcome: BatchOutcome;
  /** Suite lancée par une autorisation. */
  childRunId?: string;
  /** Raison d'une erreur, telle que le serveur la donne (`not-launched` : celle du 429 pour la ligne en cause). */
  message?: string;
}

/** Serveur MCP d'un nom d'outil `mcp__<serveur>__<outil>` ; `autre` sinon. */
function serverOf(tool: string): string {
  const m = /^mcp__(.+?)__/.exec(tool);
  return m?.[1] ?? 'autre';
}

/**
 * Récapitulatif (D190) : relit le détail de chaque proposition à autoriser (`fetchRun`) pour en tirer `allow` (tous les
 * accordables) et `expect` (l'empreinte lue). `tools` : noms complets accordés, par serveur MCP. `unopened` : propositions
 * du lot dont l'aperçu n'est pas dans `opened` (ids de run). `outside` : éléments cochés que ce geste ne touche pas
 * ; `skipped` : propositions écartées avec leur raison (relecture impossible, plus rien d'accordable) ; elles ne partent pas.
 */
export async function planBatch(
  items: readonly DecideItem[],
  gesture: Gesture,
  fetchRun: (id: string) => Promise<RunDetail>,
  opened: ReadonlySet<string> = new Set(),
): Promise<{ steps: BatchStep[]; tools: Map<string, string[]>; unopened: number; outside: DecideItem[]; skipped: SkippedItem[] }> {
  const steps: BatchStep[] = [];
  const skipped: SkippedItem[] = [];
  const grouped = new Map<string, Set<string>>();
  for (const item of gestureTargets(items, gesture)) {
    // Une collecte classée (#77) écarte toutes ses pièces à trancher : l'empreinte et les ids se lisent maintenant, pas à l'envoi.
    if (item.kind === 'pieces' && gesture === 'classify') {
      let pieces: RunDetail['pieces'];
      try {
        pieces = (await fetchRun(item.decideOn)).pieces;
      } catch {
        skipped.push({ id: item.run.id, reason: 'unreadable' });
        continue;
      }
      const ids = pieces?.items.filter((piece) => piece.state === 'a-trancher').map((piece) => piece.id) ?? [];
      if (!pieces || ids.length === 0) {
        skipped.push({ id: item.run.id, reason: 'nothing-to-decide' });
        continue;
      }
      steps.push({ item, gesture, pieces: { fingerprint: pieces.fingerprint, ids } });
      continue;
    }
    if (!(gesture === 'authorize' && item.kind === 'proposition')) {
      steps.push({ item, gesture });
      continue;
    }
    let detail: RunDetail;
    try {
      detail = await fetchRun(item.decideOn);
    } catch {
      skipped.push({ id: item.run.id, reason: 'unreadable' });
      continue;
    }
    const granted = detail.proposals?.items.filter((p) => p.grantable) ?? [];
    if (granted.length === 0 || !detail.proposals) {
      skipped.push({ id: item.run.id, reason: 'nothing-grantable' });
      continue;
    }
    steps.push({ item, gesture, allow: granted.map((p) => p.n), expect: detail.proposals.fingerprint });
    for (const p of granted) {
      const server = serverOf(p.tool);
      (grouped.get(server) ?? grouped.set(server, new Set()).get(server))?.add(p.tool);
    }
  }
  const tools = new Map<string, string[]>();
  for (const [server, names] of [...grouped].sort(([a], [b]) => a.localeCompare(b))) tools.set(server, [...names].sort());
  const sent = new Set([...steps.map((s) => s.item.run.id), ...skipped.map((s) => s.id)]);
  const unopened = steps.filter((s) => s.item.kind === 'proposition' && !opened.has(s.item.run.id)).length;
  return { steps, tools, unopened: gesture === 'authorize' ? unopened : 0, outside: items.filter((it) => !sent.has(it.run.id)), skipped };
}

const messageOf = (err: unknown): string =>
  err instanceof ApiError ? (err.reason ?? err.message) : err instanceof Error ? err.message : String(err);

async function runStep(step: BatchStep, api: BatchApi): Promise<BatchLine> {
  const { item, gesture } = step;
  const runId = item.run.id;
  const id = item.decideOn;
  if (item.kind === 'proposition' && gesture === 'authorize') {
    if (!step.allow || step.allow.length === 0 || !step.expect) {
      return { runId, outcome: 'error', message: 'Autorisation sans propositions retenues ni empreinte.' };
    }
    const started = await api.authorize(id, step.allow, step.expect);
    return { runId, outcome: 'started', childRunId: started.id };
  }
  if (item.kind === 'proposition' && gesture === 'refuse') {
    await api.decide(id, 'refused');
    return { runId, outcome: 'refused' };
  }
  if (item.kind === 'revision' && gesture === 'authorize') {
    await api.decide(id, 'accepted');
    return { runId, outcome: 'validated' };
  }
  if ((item.kind === 'revision' || item.kind === 'question') && gesture === 'classify') {
    await api.decide(id, 'refused');
    return { runId, outcome: 'classified' };
  }
  if (item.kind === 'recette' && gesture === 'authorize') {
    await api.recette(id, 'done');
    return { runId, outcome: 'done' };
  }
  if (item.kind === 'pieces' && gesture === 'classify') {
    if (!step.pieces || step.pieces.ids.length === 0) return { runId, outcome: 'error', message: 'Classement sans pièces ni empreinte.' };
    await api.pieces(id, step.pieces.fingerprint, step.pieces.ids);
    return { runId, outcome: 'discarded' };
  }
  if (item.kind === 'recette' && gesture === 'classify') {
    await api.recette(id, 'classed');
    return { runId, outcome: 'classified' };
  }
  if (item.kind === 'brouillon' && gesture === 'classify') {
    await api.brouillon(id, 'classe');
    return { runId, outcome: 'classified' };
  }
  return { runId, outcome: 'error', message: 'Ce geste ne s\'applique pas à ce type d\'élément.' };
}

/**
 * Envoi en série, un appel par run, jamais deux en vol ; une erreur devient une ligne `error` et les suivantes partent.
 * Exception : au premier 429 (`LaunchGate` pleine) le lot s'arrête, la ligne en cause et les suivantes passent à
 * `not-launched` (« non lancée, réessayer »), comme à l'abandon de `signal`.
 */
export async function runBatch(steps: readonly BatchStep[], api: BatchApi, signal?: AbortSignal): Promise<BatchLine[]> {
  const lines: BatchLine[] = [];
  let stopped = false;
  for (const step of steps) {
    if (stopped || signal?.aborted) {
      stopped = true;
      lines.push({ runId: step.item.run.id, outcome: 'not-launched' });
      continue;
    }
    try {
      lines.push(await runStep(step, api));
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        stopped = true;
        lines.push({ runId: step.item.run.id, outcome: 'not-launched', message: messageOf(err) });
        continue;
      }
      lines.push({ runId: step.item.run.id, outcome: 'error', message: messageOf(err) });
    }
  }
  return lines;
}
