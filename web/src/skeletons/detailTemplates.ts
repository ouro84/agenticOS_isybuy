// Gabarits des écrans de détail (#78, ADR-0036, lot 5) : sujet, formulaire de lancement, aperçu d'un fichier, étapes
// d'un run, transcript. Pour chaque gabarit, les classes de mise en page de la vraie page qu'il réutilise : un test
// les compare au CSS (le gabarit ne dérive pas de la page) et compare la liste à ce que `DetailSkeletons.tsx` écrit.
// Fonctions pures : aucun React, aucun DOM.

import type { LinkState } from '../events.ts';
import type { Route } from '../routes.ts';
import { isWaiting } from '../skeletonGate.ts';

export type DetailTemplateId = 'subject' | 'form' | 'preview' | 'steps' | 'transcript';

/** Classes de structure que la vraie page porte sans règle CSS propre : rien à comparer au CSS. */
export const UNSTYLED_CLASSES = ['ordre__section', 'launchform__note'];

export const DETAIL_TEMPLATES: Record<DetailTemplateId, { classes: string[] }> = {
  subject: {
    classes: [
      'subj-band', 'crumbs', 'subj-head__title', 'subj-head__meta', 'subj-chips', 'nx', 'nx__title', 'nx__step',
      'nx__name', 'nx__why', 'nx__acts', 'nx__hint', 'zone-head', 'zone-head__title', 'zone-head__count', 'num',
      'zone-head__unit', 'tl', 'tl__scroll', 'tl__track', 'tl__stations', 'tl-st', 'tl-st__mark', 'tl-st__label',
      'tl-st__state', 'tl-fd', 'tl-fd__head', 'tl-fd__label', 'tl-fd__plate', 'tl-fd__sub', 'tl-fd__body', 'tl-none',
      'tl-ge', 'tl-fd__walk', 'docs', 'docs-group', 'docs-group__head', 'docs-group__title', 'docs-group__state',
      'docs-group__count', 'docs-list', 'doc', 'doc__main', 'doc__name', 'doc__sub', 'doc__run', 'doc__actions',
      'docs-foot', 'panel',
    ],
  },
  form: {
    classes: [
      'ordre__head', 'ordre__id', 'ordre__title', 'ordre__slug', 'ordre__desc', 'ordre__fiche', 'ordre__last',
      'launchform', 'ordre__sub', 'mono', 'launchform__fields', 'field', 'fieldrow', 'fieldrow__head',
      'field__label', 'fieldrow__label', 'fieldrow__tags', 'fieldrow__tag', 'input', 'field__hint', 'prevol',
      'prevol__item', 'launchform__bar', 'launchform__go', 'btn-reason', 'launchform__hint',
    ],
  },
  preview: { classes: ['prose', 'prose--document'] },
  steps: { classes: ['run-steps__frame', 'run-steps', 'run-step', 'run-step__time', 'run-step__tool', 'run-step__arg'] },
  transcript: { classes: ['transcript', 'transcript--sk'] },
};

/** Largeurs (en %) des lignes d'un transcript : une longue ligne d'« assistant » toutes les quatre, d'après la maquette. */
const TRANSCRIPT_WIDTHS = [62, 48, 71, 55, 90, 44, 66, 58];
export const TRANSCRIPT_LINES = 40;
export const transcriptWidth = (index: number): number => (index % 4 === 3 ? 92 : (TRANSCRIPT_WIDTHS[index % TRANSCRIPT_WIDTHS.length] ?? 60));

/**
 * Un état local (`phase`, `kind`, `status` d'un chargement) attend l'API quand il vaut « loading » : jamais de donnée
 * ni d'erreur à ce stade, c'est la même règle que `isWaiting`. `link` : seulement là où le lien compte (étapes d'un run).
 */
export const waitingLocal = (loading: boolean, link: LinkState = 'open'): boolean => isWaiting(loading, null, null, link);

/**
 * « Ouvrir le run du … » de l'aperçu d'un fichier : masqué quand l'aperçu est affiché sur la page de ce même run
 * (le lien mènerait à la page courante). Compare l'id du run du document à la route courante.
 */
export const showsRunLink = (docRunId: string, route: Route): boolean => !(route.name === 'run' && route.id === docRunId);
