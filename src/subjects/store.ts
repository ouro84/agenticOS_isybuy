// Sujets d'iZy OS (ADR-0029) : un dossier par sujet, `<subjectsDir>/<id>/sujet.yaml`. Fichiers = vérité (ADR-0003).
//
// Écrivains (ADR-0010) : `createSubject` (CLI `sujet new`) crée le dossier en exclusif puis écrit le fichier ; ensuite
// Arnaud le modifie à la main. Le serveur et le worker ne l'écrivent jamais.
// `sujet.yaml` est une donnée synchronisée, donc modifiable par un tiers (ADR-0015) : tout est revalidé à la lecture,
// jamais un chemin absolu dans un message, jamais un lien symbolique ou une jonction suivi.

import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { parseDocument, stringify } from 'yaml';
import { currentConfig } from '../config.ts';
import { SUBJECT_ID_PATTERN, httpUrlProblem } from '../registry/schema.ts';
import { writeTextAtomic } from '../runs/store.ts';
import { STEP_MARKS_FILE } from './marks.ts';

export const SUBJECT_FILE = 'sujet.yaml';
export const JIRA_KEY_PATTERN = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/;
export const SUBJECT_STATUSES = ['actif', 'clos'] as const;
export type SubjectStatus = (typeof SUBJECT_STATUSES)[number];
export const MAX_SUBJECT_BYTES = 64 * 1024;
export const MAX_SUBJECT_TITLE = 120;
export const MAX_JIRA_KEYS = 20;
export const MAX_DOCUMENTS = 50;
/** Au-delà, les dossiers suivants (ordre alphabétique) sont ignorés avec un problème de liste. */
export const MAX_SUBJECTS = 500;
/** Avertissements de lecture par champ (clés Jira, documents) ; le reste tient en une ligne « … et N autres ». */
export const MAX_WARNINGS_PER_FIELD = 10;

const KNOWN_KEYS = ['titre', 'parcours', 'notion', 'jira', 'documents', 'statut', 'createdAt'];
const CONTROL = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export interface SubjectDocument { title: string | null; url: string }
export interface Subject {
  id: string;                 // nom du dossier
  title: string;              // titre
  journeyId: string;          // parcours
  notion: string | null;
  jira: string[];
  documents: SubjectDocument[];
  status: SubjectStatus;      // statut
  createdAt: string | null;
  /** Avertissements de lecture (champ ignoré) ; le sujet reste utilisable. */
  warnings: string[];
}
export type SubjectRead = { ok: true; subject: Subject } | { ok: false; id: string; error: string };
export interface SubjectListing {
  subjects: Subject[];                         // tri : id croissant
  invalid: { id: string; error: string }[];    // sujet.yaml illisible
  /** Dossier illisible, nom de dossier hors motif, plafond atteint : jamais un chemin absolu. */
  issues: string[];
}

/** `AGENTICOS_SUBJECTS_DIR` résolu, sinon `subjectsDir` de la configuration. Relu à chaque appel comme runsDir(). */
export function subjectsDir(): string {
  const override = process.env.AGENTICOS_SUBJECTS_DIR;
  return override ? path.resolve(override) : currentConfig().values.subjectsDir;
}

/** Nom de périphérique Windows (con, prn, aux, nul, com1-9, lpt1-9). */
export function isReservedName(id: string): boolean {
  return WINDOWS_DEVICE.test(id);
}

/** Id valide : motif et pas un nom de périphérique Windows. */
function isSubjectId(id: unknown): id is string {
  return typeof id === 'string' && SUBJECT_ID_PATTERN.test(id) && !isReservedName(id);
}

/** Chemin d'un sujet ; lève si `id` est hors motif. */
export function subjectPath(id: string, file?: string, dir: string = subjectsDir()): string {
  if (!isSubjectId(id)) throw new Error('id de sujet invalide');
  return file ? path.join(dir, id, file) : path.join(dir, id);
}

/** Nom de dossier tel qu'un message peut le citer : court, sans contrôle. */
function shownName(name: string): string {
  return JSON.stringify(Array.from(name.replace(CONTROL, '?')).slice(0, 40).join(''));
}

