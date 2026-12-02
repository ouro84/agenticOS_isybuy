// Coquille commune d'iZy (#83, ADR-0049) : ce qui ne change pas d'un avatar à l'autre. Module pur, sans JSX ni hook :
// `IzyFigure.tsx` le rend avec l'état, l'avatar et le clignement qu'il a calculés, et `node --test` le rend par
// `react-dom/server`.
//
// Ordre dans le SVG : ombre, puis `iz-body` (corps de l'avatar, puis bonnet, dernier enfant : il suit la pose et passe
// sous les pastilles), puis les pastilles communes (goutte, « ! », bulle à vous, prise, « z », étincelles), puis la
// pastille de statut. Hors du SVG : l'onde et les douze confettis. `figure.css` montre ce que l'état demande,
// `avatars.css` peint les animaux et choisit entre la prise (robot) et les « z » (animaux) hors ligne.
import { createElement } from 'react';
import type { CSSProperties, ReactElement, ReactNode, Ref } from 'react';
import type { RunStatus } from '../api.ts';
import type { AvatarId } from './avatar.ts';
import { el } from './avatarKit.ts';
import { AVATAR_DRAWINGS } from './avatars/index.ts';
import type { HatState } from './hat.ts';
import { hatElement } from './hatView.ts';

export interface FigureViewProps {
  avatar: AvatarId;
  state: HatState;
  /** Largeur CSS ; la hauteur suit (boîte 200×210). */
  size: string;
  tool?: string;
  mark?: RunStatus;
  /** Pictogramme de la pastille (`GlyphShape`, posé par `IzyFigure.tsx`). */
  markGlyph?: ReactNode;
  hat: boolean;
  blinking: boolean;
  label?: string;
  className?: string;
  rootRef?: Ref<HTMLSpanElement>;
}

/** Confettis : douze losanges, direction (en px pour un iZy de 200 px de large) et couleur fixes, aucun hasard. */
const CONFETTI: ReadonlyArray<{ x: number; y: number; tone: string }> = [
  { x: -120, y: -90, tone: 'var(--color-status-ok)' },
  { x: -70, y: -130, tone: 'var(--color-accent)' },
  { x: 0, y: -145, tone: 'var(--color-status-partiel)' },
  { x: 70, y: -130, tone: 'var(--color-status-a-valider)' },
  { x: 120, y: -90, tone: 'var(--color-status-en-cours)' },
  { x: 140, y: -20, tone: 'var(--color-status-ok)' },
  { x: 115, y: 50, tone: 'var(--color-accent)' },
  { x: 60, y: 85, tone: 'var(--color-status-timeout)' },
  { x: -60, y: 85, tone: 'var(--color-status-a-valider)' },
  { x: -115, y: 50, tone: 'var(--color-status-en-cours)' },
  { x: -140, y: -20, tone: 'var(--color-status-partiel)' },
  { x: 25, y: -60, tone: 'var(--color-status-ok)' },
];

const path = (d: string, className?: string, style?: CSSProperties) => el('path', { className, d, style });

/** Pastilles communes, montrées par l'état (`figure.css`) ; « z » ou prise hors ligne selon l'avatar (`avatars.css`). */
function pips(): ReactElement[] {
  return [
    el('g', { className: 'iz-sweat' }, path('M168 58q9 13 0 19q-9-6 0-19z')),
    el('g', { className: 'iz-alert' }, el('rect', { x: 146, y: 2, width: 11, height: 26, rx: 4 }), el('circle', { cx: 151.5, cy: 37, r: 5.5 })),
    // À valider : bulle « … », c'est à vous.
    el(
      'g',
      { className: 'iz-ask' },
      path('M160 6h26q8 0 8 8v16q0 8-8 8h-16l-12 10 3-10q-9 0-9-8V14q0-8 8-8z', 'iz-ask__bubble'),
      el('circle', { cx: 163, cy: 22, r: 3.4 }),
      el('circle', { cx: 173, cy: 22, r: 3.4 }),
      el('circle', { cx: 183, cy: 22, r: 3.4 }),
    ),
    // Hors ligne du robot : prise débranchée, la fiche à distance de son socle.
    el(
      'g',
      { className: 'iz-plug' },
      path('M138 40q4-16 16-16', 'iz-plug__cord'),
      el('rect', { className: 'iz-plug__body', x: 154, y: 15, width: 16, height: 18, rx: 4 }),
      path('M170 20h7M170 28h7', 'iz-plug__pins'),
      el('rect', { className: 'iz-plug__socket', x: 184, y: 11, width: 10, height: 26, rx: 3 }),
    ),
    // Hors ligne des animaux : trois « z » de sommeil, du plus petit au plus grand (D267).
    el(
      'g',
      { className: 'iz-zzz' },
      path('M146 46h9l-9 10h9', undefined, { strokeWidth: 3 }),
      path('M160 28h12l-12 13h12', undefined, { strokeWidth: 3.5 }),
      path('M176 4h16l-16 17h16', undefined, { strokeWidth: 4 }),
    ),
    el(
      'g',
      { className: 'iz-spark' },
      path('M26 34l4 10 10 4-10 4-4 10-4-10-10-4 10-4z'),
      path('M174 26l3 7 7 3-7 3-3 7-3-7-7-3 7-3z'),
      path('M182 118l2 5 5 2-5 2-2 5-2-5-5-2 5-2z'),
    ),
  ];
}

export function figureView(props: FigureViewProps): ReactElement {
  const { avatar, state, size, tool, mark, markGlyph, hat, blinking, label, className, rootRef } = props;
  const drawing = AVATAR_DRAWINGS[avatar];
  const style = { '--izy-figure-size': size } as CSSProperties;
  const markNode = mark
    ? el(
        'g',
        { className: 'iz-mark', 'data-status': mark },
        el('circle', { className: 'iz-mark__plate', cx: 30, cy: 30, r: 24 }),
        el('svg', { x: 14, y: 14, width: 32, height: 32, viewBox: '0 0 20 20', overflow: 'visible' }, el('g', { className: 'iz-mark__glyph' }, markGlyph)),
      )
    : null;
  return createElement(
    'span',
    {
      ref: rootRef,
      className: ['izy-figure', className].filter(Boolean).join(' '),
      style,
      'data-izy': state,
      'data-avatar': avatar,
      'data-hat': hat ? '' : undefined,
      'data-blink': blinking ? '' : undefined,
      role: label ? 'img' : undefined,
      'aria-label': label,
      'aria-hidden': label ? undefined : true,
    },
    el(
      'svg',
      { className: 'izy-figure__svg', viewBox: '0 0 200 210', 'aria-hidden': 'true', focusable: 'false' },
      el('ellipse', { className: 'iz-shadow', cx: 100, cy: 202, rx: 46, ry: 6 }),
      el('g', { className: 'iz-body' }, drawing.body({ tool: tool ?? '' }), hat ? hatElement(drawing.hat[state]) : null),
      ...pips(),
      markNode,
    ),
    el('span', { className: 'izy-figure__ring', 'aria-hidden': 'true' }),
    el(
      'span',
      { className: 'izy-figure__confetti', 'aria-hidden': 'true' },
      ...CONFETTI.map((piece) => el('i', { style: { '--x': piece.x / 200, '--y': piece.y / 200, '--tone': piece.tone } as CSSProperties })),
    ),
  );
}
