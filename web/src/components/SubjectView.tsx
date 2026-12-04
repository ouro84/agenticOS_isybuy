import { useState } from 'react';
import { ApiError } from '../api.ts';
import type { SubjectDetail, Timeline } from '../api.ts';
import { isUnread } from '../filters.ts';
import { formatDate, formatWhen, plural } from '../format.ts';
import { useScreenError } from '../healthState.ts';
import { useActions, useLinkState, useSubject } from '../hooks.ts';
import { opensLaunchForm } from '../launchPiecesModel.ts';
import { runPath, screenTitleRef, subjectsPath } from '../routes.ts';
import { notionChipStatus } from '../notionLinkModel.ts';
import { isWaiting } from '../skeletonGate.ts';
import { defaultStep, endText, jiraHref, launchTarget, noteText, offRouteRuns, reminders, stateWord, stepsWithoutAction, stepsWithoutActionText } from '../subjectModel.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { FollowupCardPanel } from './FollowupCard.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { SubjectSkeleton } from './skeletons/DetailSkeletons.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { NotionLink } from './NotionLink.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { SubjectDocuments } from './SubjectDocuments.tsx';
import { Icon, NextPrimary, useActsShared } from './StepActions.tsx';
import type { ActsShared } from './StepActions.tsx';
import { RunLine, StatePlate, StepGlyph, SubjectTimeline, tabIdOf } from './SubjectTimeline.tsx';
import { ChevronLeftIcon, DocIcon, ExternalIcon, TicketIcon } from './SubjectIcons.tsx';
import '../subjects.css';
import '../todo.css';

type Run = SubjectDetail['runs'][number];

const ExtMark = () => (
  <>
    <ExternalIcon className="icon subj-ext-mark" />
    <span className="visually-hidden"> (nouvel onglet)</span>
  </>
);

/** Liens du sujet en plaques : Notion, clés Jira (la première est la principale). Les `documents` de `sujet.yaml` vont au panneau Documents (D115). */
function Chips({ data }: { data: SubjectDetail }) {
  const { subject } = data;
  const bare = !subject.notion && subject.jira.length === 0;
  // Sans Notion ni Jira, mais avec des documents : le panneau Documents les montre, le bandeau n'a rien à dire.
  if (bare && subject.documents.length > 0) return null;
  return (
    <ul className="subj-chips" aria-label="Liens du sujet">
      {subject.notion ? (
        <li>
          <a className="btn btn--sm subj-chiplink" href={subject.notion} target="_blank" rel="noopener noreferrer" data-notion-chip>
            <DocIcon />
            Notion
            {data.notionItem !== undefined ? (
              <span className="td-nstat">
                <span className="visually-hidden">Statut Notion : </span>
                {notionChipStatus(data.notionItem)}
              </span>
            ) : (
              <small>page du sujet</small>
            )}
            <ExtMark />
          </a>
        </li>
      ) : null}
      {subject.jira.map((key, index) => {
        const href = jiraHref(data.jiraBrowseUrl, key);
        const inner = (
          <>
            <TicketIcon />
            <span className="mono">{key}</span>
            {index === 0 && subject.jira.length > 1 ? <small>principale</small> : null}
          </>
        );
        return (
          <li key={key}>
            {href ? (
              <a className="btn btn--sm subj-chiplink" href={href} target="_blank" rel="noopener noreferrer">
                {inner}
                <ExtMark />
              </a>
            ) : (
              <span className="subj-chiplink subj-chiplink--static">{inner}</span>
            )}
          </li>
        );
      })}
      {/* Sujet local : la ligne Notion (NotionLink) parle déjà ; sans elle (aucune action du rôle), la mention reste. */}
      {bare && (!data.notionLink || data.notionLink.kind === 'indisponible') ? <li className="subj-local">sujet local, sans lien</li> : null}
    </ul>
  );
}

/**
 * « Étape suivante » (remplace « Où en est le sujet ») : le bloc `next` du serveur mis en gestes. L'étape principale avec
 * son geste (lancement direct confirmé, formulaire, reprise, marque), les autres étapes et les retours en boutons discrets
 * qui choisissent la station, les rappels (à décider, à valider, CR non lus).
 */
