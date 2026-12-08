// Fournisseurs fédérés (#11, ADR-0062) : garde de la liste `providers` de GET /api/actions et accord par POST /api/providers.
// Le serveur n'écrit rien : il lance `agenticos fournisseur accepter|refuser`, seul écrivain de `state/fournisseurs.json`,
// puis rend la liste relue. Le type vient du contrat partagé (ADR-0060).

import type { ProviderActionSummary, ProviderStatus } from '../../src/contract/providers.ts';
import { listChanged } from './events.ts';
import type { BusEvent } from './events.ts';
import { createTransport, messageOnlyReader } from './transport.ts';

export type { ProviderActionSummary, ProviderStatus };

/** Verbe du corps du POST, celui du CLI. */
export type ProviderDecision = 'accepter' | 'refuser';

/** Événements qui font relire GET /api/actions : ceux des listes, et `providers` (accord du dashboard ou du CLI). */
export const providersRelevant = (event: BusEvent): boolean => listChanged(event) || event.type === 'providers';

const SOURCES: readonly string[] = ['explicite', 'decouvert'] satisfies ProviderStatus['source'][];
const STATES: readonly string[] = ['charge', 'en-attente', 'refuse', 'ecarte', 'absent', 'invalide'] satisfies ProviderStatus['state'][];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

function isActionSummary(v: unknown): v is ProviderActionSummary {
  return isObject(v) && isStr(v.id) && isStr(v.label) && isStrList(v.allowedTools) && isStrList(v.proposableTools) && isStrList(v.addDirs);
}

function isProviderStatus(v: unknown): v is ProviderStatus {
  return (
    isObject(v) && isStr(v.name) && isStr(v.dir) && isStr(v.manifest) &&
    isStr(v.source) && SOURCES.includes(v.source) && isStr(v.state) && STATES.includes(v.state) &&
    Array.isArray(v.actions) && v.actions.every(isActionSummary) &&
    (v.reason === undefined || isStr(v.reason)) && (v.includesNotRead === undefined || v.includesNotRead === true)
  );
}

/** Garde stricte : un état, une source ou une action de forme inconnue rejette toute la liste. */
export const isProvidersList = (v: unknown): v is ProviderStatus[] => Array.isArray(v) && v.every(isProviderStatus);

export interface ProviderGroups {
  /** Découverts sans accord : l'encart. */
  pending: ProviderStatus[];
  /** Découverts refusés : la ligne discrète, avec « Accepter… ». */
  refused: ProviderStatus[];
  /** Copies écartées (même nom qu'un prioritaire) : la ligne discrète, avec la raison et « Refuser ». */
  ruledOut: ProviderStatus[];
  /** Découverts acceptés et chargés : « Ne plus charger » (D401). */
  accepted: ProviderStatus[];
}

/** Répartition des fournisseurs ; une liste illisible ne montre rien. Un explicite ne se décide pas : il n'est nulle part. */
export function providerGroups(list: unknown): ProviderGroups {
  const groups: ProviderGroups = { pending: [], refused: [], ruledOut: [], accepted: [] };
  if (!isProvidersList(list)) return groups;
  for (const provider of list) {
    if (provider.source !== 'decouvert') continue;
    if (provider.state === 'en-attente') groups.pending.push(provider);
    else if (provider.state === 'refuse') groups.refused.push(provider);
    else if (provider.state === 'ecarte') groups.ruledOut.push(provider);
    else if (provider.state === 'charge') groups.accepted.push(provider);
  }
  return groups;
}

/**
 * Fournisseur dont la tête porte « Ne plus charger » (D401) : le découvert accepté visé par le filtre de fournisseur
 * de l'écran Actions, par son nom, ou à défaut parce qu'il déclare une action affichée sous ce libellé. null sans
 * filtre, pour un explicite, un découvert non chargé ou une liste invalide.
 */
export function unloadTarget(
  list: unknown, actions: ReadonlyArray<{ id: string; provider: string }>, filter: string,
): ProviderStatus | null {
  if (filter === '') return null;
  return providerGroups(list).accepted.find((provider) =>
    provider.name === filter
    || actions.some((action) => action.provider === filter && provider.actions.some((declared) => declared.id === action.id))) ?? null;
}

/** Outils distincts, outils sur demande distincts et dossiers en plus distincts, toutes actions du fournisseur. */
export function providerSummary(provider: ProviderStatus): { tools: number; ask: number; dirs: number } {
  const count = (pick: (action: ProviderActionSummary) => string[]): number => new Set(provider.actions.flatMap(pick)).size;
  return { tools: count((a) => a.allowedTools), ask: count((a) => a.proposableTools), dirs: count((a) => a.addDirs) };
}

/**
 * Chemin du manifeste découpé pour l'affichage : dossier parent en retrait, nom du dossier du fournisseur en relief, puis
 * la fin du chemin. Un manifeste hors du dossier (cas non attendu) reste entier dans `tail`.
 */
export function splitProviderPath(dir: string, manifest: string): { head: string; leaf: string; tail: string } {
  const cut = Math.max(dir.lastIndexOf('\\'), dir.lastIndexOf('/'));
  if (cut < 0 || !manifest.startsWith(dir)) return { head: '', leaf: '', tail: manifest };
  return { head: dir.slice(0, cut + 1), leaf: dir.slice(cut + 1), tail: manifest.slice(dir.length) };
}

// Corps d'erreur : le message de `error`, suivi de la raison d'un refus motivé du CLI (409 `cli-refused`).
const http = createTransport({ fetch: (input, init) => globalThis.fetch(input, init), readError: messageOnlyReader(true) });

const isDecisionResponse = (v: unknown): v is { providers: ProviderStatus[] } => isObject(v) && isProvidersList(v.providers);

/** POST /api/providers : rend la liste relue après l'écriture du CLI. */
export const decideProvider = async (dir: string, decision: ProviderDecision, signal?: AbortSignal): Promise<ProviderStatus[]> =>
  (await http.guarded('POST', '/api/providers', { check: isDecisionResponse, unexpected: 'Réponse de /api/providers inattendue.' }, { body: { dir, decision }, signal })).providers;