/** Code d'erreur système seul : le message cite le chemin absolu. */
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code ?? 'erreur de lecture';

/** Titre ou libellé : texte, une ligne, 1 à `max` caractères après trim, sans contrôle. Rend le texte nettoyé ou une raison. */
function oneLine(value: unknown, max: number): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof value !== 'string') return { ok: false, reason: 'texte attendu' };
  const trimmed = value.trim();
  const length = Array.from(trimmed).length;
  if (length === 0) return { ok: false, reason: 'texte non vide attendu' };
  if (length > max) return { ok: false, reason: `${max} caractères au plus attendus` };
  if (CONTROL.test(trimmed)) return { ok: false, reason: 'une seule ligne, sans caractère de contrôle, attendue' };
  return { ok: true, value: trimmed };
}

/** URL du sujet (Notion, document) : http(s) sans identifiants, 2 000 caractères au plus. */
function urlOf(value: unknown): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof value !== 'string') return { ok: false, reason: 'texte attendu' };
  const trimmed = value.trim();
  const problem = httpUrlProblem(trimmed);
  return problem === null ? { ok: true, value: trimmed } : { ok: false, reason: problem };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Pure : valide un texte de sujet.yaml (id déjà validé). */
export function parseSubject(id: string, text: string): SubjectRead {
  const fail = (error: string): SubjectRead => ({ ok: false, id, error });
  if (Buffer.byteLength(text, 'utf8') > MAX_SUBJECT_BYTES) return fail(`fichier trop grand (plus de ${MAX_SUBJECT_BYTES / 1024} Ko)`);
  let data: unknown;
  try {
    const doc = parseDocument(text.replace(/^﻿/, ''), { uniqueKeys: true, prettyErrors: false });
    if (doc.errors.length > 0) {
      const line = doc.errors[0].linePos?.[0]?.line;
      return fail(`YAML illisible${line ? ` ligne ${line}` : ''}`);
    }
    data = doc.toJS({ maxAliasCount: 20 });
  } catch {
    return fail('YAML illisible');
  }
  if (!isRecord(data)) return fail('la racine doit être une table de clés');

  const title = oneLine(data.titre, MAX_SUBJECT_TITLE);
  if (!title.ok) return fail(`titre : ${title.reason}`);
  if (typeof data.parcours !== 'string' || !SUBJECT_ID_PATTERN.test(data.parcours)) return fail('parcours : identifiant de parcours attendu (minuscules, chiffres, tirets)');
  if (!(SUBJECT_STATUSES as readonly string[]).includes(data.statut as string)) return fail('statut : actif ou clos attendu');

  const warnings: string[] = [];
  for (const key of Object.keys(data)) {
    if (!KNOWN_KEYS.includes(key)) warnings.push(`clé inconnue ${shownName(key)} ignorée`);
  }

  let notion: string | null = null;
  if (data.notion !== undefined && data.notion !== null && data.notion !== '') {
    const checked = urlOf(data.notion);
    if (checked.ok) notion = checked.value;
    else warnings.push(`notion ignorée (${checked.reason})`);
  }

  const jira: string[] = [];
  if (data.jira !== undefined && data.jira !== null) {
    if (!Array.isArray(data.jira)) {
      warnings.push('jira ignorée (liste de clés attendue)');
    } else {
      let dropped = 0;
      let badKeys = 0;
      for (const key of data.jira) {
        if (typeof key !== 'string' || !JIRA_KEY_PATTERN.test(key)) {
          badKeys++;
          if (badKeys <= MAX_WARNINGS_PER_FIELD) warnings.push(`clé Jira ${shownName(String(key))} ignorée (forme PROJET-123 attendue)`);
        } else if (jira.includes(key)) {
          // doublon retiré sans bruit
        } else if (jira.length >= MAX_JIRA_KEYS) {
          dropped++;
        } else {
          jira.push(key);
        }
      }
      if (badKeys > MAX_WARNINGS_PER_FIELD) warnings.push(`… et ${badKeys - MAX_WARNINGS_PER_FIELD} autres clés Jira ignorées`);
      if (dropped > 0) warnings.push(`${dropped} clé(s) Jira au-delà de ${MAX_JIRA_KEYS} ignorée(s)`);
    }
  }

  const documents: SubjectDocument[] = [];
  if (data.documents !== undefined && data.documents !== null) {
    if (!Array.isArray(data.documents)) {
      warnings.push('documents ignorés (liste attendue)');
    } else {
      let badDocs = 0;
      data.documents.forEach((item, index) => {
        if (documents.length >= MAX_DOCUMENTS) {
          if (index === MAX_DOCUMENTS) warnings.push(`documents au-delà de ${MAX_DOCUMENTS} ignorés`);
          return;
        }
        const url = isRecord(item) ? urlOf(item.url) : null;
        let docTitle: string | null = null;
        let titleProblem: string | null = null;
        if (isRecord(item) && item.titre !== undefined && item.titre !== null && item.titre !== '') {
          const checked = oneLine(item.titre, MAX_SUBJECT_TITLE);
          if (checked.ok) docTitle = checked.value;
          else titleProblem = checked.reason;
        }
        if (url === null || !url.ok) {
          if (++badDocs <= MAX_WARNINGS_PER_FIELD) warnings.push(`document ${index + 1} ignoré (${url === null ? 'table { titre, url } attendue' : url.reason})`);
        } else if (titleProblem !== null) {
          if (++badDocs <= MAX_WARNINGS_PER_FIELD) warnings.push(`document ${index + 1} ignoré (titre : ${titleProblem})`);
        } else {
          documents.push({ title: docTitle, url: url.value });
        }
      });
      if (badDocs > MAX_WARNINGS_PER_FIELD) warnings.push(`… et ${badDocs - MAX_WARNINGS_PER_FIELD} autres documents ignorés`);
    }
  }

  let createdAt: string | null = null;
  if (data.createdAt !== undefined && data.createdAt !== null) {
    if (typeof data.createdAt === 'string' && !Number.isNaN(Date.parse(data.createdAt))) createdAt = data.createdAt;
    else warnings.push('createdAt ignorée (date ISO attendue)');
  }

  return {
    ok: true,
    subject: { id, title: title.value, journeyId: data.parcours, notion, jira, documents, status: data.statut as SubjectStatus, createdAt, warnings },
  };
}

