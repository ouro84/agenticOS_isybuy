// Rattachement d'un sujet à une page Notion (#38, D150, ADR-0037) : `agenticos sujet lier <id> --notion=<url>`. Nouvel
// écrivain de `<subjectsDir>/<id>/sujet.yaml` (ADR-0010), pour la seule ligne `notion`. Le texte est modifié à
// l'emplacement exact de la valeur (positions du Document `yaml`) : commentaires, ordre des clés et mise en forme du
// reste du fichier restent identiques octet pour octet. Rien n'est écrit au premier refus ; la section critique
// (relecture, comparaison, écriture atomique) tient le verrou nommé `subjects`.

import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { isMap, isScalar, parseDocument, stringify } from 'yaml';
import { SUBJECT_ID_PATTERN, httpUrlProblem } from '../registry/schema.ts';
import { acquireQueueLock, LockTimeoutError } from '../runs/lock.ts';
import { notionPageId } from '../runs/todo.ts';
import { writeTextAtomic } from '../runs/store.ts';
import { isReservedName, parseSubject, readSubject, subjectPath, subjectsDir, SUBJECT_FILE } from './store.ts';

/** Hôtes Notion acceptés : ces trois noms exacts (app.notion.com : URL que rend Notion à la création, preuve du 27 novembre 2026) et tout sous-domaine de `notion.site`. Seule exception de coquille neutre (ADR-0001). */
export const NOTION_HOSTS: readonly string[] = ['notion.so', 'www.notion.so', 'app.notion.com'];
export const NOTION_SITE_SUFFIX = '.notion.site';
/** Attente du verrou des sujets : l'écriture dure quelques millisecondes (comme `sujet marquer`). */
export const SUBJECTS_LOCK_WAIT_MS = 5_000;
const REFUSAL = 'Rattachement impossible : ';

/** Ce qui interdit de rattacher cette URL, ou null : https, sans identifiants ni port, hôte Notion, identifiant de page lisible. */
export function notionUrlProblem(url: string): string | null {
  if (typeof url !== 'string') return 'URL attendue';
  const problem = httpUrlProblem(url);
  if (problem !== null) return problem;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') return 'URL https attendue';
  if (parsed.port !== '') return 'URL sans port attendue';
  const host = parsed.hostname.toLowerCase();
  if (!NOTION_HOSTS.includes(host) && !(host.endsWith(NOTION_SITE_SUFFIX) && host.length > NOTION_SITE_SUFFIX.length)) {
    return 'URL d’une page Notion attendue (notion.so, app.notion.com ou notion.site)';
  }
  if (notionPageId(url) === null) return 'URL d’une page Notion attendue (identifiant de page absent)';
  return null;
}

export interface LinkNotionInput {
  id: string;
  url: string;
  dir?: string;
  lockWaitMs?: number;
  /** Point d'injection des tests : appelé après la première lecture, avant la prise du verrou. */
  afterRead?: () => void;
  /** Point d'injection des tests : appelé sous le verrou, juste avant le dernier contrôle des liens et l'écriture. */
  beforeWrite?: () => void;
}
export type LinkNotionResult = { ok: true; url: string } | { ok: false; code: 1 | 2; message: string };

const refuse = (message: string): LinkNotionResult => ({ ok: false, code: 2, message: `${REFUSAL}${message}` });

/** Texte du fichier tel qu'écrit : octets bruts, sans transformation. Lève si illisible. */
const rawBytes = (file: string): Buffer => readFileSync(file);

/**
 * Nouveau texte avec `url` pour la clé `notion`, ou un refus. La valeur est remplacée à sa position (clé présente et
 * vide) ou la ligne `notion: …` est ajoutée en fin de fichier (clé absente), dans la fin de ligne du fichier.
 */
function withNotion(text: string, url: string): { ok: true; text: string } | { ok: false; reason: string } {
  const doc = parseDocument(text, { uniqueKeys: true, prettyErrors: false });
  if (doc.errors.length > 0 || !isMap(doc.contents)) return { ok: false, reason: `${SUBJECT_FILE} illisible` };
  const value = stringify(url, { lineWidth: 0, singleQuote: true }).trimEnd();
  const pair = doc.contents.items.find((item) => isScalar(item.key) && item.key.value === 'notion');
  if (pair === undefined) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    return { ok: true, text: `${text}${text === '' || text.endsWith('\n') ? '' : eol}notion: ${value}${eol}` };
  }
  const node = pair.value;
  if (node === null || node === undefined) return { ok: false, reason: `clé notion sans position dans ${SUBJECT_FILE}` };
  if (!isScalar(node) || (node.value !== null && node.value !== '')) return { ok: false, reason: 'notion est déjà rempli' };
  const range = node.range;
  if (!range) return { ok: false, reason: `clé notion sans position dans ${SUBJECT_FILE}` };
  const [start, end] = range;
  if (start === end) {
    // Valeur absente (`notion:` seul, ou suivi d'un commentaire) : la valeur s'insère juste après les deux-points, avant
    // les espaces et le commentaire éventuels (`notion: # à remplir` devient `notion: 'url' # à remplir`).
    const keyEnd = isScalar(pair.key) && pair.key.range ? pair.key.range[1] : -1;
    const colon = keyEnd < 0 ? -1 : text.indexOf(':', keyEnd);
    if (colon < 0 || colon >= start) return { ok: false, reason: `clé notion sans position dans ${SUBJECT_FILE}` };
    return { ok: true, text: `${text.slice(0, colon + 1)} ${value}${text.slice(colon + 1)}` };
  }
  return { ok: true, text: `${text.slice(0, start)}${value}${text.slice(end)}` };
}

