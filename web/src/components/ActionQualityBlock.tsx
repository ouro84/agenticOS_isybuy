// Bloc qualité de la fiche d'une action (#42) : trois lignes sous la fiche, avant les paramètres. Mêmes chiffres que l'écran
// Qualité pour cette action seule, sur 30 jours (rapport passé par le parent) ; la tendance compare les 7 derniers jours à
// d'habitude. Sans décision : « Pas encore de décision », les runs sur 30 jours, et « le dernier attend votre décision ».
// Non branché ici : la fiche (ActionFormView) le monte au lot 10.

import { useId } from 'react';
import type { QualityReport } from '../qualityApi.ts';
import { formatRate } from '../qualityModel.ts';
import { plural } from '../format.ts';
import { Link } from './Link.tsx';
import { REFUSAL_MOTIFS, motifLabel } from './RefusalReasons.tsx';
import { QUALITY_PATH } from './QualityView.tsx';
import { TrendLine } from './QualityTrend.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { whenLabel } from './QualityTable.tsx';
import '../quality.css';

export interface ActionQualityBlockProps {
  actionId: string;
  /** Rapport à 30 jours (`fetchQuality(30)`). */
  report: QualityReport;
  /** Instant de référence des dates relatives (injectable pour les captures). */
  now?: number;
}

const pct = (part: number, total: number): string => formatRate(total === 0 ? null : Math.round((part / total) * 100));

export function ActionQualityBlock({ actionId, report, now = Date.now() }: ActionQualityBlockProps) {
  const titleId = useId();
  const row = report.actions.find((action) => action.actionId === actionId) ?? null;
  const runs = row?.runs ?? 0;

  const head = (
    <h4 className="ordre__sub qfiche__sub" id={titleId}>
      <span>Qualité · 30 jours</span>
      <Link to={QUALITY_PATH} className="qfiche__all">
        Toute la qualité
      </Link>
    </h4>
  );

  if (row === null || row.decisions === 0) {
    return (
      <section className="ordre__section qfiche" aria-labelledby={titleId}>
        {head}
        <p className="qfiche__none">
          <b>Pas encore de décision.</b>{' '}
          <span className="muted">
            {runs > 0 ? `${plural(runs, 'run', 'runs')} sur 30 jours` : 'Aucun run sur 30 jours'}
            {row?.lastRun?.pending ? ' ; le dernier attend votre décision.' : '.'}
          </span>
        </p>
      </section>
    );
  }

  const motifs = [...REFUSAL_MOTIFS, 'sans-motif' as const].filter((k) => (row.motifs[k] ?? 0) > 0);
  const lastWhy = row.recent.find((entry) => entry.verdict === 'rejete' && (entry.motif !== null || entry.texte !== null)) ?? null;
  const rates = [
    { k: 'OK', label: 'tel quel', n: row.telQuel, trend: row.trend.telQuel },
    { k: 'PARTIEL', label: 'retouché', n: row.retouche, trend: null },
    { k: 'ECHEC', label: 'rejeté', n: row.rejete, trend: row.trend.rejete },
  ] as const;

  return (
    <section className="ordre__section qfiche" aria-labelledby={titleId}>
      {head}
      <p className="qfiche__n">
        <b className="num">{row.decisions}</b> {row.decisions > 1 ? 'décisions' : 'décision'} sur {plural(runs, 'run', 'runs')}
      </p>
      <div className="qbar" aria-hidden="true">
        <i data-status="OK" data-n={row.telQuel} style={{ ['--n' as string]: row.telQuel }} />
        <i data-status="PARTIEL" data-n={row.retouche} style={{ ['--n' as string]: row.retouche }} />
        <i data-status="ECHEC" data-n={row.rejete} style={{ ['--n' as string]: row.rejete }} />
      </div>
      <ul className="qfiche__rates">
        {rates.map((rate) => (
          <li key={rate.k} data-status={rate.k}>
            <StatusGlyph status={rate.k} />
            <b className="num">{pct(rate.n, row.decisions)}</b>
            {rate.label} · {rate.n}
            {rate.trend ? (
              <TrendLine
                trend={rate.trend}
                unit="pts"
                cell
                title={
                  rate.trend.recent !== null && rate.trend.usual !== null
                    ? `7 derniers jours : ${formatRate(rate.trend.recent)}, d’habitude ${formatRate(rate.trend.usual)}`
                    : (rate.trend.reason ?? undefined)
                }
              />
            ) : null}
          </li>
        ))}
      </ul>
      <dl className="ordre__fiche">
        <div>
          <dt>Motifs de rejet</dt>
          <dd>{motifs.length > 0 ? motifs.map((k) => `${motifLabel(k)} ${row.motifs[k]}`).join(' · ') : 'aucun rejet'}</dd>
        </div>
        <div>
          <dt>D’affilée</dt>
          <dd>
            <span className="qrun">
              <span className="gauge" data-tone="OK" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((i) => (
                  <i key={i} data-on={i < row.streak ? '' : undefined} />
                ))}
              </span>
              <span>
                <b className="num">{row.streak}</b> tel quel
              </span>
              {row.candidate ? (
                <span className="qrun__cand">
                  <StatusGlyph status="OK" />
                  candidate à l’automatique
                </span>
              ) : null}
            </span>
          </dd>
        </div>
        {lastWhy ? (
          <div>
            <dt>Dernier motif</dt>
            <dd>
              {whenLabel(lastWhy.at, now)}
              {lastWhy.motif ? `, ${motifLabel(lastWhy.motif)}` : ''}
              {lastWhy.texte ? (
                <>
                  {' : '}
                  <q>{lastWhy.texte}</q>
                </>
              ) : null}
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
