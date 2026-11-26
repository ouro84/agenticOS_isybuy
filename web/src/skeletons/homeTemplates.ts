// Gabarits de l'accueil, de la boîte et de la to-do (#78, lot 4). Pour chaque gabarit, les classes de mise en page de
// l'application qu'il réutilise : test/skeleton-templates-home.test.ts vérifie qu'elles existent encore dans les
// feuilles de style (un gabarit qui dérive de la vraie page ferait sauter l'écran à l'arrivée des données).

export interface HomeTemplate {
  classes: string[];
}

export const HOME_TEMPLATES = {
  /** Corps de « À relire » : jauge, urgence, propositions, groupes de lignes, pied. */
  inbox: {
    classes: ['loot', 'urgency', 'props', 'ingroup', 'ingroup__head', 'ingroup__rows', 'inrow', 'inrow__main', 'inrow__label', 'inrow__meta', 'inrow__age', 'inrow__read', 'num', 'zone-foot', 'zone-foot__note'],
  },
  /** Bande « Sujets récents » de l'accueil : tête, quatre tuiles, pied. */
  subjectsBand: {
    classes: ['sj-band', 'sj-band__head', 'sj-band__lede', 'sj-band__list', 'sj-band__go', 'sj-band__count', 'sj-tile', 'sj-tile__top', 'sj-tile__title', 'sj-tile__last', 'sj-tile__step', 'sj-tile__next', 'sj-tile__k', 'num'],
  },
  /** Bande « To-do Notion » de l'accueil. */
  todoStrip: {
    classes: ['td-strip', 'td-strip__head', 'td-strip__count', 'td-strip__now', 'td-strip__item', 'td-strip__others-li', 'td-strip__others', 'td-strip__go', 'td-state', 'td-nstat', 'num'],
  },
  /** Section « À faire dans Notion » de /sujets : bandeau d'état et trois couloirs. */
  todoBand: {
    classes: [
      'td-b',
      'td-b__band',
      'td-b__head',
      'td-b__lede',
      'td-b__split',
      'td-b__splitbar',
      'td-b__splitlegend',
      'td-b__read',
      'td-b__read-k',
      'td-b__read-v',
      'td-b__read-s',
      'td-b__go',
      'td-b__lanes',
      'td-b__lane',
      'td-b__cards',
      'td-b__card',
      'td-b__ctitle',
      'td-b__cmeta',
      'td-b__cfoot',
      'zone-head',
      'zone-head__title',
      'zone-head__count',
      'zone-head__unit',
      'num',
    ],
  },
} satisfies Record<string, HomeTemplate>;

// Zone facultative (D173, D174) : la to-do n'existe que si une action du registre la fournit (`fournit: todo`). Le
// serveur l'annonce par `providesTodo` dans /api/actions : sans ce champ (registre pas encore lu, aucune action, ancien
// serveur), pas de squelette, la zone arrive d'un coup quand elle existe.

export const hasTodoProvider = (actions: ReadonlyArray<{ providesTodo?: boolean }> | undefined): boolean => actions?.some((action) => action.providesTodo === true) ?? false;
