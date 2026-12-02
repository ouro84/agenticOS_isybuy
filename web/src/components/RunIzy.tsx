import { useEffect, useState } from 'react';
import { IZY_STATE_LABELS, IzyFigure } from '../izy/IzyFigure.tsx';
import type { IzyState } from '../izy/IzyFigure.tsx';
import { createPersonaPicker, festiveAllowed, loadPersona } from '../izy/persona.ts';
import type { PersonaEvent } from '../izy/state.ts';
import { getIzy } from '../izy/store.ts';
import { seasonFestive } from '../izy/useSeason.ts';
import { fetchTone, toneOf } from '../izy/toneApi.ts';
import type { RunStatus } from '../api.ts';

/**
 * État d'iZy pour un run : au travail pendant, content sur OK, attentif quand une décision attend (A_VALIDER),
 * inquiet sur une panne, calme sinon.
 */
export function izyStateForRun(status: RunStatus, queued = false): IzyState {
  if (status === 'EN_COURS') return queued ? 'calme' : 'travail';
  if (status === 'OK') return 'content';
  if (status === 'A_VALIDER' || status === 'A_REPONDRE') return 'a_valider';
  if (status === 'PANNE' || status === 'ECHEC' || status === 'TIMEOUT') return 'inquiet';
  return 'calme';
}

/**
 * Une réplique de persona.yaml pour un événement de run, tirée une fois par `key` (l'id du run et son statut) ;
 * null tant qu'elle n'est pas là, ou si persona n'a rien d'utilisable. Jamais de réplique écrite dans le code
 * (ADR-0008). `tone` : la fin de run tire dans le ton de l'action (ADR-0048), lu avec la persona, tel qu'il était
 * juste avant la fin de ce run (`?avant=`) : la carte dit la même chose que la bulle, et ne change pas à la relecture.
 */
export function useRunLine(
  event: PersonaEvent | null,
  vars: Readonly<Record<string, string | null>>,
  key: string,
  tone?: { actionId: string; runId: string },
): string | null {
  const actionId = tone?.actionId;
  const runId = tone?.runId;
  const [line, setLine] = useState<{ key: string; text: string | null } | null>(null);
  const varsKey = JSON.stringify(vars);
  useEffect(() => {
    if (!event) return undefined;
    const controller = new AbortController();
    Promise.all([loadPersona(fetch, controller.signal), runId ? fetchTone(controller.signal, runId) : Promise.resolve(null)])
      .then(([persona, tone]) => {
        const picker = createPersonaPicker(Math.random, persona, { festive: seasonFestive });
        // Seul `run_ok` a une banque de saison : tout autre événement de fin est un statut autre que OK.
        const statuses: RunStatus[] = event === 'run_lance' ? [] : [event === 'run_ok' ? 'OK' : 'INCONNU'];
        const festive = festiveAllowed(getIzy().expression, statuses);
        const ton = actionId ? toneOf(tone, actionId) : undefined;
        setLine({ key, text: picker.pick(event, JSON.parse(varsKey) as Record<string, string | null>, { festive, ...(ton && { ton }) }) });
      })
      .catch(() => undefined);
    return () => controller.abort();
    // La réplique est tirée une fois par run et par statut : `key` suffit, les variables suivent.
  }, [event, key, varsKey, actionId, runId]);
  return line?.key === key ? line.text : null;
}

/** Carte iZy de la colonne latérale du run en direct (88 px), avec sa réplique quand persona en donne une. */
export function RunIzyCard({ state, tool, line }: { state: IzyState; tool?: string; line: string | null }) {
  return (
    <section className="panel run-izy" aria-label="iZy">
      <IzyFigure state={state} tool={tool} size="var(--izy-size-run)" label={`iZy, ${IZY_STATE_LABELS[state]}`} blink />
      <div className="run-izy__text">
        <span className="run-izy__name">iZy · {IZY_STATE_LABELS[state]}</span>
        {line ? <p className="run-izy__line">{line}</p> : null}
      </div>
    </section>
  );
}
