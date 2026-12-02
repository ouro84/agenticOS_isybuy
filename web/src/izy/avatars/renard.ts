// Renard low poly (#83, ADR-0049, D265) : papier plié, facettes ombrées sans contour (quatre roux, trois blancs),
// bavoir blanc, pattes brunes à facettes, queue à pointe blanche, oreilles à intérieur rosé, truffe d'encre.
// Plus petit que le robot sous le bonnet (échelle 0,78), assis sur le front.
import type { AvatarDrawing } from '../avatarKit.ts';
import { arms, el, eyes, frag, tablet } from '../avatarKit.ts';

/** Facette : un triangle ou un quadrilatère plein, teinte `--color-avatar-<tone>`. */
const facet = (tone: string, d: string) => el('path', { fill: `var(--color-avatar-${tone})`, d });

const TAB = [62, 150, 76] as const;

export const renard: AvatarDrawing = {
  hat: {
    calme: { x: 100, y: 64, angle: 4, scale: 0.78 },
    travail: { x: 100, y: 64, angle: 4, scale: 0.78 },
    a_valider: { x: 100, y: 64, angle: 4, scale: 0.78 },
    inquiet: { x: 100, y: 66, angle: 4, scale: 0.78 },
    content: { x: 100, y: 64, angle: 4, scale: 0.78 },
    hors_ligne: { x: 100, y: 64, angle: 0, scale: 0.78 },
  },
  body: ({ tool }) =>
    frag(
      // Queue, pointe blanche
      facet('fox-3', 'M134 168 L172 150 L190 120 L166 150 Z'),
      facet('fox-4', 'M128 192 L134 168 L166 150 L176 176 Z'),
      facet('snow-2', 'M166 150 L190 120 L196 160 L176 176 Z'),
      facet('snow-3', 'M176 176 L196 160 L184 186 Z'),
      // Corps et bavoir
      facet('fox-2', 'M66 140 L86 148 L72 196 L56 196 Z'),
      facet('fox-3', 'M66 140 L56 196 L52 176 Z'),
      facet('fox-4', 'M134 140 L114 148 L128 196 L144 196 Z'),
      facet('fox-3', 'M134 140 L144 196 L148 176 Z'),
      facet('snow-1', 'M80 142 L100 142 L100 190 Z'),
      facet('snow-2', 'M100 142 L120 142 L100 190 Z'),
      facet('snow-2', 'M80 142 L100 190 L74 176 Z'),
      facet('snow-3', 'M120 142 L126 176 L100 190 Z'),
      ...arms('facet', [84, 152], [116, 152], TAB, 15),
      // Oreilles
      facet('fox-2', 'M50 32 L82 62 L44 88 Z'),
      facet('ear-in', 'M54 46 L72 62 L50 78 Z'),
      facet('fox-4', 'M150 32 L118 62 L156 88 Z'),
      facet('ear-in-2', 'M146 46 L128 62 L150 78 Z'),
      // Tête : front, joues, museau blanc
      facet('fox-1', 'M100 58 L64 66 L100 92 Z'),
      facet('fox-2', 'M100 58 L136 66 L100 92 Z'),
      facet('fox-2', 'M64 66 L100 92 L78 98 Z'),
      facet('fox-3', 'M136 66 L100 92 L122 98 Z'),
      facet('fox-3', 'M64 66 L38 98 L78 98 Z'),
      facet('fox-4', 'M136 66 L162 98 L122 98 Z'),
      facet('fox-1', 'M100 92 L78 98 L100 128 Z'),
      facet('fox-2', 'M100 92 L122 98 L100 128 Z'),
      facet('snow-1', 'M38 98 L78 98 L52 126 Z'),
      facet('snow-2', 'M162 98 L122 98 L148 126 Z'),
      facet('snow-1', 'M78 98 L100 128 L52 126 Z'),
      facet('snow-2', 'M122 98 L100 128 L148 126 Z'),
      facet('snow-2', 'M52 126 L100 128 L100 152 Z'),
      facet('snow-3', 'M148 126 L100 128 L100 152 Z'),
      el('path', { className: 'iz-ink', d: 'M93 124 L107 124 L100 132 Z' }),
      ...eyes(80, 120, 102, 0.9, [100, 140]),
      tablet(62, 150, tool),
    ),
};
