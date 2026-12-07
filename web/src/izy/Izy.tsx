// iZy vivant (M4, lot G ; porté dans « Le QG d'iZy » le 20 novembre 2026) : la miniature de la barre haute, son état,
// sa bulle et son menu.
//
// Sources : la boîte (`useInbox`), les runs EN_COURS (`useRuns`, même requête que la bande En cours), l'état du lien
// (`useLinkState`), les signaux sémantiques (`subscribeSignals`), persona.yaml (`/api/persona`, relu sur l'événement
// de bus `persona`) et les préférences (`prefs.ts`). La logique est dans `state.ts` et `persona.ts`, pures et testées ;
// ce composant n'ajoute que les minuteurs, le DOM et les gestes.
//
// Pont `pushInbox` : posé ici, dans un effet sur la réponse de la boîte. iZy est monté une seule fois, dans le
// bandeau, sur tous les écrans, et c'est son premier consommateur (`inbox_zero`, `debut_journee`, `cr_oublie`) ;
// `InboxProvider` ne connaît pas les signaux et reste inchangé. La réponse de la boîte ne change d'identité que
// quand son contenu change : un pont par nouvelle donnée, pas un par rendu.
//
// Gestes : ceux du dessin (`IzyFigure`, figure.css) : la pose change en 350 ms et iZy sursaute une fois à chaque
// changement d'état. Clignement (`blink.ts`, rétabli le 23 novembre 2026) : ce composant dit à l'horloge commune quand
// se taire (bulle affichée ou menu ouvert) et lui demande un double clignement au début de chaque réplique ; le grand
// iZy de l'accueil et la carte du run suivent la même horloge.
//
// Place (DESIGN.md, « Barre haute ») : miniature de 44 px à droite de la barre, avec « iZy · état » (masqué ≤ 820 px).
// Un clic ouvre son menu (réglages des bulles, du son et du thème, « Ce que j'ai dit ») : la maquette ramenait à l'accueil,
// mais le menu est le seul endroit des réglages de bulles et du volume (DESIGN.md, écart 17) ; décision de portage.
// L'état est publié dans `store.ts` pour les écrans qui posent iZy en grand (`useIzyView`).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { RunFilters, RunStatus } from '../api.ts';
import { installSoundUnlock } from '../finish/sound.ts';
import { statusLabel } from '../format.ts';
import { subscribe } from '../events.ts';
import { useLinkState, useRuns } from '../hooks.ts';
import { useInbox } from '../inbox.tsx';
import { usePaletteOpen } from '../palette.ts';
import { getPrefs, subscribePrefs } from '../prefs.ts';
import { formatVars, notifyPersonaReloaded, pushInbox, setSignalSettings, subscribeSignals, summarizeStatuses } from '../signals.ts';
import type { Signal } from '../signals.ts';
import { blinkTwice, setBlinkHeld } from './blink.ts';
import { Bubble } from './Bubble.tsx';
import { IZY_STATE_LABELS, IzyFigure, izyStateOf } from './IzyFigure.tsx';
import { IZY_EXPRESSION_LABELS } from './IzyFace.tsx';
import { IzyMenu } from './IzyMenu.tsx';
import type { SaidLine } from './IzyMenu.tsx';
import { countLines, createPersonaPicker, emptyPersona, festiveAllowed, loadPersona } from './persona.ts';
import type { PersonaPayload, PickOptions } from './persona.ts';
import {
  allowedAt, deriveIzy, dismissLine, emptyQueue, finishEvent, nextDeadline, offerLine, priorityOf, recentFinishes, releaseLine,
  silenceQueue,
} from './state.ts';
import type { BubbleLine, BubbleQueue, PersonaEvent, RecentFinish } from './state.ts';
import { publishIzy } from './store.ts';
import { seasonFestive } from './useSeason.ts';
import { toneOf } from './toneApi.ts';
import { cachedTone, refreshTone } from './toneStore.ts';
import './izy.css';

