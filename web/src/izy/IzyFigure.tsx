// iZy dessiné (DESIGN.md, « iZy ») : le robot à visière de la maquette, six états lisibles à la forme, un par mine de
// `state.ts` (décision d'Arnaud du 23 novembre 2026 : « à valider » et « hors ligne » ont chacun leur dessin).
//
// Composant pur : il ne décide pas de l'état, il le reçoit. La miniature de la barre haute (`Izy.tsx`) le déduit de
// `state.ts` ; les écrans (accueil en grand, carte du run, fin de run, toasts) le posent à la taille voulue et
// peuvent lire l'état courant par `useIzyView()` (`izy/store.ts`).
//
//   <IzyFigure state="travail" size="var(--izy-size-hero)" tool="jira" label="iZy, au travail" blink />
//
// Avatars (#83, ADR-0049) : le dessin vient de l'avatar choisi (`prefs.avatar`, robot par défaut) ; la prop `avatar`
// le force (vignettes du menu d'iZy). Le corps de chaque avatar est dans `avatars/<clé>.ts` (le robot et ses six états :
// `avatars/robot.ts`) ; la coquille commune (pastilles, onde, confettis, bonnet) dans `figureView.ts`, module pur.
//
// Gestes (figure.css), une fois par événement, aucun sous `prefers-reduced-motion` : la pose change en 350 ms, un
// « sursaut » (0,92 → 1,04 → 1, 500 ms) à chaque changement d'état ; `effect` joue l'onde (« burst », fin de run OK)
// ou les confettis (« party », inbox zero), relancés à chaque nouvelle valeur de `effectKey`. Avec `blink`, le dessin
// suit l'horloge de clignement commune (`blink.ts`) : yeux à 10 % de hauteur pendant 140 ms, au repos (calme et au
// travail seulement) et en double au début d'une réplique (sauf hors ligne).
//
// Bonnet de Noël (#82, ADR-0035) : en décembre, quand la préférence est active, le bonnet coiffe le dessin (dernier enfant
// de `iz-body`, à l'ancre de l'avatar) et l'antenne du robot disparaît (`data-hat`). La prop `hat` force l'un ou
// l'autre ; absente, `useSeason().active`.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { RunStatus } from '../api.ts';
import { GlyphShape } from '../components/StatusGlyph.tsx';
import { getPrefs, subscribePrefs } from '../prefs.ts';
import type { AvatarId } from './avatar.ts';
import { useBlink } from './blink.ts';
import { figureView } from './figureView.ts';
import type { IzyExpression } from './state.ts';
import { useSeason } from './useSeason.ts';
import './figure.css';
import './avatars.css';

export type IzyState = 'calme' | 'travail' | 'a_valider' | 'inquiet' | 'content' | 'hors_ligne';

/** Nom de l'état, écrit sous iZy (« iZy · au travail ») et dans les libellés accessibles. */
export const IZY_STATE_LABELS: Record<IzyState, string> = {
  calme: 'calme',
  travail: 'au travail',
  // Court : la barre haute est serrée ; la mine complète (« un compte rendu attend votre décision ») est dans l'aria-label.
  a_valider: 'à vous',
  inquiet: 'inquiet',
  content: 'content',
  hors_ligne: 'hors ligne',
};

/** Mine de `state.ts` → état du robot, une pour une. */
export function izyStateOf(expression: IzyExpression): IzyState {
  switch (expression) {
    case 'concentre':
      return 'travail';
    case 'a_valider':
      return 'a_valider';
    case 'panne':
      return 'inquiet';
    case 'content':
      return 'content';
    case 'hors_ligne':
      return 'hors_ligne';
    default:
      return 'calme';
  }
}

/** États où iZy cligne au repos ; le double clignement d'une réplique vaut partout sauf hors ligne (yeux éteints). */
const IDLE_BLINK: ReadonlySet<IzyState> = new Set<IzyState>(['calme', 'travail']);

export type IzyEffect = 'burst' | 'party';

export interface IzyFigureProps {
  state: IzyState;
  /** Largeur CSS (la hauteur suit, boîte 200×210) : `var(--izy-size)` par défaut (miniature de 44 px). */
  size?: string;
  /** Texte de la tablette en état « travail » (nom court du dernier outil). */
  tool?: string;
  /** Pastille de statut en haut à gauche (losange A_VALIDER, triangle PANNE, octogone ECHEC, cercle INCONNU). */
  mark?: RunStatus;
  /** Effet joué une fois ; relancé quand `effectKey` change. */
  effect?: IzyEffect | null;
  effectKey?: number | string;
  /** Libellé accessible ; sans lui, le dessin est décoratif (`aria-hidden`). */
  label?: string;
  className?: string;
  /** Suit l'horloge de clignement commune (`blink.ts`) ; coupé par défaut (toasts, fin de run). */
  blink?: boolean;
  /** Bonnet de Noël (#82). Absente : `useSeason().active` (décembre et préférence active). `true` ou `false` : forcé. */
  hat?: boolean;
  /** Avatar dessiné (#83). Absente : la préférence `avatar` (robot par défaut). */
  avatar?: AvatarId;
}

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Rejoue une animation CSS posée par une classe : retirer, forcer un calcul, remettre. */
function replay(element: HTMLElement | null, className: string): void {
  if (!element || reducedMotion()) return;
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

export function IzyFigure({
  state, size = 'var(--izy-size)', tool, mark, effect = null, effectKey, label, className, blink = false, hat, avatar,
}: IzyFigureProps) {
  const root = useRef<HTMLSpanElement>(null);
  const previous = useRef(state);
  const closed = useBlink(blink);
  const season = useSeason();
  const hatOn = hat ?? season.active;
  const preferred = useSyncExternalStore(subscribePrefs, () => getPrefs().avatar, () => getPrefs().avatar);
  const blinking = closed === 'double' ? state !== 'hors_ligne' : closed === 'idle' && IDLE_BLINK.has(state);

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

  return figureView({
    avatar: avatar ?? preferred,
    state,
    size,
    tool,
    mark,
    markGlyph: mark ? <GlyphShape kind={mark} /> : null,
    hat: hatOn,
    blinking,
    label,
    className,
    rootRef: root,
  });
}
