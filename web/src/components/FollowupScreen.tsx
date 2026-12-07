// Écran `/sujets/<id>/suivi` (#159, ADR-0057, R208) : le suivi post-livraison d'un sujet. Une livraison à la fois (sélecteur
// segmenté, état dans `?livraison=`), le bilan en tête quand le suivi est clos, puis la tendance, les courbes, la part
// d'écran, la qualité, la carte de chaleur des gestes et le périmètre figé. Les écarts viennent du serveur.

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, closeFollowup } from '../api.ts';
import { formatAgo, formatDate, plural } from '../format.ts';
import {
  TOTAL_WEEKS, TREND_PATHS, TREND_WORDS, VERDICT_LABELS, VERDICT_STATUS, adoptionLabel, buildSlots, caveatText, dayLabelLong, deltaText, fmtNum, gestureRows, heatLabel,
  heroTick, lastPost, maxOf, otherMarks, pickLivraison, ptsText, selectorWord, seriesOf, shareDecimals, shareLabel, shareText, toneLowerBetter, toneOfPct, toneOfShare, trendGlyph, weekNumber,
} from '../followupModel.ts';
import type { FollowupView, GestureRow, Q, Slot, Trend } from '../followupModel.ts';
import { useScreenError } from '../healthState.ts';
import { useFollowup, useLinkState } from '../hooks.ts';
import { replaceRoute, runPath, screenTitleRef, subjectFollowupPath, subjectPath, subjectsPath } from '../routes.ts';
import { isWaiting } from '../skeletonGate.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { ChartTable, Heat, HeatScale, Readout, Spark, TimeChart } from './FollowupCharts.tsx';
import type { LegendItem } from './FollowupCharts.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { SkeletonBlock, SkeletonLine, SkeletonZone } from './Skeleton.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { Spinner, StopIcon } from './Icons.tsx';
import { ChevronLeftIcon } from './SubjectIcons.tsx';
import '../followup.css';

/** Confirmation en deux temps de « Clore le suivi » : le délai de l'arrêt (`--stop-confirm`, 4 s). */
const CONFIRM_MS = 4000;

const POINT_WORD = { good: 'plus haut que la référence', bad: 'plus bas que la référence', flat: 'proche de la référence', none: '' } as const;

function TrendGlyph({ trend }: { trend: Trend }) {
  const kind = trendGlyph(trend);
  if (!kind) return null;
  return (
    <svg className="glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={TREND_PATHS[kind]} />
    </svg>
  );
}

// --- Bandeau -----------------------------------------------------------------------------------------------------

function Figure({ label, value, unit, masked, vsRef, refText, vsPrev, tone }: { label: string; value: string; unit?: string; masked?: string; vsRef: string; refText: string; vsPrev: string | null; tone: Trend }) {
  return (
    <div className="fu-fig">
      <span className="fu-fig__label">{label}</span>
      {masked ? (
        <span className="fu-fig__value fu-fig__value--masked num">{masked}</span>
      ) : (
        <span className="fu-fig__value num">
          {value}
          {unit ? <small>{unit}</small> : null}
        </span>
      )}
      <span className="fu-delta">
        <b data-trend={tone}>{vsRef}</b>
        {POINT_WORD[tone] ? <span className="visually-hidden"> ({POINT_WORD[tone]})</span> : null} contre la référence ({refText})
      </span>
      {vsPrev === null ? (
        <span className="fu-delta">première semaine relevée</span>
      ) : (
        <span className="fu-delta">
          <b data-trend="flat">{vsPrev}</b> sur la semaine d’avant
        </span>
      )}
    </div>
  );
}