function NextBlock({ data, timeline, pick, reload, shared }: { data: SubjectDetail; timeline: Timeline; pick: (id: string) => void; reload: () => void; shared: ActsShared }) {
  const { subject } = data;
  const { steps, next } = timeline;
  const stepOf = (id: string) => steps.find((candidate) => candidate.id === id);
  const principal = next.principal;
  const principalStep = principal ? stepOf(principal.stepId) : undefined;
  // Action qui déclare contexte_sujet et sujet avec des pièces (groupe pj déjà chargé) : le lancement passe par le formulaire (ADR-0045).
  const { data: actionsData } = useActions();
  const declared = actionsData?.items.find((item) => item.id === principalStep?.action?.id);
  const opensForm = opensLaunchForm(declared?.subjectContext === true, data.documents);
  const waiting = principal?.gesture === 'attendre' && principalStep !== undefined;
  const anchorStep = next.anchor ? stepOf(next.anchor.stepId) : undefined;
  const notes = reminders(steps);
  const unread = data.runs.filter(isUnread).length;
  const others = next.running.filter((id) => id !== principal?.stepId).map(stepOf);
  const anchor =
    anchorStep && next.anchor ? (
      <>
        Après <b>{anchorStep.label}</b>, faite {formatWhen(next.anchor.at)} (repère).
      </>
    ) : null;
  const ruling = principalStep?.ruling?.kind === 'run' ? principalStep.ruling : null;

  const jumps = (
    <>
      {next.secondary.map((item) => (
        <button key={item.stepId} type="button" className="btn btn--quiet" onClick={() => pick(item.stepId)}>
          {item.label}
          <small className="nx__state">{stateWord(item.state)}</small>
        </button>
      ))}
      {next.returns.map((item) => (
        <button key={item.stepId} type="button" className="btn btn--quiet" onClick={() => pick(item.stepId)}>
          <Icon name="loop" />
          Revenir à {item.label}
          <small className="nx__state">{stateWord(item.state)}</small>
        </button>
      ))}
    </>
  );
  const hasJumps = next.secondary.length > 0 || next.returns.length > 0;
  const lines = (
    <>
      {others.map((other) =>
        other ? (
          <li key={other.id}>
            <StatusGlyph status="EN_COURS" />
            <span>En cours : {other.label}</span>
            <button type="button" className="nx__link" onClick={() => pick(other.id)}>
              Voir l’étape
            </button>
          </li>
        ) : null,
      )}
      {notes.map(({ step, runId }) => (
        <li key={step.id}>
          <StatusGlyph status="A_VALIDER" />
          <span>
            {step.label} : {noteText(step.note)}
          </span>
          <Link to={runPath(runId)}>{step.action?.questionsOnly ? 'Ouvrir la révision' : 'Ouvrir le compte rendu'}</Link>
        </li>
      ))}
      {unread > 0 ? (
        <li>
          <span className="lamp" aria-hidden="true" />
          <span>{unread > 1 ? `${unread} CR non lus sur ce sujet` : '1 CR non lu sur ce sujet'}</span>
        </li>
      ) : null}
    </>
  );
  const notesHtml = others.length > 0 || notes.length > 0 || unread > 0 ? <ul className="nx__notes" aria-label="Rappels">{lines}</ul> : null;

  return (
    <section className="nx" data-mode={waiting ? 'running' : undefined} aria-labelledby="nx-title">
      <h2 className="nx__title" id="nx-title" tabIndex={-1}>
        {waiting ? 'En cours' : 'Étape suivante'}
      </h2>
      {principal && principalStep ? (
        <>
          <p className="nx__step" data-step-state={principalStep.state} data-kind={principalStep.kind} data-next="">
            <StepGlyph state={principalStep.state} kind={principalStep.kind} />
            <span className="nx__name">{principalStep.label}</span>
            {waiting && ruling ? <StatusBadge status={ruling.status} queued={ruling.queued} /> : <StatePlate step={principalStep} />}
          </p>
          <p className="nx__why">
            {waiting ? (
              <>
                {ruling ? <>Lancé {formatWhen(ruling.createdAt)} sur <span className="mono">{launchTarget(subject)}</span>. </> : null}
                {anchor} L’étape suivante se calculera à la fin du run.
              </>
            ) : (
              <>
                {anchor}
                {principalStep.note ? <> Dernier run : {noteText(principalStep.note)}.</> : null}
              </>
            )}
          </p>
          <NextPrimary key={principalStep.id} subject={subject} step={principalStep} item={principal} reload={reload} shared={shared} opensForm={opensForm}>
            {jumps}
          </NextPrimary>
        </>
      ) : (
        <>
          <p className="nx__why">{next.end ? endText(next.end) : 'Rien à proposer : le parcours ne compte aucune étape.'}</p>
          {hasJumps ? <div className="nx__acts">{jumps}</div> : null}
        </>
      )}
      {notesHtml}
      <p className="tl-ge__note" role="status">
        {shared.message?.zone === 'nx' ? shared.message.text : null}
      </p>
    </section>
  );
}

