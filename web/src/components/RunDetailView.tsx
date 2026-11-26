import { Suspense, lazy, useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import { ApiError, outputUrl } from '../api.ts';
import type { RunDetail } from '../api.ts';
import { formatValue } from '../format.ts';
import { useReadControl, useRun, useStopControl } from '../hooks.ts';
import type { ReadControl } from '../hooks.ts';
import { useLiveSteps } from '../liveSteps.ts';
import type { LiveState } from '../liveSteps.ts';
import { digestSteps, readReport, stepKey, useNow } from '../runLive.ts';
import type { StepsDigest } from '../runLive.ts';
import { ChainList } from './Chain.tsx';
import { useScreenError } from '../healthState.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { LiveBar, LiveBody } from './LivePanel.tsx';
import { RunSwitch } from './RunSwitch.tsx';
import { NextActions } from './NextActions.tsx';
import { Proposals } from './Proposals.tsx';
import { QuestionsPanel } from './QuestionsPanel.tsx';
import { RunFiche } from './RunFiche.tsx';
import { RunFinale, RunRewards } from './RunFinale.tsx';
import { TargetPanel } from './SendQuestions.tsx';
import { RunFileIcon } from './RunIcons.tsx';
import { RunLastAction } from './RunLastAction.tsx';
import { SubjectInherit } from './RunSubject.tsx';
import { SubjectBadge } from './SubjectBadge.tsx';
import { RunRecorderTrack, RunStepsList } from './RunRecorder.tsx';
import { Transcript } from './Transcript.tsx';
import '../run.css';

// Rendu Markdown du CR (react-markdown, remark-gfm : environ 130 Ko) dans son propre morceau, chargé à la demande.
// App.tsx le précharge quand le navigateur est inactif : en pratique il est déjà là quand on ouvre un CR. En attendant,
// le texte brut s'affiche tel quel (aucun HTML interprété), pour ne jamais laisser le CR vide.
const Markdown = lazy(() => import('./Markdown.tsx').then((module) => ({ default: module.Markdown })));

function ReportBody({ source }: { source: string }) {
  return (
    <Suspense
      fallback={
        <div className="prose">
          <p style={{ whiteSpace: 'pre-wrap' }}>{source}</p>
        </div>
      }
    >
      <Markdown source={source} />
    </Suspense>
  );
}

/** Ce qui suit le rapport, en direct comme à la fin : fichiers produits, suites, relances, transcript. */
function RunExtras({ run }: { run: RunDetail }) {
  return (
    <>
      {run.outputs.length > 0 ? (
        <section className="panel run-files" aria-labelledby="outputs-title">
          <header className="zone-head">
            <h2 id="outputs-title" className="zone-head__title">
              Fichiers produits
            </h2>
            <span className="zone-head__count">
              <b className="num">{run.outputs.length}</b>
            </span>
          </header>
          <ul className="run-files__list">
            {run.outputs.map((output) => (
              <li key={output.n}>
                <a className="run-files__link" href={outputUrl(run.id, output.n)} target="_blank" rel="noopener noreferrer">
                  <RunFileIcon />
                  {output.name}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <ChainList id="children-title" title="Suites" items={run.children} />
      <ChainList id="replays-title" title="Relances" items={run.replays} />
      {run.hasTranscript ? (
        <section className="panel run-transcript" aria-label="Transcript">
          <Transcript runId={run.id} />
        </section>
      ) : run.transcriptPurgedAt ? (
        <section className="panel run-transcript" aria-label="Transcript">
          <p className="run-transcript__purged">
            Journal détaillé purgé le {new Date(run.transcriptPurgedAt).toLocaleDateString('fr-FR')} (rétention des runs) ; le compte rendu reste lisible.
          </p>
        </section>
      ) : null}
    </>
  );
}

interface DoneProps {
  run: RunDetail;
  reload: () => void;
  read: ReadControl;
  live: LiveState;
  digest: StepsDigest;
  stepsActive: boolean;
  crTitle: RefObject<HTMLHeadingElement | null>;
}

/**
 * Run terminé (DESIGN.md, Layout > Run) : quatre cartes de bilan, puis `1fr / 400px` : le compte rendu et ses
 * trois gestes, les propositions à valider, le journal du run | la fiche.
 */
function DoneBody({ run, reload, read, live, digest, stepsActive, crTitle }: DoneProps) {
  // `#continuer` (lien « Continuer… » de la frise d'un sujet, #39) : la zone Continuer s'ouvre d'emblée (prop de NextActions).
  const continueZone = useRef<HTMLDivElement>(null);
  const wantsContinue = location.hash === '#continuer';
  useEffect(() => {
    if (wantsContinue) continueZone.current?.scrollIntoView({ block: 'center' });
  }, [run.id, wantsContinue]);
  const report = run.report;
  const head = report ? readReport(report.body) : null;
  const frontmatter = report ? Object.entries(report.frontmatter) : [];
  const stopped = run.status === 'ARRETE' || run.status === 'TIMEOUT';
  const lastStep = digest.last?.step;
  const excludeKey = stopped && lastStep ? stepKey(lastStep) : '';
  return (
    <>
      <RunRewards run={run} />
      <div className="run-grid">
        <div className="run-main">
          <section className="panel run-report" data-tick="accent" aria-labelledby="cr-title">
            <header className="zone-head">
              <h2 id="cr-title" className="zone-head__title" ref={crTitle} tabIndex={-1}>
                Compte rendu
              </h2>
              <span className="zone-head__count">
                {run.subject ? <SubjectBadge attachment={run.subject} /> : null}
                <span className="zone-head__unit mono">{run.actionId}</span>
              </span>
            </header>
            {report ? (
              <>
                {frontmatter.length > 0 ? (
                  <details className="meta">
                    <summary className="meta__summary">
                      Métadonnées
                      <span className="meta__count num">{frontmatter.length}</span>
                    </summary>
                    <dl className="run-kv meta__facts">
                      {frontmatter.map(([key, value]) => (
                        <div className="run-kv__pair" key={key}>
                          <dt>{key}</dt>
                          <dd>{formatValue(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                ) : null}
                <div className="run-report__body">
                  <ReportBody source={head?.body ?? report.body} />
                </div>
              </>
            ) : run.reportError ? (
              <p className="run-empty" role="alert">
                {run.reportError === 'absent'
                  ? 'Rapport introuvable : le fichier cité par le journal n’existe plus.'
                  : 'Rapport hors du dossier du journal, non lu.'}
              </p>
            ) : (
              <p className="run-empty">Pas de compte rendu pour ce run.</p>
            )}
            {/* Run d'une chaîne cible (#30) : les questions qu'il déclare traitées, et « Valider la révision » / « Classer ». */}
            {run.target ? <TargetPanel key={`target-${run.id}`} run={run} target={run.target} reload={reload} /> : null}
            {/* Questions d'un CR A_REPONDRE (#29) : une zone du compte rendu, juste au-dessus de ses gestes. */}
            {run.questions ? <QuestionsPanel key={run.id} run={run} reload={reload} /> : null}
            <div id="continuer" ref={continueZone}>
              <NextActions run={run} reload={reload} defaultComposing={wantsContinue} />
            </div>
            <SubjectInherit attachment={run.subject} />
          </section>

          {/* Un run qui pose des questions n'a pas de propositions : seule reste l'autorisation d'une suite autorisée. */}
          <Proposals key={run.id} run={run} reload={reload} />

          {stepsActive && (live.status !== 'ready' || digest.rows.length > 0) ? (
            <section className="panel run-recpanel" aria-labelledby="run-rec-title">
              <header className="zone-head">
                <h2 className="zone-head__title" id="run-rec-title">
                  Enregistreur
                </h2>
                <span className="zone-head__count">
                  <span className="zone-head__unit">
                    <span className="num">{digest.steps}</span> étapes, un trait par appel d’outil
                  </span>
                </span>
              </header>
              {stopped && digest.last ? (
                <RunLastAction item={digest.last} now={Date.parse(run.endedAt ?? '') || Date.now()} stopped />
              ) : null}
              <RunRecorderTrack
                digest={digest}
                startedAt={run.startedAt ?? run.createdAt}
                endedAt={run.endedAt}
                live={false}
                stopped={run.status === 'ARRETE'}
                now={Date.now()}
              />
              <div className="run-steps__head">
                <h3>{stopped ? 'Étapes précédentes' : 'Étapes'}</h3>
              </div>
              <RunStepsList live={live} digest={digest} excludeKey={excludeKey} startedAt={run.startedAt} runId={run.id} />
            </section>
          ) : null}

          <RunExtras run={run} />
        </div>
        <aside className="run-side">
          <RunFiche run={run} read={read} />
        </aside>
      </div>
    </>
  );
}

export function RunDetailView({ id }: { id: string }) {
  const { data: run, error, loading, reload } = useRun(id);
  const notFound = error instanceof ApiError && error.status === 404;
  const screenError = useScreenError(notFound ? null : error, 'Le run n’a pas pu être lu.');
  const readControl = useReadControl(id, run, error !== null);
  const stop = useStopControl(run, reload);
  const stopMessage = stop.error ?? stop.notice;
  const crTitle = useRef<HTMLHeadingElement>(null);

  const isLive = run !== null && run.status === 'EN_COURS' && !run.legacy;
  // Étapes : en direct dès que le run a une place ; à la fin, relues une fois pour l'enregistreur s'il y a un transcript.
  const stepsActive = run !== null && run.id === id && !run.legacy && (isLive ? !run.queued : run.hasTranscript);
  const live = useLiveSteps(id, stepsActive);
  const now = useNow(1000, isLive);
  const digest = useMemo(() => digestSteps(live.items, live.hidden), [live.items, live.hidden]);

  // La barre du run (et son bouton) disparaît au statut final : si le focus est tombé sur <body>, il va au CR.
  useEffect(() => {
    if (!stop.settled) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body) crTitle.current?.focus();
  }, [stop.settled]);

  return (
    <main className="page run-page">
      {notFound ? <ErrorBanner title="Run introuvable." detail={id} /> : null}
      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}
      {loading && !run ? <p className="state">Chargement du run…</p> : null}
      {run?.legacy ? null : <RunSwitch currentId={id} />}

      {run ? (
        <>
          {isLive ? <LiveBar key="head-live" run={run} digest={digest} now={now} stop={stop} /> : <RunFinale key="head-done" run={run} />}
          {/* Zone d'alerte de l'arrêt, toujours montée au même endroit : un échec d'envoi, ou le 409 « déjà terminé »
              qui survit à la barre du run. */}
          {run.legacy ? null : (
            <div key="stopalert" className="stopalert" role="alert" data-tone={stop.error ? 'error' : 'info'}>
              {stopMessage ? `${stop.error ? 'Arrêt impossible : ' : ''}${stopMessage}` : null}
            </div>
          )}
          {isLive ? (
            <LiveBody key="body-live" run={run} live={live} digest={digest} now={now}>
              <Proposals key={run.id} run={run} reload={reload} />
              <RunExtras run={run} />
            </LiveBody>
          ) : (
            <DoneBody key="body-done" run={run} reload={reload} read={readControl} live={live} digest={digest} stepsActive={stepsActive} crTitle={crTitle} />
          )}
        </>
      ) : null}
    </main>
  );
}
