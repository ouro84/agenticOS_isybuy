// Projection des lignes de transcript.jsonl en étapes lisibles pour le panneau « En direct » (R28).
// Le navigateur ne reçoit que ces étapes (quelques Ko), jamais le transcript brut ni le contenu des outils.
// Coquille neutre (ADR-0001) : aucune règle propre à un outil métier, les résumés passent par une liste de clés génériques.
//
// Liste blanche : tout ce qui n'est pas dans cette table est ignoré.
//
//   ligne du transcript                                   étape
//   ----------------------------------------------------  -------------------------------------------------
//   { stream: stdout | stderr | system, line }            line   { stream, text ≤ 500 }
//   claude system/init                                    init   { model }
//   claude system/permission_denied                       denied { name, summary, toolUseId }
//   claude assistant, bloc text non vide                  text   { text ≤ 500 }
//   claude assistant, bloc tool_use                       tool   { name, summary ≤ 120, toolUseId, parentToolUseId }
//   claude user, bloc tool_result                         result { ok, bytes, toolUseId, parentToolUseId }
//   claude result                                         end    { status (sous-type brut), ok }
//
// Ignorés notamment : system/hook_*, system/thinking_tokens, system/commands_changed, rate_limit_event,
// blocs thinking, blocs text d'un événement user (texte d'un skill chargé), champ tool_use_result, types inconnus.

import { maskSecrets } from '../runs/secrets.ts';
import { readNewLines } from './tail.ts';
import type { TailResult } from './tail.ts';

// Réexport : le masquage vit dans src/runs/secrets.ts (partagé avec le worker, sans dépendance vers le serveur).
export { maskSecrets };

export type StepKind = 'init' | 'tool' | 'result' | 'text' | 'denied' | 'end' | 'line';

export interface Step {
  kind: StepKind;
  /** Offset d'octet de la ligne source dans transcript.jsonl. */
  o: number;
  /** Rang de l'étape dans sa ligne source. */
  i: number;
  at: string;
  name?: string;
  summary?: string;
  text?: string;
  toolUseId?: string;
  parentToolUseId?: string;
  ok?: boolean;
  bytes?: number;
  model?: string;
  status?: string;
  stream?: 'stdout' | 'stderr' | 'system';
}

export interface ProjectContext {
  /** Dossier de travail du run (`meta.action.cwd`) : les chemins dessous s'affichent relatifs. */
  cwd: string | null;
}

const SUMMARY_MAX = 120;
const TEXT_MAX = 500;
const FIELD_MAX = 120;
const STEP_MAX_BYTES = 1024;

/** Clés d'entrée d'outil qui résument l'appel, par ordre de préférence. */
const SUMMARY_KEYS = ['command', 'file_path', 'path', 'pattern', 'query', 'jql', 'issueIdOrKey', 'key', 'url', 'skill', 'description', 'prompt'];
const PATH_KEYS = new Set(['file_path', 'path']);
/** Clés retirées avant de résumer une entrée par son JSON : contenus potentiellement volumineux ou sensibles. */
const BULKY_KEYS = new Set(['content', 'new_string', 'old_string', 'new_source', 'edits', 'todos', 'data', 'body', 'text']);
const LINE_STREAMS = new Set(['stdout', 'stderr', 'system']);

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

// ---------------------------------------------------------------------------------------------------------------
// Texte : masquage, compactage, troncature par points de code


/** Tronque à `max` points de code, points de suspension compris ; jamais de demi-paire de substitution. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const points = Array.from(text);
  if (points.length <= max) return text;
  if (max <= 0) return '';
  return points.slice(0, max - 1).join('') + '…';
}

/** Tronque par le début (le nom du fichier reste visible). */
function truncateStart(text: string, max: number): string {
  const points = Array.from(text);
  if (points.length <= max) return text;
  return '…' + points.slice(points.length - (max - 1)).join('');
}

const compact = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Chemin relatif au cwd du run quand il est dessous (comparaison insensible à la casse et au séparateur). */
function shortenPath(value: string, cwd: string | null): string {
  const trimmed = value.trim();
  if (cwd) {
    const base = cwd.replace(/[\\/]+$/, '');
    const normalize = (text: string) => text.replace(/\\/g, '/').toLowerCase();
    if (base && normalize(trimmed) === normalize(base)) return '.';
    if (base && normalize(trimmed).startsWith(normalize(base) + '/')) return truncateStart(maskSecrets(trimmed.slice(base.length + 1), SUMMARY_MAX, true), SUMMARY_MAX);
  }
  return truncateStart(maskSecrets(trimmed, SUMMARY_MAX, true), SUMMARY_MAX);
}

/** Nom affiché d'un outil : `mcp__<serveur>__<outil>` devient `<serveur>/<outil>`. */
export function displayToolName(name: string): string {
  if (name.startsWith('mcp__')) {
    const rest = name.slice(5);
    const separator = rest.indexOf('__');
    if (separator > 0 && separator < rest.length - 2) return `${rest.slice(0, separator)}/${rest.slice(separator + 2)}`;
  }
  return name;
}

