// Clé `suggestion:` d'une action (#222, ADR-0064) : ce que le fournisseur suggère, jamais appliqué seul. Pur.
//
// La cadence passe par les validateurs de `agenticos schedule` (`validateFrequency`, `planifiability`,
// `checkParamValues`) : une suggestion acceptée ici est une commande que le CLI acceptera. L'autonomie suit ADR-0047
// (niveaux, 20 accords au plus, outils des `proposable_tools`). Une sous-clé fautive est ignorée seule (D449) : l'appelant
// en fait un avertissement de registre, l'action charge sans elle.

import { AUTONOMY_LEVELS, MAX_ACCORDS } from '../autonomy/file.ts';
import type { Action, ActionSuggestion, SuggestedAutonomy, SuggestedCadence } from '../registry/schema.ts';
import { checkParamValues, planifiability } from '../schedule/command.ts';
import { MODEL_TYPES, validateFrequency } from '../schedule/models.ts';

export interface SuggestionIssue {
  /** `suggestion`, `suggestion.cadence` ou `suggestion.autonomie`. */
  field: string;
  message: string;
}

const SUGGESTION_KEYS = ['cadence', 'autonomie'] as const;
const CADENCE_KEYS = ['modele', 'heure', 'jours', 'semaines', 'heures', 'debut', 'fin', 'params', 'si'] as const;
const AUTONOMY_KEYS = ['niveau', 'accords'] as const;
/** Conditions admises (D453) : `cloud` seule. */
export const SUGGESTION_CONDITIONS = ['cloud'] as const;

const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const cut = (text: string): string => text.slice(0, 40);

/**
 * Lit la valeur de `suggestion:` (déjà ramenée du YAML à une valeur JavaScript) pour une action acceptée. Rend la
 * suggestion valide (absente si rien ne l'est) et les problèmes, un par sous-clé refusée.
 */
export function readSuggestion(raw: unknown, action: Action): { suggestion?: ActionSuggestion; issues: SuggestionIssue[] } {
  if (raw === null || raw === undefined) return { issues: [] };
  if (!isPlain(raw)) return { issues: [{ field: 'suggestion', message: `map attendue (clés : ${SUGGESTION_KEYS.join(', ')})` }] };
  const issues: SuggestionIssue[] = [];
  const unknown = Object.keys(raw).filter((key) => !(SUGGESTION_KEYS as readonly string[]).includes(key));
  for (const key of unknown) issues.push({ field: 'suggestion', message: `clé inconnue « ${cut(key)} » (attendu : ${SUGGESTION_KEYS.join(', ')})` });
  if (Object.keys(raw).length === unknown.length) {
    if (unknown.length === 0) issues.push({ field: 'suggestion', message: `map vide : au moins une clé parmi ${SUGGESTION_KEYS.join(', ')}` });
    return { issues };
  }
  const suggestion: ActionSuggestion = {};
  if (Object.hasOwn(raw, 'cadence')) {
    const cadence = readCadence(raw.cadence, action);
    if (cadence.ok) suggestion.cadence = cadence.value;
    else issues.push({ field: 'suggestion.cadence', message: cadence.reason });
  }
  if (Object.hasOwn(raw, 'autonomie')) {
    const autonomie = readAutonomySuggestion(raw.autonomie, action);
    if (autonomie.ok) suggestion.autonomie = autonomie.value;
    else issues.push({ field: 'suggestion.autonomie', message: autonomie.reason });
  }
  return suggestion.cadence === undefined && suggestion.autonomie === undefined ? { issues } : { suggestion, issues };
}

type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

