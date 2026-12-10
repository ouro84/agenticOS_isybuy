import { useEffect, useId, useMemo, useState } from 'react';
import type { ResumeItem, SubjectItem, SubjectsResponse } from '../api.ts';
import { useScreenError } from '../healthState.ts';
import { formatWhen, plural } from '../format.ts';
import { useDelayedSkeleton, useLinkState, useSubjects } from '../hooks.ts';
import { isWaiting } from '../skeletonGate.ts';
import { IzyFigure } from '../izy/IzyFigure.tsx';
import { openCreateSubject } from '../palette.ts';
import { parseRoute, subjectPath, screenTitleRef } from '../routes.ts';
import { EMPTY_SUBJECT_FILTERS, applySubjectFilters, parseSubjectFilters, resumeText } from '../subjectFilters.ts';
import type { SubjectFilters } from '../subjectFilters.ts';
import { activeSubjects, stateWord } from '../subjectModel.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { Panel, Slot, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { SkeletonLine, SkeletonZone } from './Skeleton.tsx';
import { SubjectsSkeleton } from './skeletons/ListSkeletons.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { TodoSection } from './TodoSection.tsx';
import { FolderIcon } from './SubjectIcons.tsx';
import { ChevronRightIcon } from './DocumentIcons.tsx';
import { SubjectFilterBar, SubjectNoResult, filtersActive, filtersSearch } from './SubjectFilters.tsx';
import { StepGlyph } from './SubjectTimeline.tsx';
import { FollowupPill, JiraPill, LocalPill, NotionPill } from './SubjectLinks.tsx';
import '../subjects.css';
import '../subject-filters.css';

function PlusIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** Clés Jira portées par plusieurs sujets : l'API les annonce dans `issues` (`jira:<clé>`). */
function sharedKeys(data: SubjectsResponse): Set<string> {
  return new Set(data.issues.filter((issue) => issue.id.startsWith('jira:')).map((issue) => issue.id.slice('jira:'.length)));
}

/** Raisons « à reprendre » écrites sur une ligne : au-delà, le nombre des autres (la page du sujet les détaille). */
const MAX_RESUME_SHOWN = 3;

/** Statut dont le pictogramme et la teinte accompagnent une raison (la forme porte le sens, jamais la seule couleur). */
const resumeStatus = (item: ResumeItem): ResumeItem['status'] =>
  item.reason === 'questions' ? 'A_REPONDRE' : item.reason === 'echec' ? item.status : 'A_VALIDER';

/**
 * Une ligne de la liste (#131) : titre, pastilles de lien (Jira, Notion ou « sans Notion », Suivi), raison « à reprendre »,
 * étape courante, dernier run, nombre de runs. Le titre est un lien étiré sur toute la ligne ; les pastilles sont des liens
 * frères posés au-dessus (jamais un lien dans un lien).
 */
function SubjectRow({ subject, shared, now, jiraBase }: { subject: SubjectItem; shared: Set<string>; now: number; jiraBase: string | null }) {
  const last = subject.lastRun;
  // Lecture défensive : un serveur plus ancien que le front (entre le build et son redémarrage) n'envoie pas ces champs.
  const step = subject.currentStep ?? null;
  const resume = subject.toResume ?? [];
  const followup = subject.followup ?? null;
  return (
    <li>
      <div className="subj-row subj-row--x" data-state={subject.status}>
        <Slot size={40} empty={subject.status === 'clos'}>
          <FolderIcon />
        </Slot>
        <span className="subj-row__main">
          <Link to={subjectPath(subject.id)} className="subj-row__title subj-row__link">
            {subject.title}
          </Link>
          <span className="subj-row__sub subj-pills">
            {subject.jira.map((key) => (
              <JiraPill key={key} base={jiraBase} issueKey={key} shared={shared.has(key)} />
            ))}
            {subject.notion ? <NotionPill url={subject.notion} /> : <LocalPill />}
            {followup ? <FollowupPill subjectId={subject.id} badge={followup} /> : null}
          </span>
          {resume.length > 0 ? (
            <span className="subj-row__todo">
              <span className="visually-hidden">À reprendre : </span>
              {resume.slice(0, MAX_RESUME_SHOWN).map((item) => {
                const status = resumeStatus(item);
                return (
                  <span key={`${item.reason}:${item.runId}`} className="subj-todo" data-status={status}>
                    <StatusGlyph status={status} />
                    {resumeText(item)}
                  </span>
                );
              })}
              {resume.length > MAX_RESUME_SHOWN ? <span className="subj-todo subj-todo--more">+ {resume.length - MAX_RESUME_SHOWN} autres</span> : null}
            </span>
          ) : null}
        </span>
        {step ? (
          <span className="subj-row__step" data-step-state={step.state} data-kind="action">
            <span className="subj-row__step-k">Étape courante</span>
            <StepGlyph state={step.state} kind="action" />
            <span className="subj-row__step-l">{step.label}</span>
            <small>{stateWord(step.state)}</small>
          </span>
        ) : (
          <span className="subj-row__step subj-row__step--none">
            <span aria-hidden="true">—</span>
            <span className="visually-hidden">Pas d’étape courante</span>
          </span>
        )}
        <span className="subj-row__last" title="Dernier run rattaché">
          {last ? (
            <>
              <StatusBadge status={last.status} compact />
              <time dateTime={last.startedAt ?? last.createdAt}>{formatWhen(last.startedAt ?? last.createdAt, now)}</time>
            </>
          ) : (
            <span className="muted">aucun run</span>
          )}
        </span>
        <span className="subj-row__runs">
          <b className="num">{subject.runs}</b>
          <span>{subject.runs > 1 ? 'runs' : 'run'}</span>
        </span>
      </div>
    </li>
  );
}

