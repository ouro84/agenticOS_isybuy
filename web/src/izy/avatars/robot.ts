// Robot à visière (DESIGN.md, « iZy ») : l'iZy d'origine, avatar par défaut (#83, ADR-0049). Dessin repris tel quel de
// l'ancien `IzyFigure.tsx` ; il garde le contour et la lueur de l'état (`--iz-rim`, `--iz-c`) et sa table de bonnet
// (`HAT_ANCHORS`, D123).
//
// | État       | Yeux                                        | Bras et corps                                   | Accessoires                                  |
// |------------|---------------------------------------------|-------------------------------------------------|----------------------------------------------|
// | calme      | capsules, petit sourire                     | le long du corps                                | antenne droite                               |
// | travail    | hauts, sourcils droits                      | devant lui, corps penché de -4°                 | tablette avec le dernier outil               |
// | a_valider  | carrés tournés vers la pastille, un sourcil levé, bouche droite | main gauche levée vers la pastille, corps penché de -8° | bulle « … » (à vous)          |
// | inquiet    | ronds cerclés, bouche ondulée               | levés, corps penché de 6°                       | goutte, point d'exclamation, antenne tordue  |
// | content    | arcs heureux, grand sourire                 | levés au-dessus de la tête, corps +8 px         | trois étincelles                             |
// | hors_ligne | traits éteints, pas de bouche               | pendants, corps affaissé de 6 px                | visière ternie, boule d'antenne vide, flamme coupée, prise débranchée |
import type { AvatarDrawing } from '../avatarKit.ts';
import { el, frag } from '../avatarKit.ts';
import { HAT_ANCHORS } from '../hat.ts';

const path = (d: string, className?: string) => el('path', className ? { className, d } : { d });
const arms = (state: string, left: string, right: string) => el('g', { className: `iz-arms iz-arms--${state}` }, path(left), path(right));

export const robot: AvatarDrawing = {
  hat: HAT_ANCHORS,
  body: ({ tool }) =>
    frag(
    path('M76 154h48l-9 22H85z', 'iz-thruster'),
    path('M88 180h24l-12 13z', 'iz-flame'),
    arms('calme', 'M42 118q-14 16-8 32', 'M158 118q14 16 8 32'),
    arms('content', 'M42 110q-22-10-20-36', 'M158 110q22-10 20-36'),
    arms('travail', 'M44 122q2 24 28 28', 'M156 122q-2 24-28 28'),
    arms('inquiet', 'M42 118q-10-18 10-30', 'M158 118q10-18-10-30'),
    // À valider : la main gauche montre la pastille (losange), la droite reste au repos.
    arms('a_valider', 'M42 112q-20-12-15-46', 'M158 118q14 16 8 32'),
    // Hors ligne : bras pendants.
    arms('hors_ligne', 'M42 122q-5 16-1 30', 'M158 122q5 16 1 30'),
    path('M100 48V24', 'iz-ant iz-ant--straight'),
    path('M100 48q0-16 16-22', 'iz-ant iz-ant--bent'),
    el('circle', { className: 'iz-ant-ball iz-ant--straight', cx: 100, cy: 19, r: 7 }),
    el('circle', { className: 'iz-ant-ball iz-ant--bent', cx: 120, cy: 24, r: 7 }),
    el('rect', { className: 'iz-ear', x: 28, y: 82, width: 14, height: 36, rx: 6 }),
    el('rect', { className: 'iz-ear', x: 158, y: 82, width: 14, height: 36, rx: 6 }),
    el('rect', { className: 'iz-head', x: 40, y: 46, width: 120, height: 110, rx: 44 }),
    el('rect', { className: 'iz-visor', x: 54, y: 66, width: 92, height: 62, rx: 26 }),
    el(
      'g',
      { className: 'iz-eyes iz-eyes--calme' },
      el('rect', { className: 'iz-eye', x: 70, y: 93, width: 22, height: 10, rx: 5 }),
      el('rect', { className: 'iz-eye', x: 108, y: 93, width: 22, height: 10, rx: 5 }),
      path('M93 116q7 4 14 0'),
    ),
    el(
      'g',
      { className: 'iz-eyes iz-eyes--travail' },
      el('rect', { className: 'iz-eye', x: 72, y: 86, width: 18, height: 21, rx: 5 }),
      el('rect', { className: 'iz-eye', x: 110, y: 86, width: 18, height: 21, rx: 5 }),
      path('M70 79h22M108 79h22'),
    ),
    el(
      'g',
      { className: 'iz-eyes iz-eyes--inquiet' },
      el('circle', { className: 'iz-ring iz-eye', cx: 81, cy: 98, r: 11 }),
      el('circle', { className: 'iz-eye', cx: 81, cy: 101, r: 4 }),
      el('circle', { className: 'iz-ring iz-eye', cx: 119, cy: 98, r: 11 }),
      el('circle', { className: 'iz-eye', cx: 119, cy: 101, r: 4 }),
      path('M68 83l22-7M132 83l-22-7'),
      path('M88 120q4-4 8 0t8 0 8 0'),
    ),
    el(
      'g',
      { className: 'iz-eyes iz-eyes--content' },
      path('M70 102l11-11 11 11', 'iz-eye'),
      path('M108 102l11-11 11 11', 'iz-eye'),
      path('M88 112q12 10 24 0'),
    ),
    // À valider : regard tourné vers la pastille en haut à gauche, sourcil gauche levé, bouche droite.
    el(
      'g',
      { className: 'iz-eyes iz-eyes--a_valider' },
      el('rect', { className: 'iz-eye', x: 67, y: 85, width: 18, height: 18, rx: 6 }),
      el('rect', { className: 'iz-eye', x: 105, y: 85, width: 18, height: 18, rx: 6 }),
      path('M64 77q10-9 22-4M104 76h21'),
      path('M93 117h14'),
    ),
    // Hors ligne : yeux éteints en traits, pas de bouche.
    el('g', { className: 'iz-eyes iz-eyes--hors_ligne' }, path('M72 100h18M110 100h18')),
    el('g', { className: 'iz-tablet' }, el('rect', { x: 58, y: 140, width: 84, height: 28, rx: 5 }), el('text', { x: 100, y: 159 }, tool)),
    ),
};
