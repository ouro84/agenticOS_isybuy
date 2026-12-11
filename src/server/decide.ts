// Boîte « À décider » (#41, ADR-0038) : lecture du rôle recette d'un run. Plomberie neutre : aucun id d'action ici.

import type { RunStatus } from '../runs/status.ts';
import type { IndexedRun, RunIndex } from './index.ts';
import type { BrouillonMark, RecetteMark } from './marks.ts';
import { awaitsAnswer, awaitsDecision } from './view.ts';
import type { InboxFlags, RunSummary } from './view.ts';

/** Rôle lu dans l'instantané du run (`meta.action.provides`), donnée modifiable : sert au tri, jamais à une ligne de commande (ADR-0015). */
const providesOf = (run: Pick<IndexedRun, 'meta'>): unknown => (run.meta.action as { provides?: unknown } | null | undefined)?.provides;

/**
 * Ce run est-il une recette (D183, D217) ? Son instantané porte `provides: 'recette'`, ou, pour une suite
 * (`izy-os continue` n'écrit jamais `provides`), la racine de sa chaîne le porte et a la même action.
 */
export function isRecetteRun(entry: IndexedRun, index: Pick<RunIndex, 'get'> & Partial<Pick<RunIndex, 'rootOf'>>): boolean {
  return providesRole(entry, index, 'recette');
}

/**
 * Ce run est-il un brouillon à relire (#46, D293) ? Même lecture que la recette : instantané du run, ou racine de sa chaîne de
 * même action. Un relevé de suivi post-livraison qui a rangé un bilan l'est aussi (#159, ADR-0057, D380) : `meta.releves`,
 * relu et revalidé par le store, écrit par le worker de l'action `fournit: releves` ; les relevés sans bilan n'en sont pas.
 */
export function isBrouillonRun(entry: IndexedRun, index: Pick<RunIndex, 'get'> & Partial<Pick<RunIndex, 'rootOf'>>): boolean {
  return providesRole(entry, index, 'brouillon') || (providesOf(entry) === 'releves' && (entry.meta.releves?.bilans ?? 0) > 0);
}

function providesRole(entry: IndexedRun, index: Pick<RunIndex, 'get'> & Partial<Pick<RunIndex, 'rootOf'>>, role: string): boolean {
  if (providesOf(entry) === role) return true;
  if (!entry.meta.parentRunId || !index.rootOf) return false;
  const rootId = index.rootOf(entry.folder);
  const root = rootId === null ? undefined : index.get(rootId);
  return root !== undefined && providesOf(root) === role && root.meta.actionId === entry.meta.actionId;
}

export type DecideKind = 'question' | 'proposition' | 'revision' | 'recette' | 'pieces' | 'brouillon';

/** Ordre des groupes de l'écran (D187) ; les pièces (#77) puis le brouillon (#46) passent après la recette. */
export const DECIDE_ORDER: readonly DecideKind[] = ['question', 'proposition', 'revision', 'recette', 'pieces', 'brouillon'];

export interface DecideItem {
  kind: DecideKind;
  /** Run affiché : le dernier de la chaîne pour une révision. */
  run: RunSummary;
  /** Id qui reçoit le geste : racine de la chaîne cible pour une révision, sinon `run.id`. */
  decideOn: string;
  /** `run.endedAt ?? run.createdAt`. */
  waitingSince: string;
  /** Échéance du run (#47, D323) : date réelle AAAA-MM-JJ lue dans le paramètre que l'action déclare par `echeance` ; null sinon. */
  echeance: string | null;
  /** Sujet rattaché (explicite ou déduit) ; null sans rattachement, ambigu ou introuvable. */
  subject: { id: string; title: string; inferred: boolean } | null;
  questions?: { total: number; blocking: number };
  proposals?: { total: number; grantable: number; authorizable: boolean; tools: string[] };
  /** Révision : `checkValidatable(racine) === true` ; sinon « Classer » seul. */
  validatable?: boolean;
  /** Pièces (#77, ADR-0053) : pièces à trancher du run et sujets concernés ; « Classer » = tout écarter. */
  pieces?: { total: number; subjects: number };
}

export interface DecideQueue {
  items: DecideItem[];
  total: number;
  byKind: Record<DecideKind, number>;
}

/**
 * Une file au plus par run. L'ordre des tests compte : verrou d'envoi ou lecture to-do silencieuse écartent le run, une
 * question ouverte passe avant une proposition, une révision avant une recette, une recette avant des pièces à trancher. null : rien à décider.
 */
export function decideKindOf(run: RunSummary, flag: InboxFlags | undefined, recettePending: boolean, brouillonPending = false, piecesPending = false): DecideKind | null {
  if (flag?.locked || run.quietTodo) return null;
  if (awaitsAnswer(run, flag?.openQuestions)) return 'question';
  if (awaitsDecision(run)) return 'proposition';
  if (flag?.targetPending) return 'revision';
  if (recettePending) return 'recette';
  if (piecesPending) return 'pieces';
  if (brouillonPending) return 'brouillon';
  return null;
}

/** Date en millisecondes ; NaN si illisible (toute comparaison est alors fausse). */
const ms = (value: string): number => Date.parse(value);

/**
 * Recette en attente (D191, D217, D218) : rôle recette, OK ou PARTIEL, sans suite, aucune marque `recette`
 * lisible, et aucune étape de la même action marquée `fait` ou `sans-objet` après le début du run (ADR-0032). La lecture
 * (`readAt`) ne compte pas : une recette lue reste à faire.
 */
