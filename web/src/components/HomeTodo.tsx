// Bande « To-do Notion » de l'accueil (#37, ADR-0030, maquette accueil-b, variante B) : une rangée pleine largeur sous
// l'annonciateur. Nombre de lignes, trois premières lignes Now, âge de la lecture, Rafraîchir. Rien sans une action qui
// fournit la to-do (`available: false`) ni avant la première réponse de l'API. Les données de `todo.json` sont modifiables
// (ADR-0015) : un lien externe ne s'ouvre que pour une adresse http(s), le reste renvoie à `/sujets`.
import { useId } from 'react';
import type { TodoItemView, TodoReadyView } from '../api.ts';
import { formatClock, plural } from '../format.ts';
import { useNow } from '../homeData.ts';
import { useLinkState, useTodo } from '../hooks.ts';
import { isWaiting } from '../skeletonGate.ts';
import { runPath, subjectPath, subjectsPath } from '../routes.ts';
import { REFRESH_WHY, STRIP_NOW_SHOWN, bandState, groupTodo, hasList, refreshIsPrimary, safeHref, stripLineOf } from '../todoModel.ts';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { TodoStripSkeleton } from './skeletons/HomeSkeletons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { NOW_TICK_MS, RefreshIcon, TICKS, TodoProblem, useTodoRefresh } from './TodoShared.tsx';
import '../todo.css';

function NowItem({ item }: { item: TodoItemView }) {
  const body = (
    <>
      <span>{item.title}</span>
      {item.status !== null ? (
        <span className="td-nstat" data-s={item.status === 'En attente' ? 'attente' : undefined}>
          <span className="visually-hidden">Statut Notion : </span>
          {item.status}
        </span>
      ) : null}
    </>
  );
  // Une ligne suivie ouvre son sujet ; sinon la page Notion si l'adresse est sûre ; sinon la liste complète.
  if (item.subjectId !== null) {
    return (
      <Link to={subjectPath(item.subjectId)} className="td-strip__item" title={`${item.title} · ouvrir le sujet`}>
        {body}
      </Link>
    );
  }
  const href = safeHref(item.url);
  if (href) {
    return (
      <a className="td-strip__item" href={href} target="_blank" rel="noreferrer noopener" title={`${item.title} · ouvrir dans Notion`}>
        {body}
      </a>
    );
  }
  return (
    <Link to={subjectsPath()} className="td-strip__item" title={item.title}>
      {body}
    </Link>
  );
}

function Strip({ view, reload }: { view: TodoReadyView; reload: () => void }) {
  const now = useNow(NOW_TICK_MS);
  const titleId = useId();
  const whyId = useId();
  const state = bandState(view, now);
  const line = stripLineOf(view, state, now);
  const reading = state === 'reading';
  const { refreshing, problem, refresh } = useTodoRefresh(reload, reading);
  const nowLane = groupTodo(view.items).find((lane) => lane.id === 'now');
  const nowItems = nowLane?.items ?? [];
  const others = nowItems.length - STRIP_NOW_SHOWN;
  const total = `${view.items.length}${view.truncated ? '+' : ''}`;

  return (
    <>
    <Panel tick={TICKS[state]} className="td-strip" aria-labelledby={titleId}>
      <div className="td-strip__head">
        <ZoneHeader title="To-do Notion" id={titleId} />
        <p className="td-strip__count">
          {hasList(view) ? (
            <>
              <b className="num">{total}</b> lignes · <b className="num">{nowItems.length}</b> Now
            </>
          ) : (
            'Roadmap, lignes à votre nom'
          )}
        </p>
      </div>
      {hasList(view) ? (
        <ul className="td-strip__now" aria-label={`Now : ${plural(nowItems.length, 'ligne', 'lignes')}`}>
          {nowItems.slice(0, STRIP_NOW_SHOWN).map((item) => (
            <li key={item.url}>
              <NowItem item={item} />
            </li>
          ))}
          {others > 0 ? (
            <li className="td-strip__others-li">
              <Link to={subjectsPath()} className="td-strip__others">
                et {others} {others > 1 ? 'autres' : 'autre'}
              </Link>
            </li>
          ) : null}
          {nowItems.length === 0 ? (
            <li className="state td-strip__none">
              Aucune ligne Now.{' '}
              <Link to={subjectsPath()} className="td-strip__others">
                Tout voir
              </Link>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="state td-strip__now">{state === 'empty' ? `Rien à faire dans Notion à ${formatClock(view.readAt).slice(0, 5)}.` : 'Jamais lue : Rafraîchir lance une première lecture de la roadmap.'}</p>
      )}
      <div className="td-strip__go">
        <p className="td-state" data-tone={line.tone || undefined} role={reading || state === 'failed' ? 'status' : undefined}>
          {line.glyph ? <StatusGlyph status={line.glyph} /> : null}
          {line.parts.map((part, index) => (part.bold ? <b key={index}>{part.text}</b> : <span key={index}>{part.text}</span>))}
          {line.link ? <Link to={runPath(line.link.runId)}>{line.link.label}</Link> : null}
        </p>
        <button
          type="button"
          className={`btn btn--sm${refreshIsPrimary(view, now) && !reading ? ' btn--primary' : ''}`}
          aria-disabled={reading || refreshing || undefined}
          aria-busy={refreshing || undefined}
          aria-describedby={reading ? whyId : undefined}
          onClick={() => void refresh()}
        >
          <RefreshIcon />
          Rafraîchir
        </button>
        {reading ? (
          <span className="td-why" id={whyId}>
            {REFRESH_WHY}
          </span>
        ) : null}
      </div>
    </Panel>
    <TodoProblem problem={problem} />
    </>
  );
}

/** `provided` : une action du registre fournit la to-do (lu par l’accueil, qui a déjà les actions : pas de requête de plus). */
export function HomeTodo({ provided }: { provided: boolean }) {
  const { data, error, loading, reload } = useTodo();
  const link = useLinkState();
  // Zone facultative (D174) : squelette seulement si une action du registre fournit la to-do.
  const waiting = provided && isWaiting(loading, data, error, link);
  if (!waiting && !(data && data.available)) return null;
  return (
    <SkeletonZone waiting={waiting} label="de la to-do Notion" skeleton={<TodoStripSkeleton />}>
      {data && data.available ? <Strip view={data} reload={reload} /> : null}
    </SkeletonZone>
  );
}