/** null : dossier ou fichier absent ; sinon lu (illisible compris). Jamais d'exception. */
export function readSubject(id: string, dir: string = subjectsDir(), lstat: typeof lstatSync = lstatSync): SubjectRead | null {
  if (!isSubjectId(id)) return null;
  const folder = path.join(dir, id);
  const unreadable = (error: string): SubjectRead => ({ ok: false, id, error });
  try {
    let stats;
    try {
      stats = lstat(folder);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ENOENT' || code === 'ENOTDIR') return null;
      return unreadable(`dossier illisible (${code})`);
    }
    if (stats.isSymbolicLink()) return unreadable('lien refusé : le dossier du sujet est un lien symbolique ou une jonction');
    if (!stats.isDirectory()) return null;
    // NTFS ignore la casse : `abc` ouvrirait le dossier `ABC`, que listSubjects écarte. Le nom réel doit être l'id exact.
    if (path.basename(realpathSync.native(folder)) !== id) return null;
    const file = path.join(folder, SUBJECT_FILE);
    try {
      stats = lstat(file);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ENOENT' || code === 'ENOTDIR') return null;
      return unreadable(`${SUBJECT_FILE} illisible (${code})`);
    }
    if (stats.isSymbolicLink()) return unreadable(`lien refusé : ${SUBJECT_FILE} est un lien symbolique`);
    if (!stats.isFile()) return unreadable(`${SUBJECT_FILE} n'est pas un fichier`);
    if (stats.size > MAX_SUBJECT_BYTES) return unreadable(`fichier trop grand (plus de ${MAX_SUBJECT_BYTES / 1024} Ko)`);
    const bytes = readFileSync(file);
    if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
      return unreadable('fichier en UTF-16, à réenregistrer en UTF-8');
    }
    let text: string;
    try {
      // `fatal` : un octet invalide lève ; le BOM UTF-8 est retiré par le décodeur.
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return unreadable('encodage non UTF-8, à réenregistrer en UTF-8');
    }
    return parseSubject(id, text);
  } catch (error) {
    return unreadable(`lecture impossible (${errorCode(error)})`);
  }
}