/** Résumé neutre d'une entrée d'outil : première clé générique présente, sinon début du JSON sans les contenus. */
export function summarizeInput(input: unknown, cwd: string | null): string {
  if (!isObject(input)) return '';
  for (const key of SUMMARY_KEYS) {
    const value = input[key];
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const text = String(value);
    if (!text.trim()) continue;
    if (PATH_KEYS.has(key)) return shortenPath(text, cwd);
    return truncate(maskSecrets(compact(text), SUMMARY_MAX), SUMMARY_MAX);
  }
  const rest: Json = {};
  for (const [key, value] of Object.entries(input)) if (!BULKY_KEYS.has(key)) rest[key] = value;
  let json: string;
  try {
    json = JSON.stringify(rest);
  } catch {
    return '';
  }
  return truncate(maskSecrets(compact(json), SUMMARY_MAX), SUMMARY_MAX);
}

// ---------------------------------------------------------------------------------------------------------------
// Borne de taille d'une étape

const SHRINKABLE: Array<keyof Step> = ['text', 'summary', 'name', 'status', 'model', 'toolUseId', 'parentToolUseId', 'at'];
const byteSize = (step: Step): number => Buffer.byteLength(JSON.stringify(step), 'utf8');

/** Resserre les champs texte, le plus lourd d'abord, jusqu'à ce que `JSON.stringify(step)` tienne en 1 Ko. */
function fit(step: Step): Step {
  for (let size = byteSize(step); size > STEP_MAX_BYTES; size = byteSize(step)) {
    let heaviest: keyof Step | null = null;
    let heaviestBytes = 0;
    for (const key of SHRINKABLE) {
      const value = step[key];
      if (typeof value !== 'string' || value.length === 0) continue;
      const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
      if (bytes > heaviestBytes) {
        heaviest = key;
        heaviestBytes = bytes;
      }
    }
    if (heaviest === null) break;
    const value = step[heaviest] as string;
    const points = Array.from(value).length;
    const excess = size - STEP_MAX_BYTES;
    const ratio = Math.max(0, (heaviestBytes - excess) / heaviestBytes);
    const target = Math.min(points - 1, Math.floor(points * ratio));
    (step as unknown as Json)[heaviest] = truncate(value, Math.max(0, target));
  }
  return step;
}

// ---------------------------------------------------------------------------------------------------------------
// Projection

function capped(value: unknown): string | undefined {
  const text = str(value);
  return text === undefined || text === '' ? undefined : truncate(text, FIELD_MAX);
}

function contentBytes(content: unknown): number {
  if (content === undefined || content === null) return 0;
  if (typeof content === 'string') return Buffer.byteLength(content, 'utf8');
  try {
    return Buffer.byteLength(JSON.stringify(content) ?? '', 'utf8');
  } catch {
    return 0;
  }
}

function blocksOf(message: unknown): unknown[] {
  if (!isObject(message)) return [];
  const content = message.content;
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? content : [];
}

type Draft = Omit<Step, 'o' | 'i' | 'at'>;

function claudeDrafts(event: Json, context: ProjectContext): Draft[] {
  const type = event.type;
  const parentToolUseId = capped(event.parent_tool_use_id);

  if (type === 'system') {
    if (event.subtype === 'init') return [{ kind: 'init', model: capped(event.model) }];
    if (event.subtype === 'permission_denied') {
      const name = str(event.tool_name);
      const message = str(event.message);
      return [{
        kind: 'denied',
        name: name ? displayToolName(name) : undefined,
        summary: message ? truncate(maskSecrets(compact(message), SUMMARY_MAX), SUMMARY_MAX) : undefined,
        toolUseId: capped(event.tool_use_id),
      }];
    }
    return [];
  }

  if (type === 'assistant') {
    const drafts: Draft[] = [];
    for (const block of blocksOf(event.message)) {
      if (!isObject(block)) continue;
      if (block.type === 'text') {
        const text = str(block.text)?.trim();
        if (text) drafts.push({ kind: 'text', text: truncate(maskSecrets(text, TEXT_MAX), TEXT_MAX), parentToolUseId });
      } else if (block.type === 'tool_use') {
        const name = str(block.name);
        drafts.push({
          kind: 'tool',
          name: name ? displayToolName(name) : undefined,
          summary: summarizeInput(block.input, context.cwd),
          toolUseId: capped(block.id),
          parentToolUseId,
        });
      }
    }
    return drafts;
  }

  if (type === 'user') {
    // Seuls les blocs tool_result comptent ; `tool_use_result` (copie volumineuse du résultat) n'est jamais lu.
    const drafts: Draft[] = [];
    for (const block of blocksOf(event.message)) {
      if (!isObject(block) || block.type !== 'tool_result') continue;
      drafts.push({
        kind: 'result',
        ok: block.is_error !== true,
        bytes: contentBytes(block.content),
        toolUseId: capped(block.tool_use_id),
        parentToolUseId,
      });
    }
    return drafts;
  }

  if (type === 'result') return [{ kind: 'end', status: capped(event.subtype), ok: event.is_error !== true }];
  return [];
}

