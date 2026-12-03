// Annonciateur de l'accueil (DESIGN.md, « Annonciateur », la signature) : cinq voyants à coins coupés (quatre voyants et un bandeau
// « Prochain passage » sous 820 px, D205), dans l'ordre de
// lecture imposé (ce qui tourne, ce qui attend, les pannes, ce qui va tourner). Un voyant est éteint au repos et ne
// s'allume que s'il a quelque chose à dire ; « Prochain passage » ne s'allume jamais. Chaque voyant est un lien avec un
// `aria-label` qui dit le chiffre et le retard. Sur l'accueil, il remplace les compteurs de la barre haute.
import type { MouseEvent, ReactNode } from 'react';
import type { InboxItem, RunStatus, RunSummary } from '../api.ts';
import { useLinkState, useDelayedSkeleton } from '../hooks.ts';
import { MAX_RUNS, hm, relIn } from '../homeData.ts';
import { nextBandEmpty, nextPassLabel } from './nextPassLabel.ts';
import { useDecide } from '../decide.tsx';
import { decidePath } from '../decideModel.ts';
import { headCounts } from '../decideView.ts';
import { useInbox } from '../inbox.tsx';
import type { Passage } from '../homeData.ts';
import { actionsPath, dashboardPath, runPath } from '../routes.ts';
import { isWaiting } from '../skeletonGate.ts';
import { goToAnchor } from './Casiers.tsx';
import { CalendarIcon, ChatIcon } from './HomeIcons.tsx';
import { Link } from './Link.tsx';
import { SkeletonLine } from './Skeleton.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

export { nextPassLabel } from './nextPassLabel.ts';

/** Ancres des zones de l'accueil, visées par les voyants. */
export const HOME_ANCHORS = { running: 'home-running', inbox: 'home-inbox', pannes: 'home-pannes', next: 'home-next' } as const;

interface LampProps {
  role: 'running' | 'relire' | 'decider' | 'pannes' | 'prochain';
  label: string;
  short: string;
  icon: ReactNode;
  value: ReactNode;
  sub: ReactNode;
  lit: boolean;
  aria: string;
  /** Premier chargement : chiffre et sous-titre en barres (#78) ; l'`aria-label` se tait tant qu'il n'y a pas de chiffre. */
  skeleton?: boolean;
  /** Route de l'application, ou ancre de la page (`#…`). */
  to: string;
  /** « Prochain passage » sans routine : sous 820 px le bandeau disparaît au lieu de s'afficher vide (D205). */
  empty?: boolean;
}

function Annunciator({ role, label, short, icon, value, sub, lit, aria, to, skeleton, empty }: LampProps) {
  // Sous 820 px, « Prochain passage » devient le bandeau `.annunciator__next` (home.css).
  const className = role === 'prochain' ? 'ann annunciator__next' : 'ann';
  const dataEmpty = empty ? 'true' : undefined;
  const body = (
    <>
      <span className="ann__k">
        {icon}
        <span className="ann__label">{label}</span>
        <span className="ann__short" aria-hidden="true">
          {short}
        </span>
      </span>
      <span className="ann__v num">{skeleton ? <SkeletonLine width={role === 'prochain' ? '2.6ch' : '1.4ch'} inline /> : value}</span>
      <span className="ann__s">{skeleton ? <SkeletonLine width={role === 'relire' ? '88%' : '70%'} /> : sub}</span>
    </>
  );
  if (to.startsWith('#')) {
    const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (goToAnchor(to.slice(1))) event.preventDefault();
    };
    return (
      <li className={className} data-role={role} data-lit={lit ? 'true' : undefined} data-empty={dataEmpty}>
        <a className="ann__link" href={to} onClick={onClick} aria-label={skeleton ? undefined : aria}>
          {body}
        </a>
      </li>
    );
  }
  return (
    <li className={className} data-role={role} data-lit={lit ? 'true' : undefined} data-empty={dataEmpty}>
      <Link to={to} className="ann__link" aria-label={skeleton ? undefined : aria}>
        {body}
      </Link>
    </li>
  );
}

interface HomeAnnunciatorProps {
  running: RunSummary[];
  /** CR non lus hors de la file « À décider » (D188, déjà retirés par l'écran) ; null tant que la boîte n'a pas répondu. */
  inbox: InboxItem[] | null;
  overdue: number;
  oubliJours: number;
  /** Pannes, échecs et délais dépassés des dernières 24 h, la plus récente d'abord. */
  fails: RunSummary[];
  next: Passage | null;
  /** Les routines ne sont pas encore lues : la place du bandeau « Prochain passage » est réservée (pas de saut de page). */
  nextPending?: boolean;
  now: number;
}

