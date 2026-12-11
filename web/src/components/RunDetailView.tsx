import { Suspense, lazy, useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import { ApiError } from '../api.ts';
import type { RunDetail } from '../api.ts';
import { useLinkState, useReadControl, useRun, useStopControl } from '../hooks.ts';
import type { ReadControl } from '../hooks.ts';
import { useLiveSteps } from '../liveSteps.ts';
import type { LiveState } from '../liveSteps.ts';
import { errorCount, feedOf } from '../runDetailModel.ts';
import { useNow } from '../homeData.ts';
import { digestSteps, readReport } from '../runLive.ts';
import { outputGroupsOf } from '../runOutputsModel.ts';
import type { StepsDigest } from '../runLive.ts';
import { ChainList } from './Chain.tsx';
import { useScreenError } from '../healthState.ts';
import { isWaiting } from '../skeletonGate.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { LiveBar, LiveBody } from './LivePanel.tsx';
import { RunSwitch } from './RunSwitch.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { RunSkeleton } from './skeletons/RunSkeletons.tsx';
import { NextActions } from './NextActions.tsx';
import { RunPiecesPanel } from './PiecesPanel.tsx';
import { Proposals } from './Proposals.tsx';
import { QuestionsPanel } from './QuestionsPanel.tsx';
import { Declenchements } from './Declenchements.tsx';
import { RunReleves } from './FollowupCard.tsx';
import { RunFiche } from './RunFiche.tsx';
import { RunFinale } from './RunFinale.tsx';
import { TargetPanel } from './SendQuestions.tsx';
import { RunOutputs } from './OutputRow.tsx';
import { RunTech, useTechFold } from './RunTech.tsx';
import type { TechFold } from './RunTech.tsx';
import { AutoTrace } from './AutonomyBits.tsx';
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
      <Markdown source={source} foldCode />
    </Suspense>
  );
}

interface DoneProps {
  run: RunDetail;
  reload: () => void;
  read: ReadControl;
  live: LiveState;
  digest: StepsDigest;
  stepsActive: boolean;
  errors: number;
  fold: TechFold;
  crTitle: RefObject<HTMLHeadingElement | null>;
}

/**
 * Run terminé (#131, decisions.md) : `1fr / 400px`. Colonne principale : ce qui attend une décision (questions,
 * révision, pièces, propositions), la barre de gestes collante, le compte rendu, les départs et relevés, les suites, puis
 * les détails techniques repliés. Colonne latérale : la fiche réduite, puis les fichiers produits, visibles en haut
 * d'écran même sur un long CR.
 */
