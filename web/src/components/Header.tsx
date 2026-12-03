import { useMemo, useRef, useSyncExternalStore } from 'react';
import type { RunFilters, RunStatus } from '../api.ts';
import { useRuns } from '../hooks.ts';
import { useDecide } from '../decide.tsx';
import { decidePath, rereadOutsideQueue } from '../decideModel.ts';
import { useInbox } from '../inbox.tsx';
import { SeasonGarland } from '../izy/Garland.tsx';
import { Izy } from '../izy/Izy.tsx';
import { openPalette, shortcutHint } from '../palette.ts';
import { getPrefs, setSound, subscribePrefs } from '../prefs.ts';
import { actionsPath, dashboardPath, historyPath, homePath, isActionsTab, runPath, subjectsPath, useRoute } from '../routes.ts';
import { toggleTheme, useTheme } from '../theme.ts';
import { useTopbarFit } from '../topbarFit.ts';
import { AutonomyPill } from './AutonomyPill.tsx';
import { BrandLogo, CommandIcon, DecideIcon, GridIcon, HomeIcon, ListIcon, MoonIcon, PulseIcon, SoundOffIcon, SoundOnIcon, SunIcon, TodayIcon } from './Icons.tsx';
import { Link } from './Link.tsx';
import { FolderIcon } from './SubjectIcons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

const RUNNING: RunFilters = { status: ['EN_COURS'] };
const LATEST: RunFilters = { limit: 1 };
const FAILING: RunStatus[] = ['PANNE', 'ECHEC', 'TIMEOUT'];
const HOUR_MS = 3_600_000;

/** Début de la fenêtre « pannes 24 h », arrondi à l'heure : la requête ne change qu'une fois par heure. */
function dayAgo(): string {
  const now = Date.now();
  return new Date(Math.floor((now - 24 * HOUR_MS) / HOUR_MS) * HOUR_MS).toISOString();
}

interface CounterProps {
  to: string;
  status: RunStatus;
  value: number;
  /** Libellé court visible (masqué au premier palier de resserrement de la barre, et sous 881 px). */
  label: string;
  /** Phrase complète pour les lecteurs d'écran. */
  aria: string;
  alarm?: boolean;
}

/** Compteur biaisé de la barre haute (hors accueil) : pictogramme, chiffre, libellé. */
function Counter({ to, status, value, label, aria, alarm = false }: CounterProps) {
  return (
    <Link to={to} className="topbar__counter" data-status={status} data-alarm={alarm ? 'true' : undefined} aria-label={aria}>
      <span className="topbar__counter-in">
        <StatusGlyph status={status} />
        <b className="num">{value}</b>
        <span className="topbar__counter-label">{label}</span>
      </span>
    </Link>
  );
}

/**
 * Barre haute (DESIGN.md, « Barre haute » et Layout « Cadre commun ») : collante, 64 px, fond de page translucide.
 * De gauche à droite : marque, onglets (Aujourd'hui, Dashboard, Décider, Run en direct, Actions, Sujets, Historique), sur les écrans
 * autres que Aujourd'hui et Dashboard quatre compteurs biaisés (en cours, à décider, à relire, pannes 24 h), la place réservée `.topbar__slot` (bulle
 * d'iZy aujourd'hui, toast logé sur l'accueil large demain), puis iZy en miniature, « Commandes Ctrl K », le son
 * (`aria-pressed`) et le thème. `data-route` sur la barre : l'écran courant, pour une règle propre à un écran
 * (l'accueil masquera la miniature quand il posera iZy en grand).
 *
 * L'onglet « Décider » porte un losange magenta tant que la file des décisions (ADR-0038) n'est pas vide. « À relire » ne
 * compte que les CR non lus hors de cette file (D188).
 *
 * L'onglet « Run en direct » mène au run en cours (losange EN_COURS sur l'onglet), sinon au dernier run ; sans aucun
 * run il reste visible mais indisponible.
 */