const glyph = (status: RunStatus) => <StatusGlyph status={status} />;

export function HomeAnnunciator({ running, inbox, overdue, oubliJours, fails, next, nextPending = false, now }: HomeAnnunciatorProps) {
  const active = running.filter((run) => !run.queued);
  const queued = running.length - active.length;
  const live = active[0] ?? null;
  const unread = inbox?.length ?? 0;
  // « À décider » compte la file unique (ADR-0038) : questions, propositions, révisions et recettes, pas seulement la boîte CR.
  const decide = useDecide().state;
  const queue = decide.data;
  const toDecide = queue?.total ?? null;
  const lateToDecide = queue ? headCounts(queue.items, now, oubliJours).late : 0;
  const questionsOnly = queue !== null && queue.total > 0 && queue.byKind.question === queue.total;
  const fail = fails[0] ?? null;
  const pass = nextPassLabel(next ? { time: hm(next.at), actionLabel: next.action.label, inMinutes: (next.at - now) / 60_000 } : null);
  // Premier chargement seulement (#78) : la boîte n'a ni répondu ni échoué. Les voyants gardent leur vue ensuite.
  const { state } = useInbox();
  const link = useLinkState();
  const skeleton = useDelayedSkeleton(isWaiting(state.loading, state.data, state.error, link));
  // Le voyant « À décider » suit la file, pas la boîte : son squelette et son état viennent de `useDecide` (D188).
  const decideSkeleton = useDelayedSkeleton(isWaiting(decide.loading, decide.data, decide.error, link));

  return (
    <ul className="annun" aria-label="État en un coup d’œil">
      <Annunciator
        role="running"
        label="En cours"
        short="En cours"
        icon={glyph('EN_COURS')}
        value={
          <>
            {active.length}
            <small>/{MAX_RUNS}</small>
          </>
        }
        sub={live ? live.label : queued > 0 ? `${queued} en file` : 'aucun agent au travail'}
        lit={active.length > 0}
        aria={`${active.length} run${active.length > 1 ? 's' : ''} en cours sur ${MAX_RUNS}${queued > 0 ? `, ${queued} en file` : ''}`}
        to={live ? runPath(live.id) : `#${HOME_ANCHORS.running}`}
        skeleton={skeleton}
      />
      <Annunciator
        role="relire"
        label="À relire"
        short="Relire"
        icon={<ChatIcon />}
        value={inbox === null ? '—' : unread}
        sub={overdue > 0 ? `${overdue} en attente depuis plus de ${oubliJours} j` : 'aucun en retard'}
        lit={overdue > 0}
        aria={`${unread} CR à relire, ${overdue} en retard`}
        to={`#${HOME_ANCHORS.inbox}`}
        skeleton={skeleton}
      />
      <Annunciator
        role="decider"
        label="À décider"
        short="Décider"
        icon={glyph(questionsOnly ? 'A_REPONDRE' : 'A_VALIDER')}
        value={toDecide === null ? '—' : toDecide}
        sub={lateToDecide > 0 ? `${lateToDecide} en retard` : toDecide ? 'à décider' : 'rien à décider'}
        lit={(toDecide ?? 0) > 0}
        aria={
          toDecide
            ? `${toDecide} élément${toDecide > 1 ? 's' : ''} à décider${lateToDecide > 0 ? `, ${lateToDecide} en retard` : ''}`
            : 'rien à décider'
        }
        to={decidePath()}
        skeleton={decideSkeleton}
      />
      <Annunciator
        role="pannes"
        label="Pannes 24 h"
        short="Pannes"
        icon={glyph('PANNE')}
        value={fails.length}
        sub={fail ? fail.label : 'secteur calme'}
        lit={fails.length > 0}
        aria={`${fails.length} panne${fails.length > 1 ? 's' : ''} depuis 24 h`}
        to={`#${HOME_ANCHORS.pannes}`}
        skeleton={skeleton}
      />
      <Annunciator
        role="prochain"
        label="Prochain passage"
        short="Prochain"
        icon={<CalendarIcon />}
        value={next ? hm(next.at) : '—'}
        sub={pass ? `${pass.action} · ${pass.delay}` : 'aucun passage planifié'}
        lit={false}
        aria={next ? `prochain passage ${hm(next.at)}, ${next.action.label}, ${relIn(next.at, now)}` : 'aucun passage planifié'}
        to={next ? actionsPath() : dashboardPath()}
        skeleton={skeleton || nextPending}
        empty={nextBandEmpty(next, nextPending)}
      />
    </ul>
  );
}
