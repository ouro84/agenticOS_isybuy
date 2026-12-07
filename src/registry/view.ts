// Fonctions pures de vue (ADR-0034, #79) : paramètre principal d'un run, parcours exposés par /api/actions, rattachement
// d'un run à un sujet. Aucune lecture de fichier, aucun état : `runSummary`, `actionSummary` et les routes les appellent.
// Les types de contrat vivent dans src/contract/runs.ts (ADR-0060, `import type` seulement).

import { maskSecrets } from '../runs/secrets.ts';
import type { RunMeta } from '../runs/store.ts';
import { attachmentOf } from '../server/subjects.ts';
import type { SubjectSnapshot } from '../server/subjects.ts';
import type { ActionsJourney, ActionsJourneyStep, RunParamPreview, RunsSubjectRef } from '../contract/runs.ts';
import { PARAM_NAME_PATTERN } from './schema.ts';
import type { Journey } from './schema.ts';
import { isRecord } from '../util/guards.ts';

/** Longueur maximale de la valeur affichée, en points de code (« … » compris quand elle est coupée). */
const PREVIEW_MAX = 80;
/** Fenêtre de texte examinée par `maskSecrets(texte, PREVIEW_MAX)` : 4 × la limite (même facteur que src/runs/secrets.ts). */
const MASK_WINDOW = PREVIEW_MAX * 4;
/** Nombre maximal de paramètres examinés, déclarés ou présents : un meta.json est une donnée modifiable. */
const MAX_SCANNED = 200;
/** Début de valeur examiné : au-delà, le texte est coupé avant tout traitement (coût borné). */
const MAX_RAW = 4096;
const MAX_NAME_LENGTH = 64;
const MASK = '••••';

/** Noms de paramètre dont la valeur entière est masquée (sans casse). */
const SENSITIVE_NAME = /token|password|passwd|pwd|secret|api[_-]?key|credential/i;
/** Un seul mot de 32 caractères ou plus ; masqué s'il mêle lettres et chiffres (jeton probable). */
const LONG_WORD = /^[A-Za-z0-9_-]{32,}$/;
/**
 * Contrôles C0, DEL, C1, séparateurs de ligne et de paragraphe, espace de largeur nulle (U+200B) et caractères de direction du
 * texte (U+061C, U+200E, U+200F, U+202A à U+202E, U+2066 à U+2069) : chacun devient une espace, pour qu'une valeur hostile
 * n'inverse pas l'affichage voisin ni ne se cache dans le texte.
 */
const CONTROL_OR_BIDI = new RegExp('[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]', 'g');

const validName = (name: unknown): name is string => typeof name === 'string' && name.length <= MAX_NAME_LENGTH && PARAM_NAME_PATTERN.test(name);

interface DeclaredParam {
  name: string;
  type: string | null;
  required: boolean;
  default: string | undefined;
}

/**
 * Paramètres déclarés par l'instantané de l'action, dans l'ordre ; `null` quand l'instantané n'en a pas de tableau lisible
 * (ancien meta.json, instantané abîmé). Les entrées sans nom valide sont ignorées ; au plus MAX_SCANNED sont lues.
 */
function declaredParams(action: unknown): DeclaredParam[] | null {
  if (!isRecord(action)) return null;
  const list: unknown = action.params;
  if (!Array.isArray(list)) return null;
  const seen = new Set<string>();
  const declared: DeclaredParam[] = [];
  for (let at = 0; at < list.length && at < MAX_SCANNED; at++) {
    const entry: unknown = list[at];
    if (!isRecord(entry) || !validName(entry.name) || seen.has(entry.name)) continue;
    seen.add(entry.name);
    declared.push({
      name: entry.name,
      type: typeof entry.type === 'string' ? entry.type : null,
      required: entry.required === true,
      default: typeof entry.default === 'string' ? entry.default : undefined,
    });
  }
  return declared;
}

/** Valeur nettoyée : contrôles et caractères de direction en espace, espaces réduites à une seule, bords retirés. */
function cleanValue(raw: string): string {
  return raw.replace(CONTROL_OR_BIDI, ' ').replace(/\s+/g, ' ').trim();
}