/** Runs rattachés dont l'action n'est une étape d'aucun parcours : jamais perdus de vue. */
function OffRoute({ runs }: { runs: Run[] }) {
  if (runs.length === 0) return null;
  return (
    <div className="subj-offroute">
      <h3 className="subj-offroute__title">
        Hors parcours <span className="num">{runs.length}</span>
      </h3>
      <p className="subj-offroute__text">Runs rattachés au sujet dont l’action n’est une étape d’aucun parcours.</p>
      <ul className="subj-runs">
        {runs.map((run) => (
          <RunLine key={run.id} run={run} />
        ))}
      </ul>
    </div>
  );
}

function Body({ data, reload }: { data: SubjectDetail; reload: () => void }) {
  const { subject, journey, timeline } = data;
  const steps = timeline?.steps ?? [];
  const blind = stepsWithoutAction(steps);
  const offRoute = offRouteRuns(data.runs, steps);
  const withRuns = data.runs.length - offRoute.length;
  const deduced = data.runs.filter((run) => run.attachment === 'deduit').length;
  const marks = steps.filter((step) => step.mark !== null).length;
  const { shared } = useActsShared();
  const [chosen, setChosen] = useState<string | null>(null);
  // Sans choix (ou si l'étape choisie a quitté le parcours), la frise s'ouvre sur l'étape suivante, sinon sur le repère.
  const selected = timeline ? (chosen !== null && steps.some((step) => step.id === chosen) ? chosen : defaultStep(steps, timeline.next)) : null;
  const select = (id: string): void => {
    shared.clear();
    setChosen(id);
  };
  const pick = (id: string): void => {
    select(id);
    document.getElementById('subj-route')?.scrollIntoView({ block: 'start' });
    document.getElementById(tabIdOf(id))?.focus({ preventScroll: true });
  };
  return (
    <>
      <Panel raised tick="accent" className="subj-band" aria-labelledby="subj-title">
        <div>
          <nav aria-label="Fil d’Ariane">
            <ol className="crumbs">
              <li>
                <Link to={subjectsPath()}>
                  <ChevronLeftIcon />
                  Sujets
                </Link>
              </li>
            </ol>
          </nav>
          <h1 className="subj-head__title" id="subj-title" ref={screenTitleRef} tabIndex={-1}>
            {subject.title}
            <span className="subj-state" data-state={subject.status}>
              {subject.status}
            </span>
          </h1>
          <p className="subj-head__meta">
            <span>Parcours {journey?.label ?? subject.journeyId}</span>
            {journey ? (
              <>
                <span className="subj-dot" aria-hidden="true" />
                <span>{journey.provider}</span>
              </>
            ) : null}
            {subject.createdAt ? (
              <>
                <span className="subj-dot" aria-hidden="true" />
                <span>créé le {formatDate(subject.createdAt)}</span>
              </>
            ) : null}
            <span className="subj-dot" aria-hidden="true" />
            <span className="mono">{subject.id}</span>
          </p>
          <Chips data={data} />
          <NotionLink data={data} reload={reload} />
        </div>
        {timeline ? <NextBlock data={data} timeline={timeline} pick={pick} reload={reload} shared={shared} /> : null}
      </Panel>

      {/* Suivi post-livraison (#159) : sous le bandeau, avant les alertes ; un serveur plus ancien n'envoie pas `followup`. */}
      <FollowupCardPanel subjectId={subject.id} card={data.followup} />

      {subject.warnings.length > 0 ? (
        <div className="formalert" data-status="warn" role="status">
          <strong className="formalert__title">
            <StatusGlyph status="TIMEOUT" />
            {plural(subject.warnings.length, 'point à vérifier', 'points à vérifier')} dans <span className="mono">sujet.yaml</span>
          </strong>
          <ul>
            {subject.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {timeline && timeline.warnings.length > 0 ? (
        <div className="formalert" data-status="warn" role="status">
          <strong className="formalert__title">
            <StatusGlyph status="TIMEOUT" />
            {plural(timeline.warnings.length, 'point à vérifier', 'points à vérifier')} sur le parcours et les marques
          </strong>
          <ul>
            {timeline.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <Panel tick="accent" id="subj-route" aria-labelledby="subj-route-title">
        <ZoneHeader
          title="Parcours"
          id="subj-route-title"
          count={data.runsTotal}
          unit={`${data.runsTotal > 1 ? 'runs' : 'run'} sur ${plural(steps.length, 'étape', 'étapes')}${marks > 0 ? `, ${plural(marks, 'marque', 'marques')}` : ''}${deduced > 0 ? `, dont ${deduced} déduit${deduced > 1 ? 's' : ''}` : ''}`}
        />
        {blind.length > 0 ? (
          <p className="subj-warnline" role="status">
            <StatusGlyph status="TIMEOUT" />
            <span>{stepsWithoutActionText(blind)}. {blind.length > 1 ? 'Elles se passent' : 'Elle se passe'} à la main.</span>
          </p>
        ) : null}
        {timeline && selected !== null ? (
          <SubjectTimeline data={data} timeline={timeline} selected={selected} onSelect={select} reload={reload} shared={shared} />
        ) : timeline ? (
          <p className="subj-warnline" role="status">
            <StatusGlyph status="TIMEOUT" />
            <span>
              Le parcours <span className="mono">{subject.journeyId}</span> ne compte aucune étape : rien à afficher.
            </span>
          </p>
        ) : (
          <p className="subj-warnline" role="status">
            <StatusGlyph status="TIMEOUT" />
            <span>
              Le parcours <span className="mono">{subject.journeyId}</span> n’est pas au registre : les étapes ne peuvent pas s’afficher. Les runs rattachés restent listés ci-dessous.
            </span>
          </p>
        )}
        <OffRoute runs={offRoute} />
        {withRuns === 0 && offRoute.length === 0 ? <p className="state">Aucun run rattaché pour l’instant.</p> : null}
      </Panel>

      {/* Un serveur plus ancien que le front (entre le build et son redémarrage) n'envoie pas `documents` : pas de panneau. */}
      {data.documents ? <SubjectDocuments data={data} documents={data.documents} reload={reload} /> : null}
    </>
  );
}

/** `/sujets/:id` (#39, frise variante B) : bandeau avec liens et étape suivante, puis la frise du parcours et le détail de l'étape choisie. */
export function SubjectView({ id }: { id: string }) {
  const { data, error, loading, reload } = useSubject(id);
  const missing = error instanceof ApiError && (error.status === 404 || error.status === 422);
  const screenError = useScreenError(missing ? null : error, 'Le sujet n’a pas pu être lu.');
  const link = useLinkState();
  return (
    <main className="page subj-page">
      {missing && error instanceof ApiError ? (
        <>
          <ErrorBanner title={error.status === 404 ? 'Sujet introuvable.' : 'Sujet illisible.'} detail={error.status === 404 ? id : error.message} />
          <p className="state">
            <Link to={subjectsPath()}>Voir les sujets</Link>
          </p>
        </>
      ) : null}
      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}
      <SkeletonZone waiting={isWaiting(loading, data, error, link)} label="du sujet" skeleton={<SubjectSkeleton />} innerClassName="subj-stack">
        {data && !missing ? <Body data={data} reload={reload} /> : null}
      </SkeletonZone>
    </main>
  );
}
