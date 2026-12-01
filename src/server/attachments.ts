// Pièces jointes d'un sujet côté serveur (#76, ADR-0044) : réception d'un dépôt en flux vers `<stateDir>\depots\` (jamais
// dans `sujets/`, dont `agenticos sujet attach` est le seul écrivain) et résolution d'une pièce de `pj/` par son nom, validé
// contre le listing du dossier. Aucun chemin ne vient du client.

import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { MAX_OUTPUT_PATH } from '../subjects/documents.ts';
import type { DocumentAccess, DocumentRefusal } from '../subjects/documents.ts';
import { listAttachments, MAX_ATTACHMENT_BYTES, pjPath } from '../subjects/attachments.ts';
import { isOpenBlockedOutput, PREVIEW_EXTENSIONS, resolveUnderRoots } from './open.ts';
import type { OpenFs } from './open.ts';

/** Dépôts temporaires plus vieux que 24 h : supprimés au démarrage du serveur. */
export const DEPOSIT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Dépôts en cours (réception du corps jusqu'à la sortie du CLI) : au-delà, 429 avant de lire le corps. */
export const MAX_DEPOSITS_IN_FLIGHT = 4;
/** Contenu du flux `Zone.Identifier` : marque de provenance Internet (ZoneId=3), fins de ligne CRLF. */
export const ZONE_IDENTIFIER_CONTENT = `[ZoneTransfer]${String.fromCharCode(13, 10)}ZoneId=3${String.fromCharCode(13, 10)}`;
/** Nom du client : 1 000 caractères au plus (le CLI le nettoie et borne le nom final). */
export const MAX_UPLOAD_NAME = 1000;

export type DepositResult =
  | { ok: true; file: string; size: number }
  | { ok: false; status: 400 | 413 | 500; error: string };

/** Taille déclarée : entier décimal seulement ; null sinon. */
export function declaredLength(header: string | undefined): number | null {
  if (header === undefined || !/^\d{1,15}$/.test(header.trim())) return null;
  return Number(header.trim());
}

/**
 * Copie le corps vers `<dir>\<uuid>.part` en comptant les octets : au-delà de 25 Mo ou de la taille déclarée, le flux est
 * annulé, le fichier retiré, 413. Un flux plus court que déclaré donne 400. Un échec disque donne 500. Le dépôt est retiré
 * par l'appelant (`finally`) une fois le CLI sorti ; seul un échec ici le retire lui-même.
 */
export async function receiveDeposit(body: ReadableStream<Uint8Array> | null, declared: number, dir: string): Promise<DepositResult> {
  const file = path.join(dir, `${randomUUID()}.part`);
  let fd: number | null = null;
  const discard = () => {
    if (fd !== null) {
      try { closeSync(fd); } catch { /* déjà fermé */ }
      fd = null;
    }
    try { rmSync(file, { force: true }); } catch { /* rien à retirer */ }
  };
  const limit = Math.min(declared, MAX_ATTACHMENT_BYTES);
  try {
    mkdirSync(dir, { recursive: true });
    fd = openSync(file, 'wx');
    let total = 0;
    if (body !== null) {
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limit) {
          await reader.cancel().catch(() => {});
          discard();
          return { ok: false, status: 413, error: 'fichier trop volumineux (25 Mo au plus)' };
        }
        let offset = 0;
        while (offset < value.byteLength) offset += writeSync(fd, value, offset, value.byteLength - offset);
      }
    }
    if (total !== declared) {
      discard();
      return { ok: false, status: 400, error: 'corps incomplet : moins d’octets reçus que Content-Length' };
    }
    closeSync(fd);
    fd = null;
    return { ok: true, file, size: total };
  } catch {
    discard();
    return { ok: false, status: 500, error: 'dépôt temporaire impossible' };
  }
}

/**
 * Pose la marque Internet sur le dépôt temporaire (flux NTFS `<dépôt>:Zone.Identifier`) : la copie du CLI (CopyFileW) la
 * recopie, et Windows ouvre alors la pièce avec la protection (mode protégé d'Office, avertissement SmartScreen). Un échec
 * (volume non NTFS, autre système) ne bloque pas le dépôt. Rend true si la marque est posée.
 */
export function markInternetZone(file: string, platform: string = process.platform): boolean {
  if (platform !== 'win32') return false;
  try {
    writeFileSync(`${file}:Zone.Identifier`, ZONE_IDENTIFIER_CONTENT);
    return true;
  } catch {
    return false;
  }
}

/** Supprime les `.part` de plus de `maxAgeMs` du dossier des dépôts ; ne lève jamais. Rend le nombre retiré. */
export function cleanupDeposits(dir: string, now: number = Date.now(), maxAgeMs: number = DEPOSIT_MAX_AGE_MS): number {
  let removed = 0;
  try {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.part')) continue;
      const target = path.join(dir, name);
      try {
        const stats = statSync(target);
        if (stats.isFile() && now - stats.mtimeMs > maxAgeMs) {
          rmSync(target, { force: true });
          removed++;
        }
      } catch { /* illisible : laissé */ }
    }
  } catch { /* dossier absent */ }
  return removed;
}

/** Nom reçu du client (`?nom=`) : texte non vide, bien formé, sans NUL, 1 000 caractères au plus. */
export function uploadNameProblem(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === '') return 'nom attendu (?nom=)';
  if (raw.length > MAX_UPLOAD_NAME || !raw.isWellFormed() || raw.includes('\u0000')) return 'nom illisible';
  return null;
}

/**
 * Pièce de `pj/` désignée par son nom : le nom doit être exactement une entrée du listing (jamais un chemin), puis le chemin
 * est résolu sous `pj/` par `resolveUnderRoots` (liens, jonctions, UNC, extension de la liste blanche d'ADR-0033).
 */
export function resolvePj(
  subjectId: string, name: unknown, subjectsDir: string, fs?: OpenFs, listed?: ReadonlySet<string>,
): { ok: true; file: string; root: string } | { ok: false; reason: DocumentRefusal } {
  const root = pjPath(subjectId, subjectsDir);
  if (root === null || typeof name !== 'string' || name === '') return { ok: false, reason: 'unknown' };
  // `listed` : noms déjà lus par l'appelant (une lecture de pj/ pour toute la fiche, pas une par pièce).
  const known = listed !== undefined ? listed.has(name) : listAttachments(subjectId, subjectsDir).files.some((file) => file.name === name);
  if (!known) return { ok: false, reason: 'unknown' };
  const resolved = resolveUnderRoots(path.join(root, name), [root], fs, MAX_OUTPUT_PATH);
  if (!resolved.ok) return { ok: false, reason: resolved.reason === 'missing' ? 'absent' : resolved.reason };
  return { ok: true, file: resolved.file, root };
}

/** Accès d'une pièce pour la fiche : mêmes règles que les fichiers produits (`.html` révélable, jamais ouvert). */
export function pjAccessOf(subjectId: string, name: string, subjectsDir: string, fs?: OpenFs, listed?: ReadonlySet<string>): DocumentAccess {
  const resolved = resolvePj(subjectId, name, subjectsDir, fs, listed);
  if (!resolved.ok) return { preview: false, open: false, reveal: false, reason: resolved.reason };
  const extension = path.extname(resolved.file).toLowerCase();
  return {
    preview: (PREVIEW_EXTENSIONS as readonly string[]).includes(extension),
    open: !isOpenBlockedOutput(resolved.file),
    reveal: true,
    reason: null,
  };
}
