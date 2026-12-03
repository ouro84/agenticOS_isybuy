// Départs d'une sonde d'événements (issue #46, ADR-0052, D286 à D292) : en fin de run d'une action qui déclare `declenche`,
// verdict OK ou PARTIEL, le worker lit le bloc `evenements` du message final et lance, un événement à la fois,
// `agenticos run <action> --declencheur <id de la sonde> --evenement <clé> --detach [--param=valeur…]`.
// Tout ce que l'agent écrit (type, ref, cible) est une donnée non fiable : il ne passe que par la table de la sonde
// (type -> action et gabarits, tirée de l'instantané posé au lancement depuis le registre), par la clé d'ADR-0050 et par
// les gabarits que le CLI revalide. Ni la source ni la clé ne vont à l'agent déclenché. Même discipline de lancement que
// `continue --auto` (auto.ts) : process node par son chemin, sans shell, arguments en tableau, attente bornée.

import {
  ID_PATTERN, MAX_TRIGGER_RULES, PARAM_NAME_PATTERN, TRIGGER_EVENT_PATTERN, TRIGGER_SOURCE_PATTERN, triggerTemplateProblem,
} from '../registry/schema.ts';
import type { TriggerRule } from '../registry/schema.ts';
import { spawnCli } from './auto.ts';
import type { CliOutcome, CliSpawner } from './auto.ts';
import { eventKey, parseEvents } from './events.ts';
import type { ParsedEvents, TriggerEvent } from './events.ts';
import { isRunIdShape, MAX_DECLENCHEMENTS, appendTranscript, updateMeta } from './store.ts';
import type { Declenchement } from './store.ts';

/** Raison des événements qui suivent un refus de code 5 (pause, plafond, lecture incomplète). */
export const SUSPENDED_REASON = 'départs suspendus pour ce tour';

/**
 * Table d'un instantané (donnée modifiable, ADR-0015) : forme revérifiée ligne à ligne, sinon rien. Une ligne hors forme
 * fait refuser la table entière : mieux vaut ne rien lancer.
 */
export function readTriggerTable(raw: unknown, sourceId: string): TriggerRule[] | null {
  if (!TRIGGER_SOURCE_PATTERN.test(sourceId)) return null;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_TRIGGER_RULES) return null;
  const rules: TriggerRule[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const { evenement, action, params } = item as Record<string, unknown>;
    if (typeof evenement !== 'string' || !TRIGGER_EVENT_PATTERN.test(evenement) || seen.has(evenement)) return null;
    if (typeof action !== 'string' || !ID_PATTERN.test(action)) return null;
    seen.add(evenement);
    const rule: TriggerRule = { evenement, action };
    if (params !== undefined) {
      if (typeof params !== 'object' || params === null || Array.isArray(params)) return null;
      const given: Record<string, string> = {};
      for (const [name, template] of Object.entries(params)) {
        if (!PARAM_NAME_PATTERN.test(name) || typeof template !== 'string' || triggerTemplateProblem(template) !== null) return null;
        given[name] = template;
      }
      if (Object.keys(given).length > 0) rule.params = given;
    }
    rules.push(rule);
  }
  return rules;
}

/** Gabarit rendu : `{{ref}}` et `{{cible}}` remplacés ; null si le gabarit veut une cible que l'événement n'a pas. */
export function renderTemplate(template: string, event: Pick<TriggerEvent, 'ref' | 'cible'>): string | null {
  let missing = false;
  const text = template.replace(/\{\{\s*(ref|cible)\s*\}\}/g, (_whole, name: string) => {
    if (name === 'ref') return event.ref;
    if (event.cible === null) {
      missing = true;
      return '';
    }
    return event.cible;
  });
  return missing ? null : text;
}

export type PlannedEvent =
  | { event: TriggerEvent; key: string; rule: TriggerRule; params: Record<string, string> }
  | { event: TriggerEvent; key: string | null; invalid: string };

/** Une entrée par événement, dans l'ordre : de quoi lancer, ou la raison pour laquelle rien ne part. Pur. */
export function planEvents(events: readonly TriggerEvent[], rules: readonly TriggerRule[]): PlannedEvent[] {
  return events.map((event): PlannedEvent => {
    const rule = rules.find((candidate) => candidate.evenement === event.type);
    if (rule === undefined) return { event, key: eventKey(event.type, event.ref), invalid: 'type absent de la table' };
    const key = eventKey(event.type, event.ref);
    if (key === null) return { event, key: null, invalid: 'clé hors motif' };
    const params: Record<string, string> = {};
    for (const [name, template] of Object.entries(rule.params ?? {})) {
      const value = renderTemplate(template, event);
      if (value === null) return { event, key, invalid: `paramètre « ${name} » : le gabarit veut une cible, l'événement n'en a pas` };
      params[name] = value;
    }
    return { event, key, rule, params };
  });
}

