import { Fragment } from 'react';
import { ApiError } from '../api.ts';
import type { SubjectDetail, SubjectStep } from '../api.ts';
import { isUnread } from '../filters.ts';
import { formatDate, formatDuration, formatWhen, plural } from '../format.ts';
import { useScreenError } from '../healthState.ts';
import { useSubject } from '../hooks.ts';
import { actionPath, runPath, screenTitleRef, subjectsPath } from '../routes.ts';
import { isStepDone, jiraHref, nextStep, stepOfAction, stepsWithoutAction, stepsWithoutActionText } from '../subjectModel.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { BoltIcon } from './ActionsIcons.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { ChevronLeftIcon, DocIcon, ExternalIcon, LoopIcon, TicketIcon } from './SubjectIcons.tsx';
import '../subjects.css';

type Run = SubjectDetail['runs'][number];

/** Ouvre le formulaire de l'action, sujet présélectionné : les paramètres arrivent préremplis, rien ne part sans « Lancer ». */
const launchPath = (actionId: string, subjectId: string): string => `${actionPath(actionId)}?sujet=${encodeURIComponent(subjectId)}`;

const ExtMark = () => (
  <>
    <ExternalIcon className="icon subj-ext-mark" />
    <span className="visually-hidden"> (nouvel onglet)</span>
  </>
);

/** Liens du sujet en plaques : Notion, clés Jira (la première est la principale), documents. */
function Chips({ data }: { data: SubjectDetail }) {
  const { subject } = data;
  return (
    <ul className="subj-chips" aria-label="Liens du sujet">
      {subject.notion ? (
        <li>
          <a className="subj-chiplink" href={subject.notion} target="_blank" rel="noopener noreferrer">
            <DocIcon />
            Notion <small>page du sujet</small>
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
              <a className="subj-chiplink" href={href} target="_blank" rel="noopener noreferrer">
                {inner}
                <ExtMark />
              </a>
            ) : (
              <span className="subj-chiplink">{inner}</span>
            )}
          </li>
        );
      })}
      {subject.documents.map((doc) => (
        <li key={doc.url}>
          <a className="subj-chiplink" href={doc.url} target="_blank" rel="noopener noreferrer">
            <DocIcon />
            {doc.title ?? doc.url}
            <ExtMark />
          </a>
        </li>
      ))}
      {!subject.notion && subject.jira.length === 0 && subject.documents.length === 0 ? <li className="subj-local">sujet local, sans lien</li> : null}
    </ul>
  );
}

/** « Où en est le sujet » : dernier run, étape suivante du parcours, CR à relire, et le geste qui ouvre le formulaire prérempli. */
function Resume({ data }: { data: SubjectDetail }) {
  const { subject, journey } = data;
  const steps = journey?.steps ?? [];
  const last = data.runs[0] ?? null;
  const unread = data.runs.filter(isUnread).length;
  const found = journey ? nextStep(steps) : null;
  const next = found?.next ?? null;
  const lastStep = last ? stepOfAction(steps, last.actionId) : null;
  const closed = subject.status === 'clos';
  return (
    <section className="subj-resume" aria-labelledby="subj-resume-title">
      <h2 className="subj-resume__title" id="subj-resume-title">
        Où en est le sujet
      </h2>
      <dl className="subj-resume__list">
        <div className="subj-resume__row">
          <dt>Dernier run</dt>
          <dd>
            {last ? (
              <>
                <StatusBadge status={last.status} />
                <Link to={runPath(last.id)}>{lastStep?.label ?? last.label}</Link>
                <span className="muted">{formatWhen(last.startedAt ?? last.createdAt)}</span>
              </>
            ) : (
              <span className="muted">aucun run rattaché</span>
            )}
          </dd>
        </div>
        <div className="subj-resume__row">
          <dt>Ensuite</dt>
          <dd>
            {found === null ? (
              <span className="muted">non calculable : le parcours n’est pas au registre</span>
            ) : found.running ? (
              <>
                <span>en cours :</span>
                <Link to={runPath(found.running.lastRun!.id)}>{found.running.label}</Link>
              </>
            ) : next ? (
              <>
                {found.skipped.map((skipped) => (
                  <Fragment key={skipped.id}>
                    <span>{skipped.label}</span>
                    <span className="jtag" data-kind="jalon">
                      jalon
                    </span>
                    <span>puis</span>
                  </Fragment>
                ))}
                <b>{next.label}</b>
              </>
            ) : (
              <span className="muted">rien à lancer : le parcours n’a plus d’étape avec action</span>
            )}
          </dd>
        </div>
        {found?.done && found.doneNote ? (
          <div className="subj-resume__row">
            <dt>Étape faite</dt>
            <dd>
              <Link to={runPath(found.done.lastRun!.id)}>{found.done.label}</Link>
              <span className="history-tag">{found.doneNote}</span>
            </dd>
          </div>
        ) : null}
        {unread > 0 ? (
          <div className="subj-resume__row">
            <dt>À relire</dt>
            <dd>
              <span className="lamp" aria-hidden="true" />
              <span>{unread > 1 ? `${unread} CR non lus sur ce sujet` : '1 CR non lu sur ce sujet'}</span>
            </dd>
          </div>
        ) : null}
      </dl>
      {next?.action && !closed ? (
        <>
          <Link to={launchPath(next.action.id, subject.id)} className="btn btn--primary">
            <BoltIcon />
            Lancer « {next.label} »…
          </Link>
          <p className="btn-reason">
            Ouvre le formulaire de <span className="mono">{next.action.id}</span>, prérempli depuis le sujet ; rien ne part sans « Lancer ».
          </p>
        </>
      ) : closed ? (
        <p className="btn-reason">Sujet clos : plus de lancement rattaché. Repasser son statut à « actif » dans son sujet.yaml pour le rouvrir.</p>
      ) : null}
    </section>
  );
}