/** Entrées du dossier des sujets : sous-dossiers (ou liens) seulement, ordre alphabétique ; null si le dossier n'existe pas. */
function listFolders(dir: string): { names: string[]; error: string | null } | null {
  try {
    const names = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => entry.name)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return { names, error: null };
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    return { names: [], error: `dossier des sujets illisible (${code})` };
  }
}

/** Jamais d'exception ; dossier absent : listing vide sans problème. */
export function listSubjects(dir: string = subjectsDir()): SubjectListing {
  const listing: SubjectListing = { subjects: [], invalid: [], issues: [] };
  const folders = listFolders(dir);
  if (folders === null) return listing;
  if (folders.error !== null) {
    listing.issues.push(folders.error);
    return listing;
  }
  let skippedOverCap = 0;
  let counted = 0;
  for (const name of folders.names) {
    if (!isSubjectId(name)) {
      listing.issues.push(`dossier ignoré : nom ${shownName(name)} invalide (minuscules, chiffres et tirets, 64 au plus, pas un nom réservé)`);
      continue;
    }
    if (counted >= MAX_SUBJECTS) {
      skippedOverCap++;
      continue;
    }
    counted++;
    const read = readSubject(name, dir);
    if (read === null) listing.issues.push(`dossier ${name} sans ${SUBJECT_FILE}`);
    else if (read.ok) listing.subjects.push(read.subject);
    else listing.invalid.push({ id: name, error: read.error });
  }
  if (skippedOverCap > 0) listing.issues.push(`plafond de ${MAX_SUBJECTS} sujets atteint : ${skippedOverCap} dossier(s) ignoré(s)`);
  return listing;
}

/** Marques d'étape (ADR-0032) : mtime et taille d'etapes.json ; fichier absent : suffixe vide, autre erreur : son code. */
function marksSignature(folder: string): string {
  try {
    const stats = lstatSync(path.join(folder, STEP_MARKS_FILE));
    return `|${stats.isSymbolicLink() ? 'L' : ''}${stats.mtimeMs}:${stats.size}`;
  } catch (error) {
    const code = errorCode(error);
    return code === 'ENOENT' || code === 'ENOTDIR' ? '' : `|-${code}`;
  }
}

/** Signature du dossier (noms des sous-dossiers, mtime et taille de chaque sujet.yaml et de chaque etapes.json) pour le cache du serveur. */
export function subjectsSignature(dir: string = subjectsDir()): string {
  const folders = listFolders(dir);
  if (folders === null) return 'absent';
  if (folders.error !== null) return 'erreur';
  const parts: string[] = [];
  let counted = 0;
  for (const name of folders.names) {
    if (!isSubjectId(name)) {
      parts.push(`${name}:?`);
      continue;
    }
    // Même plafond que listSubjects : au-delà, un dossier de plus ne change pas la liste.
    if (counted >= MAX_SUBJECTS) {
      parts.push('plafond');
      break;
    }
    counted++;
    try {
      // lstat : un lien change de nature (et de signature) sans que la cible compte.
      const folder = lstatSync(path.join(dir, name));
      const stats = lstatSync(path.join(dir, name, SUBJECT_FILE));
      parts.push(`${name}:${folder.isSymbolicLink() ? 'L' : ''}${stats.isSymbolicLink() ? 'L' : ''}${stats.mtimeMs}:${stats.size}${marksSignature(path.join(dir, name))}`);
    } catch (error) {
      parts.push(`${name}:-${errorCode(error)}`);
    }
  }
  return parts.join('|');
}

