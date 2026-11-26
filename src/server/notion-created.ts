// Pages Notion réellement créées par une suite autorisée (#38, S1, ADR-0037) : les URL sont lues dans le RÉSULTAT de l'outil
// `notion-create-pages` du transcript du run, pas dans le texte du compte rendu que l'agent écrit. Lecture seule : le
// transcript passe par `readTranscriptLines` comme pour les appels accordés (ADR-0028), aucun changement du runner ni du worker.
// Une URL lue ici n'est encore qu'une candidate : le serveur la revalide, le CLI aussi.

import { notionCandidates } from '../subjects/notion-link.ts';
import { readTranscriptLines } from './tail.ts';
import type { TailResult } from './tail.ts';

/** Outil de création de pages du connecteur Notion : le seul dont le résultat fait foi. */
export const NOTION_CREATE_TOOL = 'mcp__claude_ai_Notion__notion-create-pages';
/** Lecture du transcript : 8 Mo au plus, par fenêtres de 256 Ko (comme `grantedCalls`). */
const MAX_BYTES = 8 * 1024 * 1024;
const WINDOW_BYTES = 256 * 1024;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Texte d'un bloc `tool_result` : chaîne, ou liste de blocs texte. */
function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((block) => (isObject(block) && typeof block.text === 'string' ? block.text : '')).join('\n');
}

/**
 * URL des pages Notion citées par les résultats réussis de l'outil de création, dans l'ordre du transcript, une par page.
 * Transcript absent ou illisible : liste vide, jamais d'exception.
 */
export function createdPageUrls(read: (offset: number, maxBytes: number) => TailResult): string[] {
  const createIds = new Set<string>();
  const results: string[] = [];
  let offset = 0;
  let consumed = 0;
  try {
    while (consumed < MAX_BYTES) {
      const result = read(offset, WINDOW_BYTES);
      if (result.error) break;
      consumed += Math.max(0, result.offset - offset);
      for (const line of result.lines) {
        let raw: unknown;
        try {
          raw = JSON.parse(line.text);
        } catch {
          continue;
        }
        if (!isObject(raw) || raw.stream !== 'claude' || !isObject(raw.event) || !isObject(raw.event.message)) continue;
        const { type } = raw.event;
        const content = raw.event.message.content;
        if (!Array.isArray(content)) continue;
        for (const block of content) {
          if (!isObject(block)) continue;
          if (type === 'assistant' && block.type === 'tool_use' && block.name === NOTION_CREATE_TOOL && typeof block.id === 'string') createIds.add(block.id);
          else if (type === 'user' && block.type === 'tool_result' && typeof block.tool_use_id === 'string' && createIds.has(block.tool_use_id) && block.is_error !== true) {
            results.push(textOf(block.content));
          }
        }
      }
      offset = result.offset;
      if (!result.more) break;
    }
  } catch {
    return [];
  }
  return notionCandidates(results.join('\n'), { strict: true }).map((entry) => entry.url);
}

/** Pages créées par le run `folder`, lues dans son transcript (original ou compressé). */
export const createdPagesOfRun = (folder: string): string[] => createdPageUrls((offset, maxBytes) => readTranscriptLines(folder, offset, maxBytes));
