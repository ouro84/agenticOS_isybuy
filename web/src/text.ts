// Petits utilitaires de texte du lancement et de la palette.

const MARKS = /\p{M}+/gu;

/** Équivalent côté navigateur de `normalizeText` du serveur (src/server/search.ts) : minuscules, NFD, diacritiques retirés. */
export function normalizeText(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(MARKS, '');
}

/** « dossier_cible » → « Dossier cible » : l'intitulé d'un champ généré depuis le nom d'un paramètre. */
export function humanize(name: string): string {
  const words = name.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toLocaleUpperCase('fr') + words.slice(1);
}

/** « 1 proposition », « 3 propositions » : le français met le zéro au singulier. */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count > 1 ? many : one}`;
}

/** Libellé de la pastille d'une ligne de liste : « 3 propositions », puis la décision quand elle est prise. */
export function proposalsChip(count: number, outcome: 'refused' | 'authorized' | null): string {
  const base = plural(count, 'proposition', 'propositions');
  if (outcome === 'refused') return `${base} · ${count > 1 ? 'refusées' : 'refusée'}`;
  if (outcome === 'authorized') return `${base} · ${count > 1 ? 'autorisées' : 'autorisée'}`;
  return base;
}

/** Numéros de proposition en clair : « n° 1 », « n° 1, 3 ». */
export function numbersLabel(numbers: number[]): string {
  return numbers.length === 0 ? 'aucune' : `n° ${numbers.join(', ')}`;
}
