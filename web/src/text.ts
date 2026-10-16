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
