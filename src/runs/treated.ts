// Analyse du bloc `traitees` d'un compte rendu (issue #30, ADR-0031) : les ids des questions reçues d'un autre run que le
// livrable de la cible traite, avec une ligne de résumé. Même discipline que `proposals.ts` et `questions.ts` : le texte
// analysé est une donnée NON FIABLE ; module pur, sans exception, balayage ligne à ligne, un seul bloc accepté, bloc en
// colonne 0, caractères invisibles retirés et signalés. Les clés JSON de l'agent sont en français ; l'interface est en anglais.

import { isRecord, own, sanitize, scanFencedBlocks } from './proposals.ts';
import { QUESTION_ID_PATTERN, RESERVED_QUESTION_IDS } from './questions.ts';
import { stripBom } from '../util/guards.ts';

export const MAX_TREATED = 20;
export const MAX_TREATED_BLOCK_BYTES = 16 * 1024;
export const MAX_TREATED_SUMMARY = 300;

export interface TreatedItem {
  /** Id d'une question reçue, à l'identique. */
  id: string;
  /** Ce que le livrable répond : une ligne, 300 caractères au plus. */
  summary: string;
}

export interface ParsedTreated {
  /** `null` si aucun bloc, ou bloc inutilisable (alors `error` est renseignée sauf absence). */
  items: TreatedItem[] | null;
  error: string | null;
  /** Items écartés, ids en double, caractères retirés : lignes courtes pour le transcript. */
  warnings: string[];
}

const label = (value: string) => (value.length > 40 ? `${value.slice(0, 39)}…` : value);

/** Extrait et valide le bloc `traitees` d'un compte rendu. Ne lève jamais. */
export function parseTreated(report: string): ParsedTreated {
  const warnings: string[] = [];
  const fail = (error: string): ParsedTreated => ({ items: null, error, warnings });
  try {
    if (typeof report !== 'string') return fail('Compte rendu illisible.');
    const { blocks, lines } = scanFencedBlocks(report, 'traitees');
    if (blocks.length === 0) return { items: null, error: null, warnings }; // absence : rien n'est traité, ce n'est pas une erreur
    if (blocks.length > 1) {
      return fail(`${blocks.length} blocs \`\`\`traitees trouvés : un seul est accepté, aucune question n'est déclarée traitée.`);
    }
    const block = blocks[0];
    if (block.close < 0) return fail('Le bloc ```traitees n\'est pas fermé.');

    let content = lines
      .slice(block.open + 1, block.close)
      .map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
      .join('\n');
    if (Buffer.byteLength(content, 'utf8') > MAX_TREATED_BLOCK_BYTES) {
      return fail(`Le bloc traitees dépasse ${MAX_TREATED_BLOCK_BYTES / 1024} Ko.`);
    }
    content = stripBom(content);

    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      return fail('Le bloc traitees n\'est pas un JSON valide.');
    }
    if (isRecord(data) && Object.hasOwn(data, 'traitees')) data = data.traitees;
    if (!Array.isArray(data)) return fail('Le bloc traitees doit être un tableau JSON.');
    if (data.length > MAX_TREATED) return fail(`${data.length} questions traitées : ${MAX_TREATED} au plus.`);

    const items: TreatedItem[] = [];
    const seen = new Set<string>();
    for (const [index, raw] of data.entries()) {
      const where = `élément ${index + 1} du bloc traitees`;
      if (!isRecord(raw)) {
        warnings.push(`${where} ignoré : un objet {id, resume} est attendu`);
        continue;
      }
      const id = own(raw, 'id');
      if (typeof id !== 'string' || !QUESTION_ID_PATTERN.test(id) || RESERVED_QUESTION_IDS.includes(id)) {
        warnings.push(`${where} ignoré : id invalide`);
        continue;
      }
      const rawSummary = own(raw, 'resume');
      if (typeof rawSummary !== 'string') {
        warnings.push(`${where} (${id}) ignoré : resume : chaîne attendue`);
        continue;
      }
      if (/[\n\r\u2028\u2029]/.test(rawSummary)) {
        warnings.push(`${where} (${id}) ignoré : resume : une seule ligne attendue`);
        continue;
      }
      const summary = sanitize(rawSummary, false).trim();
      if (summary !== rawSummary.trim()) warnings.push(`${where} (${id}) : caractères invisibles ou de contrôle retirés du resume`);
      if (summary === '') {
        warnings.push(`${where} (${id}) ignoré : resume vide`);
        continue;
      }
      if (summary.length > MAX_TREATED_SUMMARY) {
        warnings.push(`${where} (${id}) ignoré : resume de ${MAX_TREATED_SUMMARY} caractères au plus`);
        continue;
      }
      if (seen.has(id)) {
        warnings.push(`id « ${label(id)} » en double dans le bloc traitees : première occurrence gardée`);
        continue;
      }
      seen.add(id);
      items.push({ id, summary });
    }
    return { items, error: null, warnings };
  } catch {
    return fail('Analyse du bloc traitees impossible.');
  }
}

/**
 * Items limités aux ids envoyés : `kept` dans l'ordre d'entrée, `ignored` = ids absents de l'envoi (sans doublon,
 * pour l'avertissement du transcript). Ne lève jamais.
 */
export function filterTreated(items: TreatedItem[], sentIds: readonly string[]): { kept: TreatedItem[]; ignored: string[] } {
  const sent = new Set(sentIds);
  const kept: TreatedItem[] = [];
  const ignored: string[] = [];
  for (const item of items) {
    if (sent.has(item.id)) kept.push(item);
    else if (!ignored.includes(item.id)) ignored.push(item.id);
  }
  return { kept, ignored };
}

/**
 * Liste relue d'un meta.json (`treatedQuestions`) champ par champ : 0 à 20 objets `{ id, summary }`, id au motif et non
 * réservé, résumé d'une ligne de 300 caractères au plus, ids uniques. `null` si la forme est mauvaise. Le meta.json est
 * synchronisé par OneDrive, donc modifiable.
 */
export function readTreated(raw: unknown): TreatedItem[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_TREATED) return null;
  const items: TreatedItem[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.summary !== 'string') return null;
    if (!QUESTION_ID_PATTERN.test(item.id) || RESERVED_QUESTION_IDS.includes(item.id) || seen.has(item.id)) return null;
    if (item.summary.trim() === '' || item.summary.length > MAX_TREATED_SUMMARY || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(item.summary)) return null;
    seen.add(item.id);
    items.push({ id: item.id, summary: item.summary });
  }
  return items;
}
