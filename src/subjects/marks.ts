// Marques d'étape d'un sujet (ADR-0032) : `<subjectsDir>/<id>/etapes.json`, lues ici, écrites seulement par la
// commande `agenticos sujet marquer` (ADR-0010). Le fichier est une donnée synchronisée, donc modifiable par un tiers
// (ADR-0015) : mêmes gardes de lecture que `sujet.yaml` (lien refusé, taille bornée avant lecture, UTF-8 strict).

import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import { isReservedName, subjectsDir } from './store.ts';

export const STEP_MARKS_FILE = 'etapes.json';
export const MAX_STEP_MARKS = 100;
export const MAX_STEP_MARKS_BYTES = 16 * 1024;

export type StepMarkState = 'fait' | 'sans-objet';
export interface StepMark { state: StepMarkState; at: string }
export type StepMarksRead =
  | { ok: true; marks: Record<string, StepMark>; warnings: string[] }
  | { ok: false; error: string };

const STATES: readonly string[] = ['fait', 'sans-objet'];
/** Date ISO 8601 complète (jour, heure, fuseau) : la forme que le CLI écrit. */
const ISO_DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:[.][0-9]+)?)?(?:Z|[+-][0-9]{2}:[0-9]{2})$/;
const CONTROL = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code ?? 'erreur de lecture';
/** Clé telle qu'un message peut la citer : courte, sans contrôle. */
export const shown = (key: string, max = 40) => JSON.stringify(Array.from(key.replace(CONTROL, '?')).slice(0, max).join(''));

/** Pure : valide un texte d'etapes.json. Fichier inutilisable : `ok: false` ; entrée mal formée : ignorée, avertissement. */
export function parseStepMarks(text: string): StepMarksRead {
  const fail = (error: string): StepMarksRead => ({ ok: false, error });
  if (Buffer.byteLength(text, 'utf8') > MAX_STEP_MARKS_BYTES) return fail(`fichier trop grand (plus de ${MAX_STEP_MARKS_BYTES / 1024} Ko)`);
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return fail('JSON illisible');
  }
  if (!isRecord(data)) return fail('la racine doit être un objet');
  if (data.schemaVersion !== 1) return fail('schemaVersion 1 attendue');
  if (!isRecord(data.marks)) return fail('marks : objet attendu');
  const keys = Object.keys(data.marks);
  if (keys.length > MAX_STEP_MARKS) return fail(`${keys.length} marques, ${MAX_STEP_MARKS} au plus`);
  const marks: Record<string, StepMark> = {};
  const warnings: string[] = [];
  for (const key of keys) {
    const entry = data.marks[key];
    if (!SUBJECT_ID_PATTERN.test(key)) warnings.push(`marque ${shown(key)} ignorée (identifiant d'étape invalide)`);
    else if (!isRecord(entry)) warnings.push(`marque ${shown(key)} ignorée (objet { state, at } attendu)`);
    else if (typeof entry.state !== 'string' || !STATES.includes(entry.state)) warnings.push(`marque ${shown(key)} ignorée (état fait ou sans-objet attendu)`);
    else if (typeof entry.at !== 'string' || !ISO_DATE.test(entry.at) || Number.isNaN(Date.parse(entry.at))) warnings.push(`marque ${shown(key)} ignorée (date ISO attendue)`);
    else marks[key] = { state: entry.state as StepMarkState, at: entry.at };
  }
  return { ok: true, marks, warnings };
}

/** Fichier absent : aucune marque. Jamais d'exception ; jamais un chemin absolu dans un message. */
export function readStepMarks(id: string, dir: string = subjectsDir(), lstat: typeof lstatSync = lstatSync): StepMarksRead {
  if (typeof id !== 'string' || !SUBJECT_ID_PATTERN.test(id) || isReservedName(id)) return { ok: false, error: 'id de sujet invalide' };
  const none: StepMarksRead = { ok: true, marks: {}, warnings: [] };
  const unreadable = (error: string): StepMarksRead => ({ ok: false, error });
  const folder = path.join(dir, id);
  try {
    let stats;
    try {
      stats = lstat(folder);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ENOENT' || code === 'ENOTDIR') return none;
      return unreadable(`dossier illisible (${code})`);
    }
    if (stats.isSymbolicLink()) return unreadable('lien refusé : le dossier du sujet est un lien symbolique ou une jonction');
    if (!stats.isDirectory()) return none;
    if (path.basename(realpathSync.native(folder)) !== id) return none;
    const file = path.join(folder, STEP_MARKS_FILE);
    try {
      stats = lstat(file);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ENOENT' || code === 'ENOTDIR') return none;
      return unreadable(`${STEP_MARKS_FILE} illisible (${code})`);
    }
    if (stats.isSymbolicLink()) return unreadable(`lien refusé : ${STEP_MARKS_FILE} est un lien symbolique`);
    if (!stats.isFile()) return unreadable(`${STEP_MARKS_FILE} n'est pas un fichier`);
    if (stats.size > MAX_STEP_MARKS_BYTES) return unreadable(`fichier trop grand (plus de ${MAX_STEP_MARKS_BYTES / 1024} Ko)`);
    const bytes = readFileSync(file);
    if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
      return unreadable('fichier en UTF-16, à réenregistrer en UTF-8');
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return unreadable('encodage non UTF-8, à réenregistrer en UTF-8');
    }
    return parseStepMarks(text);
  } catch (error) {
    return unreadable(`lecture impossible (${errorCode(error)})`);
  }
}

/** Texte écrit par le CLI : clés triées, deux espaces, saut de ligne final. parseStepMarks(serializeStepMarks(m)) rend m. */
export function serializeStepMarks(marks: Record<string, StepMark>): string {
  const sorted: Record<string, StepMark> = {};
  for (const key of Object.keys(marks).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) sorted[key] = { state: marks[key].state, at: marks[key].at };
  return JSON.stringify({ schemaVersion: 1, marks: sorted }, null, 2) + '\n';
}
