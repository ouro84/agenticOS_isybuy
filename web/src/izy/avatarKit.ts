// Kit de dessin des avatars d'iZy (#83, ADR-0049) : les pièces que les animaux partagent. Module pur, sans JSX :
// `node --test` ne charge pas de `.tsx`, et la coquille (`figureView.ts`) se rend par `react-dom/server` dans les tests.
//
// Repère de la boîte 200×210 d'iZy. Les classes suivent le vocabulaire de `figure.css` (`iz-eyes iz-eyes--<état>`,
// `iz-arms iz-arms--<état>`, `iz-eye`, `iz-tablet`) : la feuille d'iZy montre le groupe de l'état courant et fait cligner
// les `iz-eye`. Les classes propres aux animaux (`iz-ink`, `iz-stroke`, `iz-white`, `iz-glint`, `iz-cap-o`, `iz-cap-i`,
// `iz-outline`) sont peintes par `avatars.css`. Aucune couleur ici : des jetons `--color-avatar-*` seulement.
import { createElement, Fragment } from 'react';
import type { Attributes, CSSProperties, ReactElement, ReactNode } from 'react';
import type { HatAnchor, HatState } from './hat.ts';

/** Dessin d'un avatar : son corps (dans `iz-body`, sous le bonnet) et où poser le bonnet dans chaque état. */
export interface AvatarDrawing {
  body: (context: { tool: string }) => ReactElement;
  hat: Readonly<Record<HatState, HatAnchor>>;
}

export const STATES: readonly HatState[] = ['calme', 'travail', 'a_valider', 'inquiet', 'content', 'hors_ligne'];

export type Point = readonly [number, number];

/** Élément SVG ; les enfants passent en arguments (pas de tableau, donc pas de `key`). */
export function el(tag: string, attrs: Record<string, unknown> | null, ...children: ReactNode[]): ReactElement {
  return createElement(tag, attrs as Attributes | null, ...children);
}

/** Fragment : un corps d'avatar se rend d'un bloc, ses pièces en arguments. */
export function frag(...children: ReactNode[]): ReactElement {
  return createElement(Fragment, null, ...children);
}

/** Style avec propriétés personnalisées (`--limb`, …). */
export const css = (style: Record<string, string | number>): CSSProperties => style as CSSProperties;

const n = (value: number): number => Number(value.toFixed(2));

/**
 * Yeux naturels d'un animal, un groupe par état : ovales d'encre et reflet en calme et au travail, regard décalé vers
 * la pastille à valider, yeux ronds inquiets, arcs heureux et bouche ouverte, traits fermés hors ligne.
 * `left` et `right` : centres des yeux en x ; `cy` : leur hauteur ; `scale` : taille ; `mouth` : centre de la bouche.
 */
export function eyes(left: number, right: number, cy: number, scale: number, mouth: Point): ReactElement[] {
  const r = (value: number): number => n(value * scale);
  const [mx, my] = mouth;
  const oval = (x: number, y: number, ry = 9): ReactElement[] => [
    el('ellipse', { className: 'iz-eye iz-ink', cx: n(x), cy: n(y), rx: r(7), ry: r(ry) }),
    el('circle', { className: 'iz-eye iz-glint', cx: n(x + r(2.5)), cy: n(y - r(3.5)), r: r(2.6) }),
  ];
  const stroke = (d: string): ReactElement => el('path', { className: 'iz-stroke', d });
  const group = (state: HatState, ...children: ReactNode[]): ReactElement =>
    el('g', { className: `iz-eyes iz-eyes--${state}` }, ...children);
  const round = (x: number): ReactElement[] => [
    el('circle', { className: 'iz-eye iz-white', cx: x, cy, r: r(11) }),
    el('circle', { className: 'iz-eye iz-ink', cx: x, cy: n(cy + r(2)), r: r(4.2) }),
  ];
  return [
    group('calme', ...oval(left, cy), ...oval(right, cy), stroke(`M${mx - 8} ${my}q8 6 16 0`)),
    group(
      'travail',
      ...oval(left, cy + r(3), 7.5),
      ...oval(right, cy + r(3), 7.5),
      stroke(`M${n(left - r(9))} ${n(cy - r(12))}h${r(18)}M${n(right - r(9))} ${n(cy - r(12))}h${r(18)}`),
      stroke(`M${mx - 6} ${my + 1}h12`),
    ),
    group(
      'a_valider',
      ...oval(left - r(4), cy - r(2)),
      ...oval(right - r(4), cy - r(2)),
      stroke(`M${n(left - r(13))} ${n(cy - r(14))}q${r(9)}-${r(9)} ${r(19)}-${r(4)}M${n(right - r(10))} ${n(cy - r(15))}h${r(17)}`),
      stroke(`M${mx - 7} ${my + 1}h14`),
    ),
    group(
      'inquiet',
      ...round(left),
      ...round(right),
      stroke(`M${n(left - r(13))} ${n(cy - r(17))}l${r(20)}-${r(7)}M${n(right + r(13))} ${n(cy - r(17))}l-${r(20)}-${r(7)}`),
      stroke(`M${mx - 12} ${my + 2}q4-4 8 0t8 0 8 0`),
    ),
    group(
      'content',
      el('path', {
        className: 'iz-eye iz-stroke',
        d: `M${n(left - r(9))} ${n(cy + r(3))}q${r(9)}-${r(13)} ${r(18)} 0M${n(right - r(9))} ${n(cy + r(3))}q${r(9)}-${r(13)} ${r(18)} 0`,
      }),
      el('path', { className: 'iz-ink', d: `M${mx - 12} ${my - 2}q12 16 24 0z` }),
    ),
    group('hors_ligne', stroke(`M${n(left - r(8))} ${n(cy + r(2))}h${r(16)}M${n(right - r(8))} ${n(cy + r(2))}h${r(16)}`)),
  ];
}