/** Retire les champs absents pour que l'étape sérialisée reste minimale. */
function clean(step: Step): Step {
  for (const key of Object.keys(step) as Array<keyof Step>) if (step[key] === undefined) delete step[key];
  return step;
}

/** Projection pure d'une ligne déjà lue (`{ t, stream, line }` ou `{ t, stream: 'claude', event }`) en étapes. */
export function projectEvent(raw: unknown, o: number, context: ProjectContext): Step[] {
  if (!isObject(raw)) return [];
  const at = truncate(str(raw.t) ?? '', 40);
  const stream = raw.stream;
  let drafts: Draft[] = [];
  if (typeof stream === 'string' && LINE_STREAMS.has(stream)) {
    const line = str(raw.line) ?? '';
    drafts = [{ kind: 'line', stream: stream as Step['stream'], text: truncate(maskSecrets(line, TEXT_MAX), TEXT_MAX) }];
  } else if (stream === 'claude' && isObject(raw.event)) {
    drafts = claudeDrafts(raw.event, context);
  }
  return drafts.map((draft, i) => fit(clean({ ...draft, o, i, at } as Step)));
}

/** Projette une ligne brute de transcript.jsonl ; une ligne illisible est signalée (`skipped`), jamais d'exception. */
export function projectLine(text: string, o: number, context: ProjectContext): { steps: Step[]; skipped: boolean } {
  if (text.trim() === '') return { steps: [], skipped: false };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { steps: [], skipped: true };
  }
  if (!isObject(raw)) return { steps: [], skipped: true };
  try {
    return { steps: projectEvent(raw, o, context), skipped: false };
  } catch {
    return { steps: [], skipped: true };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Appels faits avec les outils accordés (suite « Autoriser et continuer », ADR-0015)

export interface GrantedCall {
  /** Nom complet de l'outil MCP, tel qu'accordé (comparable à `authorization.tools`). */
  tool: string;
  /** Résumé court de l'entrée de l'appel : première clé générique, masquée et tronquée comme une étape. */
  target: string;
}

/** Lecture du transcript d'une suite : 8 Mo au plus, par fenêtres de 256 Ko ; 50 appels rendus au plus. */
const GRANTED_MAX_BYTES = 8 * 1024 * 1024;
const GRANTED_WINDOW_BYTES = 256 * 1024;
export const MAX_GRANTED_CALLS = 50;

/**
 * Appels `tool_use` faits avec l'un des outils accordés, dans l'ordre du transcript. Un appel que les permissions ont
 * refusé (`system/permission_denied` du même `tool_use_id`) n'est pas un appel fait. Transcript absent ou illisible :
 * liste vide, jamais d'exception. Les entrées d'outil restent côté serveur : seul le résumé masqué sort.
 */
export function grantedCalls(source: string | ((offset: number, maxBytes: number) => TailResult), tools: readonly string[], cwd: string | null): GrantedCall[] {
  // Fichier, ou lecteur de transcript (original ou compressé, ADR-0028).
  const read = typeof source === 'string' ? (offset: number, maxBytes: number) => readNewLines(source, offset, maxBytes) : source;
  const granted = new Set(tools);
  if (granted.size === 0) return [];
  const calls: Array<GrantedCall & { id: string | undefined }> = [];
  const denied = new Set<string>();
  let offset = 0;
  let consumed = 0;
  while (consumed < GRANTED_MAX_BYTES) {
    const result = read(offset, GRANTED_WINDOW_BYTES);
    if (result.error) break;
    consumed += Math.max(0, result.offset - offset);
    for (const line of result.lines) {
      let raw: unknown;
      try {
        raw = JSON.parse(line.text);
      } catch {
        continue;
      }
      if (!isObject(raw) || raw.stream !== 'claude' || !isObject(raw.event)) continue;
      const event = raw.event;
      if (event.type === 'system' && event.subtype === 'permission_denied') {
        const id = str(event.tool_use_id);
        if (id) denied.add(id);
      } else if (event.type === 'assistant') {
        for (const block of blocksOf(event.message)) {
          if (!isObject(block) || block.type !== 'tool_use') continue;
          const name = str(block.name);
          if (name === undefined || !granted.has(name)) continue;
          calls.push({ tool: name, target: summarizeInput(block.input, cwd), id: str(block.id) });
        }
      }
    }
    offset = result.offset;
    if (!result.more) break;
  }
  return calls.filter((call) => call.id === undefined || !denied.has(call.id)).slice(0, MAX_GRANTED_CALLS).map(({ tool, target }) => ({ tool, target }));
}
