// Gabarits de squelette de l'accueil, de la boîte et de la to-do (#78, lot 4, ADR-0036). Chaque gabarit pose les
// primitives de Skeleton.tsx dans les vraies classes de mise en page (home.css, home-subjects.css, todo.css) : mêmes
// grilles, mêmes en-têtes écrits en dur, rien ne saute à l'arrivée des données. Les classes sont listées dans
// skeletons/homeTemplates.ts et vérifiées par test/skeleton-templates-home.test.ts.
// Aucun élément interactif : le gabarit est rendu `aria-hidden`, un bouton y serait une tache focusable muette.

import { SkeletonBlock, SkeletonLine, SkeletonPill } from '../Skeleton.tsx';
import { Panel, ZoneHeader } from '../Hud.tsx';

const BUTTON_S = 'var(--control-height-s)';

/** Une ligne de la boîte : pastille, libellé, méta, âge, place du bouton « Lu » (réservée, comme en vrai). */
function InboxRowSkeleton({ late = false, chip = false }: { late?: boolean; chip?: boolean }) {
  return (
    <li className="inrow">
      <SkeletonPill width="6rem" />
      <span className="inrow__main">
        <span className="inrow__label">
          <SkeletonLine width="70%" />
        </span>
        <span className="inrow__meta">
          {chip ? <SkeletonLine inline width="8ch" /> : <SkeletonLine width="35%" />}
        </span>
      </span>
      <span className="inrow__age">
        <SkeletonLine inline width={late ? '3.4ch' : '9ch'} />
      </span>
      <span className="inrow__read" style={{ height: BUTTON_S }} />
    </li>
  );
}

const INBOX_GROUPS: Array<Array<{ late?: boolean; chip?: boolean }>> = [[{ chip: true }], [{ late: true }, {}], [{ late: true }, {}], [{}, {}]];

/** Corps de « À relire » (la plaque et son titre sont les vrais) : jauge, urgence, propositions, groupes, pied. */
export function InboxBodySkeleton() {
  return (
    <>
      <div className="loot">
        <SkeletonBlock height="100%" />
      </div>
      <p className="urgency">
        <SkeletonBlock width="18px" height="18px" />
        <span style={{ flex: 1 }}>
          <SkeletonLine width="95%" />
        </span>
      </p>
      <span className="props">
        <SkeletonBlock width="18px" height="18px" />
        <span>
          <SkeletonLine width="11rem" />
        </span>
        <b className="num">
          <SkeletonLine inline width="1ch" />
        </b>
      </span>
      {INBOX_GROUPS.map((rows, group) => (
        <section className="ingroup" key={group}>
          <h3 className="ingroup__head">
            <span>
              <SkeletonLine inline width="6ch" />
            </span>
            <b className="num">
              <SkeletonLine inline width="1ch" />
            </b>
          </h3>
          <ul className="ingroup__rows">
            {rows.map((row, index) => (
              <InboxRowSkeleton key={index} late={row.late} chip={row.chip} />
            ))}
          </ul>
        </section>
      ))}
      <div className="zone-foot">
        <span className="zone-foot__note">Tri par urgence, les plus anciens d’abord</span>
        <SkeletonBlock width="8.5rem" height={BUTTON_S} cut="var(--cut-btn)" />
      </div>
    </>
  );
}

function SubjectTileSkeleton() {
  return (
    <li>
      <span className="sj-tile">
        <span className="sj-tile__top">
          <SkeletonBlock width="26px" height="26px" cut="var(--cut-slot)" />
          <span className="sj-tile__title" style={{ flex: 1, display: 'block' }}>
            <SkeletonLine width="90%" />
            <SkeletonLine width="55%" />
          </span>
        </span>
        <span className="sj-tile__last">
          <SkeletonPill width="4.6rem" />
          <span className="sj-tile__step">
            <SkeletonLine inline width="10ch" />
          </span>
          <time>
            <SkeletonLine inline width="11ch" />
          </time>
        </span>
        <span className="sj-tile__next">
          <span className="sj-tile__k">
            <SkeletonLine inline width="5ch" />
          </span>
          <SkeletonBlock width="16px" height="16px" />
          <b>
            <SkeletonLine inline width="7ch" />
          </b>
        </span>
      </span>
    </li>
  );
}

