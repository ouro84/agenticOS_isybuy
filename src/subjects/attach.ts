// Écrivain des pièces jointes d'un sujet (#76, ADR-0044) : `agenticos sujet attach`. Ajoute un lien à `documents` de
// `<subjectsDir>/<id>/sujet.yaml` (Document `yaml` : commentaires et ordre des clés gardés) ou copie un fichier dans
// `<subjectsDir>/<id>/pj/`. Seul écrivain de `pj/`. Même protocole que `sujet lier` (ADR-0037) : sujet lisible et actif,
// relecture octet à octet sous le verrou `subjects`, lstat et realpath avant l'écriture. Rien n'est écrit au premier refus.

import { randomUUID } from 'node:crypto';
import { copyFileSync, constants, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { isMap, isScalar, isSeq, parseDocument, stringify } from 'yaml';
import { SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import { acquireQueueLock, LockTimeoutError } from '../runs/lock.ts';
import { writeTextAtomic } from '../runs/store.ts';
import { blockedExtension, cleanAttachmentName, MAX_ATTACHMENT_BYTES, PJ_DIR, uniqueAttachmentName } from './attachments.ts';
import { isReservedName, MAX_DOCUMENTS, parseDocumentOption, parseSubject, readSubject, subjectPath, subjectsDir, SUBJECT_FILE } from './store.ts';
import { SUBJECTS_LOCK_WAIT_MS } from './link-notion.ts';

const REFUSAL = 'Ajout impossible : ';
const LF = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const CRLF = String.fromCharCode(13, 10);

export type AttachResult = { ok: true; name?: string } | { ok: false; code: 'usage' | 'precondition' | 'io'; error: string };

export interface AttachOptions {
  dir?: string;
  lockWaitMs?: number;
  /** Points d'injection des tests : après la première lecture (avant le verrou) et sous le verrou (avant l'écriture). */
  afterRead?: () => void;
  beforeWrite?: () => void;
  /** Remplace `linkSync` (tests : EEXIST, volume qui refuse les liens physiques). */
  link?: typeof linkSync;
  /** Remplace `renameSync` du repli quand le lien physique est refusé (tests : échec du renommage final). */
  rename?: typeof renameSync;
  /** Date d'ajout posée sur la copie (tests). */
  now?: () => Date;
}

const fail = (code: 'usage' | 'precondition' | 'io', message: string): AttachResult => ({ ok: false, code, error: `${REFUSAL}${message}` });
const errorCode = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? 'erreur';
const unreadable = (id: string, error: unknown): AttachResult => fail('precondition', `sujet illisible : ${id} (${errorCode(error)})`);

function idProblem(id: unknown): string | null {
  return typeof id === 'string' && SUBJECT_ID_PATTERN.test(id) && !isReservedName(id) ? null : `id de sujet invalide : ${JSON.stringify(String(id).slice(0, 80))}`;
}

/** Sujet lisible et actif, sinon le refus. */
function checkSubject(id: string, dir: string): { ok: true; subject: import('./store.ts').Subject } | { ok: false; result: AttachResult } {
  const read = readSubject(id, dir);
  if (read === null) return { ok: false, result: fail('precondition', `sujet introuvable : ${id}`) };
  if (!read.ok) return { ok: false, result: fail('precondition', `sujet illisible : ${id} (${read.error})`) };
  if (read.subject.status !== 'actif') return { ok: false, result: fail('precondition', `le sujet ${id} est clos`) };
  return { ok: true, subject: read.subject };
}

/** Raison pour laquelle l'écriture serait détournée (lien, jonction, chemin réel inattendu), ou null. */
function folderProblem(dir: string, id: string, file: string | null): string | null {
  try {
    const folder = path.join(dir, id);
    if (lstatSync(folder).isSymbolicLink()) return 'lien refusé : le dossier du sujet est un lien symbolique ou une jonction';
    if (file !== null && lstatSync(file).isSymbolicLink()) return `lien refusé : ${SUBJECT_FILE} est un lien symbolique`;
    if (realpathSync.native(folder) !== path.join(realpathSync.native(dir), id)) return 'chemin du sujet inattendu : le dossier ne se trouve pas sous celui des sujets';
    return null;
  } catch (error) {
    return `sujet illisible : ${id} (${errorCode(error)})`;
  }
}

async function takeLock(dir: string, waitMs: number | undefined): Promise<{ ok: true; release: () => void } | { ok: false; result: AttachResult }> {
  try {
    const lock = await acquireQueueLock({ name: 'subjects', lockDir: dir, waitMs: waitMs ?? SUBJECTS_LOCK_WAIT_MS });
    return { ok: true, release: () => lock.release() };
  } catch (error) {
    if (error instanceof LockTimeoutError) return { ok: false, result: fail('io', error.message) };
    throw error;
  }
}

/** Fin de la ligne qui contient l'offset `at` (position du saut de ligne, avant un éventuel retour chariot) ; fin du texte sinon. */
function lineEndAt(text: string, at: number): number {
  const lf = text.indexOf(LF, Math.max(at, 0));
  const end = lf === -1 ? text.length : lf;
  return end > 0 && text[end - 1] === CR ? end - 1 : end;
}

/**
 * Nouveau texte de sujet.yaml avec `entry` en fin de `documents`. Les autres lignes restent identiques à l'octet : le texte
 * d'origine n'est jamais re-sérialisé, la ligne du lien est insérée (clé absente, vide, `[]`, ou liste en bloc). Seule une
 * forme rare (liste en flux non vide) repasse par le Document `yaml`. Refus si `documents` n'est pas une liste.
 */
function withDocument(text: string, entry: { title: string | null; url: string }): { ok: true; text: string } | { ok: false; reason: string } {
  const doc = parseDocument(text, { uniqueKeys: true, prettyErrors: false });
  if (doc.errors.length > 0 || !isMap(doc.contents)) return { ok: false, reason: `${SUBJECT_FILE} illisible` };
  const plain = entry.title === null ? { url: entry.url } : { titre: entry.title, url: entry.url };
  // Même rendu que `serializeSubject` pour un document : flux, apostrophes simples, une ligne.
  const rendered = stringify(plain, { lineWidth: 0, singleQuote: true, collectionStyle: 'flow' }).trimEnd();
  const eol = text.includes(CRLF) ? CRLF : LF;
  const pair = doc.contents.items.find((candidate) => isScalar(candidate.key) && candidate.key.value === 'documents');
  if (pair === undefined) {
    return { ok: true, text: `${text}${text === '' || text.endsWith(LF) ? '' : eol}documents:${eol}  - ${rendered}${eol}` };
  }
  const insertAfterLine = (cut: [number, number] | null, at: number, prefix: string): { ok: true; text: string } => {
    let before = text;
    let position = at;
    if (cut !== null) {
      let start = cut[0];
      while (start > 0 && (text[start - 1] === ' ' || text[start - 1] === '\t')) start--;
      before = `${text.slice(0, start)}${text.slice(cut[1])}`;
      position = at - (cut[1] - start);
    }
    const end = lineEndAt(before, position);
    return { ok: true, text: `${before.slice(0, end)}${eol}${prefix}${rendered}${before.slice(end)}${end === before.length && !before.endsWith(LF) ? eol : ''}` };
  };
  const value = pair.value;
  const keyEnd = isScalar(pair.key) && pair.key.range ? pair.key.range[1] : 0;
  if (value === null || value === undefined) return insertAfterLine(null, keyEnd, '  - ');
  if (isScalar(value) && (value.value === null || value.value === '') && value.range) return insertAfterLine([value.range[0], value.range[1]], value.range[1], '  - ');
  if (isSeq(value) && value.items.length === 0 && value.range) return insertAfterLine([value.range[0], value.range[1]], value.range[1], '  - ');
  if (isSeq(value) && value.flow !== true && value.items.length > 0) {
    const last = value.items[value.items.length - 1] as { range?: [number, number, number] | null };
    if (last.range) {
      const lineStart = text.lastIndexOf(LF, last.range[0] - 1) + 1;
      const prefix = text.slice(lineStart, last.range[0]);
      if (/^[ \t]*-[ \t]+$/.test(prefix)) return insertAfterLine(null, text[last.range[1] - 1] === LF ? last.range[1] - 1 : last.range[1], prefix);
    }
  }
  if (!isSeq(value)) return { ok: false, reason: 'documents n’est pas une liste' };
  // Forme rare (liste en flux non vide) : le Document `yaml` re-sérialise ; l'espacement des collections en flux suit `serializeSubject`.
  const item = doc.createNode(plain);
  if (isMap(item)) item.flow = true;
  value.items.push(item as never);
  return { ok: true, text: doc.toString({ lineWidth: 0, singleQuote: true, flowCollectionPadding: false }) };
}

/** Ajoute un lien à `documents` (mêmes règles que `--document` de `sujet new`, 50 au plus, URL déjà présente refusée). */
export async function attachLink(id: string, link: { title: string | null; url: string }, options: AttachOptions = {}): Promise<AttachResult> {
  const dir = options.dir ?? subjectsDir();
  const bad = idProblem(id);
  if (bad !== null) return fail('usage', bad);
  if (typeof link?.url !== 'string' || (link.title !== null && typeof link.title !== 'string')) return fail('usage', 'lien attendu : { titre?, url }');
  if (link.url.includes('|')) return fail('usage', 'URL sans « | » attendue (%7C)');
  const parsed = parseDocumentOption(link.title === null ? link.url : `${link.title}|${link.url}`);
  if ('error' in parsed) return fail('usage', parsed.error);
  const first = checkSubject(id, dir);
  if (!first.ok) return first.result;
  const file = subjectPath(id, SUBJECT_FILE, dir);
  let before: Buffer;
  try {
    before = readFileSync(file);
  } catch (error) {
    return unreadable(id, error);
  }
  options.afterRead?.();
  const lock = await takeLock(dir, options.lockWaitMs);
  if (!lock.ok) return lock.result;
  try {
    const again = checkSubject(id, dir);
    if (!again.ok) return again.result;
    let current: Buffer;
    try {
      current = readFileSync(file);
    } catch (error) {
      return unreadable(id, error);
    }
    if (!current.equals(before)) return fail('precondition', `${SUBJECT_FILE} a changé pendant l’ajout, rien n’est écrit : réessayer`);
    const subject = again.subject;
    if (subject.documents.some((doc) => doc.url === parsed.url)) return fail('precondition', 'ce lien est déjà dans les pièces jointes');
    if (subject.documents.length >= MAX_DOCUMENTS) return fail('precondition', `${MAX_DOCUMENTS} liens au plus par sujet`);
    const bom = current.length >= 3 && current[0] === 0xef && current[1] === 0xbb && current[2] === 0xbf;
    const text = new TextDecoder('utf-8').decode(bom ? current.subarray(3) : current);
    const next = withDocument(text, parsed);
    if (!next.ok) return fail('precondition', next.reason);
    const newText = `${bom ? '﻿' : ''}${next.text}`;
    // Garde : le résultat se relit en sujet valide avec un document de plus, le dernier étant celui demandé.
    const check = parseSubject(id, newText);
    const last = check.ok ? check.subject.documents[check.subject.documents.length - 1] : undefined;
    if (!check.ok || check.subject.documents.length !== subject.documents.length + 1 || last?.url !== parsed.url || last.title !== parsed.title) {
      return fail('precondition', `${SUBJECT_FILE} ne peut pas recevoir ce lien sans devenir illisible, rien n’est écrit`);
    }
    options.beforeWrite?.();
    const swapped = folderProblem(dir, id, file);
    if (swapped !== null) return fail('precondition', swapped);
    try {
      writeTextAtomic(file, newText);
    } catch (error) {
      return fail('io', `écriture impossible (${errorCode(error)})`);
    }
    return { ok: true };
  } finally {
    lock.release();
  }
}

/** Source d'un dépôt : chemin absolu local, fichier ordinaire (ni lien ni jonction), taille permise. Rend la taille ou le refus. */
function sourceProblem(source: string): { ok: true; size: number } | { ok: false; result: AttachResult } {
  if (typeof source !== 'string' || source === '' || source.includes('\0')) return { ok: false, result: fail('usage', 'chemin du fichier attendu') };
  if (/^[\\/]{2}/.test(source)) return { ok: false, result: fail('usage', 'chemin réseau ou d’appareil refusé : un chemin local est attendu') };
  if (!path.isAbsolute(source)) return { ok: false, result: fail('usage', 'chemin absolu attendu') };
  try {
    const stats = lstatSync(source);
    if (stats.isSymbolicLink()) return { ok: false, result: fail('precondition', 'lien refusé : le fichier est un lien symbolique') };
    if (!stats.isFile()) return { ok: false, result: fail('precondition', 'fichier ordinaire attendu (ni dossier ni appareil)') };
    if (stats.size > MAX_ATTACHMENT_BYTES) return { ok: false, result: fail('precondition', `fichier trop gros (plus de ${MAX_ATTACHMENT_BYTES / 1024 / 1024} Mo)`) };
    return { ok: true, size: stats.size };
  } catch (error) {
    return { ok: false, result: fail('precondition', `fichier illisible (${errorCode(error)})`) };
  }
}

/** Dossier `pj/` du sujet, créé à la première pièce ; un lien, une jonction ou un chemin détourné est refusé. */
function ensurePjFolder(dir: string, id: string): { ok: true; folder: string } | { ok: false; result: AttachResult } {
  const folder = path.join(dir, id, PJ_DIR);
  try {
    let stats;
    try {
      stats = lstatSync(folder);
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error;
      mkdirSync(folder);
      stats = lstatSync(folder);
    }
    if (stats.isSymbolicLink()) return { ok: false, result: fail('precondition', 'lien refusé : pj est un lien symbolique ou une jonction') };
    if (!stats.isDirectory()) return { ok: false, result: fail('precondition', 'pj n’est pas un dossier') };
    if (realpathSync.native(folder) !== path.join(realpathSync.native(path.join(dir, id)), PJ_DIR)) {
      return { ok: false, result: fail('precondition', 'chemin de pj inattendu : le dossier ne se trouve pas sous celui du sujet') };
    }
    return { ok: true, folder };
  } catch (error) {
    return { ok: false, result: fail('io', `dossier pj inutilisable (${errorCode(error)})`) };
  }
}

/** Tentatives de placement quand un fichier apparaît sur le nom choisi (EEXIST) avant de refuser. */
const PLACE_ATTEMPTS = 5;

/**
 * Copie `source` dans `pj/` du sujet : nom nettoyé (`originalName`, sinon la base de `source`), doublon renommé (`-2`…).
 * La copie vers `.<uuid>.part` se fait avant le verrou `subjects` (une grosse pièce ne le retient pas) ; sous le verrou ne
 * restent que la revérification, le choix du nom et le placement. Le placement est un lien physique `.part` → nom final
 * (EEXIST atomique : jamais d'écrasement) puis la suppression du `.part` ; si le volume refuse le lien (OneDrive), repli sur
 * lstat + rename. La copie recopie les flux NTFS de la source (marque Internet `Zone.Identifier`). Rend le nom final.
 */
export async function attachFile(id: string, source: string, originalName: string | null, options: AttachOptions = {}): Promise<AttachResult> {
  const dir = options.dir ?? subjectsDir();
  const bad = idProblem(id);
  if (bad !== null) return fail('usage', bad);
  const src = sourceProblem(source);
  if (!src.ok) return src.result;
  const cleaned = cleanAttachmentName(originalName ?? path.win32.basename(source));
  if (!cleaned.ok) return fail('precondition', cleaned.reason);
  if (blockedExtension(cleaned.name)) return fail('precondition', `type de fichier refusé (${path.extname(cleaned.name).toLowerCase()})`);
  const first = checkSubject(id, dir);
  if (!first.ok) return first.result;
  options.afterRead?.();
  let part: string | null = null;
  const dropPart = () => {
    if (part === null) return;
    try {
      rmSync(part, { force: true });
    } catch {
      // un .part orphelin n'est jamais listé
    }
    part = null;
  };
  try {
    // Avant le verrou : contrôles du dossier, pj/ créé à la première pièce, copie vers .part.
    const swapped = folderProblem(dir, id, null);
    if (swapped !== null) return fail('precondition', swapped);
    const recheck = sourceProblem(source);
    if (!recheck.ok) return recheck.result;
    const prepared = ensurePjFolder(dir, id);
    if (!prepared.ok) return prepared.result;
    const folder = prepared.folder;
    part = path.join(folder, `.${randomUUID()}.part`);
    try {
      copyFileSync(source, part, constants.COPYFILE_EXCL);
      if (statSync(part).size > MAX_ATTACHMENT_BYTES) throw Object.assign(new Error('trop gros'), { code: 'EFBIG' });
      // La date d'ajout affichée est le mtime : la copie garde sinon celui de la source.
      const stamp = (options.now ?? (() => new Date()))();
      utimesSync(part, stamp, stamp);
    } catch (error) {
      if (errorCode(error) === 'EFBIG') return fail('precondition', `fichier trop gros (plus de ${MAX_ATTACHMENT_BYTES / 1024 / 1024} Mo)`);
      return fail('io', `copie impossible (${errorCode(error)})`);
    }
    const lock = await takeLock(dir, options.lockWaitMs);
    if (!lock.ok) return lock.result;
    try {
      const again = checkSubject(id, dir);
      if (!again.ok) return again.result;
      const unsafe = folderProblem(dir, id, null);
      if (unsafe !== null) return fail('precondition', unsafe);
      const stillPj = ensurePjFolder(dir, id);
      if (!stillPj.ok) return stillPj.result;
      options.beforeWrite?.();
      let taken: string[];
      try {
        taken = readdirSync(folder);
      } catch (error) {
        return fail('io', `dossier pj illisible (${errorCode(error)})`);
      }
      for (let attempt = 0; attempt < PLACE_ATTEMPTS; attempt++) {
        const name = uniqueAttachmentName(cleaned.name, taken);
        if (name === null) return fail('precondition', `trop de fichiers nommés ${cleaned.name} (99 au plus)`);
        const target = path.join(folder, name);
        try {
          try {
            (options.link ?? linkSync)(part, target);
            dropPart();
          } catch (error) {
            if (errorCode(error) === 'EEXIST') throw error;
            // Lien physique refusé par le volume : repli sur lstat + rename (fenêtre étroite, sous le verrou).
            try {
              lstatSync(target);
              throw Object.assign(new Error('exists'), { code: 'EEXIST' });
            } catch (inner) {
              if (errorCode(inner) !== 'ENOENT') throw inner;
            }
            (options.rename ?? renameSync)(part, target);
            part = null;
          }
        } catch (error) {
          if (errorCode(error) === 'EEXIST') {
            taken = [...taken, name];
            continue;
          }
          return fail('io', `copie impossible (${errorCode(error)})`);
        }
        return { ok: true, name };
      }
      return fail('precondition', `${cleaned.name} existe déjà, rien n’est écrit : réessayer`);
    } finally {
      lock.release();
    }
  } finally {
    dropPart();
  }
}
