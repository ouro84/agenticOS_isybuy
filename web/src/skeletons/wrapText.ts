// Texte inerte d'un SkeletonWrap (#78) : des « mots » de `x` de longueurs variées, séparés par des espaces simples.
// Les espaces sont les points de coupure qui font passer la barre à la ligne comme le vrai texte (une barre par ligne,
// box-decoration-break: clone) ; une chaîne d'espaces insécables ou consécutives se replierait en une seule barre.

const SIZES = [5, 3, 7, 4, 6, 2, 8];

export function wrapText(chars: number): string {
  let text = '';
  for (let i = 0; text.length < chars; i += 1) text += `${text ? ' ' : ''}${'x'.repeat(SIZES[i % SIZES.length] ?? 4)}`;
  // Une coupe ne doit pas laisser d'espace en bord de texte : le dernier caractère devient une lettre.
  const cut = text.slice(0, chars);
  return cut.endsWith(' ') ? `${cut.slice(0, -1)}x` : cut;
}
