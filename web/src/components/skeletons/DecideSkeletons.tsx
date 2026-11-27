// Gabarit de chargement de l'écran « À décider » (#41, ADR-0036) : les primitives de Skeleton.tsx posées dans les vraies
// classes de decide.css et de styles.css (mêmes grilles, mêmes hauteurs de ligne). Les titres de groupe sont écrits
// en dur : ils ne dépendent pas de l'API. Aucun élément interactif, tout est `aria-hidden` (SkeletonZone l'enveloppe).
// Les classes reprises sont listées dans skeletons/decideTemplates.ts et vérifiées par test/skeleton-templates-decide.test.ts.

import { SkeletonBlock, SkeletonLine, SkeletonPill } from '../Skeleton.tsx';

/** Titres de groupe écrits en dur (ADR-0036) ; test/skeleton-templates-decide.test.ts les compare à ceux de la file. */
const TITLES = ['Questions', 'Propositions', 'Révisions à valider', 'Recettes'];

/** Volume moyen d'une file : lignes par groupe, largeur du titre, de la méta et de la pastille. */
const ROWS: Array<Array<{ pill: string; title: string; meta: string }>> = [
  [
    { pill: '7.4rem', title: '62%', meta: '9rem' },
    { pill: '7.4rem', title: '48%', meta: '6rem' },
  ],
  [
    { pill: '6.6rem', title: '70%', meta: '8rem' },
    { pill: '6.6rem', title: '55%', meta: '7rem' },
  ],
  [{ pill: '4.4rem', title: '58%', meta: '8rem' }],
  [{ pill: '3.4rem', title: '44%', meta: '7rem' }],
];

function RowSkeleton({ pill, title, meta }: { pill: string; title: string; meta: string }) {
  return (
    <li className="ditem">
      <div className="drow">
        <span className="dbox__wrap">
          <SkeletonBlock width="20px" height="20px" cut="4px" />
        </span>
        <div className="drow__head">
          <SkeletonPill width={pill} />
          <span className="drow__main">
            <span className="drow__label">
              <SkeletonLine width={title} />
            </span>
            <span className="drow__meta">
              <SkeletonBlock width={meta} height="22px" />
            </span>
          </span>
          <span className="drow__age">
            <SkeletonLine inline width="9ch" />
          </span>
          <span />
        </div>
      </div>
    </li>
  );
}

/** La tête d'écran (titre réel, compteur en attente), la plaque et ses quatre groupes. */
export function DecideSkeleton() {
  return (
    <>
      <header className="pagehead" aria-hidden="true">
        <h1 className="pagehead__title">Décider</h1>
        <p className="pagehead__count">
          <b className="pagehead__number num">
            <SkeletonLine inline width="1.4ch" />
          </b>{' '}
          à décider
        </p>
      </header>
      {/* Même grille que l'écran : à partir de 820 px la liste tient sa colonne gauche et le volet factice la droite, elle ne saute pas en deux colonnes quand les données arrivent. */}
      <div className="decide__grid" aria-hidden="true">
      <section className="panel dq" data-tick="A_VALIDER">
        {TITLES.map((title, index) => (
          <section className="dgroup" key={title} data-tick={index < 2 ? 'A_VALIDER' : 'accent'}>
            <h3 className="dgroup__head">
              <span />
              <span className="dgroup__title">{title}</span>
              <b className="dgroup__count num">
                <SkeletonLine inline width="1ch" />
              </b>
            </h3>
            <ul className="dgroup__rows">
              {(ROWS[index] ?? []).map((row, i) => (
                <RowSkeleton key={i} {...row} />
              ))}
            </ul>
          </section>
        ))}
      </section>
      <section className="panel panel--raised decide__pane" data-tick="accent">
        <SkeletonLine width="55%" />
        <SkeletonLine width="85%" />
        <SkeletonLine width="70%" />
        <SkeletonLine width="78%" />
      </section>
      </div>
    </>
  );
}
