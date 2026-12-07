// Gabarits de squelette de l'Accueil et de la to-do de /sujets (#78, lot 4, ADR-0036). Chaque gabarit pose les
// primitives de Skeleton.tsx dans les vraies classes de mise en page (home.css, home-subjects.css, todo.css) : mêmes
// grilles, mêmes en-têtes écrits en dur, rien ne saute à l'arrivée des données. Les classes sont listées dans
// skeletons/homeTemplates.ts et vérifiées par test/skeleton-templates-home.test.ts.
// Aucun élément interactif : le gabarit est rendu `aria-hidden`, un bouton y serait une tache focusable muette.

import { SkeletonBlock, SkeletonLine, SkeletonPill } from '../Skeleton.tsx';
import { Panel, ZoneHeader } from '../Hud.tsx';

const BUTTON_S = 'var(--control-height-s)';

/** Une ligne d'« À relire » : pastille, libellé, résumé, âge, place du bouton « Lu » (réservée, comme en vrai). */
function InboxRowSkeleton({ late = false }: { late?: boolean }) {
  return (
    <li className="inrow">
      <SkeletonPill width="6rem" />
      <span className="inrow__main">
        <span className="inrow__label">
          <SkeletonLine width="70%" />
        </span>
        <SkeletonLine width="45%" />
      </span>
      <span className="inrow__age">
        <SkeletonLine inline width={late ? '3.4ch' : '9ch'} />
      </span>
      <span className="inrow__read" style={{ height: BUTTON_S }} />
    </li>
  );
}

/** Corps d'« À relire » (la plaque et son titre sont les vrais) : trois lignes, puis le pied. */
export function InboxBodySkeleton() {
  return (
    <>
      <ul className="inrows">
        <InboxRowSkeleton late />
        <InboxRowSkeleton />
        <InboxRowSkeleton />
      </ul>
      <div className="zone-foot">
        <span className="zone-foot__note">
          <SkeletonLine inline width="22ch" />
        </span>
        <SkeletonBlock width="8.5rem" height={BUTTON_S} cut="var(--cut-btn)" />
      </div>
    </>
  );
}

function SubjectTileSkeleton() {
  return (
    <li>
      <span className="sj-tile">
        <span className="sj-tile__title">
          <SkeletonLine width="90%" />
          <SkeletonLine width="55%" />
        </span>
        <span className="sj-tile__last">
          <SkeletonPill width="4.6rem" />
          <time>
            <SkeletonLine inline width="11ch" />
          </time>
        </span>
        <span className="sj-tile__next">
          <span className="sj-tile__k">
            <SkeletonLine inline width="5ch" />
          </span>
          <b>
            <SkeletonLine inline width="7ch" />
          </b>
        </span>
      </span>
    </li>
  );
}

/** « Sujets récents » : la plaque et son titre sont les vrais, quatre tuiles attendent. */
export function SubjectsBandSkeleton() {
  return (
    <Panel className="sj-band">
      <ZoneHeader title="Sujets récents" />
      <ol className="sj-band__list">
        {[0, 1, 2, 3].map((index) => (
          <SubjectTileSkeleton key={index} />
        ))}
      </ol>
    </Panel>
  );
}

/** « Proposer depuis Notion » de /sujets (#131) : la ligne repliée, nombre et répartition en attente. */
export function TodoBandSkeleton() {
  return (
    <div className="zfold td-fold">
      <div className="zfold__summary">
        <span className="zfold__title">Proposer depuis Notion</span>
        <small>
          <SkeletonLine inline width="46ch" />
        </small>
      </div>
    </div>
  );
}