/** Une ligne de run sous son étape. */
function RunLine({ run }: { run: Run }) {
  const unread = isUnread(run);
  const when = run.startedAt ?? run.createdAt;
  return (
    <li>
      <Link to={runPath(run.id)} className="jrun" data-unread={unread ? '' : undefined}>
        <StatusBadge status={run.status} queued={run.queued} />
        <span className="jrun__main">
          <span className="jrun__label">
            {unread ? <span className="visually-hidden">Non lu : </span> : null}
            {run.cause ?? run.label}
          </span>
          <span className="jrun__cause">
            {unread ? <span className="lamp" aria-hidden="true" /> : null}
            {run.replayOf ? <span className="history-tag">relance</span> : null}
            {run.attachment === 'deduit' ? <span className="history-tag subj-deduced">déduit</span> : null}
            <span className="mono">{run.label}</span>
          </span>
        </span>
        <span className="jrun__when">
          <b className="num">{formatDate(when)}</b>
          <span className="num">{run.status === 'EN_COURS' ? 'en cours' : formatDuration(run.durationMs)}</span>
        </span>
      </Link>
    </li>
  );
}

/** Sous-ligne d'une étape : action ou jalon, action introuvable (sablier), entrée du parcours, retours possibles. */
function StepSub({ step, index, steps }: { step: SubjectStep; index: number; steps: SubjectStep[] }) {
  const labelOf = (id: string): string => steps.find((candidate) => candidate.id === id)?.label ?? id;
  const loops = step.after.filter((id) => steps.findIndex((candidate) => candidate.id === id) > index);
  return (
    <span className="jstep__sub">
      {step.action ? (
        <span className="mono">{step.action.id}</span>
      ) : (
        <span className="jtag" data-kind="jalon">
          jalon
        </span>
      )}
      {step.declaredAction ? (
        <span className="jwarn">
          <StatusGlyph status="TIMEOUT" />
          <span>
            action <span className="mono">{step.declaredAction}</span> {step.reason === 'non-lancable' ? 'non lançable depuis iZy OS' : 'introuvable'}
          </span>
        </span>
      ) : null}
      {index === 0 ? <span>entrée du parcours</span> : null}
      {loops.length > 0 ? (
        <span className="jstep__loop" title={`Le parcours peut revenir ici depuis ${loops.map(labelOf).join(', ')}`}>
          <LoopIcon />
          retour depuis {loops.map(labelOf).join(', ')}
        </span>
      ) : null}
    </span>
  );
}

