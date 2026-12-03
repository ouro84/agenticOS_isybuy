// Attentes fournies par une action `fournit: attentes` (#48, ADR-0055, D344) : ce qui attend une réponse de l'utilisateur
// hors d'iZy OS. Bloc ```attentes (format défini par prompts/_attentes.md) et relecture de `attentes.json`. Donnée NON
// FIABLE : pur, sans exception, tailles bornées, un élément fautif est écarté seul. L'OS ne sait pas quelle est la source.

import { httpUrlProblem } from '../registry/schema.ts';
import { extractFencedJson, isCalendarDate, oneLine } from './feed-block.ts';
import { isRecord, own } from './proposals.ts';

export const ATTENTES_FILE = 'attentes.json';
export const MAX_ATTENTES = 50;
export const MAX_ATTENTES_BLOCK_BYTES = 128 * 1024;
const MAX_SOURCE = 24;
const MAX_TITLE = 120;
const MAX_AUTHOR = 60;
export const MAX_EXCERPT = 160;

export interface Attente {
  source: string;
  title: string;
  url: string;
  /** Date `AAAA-MM-JJ` du message qui attend la réponse ; null si absente ou fausse. */
  since: string | null;
  author: string | null;
  excerpt: string | null;
}
export interface Attentes { truncated: boolean; items: Attente[] }

function readItem(raw: unknown, keys: { source: string; title: string; since: string; author: string; excerpt: string }): Attente | null {
  if (!isRecord(raw)) return null;
  const source = oneLine(own(raw, keys.source), MAX_SOURCE);
  const title = oneLine(own(raw, keys.title), MAX_TITLE);
  if (source === null || title === null) return null;
  const rawUrl = own(raw, 'url');
  if (typeof rawUrl !== 'string') return null;
  const url = rawUrl.trim();
  // https seulement : le lien s'ouvre d'un clic dans le navigateur d'Arnaud.
  if (httpUrlProblem(url) !== null || !url.startsWith('https:')) return null;
  const since = own(raw, keys.since);
  return {
    source, title, url,
    since: isCalendarDate(since) ? since : null,
    author: oneLine(own(raw, keys.author), MAX_AUTHOR),
    excerpt: oneLine(own(raw, keys.excerpt), MAX_EXCERPT),
  };
}

/** Éléments valides, doublons d'URL retirés, le plus ancien d'abord (sans date en dernier, ordre du fournisseur gardé). */
function readItems(raw: unknown, keys: Parameters<typeof readItem>[1]): { items: Attente[] | null; overflow: boolean } {
  if (!Array.isArray(raw)) return { items: null, overflow: false };
  const overflow = raw.length > MAX_ATTENTES;
  const seen = new Set<string>();
  const items: Attente[] = [];
  for (const entry of overflow ? raw.slice(0, MAX_ATTENTES) : raw) {
    const item = readItem(entry, keys);
    if (item === null || seen.has(item.url)) continue;
    seen.add(item.url);
    items.push(item);
  }
  const rank = (item: Attente) => item.since ?? '9999-99-99';
  // Tri stable : à date égale, l'ordre du fournisseur reste.
  items.sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
  return { items, overflow };
}

const BLOCK_KEYS = { source: 'source', title: 'titre', since: 'depuis', author: 'auteur', excerpt: 'extrait' };
const FILE_KEYS = { source: 'source', title: 'title', since: 'since', author: 'author', excerpt: 'excerpt' };

/** Bloc ```attentes du message final. `absent` quand le texte n'en porte aucun. Ne lève jamais. */
export function extractAttentes(text: string): { attentes: Attentes | null; error: string | null; absent?: true } {
  try {
    const found = extractFencedJson(text, 'attentes', MAX_ATTENTES_BLOCK_BYTES);
    if (!found.ok) return { attentes: null, error: found.error, ...(found.absent && { absent: true as const }) };
    const truncated = own(found.data, 'tronque');
    if (truncated !== undefined && truncated !== null && typeof truncated !== 'boolean') return { attentes: null, error: 'tronque : booléen attendu' };
    const raw = own(found.data, 'items');
    const read = readItems(raw, BLOCK_KEYS);
    if (read.items === null) return { attentes: null, error: 'items : tableau attendu' };
    if (Array.isArray(raw) && raw.length > 0 && read.items.length === 0) return { attentes: null, error: 'Aucun élément exploitable (source, titre et URL https attendus).' };
    return { attentes: { truncated: truncated === true || read.overflow, items: read.items }, error: null };
  } catch {
    return { attentes: null, error: 'Analyse du bloc attentes impossible.' };
  }
}

/** Relecture de `attentes.json` (synchronisé, donc non fiable) : mêmes règles que le bloc. Ne lève jamais. */
export function parseAttentesFile(raw: unknown): Attentes | null {
  try {
    if (!isRecord(raw) || own(raw, 'schemaVersion') !== 1) return null;
    const truncated = own(raw, 'truncated');
    if (truncated !== undefined && typeof truncated !== 'boolean') return null;
    const read = readItems(own(raw, 'items'), FILE_KEYS);
    if (read.items === null) return null;
    return { truncated: truncated === true || read.overflow, items: read.items };
  } catch {
    return null;
  }
}

/** Contenu de `attentes.json` pour des attentes analysées. */
export function attentesFileContent(attentes: Attentes): { schemaVersion: 1; truncated: boolean; items: Attente[] } {
  return { schemaVersion: 1, truncated: attentes.truncated, items: attentes.items };
}
