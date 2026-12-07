// Analyse de la to-do Notion (issue #37, ADR-0030) : bloc ```todo du compte rendu d'une action `fournit: todo`, et
// relecture de `todo.json`. Le texte analysé est une donnée NON FIABLE : même discipline que `questions.ts` (pur, sans
// exception, balayage ligne à ligne, un seul bloc accepté, bloc en colonne 0, invisibles retirés, tailles bornées).
// Les clés du bloc de l'agent sont en français ; `todo.json` et `TodoItem` sont en anglais.

import { httpUrlProblem } from '../registry/schema.ts';
import { JIRA_KEY_PATTERN } from '../subjects/store.ts';
import { cut, isRecord, own, sanitize, scanFencedBlocks } from './proposals.ts';
import { stripBom } from '../util/guards.ts';

export const TODO_FILE = 'todo.json';
export const MAX_TODO_ITEMS = 100;
export const MAX_TODO_BLOCK_BYTES = 256 * 1024;
/** Titre d'un item : même borne que le titre d'un sujet (ADR-0029). */
export const MAX_TODO_TITLE = 120;
const MAX_TODO_STATUS = 60;
const HORIZONS = ['Now', 'Next', 'Later'] as const;

export type Horizon = (typeof HORIZONS)[number];
export interface TodoItem {
  title: string;
  url: string;
  status: string | null;
  horizon: Horizon | null;
  jiraUrl: string | null;
  jiraKey: string | null;
}
export interface TodoList { truncated: boolean; items: TodoItem[] }

