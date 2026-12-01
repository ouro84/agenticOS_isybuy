// Tableau par action (#42, D213) : bascule 1 j / 7 j / 30 j (le parent refait l'appel), en-têtes triables, une ligne par action
// (décisions, tel quel, retouché, rejeté, motifs, d'affilée) et un dépli (six motifs comptés, derniers motifs et précisions cités,
// datés, avec le lien vers le run). La tendance de « Tel quel » et « Rejeté » est toujours sur 7 jours, quelle que soit la période.
// Sous 1 400 px les motifs passent dans le dépli, sous 1 100 px une carte par action (quality.css). Les textes cités sont affichés
// par React, jamais interprétés.

import { setLevel } from '../autonomyApi.ts';
import type { AutonomyState } from '../autonomyApi.ts';
import { ModeBadge } from './AutonomyBits.tsx';
import { Fragment, useEffect, useId, useMemo, useState } from 'react';
import type { ActionQuality, QualityDays, QualityReport, RefusalMotif } from '../qualityApi.ts';
import { formatRate, sortRows } from '../qualityModel.ts';
import type { SortDir, SortKey } from '../qualityModel.ts';
import { plural } from '../format.ts';
import { actionPath, runPath } from '../routes.ts';
import { Link } from './Link.tsx';
import { ChevronIcon, SortArrow } from './QualityIcons.tsx';
import { TrendLine } from './QualityTrend.tsx';
import { REFUSAL_MOTIFS, motifLabel } from '../refusalModel.ts';
import { StatusGlyph } from './StatusGlyph.tsx';
import '../quality.css';

const PERIODS: readonly QualityDays[] = [1, 7, 30];
const COLUMNS = 8;

/** « aujourd’hui », « sur 7 jours » : la période dite en mots. */
export const periodWords = (days: QualityDays): string => (days === 1 ? 'aujourd’hui' : `sur ${days} jours`);

const pct = (part: number, total: number): string => formatRate(total === 0 ? null : Math.round((part / total) * 100));

const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const sameDay = (a: Date, b: Date): boolean => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** « aujourd’hui 09:41 », « hier 16:05 », « ven. 20 nov. » ; une date illisible reste telle quelle. */
export function whenLabel(iso: string, now: number): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (sameDay(at, today)) return `aujourd’hui ${timeFormat.format(at)}`;
  if (sameDay(at, yesterday)) return `hier ${timeFormat.format(at)}`;
  return dateFormat.format(at);
}

interface SortHeaderProps {
  label: string;
  sortKey: SortKey;
  active: SortKey;
  dir: SortDir;
  onSort: (key: SortKey) => void;
  status?: 'OK' | 'PARTIEL' | 'ECHEC';
  numeric?: boolean;
}

