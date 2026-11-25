import { useId } from 'react';
import type { SubjectItem, SubjectsResponse } from '../api.ts';
import { useScreenError } from '../healthState.ts';
import { formatWhen, plural } from '../format.ts';
import { useSubjects } from '../hooks.ts';
import { IzyFigure } from '../izy/IzyFigure.tsx';
import { subjectPath, screenTitleRef } from '../routes.ts';
import { activeSubjects } from '../subjectModel.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { Panel, Slot, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { TodoSection } from './TodoSection.tsx';
import { FolderIcon } from './SubjectIcons.tsx';
import '../subjects.css';

/** Clés Jira portées par plusieurs sujets : l'API les annonce dans `issues` (`jira:<clé>`). */
function sharedKeys(data: SubjectsResponse): Set<string> {
  return new Set(data.issues.filter((issue) => issue.id.startsWith('jira:')).map((issue) => issue.id.slice('jira:'.length)));
}

/** Une ligne de la liste : titre, identifiant et parcours, clés Jira, dernier run, nombre de runs. */
function SubjectRow({ subject, shared, now }: { subject: SubjectItem; shared: Set<string>; now: number }) {
  const last = subject.lastRun;
  return (
    <li>
      <Link to={subjectPath(subject.id)} className="subj-row" data-state={subject.status}>
        <Slot size={40} empty={subject.status === 'clos'}>
          <FolderIcon />
        </Slot>
        <span className="subj-row__main">
          <span className="subj-row__title">{subject.title}</span>
          <span className="subj-row__sub">
            <span className="mono">{subject.id}</span>
            <span className="subj-dot" aria-hidden="true" />
            <span>{subject.journey?.label ?? subject.journeyId}</span>
            {subject.notion ? null : <span className="subj-local">local, sans Notion</span>}
          </span>
        </span>
        <span className="subj-row__keys">
          {subject.jira.map((key) =>
            shared.has(key) ? (
              <span key={key} className="history-tag" data-warn="" title="Clé portée par plusieurs sujets">
                <StatusGlyph status="TIMEOUT" />
                {key}
                <span className="visually-hidden"> (portée par plusieurs sujets)</span>
              </span>
            ) : (
              <span key={key} className="history-tag">
                {key}
              </span>
            ),
          )}
        </span>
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
      </Link>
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
        Un sujet relie les runs d’un même travail : sa page, ses liens Notion et Jira, les étapes de son parcours. Il se crée en ligne de commande, puis se modifie à la main dans son{' '}
        <code>sujet.yaml</code>.
      </p>
      <code className="mono">agenticos sujet new --titre "Facturation électronique, lot 2" --parcours produit --jira IDT-1234</code>
    </section>
  );
}

/** `/sujets` : actifs d'abord (les plus récents en tête), clos repliés ; chaque sujet montre son dernier run. */
export function SubjectsView() {
  const { data, error, loading, reload } = useSubjects();
  const screenError = useScreenError(error, 'Sujets indisponibles.');
  const activeId = useId();
  const now = Date.now();
  const active = data ? activeSubjects(data.items) : [];
  const closed = data ? data.items.filter((item) => item.status === 'clos') : [];
  const shared = data ? sharedKeys(data) : new Set<string>();
  const empty = data !== null && data.items.length === 0 && data.invalid.length === 0 && data.issues.length === 0;

  return (
    <main className="page subj-page">
      <div className="pagehead">
        <h1 className="pagehead__title" ref={screenTitleRef} tabIndex={-1}>
          Sujets
        </h1>
        {data && data.items.length > 0 ? (
          <p className="pagehead__count">
            <span className="pagehead__number num">{data.items.length}</span> {data.items.length > 1 ? 'sujets' : 'sujet'}, dont {plural(active.length, 'actif', 'actifs')}
          </p>
        ) : null}
      </div>

      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}
      {loading && !data && !error ? (
        <p className="state" role="status">
          Chargement des sujets…
        </p>
      ) : null}

      {/* La to-do Notion se tait sans action `fournit: todo` ; un sujet créé depuis elle relit la liste ci-dessous. */}
      <TodoSection onFollowed={reload} />

      {data ? <Issues data={data} /> : null}
      {empty ? <Empty /> : null}

      {data && data.items.length > 0 ? (
        <Panel tick="accent" aria-labelledby={activeId}>
          <ZoneHeader title="Actifs" id={activeId} count={active.length} unit="les plus récents d’abord" />
          {active.length > 0 ? (
            <ul className="subj-rows">
              {active.map((subject) => (
                <SubjectRow key={subject.id} subject={subject} shared={shared} now={now} />
              ))}
            </ul>
          ) : (
            <p className="state">Aucun sujet actif.</p>
          )}
          {closed.length > 0 ? (
            <details className="meta subj-closed">
              <summary className="meta__summary">
                Clos <span className="meta__count num">{closed.length}</span>
              </summary>
              <ul className="subj-rows">
                {closed.map((subject) => (
                  <SubjectRow key={subject.id} subject={subject} shared={shared} now={now} />
                ))}
              </ul>
            </details>
          ) : null}
        </Panel>
      ) : null}
    </main>
  );
}