function DoneBody({ run, reload, read, live, digest, stepsActive, errors, fold, crTitle }: DoneProps) {
  // `#continuer` (lien « Continuer… » de la frise d'un sujet, #39) : la zone Continuer s'ouvre d'emblée (prop de NextActions).
  const continueZone = useRef<HTMLDivElement>(null);
  const wantsContinue = location.hash === '#continuer';
  useEffect(() => {
    if (wantsContinue) continueZone.current?.scrollIntoView({ block: 'center' });
  }, [run.id, wantsContinue]);
  const report = run.report;
  const head = report ? readReport(report.body) : null;
  // Questions ou propositions selon le statut (decisions.md) : un A_REPONDRE ouvre sur ses questions ; ailleurs (un
  // A_VALIDER qui pose aussi des questions), les propositions passent devant et les questions suivent.
  const questionsFirst = run.status === 'A_REPONDRE';
  const questions = run.questions ? (
    <div className="panel run-ask" id="run-ask" tabIndex={-1}>
      <QuestionsPanel key={run.id} run={run} reload={reload} />
    </div>
  ) : null;
  return (
    <div className="run-grid">
      <div className="run-main">
        {/* Décider d'abord : révision d'une chaîne cible (#30), questions (#29), pièces proposées (#77), propositions. */}
        {run.target ? (
          <div className="panel run-ask">
            <TargetPanel key={`target-${run.id}`} run={run} target={run.target} reload={reload} />
          </div>
        ) : null}
        {questionsFirst ? questions : null}
        {run.pieces ? <RunPiecesPanel key={`pieces-${run.id}`} runId={run.id} pieces={run.pieces} reload={reload} /> : null}
        {/* Propositions d'un A_VALIDER, ou l'autorisation d'une suite autorisée. */}
        <Proposals key={run.id} run={run} reload={reload} />
        {questionsFirst ? null : questions}

        {/* La barre de gestes colle pendant la lecture du CR, et seulement là : elle ne couvre ni les suites ni les détails. */}
        <div className="run-reading">
          <div id="continuer" ref={continueZone} className="run-gestures">
            <NextActions run={run} reload={reload} read={read} defaultComposing={wantsContinue} />
          </div>

          <section className="panel run-report" data-tick="accent" aria-labelledby="cr-title">
            <header className="zone-head">
              <h2 id="cr-title" className="zone-head__title" ref={crTitle} tabIndex={-1}>
                Compte rendu
              </h2>
            </header>
            {report ? (
              <div className="run-report__body">
                <ReportBody source={head?.body ?? report.body} />
              </div>
            ) : (
              <p className="run-empty">Pas de compte rendu pour ce run.</p>
            )}
          </section>
        </div>

        {/* Sonde d'événements (#46) : ce que le worker a lancé, sous le compte rendu. */}
        {run.declenchements && run.declenchements.length > 0 ? <Declenchements items={run.declenchements} /> : null}
        {/* Relevés post-livraison (#159, R209) : ce qu'un run de relevé a enregistré ou écarté. */}
        <RunReleves releves={run.releves} />
        <ChainList id="children-title" title="Suites" items={run.children} />
        <RunTech run={run} live={live} digest={digest} stepsActive={stepsActive} now={Date.now()} errors={errors} fold={fold} />
      </div>
      <aside className="run-side">
        <RunFiche run={run} read={read} />
        {outputGroupsOf(run).length > 0 ? <RunOutputs run={run} /> : null}
      </aside>
    </div>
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
  const link = useLinkState();
  const fold = useTechFold();

  const isLive = run !== null && run.status === 'EN_COURS';
  // Étapes : en direct dès que le run a une place ; à la fin, relues une fois pour les détails s'il y a un transcript.
  const stepsActive = run !== null && run.id === id && (isLive ? !run.queued : run.hasTranscript);
  const live = useLiveSteps(id, stepsActive);
  const now = useNow(1000, isLive);
  const digest = useMemo(() => digestSteps(live.items, live.hidden), [live.items, live.hidden]);
  const feed = useMemo(() => feedOf(digest), [digest]);
  const errors = errorCount(feed);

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
      <RunSwitch currentId={id} />

      <SkeletonZone waiting={isWaiting(loading, run, error, link)} label="du run" skeleton={<RunSkeleton />}>
      {run ? (
        <div className="run-stack">
          {isLive ? <LiveBar key="head-live" run={run} digest={digest} now={now} stop={stop} /> : <RunFinale key="head-done" run={run} />}
          <AutoTrace key="autotrace" actionId={run.actionId} auto={run.facts?.auto ?? null} follow={run.facts?.autoFollowUp ?? null} parentRunId={run.parentRunId ?? null} />
          {/* Zone d'alerte de l'arrêt, toujours montée au même endroit : un échec d'envoi, ou le 409 « déjà terminé »
              qui survit à la barre du run. */}
          <div key="stopalert" className="stopalert" role="alert" data-tone={stop.error ? 'error' : 'info'}>
            {stopMessage ? `${stop.error ? 'Arrêt impossible : ' : ''}${stopMessage}` : null}
          </div>
          {isLive ? (
            <LiveBody key="body-live" run={run} live={live} digest={digest} now={now} feed={feed} errors={errors} fold={fold}>
              <Proposals key={run.id} run={run} reload={reload} />
            </LiveBody>
          ) : (
            <DoneBody
              key="body-done"
              run={run}
              reload={reload}
              read={readControl}
              live={live}
              digest={digest}
              stepsActive={stepsActive}
              errors={errors}
              fold={fold}
              crTitle={crTitle}
            />
          )}
        </div>
      ) : null}
      </SkeletonZone>
    </main>
  );
}