/** Raison pour laquelle l'écriture serait détournée (lien, jonction, chemin réel inattendu), ou null. */
function linkProblem(dir: string, id: string, file: string): string | null {
  try {
    const folder = path.dirname(file);
    if (lstatSync(folder).isSymbolicLink()) return 'lien refusé : le dossier du sujet est un lien symbolique ou une jonction';
    if (lstatSync(file).isSymbolicLink()) return `lien refusé : ${SUBJECT_FILE} est un lien symbolique`;
    if (realpathSync.native(folder) !== path.join(realpathSync.native(dir), id)) return 'chemin du sujet inattendu : le dossier ne se trouve pas sous celui des sujets';
    return null;
  } catch (error) {
    return `sujet illisible : ${id} (${(error as NodeJS.ErrnoException).code ?? 'erreur de lecture'})`;
  }
}

export async function linkNotion(input: LinkNotionInput): Promise<LinkNotionResult> {
  const dir = input.dir ?? subjectsDir();
  const { id, url } = input;
  // 1. formes
  if (typeof id !== 'string' || !SUBJECT_ID_PATTERN.test(id) || isReservedName(id)) return refuse(`id de sujet invalide : ${JSON.stringify(String(id).slice(0, 80))}`);
  const urlProblem = notionUrlProblem(url);
  if (urlProblem !== null) return refuse(urlProblem);
  // 2. sujet lisible (readSubject refuse un dossier ou un sujet.yaml lien symbolique ou jonction), actif
  const checkSubject = (): LinkNotionResult | null => {
    const read = readSubject(id, dir);
    if (read === null) return refuse(`sujet introuvable : ${id}`);
    if (!read.ok) return refuse(`sujet illisible : ${id} (${read.error})`);
    if (read.subject.status !== 'actif') return refuse(`le sujet ${id} est clos`);
    return null;
  };
  const first = checkSubject();
  if (first !== null) return first;
  const file = subjectPath(id, SUBJECT_FILE, dir);
  let before: Buffer;
  try {
    before = rawBytes(file);
  } catch (error) {
    return refuse(`sujet illisible : ${id} (${(error as NodeJS.ErrnoException).code ?? 'erreur de lecture'})`);
  }
  input.afterRead?.();
  // 3. sous le verrou des sujets : mêmes octets qu'à la première lecture, sinon quelqu'un a écrit entre-temps
  let lock;
  try {
    lock = await acquireQueueLock({ name: 'subjects', lockDir: dir, waitMs: input.lockWaitMs ?? SUBJECTS_LOCK_WAIT_MS });
  } catch (error) {
    if (error instanceof LockTimeoutError) return { ok: false, code: 1, message: `${REFUSAL}${error.message}` };
    throw error;
  }
  try {
    const again = checkSubject();
    if (again !== null) return again;
    let current: Buffer;
    try {
      current = rawBytes(file);
    } catch (error) {
      return refuse(`sujet illisible : ${id} (${(error as NodeJS.ErrnoException).code ?? 'erreur de lecture'})`);
    }
    if (!current.equals(before)) return refuse(`${SUBJECT_FILE} a changé pendant le rattachement, rien n’est écrit : réessayer`);
    // readSubject a validé l'encodage (UTF-8, ou BOM retiré) : le BOM éventuel est gardé tel quel.
    const bom = current.length >= 3 && current[0] === 0xef && current[1] === 0xbb && current[2] === 0xbf;
    const text = new TextDecoder('utf-8').decode(bom ? current.subarray(3) : current);
    const next = withNotion(text, url);
    if (!next.ok) return refuse(next.reason);
    const newText = `${bom ? '﻿' : ''}${next.text}`;
    // Garde : le résultat doit se relire en sujet valide portant exactement cette URL.
    const check = parseSubject(id, newText);
    if (!check.ok || check.subject.notion !== url) return refuse(`${SUBJECT_FILE} ne peut pas recevoir cette URL sans devenir illisible, rien n’est écrit`);
    // S2 : dernier contrôle juste avant l'écriture. Ni le dossier ni le fichier ne sont un lien (symbolique ou jonction), et
    // le dossier réel est bien celui attendu sous le dossier des sujets : un remplacement après la lecture ne détourne pas l'écriture.
    input.beforeWrite?.();
    const swapped = linkProblem(dir, id, file);
    if (swapped !== null) return refuse(swapped);
    try {
      writeTextAtomic(file, newText);
    } catch (error) {
      return { ok: false, code: 1, message: `${REFUSAL}écriture impossible (${(error as NodeJS.ErrnoException).code ?? 'erreur'})` };
    }
    return { ok: true, url };
  } finally {
    lock.release();
  }
}
