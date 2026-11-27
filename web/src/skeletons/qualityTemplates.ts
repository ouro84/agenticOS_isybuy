// Squelette de l'écran Qualité (#42, ADR-0036) : classes de mise en page que le gabarit reprend de la vraie page.
// test/skeleton-templates-quality.test.ts vérifie qu'elles existent dans les feuilles de style de web/src et qu'elles sont
// posées par components/skeletons/QualitySkeletons.tsx : le gabarit ne peut pas dériver de l'écran qu'il annonce.
// Enregistrement central : aucun. Le gabarit est monté directement par QualityView (SkeletonZone), comme les écrans de liste.

export interface QualityTemplate {
  classes: string[];
}

export const QUALITY_TEMPLATES = {
  quality: {
    classes: [
      'qsk', 'qhead__sub', 'qtop', 'qins', 'qb', 'qb__day', 'qb__week', 'qb__per', 'qtrend', 'qspark', 'qspark__axis',
      'qtab', 'qtab__bar', 'qt', 'qt__row', 'qt__act', 'qt__id', 'qt__dec', 'qt__rate', 'qt__mot', 'qt__run', 'qt__btn',
      'qt__h-mot', 'c-dec', 'c-rate', 'c-mot', 'c-run', 'c-btn', 'is-num',
      'zone-head', 'zone-head__title', 'zone-head__count', 'zone-head__unit', 'run-instrs', 'run-instr', 'run-instr__k', 'run-instr__s',
      'seg', 'seg__label', 'seg__item', 'panel',
      'qfiche', 'qfiche__sub', 'qfiche__n', 'qfiche__rates', 'qbar',
    ],
  },
} satisfies Record<string, QualityTemplate>;

export type QualityTemplateId = keyof typeof QUALITY_TEMPLATES;