export function Header() {
  const route = useRoute();
  const { state } = useInbox();
  const queue = useDecide().state.data;
  const prefs = useSyncExternalStore(subscribePrefs, getPrefs, getPrefs);
  const { scheme } = useTheme();
  const running = useRuns(RUNNING).data?.items ?? [];
  const latest = useRuns(LATEST).data?.items[0] ?? null;
  const from = dayAgo();
  const failingFilters = useMemo<RunFilters>(() => ({ status: FAILING, from, limit: 1 }), [from]);
  const failures = useRuns(failingFilters).data?.total ?? 0;

  const toDecide = queue?.total ?? 0;
  // Tant que la file n'a pas répondu, « à relire » garde le total de la boîte (le compteur ne saute pas à la réponse).
  const unread = state.data ? (queue ? rereadOutsideQueue(state.data.items, queue) : state.data.total) : 0;
  const active = running.filter((run) => !run.queued);
  const live = active[0] ?? running[0] ?? null;
  const runTarget = live ?? latest;
  // Aujourd'hui et Dashboard : pas de compteurs dans la barre (maquette validée de #48 ; le Dashboard les porte en grand).
  const inHome = route.name === 'home' || route.name === 'dashboard';
  const hint = shortcutHint();
  const soundOn = prefs.son.actif;
  // Paliers de resserrement au-dessus de 880 px (#158) : la barre mesure son propre débordement.
  const innerRef = useRef<HTMLDivElement>(null);
  useTopbarFit(innerRef);

  return (
    <header className="topbar" data-route={route.name}>
      <div className="topbar__inner" ref={innerRef}>
        <Link to={homePath()} className="brand" aria-label="iZy OS, accueil">
          <BrandLogo />
          <span className="brand__name">
            iZy <b>OS</b>
          </span>
        </Link>
        <nav className="nav" aria-label="Écrans">
          <Link to={homePath()} className="nav__link" title="Aujourd’hui" current={route.name === 'home'}>
            <TodayIcon />
            <span className="nav__text">Aujourd’hui</span>
          </Link>
          <Link to={dashboardPath()} className="nav__link" title="Dashboard" current={route.name === 'dashboard'}>
            <HomeIcon />
            <span className="nav__text">Dashboard</span>
          </Link>
          <Link
            to={decidePath()}
            className="nav__link"
            title="Décider"
            current={route.name === 'decide'}
            aria-label={toDecide > 0 ? `Décider, ${toDecide} à décider` : undefined}
          >
            <DecideIcon />
            <span className="nav__text">Décider</span>
            {toDecide > 0 ? <span className="nav__decide" aria-hidden="true" /> : null}
          </Link>
          {runTarget ? (
            <Link to={runPath(runTarget.id)} className="nav__link nav__run" title="Run en direct" current={route.name === 'run'} data-live={live ? 'true' : undefined}>
              <PulseIcon />
              <span className="nav__text">
                Run<span className="nav__long">&nbsp;en direct</span>
              </span>
              {live ? <span className="nav__live" aria-label="un run est en cours" role="img" /> : null}
            </Link>
          ) : (
            <span className="nav__link nav__run" aria-disabled="true" title="Aucun run pour l’instant">
              <PulseIcon />
              <span className="nav__text">
                Run<span className="nav__long">&nbsp;en direct</span>
              </span>
            </span>
          )}
          <Link to={actionsPath()} className="nav__link" title="Actions" current={isActionsTab(route)}>
            <GridIcon />
            <span className="nav__text">Actions</span>
          </Link>
          <Link to={subjectsPath()} className="nav__link" title="Sujets" current={route.name === 'subjects' || route.name === 'subject'}>
            <FolderIcon />
            <span className="nav__text">Sujets</span>
          </Link>
          <Link to={historyPath()} className="nav__link" title="Historique" current={route.name === 'history'}>
            <ListIcon />
            <span className="nav__text">Historique</span>
          </Link>
        </nav>
        {inHome ? null : (
          <div className="topbar__counters" role="group" aria-label="État en un coup d’œil">
            <Counter
              to={live ? runPath(live.id) : dashboardPath()}
              status="EN_COURS"
              value={active.length}
              label="en cours"
              aria={`${active.length} run${active.length > 1 ? 's' : ''} en cours`}
            />
            <Counter
              to={decidePath()}
              status="A_VALIDER"
              value={toDecide}
              label="à décider"
              aria={`${toDecide} élément${toDecide > 1 ? 's' : ''} à décider`}
            />
            <Counter to={dashboardPath()} status="OK" value={unread} label="à relire" aria={`${unread} CR à relire`} />
            <Counter
              to={historyPath('?status=PANNE,ECHEC,TIMEOUT&period=24h')}
              status="PANNE"
              value={failures}
              label="pannes 24 h"
              aria={`${failures} panne${failures > 1 ? 's' : ''} depuis 24 h`}
              alarm={failures > 0}
            />
          </div>
        )}
        <div className="topbar__slot" />
        <div className="topbar__tools">
          <AutonomyPill />
          <Izy />
          <button type="button" className="btn btn--sm topbar__cmd" onClick={openPalette} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
            <CommandIcon />
            <span className="topbar__cmd-label">Commandes</span>
            <kbd className="kbd" aria-hidden="true">
              {hint.keys.join(' ')}
            </kbd>
          </button>
          <button
            type="button"
            className="btn btn--sm btn--icon topbar__sound"
            aria-pressed={soundOn}
            aria-label={`Son de fin de run : ${soundOn ? 'activé' : 'coupé'}`}
            title={soundOn ? 'Couper le son de fin de run' : 'Activer le son de fin de run'}
            onClick={() => setSound(!soundOn)}
          >
            {soundOn ? <SoundOnIcon /> : <SoundOffIcon />}
          </button>
          <button
            type="button"
            className="btn btn--sm btn--icon"
            aria-label={scheme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
            title={scheme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
            onClick={toggleTheme}
          >
            {scheme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
      </div>
      <SeasonGarland />
    </header>
  );
}
