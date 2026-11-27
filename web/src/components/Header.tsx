import { useMemo, useSyncExternalStore } from 'react';
import type { RunFilters, RunStatus } from '../api.ts';
import { useRuns } from '../hooks.ts';
import { useInbox } from '../inbox.tsx';
import { SeasonGarland } from '../izy/Garland.tsx';
import { Izy } from '../izy/Izy.tsx';
import { openPalette, shortcutHint } from '../palette.ts';
import { getPrefs, setSound, subscribePrefs } from '../prefs.ts';
import { actionsPath, historyPath, homePath, runPath, subjectsPath, useRoute } from '../routes.ts';
import { toggleTheme, useTheme } from '../theme.ts';
import { BrandLogo, CommandIcon, GridIcon, HomeIcon, ListIcon, MoonIcon, PulseIcon, SoundOffIcon, SoundOnIcon, SunIcon } from './Icons.tsx';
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
  /** Libellé court visible (masqué ≤ 1560 px). */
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
 * De gauche à droite : marque, onglets (Accueil, Run en direct, Actions, Sujets, Historique), sur les écrans autres que
 * l'accueil trois compteurs biaisés (en cours, à relire, pannes 24 h), la place réservée `.topbar__slot` (bulle
 * d'iZy aujourd'hui, toast logé sur l'accueil large demain), puis iZy en miniature, « Commandes Ctrl K », le son
 * (`aria-pressed`) et le thème. `data-route` sur la barre : l'écran courant, pour une règle propre à un écran
 * (l'accueil masquera la miniature quand il posera iZy en grand).
 *
 * L'onglet « Run en direct » mène au run en cours (losange EN_COURS sur l'onglet), sinon au dernier run ; sans aucun
 * run il reste visible mais indisponible.
 */
export function Header() {
  const route = useRoute();
  const { state } = useInbox();
  const prefs = useSyncExternalStore(subscribePrefs, getPrefs, getPrefs);
  const { scheme } = useTheme();
  const running = useRuns(RUNNING).data?.items ?? [];
  const latest = useRuns(LATEST).data?.items[0] ?? null;
  const from = dayAgo();
  const failingFilters = useMemo<RunFilters>(() => ({ status: FAILING, from, limit: 1 }), [from]);
  const failures = useRuns(failingFilters).data?.total ?? 0;

  const unread = state.data?.total ?? 0;
  const active = running.filter((run) => !run.queued);
  const live = active[0] ?? running[0] ?? null;
  const runTarget = live ?? latest;
  const inHome = route.name === 'home';
  const hint = shortcutHint();
  const soundOn = prefs.son.actif;

  return (
    <header className="topbar" data-route={route.name}>
      <div className="topbar__inner">
        <Link to={homePath()} className="brand" aria-label="iZy OS, accueil">
          <BrandLogo />
          <span className="brand__name">
            iZy <b>OS</b>
          </span>
        </Link>
        <nav className="nav" aria-label="Écrans">
          <Link to={homePath()} className="nav__link" current={inHome}>
            <HomeIcon />
            <span className="nav__text">Accueil</span>
          </Link>
          {runTarget ? (
            <Link to={runPath(runTarget.id)} className="nav__link" current={route.name === 'run'} data-live={live ? 'true' : undefined}>
              <PulseIcon />
              <span className="nav__text">
                Run<span className="nav__long">&nbsp;en direct</span>
              </span>
              {live ? <span className="nav__live" aria-label="un run est en cours" role="img" /> : null}
            </Link>
          ) : (
            <span className="nav__link" aria-disabled="true" title="Aucun run pour l’instant">
              <PulseIcon />
              <span className="nav__text">
                Run<span className="nav__long">&nbsp;en direct</span>
              </span>
            </span>
          )}
          <Link to={actionsPath()} className="nav__link" current={route.name === 'actions' || route.name === 'action'}>
            <GridIcon />
            <span className="nav__text">Actions</span>
          </Link>
          <Link to={subjectsPath()} className="nav__link" current={route.name === 'subjects' || route.name === 'subject'}>
            <FolderIcon />
            <span className="nav__text">Sujets</span>
          </Link>
          <Link to={historyPath()} className="nav__link" current={route.name === 'history'}>
            <ListIcon />
            <span className="nav__text">Historique</span>
          </Link>
        </nav>
        {inHome ? null : (
          <div className="topbar__counters" role="group" aria-label="État en un coup d’œil">
            <Counter
              to={live ? runPath(live.id) : homePath()}
              status="EN_COURS"
              value={active.length}
              label="en cours"
              aria={`${active.length} run${active.length > 1 ? 's' : ''} en cours`}
            />
            <Counter to={homePath()} status="OK" value={unread} label="à relire" aria={`${unread} CR à relire`} />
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
