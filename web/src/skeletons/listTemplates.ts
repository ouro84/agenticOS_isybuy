// Squelettes de chargement (#78, lot 3) : classes de mise en page que chaque gabarit de liste reprend de la vraie page.
// test/skeleton-templates-lists.test.ts vérifie qu'elles existent dans les feuilles de style de web/src et qu'elles
// sont posées par components/skeletons/ListSkeletons.tsx : un gabarit ne peut pas dériver de l'écran qu'il annonce.

export interface ListTemplate {
  classes: string[];
}

export const LIST_TEMPLATES = {
  actions: {
    classes: [
      'look', 'look__heading', 'look__head', 'look__title', 'look__meta', 'look__list', 'look__item', 'look__main', 'look__text', 'look__why',
      'look__btn', 'bay', 'bay__head', 'bay__title', 'bay__meta', 'sched', 'sched__card', 'sched__cd', 'sched__when', 'sched__name',
      'sched__last', 'arows__head', 'stages', 'stage', 'stage--mile', 'stage__head', 'stage__mark', 'stage__label', 'stage__why', 'stage__rows',
      'crows', 'crow', 'crow__slot', 'crow__name', 'arow', 'arow__title', 'arow__desc', 'arow__sub', 'arow__prov', 'arow__last', 'arow__st',
      'arow__date', 'arow__next', 'quiet', 'mono', 'askel-btn',
    ],
  },
  actionsBar: {
    classes: ['afbar', 'afbar__search', 'afbar__input', 'afbar__chips', 'afbar__count', 'input', 'askel-field', 'askel-seg', 'askel-toggle'],
  },
  actionsMap: {
    classes: ['foldband', 'foldband__bar', 'foldband__chev', 'foldband__title', 'foldband__spark', 'foldband__spark--lanes', 'foldband__sum', 'foldband__act'],
  },
  history: {
    classes: [
      'foldband__spark', 'history-count', 'hcount', 'history-count__total', 'history-table', 'history-table__head', 
      'history-col--duration', 'history-day__head', 'history-day__title', 'history-day__count', 'history-dist', 'history-list',
      'history-item', 'history-row', 'history-row__status', 'history-row__main', 'hrow__line1', 'history-row__cause', 'history-row__subject',
      'history-row__date', 'history-row__duration', 'hskel-end',
    ],
  },
  subjects: {
    classes: [
      'subj-tools', 'history-search', 'history-search__icon', 'history-search__input', 'subj-filterbtn', 'subj-count', 'panel', 'zone-head',
      'zone-head__title', 'zone-head__count', 'zone-head__unit', 'subj-rows', 'subj-row', 'subj-row--x', 'subj-row__main', 'subj-row__title',
      'subj-row__sub', 'subj-skel__sub', 'subj-row__step', 'subj-row__step-k', 'subj-row__step-l', 'subj-row__last', 'subj-row__runs', 'sgl',
      'meta', 'subj-closed', 'meta__summary', 'meta__count', 'skeleton-nw',
    ],
  },
  palette: {
    classes: ['palette__group', 'palette__heading', 'palette__count', 'palette__item', 'palette__badge', 'palette__main', 'palette__label', 'palette__meta', 'palette__aside'],
  },
} satisfies Record<string, ListTemplate>;

export type ListTemplateId = keyof typeof LIST_TEMPLATES;