/** `cadence` : les clés de `agenticos schedule set` (`modele` pour `type`), `params` et `si`. */
export function readCadence(raw: unknown, action: Action): Checked<SuggestedCadence> {
  if (!isPlain(raw)) return { ok: false, reason: `map attendue (clés : ${CADENCE_KEYS.join(', ')})` };
  const stray = Object.keys(raw).find((key) => !(CADENCE_KEYS as readonly string[]).includes(key));
  if (stray !== undefined) return { ok: false, reason: `clé inconnue « ${cut(stray)} » (attendu : ${CADENCE_KEYS.join(', ')})` };
  const planifiable = planifiability(action);
  if (!planifiable.ok) return { ok: false, reason: `action non planifiable : ${planifiable.reason}` };
  const model = raw.modele;
  if (typeof model !== 'string' || !(MODEL_TYPES as readonly string[]).includes(model)) {
    return { ok: false, reason: `modele attendu : ${MODEL_TYPES.join(', ')}` };
  }
  for (const key of ['heure', 'debut', 'fin'] as const) {
    if (typeof raw[key] === 'number') return { ok: false, reason: `${key} : écrire l'heure entre guillemets ("07:30")` };
  }
  // Mêmes défauts que le CLI : une semaine sur une, tous les jours pour une répétition.
  const { modele: _model, params: rawParams, si, ...rest } = raw;
  const candidate: Record<string, unknown> = { type: model, ...rest };
  if (model === 'hebdomadaire' && candidate.semaines === undefined) candidate.semaines = 1;
  if (model === 'toutes-les-n-heures' && candidate.jours === undefined) candidate.jours = 'tous';
  const frequency = validateFrequency(candidate);
  if (!frequency.ok) return { ok: false, reason: frequency.reason };
  const params = checkParamValues(planifiable, rawParams);
  if (!params.ok) return { ok: false, reason: params.reason };
  if (si !== undefined && !(typeof si === 'string' && (SUGGESTION_CONDITIONS as readonly string[]).includes(si))) {
    return { ok: false, reason: `si : ${SUGGESTION_CONDITIONS.join(', ')} attendu` };
  }
  return {
    ok: true,
    value: { frequency: frequency.value, params: Object.fromEntries(params.params), ...(si !== undefined && { si: si as 'cloud' }) },
  };
}

/** `autonomie` : `niveau` et `accords`, l'un au moins ; action claude, outils de ses `proposable_tools`. */
export function readAutonomySuggestion(raw: unknown, action: Action): Checked<SuggestedAutonomy> {
  if (!isPlain(raw)) return { ok: false, reason: `map attendue (clés : ${AUTONOMY_KEYS.join(', ')})` };
  const stray = Object.keys(raw).find((key) => !(AUTONOMY_KEYS as readonly string[]).includes(key));
  if (stray !== undefined) return { ok: false, reason: `clé inconnue « ${cut(stray)} » (attendu : ${AUTONOMY_KEYS.join(', ')})` };
  if (action.runner !== 'claude') return { ok: false, reason: `permise seulement sur une action claude (runner ${action.runner})` };
  if (raw.niveau === undefined && raw.accords === undefined) return { ok: false, reason: 'niveau ou accords attendu' };
  let niveau: SuggestedAutonomy['niveau'];
  if (raw.niveau !== undefined) {
    if (typeof raw.niveau !== 'string' || !(AUTONOMY_LEVELS as readonly string[]).includes(raw.niveau)) {
      return { ok: false, reason: `niveau attendu : ${AUTONOMY_LEVELS.join(', ')}` };
    }
    niveau = raw.niveau as SuggestedAutonomy['niveau'];
  }
  const accords: string[] = [];
  if (raw.accords !== undefined) {
    if (!Array.isArray(raw.accords) || raw.accords.length === 0) return { ok: false, reason: 'accords : liste non vide d’outils attendue' };
    if (raw.accords.length > MAX_ACCORDS) return { ok: false, reason: `accords : ${MAX_ACCORDS} au plus` };
    const declared = action.proposableTools ?? [];
    for (const tool of raw.accords) {
      if (typeof tool !== 'string') return { ok: false, reason: 'accords : chaque élément doit être un nom d’outil' };
      if (!declared.includes(tool)) return { ok: false, reason: `accord hors des proposable_tools de l'action : ${tool.slice(0, 80)}` };
      if (accords.includes(tool)) return { ok: false, reason: `accord donné deux fois : ${tool.slice(0, 80)}` };
      accords.push(tool);
    }
  }
  return { ok: true, value: { ...(niveau !== undefined && { niveau }), accords } };
}
