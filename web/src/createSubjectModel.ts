// Modèle pur du dialogue « Nouveau sujet » (#38, ADR-0037) : validation des champs, id d'aperçu, clés Jira, lecture des refus.
// Aucune dépendance au DOM ni à api.ts. Les règles copient celles du serveur, qui reste seul juge (CLI `sujet new`) :
//   - limites et motif Jira : src/subjects/store.ts (MAX_SUBJECT_TITLE, MAX_JIRA_KEYS, MAX_DOCUMENTS, JIRA_KEY_PATTERN) ;
//   - URL http(s) : httpUrlProblem de src/registry/schema.ts ;
//   - id : slugify de store.ts et idCandidates de src/subjects/new-id.ts (le web ne peut pas importer `src/`, il embarquerait node).
// test/create-subject-model.test.ts compare ces copies à l'original : si une règle bouge côté serveur, ce test casse.

export const MAX_TITLE = 120;
export const MAX_JIRA_KEYS = 20;
export const MAX_DOCUMENTS = 50;
/** ADR-0029 : PROJET-123, projet en majuscules (20 au plus), numéro sans zéro en tête. */
export const JIRA_KEY_PATTERN = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/;

const CONTROL = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
const CONTROL_OR_SEPARATOR = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_ID = 64;
const LAST_SUFFIX = 9;

/** Points de code, comme `oneLine` du serveur (un emoji compte pour 1). */
const lengthOf = (text: string): number => Array.from(text).length;

// --- Identifiant ---------------------------------------------------------------------------------------------------------

/** Copie de `slugify` (src/subjects/store.ts) : null si le titre ne donne aucun id (emoji seul, nom de périphérique Windows). */
export function slugify(title: string): string | null {
  const slug = title
    .toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/\p{M}+/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 64)
    .replace(/-+$/, '');
  return slug === '' || WINDOWS_DEVICE.test(slug) ? null : slug;
}

