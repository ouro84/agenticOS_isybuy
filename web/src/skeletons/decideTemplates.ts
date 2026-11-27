// Squelette de l'écran « À décider » (#41, ADR-0036) : classes de mise en page que le gabarit reprend de la vraie page.
// test/skeleton-templates-decide.test.ts vérifie qu'elles existent dans les feuilles de style de web/src et qu'elles
// sont posées par components/skeletons/DecideSkeletons.tsx : le gabarit ne dérive pas de l'écran qu'il annonce.

export interface DecideTemplate {
  classes: string[];
}

export const DECIDE_TEMPLATES = {
  page: {
    classes: ['pagehead', 'pagehead__title', 'pagehead__count', 'pagehead__number', 'panel', 'dq', 'decide__grid', 'decide__pane'],
  },
  group: {
    classes: ['dgroup', 'dgroup__head', 'dgroup__title', 'dgroup__count', 'dgroup__rows'],
  },
  row: {
    classes: ['ditem', 'drow', 'dbox__wrap', 'drow__head', 'drow__main', 'drow__label', 'drow__meta', 'drow__age'],
  },
} satisfies Record<string, DecideTemplate>;

export type DecideTemplateId = keyof typeof DECIDE_TEMPLATES;

/** Titres de groupe écrits en dur dans le squelette : ils ne dépendent pas de l'API (ADR-0036). */
export const DECIDE_SKELETON_TITLES = ['Questions', 'Propositions', 'Révisions à valider', 'Recettes'] as const;
