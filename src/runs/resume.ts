// Ligne RESUME d'un CR (ADR-0048, #9) : une phrase écrite par l'agent juste sous sa ligne STATUT, affichée par iZy,
// les listes et le toast. Donnée non fiable (ADR-0015) : `parseResume` la revalide à chaque passage (worker à l'écriture,
// serveur à la relecture). Pur : aucune E/S.

import { maskSecrets } from './secrets.ts';
import { parseStatusLine } from './status.ts';

/** Longueur maximale d'un résumé, en points de code, « … » compris. */
export const RESUME_MAX = 160;

/** Issue de la garde : le texte gardé (`cut` s'il a été coupé), ou le motif du refus. */
export interface ResumeCheck {
  resume?: string;
  cut?: true;
  refused?: string;
}

/** Caractères de contrôle C0 et C1 : remplacés par une espace. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
/** Caractères de format invisibles (espace sans chasse, marques de direction…) : retirés. */
const FORMAT = /\p{Cf}/gu;
/** Une ligne de statut ou de résumé glissée dans la phrase (casse stricte, comme la lecture). */
const FAKE_LINE = /\b(?:STATUT|RESUME)\s*:/;
const TAG = /<\s*\/?\s*[a-z!][^>]*>/i;
/** Markdown qui change le rendu : code, lien ou image, gras ou italique doublés. */
const MARKDOWN = /`|\]\s*\(|!\[|\*\*|__/;
const ADDRESS = /\bhttps?:\/\/|\bwww\.|\bfile:/i;

/** Garde d'une phrase de résumé : nettoyage, refus entier si piégée, coupe au-delà de `RESUME_MAX`. */
export function parseResume(raw: unknown): ResumeCheck {
  if (typeof raw !== 'string') return { refused: 'résumé qui n’est pas un texte' };
  // Masquage borné (fenêtre de 4 × la limite) avant la coupe : le coût reste borné quelle que soit la taille.
  const cleaned = maskSecrets(raw.replace(FORMAT, '').replace(CONTROL, ' '), RESUME_MAX)
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === '') return { refused: 'résumé vide' };
  if (FAKE_LINE.test(cleaned)) return { refused: 'ligne de statut ou de résumé dans la phrase' };
  if (TAG.test(cleaned)) return { refused: 'balise dans la phrase' };
  if (MARKDOWN.test(cleaned)) return { refused: 'Markdown actif dans la phrase' };
  if (ADDRESS.test(cleaned)) return { refused: 'adresse ou lien dans la phrase' };
  const points = Array.from(cleaned);
  if (points.length <= RESUME_MAX) return { resume: cleaned };
  // Coupe au dernier espace avant la limite (place gardée pour « … ») ; un seul mot trop long est coupé en points de code.
  const head = points.slice(0, RESUME_MAX - 1);
  const space = head.lastIndexOf(' ');
  const kept = (space > 0 ? head.slice(0, space) : head).join('').trimEnd();
  return { resume: `${kept}…`, cut: true };
}

/** `RESUME: <phrase>`, mêmes tolérances de mise en forme que la ligne STATUT (status.ts). */
const RESUME_LINE = /^\W*RESUME\s*:[\s*_]*(.*?)[\s*_]*$/;

/** Longueur lue de la ligne RESUME : le motif est quadratique sur un long blanc ; la phrase est coupée à RESUME_MAX ensuite. */
export const RESUME_SCAN = 1000;

/**
 * Résumé lu sur la première ligne non vide qui suit la ligne STATUT, cherchée dans les `maxLines` premières lignes non
 * vides (1 pour un agent, 5 pour un script). null sans ligne STATUT, ou si cette ligne-là n'est pas une ligne RESUME.
 */
export function resumeAfterStatus(lines: readonly string[], maxLines: number): ResumeCheck | null {
  const filled = lines.filter((line) => line.trim() !== '');
  const statusAt = filled.slice(0, maxLines).findIndex((line) => parseStatusLine([line], 1) !== null);
  if (statusAt < 0) return null;
  const next = filled[statusAt + 1];
  if (next === undefined) return null;
  const match = RESUME_LINE.exec(next.slice(0, RESUME_SCAN));
  if (!match) return null;
  return parseResume(match[1]);
}
