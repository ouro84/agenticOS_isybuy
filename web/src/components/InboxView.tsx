// Dashboard, l'ancien accueil (« Le QG d'iZy », DESIGN.md, Layout > Accueil ; maquette `v2.html`, écran `#accueil`), servi
// sur `/dashboard` depuis #48 : `/` est l'écran « Aujourd'hui » (TodayView). Ordre de lecture
// imposé : ce qui tourne, ce qui attend, les pannes, ce qui va tourner.
//
// 1. Annonciateur : cinq voyants (En cours, À relire, À valider, Pannes 24 h, Prochain passage).
// 2. Trois colonnes `1.3fr / 1fr / 0.95fr` : En cours (iZy en grand, sa bulle, le run suivi, la frise
//    « Aujourd'hui ») | À relire (seuil d'urgence, groupes de la boîte, inbox zero) | Pannes, À venir, déclencheurs
//    cloud. ≤ 1400 px : deux colonnes, la troisième passe dessous ; ≤ 900 px : une colonne (home.css).
//
// Tout vient de l'API : la boîte (`useInbox`), les runs EN_COURS, les runs de la semaine (frise, pannes, relances),
// les actions (passages planifiés, déclencheurs), persona.yaml (seuil d'oubli, répliques). Le composant garde son nom
// (route `/dashboard`, App.tsx) : il est l'ancienne Boîte CR, dont il reprend les comportements (dernière visite, CR arrivés
// sous les yeux, relecture au retour, inbox zero joué une fois par passage à zéro).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { InboxItem, RunFilters } from '../api.ts';
import { useActions, useAutonomy, useRuns } from '../hooks.ts';
import { AutonomyStrip } from './AutonomyBits.tsx';
import { DAY_MS, arrival, isFailing, localDayKey, passages, startOf, useNow, usePersona } from '../homeData.ts';
import { useInbox } from '../inbox.tsx';
import { useDecide } from '../decide.tsx';
import { outsideQueue } from '../decideModel.ts';
import { Snowfall } from '../izy/Snowfall.tsx';
import { snowKeyAfter } from '../izy/snowModel.ts';
import { getInboxVisit, touchInboxVisit } from '../prefs.ts';
import { screenTitleRef } from '../routes.ts';
import { useScreenError } from '../healthState.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { HomeAnnunciator } from './HomeAnnunciator.tsx';
import { HomeInbox } from './HomeInbox.tsx';
import { HomeMission } from './HomeMission.tsx';
import { HomeSubjects } from './HomeSubjects.tsx';
import { hasTodoProvider } from '../skeletons/homeTemplates.ts';
import { HomeTodo } from './HomeTodo.tsx';
import { HomeNext } from './HomeNext.tsx';
import { HomePannes } from './HomePannes.tsx';
import { TriggerCards } from './TriggerCards.tsx';
import '../home.css';

const RUNNING: RunFilters = { status: ['EN_COURS'] };
const HOUR_MS = 3_600_000;
const NOW_TICK_MS = 30_000;

/**
 * Dernière ouverture de l'accueil (D14) : lue une fois à l'arrivée (c'est elle qui allume la marque « nouveau » des
 * groupes d'« À relire »), puis remise à l'heure à l'arrivée, quand l'onglet passe en arrière-plan et au départ.
 */
function useVisit(): number | null {
  const [visit] = useState(() => getInboxVisit());
  useEffect(() => {
    touchInboxVisit();
    const onHide = (): void => {
      if (document.visibilityState === 'hidden') touchInboxVisit();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      touchInboxVisit();
    };
  }, []);
  return visit;
}

/** Ids arrivés pendant que l'accueil est affiché (pas ceux du premier chargement) : leur ligne joue « frais ». */
function useArrivals(items: InboxItem[] | null): ReadonlySet<string> {
  const known = useRef<Set<string> | null>(null);
  const arrived = useRef(new Set<string>());
  if (items) {
    if (known.current === null) known.current = new Set(items.map((item) => item.id));
    else
      for (const item of items) {
        if (!known.current.has(item.id)) {
          known.current.add(item.id);
          arrived.current.add(item.id);
        }
      }
  }
  return arrived.current;
}

/**
 * Toast logé dans la barre haute sur l'accueil large (DESIGN.md, « Toasts », écarts 1 et 2) : la place vient de la
 * grille de la barre, pas d'une coordonnée. On mesure `.topbar__slot` (entre les onglets et les commandes) et on la
 * publie sur `<html>` (`data-home-toast`, `--home-toast-x`, `--home-toast-w`) ; toast.css s'en sert à partir de
 * 1680 px. Rien n'est publié hors de l'accueil.
 */
function useToastSlot(): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const slot = document.querySelector<HTMLElement>('.topbar__slot');
    if (!slot) return undefined;
    const publish = (): void => {
      const box = slot.getBoundingClientRect();
      root.style.setProperty('--home-toast-x', `${Math.round(box.left)}px`);
      root.style.setProperty('--home-toast-w', `${Math.round(box.width)}px`);
      root.setAttribute('data-home-toast', '');
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(slot);
    window.addEventListener('resize', publish);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', publish);
      root.removeAttribute('data-home-toast');
      root.style.removeProperty('--home-toast-x');
      root.style.removeProperty('--home-toast-w');
    };
  }, []);
}

