// Faits du run projetés (ADR-0060) : ce que le front lisait dans `meta`, calculé par le serveur depuis le meta
// normalisé (`normalizeMeta`, ADR-0015) et servi typé dans `RunDetail.facts`. Le front ne lit plus le format de
// meta.json ; un changement de ce format se règle ici, côté serveur.
//
// Les lecteurs ci-dessous prennent un meta déjà normalisé, mais le relisent champ par champ : meta.json est une donnée
// synchronisée, donc modifiable, et l'instantané `action` n'est pas revalidé par `normalizeMeta`. Seul le serveur les
// appelle (`runFactsOf`) ; quelques modules du front les réexportent pour leurs tests d'avant ADR-0060, sans les appeler.
// Module pur : ni Node, ni import de valeur hors de src/contract/.

/** Un paramètre du run en texte, tel que la fiche l'affiche. */
export interface RunParam {
  name: string;
  value: string;
}

/** Étape de préparation (ADR-0019) : issue, durée, code de sortie. */
export interface PrepareFact {
  status: string;
  durationMs: number | null;
  exitCode: number | null;
}

/** Geste automatique qui a lancé ce run (ADR-0047, champ `auto`), forme revérifiée. */
export interface AutoFact {
  geste: 'repondre' | 'autoriser';
  at: string;
  /** Questions répondues (`repondre`). */
  ids?: string[];
  /** Numéros de proposition accordés (`autoriser`). */
  allowed?: number[];
}

/** Ce que le worker a fait du geste automatique en fin de run (champ `autoFollowUp`), forme revérifiée. */
export interface AutoFollowUpFact {
  at: string;
  outcome: 'lance' | 'refuse' | 'erreur';
  childRunId?: string;
  reason?: string;
}

/** Faits d'un run lus par le front, chacun avec le sens qu'il avait dans `meta`. */
export interface RunFacts {
  /** Délai accordé à l'action (`action.timeoutMs`), en ms, > 0 ; null s'il est absent. */
  timeoutMs: number | null;
  /** Modèle demandé par l'action (`action.model`), non vide ; null s'il est absent. */
  requestedModel: string | null;
  /** Durée de démarrage de claude (`bootMs`, ADR-0058), ≥ 0 ; null si absente ou hors forme. */
  bootMs: number | null;
  /** Paramètres non vides, en texte ; le paramètre `questions` d'une cible (#30) est résumé, jamais montré en entier. */
  params: RunParam[];
  /** Valeurs texte des paramètres (`params`), telles que lancées, hors paramètre `questions` : Rejouer et la clé de ticket les relisent. */
  paramValues: Record<string, string>;
  /** Nom du paramètre de type `questions` déclaré par l'instantané d'action ; null sans. */
  questionsParam: string | null;
  /** Questions envoyées par la racine d'une cible (`questionsFrom.ids`, dédoublonnés) ; null sans lien lisible. */
  sentQuestionIds: string[] | null;
  /** Étape de préparation (`prepare`) ; null sans préparation. */
  prepare: PrepareFact | null;
  /** Geste automatique (`auto`) ; null sans. */
  auto: AutoFact | null;
  /** Suite du geste automatique (`autoFollowUp`) ; null sans. */
  autoFollowUp: AutoFollowUpFact | null;
}

/** Meta tel que les lecteurs le reçoivent : un objet quelconque (le `RunMeta` normalisé du serveur), relu champ par champ. */
export type MetaRecord = object | null;

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** Champ `key` du meta, sans supposer sa forme. */
const field = (meta: MetaRecord, key: string): unknown => (meta === null ? undefined : (meta as Record<string, unknown>)[key]);