/** Problèmes de lecture en tête de liste : sujet illisible, clé partagée, dossier en défaut. */
function Issues({ data }: { data: SubjectsResponse }) {
  const count = data.invalid.length + data.issues.length;
  if (count === 0) return null;
  return (
    <div className="formalert" data-status="warn" role="status">
      <strong className="formalert__title">
        <StatusGlyph status="TIMEOUT" />
        {plural(count, 'point à vérifier', 'points à vérifier')}
      </strong>
      <ul>
        {data.invalid.map((entry) => (
          <li key={`invalid:${entry.id}`}>
            <span className="mono">{entry.id}</span> : <span className="mono">sujet.yaml</span> illisible ({entry.error}).
          </li>
        ))}
        {data.issues.map((issue) => (
          <li key={issue.id + issue.message}>{issue.message}</li>
        ))}
      </ul>
    </div>
  );
}

function Empty() {
  return (
    <section className="empty subj-empty" aria-labelledby="subj-empty-title">
      <IzyFigure state="calme" size="120px" />
      <h2 className="empty__title" id="subj-empty-title">
        Aucun sujet pour l’instant.
      </h2>
      <p className="empty__text">
        Un sujet relie les runs d’un même travail : sa page, ses liens Jira et ses documents, les étapes de son parcours. Il reste local ; il passe dans Notion si vous le proposez, depuis sa page.
      </p>
      <button type="button" className="btn btn--primary" onClick={openCreateSubject}>
        <PlusIcon />
        Créer un sujet
      </button>
      <p className="empty__text subj-empty__cli">
        Ou en ligne de commande : <code className="mono">izy-os sujet new --titre "Facturation électronique, lot 2" --parcours produit --jira IDT-1234</code>
      </p>
    </section>
  );
}

/** Évènement que `navigate()` (routes.ts) émet après un `pushState` : un lien vers `/sujets` sans filtre doit les effacer. */
const NAV_EVENT = 'izy-os:navigate';

const NO_ITEMS: readonly SubjectItem[] = [];

/** Sous-titre de la tête : « 7 actifs, 2 clos ». */
function headCount(active: number, closed: number): string {
  return closed > 0 ? `${plural(active, 'actif', 'actifs')}, ${plural(closed, 'clos', 'clos')}` : plural(active, 'actif', 'actifs');
}

/**
 * `/sujets` (#131) : recherche et filtres (D114) dans l'URL (`?statut=&parcours=&etape=&q=&reprendre=1`, relue au montage,
 * réécrite par `replaceState`, jamais une entrée d'historique par frappe), puis les sujets actifs (les plus récents en tête :
 * c'est pour eux qu'on vient), les clos repliés, et « Proposer depuis Notion » replié en bas. Avec un filtre : seuls les
 * sujets retenus, les clos dépliés, et un bouton qui efface tout.
 */
