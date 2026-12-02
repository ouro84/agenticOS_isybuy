// Ours polaire (#83, ADR-0049, D265) : pelage crème bleuté sous un contour d'encre, oreilles rondes à intérieur rosé,
// museau clair, truffe d'encre, ventre un ton plus bas. Bras en capsule (`--limb` : le pelage).
import type { AvatarDrawing } from '../avatarKit.ts';
import { arms, css, el, eyes, frag, tablet } from '../avatarKit.ts';

const FUR = 'var(--color-avatar-fur)';
const FUR_2 = 'var(--color-avatar-fur-2)';
const outline = (tag: string, attrs: Record<string, unknown>) => el(tag, { className: 'iz-outline', style: css({ fill: FUR }), ...attrs });

export const ours: AvatarDrawing = {
  hat: {
    calme: { x: 100, y: 58, angle: 4, scale: 0.95 },
    travail: { x: 100, y: 58, angle: 4, scale: 0.95 },
    a_valider: { x: 100, y: 58, angle: 4, scale: 0.95 },
    inquiet: { x: 100, y: 60, angle: 4, scale: 0.95 },
    content: { x: 100, y: 58, angle: 4, scale: 0.95 },
    hors_ligne: { x: 100, y: 58, angle: 0, scale: 0.95 },
  },
  body: ({ tool }) =>
    el(
      'g',
      { style: css({ '--limb': FUR }) },
      outline('path', { d: 'M64 148 Q100 138 136 148 Q148 178 130 194 H70 Q52 178 64 148 Z' }),
      el('ellipse', { cx: 100, cy: 174, rx: 20, ry: 14, fill: FUR_2 }),
      ...arms('capsule', [70, 156], [130, 156], [62, 150, 76], 15),
      outline('circle', { cx: 60, cy: 58, r: 17 }),
      el('circle', { cx: 60, cy: 58, r: 8, fill: 'var(--color-avatar-bear-in)' }),
      outline('circle', { cx: 140, cy: 58, r: 17 }),
      el('circle', { cx: 140, cy: 58, r: 8, fill: 'var(--color-avatar-bear-in)' }),
      outline('rect', { x: 38, y: 48, width: 124, height: 108, rx: 54 }),
      el('ellipse', { cx: 100, cy: 128, rx: 27, ry: 20, fill: FUR_2 }),
      el('ellipse', { className: 'iz-ink', cx: 100, cy: 119, rx: 9, ry: 6.5 }),
      el('path', { className: 'iz-stroke', d: 'M100 126v5' }),
      ...eyes(78, 122, 96, 0.95, [100, 136]),
      tablet(62, 150, tool),
    ),
};
