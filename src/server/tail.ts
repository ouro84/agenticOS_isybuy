// Lecture incrémentale d'un fichier JSONL par offset d'octets (ADR-0002 : suivi d'un run par son transcript).
// Seules les lignes complètes (terminées par 0x0A) sont rendues ; la découpe se fait sur les octets avant décodage,
// si bien qu'un caractère UTF-8 coupé par une écriture en cours n'est jamais rendu à moitié.
// Aucun descripteur ne survit à l'appel : un fd gardé ouvert gênerait la suppression du dossier sous Windows.

import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { isTooLarge, loadCompressedTranscript, locateTranscript, TRANSCRIPT_TOO_BIG } from '../runs/transcript.ts';

const NEWLINE = 0x0a;
const CR = 0x0d;
/** Au-delà, une ligne sans fin est sautée et comptée plutôt que chargée en mémoire. */
const MAX_LINE_BYTES = 16 * 1024 * 1024;
/** Taille des morceaux lus pour chercher une fin de ligne au-delà de la fenêtre. */
const SCAN_CHUNK = 64 * 1024;
/** Erreurs passagères sous Windows (antivirus, OneDrive, verrou d'un autre processus) : l'appelant retentera. */
const TRANSIENT_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

export interface TailLine {
  text: string;
  /** Offset d'octet du début de la ligne dans le fichier : identité des étapes qui en sont tirées. */
  o: number;
}

export interface TailResult {
  lines: TailLine[];
  /** Offset juste après la dernière ligne complète rendue (ou l'offset d'entrée en cas d'erreur). */
  offset: number;
  /** Vrai quand la lecture est repartie de 0 (fichier tronqué ou offset qui ne suit pas un saut de ligne). */
  reset: boolean;
  /** Vrai s'il reste au moins une ligne complète au-delà de `offset`. */
  more: boolean;
  /** Lignes de plus de 16 Mo sautées. */
  skipped: number;
  error?: string;
  missing?: boolean;
}

/**
 * Source d'octets lue par position : un descripteur de fichier, ou un tampon déjà en mémoire (transcript compressé
 * décompressé, ADR-0028). La logique de découpe en lignes est la même pour les deux.
 */
interface ByteSource {
  size: number;
  readAt(position: number, length: number): Buffer;
}

/** Lit au plus `length` octets à `position`, en bouclant sur les lectures partielles ; rend la partie lue. */
function readAtFd(fd: number, position: number, length: number): Buffer {
  const buffer = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const read = readSync(fd, buffer, filled, length - filled, position + filled);
    if (read === 0) break;
    filled += read;
  }
  return filled === length ? buffer : buffer.subarray(0, filled);
}

function fdSource(fd: number): ByteSource {
  return { size: fstatSync(fd).size, readAt: (position, length) => readAtFd(fd, position, length) };
}

function bufferSource(buffer: Buffer): ByteSource {
  return {
    size: buffer.length,
    readAt: (position, length) => buffer.subarray(Math.min(position, buffer.length), Math.min(position + length, buffer.length)),
  };
}

/** Position du premier 0x0A dans [from, end), ou -1 ; lit par morceaux sans rien garder. */
function findNewline(source: ByteSource, from: number, end: number): number {
  let position = from;
  while (position < end) {
    const chunk = source.readAt(position, Math.min(SCAN_CHUNK, end - position));
    if (chunk.length === 0) return -1;
    const index = chunk.indexOf(NEWLINE);
    if (index !== -1) return position + index;
    position += chunk.length;
  }
  return -1;
}

function decodeLine(bytes: Buffer): string {
  const end = bytes.length > 0 && bytes[bytes.length - 1] === CR ? bytes.length - 1 : bytes.length;
  return bytes.toString('utf8', 0, end);
}

function errorCode(error: unknown): string {
  return (error as NodeJS.ErrnoException)?.code ?? 'EUNKNOWN';
}

function failure(offset: number, error: unknown): TailResult {
  const code = errorCode(error);
  const message = error instanceof Error ? error.message : String(error);
  const result: TailResult = { lines: [], offset, reset: false, more: false, skipped: 0, error: TRANSIENT_CODES.has(code) || code === 'ENOENT' ? code : `${code}: ${message}` };
  if (code === 'ENOENT') result.missing = true;
  return result;
}

