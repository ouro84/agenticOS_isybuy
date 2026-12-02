// Claude (#83, ADR-0049, D265 et D268) : la mascotte de Claude Code en pixels, redessinée de mémoire. Corps carré
// terre cuite sous un contour d'encre, bande basse plus sombre, quatre pattes, deux moignons de bras qui changent de
// place avec l'état, yeux en pixels. Il ne penche jamais (`avatars.css`) : un dessin en pixels incliné prend des bords
// en escalier ; sa pose passe par des décalages seuls.
import type { AvatarDrawing } from '../avatarKit.ts';
import { el, frag, STATES, tablet } from '../avatarKit.ts';
import type { HatState } from '../hat.ts';

type Cell = readonly [number, number, number, number];

const pixels = (cells: readonly Cell[], className: string) =>
  cells.map(([x, y, width, height]) => el('rect', { className, x, y, width, height }));

/** Bras de chaque état : la gauche monte vers la pastille à valider, les deux se lèvent quand il est content. */
const NUBS: Record<HatState, readonly Cell[]> = {
  calme: [
    [32, 104, 18, 18],
    [150, 104, 18, 18],
  ],
  travail: [
    [40, 126, 18, 14],
    [142, 126, 18, 14],
  ],
  a_valider: [
    [32, 66, 18, 18],
    [40, 82, 10, 22],
    [150, 104, 18, 18],
  ],
  inquiet: [
    [32, 82, 18, 18],
    [150, 82, 18, 18],
  ],
  content: [
    [30, 52, 18, 18],
    [38, 68, 12, 36],
    [152, 52, 18, 18],
    [150, 68, 12, 36],
  ],
  hors_ligne: [
    [36, 120, 14, 22],
    [150, 120, 14, 22],
  ],
};

/** Yeux en pixels : barres hautes au calme, sourcils au travail, regard décalé à valider, blancs inquiets, arcs heureux, traits fermés. */
const EYES: Record<HatState, () => ReturnType<typeof el>[]> = {
  calme: () => pixels([[70, 90, 10, 20], [120, 90, 10, 20]], 'iz-eye iz-ink'),
  travail: () => [...pixels([[70, 96, 10, 14], [120, 96, 10, 14]], 'iz-eye iz-ink'), ...pixels([[64, 86, 22, 4], [114, 86, 22, 4]], 'iz-ink')],
  a_valider: () => [...pixels([[64, 86, 10, 20], [114, 86, 10, 20]], 'iz-eye iz-ink'), ...pixels([[62, 76, 16, 4], [112, 80, 16, 4]], 'iz-ink')],
  inquiet: () => [
    ...pixels([[65, 85, 20, 20], [115, 85, 20, 20]], 'iz-eye iz-white'),
    ...pixels([[72, 92, 6, 8], [122, 92, 6, 8]], 'iz-eye iz-ink'),
    ...pixels([[60, 74, 15, 4], [125, 74, 15, 4]], 'iz-ink'),
  ],
  content: () =>
    pixels(
      [
        [66, 98, 6, 6],
        [72, 92, 6, 6],
        [78, 98, 6, 6],
        [116, 98, 6, 6],
        [122, 92, 6, 6],
        [128, 98, 6, 6],
      ],
      'iz-eye iz-ink',
    ),
  hors_ligne: () => pixels([[66, 100, 18, 5], [116, 100, 18, 5]], 'iz-ink'),
};

export const claude: AvatarDrawing = {
  hat: {
    calme: { x: 100, y: 72, angle: 4, scale: 0.9 },
    travail: { x: 100, y: 72, angle: 4, scale: 0.9 },
    a_valider: { x: 100, y: 72, angle: 4, scale: 0.9 },
    inquiet: { x: 100, y: 74, angle: 4, scale: 0.9 },
    content: { x: 100, y: 72, angle: 4, scale: 0.9 },
    hors_ligne: { x: 100, y: 72, angle: 0, scale: 0.9 },
  },
  body: ({ tool }) =>
    frag(
      ...pixels(
        [
          [55, 150, 10, 26],
          [75, 150, 10, 26],
          [115, 150, 10, 26],
          [135, 150, 10, 26],
        ],
        'iz-leg',
      ),
      ...STATES.map((state) => el('g', { className: `iz-arms iz-arms--${state}` }, ...pixels(NUBS[state], 'iz-px'))),
      el('rect', { x: 50, y: 70, width: 100, height: 82, fill: 'var(--color-avatar-clawd)' }),
      el('rect', { x: 50, y: 136, width: 100, height: 16, fill: 'var(--color-avatar-clawd-lo)' }),
      el('rect', { className: 'iz-outline', x: 50, y: 70, width: 100, height: 82 }),
      ...STATES.map((state) => el('g', { className: `iz-eyes iz-eyes--${state}` }, ...EYES[state]())),
      tablet(62, 122, tool),
    ),
};
