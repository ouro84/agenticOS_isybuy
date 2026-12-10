// Bulle d'iZy en tête de l'Accueil (DESIGN.md, « Bulle d'iZy » ; une seule bulle, ADR-0059) : bouton, angle qui pointe
// vers iZy, Barlow 17 px. Un clic passe à la réplique suivante. Les répliques viennent de persona.yaml (`/api/persona`),
// jamais du code : la bulle tire dans la banque qui colle à la situation (run en cours, CR oublié, rien à relire, début
// de journée). Un signal (`run_lance`, `run_fini`) impose sa réplique 9 s, puis le cycle reprend.
//
// Tour guidé (#226, D522) : tant que ce navigateur n'a ni vu ni refusé le tour, la bulle le propose à la place de la
// réplique, avec trois boutons (« Visiter », « Plus tard », « Non merci ») ; elle n'est plus alors un bouton. Quand la
// proposition ne reviendra plus, la bulle dit où retrouver le tour, jusqu'au prochain clic ou pendant 18 s.
//
// Sur l'Accueil, la bulle en bandeau de la miniature de la barre se tait (styles.css) : celle-ci la remplace. Elle ne
// s'annonce pas (`aria-live` coupé) : le toast de fin de run annonce déjà l'événement.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { InboxItem, RunSummary } from '../api.ts';
import { plural } from '../format.ts';
import { createPersonaPicker, festiveAllowed } from '../izy/persona.ts';
import type { PersonaPayload } from '../izy/persona.ts';
import { finishEvent } from '../izy/state.ts';
import { SaidText } from '../izy/SaidText.tsx';
import { toneOf } from '../izy/toneApi.ts';
import { cachedTone, subscribeTone } from '../izy/toneStore.ts';
import type { PersonaEvent } from '../izy/state.ts';
import { getIzy, useIzyView } from '../izy/store.ts';
import { seasonFestive } from '../izy/useSeason.ts';
import { formatVars, subscribeSignals } from '../signals.ts';
import { TOUR_NOTICE, TOUR_PROPOSAL } from '../tour/steps.ts';
import { tourStore, useTour } from '../tour/tourState.ts';

/** Durée d'une réplique imposée par un événement (DESIGN.md, « Bulle d'iZy »). */
const IMPOSED_MS = 9000;

interface HomeBubbleProps {
  persona: PersonaPayload;
  live: RunSummary | null;
  /** CR non lus, les plus anciens d'abord. */
  inbox: InboxItem[] | null;
  /** CR en attente au-delà du seuil d'oubli, les plus anciens d'abord. */
  overdue: InboxItem[];
}

type Candidate = { event: PersonaEvent; vars: Record<string, string | null>; jours?: number };

