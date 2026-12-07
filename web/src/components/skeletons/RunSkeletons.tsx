// Gabarit de la page d'un run terminé (#78, ADR-0036, lot 6 ; épuré au #131) : bandeau de fin, barre de gestes, compte
// rendu, fiche. Une seule requête (`useRun`) remplit les zones : elles arrivent ensemble. Les classes sont listées dans
// `skeletons/runTemplates.ts` (comparées au CSS par un test). Restent écrits : les titres « Compte rendu » et « Fiche »
// et le libellé « Début ». Les détails techniques (repliés) et le sélecteur de runs ne sont pas dessinés ici.
// Maquette validée : C:\dev\maquettes-m7\78\run.html. Aucun élément interactif : le gabarit est rendu `aria-hidden`.

import type { CSSProperties } from 'react';
import { SkeletonBlock, SkeletonLine, SkeletonWrap } from '../Skeleton.tsx';
import { Panel } from '../Hud.tsx';

const CUT_BTN = 'var(--cut-btn)';

const vars = (values: Record<string, string>): CSSProperties => values as CSSProperties;

/** Bandeau de fin : iZy (cercle dans la même boîte), « Run terminé », tampon, libellé, réplique. */
function FinaleSkeleton() {
  return (
    <Panel raised className="run-finale">
      <span className="izy-figure run-finale__izy" style={vars({ '--izy-figure-size': 'var(--run-finale-izy)' })}>
        <span className="skeleton skeleton-circle" style={vars({ '--d': '72%', height: 'auto', aspectRatio: '1', margin: '14% auto 0' })} aria-hidden="true" />
      </span>
      <div className="run-finale__verdict">
        <p className="run-finale__over">
          <SkeletonLine width="6.6em" />
        </p>
        <span className="run-finale__stampwrap">
          <SkeletonBlock width="110px" height="46px" />
        </span>
      </div>
      <h1 className="run-finale__name">
        <SkeletonWrap chars={34} />
      </h1>
      <p className="run-finale__say">
        <SkeletonWrap chars={62} />
      </p>
    </Panel>
  );
}

/** Barre de gestes, au-dessus du compte rendu : le bouton principal et deux gestes secondaires. */
function GesturesSkeleton() {
  return (
    <div className="run-gestures">
      <div className="next">
        <div className="next__bar">
          <SkeletonBlock width="210px" height="var(--control-height-l)" cut={CUT_BTN} />
          <SkeletonBlock width="138px" height="var(--control-height-l)" cut={CUT_BTN} />
          <SkeletonBlock width="154px" height="var(--control-height-l)" cut={CUT_BTN} />
        </div>
      </div>
    </div>
  );
}

/** Compte rendu : un texte type de six lignes (phrase d'en-tête, intertitre, trois points). */
function ReportSkeleton() {
  return (
    <Panel tick="accent" className="run-report">
      <header className="zone-head">
        <h2 className="zone-head__title">Compte rendu</h2>
      </header>
      <div className="run-report__body">
        <div className="prose">
          <p>
            <SkeletonWrap chars={90} />
          </p>
          <h2>
            <SkeletonLine width="12em" />
          </h2>
          <ol>
            <li>
              <SkeletonWrap chars={130} />
            </li>
            <li>
              <SkeletonWrap chars={70} />
            </li>
            <li>
              <SkeletonWrap chars={60} />
            </li>
          </ol>
        </div>
      </div>
    </Panel>
  );
}

/** Une ligne de fiche : libellé fixe, valeur en attente. */
function Row({ k, value }: { k: string; value: string }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>
        <SkeletonLine width={value} />
      </dd>
    </>
  );
}

function FicheSkeleton() {
  return (
    <Panel className="run-fiche">
      <header className="zone-head">
        <h2 className="zone-head__title">Fiche</h2>
      </header>
      <dl className="run-kv">
        <dt>
          <SkeletonLine width="6em" />
        </dt>
        <dd>
          <ul className="run-kv__params">
            <li>
              <SkeletonLine width="12em" inline />
            </li>
          </ul>
        </dd>
        <Row k="Début" value="9em" />
      </dl>
      <div className="run-read">
        <span className="run-read__state">
          <SkeletonLine width="9em" />
        </span>
        <SkeletonBlock width="118px" height="var(--control-height-s)" cut={CUT_BTN} />
      </div>
    </Panel>
  );
}

/** Page d'un run terminé, sous la barre de choix de run : la forme la plus fréquente à l'ouverture. */
export function RunSkeleton() {
  return (
    <div className="run-stack">
      <FinaleSkeleton />
      <div className="run-grid">
        <div className="run-main">
          <GesturesSkeleton />
          <ReportSkeleton />
        </div>
        <aside className="run-side">
          <FicheSkeleton />
        </aside>
      </div>
    </div>
  );
}
