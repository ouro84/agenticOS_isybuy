// iZy dessiné (DESIGN.md, « iZy ») : le robot à visière de la maquette, quatre états lisibles à la forme.
//
// Composant pur : il ne décide pas de l'état, il le reçoit. La miniature de la barre haute (`Izy.tsx`) le déduit de
// `state.ts` ; les écrans (accueil en grand, carte du run, fin de mission, toasts) le posent à la taille voulue et
// peuvent lire l'état courant par `useIzyView()` (`izy/store.ts`).
//
//   <IzyFigure state="travail" size="var(--izy-size-hero)" tool="jira" label="iZy, au travail" />
//
// | État     | Yeux                          | Bras et corps                         | Accessoires                       |
// |----------|-------------------------------|---------------------------------------|-----------------------------------|
// | calme    | capsules, petit sourire       | le long du corps                      | antenne droite                    |
// | travail  | hauts, sourcils droits        | devant lui, corps penché de -4°       | tablette avec le dernier outil    |
// | inquiet  | ronds cerclés, bouche ondulée | levés, corps penché de 6°             | goutte, point d'exclamation, antenne tordue |
// | content  | arcs heureux, grand sourire   | levés au-dessus de la tête, corps +8 px | trois étincelles                |
//
// Gestes (izy.css), une fois par événement, aucun sous `prefers-reduced-motion` : la pose change en 350 ms, un
// « sursaut » (0,92 → 1,04 → 1, 500 ms) à chaque changement d'état ; `effect` joue l'onde (« burst », fin de run OK)
// ou les confettis (« party », inbox zero), relancés à chaque nouvelle valeur de `effectKey`.
import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { RunStatus } from '../api.ts';
import { GlyphShape } from '../components/StatusGlyph.tsx';
import type { IzyExpression } from './state.ts';
import './figure.css';

export type IzyState = 'calme' | 'travail' | 'inquiet' | 'content';

/** Nom de l'état, écrit sous iZy (« iZy · au travail ») et dans les libellés accessibles. */
export const IZY_STATE_LABELS: Record<IzyState, string> = {
  calme: 'calme',
  travail: 'au travail',
  inquiet: 'inquiet',
  content: 'content',
};

/**
 * Mine de `state.ts` (six mines, logique inchangée) → l'un des quatre états du robot. Les deux mines sans état
 * propre gardent leur sens par la pastille : « à valider » reste calme avec le losange A_VALIDER, « hors ligne »
 * devient inquiet (décision de portage : DESIGN.md ne la dessine pas).
 */
export function izyStateOf(expression: IzyExpression): IzyState {
  switch (expression) {
    case 'concentre':
      return 'travail';
    case 'panne':
    case 'hors_ligne':
      return 'inquiet';
    case 'content':
      return 'content';
    default:
      return 'calme';
  }
}

export type IzyEffect = 'burst' | 'party';