/** Registre : une ligne par étape, ses runs à droite ; un run se lit à l'étape de son action. */
function Route({ data }: { data: SubjectDetail }) {
  const steps = data.journey?.steps ?? [];
  const { next } = nextStep(steps);
  const closed = data.subject.status === 'clos';
  // Un run va à la première étape qui porte son action : jamais montré deux fois.
  const runsOf = (step: SubjectStep): Run[] => (step.action ? data.runs.filter((run) => stepOfAction(steps, run.actionId)?.id === step.id) : []);
  return (
    <ol className="jroute">
      {steps.map((step, index) => {
        const runs = runsOf(step);
        const isNext = !closed && next?.id === step.id;
        const mark = isNext ? 'suivante' : step.kind === 'jalon' ? 'jalon' : isStepDone(step) ? 'fait' : 'vide';
        const diamond = mark === 'jalon' ? 'M13 5l6 6-6 6-6-6z' : 'M13 2l9 9-9 9-9-9z';
        const launch =
          step.action && !closed ? (
            <Link
              to={launchPath(step.action.id, data.subject.id)}
              className={['btn', 'btn--sm', isNext ? 'btn-soft' : null].filter(Boolean).join(' ')}
              aria-label={`Lancer l’étape ${step.label} : formulaire prérempli depuis le sujet`}
            >
              <BoltIcon />
              Lancer…
            </Link>
          ) : null;
        return (
          <li key={step.id} className="jrow" data-kind={step.kind} data-mark={mark}>
            <svg className="jrow__mark" viewBox="0 0 26 22" aria-hidden="true" focusable="false">
              <path d={diamond} />
            </svg>
            <div className="jrow__step">
              <h3 className="jrow__label">
                {step.label}
                {isNext ? <span className="jrow__next">suivante</span> : null}
              </h3>
              <StepSub step={step} index={index} steps={steps} />
            </div>
            {runs.length > 0 ? (
              <ul className="jrow__runs">
                {runs.map((run) => (
                  <RunLine key={run.id} run={run} />
                ))}
                {launch ? <li>{launch}</li> : null}
              </ul>
            ) : step.action ? (
              <div className="jrow__none">
                <span>Aucun run pour cette étape.</span>
                {launch}
              </div>
            ) : step.declaredAction ? (
              <div className="jrow__none">
                <span>
                  {step.reason === 'non-lancable'
                    ? 'L’action déclarée ne se lance pas depuis iZy OS (déclenchement cloud) : l’étape reste un jalon, sans rien à lancer.'
                    : 'L’action déclarée n’est pas au registre : l’étape reste un jalon, sans rien à lancer.'}
                </span>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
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
      <ul className="jrow__runs">
        {runs.map((run) => (
          <RunLine key={run.id} run={run} />
        ))}
      </ul>
    </div>
  );
}

function Body({ data }: { data: SubjectDetail }) {
  const { subject, journey } = data;
  const steps = journey?.steps ?? [];
  const blind = stepsWithoutAction(steps);
  const offRoute = data.runs.filter((run) => stepOfAction(steps, run.actionId) === null);
  const withRuns = data.runs.length - offRoute.length;
  const deduced = data.runs.filter((run) => run.attachment === 'deduit').length;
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
        </div>
        <Resume data={data} />
      </Panel>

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

      <Panel tick="accent" aria-labelledby="subj-route-title">
        <ZoneHeader
          title="Parcours"
          id="subj-route-title"
          count={data.runsTotal}
          unit={`${data.runsTotal > 1 ? 'runs' : 'run'} sur ${plural(steps.length, 'étape', 'étapes')}${deduced > 0 ? `, dont ${deduced} déduit${deduced > 1 ? 's' : ''}` : ''}`}
        />
        {blind.length > 0 ? (
          <p className="subj-warnline" role="status">
            <StatusGlyph status="TIMEOUT" />
            <span>{stepsWithoutActionText(blind)}. {blind.length > 1 ? 'Elles se passent' : 'Elle se passe'} à la main.</span>
          </p>
        ) : null}
        {journey ? (
          <Route data={data} />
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
    </>
  );
}

/** `/sujets/:id` (variante B « registre par étape ») : bandeau avec liens et reprise, puis le parcours où chaque étape porte ses runs. */
export function SubjectView({ id }: { id: string }) {
  const { data, error, loading } = useSubject(id);
  const missing = error instanceof ApiError && (error.status === 404 || error.status === 422);
  const screenError = useScreenError(missing ? null : error, 'Le sujet n’a pas pu être lu.');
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
      {loading && !data && !error ? (
        <p className="state" role="status">
          Chargement du sujet…
        </p>
      ) : null}
      {data && !missing ? <Body data={data} /> : null}
    </main>
  );
}
