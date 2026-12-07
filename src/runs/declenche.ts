// Départs d'une sonde d'événements (issue #46, ADR-0052, D286 à D292) : en fin de run d'une action qui déclare `declenche`,
// verdict OK ou PARTIEL, le worker lit le bloc `evenements` du message final et lance, un événement à la fois,
// `agenticos run <action> --declencheur <id de la sonde> --evenement <clé> --detach [--param=valeur…]`.
// Tout ce que l'agent écrit (type, ref, cible) est une donnée non fiable : il ne passe que par la table de la sonde
// (type -> action et gabarits, tirée de l'instantané posé au lancement depuis le registre), par la clé d'ADR-0050 et par
// les gabarits que le CLI revalide. Ni la source ni la clé ne vont à l'agent déclenché. Même discipline de lancement que
// `continue --auto` (auto.ts) : process node par son chemin, sans shell, arguments en tableau, attente bornée.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { currentConfig } from '../config.ts';
import { loadRegistry } from '../registry/load.ts';
import {
  CLI_FLAG_NAMES, ID_PATTERN, MAX_TRIGGER_RULES, PARAM_NAME_PATTERN, TRIGGER_EVENT_PATTERN, TRIGGER_SOURCE_PATTERN, triggerTemplateProblem,
} from '../registry/schema.ts';
import type { TriggerRule } from '../registry/schema.ts';
import { spawnCli } from './auto.ts';
import type { CliOutcome, CliSpawner } from './auto.ts';
import { eventKey, parseEvents } from './events.ts';
import type { ParsedEvents, TriggerEvent } from './events.ts';
import { isRunIdShape, MAX_DECLENCHEMENTS, appendTranscript, normalizeMeta, runsDir, updateMeta } from './store.ts';
import type { Declenchement } from './store.ts';
import { boundedText } from './toast.ts';
import { stripBom } from '../util/guards.ts';

/** Raison des événements qui suivent un arrêt du tour (code 1, 5 ou délai). */
export const SUSPENDED_REASON = 'départs suspendus pour ce tour';
/** Raison des événements valides au-delà du plafond de départs tentés par tour. */
export const TURN_CAP_REASON = 'plafond du tour';
/** Départs tentés par tour, doublons exclus (borne le coût d'un bloc abusif) ; les suivants sont `refuse`. */
export const MAX_LAUNCHES_PER_TURN = 20;
/** Raison de chaque événement quand la table de l'instantané n'est pas celle du registre. */
export const TABLE_MISMATCH_REASON = 'table de la sonde différente du registre';

/**
 * Noms qu'un gabarit ne peut pas alimenter : flags consommés par `agenticos run` (CLI_FLAG_NAMES) et options de
 * `parseRunArgs` (src/cli.ts). Un `--registry=x` ou `--replay-of=…` venu d'un instantané forgé changerait le lancement.
 */
const RUN_OPTION_NAMES: readonly string[] = [...CLI_FLAG_NAMES, 'continue-of', 'replay-of', 'questions-from'];

/**
 * Table d'un instantané (donnée modifiable, ADR-0015) : forme revérifiée ligne à ligne, sinon rien. Une ligne hors forme
 * fait refuser la table entière : mieux vaut ne rien lancer. Sont hors forme : un nom de paramètre qui est une option du
 * CLI (CLI_FLAG_NAMES, options de `run`) et une ligne dont l'action est la sonde elle-même.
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
    if (typeof action !== 'string' || !ID_PATTERN.test(action) || action === sourceId) return null;
    seen.add(evenement);
    const rule: TriggerRule = { evenement, action };
    if (params !== undefined) {
      if (typeof params !== 'object' || params === null || Array.isArray(params)) return null;
      const given: Record<string, string> = {};
      for (const [name, template] of Object.entries(params)) {
        if (!PARAM_NAME_PATTERN.test(name) || RUN_OPTION_NAMES.includes(name) || typeof template !== 'string' || triggerTemplateProblem(template) !== null) return null;
        given[name] = template;
      }
      if (Object.keys(given).length > 0) rule.params = given;
    }
    rules.push(rule);
  }
  return rules;
}

/** Forme canonique d'une table, indépendante de l'ordre des lignes et des clés : de quoi comparer deux tables. */
function canonicalTable(rules: readonly TriggerRule[]): string {
  const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify(
    [...rules]
      .sort((a, b) => order(a.evenement, b.evenement))
      .map((rule) => [rule.evenement, rule.action, Object.entries(rule.params ?? {}).sort(([a], [b]) => order(a, b))]),
  );
}