export interface IzyFigureProps {
  state: IzyState;
  /** Largeur CSS (la hauteur suit, boîte 200×210) : `var(--izy-size)` par défaut (miniature de 44 px). */
  size?: string;
  /** Texte de la tablette en état « travail » (nom court du dernier outil). */
  tool?: string;
  /** Pastille de statut en haut à droite (losange A_VALIDER, triangle PANNE, octogone ECHEC, cercle INCONNU). */
  mark?: RunStatus;
  /** Effet joué une fois ; relancé quand `effectKey` change. */
  effect?: IzyEffect | null;
  effectKey?: number | string;
  /** Libellé accessible ; sans lui, le dessin est décoratif (`aria-hidden`). */
  label?: string;
  className?: string;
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

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Rejoue une animation CSS posée par une classe : retirer, forcer un calcul, remettre. */
function replay(element: HTMLElement | null, className: string): void {
  if (!element || reducedMotion()) return;
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

export function IzyFigure({ state, size = 'var(--izy-size)', tool, mark, effect = null, effectKey, label, className }: IzyFigureProps) {
  const root = useRef<HTMLSpanElement>(null);
  const previous = useRef(state);

  // Sursaut à chaque changement d'état (pas au premier rendu).
  useEffect(() => {
    if (previous.current === state) return;
    previous.current = state;
    replay(root.current, 'izy-figure--bump');
  }, [state]);

  // Onde ou confettis, une fois par nouvelle clé.
  useEffect(() => {
    if (!effect) return;
    replay(root.current, `izy-figure--${effect}`);
  }, [effect, effectKey]);

  const style = { '--izy-figure-size': size } as CSSProperties;
  const classes = ['izy-figure', className].filter(Boolean).join(' ');
  return (
    <span
      ref={root}
      className={classes}
      style={style}
      data-izy={state}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg className="izy-figure__svg" viewBox="0 0 200 210" aria-hidden="true" focusable="false">
        <ellipse className="iz-shadow" cx="100" cy="202" rx="46" ry="6" />
        <g className="iz-body">
          <path className="iz-thruster" d="M76 154h48l-9 22H85z" />
          <path className="iz-flame" d="M88 180h24l-12 13z" />
          <g className="iz-arms iz-arms--calme">
            <path d="M42 118q-14 16-8 32" />
            <path d="M158 118q14 16 8 32" />
          </g>
          <g className="iz-arms iz-arms--content">
            <path d="M42 110q-22-10-20-36" />
            <path d="M158 110q22-10 20-36" />
          </g>
          <g className="iz-arms iz-arms--travail">
            <path d="M44 122q2 24 28 28" />
            <path d="M156 122q-2 24-28 28" />
          </g>
          <g className="iz-arms iz-arms--inquiet">
            <path d="M42 118q-10-18 10-30" />
            <path d="M158 118q10-18-10-30" />
          </g>
          <path className="iz-ant iz-ant--straight" d="M100 48V24" />
          <path className="iz-ant iz-ant--bent" d="M100 48q0-16 16-22" />
          <circle className="iz-ant-ball iz-ant--straight" cx="100" cy="19" r="7" />
          <circle className="iz-ant-ball iz-ant--bent" cx="120" cy="24" r="7" />
          <rect className="iz-ear" x="28" y="82" width="14" height="36" rx="6" />
          <rect className="iz-ear" x="158" y="82" width="14" height="36" rx="6" />
          <rect className="iz-head" x="40" y="46" width="120" height="110" rx="44" />
          <rect className="iz-visor" x="54" y="66" width="92" height="62" rx="26" />
          <g className="iz-eyes iz-eyes--calme">
            <rect x="70" y="93" width="22" height="10" rx="5" />
            <rect x="108" y="93" width="22" height="10" rx="5" />
            <path d="M93 116q7 4 14 0" />
          </g>
          <g className="iz-eyes iz-eyes--travail">
            <rect x="72" y="86" width="18" height="21" rx="5" />
            <rect x="110" y="86" width="18" height="21" rx="5" />
            <path d="M70 79h22M108 79h22" />
          </g>
          <g className="iz-eyes iz-eyes--inquiet">
            <circle className="iz-ring" cx="81" cy="98" r="11" />
            <circle cx="81" cy="101" r="4" />
            <circle className="iz-ring" cx="119" cy="98" r="11" />
            <circle cx="119" cy="101" r="4" />
            <path d="M68 83l22-7M132 83l-22-7" />
            <path d="M88 120q4-4 8 0t8 0 8 0" />
          </g>
          <g className="iz-eyes iz-eyes--content">
            <path d="M70 102l11-11 11 11" />
            <path d="M108 102l11-11 11 11" />
            <path d="M88 112q12 10 24 0" />
          </g>
          <g className="iz-tablet">
            <rect x="58" y="140" width="84" height="28" rx="5" />
            <text x="100" y="159">
              {tool ?? ''}
            </text>
          </g>
        </g>
        <g className="iz-sweat">
          <path d="M168 58q9 13 0 19q-9-6 0-19z" />
        </g>
        <g className="iz-alert">
          <rect x="146" y="2" width="11" height="26" rx="4" />
          <circle cx="151.5" cy="37" r="5.5" />
        </g>
        <g className="iz-spark">
          <path d="M26 34l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" />
          <path d="M174 26l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
          <path d="M182 118l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
        </g>
        {mark ? (
          <g className="iz-mark" data-status={mark}>
            <circle className="iz-mark__plate" cx="30" cy="30" r="24" />
            <svg x="14" y="14" width="32" height="32" viewBox="0 0 20 20" overflow="visible">
              <g className="iz-mark__glyph">
                <GlyphShape kind={mark} />
              </g>
            </svg>
          </g>
        ) : null}
      </svg>
      <span className="izy-figure__ring" aria-hidden="true" />
      <span className="izy-figure__confetti" aria-hidden="true">
        {CONFETTI.map((piece, index) => (
          <i key={index} style={{ '--x': piece.x / 200, '--y': piece.y / 200, '--tone': piece.tone } as CSSProperties} />
        ))}
      </span>
    </span>
  );
}
