// Diff d'un aperçu de proposition par lecture du texte (#41, ADR-0038). L'aperçu est un texte libre de l'agent, donnée non
// fiable : on repère des formes, on ne déduit rien et on n'interprète rien (ni Markdown, ni HTML). Ce qui n'a aucune forme
// reste tel quel.

export type DiffLine =
  | { kind: 'change'; field: string; before: string; after: string }
  | { kind: 'add'; text: string }
  | { kind: 'remove'; text: string }
  | { kind: 'raw'; text: string };

const ADD = /^(?:\+\s+|ajouter(?:\s*:)?\s+)(.+)$/i;
const REMOVE = /^(?:[-−]\s+|retirer(?:\s*:)?\s+)(.+)$/i;
const ARROW = /→|->/;

function parseLine(line: string): DiffLine {
  const trimmed = line.trim();
  const add = ADD.exec(trimmed);
  if (add?.[1]) return { kind: 'add', text: add[1].trim() };
  const remove = REMOVE.exec(trimmed);
  if (remove?.[1]) return { kind: 'remove', text: remove[1].trim() };
  // `champ : avant → après` : le premier « : » suivi d'un blanc nomme le champ (ni URL `https://`, ni heure `12:30`), la
  // première flèche qui le suit sépare avant et après. Un champ ne contient ni `/` ni flèche et n'est pas un nombre.
  const sep = /:\s/.exec(trimmed);
  if (sep && sep.index > 0) {
    const field = trimmed.slice(0, sep.index).trim();
    const rest = trimmed.slice(sep.index + 1);
    const arrow = ARROW.exec(rest);
    if (arrow && field !== '' && !field.includes('/') && !ARROW.test(field) && !/^\d+$/.test(field)) {
      return { kind: 'change', field, before: rest.slice(0, arrow.index).trim(), after: rest.slice(arrow.index + arrow[0].length).trim() };
    }
  }
  return { kind: 'raw', text: line };
}

export const MAX_DIFF_LINES = 200;

/**
 * Lignes repérées (`recognized` = celles qui ne sont pas brutes, sur tout le texte). Au plus `max` lignes sont rendues,
 * `hidden` compte le reste (« … n lignes de plus »). Les lignes vides sont ignorées, le brut garde le texte tel quel.
 */
export function parsePreview(text: string, max: number = MAX_DIFF_LINES): { lines: DiffLine[]; recognized: number; hidden: number } {
  const all = text.split(/\r?\n/).filter((l) => l.trim() !== '').map(parseLine);
  return { lines: all.slice(0, max), recognized: all.filter((l) => l.kind !== 'raw').length, hidden: Math.max(0, all.length - max) };
}