export function isRecettePending(input: {
  status: RunStatus; recette: boolean; childrenCount: number; mark: RecetteMark | null; createdAt: string; stepMarkedAt: readonly string[];
}): boolean {
  if (!input.recette) return false;
  if (input.status !== 'OK' && input.status !== 'PARTIEL') return false;
  if (input.childrenCount > 0 || input.mark !== null) return false;
  const created = ms(input.createdAt);
  return !input.stepMarkedAt.some((at) => ms(at) > created);
}

/**
 * Brouillon en attente (D293) : rôle brouillon, OK ou PARTIEL, sans suite, aucune marque `brouillon` lisible. Pas de lien
 * avec les étapes d'un sujet : « Relu » et « Classer » sont les seuls gestes.
 */
export function isBrouillonPending(input: {
  status: RunStatus; brouillon: boolean; childrenCount: number; mark: BrouillonMark | null;
}): boolean {
  if (!input.brouillon) return false;
  if (input.status !== 'OK' && input.status !== 'PARTIEL') return false;
  return input.childrenCount === 0 && input.mark === null;
}

const ECHEANCE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `AAAA-MM-JJ` sans saut de ligne final (le `$` de JavaScript n'en accepte pas, mais on ne s'y fie pas) et date réelle du calendrier. */
function isCalendarDate(value: string): boolean {
  if (value.length !== 10) return false;
  const match = ECHEANCE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** `AAAA-MM-JJ_HHMM` (#250, ADR-0071) : jour réel du calendrier, heure 00-23 et minute 00-59, rien d'autre. */
const ECHEANCE_TIME_PATTERN = /^(\d{4}-\d{2}-\d{2})_([01]\d|2[0-3])([0-5]\d)$/;

/** Valeur brute du paramètre d'échéance, relue de `meta.params` (donnée modifiable) ; null si absente. */
function echeanceValueOf(action: { echeance?: string } | undefined, params: unknown): string | null {
  if (!action || typeof action.echeance !== 'string' || action.echeance === '') return null;
  if (!params || typeof params !== 'object' || !Object.hasOwn(params, action.echeance)) return null;
  const value = (params as Record<string, unknown>)[action.echeance];
  return typeof value === 'string' ? value : null;
}

/** Jour et heure d'une valeur d'échéance bien formée : `AAAA-MM-JJ` (heure null) ou `AAAA-MM-JJ_HHMM`. */
function echeanceParts(value: string | null): { day: string; time: string | null } | null {
  if (value === null) return null;
  if (isCalendarDate(value)) return { day: value, time: null };
  const match = ECHEANCE_TIME_PATTERN.exec(value);
  // La longueur écarte un saut de ligne final que `$` ne tolère pas ici mais qu'on ne laisse pas au hasard.
  if (!match || value.length !== 15 || !isCalendarDate(match[1]!)) return null;
  return { day: match[1]!, time: `${match[2]}${match[3]}` };
}

/**
 * Échéance d'un run (#47, D323) : l'action du registre courant déclare `echeance: <param>` ; la valeur de ce paramètre,
 * relue de `meta.params` (donnée modifiable, ADR-0015), n'est gardée que si c'est une vraie date AAAA-MM-JJ, ou
 * AAAA-MM-JJ_HHMM (#250, ADR-0071) : on rend alors **le jour seul**, pour que le tri, les bandes et `DecideItem.echeance`
 * ne changent pas. Action absente du registre, clé absente, paramètre absent ou valeur fausse : null. Jamais passée à
 * une ligne de commande.
 */
export function echeanceOf(action: { echeance?: string } | undefined, params: unknown): string | null {
  return echeanceParts(echeanceValueOf(action, params))?.day ?? null;
}

/** Heure `HHMM` de l'échéance quand la valeur est `AAAA-MM-JJ_HHMM` ; null pour un jour seul ou une valeur fausse. */
export function echeanceTimeOf(action: { echeance?: string } | undefined, params: unknown): string | null {
  return echeanceParts(echeanceValueOf(action, params))?.time ?? null;
}

/** Jour local du poste, AAAA-MM-JJ. */
export function localDay(now: Date = new Date()): string {
  return `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * Tri : rang de DECIDE_ORDER, puis attente la plus ancienne d'abord (date illisible en dernier), puis id. Dans le groupe
 * brouillon seulement (D324) : les échéances du jour local (`today`) ou à venir, de la plus proche à la plus lointaine ;
 * puis les sans-échéance dans le tri ci-dessus ; puis les échéances passées, de la plus ancienne à la plus récente.
 */
export function buildDecideQueue(items: readonly DecideItem[], today: string = localDay()): DecideQueue {
  const time = (item: DecideItem) => {
    const value = ms(item.waitingSince);
    return Number.isNaN(value) ? Number.POSITIVE_INFINITY : value;
  };
  /** 0 : à venir, 1 : sans échéance, 2 : passée (brouillon seulement). */
  const band = (item: DecideItem) => (item.kind !== 'brouillon' || item.echeance === null ? 1 : item.echeance >= today ? 0 : 2);
  const sorted = [...items].sort((a, b) => {
    const rank = DECIDE_ORDER.indexOf(a.kind) - DECIDE_ORDER.indexOf(b.kind);
    if (rank !== 0) return rank;
    if (a.kind === 'brouillon') {
      const bands = band(a) - band(b);
      if (bands !== 0) return bands;
      if (band(a) !== 1 && a.echeance !== b.echeance) return a.echeance! < b.echeance! ? -1 : 1;
    }
    const left = time(a);
    const right = time(b);
    if (left !== right) return left < right ? -1 : 1;
    return a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0;
  });
  const byKind: Record<DecideKind, number> = { question: 0, proposition: 0, revision: 0, recette: 0, pieces: 0, brouillon: 0 };
  for (const item of sorted) byKind[item.kind] += 1;
  return { items: sorted, total: sorted.length, byKind };
}
