// Gabarits de la page d'un run (#78, ADR-0036, lot 6). Pour chaque gabarit, les classes de mise en page de la vraie
// page qu'il réutilise : test/skeleton-templates-run.test.ts les compare au CSS et à ce que `RunSkeletons.tsx` écrit.
// Le gabarit dessine la forme « terminé », la plus fréquente à l'ouverture (on y vient d'un CR à relire).
// Maquette validée : C:\dev\maquettes-m7\78\run.html.

export type RunTemplateId = 'page' | 'finale' | 'gestures' | 'report' | 'fiche';

export const RUN_TEMPLATES: Record<RunTemplateId, { classes: string[] }> = {
  /** Pile des zones du run, la même pour le squelette et le contenu : même espacement, rien ne saute. */
  page: { classes: ['run-page', 'run-stack'] },
  /** Bandeau de fin : iZy, « Run terminé », tampon, libellé, réplique. */
  finale: {
    classes: ['run-finale', 'run-finale__izy', 'run-finale__verdict', 'run-finale__over', 'run-finale__stampwrap', 'run-finale__name', 'run-finale__say'],
  },
  /** Barre de gestes, au-dessus du compte rendu (#131). */
  gestures: { classes: ['run-gestures', 'next', 'next__bar'] },
  /** Compte rendu : en-tête de zone, texte type. */
  report: { classes: ['run-grid', 'run-main', 'zone-head', 'zone-head__title', 'run-report__body', 'prose'] },
  /** Fiche latérale réduite : paramètres, début, état de lecture. */
  fiche: { classes: ['run-side', 'run-kv', 'run-kv__params', 'run-read', 'run-read__state'] },
};

/** Classes écrites par le gabarit mais définies hors de web/src/*.css (feuille de la figure d'iZy). */
export const RUN_EXTERNAL_CLASSES = ['izy-figure'];

/** Classes de structure que la vraie page porte sans règle CSS propre (sélecteurs descendants seulement) : rien à comparer. */
export const RUN_UNSTYLED_CLASSES = ['run-report', 'run-fiche'];