/** Deux tables disent la même chose : mêmes `evenement`, mêmes `action`, mêmes gabarits. */
export function sameTriggerTable(a: readonly TriggerRule[], b: readonly TriggerRule[]): boolean {
  return canonicalTable(a) === canonicalTable(b);
}

/**
 * Table `declenche` de la sonde `sourceId` au registre courant (la configuration fait foi), ou null : registre illisible,
 * sonde absente, retirée ou sans table. Ne lève jamais.
 */
export function registryTriggerTable(sourceId: string, registryFile: string = currentConfig().values.registry): TriggerRule[] | null {
  try {
    const action = loadRegistry(registryFile).actions.find((candidate) => candidate.id === sourceId && candidate.runner === 'claude');
    return action !== undefined && action.runner === 'claude' ? action.declenche ?? null : null;
  } catch {
    return null;
  }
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

/** Raison écrite dans `declenchements` : nettoyée et masquée des secrets (boundedText du toast), 300 caractères. */
const bounded = (text: string): string => boundedText(text, 300);

/** Dernière ligne utile de la sortie d'erreur du CLI, sans le préfixe d'un refus, bornée. */
function reasonOf(stderr: string, fallback: string): string {
  const lines = stderr.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
  const line = lines.find((item) => item.startsWith('Départ automatique refusé : ')) ?? lines.at(-1) ?? fallback;
  return bounded(line.replace(/^Départ automatique refusé : /, ''));
}

/**
 * Issue d'un départ lue de la sortie du CLI (codes d'ADR-0050) ; `stop` : le tour s'arrête. Code 5 (pause, plafond,
 * lecture incomplète), code 1 (file occupée) et délai : un CLI qui ne répond pas ou ne passe pas ne passera pas mieux
 * pour l'événement suivant. Le `runId` d'une ligne `Run <id>` valide est gardé quelle que soit l'issue. Pur.
 */
export function outcomeOf(result: CliOutcome): { entry: Pick<Declenchement, 'issue' | 'runId' | 'raison'>; stop: boolean } {
  const created = /^Run (\S+)/m.exec(result.stdout)?.[1];
  const runId = created !== undefined && isRunIdShape(created) ? { runId: created } : {};
  if (result.timedOut) return { entry: { issue: 'erreur', ...runId, raison: 'run sans réponse en 60 s' }, stop: true };
  const existing = /^Doublon (\S+)/m.exec(result.stdout)?.[1];
  if (result.code === 0 && 'runId' in runId) return { entry: { issue: 'lance', ...runId }, stop: false };
  if (result.code === 4) {
    const duplicate = existing !== undefined && isRunIdShape(existing) ? { runId: existing } : runId;
    return { entry: { issue: 'doublon', ...duplicate, raison: reasonOf(result.stderr, 'clé déjà traitée') }, stop: false };
  }
  if (result.code === 5) return { entry: { issue: 'refuse', ...runId, raison: reasonOf(result.stderr, 'refus sans raison') }, stop: true };
  return { entry: { issue: 'erreur', ...runId, raison: reasonOf(result.stderr, `code de sortie ${result.code ?? 'inconnu'}`) }, stop: result.code === 1 };
}

/**
 * Run créé par une clé après un délai d'attente dépassé (le CLI a pu le créer avant d'être coupé) : premier run de
 * l'action dont le `declencheur` porte cette source et cette clé ; null sinon, ou si la lecture échoue. À la manière de
 * `findAutoChild` (auto.ts).
 */
export function findTriggeredRun(sourceId: string, actionId: string, key: string, dir: string = runsDir()): string | null {
  let names: string[];
  try {
    names = readdirSync(dir).filter((name) => isRunIdShape(name) && name.slice(16).startsWith(`${actionId}-`)).sort();
  } catch {
    return null;
  }
  for (const name of names) {
    try {
      const text = readFileSync(path.join(dir, name, 'meta.json'), 'utf8');
      const meta = normalizeMeta(JSON.parse(stripBom(text)));
      if (meta !== null && meta.id === name && meta.actionId === actionId && meta.declencheur?.source === sourceId && meta.declencheur.cle === key) return name;
    } catch {
      // meta.json illisible : le run suivant.
    }
  }
  return null;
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

/** Table refusée : aucun départ, chaque événement du bloc est tracé `erreur` avec cette raison. */
export interface RefusedTable {
  refused: string;
}

/**
 * Fin de run d'une sonde (`id` : le run, `sourceId` : l'id de son action, la source d'ADR-0050) : lance chaque événement du bloc, un à la fois, et écrit `declenchements` dans le meta.json du
 * run (par `updateMeta`, comme `autoFollowUp`, après chaque départ). Un code 1, un code 5 ou un délai arrête les
 * départs : les événements suivants valides sont notés `refuse` sans lancement. Au plus 20 départs (MAX_LAUNCHES_PER_TURN) sont
 * tentés par tour, un doublon (code 4, clé déjà traitée) n'en comptant pas ; les valides au-delà sont `refuse` (« plafond du tour »). `rules` refusée (`{ refused }`) : aucun
 * départ, chaque événement est `erreur`. Rien n'est écrit sans événement. Ne lève jamais.
 */
export async function runDeclenchements(
  id: string, sourceId: string, rules: readonly TriggerRule[] | RefusedTable, events: readonly TriggerEvent[],
  io: { spawnCli?: CliSpawner; findRun?: (sourceId: string, actionId: string, key: string) => string | null } = {},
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
    let attempted = 0;
    const table: readonly TriggerRule[] = 'refused' in rules ? [] : rules;
    for (const planned of planEvents(events, table).slice(0, MAX_DECLENCHEMENTS)) {
      const base = { evenement: planned.event.type, ref: planned.event.ref, cle: planned.key };
      let entry: Declenchement;
      if ('refused' in rules) entry = { ...base, issue: 'erreur', raison: rules.refused };
      else if ('invalid' in planned) entry = { ...base, issue: 'invalide', raison: planned.invalid };
      else if (suspended) entry = { ...base, issue: 'refuse', raison: SUSPENDED_REASON };
      else if (attempted >= MAX_LAUNCHES_PER_TURN) entry = { ...base, issue: 'refuse', raison: TURN_CAP_REASON };
      else {
        const result = await (io.spawnCli ?? spawnCli)(runArgs(sourceId, planned));
        const outcome = outcomeOf(result);
        // Un doublon (code 4) ne crée aucun run : il ne pèse pas sur le plafond du tour.
        if (outcome.entry.issue !== 'doublon') attempted += 1;
        entry = { ...base, ...outcome.entry };
        // Délai : le CLI a pu créer le run avant d'être coupé ; la clé dit ce qui est sur le disque.
        if (result.timedOut && entry.runId === undefined) {
          const found = (io.findRun ?? findTriggeredRun)(sourceId, planned.rule.action, planned.key);
          if (found !== null) entry.runId = found;
        }
        if (outcome.stop) suspended = true;
      }
      if (entry.raison !== undefined) entry.raison = bounded(entry.raison);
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
