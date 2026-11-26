// Gabarit de la page d'un run terminé (#78, ADR-0036, lot 6) : bandeau de fin, bilan, compte rendu, fiche. Une seule
// requête (`useRun`) remplit les quatre zones : elles arrivent ensemble. Les classes sont listées dans
// `skeletons/runTemplates.ts` (comparées au CSS par un test). Restent écrits : les titres « Compte rendu » et « Fiche »,
// les quatre libellés du bilan et leurs pictogrammes, les libellés de fiche toujours présents. Le transcript (chargé à
// l'ouverture du pli), l'enregistreur et le sélecteur de runs ne sont pas dessinés ici.
// Maquette validée : C:\dev\maquettes-m7\78\run.html. Aucun élément interactif : le gabarit est rendu `aria-hidden`.

import type { CSSProperties, ReactNode } from 'react';
import { SkeletonBlock, SkeletonLine, SkeletonWrap } from '../Skeleton.tsx';
import { Panel, Slot } from '../Hud.tsx';
import { RunClockIcon, RunCoinIcon, RunLockIcon } from '../RunIcons.tsx';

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

/** Une carte de bilan : le pictogramme et le libellé sont fixes, la valeur et le détail attendent l'API. */
function Reward({ label, icon, value, sub, tick }: { label: string; icon: ReactNode; value: string; sub: string; tick?: 'accent' }) {
  return (
    <Panel as="li" tick={tick} className="run-reward">
      {icon}
      <span className="run-reward__k">{label}</span>
      <span className="run-reward__v">
        <SkeletonLine width={value} />
      </span>
      <span className="run-reward__s">
        <SkeletonLine width={sub} />
      </span>
    </Panel>
  );
}

function RewardsSkeleton() {
  return (
    <ul className="run-rewards">
      <Reward
        label="Verdict de l’agent"
        icon={<SkeletonBlock width="48px" height="48px" cut="var(--cut-slot)" />}
        value="3.2em"
        sub="13em"
      />
      <Reward label="Durée" tick="accent" icon={<Slot size={48}><RunClockIcon /></Slot>} value="5em" sub="9em" />
      <Reward label="Coût" tick="accent" icon={<Slot size={48}><RunCoinIcon /></Slot>} value="3.4em" sub="7em" />
      <Reward label="Permissions refusées" icon={<Slot size={48}><RunLockIcon /></Slot>} value="1.2em" sub="7em" />
    </ul>
  );
}

/** Compte rendu : un texte type de six lignes (phrase d'en-tête, intertitre, trois points), puis les trois gestes. */
function ReportSkeleton() {
  return (
    <Panel tick="accent" className="run-report">
      <header className="zone-head">
        <h2 className="zone-head__title">Compte rendu</h2>
        <span className="zone-head__count">
          <span className="zone-head__unit mono">
            <SkeletonLine width="19ch" inline />
          </span>
        </span>
      </header>
      <div className="meta">
        <span className="meta__summary">
          Métadonnées{' '}
          <span className="meta__count num">
            <SkeletonLine width="1ch" inline />
          </span>
        </span>
      </div>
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
      <div className="next">
        <div className="next__bar">
          <SkeletonBlock width="138px" height="var(--control-height-l)" cut={CUT_BTN} />
          <SkeletonBlock width="154px" height="var(--control-height-l)" cut={CUT_BTN} />
          <SkeletonBlock width="250px" height="var(--control-height-l)" cut={CUT_BTN} />
        </div>
        <div className="next__reasons">
          <p className="btn-reason">
            <SkeletonWrap chars={70} />
          </p>
        </div>
      </div>
    </Panel>
  );
}

/** Une ligne de fiche : libellé fixe ou en attente (`label` = largeur), valeur en attente. */
function Row({ k, label, value, mono = false }: { k?: string; label?: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt>{k ?? <SkeletonLine width={label} />}</dt>
      <dd className={mono ? 'mono' : undefined}>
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
        <Row k="Action" value="19ch" mono />
        <Row k="Fournisseur" value="6em" />
        <Row k="Runner" value="8em" />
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
        <Row k="Durée" value="6em" />
        <Row label="6em" value="3em" />
        <Row label="4em" value="16ch" mono />
        <dt>
          <SkeletonLine width="4em" />
        </dt>
        <dd className="mono">
          <span className="run-kv__session">
            <SkeletonWrap chars={36} />
          </span>
        </dd>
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
      <RewardsSkeleton />
      <div className="run-grid">
        <div className="run-main">
          <ReportSkeleton />
        </div>
        <aside className="run-side">
          <FicheSkeleton />
        </aside>
      </div>
    </div>
  );
}