function Hero({ view, slots }: { view: FollowupView; slots: readonly Slot[] }) {
  const ecarts = view.ecarts;
  const trend: Trend = ecarts?.tendance ?? 'none';
  const n = weekNumber(slots);
  const closed = view.etat === 'clos';
  const sessions = ecarts?.sessions;
  const users = ecarts?.utilisateurs;
  const share = ecarts?.part;
  const enough = trend !== 'none';
  const prevOf = (pct: number | null | undefined): string | null => (pct === null || pct === undefined ? null : deltaText(pct));
  return (
    <Panel raised tick={heroTick(trend)} aria-labelledby="fu-hero-title">
      <h2 className="visually-hidden" id="fu-hero-title">
        Tendance
      </h2>
      <div className="fu-hero">
        <div className="fu-verdict" data-trend={trend}>
          <p className="fu-verdict__word">
            <TrendGlyph trend={trend} />
            {TREND_WORDS[trend]}
          </p>
          <p className="fu-verdict__ref">
            {enough && sessions && sessions.depuisMep !== null && sessions.ref !== null ? (
              <>
                Sessions depuis la MEP : <b>{fmtNum(sessions.depuisMep)}</b> par semaine en moyenne, <b>{deltaText(sessions.pct)}</b> contre <b>{fmtNum(sessions.ref)}</b> les 8 semaines d’avant.
              </>
            ) : n < 2 ? (
              n === 0 ? 'Aucune semaine relevée pour l’instant : la tendance se lit à partir de la deuxième.' : 'Une seule semaine relevée : la tendance se lit à partir de la deuxième.'
            ) : (
              'Pas de référence chiffrée pour comparer.'
            )}
          </p>
          {(view.resume ?? '').trim() !== '' ? <p className="fu-phrase">{(view.resume ?? '').trim()}</p> : null}
          <div className="fu-when">
            <span>{closed ? 'Suivi clos' : (
              <>
                Semaine <b>{n}</b> sur {TOTAL_WEEKS}
              </>
            )}</span>
            <span className="fu-weeks" aria-hidden="true">
              {slots
                .filter((slot) => slot.kind === 'post')
                .map((slot) => (
                  <i key={slot.col} data-on={slot.week ? '' : undefined} data-now={slot.week && slot.k === n ? '' : undefined} />
                ))}
            </span>
            <span>
              MEP le <b>{dayLabelLong(view.version.mep)}</b>
            </span>
          </div>
        </div>
        <div className="fu-figs" role="group" aria-label="Dernière semaine relevée">
          <Figure
            label="Sessions"
            value={fmtNum(sessions?.dernier)}
            vsRef={deltaText(sessions?.dernierVsRefPct)}
            refText={fmtNum(sessions?.ref)}
            vsPrev={prevOf(sessions?.dernierVsPrecPct)}
            tone={toneOfPct(sessions?.dernierVsRefPct)}
          />
          <Figure
            label="Utilisateurs"
            value={fmtNum(users?.dernier)}
            masked={users && users.dernier === null && n > 0 ? 'masqué' : undefined}
            vsRef={deltaText(users?.dernierVsRefPct)}
            refText={fmtNum(users?.ref)}
            vsPrev={prevOf(users?.dernierVsPrecPct)}
            tone={toneOfPct(users?.dernierVsRefPct)}
          />
          <Figure
            label="Part d’écran"
            value={fmtNum(share?.dernier, shareDecimals(share?.dernier))}
            unit=" %"
            vsRef={ptsText(share?.dernierVsRefPts)}
            refText={shareText(share?.ref)}
            vsPrev={share?.dernierVsPrecPts === null || share?.dernierVsPrecPts === undefined ? null : ptsText(share.dernierVsPrecPts)}
            tone={share ? toneOfShare(share) : 'none'}
          />
        </div>
      </div>
    </Panel>
  );
}

// --- Bilan, attente ----------------------------------------------------------------------------------------------

function Bilan({ view }: { view: FollowupView }) {
  const bilan = view.bilan;
  if (!bilan) return null;
  const status = VERDICT_STATUS[bilan.verdict];
  const weeks = view.semaines.length;
  return (
    <Panel tick={status} aria-labelledby="fu-bilan-title">
      <ZoneHeader
        title={weeks >= TOTAL_WEEKS ? `Bilan à ${TOTAL_WEEKS} semaines` : 'Bilan'}
        id="fu-bilan-title"
        unit={
          <>
            rendu le {formatDate(bilan.le)}, à relire dans « À décider » · <Link to={runPath(bilan.runId)}>voir le run</Link>
          </>
        }
      />
      <div className="fu-bilan">
        <span className="fu-stamp" data-verdict={bilan.verdict}>
          <StatusGlyph status={status} />
          {VERDICT_LABELS[bilan.verdict]}
        </span>
        <p>{bilan.texte}</p>
      </div>
    </Panel>
  );
}