export function SubjectsView() {
  const { data, error, loading, reload } = useSubjects();
  const screenError = useScreenError(error, 'Sujets indisponibles.');
  const activeId = useId();
  const closedId = useId();
  const now = Date.now();
  const [filters, setFilters] = useState<SubjectFilters>(() => parseSubjectFilters(location.search));

  // État → URL : valeurs hors forme et paramètres inconnus disparaissent à la première écriture.
  useEffect(() => {
    if (parseRoute(location.pathname).name !== 'subjects') return;
    const next = filtersSearch(filters);
    if (location.search !== next) history.replaceState(null, '', `${location.pathname}${next}`);
  }, [filters]);

  // URL → état : précédent/suivant, ou lien interne vers `/sujets` (la query string vit hors de `useRoute`).
  useEffect(() => {
    const sync = (): void => {
      if (parseRoute(location.pathname).name !== 'subjects') return;
      const fromUrl = parseSubjectFilters(location.search);
      setFilters((previous) => (filtersSearch(previous) === filtersSearch(fromUrl) ? previous : fromUrl));
    };
    window.addEventListener('popstate', sync);
    window.addEventListener(NAV_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(NAV_EVENT, sync);
    };
  }, []);

  const items = data?.items ?? NO_ITEMS;
  const filtered = useMemo(() => applySubjectFilters(items, filters), [items, filters]);
  const filtering = filtersActive(filters);
  const showActive = filters.statut !== 'clos';
  const showClosed = filters.statut !== 'actif';
  const allActive = data ? activeSubjects(data.items) : [];
  const active = activeSubjects(filtered);
  const closed = filtered.filter((item) => item.status === 'clos');
  const shared = data ? sharedKeys(data) : new Set<string>();
  const jiraBase = data?.jiraBrowseUrl ?? null;
  const waiting = isWaiting(loading, data, error, useLinkState());
  const skeletonVisible = useDelayedSkeleton(waiting);
  const empty = data !== null && data.items.length === 0 && data.invalid.length === 0 && data.issues.length === 0;
  const listed = data !== null && data.items.length > 0 && filtered.length > 0;
  const rows = (list: readonly SubjectItem[]) => (
    <ul className="subj-rows">
      {list.map((subject) => (
        <SubjectRow key={subject.id} subject={subject} shared={shared} now={now} jiraBase={jiraBase} />
      ))}
    </ul>
  );

  return (
    <main className="page subj-page">
      {/* Même tête que Runs : titre puis sous-titre à gauche, en texte. */}
      <div className="pagehead history-head" data-tour="sujets">
        <h1 className="pagehead__title" ref={screenTitleRef} tabIndex={-1}>
          Sujets
        </h1>
        {data && data.items.length > 0 ? (
          <p className="history-head__sub">{headCount(allActive.length, data.items.length - allActive.length)}</p>
        ) : skeletonVisible ? (
          <p className="history-head__sub" aria-hidden="true">
            <SkeletonLine width="12ch" inline />
          </p>
        ) : null}
        <button type="button" className="btn btn--primary subj-new" onClick={openCreateSubject}>
          <PlusIcon />
          Nouveau sujet
        </button>
      </div>

      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}

      <SkeletonZone waiting={waiting} label="des sujets" skeleton={<SubjectsSkeleton />} innerClassName="subj-stack">
      {data ? <Issues data={data} /> : null}
      {empty ? <Empty /> : null}

      {data && data.items.length > 0 ? <SubjectFilterBar items={data.items} filters={filters} shown={filtered.length} onChange={setFilters} /> : null}

      {data && data.items.length > 0 && filtering && filtered.length === 0 ? (
        <SubjectNoResult query={filters.q} onReset={() => setFilters(EMPTY_SUBJECT_FILTERS)} />
      ) : null}

      {listed && showActive ? (
        <Panel tick="accent" aria-labelledby={activeId}>
          <ZoneHeader title="Actifs" id={activeId} count={active.length} unit="les plus récents d’abord" />
          {active.length > 0 ? rows(active) : <p className="state">{filtering ? 'Aucun sujet actif ne correspond.' : 'Aucun sujet actif.'}</p>}
        </Panel>
      ) : null}

      {/* Clos : repliés sans filtre, dépliés dès qu'un filtre (ou « Clos ») les retient. */}
      {listed && showClosed ? (
        closed.length > 0 ? (
          <details key={filtering ? 'filtre' : 'liste'} className="zfold" open={filtering}>
            <summary className="zfold__summary">
              <ChevronRightIcon className="icon zfold__chev" />
              <h2 className="zfold__title" id={closedId}>
                Clos
              </h2>
              <small>{plural(closed.length, 'sujet clos', 'sujets clos')}</small>
            </summary>
            {rows(closed)}
          </details>
        ) : filters.statut === null ? (
          <p className="zfold zfold--static">
            <span className="zfold__title">Clos</span>
            <small>aucun sujet clos</small>
          </p>
        ) : null
      ) : null}
      </SkeletonZone>

      {/* « Proposer depuis Notion » : la to-do Notion, repliée en bas ; elle se tait sans action `fournit: todo`. Un sujet créé depuis elle relit la liste. */}
      <TodoSection onFollowed={reload} />
    </main>
  );
}