interface Candidate {
  name: string;
  /** Valeur telle que relue (comparée au défaut). */
  raw: string;
  clean: string;
  /** Début de valeur coupé avant traitement. */
  cutRaw: boolean;
  required: boolean;
  default: string | undefined;
}

function candidateOf(name: string, value: unknown, declared: DeclaredParam | null): Candidate | null {
  if (typeof value !== 'string') return null;
  const cutRaw = value.length > MAX_RAW;
  const clean = cleanValue(cutRaw ? value.slice(0, MAX_RAW) : value);
  if (clean === '') return null;
  return { name, raw: value, clean, cutRaw, required: declared?.required ?? false, default: declared?.default };
}

/** Valeur affichée : secrets masqués, puis bornée à 80 points de code (« … » compris, jamais une moitié de paire). */
function previewValue(candidate: Candidate): { value: string; truncated: boolean } {
  const { name, clean } = candidate;
  if (SENSITIVE_NAME.test(name)) return { value: MASK, truncated: false };
  if (LONG_WORD.test(clean) && /[A-Za-z]/.test(clean) && /[0-9]/.test(clean)) return { value: MASK, truncated: false };
  // Le masquage passe avant la coupure : un secret à cheval sur la frontière ne fuit pas à moitié.
  const points = Array.from(maskSecrets(clean, PREVIEW_MAX));
  const cut = candidate.cutRaw || clean.length > MASK_WINDOW || points.length > PREVIEW_MAX;
  if (!cut) return { value: points.join(''), truncated: false };
  return { value: `${points.slice(0, PREVIEW_MAX - 1).join('').trimEnd()}…`, truncated: true };
}

/**
 * Paramètre principal d'un run (ADR-0034 §1), pour la ligne d'Historique et la recherche. Pure, sans lecture de fichier ni
 * du registre courant. `meta.params` et `meta.action` viennent d'un meta.json modifiable (ADR-0015) : tout est revalidé,
 * rien ne lève, le coût est borné. Aucune valeur n'est interprétée : texte brut, jamais renvoyé au serveur ni en ligne de commande.
 *
 * Règle : parmi les paramètres retenus (nom au motif, valeur textuelle non vide après nettoyage, hors type `questions`,
 * déclarés par l'instantané quand il déclare les siens), dans l'ordre de `meta.action.params` (sinon l'ordre des clés de
 * `meta.params`) : le premier `required`, sinon le premier dont la valeur diffère de son défaut, sinon le premier.
 */
export function paramPreviewOf(meta: Pick<RunMeta, 'params' | 'action'>): RunParamPreview | null {
  // Mémo par objet meta : l'index remplace l'objet à chaque relecture du meta.json, une valeur ne devient donc jamais
  // périmée ; sans lui, un meta forgé (10 000 clés) repaierait son énumération à chaque requête de /api/runs.
  if (typeof meta !== 'object' || meta === null) return computeParamPreview(meta);
  if (PREVIEW_MEMO.has(meta)) return copyPreview(PREVIEW_MEMO.get(meta) ?? null);
  const preview = computeParamPreview(meta);
  PREVIEW_MEMO.set(meta, preview);
  return copyPreview(preview);
}

const PREVIEW_MEMO = new WeakMap<object, RunParamPreview | null>();
const copyPreview = (preview: RunParamPreview | null): RunParamPreview | null => (preview === null ? null : { ...preview });