const RUNNING: RunFilters = { status: ['EN_COURS'] };
const MENU_ID = 'izy-menu';
const SAID_MAX = 10;
/** `cr_oublie` une fois par jour au plus, même d'un rechargement à l'autre. */
const FORGOTTEN_KEY = 'agenticos:izy:oubli';

const today = (): string => new Date().toDateString();

/** Action du run qui finit : celui du signal `run_fini`, ou celui d'un rattrapage d'un seul run. */
function actionOfRun(signal: Signal, runId: string | null): string | null {
  if (signal.run) return signal.run.actionId;
  return signal.runs?.find((run) => run.id === runId)?.actionId ?? null;
}

function readStorage(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Stockage bloqué : la règle tient pour cette session seulement.
  }
}

/** Ce qu'un signal demande de dire, avant le tirage ; null : rien à dire. */
interface Request {
  event: PersonaEvent;
  vars: Record<string, string | null>;
  statuses: RunStatus[];
  runId: string | null;
  toInbox: boolean;
  finish: boolean;
  options: PickOptions;
}

export function Izy() {
  const { state: inboxState } = useInbox();
  const inbox = inboxState.data;
  const link = useLinkState();
  const { data: running } = useRuns(RUNNING);
  const prefs = useSyncExternalStore(subscribePrefs, getPrefs);
  const paletteOpen = usePaletteOpen();

  const [persona, setPersona] = useState<PersonaPayload>(emptyPersona);
  const picker = useMemo(() => createPersonaPicker(undefined, emptyPersona(), { festive: seasonFestive }), []);
  const [queue, setQueueState] = useState<BubbleQueue>(emptyQueue);
  const queueRef = useRef(queue);
  const [menuOpen, setMenuOpen] = useState(false);
  const [said, setSaid] = useState<SaidLine[]>([]);
  const [offlineSince, setOfflineSince] = useState<number | null>(null);
  const [, setClock] = useState(0);
  const finishes = useRef<RecentFinish[]>([]);
  const seq = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);

  const held = paletteOpen || menuOpen;
  const heldRef = useRef(held);
  heldRef.current = held;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const updateQueue = useCallback((change: (q: BubbleQueue) => BubbleQueue) => {
    queueRef.current = change(queueRef.current);
    setQueueState(queueRef.current);
  }, []);

  // --- Mine et anneau -------------------------------------------------------------------------------------------

  useEffect(() => {
    if (link === 'offline') setOfflineSince((since) => since ?? Date.now());
    else setOfflineSince(null);
  }, [link]);

  const input = {
    now: Date.now(),
    link,
    offlineSince,
    inbox: inbox ? { total: inbox.total, items: inbox.items } : null,
    running: running?.items ?? [],
    panneHeures: persona.reglages.panne_heures,
  };
  const view = deriveIzy(input);
  const expressionRef = useRef(view.expression);
  expressionRef.current = view.expression;
  const deadline = nextDeadline(input);

  // Le temps seul change la mine (fin des 5 s de coupure, panne qui vieillit) : un minuteur sur la prochaine échéance.
  useEffect(() => {
    if (deadline === null) return undefined;
    const wait = Math.min(Math.max(0, deadline - Date.now()) + 50, 2 ** 31 - 1);
    const handle = setTimeout(() => setClock((n) => n + 1), wait);
    return () => clearTimeout(handle);
  }, [deadline]);

  // --- Pont vers les signaux ---------------------------------------------------------------------------------------

  useEffect(() => {
    if (inbox) pushInbox({ total: inbox.total, items: inbox.items });
  }, [inbox]);

  // --- Persona -----------------------------------------------------------------------------------------------------

  useEffect(() => {
    let alive = true;
    let loaded = false;
    let controller: AbortController | null = null;
    const load = async (announce: boolean): Promise<void> => {
      controller?.abort();
      const mine = new AbortController();
      controller = mine;
      try {
        const next = await loadPersona(fetch, mine.signal);
        if (!alive || mine.signal.aborted) return;
        loaded = true;
        picker.setPersona(next);
        setPersona(next);
        setSignalSettings({ oubliJours: next.reglages.oubli_jours, inactiviteMinutes: next.reglages.inactivite_minutes });
        if (announce) notifyPersonaReloaded(countLines(next));
      } catch {
        // Serveur injoignable : le prochain `hello` réessaie ; iZy se tait en attendant, sa mine suit toujours.
      }
    };
    void load(false);
    const unsubscribe = subscribe((event) => {
      if (event.type === 'persona') void load(true);
      else if (event.type === 'hello' && !loaded) void load(false);
    });
    return () => {
      alive = false;
      controller?.abort();
      unsubscribe();
    };
  }, [picker]);

  // --- Signaux → répliques ---------------------------------------------------------------------------------------

  const requestFor = useCallback((signal: Signal, now: number): Request | null => {
    const base = { statuses: [] as RunStatus[], runId: null as string | null, toInbox: false, finish: false, options: {} as PickOptions };
    const vars = formatVars(signal);
    switch (signal.name) {
      case 'run_lance':
        return { ...base, event: 'run_lance', vars, runId: signal.runId };
      case 'run_fini': {
        const status = signal.vars.statut;
        if (!status) return null;
        const recent = recentFinishes(finishes.current, now);
        finishes.current = [...recent, { at: now, status, runId: signal.runId ?? '' }];
        if (recent.length > 0) {
          const statuses = [...recent.map((f) => f.status), status];
          return {
            ...base,
            event: 'lot_termine',
            vars: { n: String(statuses.length), resume: summarizeStatuses(statuses) },
            statuses,
            toInbox: true,
            finish: true,
          };
        }
        const event = finishEvent(status);
        return event ? { ...base, event, vars, statuses: [status], runId: signal.runId, finish: true } : null;
      }
      case 'rattrapage': {
        const runs = signal.runs ?? [];
        if (runs.length === 1) {
          const [run] = runs;
          const event = finishEvent(run.status);
          if (!event) return null;
          const one = formatVars({
            ...signal,
            vars: {
              action: run.label || run.actionId, statut: run.status, statut_libelle: statusLabel(run.status), duree: run.durationMs,
              cout: run.costUsd, cause: run.cause, n_propositions: null, ...(run.resume ? { resume: run.resume } : {}),
            },
          });
          return { ...base, event, vars: one, statuses: [run.status], runId: run.id, finish: true };
        }
        if (runs.length === 0) return null;
        return { ...base, event: 'lot_termine', vars, statuses: runs.map((r) => r.status), toInbox: true, finish: true };
      }
      case 'debut_journee':
        return { ...base, event: signal.vars.n_cr ? 'debut_journee' : 'debut_journee_vide', vars };
      case 'cr_oublie':
        if (readStorage(FORGOTTEN_KEY) === today()) return null;
        return { ...base, event: 'cr_oublie', vars, runId: signal.runId, options: { jours: signal.vars.jours } };
      case 'inbox_zero':
      case 'inactivite':
      case 'lien_coupe':
      case 'lien_retabli':
      case 'persona_rechargee':
        return { ...base, event: signal.name, vars };
      default:
        return null;
    }
  }, []);

  // Ton d'iZy (ADR-0048) : lu au chargement, relu après chaque fin de run.
  useEffect(() => {
    void refreshTone();
  }, []);

  useEffect(
    () =>
      subscribeSignals((signal) => {
        const now = Date.now();
        const request = requestFor(signal, now);
        // Après une fin de run, le ton est relu pour les répliques suivantes, même quand la bulle est écartée par les
        // préférences (l'accueil tire aussi dans cette vue). La lecture est asynchrone : le tirage ci-dessous lit encore
        // la vue d'avant ce run.
        if (request?.finish) void refreshTone();
        if (!request || !allowedAt(prefsRef.current.bulles, request.event, request.statuses)) return;
        const tone = cachedTone();
        const text = picker.pick(request.event, request.vars, {
          ...request.options,
          festive: festiveAllowed(expressionRef.current, request.statuses),
          // Ton (ADR-0048) : celui de l'action pour une fin de run, celui de la semaine sinon ; vue d'avant ce run.
          ton: toneOf(tone, request.finish ? actionOfRun(signal, request.runId) : null),
        });
        if (text === null) return;
        seq.current += 1;
        const line: BubbleLine = {
          id: seq.current,
          event: request.event,
          text,
          priority: priorityOf(request.event, request.statuses),
          at: now,
          runId: request.runId,
          toInbox: request.toInbox,
          finish: request.finish,
        };
        updateQueue((q) => offerLine(q, line, now, heldRef.current));
      }),
    [picker, requestFor, updateQueue],
  );

  // Une réplique s'affiche : elle entre dans « Ce que j'ai dit », iZy cligne deux fois.
  const shown = queue.shown;
  useEffect(() => {
    if (!shown) return undefined;
    setSaid((list) => [...list, { id: shown.id, at: Date.now(), text: shown.text }].slice(-SAID_MAX));
    if (shown.event === 'cr_oublie') writeStorage(FORGOTTEN_KEY, today());
    blinkTwice();
    return undefined;
    // Une fois par réplique (par id), pas à chaque rendu.
  }, [shown?.id]);

  // Bulle affichée ou menu ouvert : pas de clignement de repos.
  const quiet = shown !== null || menuOpen;
  useEffect(() => {
    setBlinkHeld(quiet);
  }, [quiet]);
  useEffect(() => () => setBlinkHeld(false), []);

  // Bulles réglées sur « aucune » : silence immédiat.
  useEffect(() => {
    if (prefs.bulles === 'aucune') updateQueue(silenceQueue);
  }, [prefs.bulles, updateQueue]);

  // Palette et menu fermés : la réplique retenue passe, si elle a moins de 30 s.
  useEffect(() => {
    if (!held) updateQueue((q) => releaseLine(q, Date.now()));
  }, [held, updateQueue]);

  const closeBubble = useCallback(() => updateQueue((q) => dismissLine(q, Date.now(), heldRef.current)), [updateQueue]);

  // Échap : ferme la bulle quand elle a le focus, ou quand aucune modale n'est ouverte (sans voler la touche alors).
  useEffect(() => {
    if (!shown || menuOpen) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const inside = bubble.current?.contains(document.activeElement) ?? false;
      if (inside) {
        event.preventDefault();
        closeBubble();
        button.current?.focus({ preventScroll: true });
        return;
      }
      if (paletteOpen || document.querySelector('[aria-modal="true"]')) return;
      closeBubble();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shown, menuOpen, paletteOpen, closeBubble]);

  // --- Menu --------------------------------------------------------------------------------------------------------

  useEffect(() => installSoundUnlock(), []);

  const closeMenu = useCallback((refocus: boolean) => {
    setMenuOpen(false);
    if (refocus) button.current?.focus({ preventScroll: true });
  }, []);

  const mood = IZY_EXPRESSION_LABELS[view.expression];
  const robot = izyStateOf(view.expression);
  const stateName = IZY_STATE_LABELS[robot];

  useEffect(() => {
    publishIzy({ expression: view.expression, mark: view.mark, activity: view.activity, mood });
  });
  const personaErrors = persona.erreurs.filter((issue) => issue.level === 'error').length;

  return (
    <div className="izy" data-expression={view.expression} data-izy={robot}>
      <button
        ref={button}
        type="button"
        className="izy__button"
        aria-label={`iZy, ${stateName} : ${mood}. Ouvrir son menu`}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? MENU_ID : undefined}
        onClick={() => {
          // Ouvrir le menu fait taire la bulle affichée : sa phrase reste dans « Ce que j'ai dit ».
          if (!menuOpen) updateQueue((q) => ({ ...q, shown: null }));
          setMenuOpen(!menuOpen);
        }}
      >
        <IzyFigure state={robot} mark={view.mark} blink />
        <span className="izy__name" aria-hidden="true">
          iZy · {stateName}
        </span>
      </button>
      <Bubble ref={bubble} line={shown} onClose={closeBubble} />
      {menuOpen ? (
        <IzyMenu
          id={MENU_ID}
          mood={mood}
          said={said}
          personaErrors={personaErrors}
          silent={countLines(persona) === 0}
          anchor={button}
          onClose={closeMenu}
        />
      ) : null}
    </div>
  );
}