function SortHeader({ label, sortKey, active, dir, onSort, status, numeric }: SortHeaderProps) {
  const current = active === sortKey;
  return (
    <th scope="col" className={numeric ? 'is-num' : undefined} aria-sort={current ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="qt__sort" data-status={status} onClick={() => onSort(sortKey)}>
        {status ? <StatusGlyph status={status} /> : null}
        {label}
        <SortArrow className="qt__arrow" />
      </button>
    </th>
  );
}

const VERDICT_VIEW = {
  rejete: { status: 'ECHEC', label: 'Rejeté' },
  retouche: { status: 'PARTIEL', label: 'Retouché' },
  'tel-quel': { status: 'OK', label: 'Tel quel' },
} as const;

function Detail({ row, days, now, id }: { row: ActionQuality; days: QualityDays; now: number; id: string }) {
  const log = row.recent.filter((entry) => entry.verdict !== 'tel-quel').slice(0, 5);
  const keys: Array<RefusalMotif | 'sans-motif'> = [...REFUSAL_MOTIFS, 'sans-motif'];
  return (
    <tr className="qt__more" id={id}>
      <td colSpan={COLUMNS}>
        <div className="qmore">
          <div>
            <h3 className="qmore__h">Motifs de rejet {periodWords(days)}</h3>
            <dl className="qmot">
              {keys.map((key) => {
                const n = row.motifs[key] ?? 0;
                return (
                  <div key={key}>
                    <dt data-zero={n === 0 ? '' : undefined}>{motifLabel(key)}</dt>
                    <dd data-zero={n === 0 ? '' : undefined}>{n}</dd>
                  </div>
                );
              })}
            </dl>
          </div>
          <div>
            <h3 className="qmore__h">Derniers motifs et précisions</h3>
            {log.length === 0 ? (
              <p className="qlog__empty">Aucun rejet ni retouche récent : tout est passé tel quel.</p>
            ) : (
              <ol className="qlog">
                {log.map((entry, index) => {
                  const view = VERDICT_VIEW[entry.verdict];
                  return (
                    <li key={`${entry.runId}-${entry.at}-${index}`}>
                      <time dateTime={entry.at}>{whenLabel(entry.at, now)}</time>
                      <span className="qlog__what" data-status={view.status}>
                        <StatusGlyph status={view.status} />
                        {view.label}
                        {entry.motif ? <span>· {motifLabel(entry.motif)}</span> : null}
                      </span>
                      <Link to={runPath(entry.runId)} className="mono">
                        voir le run
                      </Link>
                      {entry.texte ? <q>{entry.texte}</q> : entry.verdict === 'rejete' ? <span className="qlog__bare">Refusé sans texte.</span> : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}

interface RateCellProps {
  k: 'tq' | 'ret' | 'rej';
  label: string;
  part: number;
  total: number;
  trend?: ActionQuality['trend']['telQuel'];
}

function RateCell({ k, label, part, total, trend }: RateCellProps) {
  const reference = trend && trend.recent !== null && trend.usual !== null ? `7 derniers jours : ${formatRate(trend.recent)}, d’habitude ${formatRate(trend.usual)}` : undefined;
  return (
    <td className="qt__rate is-num" data-k={k} data-label={label} data-zero={part === 0 ? '' : undefined}>
      <b className="num">{pct(part, total)}</b>
      <span>{part}</span>
      {trend ? <TrendLine trend={trend} unit="pts" cell title={reference} /> : null}
    </td>
  );
}

function Streak({ row, autonomy, onAutonomyChanged }: { row: ActionQuality; autonomy: AutonomyState | null; onAutonomyChanged: () => void }) {
  const state = autonomy?.actions[row.actionId];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const promote = async () => {
    setBusy(true);
    setError(null);
    try {
      await setLevel(row.actionId, 'automatique');
      onAutonomyChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  let mode: React.ReactNode = null;
  if (state && autonomy) {
    if (state.niveau === 'automatique') {
      mode = state.suspendue ? (
        row.streak >= 5 && autonomy.readable ? (
          <>
            <ModeBadge mode="suspendue" />
            <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void promote()}>
              Reprendre l’automatique
            </button>
          </>
        ) : (
          <ModeBadge mode="suspendue" />
        )
      ) : autonomy.pause.active ? (
        <ModeBadge mode="pause" />
      ) : (
        <ModeBadge mode="auto">{`Auto${state.gestes30 > 0 ? ` · ${plural(state.gestes30, 'geste', 'gestes')}` : ''}`}</ModeBadge>
      );
    } else if (state.niveau === 'apres-5' && row.streak >= 5 && autonomy.readable) {
      mode = (
        <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void promote()}>
          Passer en automatique
        </button>
      );
    }
  } else if (row.candidate) {
    mode = (
      <span className="qrun__cand">
        <StatusGlyph status="OK" />
        candidate à l’automatique
      </span>
    );
  }
  return (
    <span className="qrun">
      <span className="gauge" data-tone="OK" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} data-on={i < row.streak ? '' : undefined} />
        ))}
      </span>
      <b className="num">{row.streak}</b>
      {mode ? <span className="qrun__auto">{mode}</span> : null}
      {error ? (
        <span className="auto__err" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

export interface QualityTableProps {
  report: QualityReport;
  /** Échelle d'autonomie (#44) : badge Auto ou Suspendue, ou « Passer en automatique » sur une candidate. */
  autonomy?: AutonomyState | null;
  onAutonomyChanged?: () => void;
  /** Change la période : le parent refait l'appel. */
  onDays: (days: QualityDays) => void;
  /** Action dépliée à l'ouverture (`?action=` de la route) ; sans effet si elle n'est pas dans le rapport. */
  openAction?: string | null;
  /** Instant de référence des dates relatives (injectable pour les captures). */
  now?: number;
  /** Période demandée (remontée du parent) : `aria-pressed` la suit même pendant la lecture. Défaut : celle du rapport. */
  requestedDays?: QualityDays;
  /** Lecture en cours après un changement de période. */
  loading?: boolean;
}

export function QualityTable({ report, onDays, openAction = null, now = Date.now(), requestedDays, loading = false, autonomy = null, onAutonomyChanged = () => undefined }: QualityTableProps) {
  const titleId = useId();
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'decisions', dir: 'desc' });
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(openAction !== null && report.actions.some((row) => row.actionId === openAction) ? [openAction] : []));
  const days = report.days;
  const pressedDays = requestedDays ?? days;

  // `?action=` : la ligne dépliée à l'ouverture défile dans la vue.
  useEffect(() => {
    if (openAction === null) return;
    document.getElementById(`qmore-${openAction}`)?.scrollIntoView({ block: 'nearest' });
  }, [openAction]);

  // sortRows garde les actions sans décision en bas (D211).
  const rows = useMemo(() => sortRows(report.actions, sort.key, sort.dir), [report.actions, sort]);

  const onSort = (key: SortKey): void => setSort((cur) => (cur.key === key ? { key, dir: cur.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'action' ? 'asc' : 'desc' }));
  const toggle = (actionId: string): void =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (!next.delete(actionId)) next.add(actionId);
      return next;
    });

  return (
    <section className="panel qtab" aria-labelledby={titleId} aria-busy={loading || undefined}>
      <header className="zone-head">
        <h2 className="zone-head__title" id={titleId}>
          Par action
        </h2>
        <span className="zone-head__count">
          <b className="num">{report.measuredDecisions}</b>
          <span className="zone-head__unit">
            {report.measuredDecisions > 1 ? 'décisions mesurées' : 'décision mesurée'} {periodWords(days)}
          </span>
        </span>
      </header>
      <div className="qtab__bar">
        <div className="seg" role="group" aria-label="Période">
          <span className="seg__label" aria-hidden="true">
            Période
          </span>
          {PERIODS.map((period) => (
            <button key={period} type="button" className="seg__item" aria-pressed={pressedDays === period} onClick={() => onDays(period)}>
              {period} j
            </button>
          ))}
        </div>
        <ul className="qlegend" aria-label="Légende">
          <li data-status="OK">
            <span className="qlegend__mark" aria-hidden="true" />
            Tel quel
          </li>
          <li data-status="PARTIEL">
            <span className="qlegend__mark" aria-hidden="true" />
            Retouché
          </li>
          <li data-status="ECHEC">
            <span className="qlegend__mark" aria-hidden="true" />
            Rejeté
          </li>
        </ul>
      </div>
      <table className="qt" aria-labelledby={titleId}>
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
            <SortHeader label="Action" sortKey="action" active={sort.key} dir={sort.dir} onSort={onSort} />
            <SortHeader label="Décisions" sortKey="decisions" active={sort.key} dir={sort.dir} onSort={onSort} />
            <SortHeader label="Tel quel" sortKey="telQuel" active={sort.key} dir={sort.dir} onSort={onSort} status="OK" numeric />
            <SortHeader label="Retouché" sortKey="retouche" active={sort.key} dir={sort.dir} onSort={onSort} status="PARTIEL" numeric />
            <SortHeader label="Rejeté" sortKey="rejete" active={sort.key} dir={sort.dir} onSort={onSort} status="ECHEC" numeric />
            <th scope="col" className="qt__h-mot">
              Motifs de rejet
            </th>
            <SortHeader label="D’affilée" sortKey="streak" active={sort.key} dir={sort.dir} onSort={onSort} />
            <th scope="col">
              <span className="visually-hidden">Détail</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const name = row.label ?? row.actionId;
            const id = `qmore-${row.actionId}`;
            const act = (
              <td className="qt__act">
                <Link to={actionPath(row.actionId)}>{name}</Link>
                <span className="qt__id mono">{row.providerId ? `${row.actionId} · ${row.providerId}` : row.actionId}</span>
              </td>
            );
            if (row.decisions === 0) {
              return (
                <tr key={row.actionId} className="qt__row">
                  {act}
                  <td className="qt__nodec" colSpan={COLUMNS - 2}>
                    <p className="qt__none">
                      <b>Pas encore de décision</b> ·{' '}
                      {row.runs > 0 ? `${plural(row.runs, 'run', 'runs')} ${periodWords(days)}, aucun décidé` : `aucun run ${periodWords(days)}`}
                      {row.lastRun?.pending ? ' ; le dernier attend votre décision' : ''}
                    </p>
                  </td>
                  <td className="qt__btn" />
                </tr>
              );
            }
            const isOpen = open.has(row.actionId);
            const motifs = [...REFUSAL_MOTIFS, 'sans-motif' as const].filter((k) => (row.motifs[k] ?? 0) > 0);
            return (
              <Fragment key={row.actionId}>
                <tr className={isOpen ? 'qt__row is-open' : 'qt__row'}>
                  {act}
                  <td className="qt__dec" data-label="Décisions">
                    <b className="num">{row.decisions}</b>
                    <span>sur {plural(row.runs, 'run', 'runs')}</span>
                    <div className="qbar" aria-hidden="true">
                      <i data-status="OK" data-n={row.telQuel} style={{ ['--n' as string]: row.telQuel }} />
                      <i data-status="PARTIEL" data-n={row.retouche} style={{ ['--n' as string]: row.retouche }} />
                      <i data-status="ECHEC" data-n={row.rejete} style={{ ['--n' as string]: row.rejete }} />
                    </div>
                  </td>
                  <RateCell k="tq" label="Tel quel" part={row.telQuel} total={row.decisions} trend={row.trend.telQuel} />
                  <RateCell k="ret" label="Retouché" part={row.retouche} total={row.decisions} />
                  <RateCell k="rej" label="Rejeté" part={row.rejete} total={row.decisions} trend={row.trend.rejete} />
                  <td className="qt__mot" data-label="Motifs de rejet">
                    {motifs.length > 0 ? motifs.map((k) => `${motifLabel(k)} ${row.motifs[k]}`).join(' · ') : <span className="faint">aucun rejet</span>}
                  </td>
                  <td className="qt__run" data-label="Tel quel d’affilée">
                    <Streak row={row} autonomy={autonomy} onAutonomyChanged={onAutonomyChanged} />
                  </td>
                  <td className="qt__btn">
                    <button type="button" className="btn btn--sm btn--ghost btn--icon" aria-expanded={isOpen} aria-controls={isOpen ? id : undefined} onClick={() => toggle(row.actionId)}>
                      <ChevronIcon />
                      <span className="visually-hidden">Motifs et précisions : {name}</span>
                    </button>
                  </td>
                </tr>
                {isOpen ? <Detail row={row} days={days} now={now} id={id} /> : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      <details className="qdef">
        <summary>Comment on compte</summary>
        <dl>
          <dt data-status="OK">
            <StatusGlyph status="OK" />
            Tel quel
          </dt>
          <dd>tout autorisé sans précision, révision acceptée, réponses sur la recommandation, recette faite.</dd>
          <dt data-status="PARTIEL">
            <StatusGlyph status="PARTIEL" />
            Retouché
          </dt>
          <dd>autorisation partielle ou avec précision, réponse hors recommandation.</dd>
          <dt data-status="ECHEC">
            <StatusGlyph status="ECHEC" />
            Rejeté
          </dt>
          <dd>Refuser, ou classer une révision. Classer un CR à répondre ne compte pas.</dd>
          <dt>D’affilée</dt>
          <dd>décisions « tel quel » de suite, jusqu’à la dernière, quelle que soit la période. À partir de 5, l’action est candidate à l’automatique (rien ne change sans vous).</dd>
          <dt>Tendance</dt>
          <dd>
            les 7 derniers jours comparés à d’habitude, la moyenne des 4 semaines d’avant (jours 8 à 35), quelle que soit la période choisie. Le mot dit le sens qui compte : un rejet, un coût ou un temps de
            décision en hausse, c’est moins bien ; le temps machine dit seulement plus ou moins. Moins de 10 % d’écart : comme d’habitude. Moins de 5 décisions sur 7 jours, ou moins de 2 semaines
            d’historique : pas assez de recul.
          </dd>
        </dl>
      </details>
    </section>
  );
}
