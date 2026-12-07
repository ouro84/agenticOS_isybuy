// « Sujets récents » de l'Accueil (#37, gardés par ADR-0058 ; maquette #131, écran 2) : les sujets suivis qui ont un run
// rattaché, par dernier run, quatre au plus (trois à 375 px). La tuile entière mène à la page du sujet. L'étape suivante
// est celle de la page du sujet, calculée par le serveur (ADR-0032). Sans sujet suivi à dernier run, le bloc est masqué :
// pas d'état vide sur l'Accueil.
import { useId } from 'react';
import { formatWhen } from '../format.ts';
import { HOME_SUBJECTS_SHOWN, bandCase, followedCount, recentSubjects, tileOf } from '../homeSubjects.ts';
import type { SubjectTile } from '../homeSubjects.ts';
import type { SubjectsResponse } from '../api.ts';
import { subjectPath, subjectsPath } from '../routes.ts';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { SubjectsBandSkeleton } from './skeletons/HomeSkeletons.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import '../home-subjects.css';

/** « Ensuite » sans étape à nommer : une étape tourne, parcours fini, fin du chemin, sujet clos. */
const QUIET_TEXT = { running: 'un run tourne', done: 'parcours terminé', end: 'fin du chemin', closed: 'sujet clos' } as const;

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
        <span className="sj-tile__title" title={tile.title}>
          {tile.title}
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

/** `data` : la liste des sujets, lue une fois par l'Accueil (qui en tire aussi le sujet du run en cours). */
export function HomeSubjects({ data, waiting, now }: { data: SubjectsResponse | null; waiting: boolean; now: number }) {
  if (!waiting && !(data && bandCase(data.items) === 'list')) return null;
  return (
    <SkeletonZone waiting={waiting} label="des sujets récents" skeleton={<SubjectsBandSkeleton />}>
      {data ? <Band items={data.items} now={now} /> : null}
    </SkeletonZone>
  );
}

function Band({ items, now }: { items: SubjectsResponse['items']; now: number }) {
  const titleId = useId();
  const shown = recentSubjects(items, HOME_SUBJECTS_SHOWN);
  const followed = followedCount(items);
  return (
    <Panel className="sj-band" aria-labelledby={titleId}>
      <ZoneHeader
        title="Sujets récents"
        id={titleId}
        count={followed}
        unit={
          <>
            {followed > 1 ? 'suivis' : 'suivi'} · <Link to={subjectsPath()}>Tous les sujets</Link>
          </>
        }
      />
      <ol className="sj-band__list" aria-label="Sujets récents, le plus récent d’abord">
        {shown.map((item) => (
          <Tile key={item.id} tile={tileOf(item)} now={now} />
        ))}
      </ol>
    </Panel>
  );
}