export function HomeBubble({ persona, live, inbox, overdue }: HomeBubbleProps) {
  const izy = useIzyView();
  const picker = useMemo(() => createPersonaPicker(Math.random, undefined, { festive: seasonFestive }), []);
  picker.setPersona(persona);
  // La mine d'iZy se lit au rendu : à l'ouverture de l'accueil le magasin dit d'abord « neutre » puis « panne » ; la
  // réplique d'ambiance est retirée quand l'autorisation de fête bascule (jamais de fête pendant une panne).
  const festiveOk = festiveAllowed(izy.expression);

  // Répliques d'ambiance qui collent à la situation, dans l'ordre où le clic les fait défiler.
  const candidates = useMemo<Candidate[]>(() => {
    const out: Candidate[] = [];
    if (live) out.push({ event: 'run_lance', vars: { action: live.label } });
    if (overdue.length > 0) {
      const oldest = overdue[0];
      const jours = Math.floor((Date.now() - Date.parse(oldest.endedAt ?? oldest.createdAt)) / 86_400_000);
      out.push({ event: 'cr_oublie', vars: { action: oldest.label, jours: String(jours) }, jours });
    }
    if (inbox !== null && inbox.length === 0) out.push({ event: 'inbox_zero', vars: {} });
    if (inbox !== null && inbox.length > 0) out.push({ event: 'debut_journee', vars: { n_cr: plural(inbox.length, 'CR', 'CR') } });
    if (!live) out.push({ event: 'inactivite', vars: {} });
    return out;
  }, [live, inbox, overdue]);

  const [turn, setTurn] = useState(0);
  const [imposed, setImposed] = useState<{ text: string; said: string | null } | null>(null);
  const [said, setSaid] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Réplique d'ambiance : tirée une fois par tour (clic) ou quand la situation change.
  const key = candidates.map((c) => `${c.event}:${Object.values(c.vars).join('|')}`).join(',');
  // Ton de la semaine (ADR-0048) : la réplique d'ambiance se retire quand il change, dont à la première lecture.
  const weekTone = toneOf(useSyncExternalStore(subscribeTone, cachedTone), null);
  const ambient = useMemo(() => {
    if (candidates.length === 0) return null;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[(turn + i) % candidates.length];
      const festive = festiveOk;
      // Répliques d'ambiance : ton de la semaine (ADR-0048).
      const ton = weekTone;
      const line = picker.pick(c.event, c.vars, c.jours !== undefined ? { jours: c.jours, festive, ton } : { festive, ton });
      if (line) return line;
    }
    return null;
    // `persona.empreinte` : une persona relue retire de nouvelles répliques.
  }, [key, turn, persona.empreinte, picker, festiveOk, weekTone]); // eslint-disable-line react-hooks/exhaustive-deps

  // Un événement impose sa réplique 9 s.
  useEffect(() => {
    const unsubscribe = subscribeSignals((signal) => {
      let event: PersonaEvent | null = null;
      if (signal.name === 'run_lance') event = 'run_lance';
      else if (signal.name === 'run_fini' && signal.vars.statut) event = finishEvent(signal.vars.statut);
      if (!event) return;
      const vars = formatVars(signal);
      // Fin de run : ton de l'action (vue d'avant ce run, ADR-0048) ; la phrase de l'agent passe à la ligne.
      const ton = event === 'run_lance' ? undefined : toneOf(cachedTone(), signal.run?.actionId ?? null);
      const line = picker.pick(event, vars, { festive: festiveAllowed(getIzy().expression), ...(ton && { ton }) });
      if (!line) return;
      clearTimeout(timer.current);
      setImposed({ text: line, said: event === 'run_lance' ? null : (vars.resume ?? null) });
      setSaid((n) => n + 1);
      timer.current = setTimeout(() => setImposed(null), IMPOSED_MS);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer.current);
    };
  }, [picker]);

  const tour = useTour();
  // Le mot sur le tour se retire seul au bout de 18 s.
  useEffect(() => {
    if (tour.notice === null) return;
    const done = setTimeout(() => tourStore().clearNotice(), IMPOSED_MS * 2);
    return () => clearTimeout(done);
  }, [tour.notice]);

  if (tour.propose) {
    const store = tourStore();
    return (
      <div className="home-bubble home-bubble--ask" role="group" aria-labelledby="home-bubble-ask">
        <span className="home-bubble__text" id="home-bubble-ask" data-imposed="">
          {TOUR_PROPOSAL}
        </span>
        <span className="home-bubble__actions">
          <button type="button" className="btn btn--primary btn--sm" onClick={() => store.start()}>
            Visiter
          </button>
          <button type="button" className="btn btn--sm" onClick={() => store.later()}>
            Plus tard
          </button>
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => store.decline()}>
            Non merci
          </button>
        </span>
      </div>
    );
  }

  const text = tour.notice ? TOUR_NOTICE : (imposed?.text ?? ambient ?? `iZy : ${izy.mood}.`);

  return (
    <button
      type="button"
      className="home-bubble"
      onClick={() => {
        tourStore().clearNotice();
        setImposed(null);
        setTurn((n) => n + 1);
      }}
      aria-describedby="home-bubble-hint"
    >
      {/* Remonté à chaque réplique imposée : le geste « parole » se joue une fois (home.css). */}
      <span className="home-bubble__text" key={tour.notice ? 'tour' : imposed ? `imposed-${said}` : 'cycle'} data-imposed={imposed || tour.notice ? '' : undefined}>
        <SaidText text={text} said={tour.notice ? null : imposed?.said} />
      </span>
      <span className="home-bubble__hint" id="home-bubble-hint">
        Cliquer : iZy enchaîne
      </span>
    </button>
  );
}