/** Slug d'un titre (accents retirés, œ→oe, æ→ae, ß→ss, autres caractères → `-`, 64 au plus, sans `-` final) ; null s'il est vide ou nom de périphérique Windows. */
export function slugify(title: string): string | null {
  const slug = title
    .toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/\p{M}+/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 64)
    .replace(/-+$/, '');
  return slug === '' || isReservedName(slug) ? null : slug;
}

export interface NewSubject { title: string; journeyId: string; notion?: string | null; jira?: string[]; documents?: SubjectDocument[]; id?: string }

/**
 * Valeur de `--document` : `<url>` ou `<titre>|<url>`. Le titre est tout ce qui précède le DERNIER `|` (il peut donc en
 * contenir) ; l'URL n'en contient jamais (un `|` d'URL s'écrit `%7C`). Forme non ambiguë, sans échappement.
 */
export function parseDocumentOption(raw: string): SubjectDocument | { error: string } {
  const cut = raw.lastIndexOf('|');
  const url = urlOf(cut < 0 ? raw : raw.slice(cut + 1));
  if (!url.ok) return { error: url.reason };
  if (cut < 0) return { title: null, url: url.value };
  const title = oneLine(raw.slice(0, cut), MAX_SUBJECT_TITLE);
  if (!title.ok) return { error: `titre : ${title.reason}` };
  return { title: title.value, url: url.value };
}
export type CreateSubjectResult =
  | { ok: true; subject: Subject; file: string }
  | { ok: false; code: 'invalid' | 'taken' | 'io'; error: string };

const HEADER = '# Sujet iZy OS (ADR-0029). Modifiable à la main ; l\'identifiant est le nom du dossier.\n';

/** Texte YAML écrit par le CLI (commentaire de tête compris) ; parseSubject(id, serializeSubject(s)) rend s. */
export function serializeSubject(subject: Subject): string {
  const scalar = { lineWidth: 0, singleQuote: true } as const;
  const flow = { ...scalar, collectionStyle: 'flow' } as const;
  const eol = String.fromCharCode(10);
  const line = (key: string, value: unknown, options: Record<string, unknown> = scalar) => `${key}: ${stringify(value, options).trimEnd()}${eol}`;
  const documentLine = (doc: SubjectDocument) => `  - ${stringify(doc.title === null ? { url: doc.url } : { titre: doc.title, url: doc.url }, flow).trimEnd()}${eol}`;
  const documents = subject.documents.length === 0 ? `documents: []${eol}` : `documents:${eol}${subject.documents.map(documentLine).join('')}`;
  return HEADER
    + line('titre', subject.title)
    + line('parcours', subject.journeyId)
    + line('notion', subject.notion ?? '')
    + line('jira', subject.jira, { ...flow, flowCollectionPadding: false })
    + documents
    + line('statut', subject.status)
    + (subject.createdAt === null ? '' : line('createdAt', subject.createdAt));
}