/** Bande « Sujets récents » : la plaque, son titre et sa légende sont les vrais, quatre tuiles attendent. */
export function SubjectsBandSkeleton() {
  return (
    <Panel className="sj-band">
      <div className="sj-band__head">
        <ZoneHeader title="Sujets récents" />
        <p className="sj-band__lede">Ce sur quoi vous travaillez, par dernier run</p>
      </div>
      <ol className="sj-band__list">
        {[0, 1, 2, 3].map((index) => (
          <SubjectTileSkeleton key={index} />
        ))}
      </ol>
      <div className="sj-band__go">
        <p className="sj-band__count">
          <b className="num">
            <SkeletonLine inline width="1.2ch" />
          </b>{' '}
          suivis
        </p>
        <SkeletonBlock width="9rem" height={BUTTON_S} cut="var(--cut-btn)" />
      </div>
    </Panel>
  );
}

/** Bande « To-do Notion » de l'accueil : trois lignes Now, la ligne d'état et la place du geste Rafraîchir. */
export function TodoStripSkeleton() {
  return (
    <Panel className="td-strip">
      <div className="td-strip__head">
        <ZoneHeader title="To-do Notion" />
        <p className="td-strip__count">
          <b className="num">
            <SkeletonLine inline width="2ch" />
          </b>{' '}
          lignes ·{' '}
          <b className="num">
            <SkeletonLine inline width="1ch" />
          </b>{' '}
          Now
        </p>
      </div>
      <ul className="td-strip__now">
        {[0, 1, 2].map((index) => (
          <li key={index}>
            <span className="td-strip__item">
              <span>
                <SkeletonLine width="80%" />
              </span>
              <span className="td-nstat" style={{ background: 'none', padding: 0 }}>
                <SkeletonBlock width="4.5rem" height="20px" cut="var(--cut-xs)" />
              </span>
            </span>
          </li>
        ))}
        <li className="td-strip__others-li">
          <span className="td-strip__others">
            <SkeletonLine inline width="6ch" />
          </span>
        </li>
      </ul>
      <div className="td-strip__go">
        <p className="td-state">
          <SkeletonLine inline width="7ch" />
        </p>
        <SkeletonBlock width="7.5rem" height={BUTTON_S} cut="var(--cut-btn)" />
      </div>
    </Panel>
  );
}

function TodoCardSkeleton({ title, second, status }: { title: string; second: string; status: string }) {
  return (
    <li className="td-b__card">
      <p className="td-b__ctitle" style={{ display: 'block' }}>
        <SkeletonLine width={title} />
        <SkeletonLine width={second} />
      </p>
      <div className="td-b__cmeta">
        <SkeletonBlock width={status} height="22px" />
        <SkeletonBlock width="9ch" height="22px" />
      </div>
      <div className="td-b__cfoot">
        <SkeletonBlock width="76px" height="32px" />
        <SkeletonBlock width="96px" height="32px" cut="var(--cut-btn)" />
      </div>
    </li>
  );
}

const LANES: Array<{ id: string; label: string }> = [
  { id: 'now', label: 'Now' },
  { id: 'next', label: 'Next' },
  { id: 'later', label: 'Later' },
];

/** Section « À faire dans Notion » de /sujets : bandeau d'état puis trois couloirs de deux cartes. */
export function TodoBandSkeleton() {
  return (
    <div className="td-b">
      <Panel tick="accent" className="td-b__band">
        <div className="td-b__head">
          <ZoneHeader title="À faire dans Notion" />
          <p className="td-b__lede">Roadmap Notion, lignes dont vous êtes Owner.</p>
        </div>
        <div className="td-b__split">
          <div className="td-b__splitbar">
            <SkeletonBlock height="12px" />
          </div>
          <div className="td-b__splitlegend">
            <span>
              <SkeletonLine inline width="22ch" />
            </span>
          </div>
        </div>
        <div className="td-b__read">
          <span className="td-b__read-k">
            <SkeletonLine width="11ch" />
          </span>
          <span className="td-b__read-v num">
            <SkeletonLine width="4.2ch" />
          </span>
          <span className="td-b__read-s">
            <SkeletonLine width="9ch" />
          </span>
        </div>
        <div className="td-b__go">
          <SkeletonBlock width="8.5rem" height="var(--control-height)" cut="var(--cut-btn)" />
        </div>
      </Panel>
      <div className="td-b__lanes">
        {LANES.map((lane) => (
          <Panel key={lane.id} tick={lane.id === 'now' ? 'accent' : undefined} className="td-b__lane" data-lane={lane.id}>
            <header className="zone-head">
              <h3 className="zone-head__title">{lane.label}</h3>
              <span className="zone-head__count">
                <b className="num">
                  <SkeletonLine inline width="1.1ch" />
                </b>
                <span className="zone-head__unit">lignes</span>
              </span>
            </header>
            <ul className="td-b__cards">
              <TodoCardSkeleton title="94%" second="58%" status="7ch" />
              <TodoCardSkeleton title="88%" second="46%" status="8ch" />
            </ul>
          </Panel>
        ))}
      </div>
    </div>
  );
}
