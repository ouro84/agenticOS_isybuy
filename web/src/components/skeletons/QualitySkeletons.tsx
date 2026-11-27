// Gabarit de squelette de l'écran Qualité (#42, ADR-0036) : jauges du jour et tableau par action, et bloc de la fiche d'une action.
// Les titres, les libellés d'instrument, la bascule de période et les en-têtes de colonnes restent écrits ; les valeurs, les
// barres, les tendances et les lignes pulsent (fixes en mouvement réduit, skeleton.css). Mêmes classes que l'écran vrai :
// rien ne saute à l'arrivée des données. Liste des classes : web/src/skeletons/qualityTemplates.ts, comparée aux CSS par test.

import type { QualityDays } from '../../qualityApi.ts';
import { SkeletonBlock, SkeletonLine } from '../Skeleton.tsx';
import { CoinIcon, ClockIcon, WatchIcon } from '../QualityIcons.tsx';
import { StatusGlyph } from '../StatusGlyph.tsx';

/** Sous-titre de la tête d'écran (« 6 actions, 56 décisions mesurées sur 30 jours »). */
export function QualityHeadSubSkeleton() {
  return (
    <p className="qhead__sub" aria-hidden="true">
      <SkeletonLine width="19rem" inline />
    </p>
  );
}

const INSTRUMENTS = [
  { id: 'ok', label: 'Runs OK' },
  { id: 'cost', label: 'Coût' },
  { id: 'time', label: 'Temps machine' },
  { id: 'dec', label: 'Temps de décision' },
] as const;

function InstrumentIcon({ id }: { id: (typeof INSTRUMENTS)[number]['id'] }) {
  if (id === 'ok') return <StatusGlyph status="OK" />;
  if (id === 'cost') return <CoinIcon />;
  if (id === 'time') return <WatchIcon />;
  return <ClockIcon />;
}

function InstrumentSkeleton({ id, label }: { id: (typeof INSTRUMENTS)[number]['id']; label: string }) {
  return (
    <section className="panel run-instr qins" data-tick="accent">
      <h3 className="run-instr__k">
        <InstrumentIcon id={id} />
        {label}
      </h3>
      <div className="qb">
        <p className="qb__day">
          <b>
            <SkeletonLine width="5.5rem" inline />
          </b>
          <span>
            <SkeletonLine width="8rem" />
          </span>
        </p>
        <p className="qb__week">
          <span className="qb__per">Semaine</span>
          <b>
            <SkeletonLine width="3.5rem" inline />
          </b>
        </p>
      </div>
      <p className="qtrend">
        <SkeletonLine width="75%" />
      </p>
      <SkeletonBlock height="46px" />
      <div className="qspark__axis">
        <SkeletonLine width="100%" className="qsk__axis-line" />
      </div>
      <span className="run-instr__s">
        <SkeletonLine width="70%" />
      </span>
    </section>
  );
}

const ROW_WIDTHS = ['9rem', '11rem', '8rem', '10rem', '12rem'] as const;

function RateCell({ k, label }: { k: 'tq' | 'ret' | 'rej'; label: string }) {
  return (
    <td className="qt__rate is-num" data-k={k} data-label={label}>
      <SkeletonLine width="3rem" />
    </td>
  );
}

const PERIODS: QualityDays[] = [1, 7, 30];

/**
 * Gabarit des deux zones : « Aujourd'hui et cette semaine » (quatre instruments) et « Par action » (bascule, en-têtes,
 * cinq lignes). La bascule est la vraie, inerte, sur la période en cours.
 */
export function QualitySkeleton({ days = 30 }: { days?: QualityDays }) {
  return (
    <div className="qsk" aria-hidden="true">
      <section className="qtop">
        <header className="zone-head">
          <h2 className="zone-head__title">Aujourd’hui et cette semaine</h2>
          <span className="zone-head__count">
            <span className="zone-head__unit">
              <SkeletonLine width="15rem" inline />
            </span>
          </span>
        </header>
        <div className="run-instrs">
          {INSTRUMENTS.map((instrument) => (
            <InstrumentSkeleton key={instrument.id} id={instrument.id} label={instrument.label} />
          ))}
        </div>
      </section>
      <section className="panel qtab">
        <header className="zone-head">
          <h2 className="zone-head__title">Par action</h2>
          <span className="zone-head__count">
            <span className="zone-head__unit">
              <SkeletonLine width="13rem" inline />
            </span>
          </span>
        </header>
        <div className="qtab__bar">
          <div className="seg" role="presentation" {...{ inert: true }}>
            <span className="seg__label">Période</span>
            {PERIODS.map((period) => (
              <button key={period} type="button" className="seg__item" aria-pressed={period === days} tabIndex={-1}>
                {period} j
              </button>
            ))}
          </div>
        </div>
        <table className="qt">
          <colgroup>
            <col />
            <col className="c-dec" />
            <col className="c-rate" />
            <col className="c-rate" />
            <col className="c-rate" />
            <col className="c-mot" />
            <col className="c-run" />
            <col className="c-btn" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">Décisions</th>
              <th scope="col" className="is-num">
                Tel quel
              </th>
              <th scope="col" className="is-num">
                Retouché
              </th>
              <th scope="col" className="is-num">
                Rejeté
              </th>
              <th scope="col" className="qt__h-mot">
                Motifs de rejet
              </th>
              <th scope="col">D’affilée</th>
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {ROW_WIDTHS.map((width) => (
              <tr key={width} className="qt__row">
                <td className="qt__act">
                  <SkeletonLine width={width} />
                  <span className="qt__id">
                    <SkeletonLine width="7.5rem" />
                  </span>
                </td>
                <td className="qt__dec" data-label="Décisions">
                  <SkeletonLine width="5rem" />
                  <SkeletonBlock height="8px" className="qsk__bar" />
                </td>
                <RateCell k="tq" label="Tel quel" />
                <RateCell k="ret" label="Retouché" />
                <RateCell k="rej" label="Rejeté" />
                <td className="qt__mot" data-label="Motifs de rejet">
                  <SkeletonLine width="80%" />
                </td>
                <td className="qt__run" data-label="Tel quel d’affilée">
                  <SkeletonBlock width="76px" height="12px" />
                </td>
                <td className="qt__btn" />
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/**
 * Gabarit du bloc qualité de la fiche d'une action (« Qualité · 30 jours », trois taux, la fiche) : même enveloppe et mêmes
 * classes que `ActionQualityBlock`, pour que « Paramètres » ne descende pas quand la mesure arrive.
 */
export function QualityBlockSkeleton() {
  return (
    <section className="ordre__section qfiche" aria-hidden="true">
      <h4 className="ordre__sub qfiche__sub">
        <span>Qualité · 30 jours</span>
      </h4>
      <p className="qfiche__n">
        <SkeletonLine width="9rem" inline />
      </p>
      <div className="qbar">
        <SkeletonBlock height="8px" width="100%" />
      </div>
      <ul className="qfiche__rates">
        {['Tel quel', 'Retouché', 'Rejeté'].map((label) => (
          <li key={label}>
            <SkeletonLine width="5rem" />
            <SkeletonLine width="3.5rem" />
            <SkeletonLine width="6rem" />
          </li>
        ))}
      </ul>
      <dl className="ordre__fiche">
        {['Motifs de rejet', 'D’affilée', 'Dernier motif'].map((label) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <SkeletonLine width="60%" />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
