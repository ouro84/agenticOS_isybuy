// Jauges du jour et de la semaine (#42, D210 à D215), variante B : gros chiffre du jour, semaine à côté, tendance, et sept
// barres des derniers jours (biais de -18°, aujourd'hui en sarcelle). Aucun trait « d'habitude » sur les barres (D215) :
// la référence est dans la ligne de tendance. Coût et temps en encre neutre (D211). Chaque graphe est une image lue :
// `aria-label` donne les sept valeurs et l'habitude.

import { useId } from 'react';
import type { ReactNode } from 'react';
import type { QualityReport } from '../qualityApi.ts';
import { barScale, formatDuration, formatRate, formatUsd, okRateBars } from '../qualityModel.ts';
import { plural } from '../format.ts';
import { ClockIcon, CoinIcon, WatchIcon } from './QualityIcons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { TrendLine } from './QualityTrend.tsx';

type Bar = QualityReport['bars'][number];

/** `YYYY-MM-DD` du serveur (jour local) en date locale ; null si la forme est inattendue. */
function parseDay(date: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

const weekdayLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric' });
const weekdayShort = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const rangeFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const dayOnly = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' });

const longDay = (date: string): string => {
  const d = parseDay(date);
  return d ? weekdayLong.format(d) : date;
};
const shortDay = (date: string): string => {
  const d = parseDay(date);
  return d ? weekdayShort.format(d) : date;
};

/** « ven. 27 nov. · semaine du lun. 23 au dim. 29 » */
export function periodCaption(report: Pick<QualityReport, 'today' | 'week'>): string {
  const today = parseDay(report.today.date);
  const from = parseDay(report.week.from);
  const to = parseDay(report.week.to);
  if (!today || !from || !to) return '';
  return `${rangeFormat.format(today)} · semaine du ${dayOnly.format(from)} au ${dayOnly.format(to)}`;
}

interface SparkProps {
  bars: readonly Bar[];
  /** Hauteur relative (0 à 1) de chaque jour ; null : jour sans valeur, trait plat. */
  heights: ReadonlyArray<number | null>;
  /** Part de pannes en pied de barre (« Runs OK » seulement). */
  bad?: ReadonlyArray<number>;
  label: string;
  titles: readonly string[];
}

function Spark({ bars, heights, bad, label, titles }: SparkProps) {
  const last = bars.length - 1;
  return (
    <>
      <div className="qspark" role="img" aria-label={label}>
        {bars.map((bar, i) => {
          const h = heights[i] ?? null;
          return (
            <i
              key={bar.date}
              style={{ ['--h' as string]: (h ?? 0).toFixed(3), ['--bad' as string]: (bad?.[i] ?? 0).toFixed(3) }}
              data-today={i === last ? '' : undefined}
              data-none={h === null ? '' : undefined}
              title={titles[i]}
            />
          );
        })}
      </div>
      <div className="qspark__axis" aria-hidden="true">
        {bars.map((bar, i) => (
          <span key={bar.date} className={i === last ? 'is-today' : undefined}>
            {i === last ? 'auj.' : shortDay(bar.date)}
          </span>
        ))}
      </div>
    </>
  );
}

interface InstrumentProps {
  icon: ReactNode;
  title: string;
  day: ReactNode;
  daySub: string;
  week: ReactNode;
  weekSub: string;
  trend: ReactNode;
  spark: ReactNode;
  note: string;
}

function Instrument({ icon, title, day, daySub, week, weekSub, trend, spark, note }: InstrumentProps) {
  const id = useId();
  return (
    <section className="panel run-instr qins" data-tick="accent" aria-labelledby={id}>
      <h3 className="run-instr__k" id={id}>
        {icon}
        {title}
      </h3>
      <div className="qb">
        <p className="qb__day">
          <b className="num">{day}</b>
          <span>{daySub}</span>
        </p>
        <p className="qb__week">
          <span className="qb__per">Semaine</span>
          <b className="num">{week}</b>
          <span>{weekSub}</span>
        </p>
      </div>
      {trend}
      {spark}
      <span className="run-instr__s">{note}</span>
    </section>
  );
}

const runsLabel = (n: number): string => plural(n, 'run', 'runs');

/** Lecture d'un graphe : « <quoi>, du samedi 21 à aujourd’hui : v1, v2, … ; d’habitude <h> ». */
function sparkLabel(what: string, bars: readonly Bar[], values: readonly string[], habit: string): string {
  const first = bars[0];
  const from = first ? `, du ${longDay(first.date)} à aujourd’hui` : '';
  return `${what}${from} : ${values.join(', ')} ; d’habitude ${habit}`;
}

export interface QualityGaugesProps {
  report: QualityReport;
}

export function QualityGauges({ report }: QualityGaugesProps) {
  const { today, week, usual, trend } = report;
  const bars = report.bars.slice(-7);
  const dayName = (i: number): string => (bars[i] ? longDay(bars[i].date) : '');

  // Runs OK : hauteur = taux OK du jour, pied rouge = part de pannes ; trait plat sans run.
  const okRates = okRateBars(bars);
  const okHeights = okRates.map((rate) => (rate === null ? null : Math.min(1, Math.max(0, rate / 100))));
  const okBad = bars.map((b) => (b.runs.total === 0 ? 0 : b.runs.failed / b.runs.total));

  const cost = barScale(bars, 'costUsd');
  const costHeights = bars.map((b, i) => (b.costUsd === 0 ? null : (cost.ratios[i] ?? 0)));
  const machine = barScale(bars, 'machineMs');
  const machineHeights = bars.map((b, i) => (b.machineMs === 0 ? null : (machine.ratios[i] ?? 0)));
  const medianMax = bars.reduce((m, b) => Math.max(m, b.decisionMedianMs ?? 0), 0);
  const decHeights = bars.map((b) => (b.decisionMedianMs === null ? null : medianMax === 0 ? 0 : b.decisionMedianMs / medianMax));

  return (
    <section className="qtop" aria-labelledby="quality-top-title">
      <header className="zone-head">
        <h2 className="zone-head__title" id="quality-top-title">
          Aujourd’hui et cette semaine
        </h2>
        <span className="zone-head__count">
          <span className="zone-head__unit">{periodCaption(report)}</span>
        </span>
      </header>
      <div className="run-instrs" role="group" aria-label="Chiffres du jour et de la semaine">
        <Instrument
          icon={<StatusGlyph status="OK" />}
          title="Runs OK"
          day={formatRate(today.okRate)}
          daySub={today.runs.total === 0 ? 'aucun run aujourd’hui' : `aujourd’hui · ${today.runs.ok} OK sur ${today.runs.total}`}
          week={formatRate(week.okRate)}
          weekSub={week.runs.total === 0 ? 'aucun run' : `${week.runs.ok} sur ${week.runs.total}`}
          trend={
            <TrendLine
              trend={trend.okRate}
              unit="pts"
              reference={`7 j : ${formatRate(trend.okRate.recent)} ; d’habitude ${formatRate(usual.okRate)}`}
            />
          }
          spark={
            <Spark
              bars={bars}
              heights={okHeights}
              bad={okBad}
              label={sparkLabel(
                'Part de runs OK par jour',
                bars,
                okRates.map((r) => (r === null ? 'aucun run' : formatRate(r))),
                formatRate(usual.okRate),
              )}
              titles={bars.map((b, i) => `${dayName(i)} · ${b.runs.total === 0 ? 'aucun run' : `${b.runs.ok} OK sur ${b.runs.total}, ${formatRate(b.okRate)}`}`)}
            />
          }
          note="hauteur : part de runs OK du jour ; pied rouge : pannes ; trait plat : aucun run"
        />
        <Instrument
          icon={<CoinIcon />}
          title="Coût"
          day={formatUsd(today.costUsd)}
          daySub={`aujourd’hui · ${runsLabel(today.runs.total)}`}
          week={formatUsd(week.costUsd)}
          weekSub={runsLabel(week.runs.total)}
          trend={
            <TrendLine
              trend={trend.costPerDay}
              unit="usd"
              reference={`7 j : ${formatUsd(trend.costPerDay.recent)} / jour ; d’habitude ${formatUsd(usual.costPerDay)}`}
            />
          }
          spark={
            <Spark
              bars={bars}
              heights={costHeights}
              label={sparkLabel('Coût par jour', bars, bars.map((b) => formatUsd(b.costUsd)), `${formatUsd(usual.costPerDay)} par jour`)}
              titles={bars.map((b, i) => `${dayName(i)} · ${formatUsd(b.costUsd)}`)}
            />
          }
          note="hauteur : coût du jour, le plus haut des 7 jours en pleine hauteur"
        />
        <Instrument
          icon={<WatchIcon />}
          title="Temps machine"
          day={formatDuration(today.machineMs)}
          daySub={`aujourd’hui · ${runsLabel(today.runs.total)}`}
          week={formatDuration(week.machineMs)}
          weekSub={runsLabel(week.runs.total)}
          trend={
            <TrendLine
              trend={trend.machinePerDay}
              unit="ms"
              reference={`7 j : ${formatDuration(trend.machinePerDay.recent)} / jour ; d’habitude ${formatDuration(usual.machinePerDay)}`}
            />
          }
          spark={
            <Spark
              bars={bars}
              heights={machineHeights}
              label={sparkLabel('Temps machine par jour', bars, bars.map((b) => formatDuration(b.machineMs)), `${formatDuration(usual.machinePerDay)} par jour`)}
              titles={bars.map((b, i) => `${dayName(i)} · ${formatDuration(b.machineMs)}`)}
            />
          }
          note="hauteur : somme des durées du jour ; ni bien ni mal, seulement plus ou moins"
        />
        <Instrument
          icon={<ClockIcon />}
          title="Temps de décision"
          day={formatDuration(today.decisionMedianMs)}
          daySub={today.decisions === 0 ? 'aucune décision aujourd’hui' : `médiane · ${plural(today.decisions, 'décision', 'décisions')}`}
          week={formatDuration(week.decisionMedianMs)}
          weekSub={plural(week.decisions, 'décision', 'décisions')}
          trend={
            <TrendLine
              trend={trend.decisionMedian}
              unit="ms"
              reference={`7 j : ${formatDuration(trend.decisionMedian.recent)} ; d’habitude ${formatDuration(usual.decisionMedianMs)}`}
            />
          }
          spark={
            <Spark
              bars={bars}
              heights={decHeights}
              label={sparkLabel(
                'Médiane du temps de décision par jour',
                bars,
                bars.map((b) => (b.decisionMedianMs === null ? 'aucune décision' : formatDuration(b.decisionMedianMs))),
                formatDuration(usual.decisionMedianMs),
              )}
              titles={bars.map((b, i) => `${dayName(i)} · ${b.decisionMedianMs === null ? 'aucune décision' : `médiane ${formatDuration(b.decisionMedianMs)}`}`)}
            />
          }
          note="de la fin du run à votre décision ; trait plat : aucune décision"
        />
      </div>
    </section>
  );
}