/** Clé Jira tirée d'une URL (chemin `/browse/<CLE>` ou segment au motif JIRA_KEY_PATTERN, ADR-0029), null sinon. */
export function jiraKeyOf(url: string): string | null {
  try {
    if (typeof url !== 'string' || url.length > 2000) return null;
    const parsed = new URL(url);
    for (const segment of parsed.pathname.split('/')) {
      let decoded: string;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        continue;
      }
      if (JIRA_KEY_PATTERN.test(decoded)) return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Identifiant de page Notion, en minuscules : paramètre `p` de l'URL s'il porte 32 hexadécimaux (vue « peek » d'une base :
 * le chemin désigne la base, `p` la page), sinon 32 hexadécimaux en fin de chemin (tirets retirés) ; null sinon.
 */
export function notionPageId(url: string): string | null {
  try {
    if (typeof url !== 'string' || url.length > 2000) return null;
    const parsed = new URL(url);
    const peek = parsed.searchParams.get('p');
    if (peek !== null) {
      const fromParam = /^([0-9a-fA-F]{32})$/.exec(peek.replace(/-/g, ''));
      if (fromParam) return fromParam[1].toLowerCase();
    }
    const last = parsed.pathname.split('/').filter((s) => s !== '').pop();
    if (last === undefined) return null;
    const compact = last.replace(/-/g, '');
    const match = /([0-9a-fA-F]{32})$/.exec(compact);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

const LINE_BREAKS = /[\r\n\u2028\u2029]+/g;
/** Contr\u00f4les et caract\u00e8res de format (c\u00e9sure U+00AD, balises U+E00xx\u2026) : m\u00eame motif que le titre d'un sujet (store.ts), que le CLI refuse. */
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/gu;

function shortText(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  const value = cut(sanitize(raw.replace(LINE_BREAKS, ' '), false).replace(CONTROL_OR_FORMAT, ''), max).trim();
  return value === '' ? null : value;
}

/** Un item brut (clés du bloc ou du fichier) ; `null` si inexploitable (titre ou URL fautifs). */
function readItem(raw: unknown, keys: { title: string; status: string; horizon: string; jira: string }): TodoItem | null {
  if (!isRecord(raw)) return null;
  const title = shortText(own(raw, keys.title), MAX_TODO_TITLE);
  if (title === null) return null;
  const rawUrl = own(raw, 'url');
  if (typeof rawUrl !== 'string') return null;
  const url = rawUrl.trim();
  if (httpUrlProblem(url) !== null) return null;

  const rawHorizon = own(raw, keys.horizon);
  const horizon = typeof rawHorizon === 'string' && (HORIZONS as readonly string[]).includes(rawHorizon) ? (rawHorizon as Horizon) : null;

  const rawJira = own(raw, keys.jira);
  let jiraUrl: string | null = null;
  if (typeof rawJira === 'string' && httpUrlProblem(rawJira.trim()) === null) jiraUrl = rawJira.trim();

  return { title, url, status: shortText(own(raw, keys.status), MAX_TODO_STATUS), horizon, jiraUrl, jiraKey: jiraUrl === null ? null : jiraKeyOf(jiraUrl) };
}

/** Items valides, doublons d'URL retirés. `error` si la liste brute n'est pas exploitable. */
function readItems(rawItems: unknown, keys: Parameters<typeof readItem>[1]): { items: TodoItem[] | null; error: string | null; overflow: boolean } {
  if (!Array.isArray(rawItems)) return { items: null, error: 'items : tableau attendu', overflow: false };
  // Au-delà de 100 items : les 100 premiers sont gardés et la liste est marquée tronquée, plutôt que tout refuser.
  const overflow = rawItems.length > MAX_TODO_ITEMS;
  const seen = new Set<string>();
  const items: TodoItem[] = [];
  for (const raw of overflow ? rawItems.slice(0, MAX_TODO_ITEMS) : rawItems) {
    const item = readItem(raw, keys);
    if (item === null || seen.has(item.url)) continue;
    seen.add(item.url);
    items.push(item);
  }
  if (rawItems.length > 0 && items.length === 0) return { items: null, error: 'Aucun item exploitable (titre et URL http(s) attendus).', overflow };
  return { items, error: null, overflow };
}

const BLOCK_KEYS = { title: 'titre', status: 'statut', horizon: 'horizon', jira: 'jira' };
const FILE_KEYS = { title: 'title', status: 'status', horizon: 'horizon', jira: 'jiraUrl' };

/** Bloc ```todo du message final. `absent` quand le texte n'en porte aucun. Ne lève jamais. */
export function extractTodo(text: string): { list: TodoList | null; error: string | null; absent?: true } {
  try {
    if (typeof text !== 'string') return { list: null, error: 'Compte rendu illisible.' };
    const { blocks, lines } = scanFencedBlocks(text, 'todo');
    if (blocks.length === 0) return { list: null, error: 'Aucun bloc ```todo en colonne 0 dans le compte rendu.', absent: true };
    if (blocks.length > 1) return { list: null, error: `${blocks.length} blocs \`\`\`todo trouvés : un seul est accepté, aucune to-do n'est lue.` };
    const block = blocks[0];
    if (block.close < 0) return { list: null, error: 'Le bloc ```todo n\'est pas fermé.' };

    let content = lines
      .slice(block.open + 1, block.close)
      .map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
      .join('\n');
    if (Buffer.byteLength(content, 'utf8') > MAX_TODO_BLOCK_BYTES) {
      return { list: null, error: `Le bloc todo dépasse ${MAX_TODO_BLOCK_BYTES / 1024} Ko.` };
    }
    content = stripBom(content);

    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      return { list: null, error: 'Le bloc todo n\'est pas un JSON valide.' };
    }
    if (!isRecord(data)) return { list: null, error: 'Le bloc todo doit être un objet JSON { tronque, items }.' };
    const truncated = own(data, 'tronque');
    if (truncated !== undefined && truncated !== null && typeof truncated !== 'boolean') return { list: null, error: 'tronque : booléen attendu' };
    const read = readItems(own(data, 'items'), BLOCK_KEYS);
    if (read.items === null) return { list: null, error: read.error };
    return { list: { truncated: truncated === true || read.overflow, items: read.items }, error: null };
  } catch {
    return { list: null, error: 'Analyse du bloc todo impossible.' };
  }
}

/** Relecture de `todo.json` (donnée synchronisée, donc non fiable) : mêmes règles que le bloc. Ne lève jamais. */
export function parseTodoFile(raw: unknown): { list: TodoList | null; error: string | null } {
  try {
    if (!isRecord(raw)) return { list: null, error: 'todo.json : objet attendu' };
    if (own(raw, 'schemaVersion') !== 1) return { list: null, error: 'todo.json : version de schéma inconnue' };
    const truncated = own(raw, 'truncated');
    if (truncated !== undefined && typeof truncated !== 'boolean') return { list: null, error: 'todo.json : truncated booléen attendu' };
    const read = readItems(own(raw, 'items'), FILE_KEYS);
    if (read.items === null) return { list: null, error: read.error };
    return { list: { truncated: truncated === true || read.overflow, items: read.items }, error: null };
  } catch {
    return { list: null, error: 'todo.json illisible' };
  }
}

/** Contenu de `todo.json` pour une liste analysée. */
export function todoFileContent(list: TodoList): { schemaVersion: 1; truncated: boolean; items: TodoItem[] } {
  return { schemaVersion: 1, truncated: list.truncated, items: list.items };
}

/** Rôles dont une lecture réussie est silencieuse : la to-do (ADR-0030), l'agenda et les attentes (ADR-0055), les dépôts cloud (ADR-0056). */
const QUIET_ROLES: ReadonlySet<unknown> = new Set(['todo', 'agenda', 'attentes', 'depots']);

/**
 * Lecture réussie (OK ou PARTIEL ; OK seulement pour `depots`) d'une action qui fournit `todo`, `agenda`, `attentes` ou `depots` : silencieuse. Elle n'entre ni
 * dans la boîte CR ni dans les toasts ni dans « À décider », la liste affichée en est le compte rendu ; PANNE, ECHEC,
 * TIMEOUT et le reste restent visibles comme pour tout run (ADR-0030, ADR-0055). L'instantané relu ne sert qu'à
 * l'affichage, jamais à une ligne de commande.
 */
export function isQuietTodoRead(action: unknown, status: string): boolean {
  if (typeof action !== 'object' || action === null) return false;
  const role = (action as { provides?: unknown }).provides;
  // Rapatriement cloud : PARTIEL dit qu'un compte rendu n'est pas revenu (ou les routines pas lues) ; il reste visible.
  if (role === 'depots') return status === 'OK';
  return QUIET_ROLES.has(role) && (status === 'OK' || status === 'PARTIEL');
}
