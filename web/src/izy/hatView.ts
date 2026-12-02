// Bonnet de Noël d'iZy (#82, ADR-0035 § 3, D105, D108 et D123), dessin pur : variante B « Pointe ».
//
// Module sans JSX, pour que la coquille commune des avatars (`figureView.ts`, #83) le pose sous `node --test` ; il
// remplace le composant `IzyHat.tsx` d'ADR-0035, même tracé. Un `<g className="iz-hat">` qui ne connaît pas iZy :
// il reçoit une ancre `{ x, y, angle, scale? }` (unités de la boîte 200×210, degrés) qu'il passe au CSS par `--hat-x`,
// `--hat-y`, `--hat-a` et `--hat-s` (`figure.css` pose la transformation et sa transition). Repère propre du dessin :
// origine au milieu du bas du liseré, haut vers les y négatifs. Ordre interne : cône, liseré, pompon. Décoratif
// (`aria-hidden`).
import { createElement } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import type { HatAnchor } from './hat.ts';

export function hatElement(anchor: HatAnchor): ReactElement {
  const style = {
    '--hat-x': `${anchor.x}px`,
    '--hat-y': `${anchor.y}px`,
    '--hat-a': `${anchor.angle}deg`,
    '--hat-s': String(anchor.scale ?? 1),
  } as CSSProperties;
  return createElement(
    'g',
    { className: 'iz-hat', 'aria-hidden': true, style },
    createElement('path', {
      className: 'iz-hat__cone',
      d: 'M46 -4 C47 -28 36 -48 14 -57 C-4 -64 -22 -65 -34 -60 C-40 -57 -41 -51 -36 -49 C-27 -46 -21 -41 -24 -35 C-36 -26 -44 -16 -44 -4 Z',
    }),
    createElement('path', { className: 'iz-hat__brim', d: 'M-56 -7 Q0 -29 56 -7 Q62 1 56 8 Q0 -13 -56 8 Q-62 1 -56 -7 Z' }),
    createElement('circle', { className: 'iz-hat__pompom', cx: -38, cy: -55, r: 9.5 }),
  );
}
