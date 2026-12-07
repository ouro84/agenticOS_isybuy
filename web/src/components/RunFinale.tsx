import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { RunDetail } from '../api.ts';
import { causeEchoesStatus, formatCost, formatDate, formatDuration, statusLabel } from '../format.ts';
import { IZY_STATE_LABELS, IzyFigure } from '../izy/IzyFigure.tsx';
import { finishEvent } from '../izy/state.ts';
import { screenTitleRef } from '../routes.ts';
import { decisionStamp, pendingProposals, stampLabel } from '../runDetailModel.ts';
import { formatHm, timeOf } from '../runLive.ts';
import { focusZone } from './NextActions.tsx';
import { RunArrowIcon, RunLockIcon } from './RunIcons.tsx';
import { izyStateForRun, useRunLine } from './RunIzy.tsx';
import { SaidText } from '../izy/SaidText.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Runs dont le tampon a déjà été posé pendant cette session : le verdict se pose une fois. */
const stamped = new Set<string>();

/** Geste « tampon » (DESIGN.md, Motion) : échelle 1,8 → 1, incliné de -3°, 450 ms. */
const STAMP = { duration: 0.45, ease: [0.2, 0.9, 0.3, 1.3] } as const;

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
 * Bandeau de fin (DESIGN.md, « Fin de run et bilan », épuré au #131) : iZy dans l'état du statut, « Run terminé », le
 * tampon posé une fois, le libellé du run, la réplique d'iZy, la cause et le rejeu « PANNE de 11:05 → OK à 11:09 ». Une
 * décision déjà prise sur un run À valider ou À répondre remplace le tampon (« Validé le 4 déc. »). Des permissions
 * refusées pendant le run tiennent en une ligne, avec « Autoriser et continuer » quand des propositions attendent. Le
 * fournisseur n'y figure plus. Le titre de l'écran (h1) est le libellé du run.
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
  const decided = decisionStamp(run);
  const tone = decided?.tone ?? run.status;
  const denials = Array.isArray(run.permissionDenials) ? run.permissionDenials.length : 0;
  const authorizable = pendingProposals(run) > 0;

  const stampBox = (
    <span className="run-finale__stamp" data-status={tone}>
      <StatusGlyph status={tone} />
      {decided ? stampLabel(decided) : statusLabel(run.status)}
    </span>
  );

  return (
    <section className="panel panel--raised run-finale" data-tick={tone} data-status={tone} aria-labelledby="run-title">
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
          {ended ? (
            <>
              {' '}
              · {run.cloud ? 'rapatrié' : 'fini'} <span className="num">{formatDate(ended)}</span>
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
      {denials > 0 ? (
        <p className="run-finale__denials">
          <RunLockIcon />
          <span>
            {denials > 1 ? `${denials} permissions refusées` : '1 permission refusée'} pendant le run
            {authorizable ? ' : les propositions disent quoi accorder.' : ' : le détail est dans les étapes du run.'}
          </span>
          {authorizable ? (
            <button type="button" className="btn btn--sm" onClick={() => focusZone('proposals-title')}>
              Autoriser et continuer
            </button>
          ) : null}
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