function dayStamp(today: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${today.getFullYear()}${two(today.getMonth() + 1)}${two(today.getDate())}`;
}

/** Copie de `idCandidates` (src/subjects/new-id.ts) : base puis base-2 à base-9, base = slug, à défaut `sujet-AAAAMMJJ` (date locale). */
export function idCandidates(title: string, today: Date): string[] {
  const base = slugify(title) ?? `sujet-${dayStamp(today)}`;
  const ids = [base];
  for (let n = 2; n <= LAST_SUFFIX; n++) {
    const suffix = `-${n}`;
    ids.push(`${base.slice(0, MAX_ID - suffix.length).replace(/-+$/, '')}${suffix}`);
  }
  return ids;
}

/** Id montré sous le titre : le premier candidat. Null tant que le titre est vide (rien à déduire). Le suffixe -2, -3… ne se voit qu'à la création. */
export function previewId(title: string, today: Date): string | null {
  const trimmed = title.trim();
  return trimmed === '' ? null : idCandidates(trimmed, today)[0] ?? null;
}

// --- URL -----------------------------------------------------------------------------------------------------------------

/**
 * Copie de `httpUrlProblem` (src/registry/schema.ts), plus la règle du dialogue : pas de « | » (le CLI coupe `titre|url` au
 * dernier « | », le serveur le refuse aussi). Null si l'URL est acceptable.
 */
export function urlProblem(value: string): string | null {
  if (value.length > 2000) return 'URL de 2 000 caractères au plus attendue';
  if (CONTROL_OR_SEPARATOR.test(value) || /\s/.test(value)) return 'URL sans espace ni caractère de contrôle attendue';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'URL http ou https attendue';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'URL http ou https attendue';
  if (url.username !== '' || url.password !== '') return 'URL sans identifiants attendue';
  if (value.includes('|')) return 'URL sans « | » attendue (écrire %7C)';
  return null;
}

// --- Clés Jira -----------------------------------------------------------------------------------------------------------

/** Découpe une saisie sur espace, virgule, point-virgule et saut de ligne ; majuscules ; vides écartés. */
export function splitJiraInput(raw: string): string[] {
  return raw.split(/[\s,;]+/).map((part) => part.trim().toUpperCase()).filter((part) => part !== '');
}

/**
 * Ajoute les clés de la saisie : majuscules automatiques, doublons ignorés, 20 au plus. Une clé mal formée est gardée
 * (le jeton passe en rouge, l'erreur la nomme) plutôt que perdue en silence. `ignored` : clés laissées faute de place.
 */
export function addJiraKeys(current: string[], raw: string): { keys: string[]; ignored: number } {
  const keys = [...current];
  let ignored = 0;
  for (const key of splitJiraInput(raw)) {
    if (keys.includes(key)) continue;
    if (keys.length >= MAX_JIRA_KEYS) {
      ignored++;
      continue;
    }
    keys.push(key);
  }
  return { keys, ignored };
}

// --- Validation ----------------------------------------------------------------------------------------------------------

export interface DocumentRow { title: string; url: string }

export interface CreateSubjectForm {
  title: string;
  /** Parcours choisi ; null tant que rien n'est choisi. */
  journeyId: string | null;
  /** Ids des parcours du registre, dans l'ordre affiché : un seul = choisi d'office. */
  journeyIds: string[];
  jira: string[];
  documents: DocumentRow[];
}

/** Corps de `POST /api/subjects` : minimal, `jira` et `documents` absents quand ils sont vides. */
export interface CreateSubjectPayload {
  title: string;
  journeyId: string;
  jira?: string[];
  documents?: { title: string | null; url: string }[];
}

export type Validation =
  | { ok: true; payload: CreateSubjectPayload }
  | { ok: false; errors: Record<string, string> };

/**
 * Clés d'erreur : `title`, `journeyId`, `jira`, `documents` (résumé : trop de liens, ou nombre de lignes fautives) et
 * `documents.<i>.title` / `documents.<i>.url` par ligne.
 */
export function validateCreateSubject(form: CreateSubjectForm): Validation {
  const errors: Record<string, string> = {};

  const title = form.title.trim();
  if (title === '') errors.title = 'Donnez un titre au sujet : l’identifiant en est tiré.';
  else if (lengthOf(title) > MAX_TITLE) errors.title = `Titre : ${MAX_TITLE} caractères au plus (${lengthOf(title)} saisis).`;
  else if (CONTROL.test(title)) errors.title = 'Titre : une seule ligne, sans caractère de contrôle.';

  let journeyId: string | null = null;
  if (form.journeyIds.length === 0) errors.journeyId = 'Aucun parcours au registre : le sujet ne peut pas être créé.';
  else if (form.journeyIds.length === 1) journeyId = form.journeyIds[0] ?? null;
  else if (form.journeyId === null) errors.journeyId = 'Choisissez un parcours.';
  else if (!form.journeyIds.includes(form.journeyId)) errors.journeyId = 'Ce parcours n’est plus au registre. Choisissez-en un autre.';
  else journeyId = form.journeyId;

  const jira = [...new Set(form.jira)];
  const badKeys = jira.filter((key) => !JIRA_KEY_PATTERN.test(key));
  if (badKeys.length > 0) {
    errors.jira = `${badKeys.join(', ')} ${badKeys.length > 1 ? 'n’ont' : 'n’a'} pas la forme PROJET-123 : lettres majuscules, tiret, numéro sans zéro en tête.`;
  } else if (jira.length > MAX_JIRA_KEYS) {
    errors.jira = `${MAX_JIRA_KEYS} clés Jira au plus (${jira.length} saisies).`;
  }

  const documents: { title: string | null; url: string }[] = [];
  const rows = form.documents.filter((row) => row.title.trim() !== '' || row.url.trim() !== '');
  if (rows.length > MAX_DOCUMENTS) errors.documents = `${MAX_DOCUMENTS} liens au plus (${rows.length} saisis).`;
  let badRows = 0;
  form.documents.forEach((row, index) => {
    const rowTitle = row.title.trim();
    const url = row.url.trim();
    if (rowTitle === '' && url === '') return;
    let bad = false;
    if (url === '') {
      errors[`documents.${index}.url`] = 'Adresse manquante.';
      bad = true;
    } else {
      const problem = urlProblem(url);
      if (problem !== null) {
        errors[`documents.${index}.url`] = `${problem[0]?.toUpperCase() ?? ''}${problem.slice(1)}.`;
        bad = true;
      }
    }
    if (rowTitle !== '' && (lengthOf(rowTitle) > MAX_TITLE || CONTROL.test(rowTitle))) {
      errors[`documents.${index}.title`] = lengthOf(rowTitle) > MAX_TITLE ? `${MAX_TITLE} caractères au plus.` : 'Une seule ligne, sans caractère de contrôle.';
      bad = true;
    }
    if (bad) badRows++;
    else documents.push({ title: rowTitle === '' ? null : rowTitle, url });
  });
  if (badRows > 0 && errors.documents === undefined) errors.documents = badRows > 1 ? `${badRows} liens à corriger.` : '1 lien à corriger.';

  if (Object.keys(errors).length > 0 || journeyId === null) return { ok: false, errors };
  const payload: CreateSubjectPayload = { title, journeyId };
  if (jira.length > 0) payload.jira = jira;
  if (documents.length > 0) payload.documents = documents;
  return { ok: true, payload };
}

export interface OrderedError { field: string; message: string }

/**
 * Les erreurs dans l'ordre de l'écran, pour le résumé focalisé. Les lignes de documents remplacent le résumé `documents`
 * quand il y en a (chaque ligne a son lien) ; sans ligne fautive (trop de liens), le résumé reste.
 */
export function errorOrder(errors: Record<string, string>): OrderedError[] {
  const rowKeys = Object.keys(errors).filter((key) => key.startsWith('documents.')).sort((a, b) => {
    const [ai, aKind] = rowOf(a);
    const [bi, bKind] = rowOf(b);
    return ai - bi || (aKind === 'title' ? -1 : 1) - (bKind === 'title' ? -1 : 1);
  });
  const order: string[] = ['title', 'journeyId', 'jira'];
  if (rowKeys.length === 0) order.push('documents');
  else order.push(...rowKeys);
  return order.filter((field) => errors[field] !== undefined).map((field) => ({ field, message: summaryMessage(field, errors[field] ?? '') }));
}

/** Dans le résumé, une erreur de ligne de document dit de quelle ligne et de quel champ il s'agit ; l'erreur en ligne, elle, est à sa place. */
function summaryMessage(field: string, message: string): string {
  if (!field.startsWith('documents.')) return message;
  const [index, kind] = rowOf(field);
  const text = `${message[0]?.toLowerCase() ?? ''}${message.slice(1)}`;
  return `Lien ${index + 1}, ${kind === 'title' ? 'titre' : 'adresse'} : ${text}`;
}

function rowOf(key: string): [number, string] {
  const [, index, kind] = key.split('.');
  return [Number(index), kind ?? ''];
}

// --- Refus du serveur ----------------------------------------------------------------------------------------------------

export type CreateErrorKind = 'parcours-inconnu' | 'refus' | 'conflit' | 'panne';

export interface CreateErrorView {
  kind: CreateErrorKind;
  title: string;
  message: string;
  /** « Réessayer » a un sens : la panne peut passer, un refus de saisie non. */
  retry: boolean;
}

/**
 * Lit l'erreur de `POST /api/subjects` (structure d'ApiError : `status`, `message`). 400 (corps refusé par le serveur) et 413
 * (corps trop long) : saisie refusée, le message du serveur est repris, jamais de « Réessayer » ; 422 : le CLI refuse une saisie ;
 * 409 : id pris au-delà de -9, ou aucun parcours au registre ; 503 : CLI en panne ; 0 : serveur injoignable ; 429 : porte pleine.
 */
export function describeCreateError(error: unknown): CreateErrorView {
  const status = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : -1;
  const message = error instanceof Error ? error.message : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' ? error.message : String(error);
  if (status === 400 || status === 413) return { kind: 'refus', title: 'Sujet non créé : saisie refusée', message, retry: false };
  if (status === 422) {
    if (/parcours/i.test(message)) {
      return {
        kind: 'parcours-inconnu',
        title: 'Sujet non créé : parcours inconnu',
        message: 'Le parcours a quitté le registre depuis l’ouverture du dialogue. La liste est relue ; vos autres saisies sont gardées.',
        retry: false,
      };
    }
    return { kind: 'refus', title: 'Sujet non créé : saisie refusée', message, retry: false };
  }
  if (status === 409) return { kind: 'conflit', title: 'Sujet non créé', message, retry: false };
  if (status === 429) {
    return { kind: 'panne', title: 'Sujet non créé : trop de lancements en cours', message: 'Rien n’a été écrit dans sujets/. Vos saisies sont gardées ; réessayez dans un instant.', retry: true };
  }
  return {
    kind: 'panne',
    title: 'Sujet non créé : le serveur ne répond pas',
    message: 'Rien n’a été écrit dans sujets/. Vos saisies sont gardées ; réessayez quand le serveur est revenu (bandeau de santé).',
    retry: true,
  };
}
