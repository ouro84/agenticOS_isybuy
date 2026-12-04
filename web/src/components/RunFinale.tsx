import { providerLabel } from '../provider.ts';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { RunDetail, RunStatus } from '../api.ts';
import { causeEchoesStatus, formatClock, formatCost, formatDate, formatDuration, statusLabel } from '../format.ts';
import { IZY_STATE_LABELS, IzyFigure } from '../izy/IzyFigure.tsx';
import { finishEvent } from '../izy/state.ts';
import { screenTitleRef } from '../routes.ts';
import { costByModelLines, runModelLabel } from '../modelLabel.ts';
import { formatHm, readReport, timeOf } from '../runLive.ts';
import { Slot } from './Hud.tsx';
import { RunArrowIcon, RunClockIcon, RunCoinIcon, RunLockIcon } from './RunIcons.tsx';
import { izyStateForRun, useRunLine } from './RunIzy.tsx';
import { SaidText } from '../izy/SaidText.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Runs dont le tampon a déjà été posé pendant cette session : le verdict se pose une fois. */
const stamped = new Set<string>();

/** Geste « tampon » (DESIGN.md, Motion) : échelle 1,8 → 1, incliné de -3°, 450 ms. */
const STAMP = { duration: 0.45, ease: [0.2, 0.9, 0.3, 1.3] } as const;

const STATUS_WORDS: ReadonlySet<string> = new Set(['OK', 'PARTIEL', 'PANNE', 'ECHEC', 'A_VALIDER', 'A_REPONDRE', 'EN_COURS', 'TIMEOUT', 'ARRETE', 'INCONNU']);

/** Deux dates ISO du même jour local. */
function sameDay(a: string, b: string): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

/** Variables des répliques de fin (persona.yaml). */
function lineVars(run: RunDetail): Record<string, string | null> {
  return {
    action: run.label,
    statut: run.status,
    statut_libelle: statusLabel(run.status),
    duree: run.durationMs === null ? null : formatDuration(run.durationMs),
    cout: formatCost(run.costUsd),
    cause: run.cause && run.cause.trim() !== '' ? run.cause : null,
    resume: run.resume ?? null,
  };
}

/**
 * Bandeau de fin (DESIGN.md, « Fin de run et bilan ») : iZy dans l'état du statut, « Run terminé », le
 * tampon du statut posé une fois, le libellé du run, la réplique d'iZy, la cause, et le rejeu « PANNE de 11:05 → OK à
 * 11:09 ». Le titre de l'écran (h1) est le libellé du run.
 */
