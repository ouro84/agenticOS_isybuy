// Frise « Aujourd'hui » (DESIGN.md) : dans « En cours », sous un filet. De 09:00 (ou plus tôt si un run a commencé
// avant) à maintenant, au moins trois heures, arrondi à la demi-heure. Une case de 26 px par run (fond `-soft`,
// pictogramme du statut), une tige, une barre de durée en biais, le trait « maintenant » en sarcelle (son heure
// rabattue à gauche au-delà de 82 % de la largeur). Deux repères à moins de 4,5 % passent sur deux hauteurs.
// Graduations au pas de 30 min, 1 h, 2 h… selon la durée, 11 au plus (`timelineTicks`), une sur deux ≤ 820 px
// (home.css). Seul graphe temporel de l'accueil : il porte le
// quadrillage. Le graphe a `role="img"` et un libellé ; chaque repère a son texte masqué.
import type { CSSProperties } from 'react';
import type { RunSummary } from '../api.ts';
import { statusLabel } from '../format.ts';
import { hm, localMidnight, startOf, timelineTicks } from '../homeData.ts';
import { StatusGlyph } from './StatusGlyph.tsx';

const HALF_HOUR_MS = 1_800_000;
const HOUR_MS = 3_600_000;
const MIN_SPAN_MS = 3 * HOUR_MS;
/** Écart sous lequel deux repères voisins s'alternent sur deux hauteurs (en % de la largeur). */
const CLOSE_PCT = 4.5;
/** Au-delà, l'heure du trait « maintenant » passe à sa gauche. */
const FLIP_PCT = 82;

const pct = (t: number, a: number, b: number): number => Math.max(0, Math.min(100, ((t - a) / (b - a)) * 100));

export function HomeToday({ runs, now }: { runs: RunSummary[]; now: number }) {
  const midnight = localMidnight(now);
  const today = runs.filter((run) => startOf(run) >= midnight && startOf(run) <= now).sort((a, b) => startOf(a) - startOf(b));
  const nine = midnight + 9 * HOUR_MS;
  const first = today[0] ? startOf(today[0]) : nine;
  const start = Math.min(nine, Math.floor(first / HALF_HOUR_MS) * HALF_HOUR_MS);
  const end = Math.max(start + MIN_SPAN_MS, Math.ceil((now + 20 * 60_000) / HALF_HOUR_MS) * HALF_HOUR_MS);

  // Deux hauteurs : chaque repère prend la première rangée libre (dernier repère à plus de 4,5 %), sinon la moins chargée.
  const lastX = [-99, -99];
  const marks = today.map((run) => {
    const begin = startOf(run);
    const finish = run.status === 'EN_COURS' ? now : run.endedAt ? Date.parse(run.endedAt) : begin + (run.durationMs ?? 0);
    const x = pct(begin, start, end);
    const w = Math.max(0.5, pct(finish, start, end) - x);
    const free = lastX.findIndex((at) => x - at >= CLOSE_PCT);
    const row = free >= 0 ? free : lastX[0] <= lastX[1] ? 0 : 1;
    lastX[row] = x;
    return { run, x, w, row };
  });

  const ticks = timelineTicks(start, end, midnight);
  const nowX = pct(now, start, end);
  const queued = (run: RunSummary): boolean => run.status === 'EN_COURS' && run.queued;

  return (
    <section className="today" aria-labelledby="home-today-title">
      <header className="today__head">
        <h3 className="today__title" id="home-today-title">
          Aujourd’hui
        </h3>
        <span className="today__count">
          <span className="num">{today.length}</span> run{today.length > 1 ? 's' : ''} depuis <span className="num">{hm(start)}</span>
        </span>
      </header>
      <div className="timeline" role="img" aria-label={`Frise des runs du jour : ${today.length} run${today.length > 1 ? 's' : ''} depuis ${hm(start)}`}>
        <ul className="timeline__marks">
          {marks.map(({ run, x, w, row: line }) => (
            <li
              key={run.id}
              className="timeline__mark"
              data-status={run.status}
              data-queued={queued(run) ? 'true' : undefined}
              data-row={line}
              style={{ '--x': `${x}%`, '--w': `${w}%` } as CSSProperties}
            >
              <span className="timeline__pin">
                <StatusGlyph status={run.status} queued={queued(run)} />
              </span>
              <span className="timeline__bar" />
              <span className="visually-hidden">
                {run.label}, {statusLabel(run.status)}, {hm(startOf(run))}
              </span>
            </li>
          ))}
        </ul>
        <span className="timeline__now" data-flip={nowX > FLIP_PCT ? 'true' : undefined} style={{ '--x': `${nowX}%` } as CSSProperties}>
          <b className="num">{hm(now)}</b>
        </span>
        <div className="timeline__axis" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="timeline__tick num" style={{ '--x': `${pct(t, start, end)}%` } as CSSProperties}>
              {hm(t)}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
