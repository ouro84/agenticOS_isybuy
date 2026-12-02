// Bonnet de Noël d'iZy : ancres par état et point du pompon (#82, ADR-0035 § 3, D105, D108 et D123).
//
// Module pur, sans DOM ni React : importable par `node --test`, qui ne charge pas de `.tsx`. Le dessin du bonnet
// est dans `hatView.ts` ; chaque avatar fournit sa propre table `Record<IzyState, HatAnchor>` (#83, `avatars/*.ts`).
//
// `HatState` recopie l'union `IzyState` d'`IzyFigure.tsx` : le `tsc` racine (tests) n'a pas `--jsx` et refuse d'importer
// un `.tsx`, même en `import type`. L'accord est tenu par le compilateur : `HAT_ANCHORS[state]` avec un `IzyState`
// ne compile plus si un état manque ici, et `test/izy-hat.test.ts` compte les six clés.

/** Les six états d'iZy (voir `IzyState` dans `IzyFigure.tsx`). */
export type HatState = 'calme' | 'travail' | 'a_valider' | 'inquiet' | 'content' | 'hors_ligne';

/** Où poser le bonnet : repère du corps `.iz-body` (boîte 200×210, avant la pose du corps), angle en degrés. */
export interface HatAnchor {
  x: number;
  y: number;
  angle: number;
  /** Échelle du dessin ; 1 par défaut. */
  scale?: number;
}

/**
 * Ancres définitives de D123, variante B « Pointe ». Le bonnet est dans `iz-body` : il suit la pose du corps et tourne
 * avec la tête, donc l'ancre est presque la même partout. Même échelle (1) et même assise dans les six états : le bas
 * du liseré recouvre le haut de la tête, sans jour. `inquiet` est enfoncé de 2 unités (D86), `hors_ligne` est droit.
 * L'ancre ne sert qu'à asseoir le bonnet, jamais à le décaler pour fuir une pastille.
 */
export const HAT_ANCHORS: Readonly<Record<HatState, HatAnchor>> = {
  calme: { x: 100, y: 66, angle: 4, scale: 1 },
  travail: { x: 100, y: 66, angle: 4, scale: 1 },
  a_valider: { x: 100, y: 66, angle: 4, scale: 1 },
  inquiet: { x: 100, y: 68, angle: 4, scale: 1 },
  content: { x: 100, y: 66, angle: 4, scale: 1 },
  hors_ligne: { x: 100, y: 66, angle: 0, scale: 1 },
};

/** Centre du pompon dans le repère propre du dessin (`hatView.ts`, `iz-hat__pompom`). */
const POMPOM = { x: -38, y: -55 } as const;

/**
 * Centre du pompon dans le repère du corps : l'ancre appliquée à (-38, -55), dans l'ordre de la transformation CSS
 * (`translate`, puis `rotate`, puis `scale`, donc le point subit d'abord l'échelle, puis la rotation, puis le décalage).
 */
export function hatPompomPoint(anchor: HatAnchor): { x: number; y: number } {
  const scale = anchor.scale ?? 1;
  const radians = (anchor.angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const px = POMPOM.x * scale;
  const py = POMPOM.y * scale;
  return { x: anchor.x + px * cos - py * sin, y: anchor.y + px * sin + py * cos };
}