/** Tablette de l'outil (état « travail ») : même écran que le robot, contour d'encre pour les animaux. */
export function tablet(x: number, y: number, tool: string, width = 76, height = 26): ReactElement {
  return el(
    'g',
    { className: 'iz-tablet' },
    el('rect', { x, y, width, height, rx: 5 }),
    el('text', { x: x + width / 2, y: y + height / 2 + 4.5 }, tool),
  );
}

/**
 * Mains de chaque état, à partir des deux épaules (relatives à l'épaule, miroir pour la droite) : le long du corps,
 * sur la tablette, la gauche vers la pastille à valider, levées inquiètes, hautes et écartées en « content » (dessinées
 * avant la tête, elles passent derrière elle : les joues de l'ours et de l'axolotl en cachent le bout), pendantes hors ligne.
 */
function targets(left: Point, right: Point, tab: readonly [number, number, number]): Record<HatState, [Point, Point]> {
  const at = (p: Point, dx: number, dy: number): Point => [p[0] + dx, p[1] + dy];
  const [tx, ty, tw] = tab;
  return {
    calme: [at(left, -8, 30), at(right, 8, 30)],
    travail: [
      [tx + 4, ty + 6],
      [tx + tw - 4, ty + 6],
    ],
    a_valider: [[38, 62], at(right, 8, 30)],
    inquiet: [at(left, -18, -24), at(right, 18, -24)],
    content: [at(left, -26, -50), at(right, 26, -50)],
    hors_ligne: [at(left, -3, 36), at(right, 3, 36)],
  };
}

/** Membre en capsule : un trait d'encre épais, puis le pelage par-dessus (couleur `--limb` du groupe). */
function capsule(a: Point, b: Point, width: number): ReactElement[] {
  const d = `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`;
  return [
    el('path', { className: 'iz-cap-o', d, style: css({ strokeWidth: width + 7 }) }),
    el('path', { className: 'iz-cap-i', d, style: css({ strokeWidth: width }) }),
  ];
}

/** Membre à facettes (renard) : un trapèze et une facette d'ombre vers la patte, sans contour. */
function facetLimb(a: Point, b: Point, width: number, fill: string, paw: string): ReactElement[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length;
  const ny = dx / length;
  const p = (pt: Point, k: number): string => `${(pt[0] + nx * k).toFixed(1)} ${(pt[1] + ny * k).toFixed(1)}`;
  const q = (pt: Point, k: number): string => `${(pt[0] - nx * k).toFixed(1)} ${(pt[1] - ny * k).toFixed(1)}`;
  const mid: Point = [a[0] + dx * 0.55, a[1] + dy * 0.55];
  return [
    el('path', { className: 'iz-facet', style: css({ fill }), d: `M${p(a, width / 2)}L${p(b, width * 0.42)}L${q(b, width * 0.42)}L${q(a, width / 2)}Z` }),
    el('path', { className: 'iz-facet', style: css({ fill: paw }), d: `M${p(mid, width * 0.47)}L${p(b, width * 0.42)}L${q(b, width * 0.42)}Z` }),
  ];
}

/** Bras des six états. `kind` : `capsule` (contour d'encre) ou `facet` (renard). `tab` : x, y, largeur de la tablette. */
export function arms(
  kind: 'capsule' | 'facet',
  left: Point,
  right: Point,
  tab: readonly [number, number, number],
  width: number,
): ReactElement[] {
  const all = targets(left, right, tab);
  return STATES.map((state) => {
    const [l, r] = all[state];
    const drawn =
      kind === 'facet'
        ? [
            ...facetLimb(left, l, width, 'var(--color-avatar-fox-leg)', 'var(--color-avatar-fox-leg-2)'),
            ...facetLimb(right, r, width, 'var(--color-avatar-fox-leg-2)', 'var(--color-avatar-fox-leg)'),
          ]
        : [...capsule(left, l, width), ...capsule(right, r, width)];
    return el('g', { className: `iz-arms iz-arms--${state}` }, ...drawn);
  });
}
