// iZy vivant (M4, lot G) : le logo du bandeau, sa mine, son anneau, sa bulle et son menu.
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
// Gestes (tous éteints en mouvement réduit : la mine change sans transition, ni clignement ni saut) :
//   - clignement au repos (D12) : mines neutre et concentre, onglet visible, bulle et menu fermés, une fois toutes
//     les 12 à 30 s (intervalle aléatoire), yeux à 10 % de hauteur pendant 140 ms ;
//   - double clignement unique au début d'une réplique ;
//   - saut unique de 4 px (ressort de « glisser ») au passage à content.
import { useAnimate, useReducedMotion } from 'motion/react';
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
import { Bubble } from './Bubble.tsx';
import { IZY_EXPRESSION_LABELS, IzyFace } from './IzyFace.tsx';
import { IzyMenu } from './IzyMenu.tsx';
import type { SaidLine } from './IzyMenu.tsx';
import { countLines, createPersonaPicker, emptyPersona, loadPersona } from './persona.ts';
import type { PersonaPayload, PickOptions } from './persona.ts';
import {
  allowedAt, deriveIzy, dismissLine, emptyQueue, finishEvent, nextDeadline, offerLine, priorityOf, recentFinishes, releaseLine,
  silenceQueue,
} from './state.ts';
import type { BubbleLine, BubbleQueue, PersonaEvent, RecentFinish } from './state.ts';
import './izy.css';

const RUNNING: RunFilters = { status: ['EN_COURS'] };
const MENU_ID = 'izy-menu';
const SAID_MAX = 10;
const BLINK_MS = 140;
const BLINK_GAP_MS = 110;
const BLINK_MIN_MS = 12_000;
const BLINK_SPAN_MS = 18_000;
/** `cr_oublie` une fois par jour au plus, même d'un rechargement à l'autre. */
const FORGOTTEN_KEY = 'agenticos:izy:oubli';

const today = (): string => new Date().toDateString();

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
  const still = useReducedMotion() === true;

  const [persona, setPersona] = useState<PersonaPayload>(emptyPersona);
  const picker = useMemo(() => createPersonaPicker(), []);
  const [queue, setQueueState] = useState<BubbleQueue>(emptyQueue);
  const queueRef = useRef(queue);
  const [menuOpen, setMenuOpen] = useState(false);
  const [said, setSaid] = useState<SaidLine[]>([]);
  const [blink, setBlink] = useState(false);
  const [offlineSince, setOfflineSince] = useState<number | null>(null);
  const [, setClock] = useState(0);
  const finishes = useRef<RecentFinish[]>([]);
  const seq = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [hop, animateHop] = useAnimate<HTMLSpanElement>();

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
              cout: run.costUsd, cause: run.cause, n_propositions: null,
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

  useEffect(
    () =>
      subscribeSignals((signal) => {
        const now = Date.now();
        const request = requestFor(signal, now);
        if (!request || !allowedAt(prefsRef.current.bulles, request.event, request.statuses)) return;
        const text = picker.pick(request.event, request.vars, request.options);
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
    if (still) return undefined;
    const timers = [
      setTimeout(() => setBlink(true), 0),
      setTimeout(() => setBlink(false), BLINK_MS),
      setTimeout(() => setBlink(true), BLINK_MS + BLINK_GAP_MS),
      setTimeout(() => setBlink(false), BLINK_MS * 2 + BLINK_GAP_MS),
    ];
    return () => {
      for (const t of timers) clearTimeout(t);
      setBlink(false);
    };
    // Une fois par réplique (par id), pas à chaque rendu.
  }, [shown?.id]);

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

  // --- Gestes ------------------------------------------------------------------------------------------------------

  // Clignement au repos (D12) : un seul par intervalle aléatoire de 12 à 30 s, jamais deux de suite.
  const canBlink = !still && !shown && !menuOpen && (view.expression === 'neutre' || view.expression === 'concentre');
  useEffect(() => {
    if (!canBlink) return undefined;
    let open: ReturnType<typeof setTimeout> | undefined;
    let next: ReturnType<typeof setTimeout>;
    const schedule = (): void => {
      next = setTimeout(() => {
        if (document.visibilityState === 'visible') {
          setBlink(true);
          open = setTimeout(() => setBlink(false), BLINK_MS);
        }
        schedule();
      }, BLINK_MIN_MS + Math.random() * BLINK_SPAN_MS);
    };
    schedule();
    return () => {
      clearTimeout(next);
      clearTimeout(open);
      setBlink(false);
    };
  }, [canBlink]);

  // Passage à content : un saut unique de 4 px.
  const previous = useRef(view.expression);
  useEffect(() => {
    const before = previous.current;
    previous.current = view.expression;
    if (still || view.expression !== 'content' || before === 'content' || !hop.current) return;
    const spring = { type: 'spring', stiffness: 380, damping: 34 } as const;
    void (async () => {
      await animateHop(hop.current, { y: -4 }, spring);
      await animateHop(hop.current, { y: 0 }, spring);
    })();
  }, [view.expression, still, hop, animateHop]);

  // --- Menu --------------------------------------------------------------------------------------------------------

  useEffect(() => installSoundUnlock(), []);

  const closeMenu = useCallback((refocus: boolean) => {
    setMenuOpen(false);
    if (refocus) button.current?.focus({ preventScroll: true });
  }, []);

  const mood = IZY_EXPRESSION_LABELS[view.expression];
  const personaErrors = persona.erreurs.filter((issue) => issue.level === 'error').length;

  return (
    <div className="izy" data-blink={blink ? '' : undefined} data-expression={view.expression}>
      <button
        ref={button}
        type="button"
        className="izy__button"
        aria-label={`iZy : ${mood}`}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? MENU_ID : undefined}
        onClick={() => {
          // Ouvrir le menu fait taire la bulle affichée : sa phrase reste dans « Ce que j'ai dit ».
          if (!menuOpen) updateQueue((q) => ({ ...q, shown: null }));
          setMenuOpen(!menuOpen);
        }}
      >
        <span ref={hop} className="izy__hop">
          <IzyFace expression={view.expression} mark={view.mark} activity={view.activity} tone="shell" />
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
