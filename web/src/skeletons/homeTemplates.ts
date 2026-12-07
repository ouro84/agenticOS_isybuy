// Gabarits de l'Accueil et de la to-do de /sujets (#78, lot 4). Pour chaque gabarit, les classes de mise en page de
// l'application qu'il réutilise : test/skeleton-templates-home.test.ts vérifie qu'elles existent encore dans les
// feuilles de style (un gabarit qui dérive de la vraie page ferait sauter l'écran à l'arrivée des données).

export interface HomeTemplate {
  classes: string[];
}

export const HOME_TEMPLATES = {
  /** Corps d'« À relire » : lignes, pied. */
  inbox: {
    classes: ['inrows', 'inrow', 'inrow__main', 'inrow__label', 'inrow__age', 'inrow__read', 'zone-foot', 'zone-foot__note'],
  },
  /** « Sujets récents » de l'Accueil : quatre tuiles. */
  subjectsBand: {
    classes: ['sj-band', 'sj-band__list', 'sj-tile', 'sj-tile__title', 'sj-tile__last', 'sj-tile__next', 'sj-tile__k'],
  },
  /** « Proposer depuis Notion » de /sujets, replié (#131) : la ligne seule. */
  todoBand: {
    classes: ['zfold', 'td-fold', 'zfold__summary', 'zfold__title'],
  },
} satisfies Record<string, HomeTemplate>;

// Zone facultative (D173, D174) : la to-do n'existe que si une action du registre la fournit (`fournit: todo`). Le
// serveur l'annonce par `providesTodo` dans /api/actions : sans ce champ (registre pas encore lu, aucune action, ancien
// serveur), pas de squelette, la zone arrive d'un coup quand elle existe.

export const hasTodoProvider = (actions: ReadonlyArray<{ providesTodo?: boolean }> | undefined): boolean => actions?.some((action) => action.providesTodo === true) ?? false;