/** Délai accordé à l'action (`meta.action.timeoutMs`), null s'il est absent. */
export function timeoutOf(meta: MetaRecord): number | null {
  const value = record(field(meta, 'action'))?.timeoutMs;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** Durée de démarrage de claude (`meta.bootMs`, ADR-0058), null si absente ou hors forme. */
export function bootOf(meta: MetaRecord): number | null {
  const value = field(meta, 'bootMs');
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Modèle demandé par l'action (`meta.action.model`), null s'il est absent. */
export function modelOf(meta: MetaRecord): string | null {
  const value = record(field(meta, 'action'))?.model;
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** Nom du paramètre de type `questions` déclaré par l'instantané d'action du run ; null sans. */
export function questionsParamOf(meta: MetaRecord): string | null {
  const list = record(field(meta, 'action'))?.params;
  const declared = Array.isArray(list) ? list.find((param) => record(param)?.type === 'questions') : undefined;
  const name = record(declared)?.name;
  return typeof name === 'string' ? name : null;
}

/**
 * Questions envoyées par la racine de la cible, lues dans son `questionsFrom` (donnée modifiable : revalidée) ;
 * null sur une suite de la chaîne, qui n'a pas le lien.
 */
export function sentIdsOf(meta: MetaRecord): string[] | null {
  const from = field(meta, 'questionsFrom');
  if (typeof from !== 'object' || from === null) return null;
  const { ids } = from as { ids?: unknown };
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) return null;
  return [...new Set(ids as string[])];
}

/**
 * Valeur du paramètre `questions` d'une cible (jusqu'à 64 Ko de texte composé) résumée pour la fiche : « 6 questions de
 * <run d'origine> (5,8 Ko) », jamais le texte entier. Les autres paramètres, et un run sans paramètre de ce type, restent tels quels.
 */
export function summarizeQuestionsParam(meta: MetaRecord, params: RunParam[]): RunParam[] {
  const name = questionsParamOf(meta);
  if (name === null) return params;
  const ids = sentIdsOf(meta);
  const from = record(field(meta, 'questionsFrom'));
  const runId = typeof from?.runId === 'string' ? from.runId : null;
  return params.map((param) => {
    if (param.name !== name) return param;
    const kb = `${(new TextEncoder().encode(param.value).length / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Ko`;
    const what = ids !== null && runId !== null ? `${ids.length} ${ids.length > 1 ? 'questions' : 'question'} de ${runId}` : 'questions d’un autre run';
    return { name: param.name, value: `${what} (${kb})` };
  });
}

/** Paramètres du run, en texte ; le paramètre `questions` d'une cible (#30) est résumé, jamais montré en entier. */
export function paramsOf(meta: MetaRecord): RunParam[] {
  const params = record(field(meta, 'params'));
  if (!params) return [];
  const entries = Object.entries(params)
    .filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '')
    .map(([name, value]) => ({ name, value: typeof value === 'string' ? value : JSON.stringify(value) }));
  return summarizeQuestionsParam(meta, entries);
}

/**
 * Valeurs texte des paramètres (`meta.params`) ; une valeur d'un autre type n'y figure pas, ni celle du paramètre de type
 * `questions` d'une cible (#30) : jusqu'à 64 Ko de texte composé, déjà résumé dans `params`, que ni Rejouer (action
 * `questionsOnly`, sans formulaire) ni la clé de ticket ne relisent.
 */
export function paramValuesOf(meta: MetaRecord): Record<string, string> {
  const params = record(field(meta, 'params'));
  const values: Record<string, string> = {};
  if (!params) return values;
  const questions = questionsParamOf(meta);
  for (const [name, value] of Object.entries(params)) if (typeof value === 'string' && name !== questions) values[name] = value;
  return values;
}

/** Étape de préparation (`meta.prepare`) : statut texte exigé ; null sans préparation. */
export function prepareOf(meta: MetaRecord): PrepareFact | null {
  const prepare = record(field(meta, 'prepare'));
  if (!prepare || typeof prepare.status !== 'string') return null;
  return {
    status: prepare.status,
    durationMs: typeof prepare.durationMs === 'number' ? prepare.durationMs : null,
    exitCode: typeof prepare.exitCode === 'number' ? prepare.exitCode : null,
  };
}

/** Champ `auto` d'un meta relu (donnée synchronisée) : forme vérifiée, sinon null. */
export function autoOf(meta: MetaRecord): AutoFact | null {
  const v = record(field(meta, 'auto'));
  if (!v || (v.geste !== 'repondre' && v.geste !== 'autoriser') || v.niveau !== 'automatique' || typeof v.at !== 'string') return null;
  if (typeof v.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(v.fingerprint)) return null;
  return {
    geste: v.geste, at: v.at,
    ...(Array.isArray(v.ids) && v.ids.every((x) => typeof x === 'string') && { ids: v.ids as string[] }),
    ...(Array.isArray(v.allowed) && v.allowed.every((x) => Number.isInteger(x)) && { allowed: v.allowed as number[] }),
  };
}

/** Champ `autoFollowUp` d'un meta relu : forme vérifiée, sinon null. */
export function autoFollowUpOf(meta: MetaRecord): AutoFollowUpFact | null {
  const v = record(field(meta, 'autoFollowUp'));
  if (!v || typeof v.at !== 'string' || (v.outcome !== 'lance' && v.outcome !== 'refuse' && v.outcome !== 'erreur')) return null;
  return {
    at: v.at, outcome: v.outcome,
    ...(typeof v.childRunId === 'string' && { childRunId: v.childRunId }),
    ...(typeof v.reason === 'string' && { reason: v.reason }),
  };
}

/** Projection des faits d'un run : `meta` est le meta normalisé (`normalizeMeta`) que le serveur tient dans son index. */
export function runFactsOf(meta: MetaRecord): RunFacts {
  return {
    timeoutMs: timeoutOf(meta),
    requestedModel: modelOf(meta),
    bootMs: bootOf(meta),
    params: paramsOf(meta),
    paramValues: paramValuesOf(meta),
    questionsParam: questionsParamOf(meta),
    sentQuestionIds: sentIdsOf(meta),
    prepare: prepareOf(meta),
    auto: autoOf(meta),
    autoFollowUp: autoFollowUpOf(meta),
  };
}
