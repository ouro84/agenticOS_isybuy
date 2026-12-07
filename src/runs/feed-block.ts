// Bloc JSON d'un rôle fourni (ADR-0030, ADR-0055) : un seul bloc ```<nom> en colonne 0 dans le message final, fermé,
// borné en taille, BOM retiré, JSON objet. Donnée NON FIABLE : pur, sans exception, même discipline que `todo.ts`.

import { cut, isRecord, sanitize, scanFencedBlocks } from './proposals.ts';
import { stripBom } from '../util/guards.ts';

export type FencedJson =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string; absent?: true };

/** Objet JSON du bloc ```<name> du texte ; `absent` quand le texte n'en porte aucun. Ne lève jamais. */
export function extractFencedJson(text: string, name: string, maxBytes: number): FencedJson {
  try {
    if (typeof text !== 'string') return { ok: false, error: 'Compte rendu illisible.' };
    const { blocks, lines } = scanFencedBlocks(text, name);
    if (blocks.length === 0) return { ok: false, error: `Aucun bloc \`\`\`${name} en colonne 0 dans le compte rendu.`, absent: true };
    if (blocks.length > 1) return { ok: false, error: `${blocks.length} blocs \`\`\`${name} trouvés : un seul est accepté.` };
    const block = blocks[0]!;
    if (block.close < 0) return { ok: false, error: `Le bloc \`\`\`${name} n'est pas fermé.` };
    let content = lines
      .slice(block.open + 1, block.close)
      .map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line))
      .join('\n');
    if (Buffer.byteLength(content, 'utf8') > maxBytes) return { ok: false, error: `Le bloc ${name} dépasse ${Math.round(maxBytes / 1024)} Ko.` };
    content = stripBom(content);
    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      return { ok: false, error: `Le bloc ${name} n'est pas un JSON valide.` };
    }
    if (!isRecord(data)) return { ok: false, error: `Le bloc ${name} doit être un objet JSON.` };
    return { ok: true, data };
  } catch {
    return { ok: false, error: `Analyse du bloc ${name} impossible.` };
  }
}

const LINE_BREAKS = /[\r\n\u2028\u2029]+/g;
/** Contrôles, caractères de format et demi-codets isolés (même motif que le titre d'un sujet, plus `Cs`). */
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}\p{Cs}]/gu;

/** Texte d'une ligne, sans invisible ni contrôle, coupé à `max` ; null si absent, pas une chaîne ou vide. */
export function oneLine(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  const value = cut(sanitize(raw.replace(LINE_BREAKS, ' '), false).replace(CONTROL_OR_FORMAT, '').replace(/\s+/g, ' '), max).trim();
  return value === '' ? null : value;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `AAAA-MM-JJ` exact (10 caractères) et date réelle du calendrier. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || value.length !== 10) return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const DATE_TIME_PATTERN = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,3})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

/** Instant d'une date et heure ISO 8601 AVEC fuseau (`Z` ou `±hh:mm`), date réelle ; null sinon (une heure sans fuseau est ambiguë). */
export function instantOf(value: unknown): number | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const match = DATE_TIME_PATTERN.exec(value);
  if (!match || !isCalendarDate(match[1])) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}