export function RunFinale({ run }: { run: RunDetail }) {
  const [stamp] = useState(() => !stamped.has(run.id));
  useEffect(() => {
    stamped.add(run.id);
  }, [run.id]);
  const state = izyStateForRun(run.status);
  const line = useRunLine(finishEvent(run.status), lineVars(run), `${run.id}:${run.status}`, { actionId: run.actionId, runId: run.id });
  const ended = run.endedAt ?? null;
  const previous = run.replayOfRef ?? null;
  const showCause = run.cause && !causeEchoesStatus(run.cause, run.status);
  const over = run.status === 'ARRETE' ? 'Run arrêté' : 'Run terminé';

  const stampBox = (
    <span className="run-finale__stamp" data-status={run.status}>
      <StatusGlyph status={run.status} />
      {statusLabel(run.status)}
    </span>
  );

  return (
    <section className="panel panel--raised run-finale" data-tick={run.status} data-status={run.status} aria-labelledby="run-title">
      <IzyFigure
        state={state}
        size="var(--run-finale-izy)"
        className="run-finale__izy"
        effect={stamp && run.status === 'OK' ? 'burst' : null}
        effectKey={run.id}
        label={`iZy, ${IZY_STATE_LABELS[state]}`}
      />
      <div className="run-finale__verdict">
        <p className="run-finale__over">{over}</p>
        {stamp ? (
          <motion.span className="run-finale__stampwrap" initial={{ scale: 1.8, rotate: -3, opacity: 0 }} animate={{ scale: 1, rotate: -3, opacity: 1 }} transition={STAMP}>
            {stampBox}
          </motion.span>
        ) : (
          <span className="run-finale__stampwrap">{stampBox}</span>
        )}
      </div>
      <h1 className="run-finale__name" id="run-title" ref={screenTitleRef} tabIndex={-1}>
        {run.label}
        <span className="run-finale__meta">
          {' '}
          · {providerLabel(run.provider)}
          {ended ? (
            <>
              {' '}
              · {run.cloud ? 'rapatrié' : 'fini'} à <span className="num">{formatClock(ended)}</span>
            </>
          ) : null}
        </span>
      </h1>
      {line ? (
        <p className="run-finale__say">
          <b>iZy</b>
          <SaidText text={line} said={run.resume} />
        </p>
      ) : null}
      {showCause ? (
        <p className="run-finale__cause" data-status={run.status}>
          <StatusGlyph status={run.status} />
          <span>
            <span className="run-finale__causek">Cause</span>
            {run.cause}
          </span>
        </p>
      ) : null}
      {previous ? (
        <p className="run-finale__revenge">
          Rejoue un run <StatusBadge status={previous.status} /> de{' '}
          <span className="num">
            {sameDay(previous.createdAt, ended ?? run.createdAt) ? formatHm(timeOf(previous.createdAt)) : formatDate(previous.createdAt)}
          </span>
          <RunArrowIcon className="icon run-finale__arrow" />
          <StatusBadge status={run.status} />
          {ended ? (
            <>
              {' '}
              à <span className="num">{formatHm(timeOf(ended))}</span>
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}

/** Quatre cartes de bilan : verdict de l'agent, durée, coût (modèle), permissions refusées. */
export function RunRewards({ run }: { run: RunDetail }) {
  const head = run.report ? readReport(run.report.body) : null;
  const verdict: RunStatus = head?.verdict && STATUS_WORDS.has(head.verdict) ? head.verdict : run.status;
  const cost = formatCost(run.costUsd);
  // Modèle (#81) : celui relevé dans system/init, sinon celui demandé ; détail par modèle quand des sous-agents en changent.
  const model = runModelLabel(run.model, run.meta);
  const byModel = costByModelLines(run.costByModel);
  const denials = Array.isArray(run.permissionDenials) ? run.permissionDenials.length : 0;
  const started = run.startedAt ?? run.createdAt;
  // Run rapatrié (ADR-0056) : il a tourné de son départ dans le cloud à son dépôt, pas jusqu'à l'import.
  const ended = run.cloud ? run.cloud.depose : run.endedAt;
  return (
    <ul className="run-rewards" aria-label="Bilan du run">
      <li className="panel run-reward" data-tick={verdict}>
        <Slot size={48} status={verdict} />
        <span className="run-reward__k">Verdict de l’agent</span>
        <span className="run-reward__v" data-status={verdict}>
          {statusLabel(verdict)}
        </span>
        <span className="run-reward__s">
          {head && head.points > 0 ? `${head.points} points dans le compte rendu` : run.report ? 'voir le compte rendu' : 'pas de compte rendu'}
        </span>
      </li>
      <li className="panel run-reward" data-tick="accent">
        <Slot size={48}>
          <RunClockIcon />
        </Slot>
        <span className="run-reward__k">Durée</span>
        <span className="run-reward__v num">{formatDuration(run.durationMs)}</span>
        <span className="run-reward__s">
          {run.cloud && ended === null ? (
            'passage sans dépôt, sur claude.ai'
          ) : (
            <>
              de <span className="num">{formatClock(started)}</span> à <span className="num">{formatClock(ended)}</span>
              {run.cloud ? ', sur claude.ai' : null}
            </>
          )}
        </span>
      </li>
      <li className="panel run-reward" data-tick="accent" data-off={cost ? undefined : 'true'}>
        <Slot size={48}>
          <RunCoinIcon />
        </Slot>
        <span className="run-reward__k">Coût</span>
        <span className="run-reward__v num">{cost ?? '—'}</span>
        <span className="run-reward__s">
          {cost ? (byModel.length > 0 ? byModel.join(' · ') : model ? `modèle ${model}` : 'modèle par défaut') : model ? `modèle ${model}, coût non mesuré` : 'non mesuré pour ce run'}
        </span>
      </li>
      <li className="panel run-reward" data-tick={denials > 0 ? 'A_VALIDER' : undefined} data-off={denials > 0 ? undefined : 'true'}>
        <Slot size={48}>
          <RunLockIcon />
        </Slot>
        <span className="run-reward__k">Permissions refusées</span>
        <span className="run-reward__v num">{denials}</span>
        <span className="run-reward__s">{denials > 0 ? (run.authorizable?.ok ? 'à décider dans les propositions' : 'détail dans le compte rendu') : 'rien à autoriser'}</span>
      </li>
    </ul>
  );
}