export function InboxView() {
  const autonomy = useAutonomy();
  const { state, refresh, zeroPlayed } = useInbox();
  const { data, error, loading } = state;
  const screenError = useScreenError(error, 'L’accueil n’a pas pu être lu.');
  const now = useNow(NOW_TICK_MS);
  const persona = usePersona();
  const visit = useVisit();
  const arrivals = useArrivals(data?.items ?? null);
  useToastSlot();

  const running = useRuns(RUNNING).data?.items ?? [];
  // Runs des sept derniers jours : frise du jour, pannes 24 h et 7 jours, relances. La requête change une fois par jour.
  const weekFrom = localDayKey(now - 7 * DAY_MS);
  const recentFilters = useMemo<RunFilters>(() => ({ from: weekFrom, limit: 1000 }), [weekFrom]);
  const recentQuery = useRuns(recentFilters);
  const recent = useMemo(() => [...(recentQuery.data?.items ?? [])].sort((a, b) => startOf(b) - startOf(a)), [recentQuery.data]);
  const actions = useActions();

  // Retour à l'accueil : lecture immédiate, sans attendre le prochain tick de 5 s.
  useEffect(() => {
    refresh();
  }, [refresh]);

  const oubliJours = persona.reglages.oubli_jours > 0 ? persona.reglages.oubli_jours : 3;
  // « À relire » ne garde que le reste (D188) : un élément de la file « À décider » n'est compté qu'une fois, dans la file.
  const queue = useDecide().state.data;
  const items = useMemo(() => (data ? outsideQueue(data.items, queue) : null), [data, queue]);
  const overdue = useMemo(
    () =>
      (items ?? [])
        .filter((item) => item.readAt === null && now - arrival(item) > oubliJours * DAY_MS)
        .sort((a, b) => arrival(a) - arrival(b)),
    [items, now, oubliJours],
  );
  const fails = recent.filter((run) => isFailing(run.status) && now - startOf(run) < 24 * HOUR_MS);
  const olderFails = recent.filter((run) => isFailing(run.status) && now - startOf(run) >= 24 * HOUR_MS).length;
  const planned = useMemo(() => passages(actions.data?.items ?? [], now), [actions.data, now]);

  // Inbox zero : iZy joue ses confettis une fois par passage à zéro (pas à chaque retour sur l'accueil).
  const [zeroKey, setZeroKey] = useState(0);
  const zeroArmed = useRef(!zeroPlayed.current);
  useEffect(() => {
    if (!data || error) return;
    if (data.total > 0) zeroArmed.current = true;
    else if (zeroArmed.current) {
      zeroArmed.current = false;
      setZeroKey((key) => key + 1);
    }
  }, [data, error]);

  // Neige (#82) : retombe chaque fois que la boîte passe à l'affichage de l'inbox zero (page montée avec une boîte lue
  // et vide, ou passage de non vide à vide), pas à chaque relecture tant qu'elle reste vide.
  const [snowKey, setSnowKey] = useState(0);
  const previousEmpty = useRef<boolean | null>(null);
  const emptyNow = !data || error ? null : data.total === 0;
  useEffect(() => {
    if (emptyNow === null) return;
    const before = previousEmpty.current;
    previousEmpty.current = emptyNow;
    setSnowKey((key) => snowKeyAfter(before, emptyNow, key));
  }, [emptyNow]);

  return (
    <main className="page page--home">
      <h1 className="visually-hidden" ref={screenTitleRef} tabIndex={-1}>
        Dashboard
      </h1>

      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}

      <HomeAnnunciator
        running={running}
        inbox={items}
        overdue={overdue.length}
        oubliJours={oubliJours}
        fails={fails}
        next={planned[0] ?? null}
        nextPending={actions.loading && !actions.data && !actions.error}
        now={now}
      />

      <AutonomyStrip state={autonomy.data} onChanged={autonomy.reload} />

      <HomeTodo provided={hasTodoProvider(actions.data?.items)} />
      <HomeSubjects />

      <div className="home-grid">
        <HomeMission running={running} recent={recent} persona={persona} inbox={items} overdue={overdue} zeroKey={zeroKey} now={now} />
        <HomeInbox
          items={loading && !data ? null : items}
          failed={error !== null}
          overdue={overdue}
          oubliJours={oubliJours}
          visit={visit}
          arrivals={arrivals}
          zeroPlayed={zeroPlayed}
          refresh={refresh}
          now={now}
        />
        <div className="home-side">
          <HomePannes fails={fails} older={olderFails} recent={recent} now={now} />
          <HomeNext passages={planned} scheduler={actions.data?.scheduler ?? null} now={now} />
          <TriggerCards />
        </div>
      </div>
      <Snowfall playKey={snowKey} />
    </main>
  );
}
