import { plural } from '../format.ts';
import { SIGN_CELLS, SIGN_STALE_MS, formatChrono, signCells, timeOf } from '../runLive.ts';
import type { StepsDigest } from '../runLive.ts';
import { Gauge, Slot } from './Hud.tsx';
import { FamilyIcon, RunClockIcon, RunCoinIcon, RunListIcon, RunToolIcon } from './RunIcons.tsx';

/** Jauge des étapes : 24 cases, une par étape. */
const STEP_CELLS = 24;

interface RunInstrumentsProps {
  digest: StepsDigest;
  now: number;
}

/**
 * Rangée d'instruments d'un run en direct (DESIGN.md, « Instruments du run ») : étapes, dernier signe, outils appelés,
 * coût. Le coût reste éteint : il n'est connu qu'à la fin du run. Chaque jauge est `aria-hidden` ; sa valeur et son
 * échelle sont écrites à côté.
 */
export function RunInstruments({ digest, now }: RunInstrumentsProps) {
  const signAt = timeOf(digest.lastSignAt);
  const since = Number.isFinite(signAt) ? Math.max(0, now - signAt) : null;
  const stale = since !== null && since > SIGN_STALE_MS;
  return (
    <div className="run-instrs" role="group" aria-label="Instruments du run">
      <section className="panel run-instr" data-tick="accent" aria-labelledby="run-in-steps">
        <h2 className="run-instr__k" id="run-in-steps">
          <RunListIcon />
          Étapes
        </h2>
        <p className="run-instr__v">
          <b className="num">{digest.steps}</b>
          <span>dont {plural(digest.says, 'rapport d’agent', 'rapports d’agent')}</span>
        </p>
        <Gauge total={STEP_CELLS} filled={digest.steps} tone="accent" height={12} />
        <span className="run-instr__s">une case par étape, {STEP_CELLS} au plus</span>
      </section>

      <section className="panel run-instr" data-tick={stale ? 'TIMEOUT' : 'accent'} data-stale={stale ? 'true' : undefined} aria-labelledby="run-in-sign">
        <h2 className="run-instr__k" id="run-in-sign">
          <RunClockIcon />
          Dernier signe
        </h2>
        <p className="run-instr__v">
          <b className="num">{since === null ? '—' : formatChrono(since)}</b>
          <span>{since === null ? 'aucune étape pour l’instant' : stale ? 'aucun signe depuis plus de 5 min' : 'depuis la dernière étape'}</span>
        </p>
        <Gauge total={SIGN_CELLS} filled={since === null ? 0 : signCells(since)} tone={stale ? 'TIMEOUT' : undefined} height={12} />
        <span className="run-instr__s">une case par 30 s, échelle 5 min</span>
      </section>

      <section className="panel run-instr" data-tick="accent" aria-labelledby="run-in-tools">
        <h2 className="run-instr__k" id="run-in-tools">
          <RunToolIcon />
          Outils appelés
          <b className="run-instr__n num">{digest.tools}</b>
        </h2>
        {digest.families.length > 0 ? (
          <ul className="run-instr__items">
            {digest.families.map(({ family, count }) => (
              <li key={family.key} className="run-instr__item">
                <Slot size={26}>
                  <FamilyIcon family={family.key} />
                </Slot>
                <span className="run-instr__nm">{family.label}</span>
                <span className="run-instr__qty num">×{count}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="run-instr__s">aucun appel pour l’instant</p>
        )}
      </section>

      <section className="panel run-instr" data-off="true" aria-labelledby="run-in-cost">
        <h2 className="run-instr__k" id="run-in-cost">
          <RunCoinIcon />
          Coût
        </h2>
        <p className="run-instr__v">
          <b className="num">—</b>
          <span>connu à la fin du run</span>
        </p>
      </section>
    </div>
  );
}
