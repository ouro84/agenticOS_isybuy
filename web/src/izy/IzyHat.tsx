// Bonnet de Noël d'iZy (#82, ADR-0035 § 3, D105, D108 et D123) : variante B « Pointe », composant SVG autonome.
//
// Un `<g className="iz-hat">` à poser dans un SVG hôte. Il ne connaît pas iZy : il reçoit une ancre `{ x, y, angle, scale? }`
// (unités de la boîte 200×210, degrés) qu'il passe au CSS par `--hat-x`, `--hat-y`, `--hat-a` et `--hat-s`
// (`figure.css` pose la transformation et sa transition). Repère propre du dessin : origine au milieu du bas du
// liseré, haut vers les y négatifs. Ordre interne : cône, liseré, pompon. Décoratif (`aria-hidden`), sans mouvement
// propre : il suit le corps dans lequel on le pose.
//
//   <IzyHat anchor={HAT_ANCHORS[state]} />
import type { CSSProperties } from 'react';
import type { HatAnchor } from './hat.ts';

export { HAT_ANCHORS } from './hat.ts';
export type { HatAnchor } from './hat.ts';

export function IzyHat({ anchor }: { anchor: HatAnchor }) {
  const style = {
    '--hat-x': `${anchor.x}px`,
    '--hat-y': `${anchor.y}px`,
    '--hat-a': `${anchor.angle}deg`,
    '--hat-s': String(anchor.scale ?? 1),
  } as CSSProperties;
  return (
    <g className="iz-hat" aria-hidden="true" style={style}>
      <path
        className="iz-hat__cone"
        d="M46 -4 C47 -28 36 -48 14 -57 C-4 -64 -22 -65 -34 -60 C-40 -57 -41 -51 -36 -49 C-27 -46 -21 -41 -24 -35 C-36 -26 -44 -16 -44 -4 Z"
      />
      <path className="iz-hat__brim" d="M-56 -7 Q0 -29 56 -7 Q62 1 56 8 Q0 -13 -56 8 Q-62 1 -56 -7 Z" />
      <circle className="iz-hat__pompom" cx="-38" cy="-55" r="9.5" />
    </g>
  );
}
