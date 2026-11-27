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
  // `champ : avant → après` : le premier deux-points nomme le champ, la première flèche qui le suit sépare avant et après.
  const colon = trimmed.indexOf(':');
  if (colon > 0) {
    const rest = trimmed.slice(colon + 1);
    const arrow = ARROW.exec(rest);
    const field = trimmed.slice(0, colon).trim();
    if (arrow && field !== '' && !ARROW.test(field)) {
      return { kind: 'change', field, before: rest.slice(0, arrow.index).trim(), after: rest.slice(arrow.index + arrow[0].length).trim() };
    }
  }
  return { kind: 'raw', text: line };
}

/** Lignes repérées (`recognized` = celles qui ne sont pas brutes) ; les lignes vides sont ignorées, le brut garde le texte tel quel. */
export function parsePreview(text: string): { lines: DiffLine[]; recognized: number } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '').map(parseLine);
  return { lines, recognized: lines.filter((l) => l.kind !== 'raw').length };
}