/** Arguments de `agenticos run` d'un départ : valeurs collées (`--nom=valeur`), jamais lues dans l'argument suivant. */
export function runArgs(sourceId: string, planned: Extract<PlannedEvent, { rule: TriggerRule }>): string[] {
  return [
    'run', planned.rule.action, '--declencheur', sourceId, '--evenement', planned.key, '--detach',
    ...Object.entries(planned.params).map(([name, value]) => `--${name}=${value}`),
  ];
}

const bounded = (text: string): string => (text.length > 300 ? `${text.slice(0, 299)}…` : text);

/** Dernière ligne utile de la sortie d'erreur du CLI, sans le préfixe d'un refus, bornée. */
function reasonOf(stderr: string, fallback: string): string {
  const lines = stderr.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
  const line = lines.find((item) => item.startsWith('Départ automatique refusé : ')) ?? lines.at(-1) ?? fallback;
  return bounded(line.replace(/^Départ automatique refusé : /, ''));
}

/** Issue d'un départ lue de la sortie du CLI (codes d'ADR-0050) ; `stop` : le tour s'arrête (code 5). Pur. */
export function outcomeOf(result: CliOutcome): { entry: Pick<Declenchement, 'issue' | 'runId' | 'raison'>; stop: boolean } {
  if (result.timedOut) return { entry: { issue: 'erreur', raison: 'run sans réponse en 60 s' }, stop: false };
  const created = /^Run (\S+)/m.exec(result.stdout)?.[1];
  const existing = /^Doublon (\S+)/m.exec(result.stdout)?.[1];
  if (result.code === 0 && created !== undefined && isRunIdShape(created)) return { entry: { issue: 'lance', runId: created }, stop: false };
  if (result.code === 4) {
    return { entry: { issue: 'doublon', ...(existing !== undefined && isRunIdShape(existing) && { runId: existing }), raison: reasonOf(result.stderr, 'clé déjà traitée') }, stop: false };
  }
  if (result.code === 5) return { entry: { issue: 'refuse', raison: reasonOf(result.stderr, 'refus sans raison') }, stop: true };
  return { entry: { issue: 'erreur', raison: reasonOf(result.stderr, `code de sortie ${result.code ?? 'inconnu'}`) }, stop: false };
}

/** Bloc `evenements` d'un message final, avec son compte rendu dans le transcript du run. Ne lève jamais. */
export function readEventsBlock(id: string, message: string): ParsedEvents {
  const parsed = parseEvents(message);
  const note = (line: string) => {
    try {
      appendTranscript(id, { stream: 'system', line });
    } catch {
      // Transcript indisponible : rien de plus à faire.
    }
  };
  for (const warning of parsed.warnings) note(`evenements : ${warning}`);
  if (parsed.error !== null) note(`evenements : ${parsed.error} Aucun événement lancé.`);
  return parsed;
}

/**
 * Fin de run d'une sonde (`id` : le run, `sourceId` : l'id de son action, la source d'ADR-0050) : lance chaque événement du bloc, un à la fois, et écrit `declenchements` dans le meta.json du
 * run (par `updateMeta`, comme `autoFollowUp`, après chaque départ). Un code 5 arrête les départs : les événements
 * suivants valides sont notés `refuse` sans lancement. Rien n'est écrit sans événement. Ne lève jamais.
 */
export async function runDeclenchements(
  id: string, sourceId: string, rules: readonly TriggerRule[], events: readonly TriggerEvent[], io: { spawnCli?: CliSpawner } = {},
): Promise<Declenchement[]> {
  const entries: Declenchement[] = [];
  const save = () => {
    try {
      updateMeta(id, { declenchements: entries.map((entry) => ({ ...entry })) });
    } catch (error) {
      try {
        appendTranscript(id, { stream: 'system', line: `declenchements : meta.json non écrit (${bounded((error as Error).message)})` });
      } catch {
        // Rien d'écrit possible : le run est déjà final.
      }
    }
  };
  try {
    let suspended = false;
    for (const planned of planEvents(events, rules).slice(0, MAX_DECLENCHEMENTS)) {
      const base = { evenement: planned.event.type, ref: planned.event.ref, cle: planned.key };
      let entry: Declenchement;
      if ('invalid' in planned) entry = { ...base, issue: 'invalide', raison: planned.invalid };
      else if (suspended) entry = { ...base, issue: 'refuse', raison: SUSPENDED_REASON };
      else {
        const result = await (io.spawnCli ?? spawnCli)(runArgs(sourceId, planned));
        const outcome = outcomeOf(result);
        entry = { ...base, ...outcome.entry };
        if (outcome.stop) suspended = true;
      }
      entries.push(entry);
      save();
      try {
        const detail = entry.runId !== undefined ? ` ${entry.runId}` : entry.raison !== undefined ? ` (${entry.raison})` : '';
        appendTranscript(id, { stream: 'system', line: `declenchement ${entry.evenement}:${entry.ref} : ${entry.issue}${detail}` });
      } catch {
        // Transcript indisponible : la trace de meta.json suffit.
      }
    }
  } catch (error) {
    try {
      appendTranscript(id, { stream: 'system', line: `declenchements en échec : ${bounded((error as Error).message)}` });
    } catch {
      // Rien d'écrit possible : le run est déjà final.
    }
  }
  return entries;
}
