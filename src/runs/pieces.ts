// Bloc `pieces` d'un compte rendu (issue #77, D285 et D301) : pièces (liens) qu'un agent propose de joindre aux sujets.
// Donnée NON FIABLE : pur, sans exception ; une entrée invalide est écartée seule, avec un avertissement qui dit
// pourquoi sans recopier la valeur fautive. Les clés JSON sont en français ; `Piece` est en anglais.
// `readPieces` revalide une liste relue d'un meta.json (modifiable), `piecesFingerprint` en donne l'empreinte.

import { createHash } from 'node:crypto';
import { httpUrlProblem, SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import { capWarnings, parseArrayBlock } from './blocks.ts';
import { cut, isRecord, own, sanitize } from './proposals.ts';

export const MAX_PIECES = 50;
export const MAX_PIECES_PER_SUBJECT = 10;
export const MAX_PIECES_BLOCK_BYTES = 64 * 1024;
export const MAX_PIECE_TITLE = 120;
export const MAX_PIECE_SOURCE = 30;
export const MAX_PIECE_REASON = 200;

/** Une URL plus longue ferait sortir des donn\u00e9es au clic sans que l'\u0153il la voie (revue de s\u00e9curit\u00e9) : \u00e9cart\u00e9e. */
export const MAX_PIECE_URL = 500;

const KNOWN_FIELDS = ['sujet', 'titre', 'url', 'source', 'raison'];
const BREAKS = /[\n\r\u2028\u2029]/;
/** Caract\u00e8res de format (U+00AD, U+2061 \u00e0 2064, U+180E, U+E0000 \u00e0 E007F\u2026) que `sanitize` laisse passer. */
const FORMAT_CHARS = /\p{Cf}/gu;

export interface Piece {
  /** 16 premiers hexadécimaux du sha256 de `sujet\nurl` : stable d'un run à l'autre. */
  id: string;
  subject: string;
  title: string;
  url: string;
  source: string;
  reason: string | null;
}

export interface ParsedPieces {
  absent: boolean;
  pieces: Piece[];
  error: string | null;
  warnings: string[];
}

export function pieceId(subject: string, url: string): string {
  return createHash('sha256').update(`${subject}\n${url}`, 'utf8').digest('hex').slice(0, 16);
}

/** Texte d'une ligne : invisibles et caractères de format retirés, bords nettoyés avant ET après la coupe. `null` si ce n'est pas une chaîne d'une ligne ou si rien ne reste. */
function oneLine(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string' || BREAKS.test(raw)) return null;
  const clean = cut(sanitize(raw, false).replace(FORMAT_CHARS, '').trim(), max).trimEnd();
  return clean === '' ? null : clean;
}

/** Extrait et valide le bloc `pieces` d'un compte rendu. Ne lève jamais. */
export function parsePieces(report: string): ParsedPieces {
  try {
    const block = parseArrayBlock(report, 'pieces', { maxBytes: MAX_PIECES_BLOCK_BYTES, maxItems: MAX_PIECES });
    const warnings = [...block.warnings];
    if (block.absent || block.error !== null) return { absent: block.absent, pieces: [], error: block.error, warnings };
    const pieces: Piece[] = [];
    const seen = new Set<string>();
    const perSubject = new Map<string, number>();
    for (const [index, item] of block.items.entries()) {
      const label = `Pièce ${index + 1}`;
      for (const k of Object.keys(item)) {
        if (!KNOWN_FIELDS.includes(k)) warnings.push(`${label} : champ « ${cut(sanitize(k, false), 40)} » ignoré.`);
      }
      const subject = own(item, 'sujet');
      if (typeof subject !== 'string' || !SUBJECT_ID_PATTERN.test(subject)) { warnings.push(`${label} écartée : sujet absent ou hors motif.`); continue; }
      const title = oneLine(own(item, 'titre'), MAX_PIECE_TITLE);
      if (title === null) { warnings.push(`${label} écartée : titre absent, vide ou sur plusieurs lignes.`); continue; }
      const url = own(item, 'url');
      if (typeof url !== 'string') { warnings.push(`${label} écartée : url absente.`); continue; }
      const problem = httpUrlProblem(url);
      if (problem !== null || sanitize(url, false) !== url) { warnings.push(`${label} écartée : ${problem ?? 'URL sans caractère invisible attendue'}.`); continue; }
      if (url.length > MAX_PIECE_URL) { warnings.push(`${label} écartée : URL de ${MAX_PIECE_URL} caractères au plus attendue.`); continue; }
      if (url.includes('|')) { warnings.push(`${label} écartée : URL sans « | » attendue (%7C).`); continue; }
      const source = oneLine(own(item, 'source'), MAX_PIECE_SOURCE);
      if (source === null) { warnings.push(`${label} écartée : source absente, vide ou sur plusieurs lignes.`); continue; }
      let reason: string | null = null;
      const rawReason = own(item, 'raison');
      if (rawReason !== undefined && rawReason !== null) {
        reason = oneLine(rawReason, MAX_PIECE_REASON);
        if (reason === null) warnings.push(`${label} : raison ignorée (une ligne de texte attendue).`);
      }
      const id = pieceId(subject, url);
      if (seen.has(id)) { warnings.push(`${label} écartée : même sujet et même URL qu'une pièce précédente.`); continue; }
      const count = perSubject.get(subject) ?? 0;
      if (count >= MAX_PIECES_PER_SUBJECT) { warnings.push(`${label} écartée : ${MAX_PIECES_PER_SUBJECT} pièces au plus par sujet.`); continue; }
      seen.add(id);
      perSubject.set(subject, count + 1);
      pieces.push({ id, subject, title, url, source, reason });
    }
    return { absent: false, pieces, error: null, warnings: capWarnings(warnings) };
  } catch {
    return { absent: false, pieces: [], error: 'Analyse du bloc pieces impossible.', warnings: [] };
  }
}

function cleanLine(value: string, max: number): boolean {
  return value !== '' && value.length <= max && value === sanitize(value, false) && !/\p{Cf}/u.test(value) && value === value.trim();
}

/**
 * Liste de pièces d'un meta.json relue champ par champ et revalidée comme à l'analyse (id recalculé, motifs, bornes,
 * doublons, plafond par sujet). `null` si la forme est mauvaise : le meta.json est modifiable, rien n'y est cru.
 */
export function readPieces(raw: unknown): Piece[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_PIECES) return null;
  const out: Piece[] = [];
  const seen = new Set<string>();
  const perSubject = new Map<string, number>();
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const { id, subject, title, url, source, reason } = item;
    if (typeof id !== 'string' || typeof subject !== 'string' || typeof title !== 'string' || typeof url !== 'string'
      || typeof source !== 'string' || !(reason === null || typeof reason === 'string')) return null;
    if (!SUBJECT_ID_PATTERN.test(subject) || httpUrlProblem(url) !== null || sanitize(url, false) !== url) return null;
    if (url.length > MAX_PIECE_URL || url.includes('|')) return null;
    if (id !== pieceId(subject, url)) return null;
    if (!cleanLine(title, MAX_PIECE_TITLE) || !cleanLine(source, MAX_PIECE_SOURCE)) return null;
    if (reason !== null && !cleanLine(reason, MAX_PIECE_REASON)) return null;
    if (seen.has(id)) return null;
    const count = perSubject.get(subject) ?? 0;
    if (count >= MAX_PIECES_PER_SUBJECT) return null;
    seen.add(id);
    perSubject.set(subject, count + 1);
    out.push({ id, subject, title, url, source, reason });
  }
  return out;
}

/** Empreinte sha256 hexadécimale d'une liste de pièces : forme canonique `[id, subject, title, url, source, reason]` par item. */
export function piecesFingerprint(pieces: readonly Piece[]): string {
  const canonical = pieces.map((p) => [p.id, p.subject, p.title, p.url, p.source, p.reason]);
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}
