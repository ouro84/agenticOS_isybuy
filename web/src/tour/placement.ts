// Tour guidé (#226, D521, D524, D528) : où poser la carte, et quelle découpe faire dans le voile.
//
// Au-delà de 820 px, la carte se pose à côté de la cible : dessous, sinon dessus, sinon à droite, sinon à gauche, sinon
// dans le coin bas droit (cible qui remplit la fenêtre) ; jamais à moins de 16 px d'un bord. Sans cible, elle se centre.
// En deçà de 820 px, elle se colle en bas de l'écran (la feuille de style s'en charge : `mode: 'dock'`).

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TargetRect extends Box {
  right: number;
  bottom: number;
}

export type CardPlacement = { mode: 'center' | 'beside'; left: number; top: number } | { mode: 'dock' };

export const NARROW_BELOW = 820;
const GAP = 16;
const MARGIN = 16;
const PAD = 8;

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * `viewport` : la zone utile, sans la barre de défilement (`clientWidth`). `narrow` : le seuil de la feuille de style, qui
 * compte la barre (`innerWidth < 820`) ; sans lui, `viewport.width` en tient lieu.
 */
export function placeCard(input: {
  target: TargetRect | null;
  viewport: { width: number; height: number };
  card: { width: number; height: number };
  narrow?: boolean;
}): CardPlacement {
  const { target, viewport: view, card } = input;
  if (input.narrow ?? view.width < NARROW_BELOW) return { mode: 'dock' };
  const maxLeft = view.width - card.width - MARGIN;
  const maxTop = view.height - card.height - MARGIN;
  if (!target) return { mode: 'center', left: Math.round((view.width - card.width) / 2), top: Math.round((view.height - card.height) / 2) };

  const left = clamp(target.left, MARGIN, maxLeft);
  if (target.bottom + GAP + card.height <= view.height - MARGIN) return { mode: 'beside', left, top: target.bottom + GAP };
  if (target.top - GAP - card.height >= MARGIN) return { mode: 'beside', left, top: target.top - GAP - card.height };
  const top = clamp(target.top, MARGIN, maxTop);
  if (target.right + GAP + card.width <= view.width - MARGIN) return { mode: 'beside', left: target.right + GAP, top };
  if (target.left - GAP - card.width >= MARGIN) return { mode: 'beside', left: target.left - GAP - card.width, top };
  return { mode: 'beside', left: maxLeft, top: maxTop };
}

/** La cible élargie de 8 px, gardée dans la fenêtre. */
export function cutout(target: TargetRect, view: { width: number; height: number }): Box {
  const left = Math.max(0, target.left - PAD);
  const top = Math.max(0, target.top - PAD);
  const right = Math.min(view.width, target.right + PAD);
  const bottom = Math.min(view.height, target.bottom + PAD);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}
