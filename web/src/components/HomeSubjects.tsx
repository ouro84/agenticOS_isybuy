// Bande « Sujets récents » de l'accueil (#37, maquette accueil-b), sous la bande to-do Notion : les sujets suivis qui ont
// un run rattaché, par dernier run, quatre au plus (trois à 375 px). La tuile entière mène à la page du sujet. L'étape
// suivante est celle de la page du sujet, calculée par le serveur (ADR-0032). Rien tant que la liste des sujets n'a pas répondu.
import { useId } from 'react';
import { formatWhen, plural } from '../format.ts';
import { useNow } from '../homeData.ts';
import { HOME_SUBJECTS_SHOWN, bandCase, followedCount, recentSubjects, tileOf } from '../homeSubjects.ts';
import type { SubjectTile } from '../homeSubjects.ts';
import { useLinkState, useSubjects } from '../hooks.ts';
import { isWaiting } from '../skeletonGate.ts';
import type { SubjectsResponse } from '../api.ts';
import { subjectPath, subjectsPath } from '../routes.ts';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { SubjectsBandSkeleton } from './skeletons/HomeSkeletons.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { FolderIcon } from './SubjectIcons.tsx';
import '../home-subjects.css';

const NOW_TICK_MS = 30_000;

/** « Ensuite » sans étape à nommer : une étape tourne, parcours fini, fin du chemin, sujet clos. */
const QUIET_TEXT = { running: 'un run tourne', done: 'parcours terminé', end: 'fin du chemin', closed: 'sujet clos' } as const;

const ArrowIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M5 12h12M13 7l5 5-5 5" />
  </svg>
);

function Tile({ tile, now }: { tile: SubjectTile; now: number }) {
  const unread =
    tile.unread > 0 ? (
      <span className="sj-tile__unread">
        <span className="lamp" aria-hidden="true" />
        {tile.unread} CR à relire
      </span>
    ) : null;
  return (
    <li>
      <Link to={subjectPath(tile.id)} className="sj-tile" data-tick={tile.status}>
        <span className="sj-tile__top">
          <span className="slot" aria-hidden="true">
            <FolderIcon />
          </span>
          <span className="sj-tile__title" title={tile.title}>
            {tile.title}
          </span>
        </span>
        <span className="sj-tile__last">
          <span className="visually-hidden">Dernier run : </span>
          <StatusBadge status={tile.status} />
          {tile.stepLabel !== null ? <span className="sj-tile__step">{tile.stepLabel}</span> : null}
          <time dateTime={tile.when}>{formatWhen(tile.when, now)}</time>
        </span>
        {tile.next === null ? (
          unread ? (
            <span className="sj-tile__next" data-quiet="">
              {unread}
            </span>
          ) : null
        ) : tile.next.kind === 'step' ? (
          <span className="sj-tile__next">
            <span className="sj-tile__k">Ensuite</span>
            <ArrowIcon />
            <b>{tile.next.label}</b>
            {unread}
          </span>
        ) : (
          <span className="sj-tile__next" data-quiet="">
            <span className="sj-tile__k">{tile.next.kind === 'running' ? 'En cours' : 'Ensuite'}</span>
            <span>{QUIET_TEXT[tile.next.kind]}</span>
            {unread}
          </span>
        )}
      </Link>
    </li>
  );
}

export function HomeSubjects() {
  const { data, error, loading } = useSubjects();
  const waiting = isWaiting(loading, data, error, useLinkState());
  return (
    <SkeletonZone waiting={waiting} label="des sujets récents" skeleton={<SubjectsBandSkeleton />}>
      {data ? <Band items={data.items} /> : null}
    </SkeletonZone>
  );
}

function Band({ items }: { items: SubjectsResponse['items'] }) {
  const now = useNow(NOW_TICK_MS);
  const titleId = useId();
  const kind = bandCase(items);
  const shown = kind === 'list' ? recentSubjects(items, HOME_SUBJECTS_SHOWN) : [];
  const followed = followedCount(items);
  return (
    <Panel className="sj-band" aria-labelledby={titleId}>
      <div className="sj-band__head">
        <ZoneHeader title="Sujets récents" id={titleId} />
        <p className="sj-band__lede">Ce sur quoi vous travaillez, par dernier run</p>
      </div>
      {kind === 'list' ? (
        <ol className="sj-band__list" aria-label="Sujets récents, le plus récent d’abord">
          {shown.map((item) => (
            <Tile key={item.id} tile={tileOf(item)} now={now} />
          ))}
        </ol>
      ) : kind === 'none' ? (
        <div className="sj-band__void">
          <p>
            <b>Aucun sujet suivi.</b> « Suivre » sur une ligne de la to-do Notion, ou dans la palette, ouvre un sujet : ses runs viendront ici.
          </p>
        </div>
      ) : (
        <div className="sj-band__void">
          <p>
            <b>{plural(followed, 'sujet suivi', 'sujets suivis')}, aucun run rattaché.</b> Lancez l’étape d’un sujet depuis sa page : le sujet viendra ici avec son dernier run.
          </p>
        </div>
      )}
      <div className="sj-band__go">
        {kind === 'list' ? (
          <p className="sj-band__count">
            <b className="num">{followed}</b> {followed > 1 ? 'suivis' : 'suivi'}
          </p>
        ) : null}
        <Link to={subjectsPath()} className="btn btn--sm">
          <FolderIcon />
          Tous les sujets
        </Link>
      </div>
    </Panel>
  );
}
