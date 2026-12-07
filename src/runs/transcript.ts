// Emplacement du journal détaillé d'un run (ADR-0003, ADR-0028) : `transcript.jsonl` pendant le run et les jours qui
// suivent, `transcript.jsonl.gz` une fois compressé par la rétention, plus rien après la purge. Les lecteurs passent
// par ces fonctions : un transcript compressé se lit comme l'original, un transcript purgé n'est pas une erreur.
// `retention.json` (un seul écrivain : la rétention) dit ce qui a été compressé ou purgé ; il ne sert qu'à l'affichage
// et à la restauration du dossier préparé : les fichiers présents font foi.

import { readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { runPath } from './store.ts';
import { stripBom } from '../util/guards.ts';

export const TRANSCRIPT_FILE = 'transcript.jsonl';
export const TRANSCRIPT_GZ_FILE = 'transcript.jsonl.gz';
export const RETENTION_FILE = 'retention.json';
/**
 * Au-delà, un transcript compressé n'est pas décompressé par le serveur (garde-fou contre une bombe de décompression
 * dans un fichier synchronisé ; le plus gros mesuré fait 3,2 Mo).
 */
export const MAX_TRANSCRIPT_BYTES = 32 * 1024 * 1024;
/** Message montré à la place du journal quand la copie compressée dépasse `MAX_TRANSCRIPT_BYTES` une fois décompressée. */
export const TRANSCRIPT_TOO_BIG = 'journal trop gros pour être affiché';
/** Plafond du cache des transcripts décompressés, en octets cumulés. */
export const CACHE_MAX_BYTES = 64 * 1024 * 1024;

export type TranscriptLocation =
  | { kind: 'plain'; file: string }
  | { kind: 'gz'; file: string }
  | { kind: 'none' };

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Où lire le transcript d'un run. L'original l'emporte quand les deux existent : la compression ne supprime
 * l'original qu'après avoir vérifié la copie compressée, donc un original présent est toujours complet.
 */
export function locateTranscript(folder: string): TranscriptLocation {
  const plain = runPath(folder, TRANSCRIPT_FILE);
  if (isFile(plain)) return { kind: 'plain', file: plain };
  const gz = runPath(folder, TRANSCRIPT_GZ_FILE);
  if (isFile(gz)) return { kind: 'gz', file: gz };
  return { kind: 'none' };
}

/** Décompresse un fichier gzip en mémoire ; lève si illisible ou au-delà de `maxBytes` (code ERR_BUFFER_TOO_LARGE). */
export function gunzipFile(file: string, maxBytes = MAX_TRANSCRIPT_BYTES): Buffer {
  return gunzipSync(readFileSync(file), { maxOutputLength: maxBytes });
}

/** L'erreur vient-elle du plafond de décompression ? */
export function isTooLarge(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException)?.code;
  return code === 'ERR_BUFFER_TOO_LARGE' || (error instanceof RangeError && /buffer|length/i.test(error.message));
}

const cache = new Map<string, { key: string; data: Buffer }>();
let cachedBytes = 0;

function evict(file: string): void {
  const entry = cache.get(file);
  if (!entry) return;
  cache.delete(file);
  cachedBytes -= entry.data.length;
}

/**
 * Contenu décompressé d'un transcript `.gz`, gardé en mémoire : la pagination des étapes relit le même fichier
 * plusieurs fois. Clé : chemin, date de modification et taille. Cache borné en octets cumulés (`CACHE_MAX_BYTES`), le
 * moins récemment lu sort d'abord. Lève si le fichier est illisible ou trop gros une fois décompressé (`isTooLarge`).
 */
export function loadCompressedTranscript(file: string, options: { maxBytes?: number; cacheMaxBytes?: number } = {}): Buffer {
  const stats = statSync(file);
  const key = `${stats.mtimeMs}:${stats.size}`;
  const hit = cache.get(file);
  if (hit && hit.key === key) {
    cache.delete(file);
    cache.set(file, hit);
    return hit.data;
  }
  evict(file);
  const data = gunzipFile(file, options.maxBytes ?? MAX_TRANSCRIPT_BYTES);
  const limit = options.cacheMaxBytes ?? CACHE_MAX_BYTES;
  if (data.length > limit) return data;
  cache.set(file, { key, data });
  cachedBytes += data.length;
  while (cachedBytes > limit) evict(cache.keys().next().value as string);
  return data;
}

/** État du cache (tests) : nombre d'entrées et octets cumulés. */
export function transcriptCacheStats(): { entries: number; bytes: number } {
  return { entries: cache.size, bytes: cachedBytes };
}

/** Ce que la rétention a fait d'un run (`retention.json`). */
export interface RetentionRecord {
  schemaVersion: 1;
  /** Dernière compression du transcript ou de fichiers préparés ; null si jamais. */
  compressedAt: string | null;
  /** Purge du transcript et du dossier préparé ; null si jamais. */
  purgedAt: string | null;
  /** Fichiers de `prepare/` compressés par la rétention (chemins relatifs, séparateur `/`), sans le suffixe `.gz`. */
  preparedGz: string[];
}

const REL_PATH = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[^\\:\u0000-\u001f]+$/;

/** Chemin relatif sûr dans `prepare/` : ni absolu, ni `..`, ni `\`, ni `:`. */
export function isSafeRelPath(rel: string): boolean {
  return rel.length > 0 && rel.length <= 260 && !rel.startsWith('/') && REL_PATH.test(rel);
}

const iso = (value: unknown): string | null => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null);

/**
 * Lit `retention.json` sans jamais lever : absent ou illisible → null (donnée synchronisée, donc revalidée, ADR-0015).
 * Une entrée de `preparedGz` qui n'est pas un chemin relatif sûr est écartée ; `warn` la reçoit (restauration).
 */
export function readRetention(folder: string, warn?: (rejected: string) => void): RetentionRecord | null {
  let raw: unknown;
  try {
    const content = readFileSync(runPath(folder, RETENTION_FILE), 'utf8');
    raw = JSON.parse(stripBom(content));
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const prepared = Array.isArray(record.preparedGz)
    ? record.preparedGz.filter((item): item is string => {
      const safe = typeof item === 'string' && isSafeRelPath(item);
      if (!safe) warn?.(typeof item === 'string' ? item : JSON.stringify(item));
      return safe;
    })
    : [];
  return { schemaVersion: 1, compressedAt: iso(record.compressedAt), purgedAt: iso(record.purgedAt), preparedGz: [...new Set(prepared)] };
}