function Waiting({ view }: { view: FollowupView }) {
  const wait = view.attente;
  return (
    <Panel raised tick="A_REPONDRE" aria-labelledby="fu-wait-title">
      <ZoneHeader title="Périmètre à donner" id="fu-wait-title" />
      <div className="fu-wait">
        <p>
          {view.version.nom} est en production depuis le {dayLabelLong(view.version.mep)}. Le premier relevé n’a pas pu tirer de page à suivre de la spec : il attend que tu dises lesquelles.
        </p>
        {wait && wait.texte.trim() !== '' ? (
          <blockquote className="fu-wait__why">
            <span className="fu-wait__label">Ce que le relevé a écrit</span>
            {wait.texte}
          </blockquote>
        ) : null}
        <p className="fu-wait__note">Les pages et les gestes donnés en réponse seront figés pour les {TOTAL_WEEKS} semaines.</p>
        <div className="fu-wait__act">
          <StatusBadge status="A_REPONDRE" />
          {wait ? (
            <Link to={runPath(wait.runId)} className="btn btn--primary">
              Répondre au relevé
            </Link>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

// --- Courbes -----------------------------------------------------------------------------------------------------

const ADOPTION_LEGEND: LegendItem[] = [
  { kind: 'sessions', label: 'Sessions' },
  { kind: 'users', label: 'Utilisateurs' },
  { kind: 'refband', label: '8 semaines de référence' },
  { kind: 'mep', label: 'MEP (semaine exclue)' },
];

interface Pointing {
  cur: number | null;
  set: (col: number | null, chart?: string) => void;
  active: string;
}

function Adoption({ view, slots, pointing, last }: { view: FollowupView; slots: readonly Slot[]; pointing: Pointing; last: number }) {
  const marks = otherMarks(view, slots);
  const sessions = seriesOf(slots, (w) => w.sessions);
  const users = seriesOf(slots, (w) => w.utilisateurs);
  const ref = view.ecarts?.sessions.ref ?? null;
  const legend = marks.length > 0 ? [...ADOPTION_LEGEND, { kind: 'other' as const, label: 'autre livraison sur la page' }] : ADOPTION_LEGEND;
  const caveat = caveatText(marks);
  return (
    <Panel aria-labelledby="fu-adopt-title">
      <ZoneHeader title="Sessions et utilisateurs" id="fu-adopt-title" unit="par semaine, du lundi au dimanche" />
      <TimeChart
        label={adoptionLabel(view, slots)}
        slots={slots}
        series={[
          { key: 'sessions', tone: 'a', values: sessions },
          { key: 'users', tone: 'b', values: users },
        ]}
        refMean={ref}
        refText={ref === null ? null : `moyenne de référence ${fmtNum(ref)}`}
        others={marks}
        mepText={`MEP ${dayLabelShort(view.version.mep)}`}
        legend={legend}
        legendAlways
        height={240}
        tickUnit={null}
        cur={pointing.cur}
        onCursor={(col) => pointing.set(col, 'adopt')}
      />
      <Readout slots={slots} cur={pointing.cur} last={last} live={pointing.active === 'adopt'} />
      {caveat ? <p className="fu-caveat">{caveat}</p> : null}
      <ChartTable
        slots={slots}
        caption="Sessions, utilisateurs et part d’écran par semaine"
        columns={[
          { head: 'Sessions', cell: (w) => fmtNum(w.sessions) },
          { head: 'Utilisateurs', cell: (w) => (w.utilisateurs === null ? 'masqué' : fmtNum(w.utilisateurs)) },
          { head: 'Part', cell: (w) => shareText(w.part) },
        ]}
      />
    </Panel>
  );
}

/** « 4 nov. » : le jour de MEP dans l'étiquette du graphe. */
function dayLabelShort(iso: string): string {
  return dayLabelLong(iso).replace(/^\S+\s/u, '');
}

function Share({ view, slots, pointing, last }: { view: FollowupView; slots: readonly Slot[]; pointing: Pointing; last: number }) {
  const ref = view.ecarts?.part.ref ?? null;
  return (
    <Panel aria-labelledby="fu-share-title">
      <ZoneHeader title="Part d’écran" id="fu-share-title" unit="sessions de l’appli qui touchent la page" />
      <TimeChart
        label={shareLabel(view)}
        slots={slots}
        series={[{ key: 'part', tone: 'a', values: seriesOf(slots, (w) => w.part) }]}
        refMean={ref}
        refText={ref === null ? null : `moyenne de référence ${shareText(ref)}`}
        others={[]}
        mepText={`MEP ${dayLabelShort(view.version.mep)}`}
        legend={[{ kind: 'refband', label: '8 semaines de référence' }]}
        legendAlways={false}
        height={260}
        tickUnit="%"
        cur={pointing.cur}
        onCursor={(col) => pointing.set(col, 'part')}
      />
      <Readout slots={slots} cur={pointing.cur} last={last} live={pointing.active === 'part'} />
      <ChartTable slots={slots} caption="Part d’écran par semaine" columns={[{ head: 'Part d’écran', cell: (w) => shareText(w.part) }]} />
    </Panel>
  );
}

// --- Qualité et diffusion ----------------------------------------------------------------------------------------

function QRow({ label, q, unit, decimals, divide = 1, enough }: { label: string; q: Q; unit: string; decimals: number; divide?: number; enough: boolean }) {
  const ref = q.ref === null ? null : q.ref / divide;
  const after = q.apres === null ? null : q.apres / divide;
  const top = Math.max(ref ?? 0, after ?? 0);
  const width = (v: number | null): string => `${top > 0 && v !== null ? (v / top) * 100 : 0}%`;
  const tone = toneLowerBetter(q.pct, enough);
  return (
    <div className="fu-qrow">
      <span className="fu-qrow__label">{label}</span>
      <span className="fu-qrow__value num">{after === null ? '—' : `${fmtNum(after, decimals)}${unit}`}</span>
      <span className="fu-qrow__sub">
        <b className="fu-delta">
          <b data-trend={tone}>{deltaText(q.pct)}</b>
        </b>{' '}
        contre {ref === null ? '—' : `${fmtNum(ref, decimals)}${unit}`} avant (plus bas, c’est mieux)
      </span>
      <div className="fu-qrow__bars">
        <span>référence</span>
        <i className="fu-hbar" style={{ width: width(ref) }} />
        <span>depuis MEP</span>
        <i className="fu-hbar fu-hbar--now" style={{ width: width(after) }} />
      </div>
    </div>
  );
}

function Quality({ view }: { view: FollowupView }) {
  const ecarts = view.ecarts;
  const quality = ecarts?.qualite ?? null;
  const enough = ecarts !== null && ecarts.tendance !== 'none';
  const clients = ecarts?.clients;
  return (
    <FoldPanel title="Qualité et diffusion" id="fu-q-title" unit="moyenne depuis la MEP">
      <div className="fu-qual">
        {quality ? (
          <>
            <QRow label="Vues avec erreur" q={quality.erreurs} unit={' %'} decimals={1} enough={enough} />
            <QRow label="Vues avec frustration" q={quality.frustration} unit={' %'} decimals={1} enough={enough} />
            <QRow label="Chargement, p75" q={quality.chargement} unit={' s'} decimals={2} divide={1000} enough={enough} />
          </>
        ) : (
          <p className="fu-qrow__sub">Pas de mesure de qualité relevée pour l’instant.</p>
        )}
        <div className="fu-qrow">
          <span className="fu-qrow__label">Clients qui touchent la page</span>
          <span className="fu-qrow__value num">{clients?.dernier === null || clients === undefined ? '—' : fmtNum(clients.dernier)}</span>
          <span className="fu-qrow__sub">
            {clients && clients.ref !== null ? `contre ${fmtNum(clients.ref)} par semaine avant ; ` : ''}nombre seul, jamais la liste
          </span>
        </div>
      </div>
    </FoldPanel>
  );
}

// --- Bloc replié ---------------------------------------------------------------------------------------------------

/**
 * Panneau replié par défaut (#131, audit : « replier ») : l'en-tête de zone sert de ligne repliée, son chevron tourne à
 * l'ouverture. `after` reste visible sous le repli (le geste « Clore le suivi » ne se cache pas).
 */
function FoldPanel({ id, title, count, unit, children, after }: { id: string; title: string; count?: number; unit?: string; children: ReactNode; after?: ReactNode }) {
  return (
    <Panel aria-labelledby={id}>
      <details className="fu-fold">
        <summary className="zone-head fu-fold__sum">
          <h2 className="zone-head__title" id={id}>
            {title}
          </h2>
          {count !== undefined || unit ? (
            <span className="zone-head__count">
              {count !== undefined ? <b className="num">{count}</b> : null}
              {unit ? <span className="zone-head__unit">{unit}</span> : null}
            </span>
          ) : null}
        </summary>
        {children}
      </details>
      {after}
    </Panel>
  );
}

// --- Gestes ------------------------------------------------------------------------------------------------------

function Gestures({ slots, rows, pointing }: { slots: readonly Slot[]; rows: GestureRow[]; pointing: Pointing }) {
  if (rows.length === 0) return null;
  const max = maxOf(...rows.map((r) => r.values));
  const specCount = rows.filter((r) => r.spec).length;
  return (
    <FoldPanel
      title="Gestes semaine par semaine"
      id="fu-heat-title"
      count={rows.length}
      unit={`${rows.length > 1 ? 'gestes suivis' : 'geste suivi'}${specCount > 0 ? `, dont ${specCount} de la spec` : ''}`}
    >
      <Heat rows={rows} slots={slots} max={max} label={heatLabel(rows, slots)} cur={pointing.cur} onCursor={(col) => pointing.set(col)} />
      <p className="fu-caveat fu-caveat--scale">
        <HeatScale max={max} />
        <span>Sessions qui font le geste, par semaine. Rayé : semaine pas encore relevée.</span>
      </p>
      <HeatTable rows={rows} slots={slots} />
    </FoldPanel>
  );
}

function HeatTable({ rows, slots }: { rows: readonly GestureRow[]; slots: readonly Slot[] }) {
  const weeks = slots.filter((slot) => slot.week);
  return (
    <details className="fu-table">
      <summary>Voir les chiffres</summary>
      <div className="fu-scroll" tabIndex={0} role="region" aria-label="Sessions par geste et par semaine">
        <table>
          <caption className="visually-hidden">Sessions par geste et par semaine</caption>
          <thead>
            <tr>
              <th scope="col">Geste</th>
              {weeks.map((slot) => (
                <th scope="col" key={slot.col}>
                  {slot.kind === 'ref' ? dayLabelShort(slot.debut) : `S${slot.k}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.nom}>
                <th scope="row">{row.nom}</th>
                {weeks.map((slot) => (
                  <td key={slot.col}>{fmtNum(row.values[slot.col])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function GestureList({ rows, enough }: { rows: GestureRow[]; enough: boolean }) {
  if (rows.length === 0) return null;
  return (
    <Panel aria-labelledby="fu-gest-title">
      <ZoneHeader title="Gestes avant et après" id="fu-gest-title" unit="moyenne par semaine" />
      <div className="fu-gest">
        <div className="fu-gest__row fu-gest__row--head" aria-hidden="true">
          <span>Geste</span>
          <span>20 semaines</span>
          <span>Avant et après</span>
          <span className="fu-gest__right">Écart</span>
        </div>
        {rows.map((row) => {
          const gap = row.gap;
          const before = gap?.ref ?? 0;
          const after = gap?.apres ?? 0;
          const peak = Math.max(before, after, 1);
          const tone: Trend = gap ? (gap.nouveau ? 'good' : toneOfPct(gap.pct, enough)) : 'none';
          return (
            <div className="fu-gest__row" key={row.nom}>
              <span className="fu-gest__name">
                {row.nom}
                {row.spec ? <span className="fu-spec">spec</span> : null}
              </span>
              <span className="fu-gest__mini">
                <Spark values={row.values.filter((_, i) => i !== 8)} width={200} height={34} stretch />
              </span>
              {gap ? (
                <span className="fu-gest__pair">
                  <span>référence</span>
                  <i className="fu-hbar" style={{ width: `${(before / peak) * 100}%` }} />
                  <b className="num">{fmtNum(before)}</b>
                  <span>depuis MEP</span>
                  <i className="fu-hbar fu-hbar--now" style={{ width: `${(after / peak) * 100}%` }} />
                  <b className="num">{fmtNum(after)}</b>
                </span>
              ) : (
                <span className="fu-gest__pair fu-gest__pair--none">pas encore de moyenne</span>
              )}
              <span className="fu-gest__delta" data-trend={tone}>
                {gap ? (gap.nouveau ? 'nouveau' : deltaText(gap.pct)) : '—'}
                <small>sessions / sem.</small>
              </span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

// --- Périmètre et clôture ----------------------------------------------------------------------------------------

type ClosePhase = 'idle' | 'confirm' | 'sending';

function CloseBlock({ subjectId, view, reload }: { subjectId: string; view: FollowupView; reload: () => void }) {
  const [phase, setPhase] = useState<ClosePhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [launched, setLaunched] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const running = view.closing !== null && view.closing.status === 'EN_COURS';

  useEffect(() => {
    if (phase !== 'confirm') return undefined;
    const timer = setTimeout(() => setPhase('idle'), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  if (running && view.closing) {
    return (
      <div className="fu-close">
        <p className="fu-close__run" role="status">
          <Spinner className="icon spinner" />
          <span>
            Bilan en cours{view.clotureDemandeeLe ? `, demandé ${formatAgo(view.clotureDemandeeLe)}` : ''} ·{' '}
            <Link to={runPath(view.closing.runId)}>voir le run</Link>
          </span>
        </p>
      </div>
    );
  }
  if (launched !== null) {
    return (
      <div className="fu-close">
        <p className="fu-close__run" role="status">
          Clôture lancée : le dernier relevé rend le bilan. <Link to={runPath(launched)}>Voir le run</Link>
        </p>
      </div>
    );
  }

  const press = (): void => {
    if (phase === 'idle') {
      setError(null);
      setPhase('confirm');
      return;
    }
    if (phase !== 'confirm') return;
    setPhase('sending');
    closeFollowup(subjectId, view.version.id)
      .then(({ runId }) => {
        setLaunched(runId);
        reload();
      })
      .catch((err: unknown) => {
        setError(err instanceof ApiError || err instanceof Error ? err.message : String(err));
        setPhase('idle');
        button.current?.focus();
      });
  };
  const sending = phase === 'sending';
  return (
    <div className="fu-close">
      <button
        ref={button}
        type="button"
        className={`btn ${phase === 'confirm' ? 'btn--danger ' : ''}stopbtn fu-close__btn`}
        data-phase={phase}
        data-armed={phase === 'confirm' ? '' : undefined}
        aria-disabled={sending ? 'true' : undefined}
        aria-busy={sending ? 'true' : undefined}
        onClick={(event) => {
          if (event.detail > 1) return;
          press();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && phase === 'confirm') {
            event.stopPropagation();
            setPhase('idle');
          } else if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
          }
        }}
      >
        {sending ? <Spinner /> : <StopIcon />}
        {sending ? 'Lancement du relevé…' : phase === 'confirm' ? 'Confirmer la clôture' : 'Clore le suivi'}
        {phase === 'confirm' ? <span className="stopbtn__timer" aria-hidden="true" /> : null}
      </button>
      <span className="visually-hidden" role="status">
        {phase === 'confirm' ? 'Appuyer encore pour confirmer la clôture, ou Échap pour annuler.' : ''}
      </span>
      <p>Lance un dernier relevé qui rend le bilan maintenant ; le sujet reste actif.</p>
      {view.clotureDemandeeLe !== null && view.closing === null ? (
        <p className="fu-close__note">
          Clôture demandée {formatAgo(view.clotureDemandeeLe)}, sans bilan rendu pour l’instant : relancer la clôture ci-dessus.
        </p>
      ) : null}
      {error ? (
        <p className="fu-close__err" role="alert">
          <StatusGlyph status="TIMEOUT" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Scope({ subjectId, view, reload }: { subjectId: string; view: FollowupView; reload: () => void }) {
  const scope = view.perimetre;
  const specGestures = scope?.gestes ?? [];
  const lastRun = view.runs[view.runs.length - 1] ?? null;
  return (
    <FoldPanel
      title="Périmètre suivi"
      id="fu-scope-title"
      unit="figé au premier relevé"
      after={view.etat === 'ouvert' ? <CloseBlock key={view.version.id} subjectId={subjectId} view={view} reload={reload} /> : null}
    >
      <div className="fu-scope">
        <dl>
          <dt>Pages</dt>
          <dd>
            {scope && scope.pages.length > 0
              ? scope.pages.map((page) => (
                  <code key={page} className="fu-scope__page">
                    {page}
                  </code>
                ))
              : '—'}
          </dd>
          <dt>Gestes de la spec</dt>
          <dd>{specGestures.length > 0 ? specGestures.join(', ') : 'aucun'}</dd>
          {scope && (scope.source ?? '').trim() !== '' ? (
            <>
              <dt>Tiré de</dt>
              <dd>{scope.source}</dd>
            </>
          ) : null}
          <dt>Relevés</dt>
          <dd>
            {plural(view.runs.length, 'run', 'runs')}
            {lastRun ? (
              <>
                {' '}
                · le dernier, <Link to={runPath(lastRun)}>{view.dernierReleve ? formatDate(view.dernierReleve) : 'voir le run'}</Link>
              </>
            ) : null}
          </dd>
        </dl>
      </div>
    </FoldPanel>
  );
}

// --- Écran -------------------------------------------------------------------------------------------------------

function Livraison({ subjectId, view, reload }: { subjectId: string; view: FollowupView; reload: () => void }) {
  const slots = buildSlots(view);
  const rows = gestureRows(view, slots);
  const [cur, setCur] = useState<number | null>(null);
  const [active, setActive] = useState('adopt');
  const pointing: Pointing = {
    cur,
    active,
    set: (col, chart) => {
      setCur(col);
      if (chart) setActive(chart);
    },
  };
  const last = lastPost(slots)?.k ?? 0;
  if (view.etat === 'attente') return <Waiting view={view} />;
  const enough = view.ecarts !== null && view.ecarts.tendance !== 'none';
  return (
    <>
      <Bilan view={view} />
      <Hero view={view} slots={slots} />
      <Adoption view={view} slots={slots} pointing={pointing} last={last} />
      <Share view={view} slots={slots} pointing={pointing} last={last} />
      <Quality view={view} />
      <Gestures slots={slots} rows={rows} pointing={pointing} />
      <GestureList rows={rows} enough={enough} />
      <Scope subjectId={subjectId} view={view} reload={reload} />
    </>
  );
}

function Selector({ subjectId, views, current }: { subjectId: string; views: FollowupView[]; current: FollowupView }) {
  if (views.length < 2) {
    return (
      <p className="fu-single">
        <b>{current.version.nom}</b>
        <small>{selectorWord(current, buildSlots(current))}</small>
      </p>
    );
  }
  return (
    <div className="seg" role="group" aria-label="Livraison suivie">
      {views.map((view) => (
        <button
          key={view.version.id}
          type="button"
          className="seg__item"
          aria-pressed={view.version.id === current.version.id}
          onClick={() => replaceRoute(subjectFollowupPath(subjectId, view.version.id))}
        >
          {view.version.nom}
          <small>{selectorWord(view, buildSlots(view))}</small>
        </button>
      ))}
    </div>
  );
}

function Skeleton() {
  return (
    <>
      <Panel raised>
        <div className="fu-hero">
          <div className="fu-verdict">
            <SkeletonBlock width="14ch" height="44px" />
            <p className="fu-verdict__ref">
              <SkeletonLine width="90%" />
            </p>
            <p className="fu-phrase fu-phrase--plain">
              <SkeletonLine width="70%" />
            </p>
          </div>
          <div className="fu-figs">
            {[0, 1, 2].map((i) => (
              <div className="fu-fig" key={i}>
                <SkeletonLine width="8ch" />
                <SkeletonBlock width="6ch" height="34px" />
                <SkeletonLine width="80%" />
              </div>
            ))}
          </div>
        </div>
      </Panel>
      <Panel>
        <header className="zone-head">
          <h2 className="zone-head__title">Sessions et utilisateurs</h2>
        </header>
        <SkeletonBlock width="100%" height="240px" />
      </Panel>
    </>
  );
}

/** `/sujets/:id/suivi` (#159) : suivi post-livraison, une livraison à la fois. */
export function FollowupScreen({ id, version }: { id: string; version: string | null }) {
  const { data, error, loading, reload } = useFollowup(id);
  const missing = error instanceof ApiError && error.status === 404;
  const screenError = useScreenError(missing ? null : error, 'Le suivi n’a pas pu être lu.');
  const link = useLinkState();
  const current = data ? pickLivraison(data.livraisons, version) : null;
  return (
    <main className="page fu-page">
      {missing ? (
        <>
          <ErrorBanner title="Sujet introuvable." detail={id} />
          <p className="state">
            <Link to={subjectsPath()}>Voir les sujets</Link>
          </p>
        </>
      ) : null}
      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}
      <SkeletonZone waiting={isWaiting(loading, data, error, link)} label="du suivi" skeleton={<Skeleton />} innerClassName="fu">
        {data && !missing ? (
          <>
            <nav aria-label="Fil d’Ariane">
              <ol className="crumbs fu-crumb">
                <li>
                  <Link to={subjectPath(id)}>
                    <ChevronLeftIcon />
                    {data.title}
                  </Link>
                </li>
                <li aria-current="page">/ Suivi post-livraison</li>
              </ol>
            </nav>
            <div className="fu-titlebar">
              <h1 ref={screenTitleRef} tabIndex={-1}>
                Suivi post-livraison
              </h1>
              {current ? <Selector subjectId={id} views={data.livraisons} current={current} /> : null}
            </div>
            {data.unreadable ? (
              <div className="formalert" data-status="warn" role="status">
                <strong className="formalert__title">
                  <StatusGlyph status="TIMEOUT" />
                  Le fichier de suivi est illisible
                </strong>
                <p>Aucun suivi ne peut s’afficher tant que <span className="mono">suivi.json</span> n’est pas réparé.</p>
              </div>
            ) : null}
            {data.warnings.length > 0 ? (
              <div className="formalert" data-status="warn" role="status">
                <strong className="formalert__title">
                  <StatusGlyph status="TIMEOUT" />
                  {plural(data.warnings.length, 'point à vérifier', 'points à vérifier')} sur le suivi
                </strong>
                <ul>
                  {data.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {current ? (
              <Livraison key={current.version.id} subjectId={id} view={current} reload={reload} />
            ) : data.unreadable ? null : (
              <Panel aria-labelledby="fu-none-title">
                <ZoneHeader title="Aucun suivi" id="fu-none-title" />
                <p className="fu-none">
                  Ce sujet n’a aucun suivi post-livraison : le relevé n’a encore rien ouvert. <Link to={subjectPath(id)}>Revenir à la fiche du sujet</Link>
                </p>
              </Panel>
            )}
          </>
        ) : null}
      </SkeletonZone>
    </main>
  );
}