/**
 * Rend les lignes complètes écrites depuis `offset`, par fenêtre d'au plus `maxBytes` octets.
 * Une ligne plus longue que la fenêtre est prolongée jusqu'à son `\n` et rendue entière ; au-delà de 16 Mo, elle est sautée.
 * Un reste sans `\n` n'est pas consommé. Erreur d'ouverture ou de lecture : offset inchangé, `error` renseigné, jamais d'exception.
 */
export function readNewLines(file: string, offset: number, maxBytes = 256 * 1024): TailResult {
  let fd: number;
  try {
    fd = openSync(file, 'r');
  } catch (error) {
    return failure(offset, error);
  }
  try {
    return readLines(fdSource(fd), offset, maxBytes);
  } catch (error) {
    return failure(offset, error);
  } finally {
    closeSync(fd);
  }
}

/** Comme `readNewLines`, sur un contenu déjà en mémoire (transcript compressé, ADR-0028). Jamais d'exception. */
export function readNewLinesFromBuffer(buffer: Buffer, offset: number, maxBytes = 256 * 1024): TailResult {
  try {
    return readLines(bufferSource(buffer), offset, maxBytes);
  } catch (error) {
    return failure(offset, error);
  }
}

function readLines(source: ByteSource, offset: number, maxBytes: number): TailResult {
  const { size } = source;
  const window = Math.max(1, Math.floor(maxBytes));
  let reset = false;
  let start = offset;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > size) {
    reset = true;
    start = 0;
  } else if (offset > 0 && source.readAt(offset - 1, 1)[0] !== NEWLINE) {
    reset = true;
    start = 0;
  }

  const lines: TailLine[] = [];
  let skipped = 0;
  let position = start;
  const windowEnd = Math.min(size, position + window);
  const buffer = source.readAt(position, windowEnd - position);
  const last = buffer.lastIndexOf(NEWLINE);
  if (last !== -1) {
    let lineStart = 0;
    while (lineStart <= last) {
      const end = buffer.indexOf(NEWLINE, lineStart);
      lines.push({ text: decodeLine(buffer.subarray(lineStart, end)), o: position + lineStart });
      lineStart = end + 1;
    }
    position += last + 1;
  } else if (position + buffer.length < size) {
    // Ligne plus longue que la fenêtre : on cherche sa fin plutôt que de bloquer l'avance.
    const end = findNewline(source, position + buffer.length, size);
    if (end !== -1) {
      if (end - position > MAX_LINE_BYTES) skipped += 1;
      else lines.push({ text: decodeLine(source.readAt(position, end - position)), o: position });
      position = end + 1;
    }
  }

  const more = position < size && findNewline(source, position, size) !== -1;
  return { lines, offset: position, reset, more, skipped };
}

/**
 * Lignes du transcript d'un run, où qu'il soit (ADR-0028) : `transcript.jsonl`, sinon `transcript.jsonl.gz`
 * décompressé en mémoire (mêmes offsets que l'original). Ni l'un ni l'autre : `missing`, comme un fichier absent.
 * L'original retiré entre la recherche et la lecture (compression en cours) : la copie compressée est relue.
 */
export function readTranscriptLines(folder: string, offset: number, maxBytes = 256 * 1024): TailResult {
  const where = locateTranscript(folder);
  if (where.kind === 'plain') {
    const result = readNewLines(where.file, offset, maxBytes);
    if (!result.missing) return result;
    const again = locateTranscript(folder);
    if (again.kind !== 'gz') return result;
    return readCompressed(again.file, offset, maxBytes);
  }
  if (where.kind === 'gz') return readCompressed(where.file, offset, maxBytes);
  return { lines: [], offset, reset: false, more: false, skipped: 0, error: 'ENOENT', missing: true };
}

function readCompressed(file: string, offset: number, maxBytes: number): TailResult {
  let buffer: Buffer;
  try {
    buffer = loadCompressedTranscript(file);
  } catch (error) {
    // Copie compressée au-delà du plafond une fois décompressée (bombe ou fichier forgé) : message clair, pas de lecture.
    if (isTooLarge(error)) return { lines: [], offset, reset: false, more: false, skipped: 0, error: TRANSCRIPT_TOO_BIG };
    return failure(offset, error);
  }
  return readNewLinesFromBuffer(buffer, offset, maxBytes);
}