/** mkdir exclusif du dossier puis écriture atomique (writeTextAtomic) ; dossier retiré si l'écriture échoue. */
export function createSubject(input: NewSubject, options: { knownJourney: (id: string) => boolean; dir?: string; now?: () => Date }): CreateSubjectResult {
  const dir = options.dir ?? subjectsDir();
  const invalid = (error: string): CreateSubjectResult => ({ ok: false, code: 'invalid', error });
  const title = oneLine(input.title, MAX_SUBJECT_TITLE);
  if (!title.ok) return invalid(`titre : ${title.reason}`);
  if (typeof input.journeyId !== 'string' || !SUBJECT_ID_PATTERN.test(input.journeyId) || !options.knownJourney(input.journeyId)) {
    return invalid(`parcours inconnu : ${shownName(String(input.journeyId)).slice(1, -1)}`);
  }
  let notion: string | null = null;
  if (input.notion !== undefined && input.notion !== null && input.notion !== '') {
    const checked = urlOf(input.notion);
    if (!checked.ok) return invalid(`notion : ${checked.reason}`);
    notion = checked.value;
  }
  const jira: string[] = [];
  for (const key of input.jira ?? []) {
    if (typeof key !== 'string' || !JIRA_KEY_PATTERN.test(key)) return invalid(`clé Jira refusée : ${shownName(String(key))} (forme PROJET-123 attendue)`);
    if (!jira.includes(key)) jira.push(key);
  }
  if (jira.length > MAX_JIRA_KEYS) return invalid(`${MAX_JIRA_KEYS} clés Jira au plus`);
  const documents: SubjectDocument[] = [];
  const given = input.documents ?? [];
  if (given.length > MAX_DOCUMENTS) return invalid(`${MAX_DOCUMENTS} documents au plus`);
  for (const [index, doc] of given.entries()) {
    const url = urlOf(doc?.url);
    if (!url.ok) return invalid(`document ${index + 1} : ${url.reason}`);
    let docTitle: string | null = null;
    if (doc.title !== null && doc.title !== undefined) {
      const checked = oneLine(doc.title, MAX_SUBJECT_TITLE);
      if (!checked.ok) return invalid(`document ${index + 1} : titre : ${checked.reason}`);
      docTitle = checked.value;
    }
    documents.push({ title: docTitle, url: url.value });
  }
  let id: string;
  if (input.id !== undefined) {
    if (!isSubjectId(input.id)) return invalid('id de sujet invalide (minuscules, chiffres et tirets, 64 au plus, pas un nom réservé)');
    id = input.id;
  } else {
    const slug = slugify(title.value);
    if (slug === null) return invalid('aucun id déduit du titre : --id attendu');
    id = slug;
  }
  const subject: Subject = {
    id, title: title.value, journeyId: input.journeyId, notion, jira, documents, status: 'actif',
    createdAt: (options.now ?? (() => new Date()))().toISOString(), warnings: [],
  };
  const folder = path.join(dir, id);
  try {
    mkdirSync(dir, { recursive: true });
  } catch (error) {
    return { ok: false, code: 'io', error: `création du dossier des sujets impossible (${errorCode(error)})` };
  }
  try {
    // Non récursif : un id déjà pris échoue, deux créations simultanées ne s'écrasent jamais.
    mkdirSync(folder);
  } catch (error) {
    const code = errorCode(error);
    if (code === 'EEXIST') return { ok: false, code: 'taken', error: `Sujet déjà existant : ${id}` };
    return { ok: false, code: 'io', error: `création du dossier impossible (${code})` };
  }
  const file = path.join(folder, SUBJECT_FILE);
  try {
    writeTextAtomic(file, serializeSubject(subject));
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    return { ok: false, code: 'io', error: `écriture de ${SUBJECT_FILE} impossible (${errorCode(error)})` };
  }
  return { ok: true, subject, file };
}

/** Rattachement explicite (--sujet) : motif, présent, lisible, actif. */
export function attachableSubject(id: string, dir: string = subjectsDir()): { ok: true; subject: Subject } | { ok: false; error: string } {
  if (typeof id !== 'string' || !SUBJECT_ID_PATTERN.test(id)) return { ok: false, error: '--sujet : id de sujet invalide' };
  const read = readSubject(id, dir);
  if (read === null) return { ok: false, error: `Sujet introuvable : ${id}` };
  if (!read.ok) return { ok: false, error: `Sujet illisible : ${id} (${read.error})` };
  if (read.subject.status === 'clos') return { ok: false, error: `Sujet clos : ${id}` };
  return { ok: true, subject: read.subject };
}

/** Héritage (Rejouer, Continuer) d'une valeur lue dans un meta.json : motif, présent, lisible (clos accepté). */
export function inheritedSubject(raw: unknown, dir: string = subjectsDir()): { subjectId: string | null; warning: string | null } {
  if (typeof raw !== 'string' || !SUBJECT_ID_PATTERN.test(raw)) return { subjectId: null, warning: null };
  const read = readSubject(raw, dir);
  if (read === null) return { subjectId: null, warning: `Avertissement : sujet ${raw} du run d'origine introuvable : run non rattaché` };
  if (!read.ok) return { subjectId: null, warning: `Avertissement : sujet ${raw} du run d'origine illisible (${read.error}) : run non rattaché` };
  return { subjectId: raw, warning: null };
}