function computeParamPreview(meta: Pick<RunMeta, 'params' | 'action'>): RunParamPreview | null {
  const params: unknown = (meta as { params?: unknown } | null | undefined)?.params;
  if (!isRecord(params)) return null;
  const declared = declaredParams((meta as { action?: unknown }).action);
  const retained: Candidate[] = [];
  if (declared !== null) {
    for (const param of declared) {
      // Propriété propre seulement : un nom déclaré comme `toString` ou `constructor` ne lit jamais le prototype.
      if (param.type === 'questions' || !Object.hasOwn(params, param.name)) continue;
      const candidate = candidateOf(param.name, params[param.name], param);
      if (candidate !== null) retained.push(candidate);
    }
  } else {
    let scanned = 0;
    for (const name in params) {
      if (++scanned > MAX_SCANNED) break;
      if (!Object.hasOwn(params, name) || !validName(name)) continue;
      const candidate = candidateOf(name, params[name], null);
      if (candidate !== null) retained.push(candidate);
    }
  }
  const main =
    retained.find((candidate) => candidate.required) ??
    retained.find((candidate) => candidate.default === undefined || candidate.raw !== candidate.default) ??
    retained[0];
  if (main === undefined) return null;
  const { value, truncated } = previewValue(main);
  return { name: main.name, value, truncated, others: retained.length - 1 };
}

/**
 * Parcours résolus du registre pour GET /api/actions : id, libellé, fournisseur, étapes dans l'ordre avec leur action
 * résolue (`null` pour un jalon, ou une action qui a quitté le registre) et ses prédécesseurs `after` (infobulle d'action,
 * ADR-0040). Rien d'autre : ni modèles de `params`, ni source. `after` y est toujours posé (le contrat le laisse
 * facultatif pour un serveur plus ancien).
 */
export function journeysView(journeys: readonly Journey[]): (ActionsJourney & { steps: (ActionsJourneyStep & { after: string[] })[] })[] {
  return journeys.map((journey) => ({
    id: journey.id,
    label: journey.label,
    provider: journey.provider,
    steps: journey.steps.map((step) => ({ id: step.id, label: step.label, actionId: step.action ?? null, after: [...step.after] })),
  }));
}

/**
 * Rattachement d'un run à un sujet pour GET /api/runs (règle d'ADR-0029, par `attachmentOf`) : explicite → l'id ; déduit
 * d'une clé Jira → l'id, `subjectInferred: true` ; ambigu ou aucun → `null`. Un sujet explicite supprimé garde son id (le
 * web affiche l'id brut). Index des sujets absent : `null`.
 */
export function subjectFieldsOf(
  meta: Pick<RunMeta, 'params' | 'subjectId'>,
  snapshot: SubjectSnapshot | null,
): { subjectId: string | null; subjectInferred: boolean } {
  if (snapshot === null) return { subjectId: null, subjectInferred: false };
  // Mémo par objet meta ET par instantané (le résultat dépend des deux) : un nouvel instantané recalcule et remplace.
  if (typeof meta !== 'object' || meta === null) return computeSubjectFields(meta, snapshot);
  const memo = FIELDS_MEMO.get(meta);
  if (memo !== undefined && memo.snapshot === snapshot) return { ...memo.fields };
  const fields = computeSubjectFields(meta, snapshot);
  FIELDS_MEMO.set(meta, { snapshot, fields });
  return { ...fields };
}

interface SubjectFields {
  subjectId: string | null;
  subjectInferred: boolean;
}

const FIELDS_MEMO = new WeakMap<object, { snapshot: SubjectSnapshot; fields: SubjectFields }>();

function computeSubjectFields(meta: Pick<RunMeta, 'params' | 'subjectId'>, snapshot: SubjectSnapshot): SubjectFields {
  const attachment = attachmentOf(meta, snapshot);
  if (attachment === null || attachment.kind === 'ambigu') return { subjectId: null, subjectInferred: false };
  return { subjectId: attachment.id, subjectInferred: attachment.kind === 'deduit' };
}

/** Sujets lisibles de l'instantané : actifs d'abord, puis par titre (`localeCompare` fr) ; `[]` sans index. */
export function subjectRefsOf(snapshot: SubjectSnapshot | null): RunsSubjectRef[] {
  if (snapshot === null) return [];
  const rank = (status: string) => (status === 'actif' ? 0 : 1);
  return snapshot.listing.subjects
    .map((subject): RunsSubjectRef => ({ id: subject.id, title: subject.title, status: subject.status }))
    .sort((a, b) => rank(a.status) - rank(b.status) || a.title.localeCompare(b.title, 'fr') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
