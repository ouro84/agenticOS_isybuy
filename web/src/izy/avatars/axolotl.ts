// Axolotl (#83, ADR-0049, D265) : tête plate et large sous un contour d'encre, trois branchies à plumes de chaque côté,
// yeux écartés, joues roses, petit corps et queue à nageoire. Bras en capsule (`--limb` : la peau).
import type { AvatarDrawing } from '../avatarKit.ts';
import { arms, css, el, eyes, tablet } from '../avatarKit.ts';

const SKIN = 'var(--color-avatar-axo)';
const GILLS = ['M48 84 Q30 66 30 42', 'M40 104 Q18 96 8 76', 'M42 124 Q18 128 6 116', 'M152 84 Q170 66 170 42', 'M160 104 Q182 96 192 76', 'M158 124 Q182 128 194 116'];
const PLUMES = [
  'M36 66l-9-3M33 54l-9 0M31 77l-8 5',
  'M26 98l-6-7M16 90l-5-8M30 101l-3 8',
  'M26 126l-4 7M16 121l-6 5M30 127l1 8',
  'M164 66l9-3M167 54l9 0M169 77l8 5',
  'M174 98l6-7M184 90l5-8M170 101l3 8',
  'M174 126l4 7M184 121l6 5M170 127l-1 8',
];
const cheek = (cx: number) => el('ellipse', { cx, cy: 124, rx: 9, ry: 6, fill: 'var(--color-avatar-axo-cheek)', opacity: 0.55 });

export const axolotl: AvatarDrawing = {
  hat: {
    calme: { x: 100, y: 72, angle: 4, scale: 0.9 },
    travail: { x: 100, y: 72, angle: 4, scale: 0.9 },
    a_valider: { x: 100, y: 72, angle: 4, scale: 0.9 },
    inquiet: { x: 100, y: 74, angle: 4, scale: 0.9 },
    content: { x: 100, y: 72, angle: 4, scale: 0.9 },
    hors_ligne: { x: 100, y: 72, angle: 0, scale: 0.9 },
  },
  body: ({ tool }) =>
    el(
      'g',
      { style: css({ '--limb': SKIN }) },
      el('path', { className: 'iz-outline', style: css({ fill: 'var(--color-avatar-axo-lo)' }), d: 'M124 182 Q152 190 176 170 Q186 160 184 150 Q172 172 136 172 Z' }),
      el('path', { className: 'iz-outline', style: css({ fill: SKIN }), d: 'M70 146 Q100 154 130 146 Q138 176 122 190 H78 Q62 176 70 146 Z' }),
      ...arms('capsule', [76, 158], [124, 158], [62, 150, 76], 12),
      el('g', { className: 'iz-gills' }, ...GILLS.map((d) => el('path', { d }))),
      el('g', { className: 'iz-plumes' }, ...PLUMES.map((d) => el('path', { d }))),
      el('path', {
        className: 'iz-outline',
        style: css({ fill: SKIN }),
        d: 'M36 108 C36 80 64 66 100 66 C136 66 164 80 164 108 C164 136 138 152 100 152 C62 152 36 136 36 108 Z',
      }),
      cheek(62),
      cheek(138),
      ...eyes(66, 134, 100, 0.9, [100, 124]),
      tablet(62, 150, tool),
    ),
};
