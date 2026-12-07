// Pièces partagées de l'échelle d'autonomie (#44, ADR-0047) : badge de mode et bandeau d'autonomie (accueil, « À décider »).
// Le mode n'est pas un statut : plaque nuit pour « Auto », ocre pour « Suspendue », ardoise pour « En pause », toujours
// avec un pictogramme et un libellé (règle de la forme).

import { useState } from 'react';
import { setLevel, setPause } from '../autonomyApi.ts';
import type { AutonomyState } from '../autonomyApi.ts';
import { departuresText } from '../autonomyPill.ts';
import { plural } from '../format.ts';
import { runPath } from '../routes.ts';
import { Link } from './Link.tsx';
import '../autonomy.css';

const glyph = { className: 'glyph', viewBox: '0 0 20 20', 'aria-hidden': true, focusable: false } as const;

export const AutoGlyph = () => (
  <svg {...glyph} data-glyph="auto">
    <path d="M11 2.5 4.5 11h5L9 17.5 15.5 9h-5z" />
  </svg>
);

/** Calendrier : l'échéance d'un item d'« À décider » (#47, maquette `i-cal`). */
export const CalGlyph = () => (
  <svg {...glyph} data-glyph="cal">
    <rect x="3" y="4.5" width="14" height="12.5" rx="1" />
    <path d="M3 8.5h14M7 2.5v4M13 2.5v4" />
  </svg>
);

export const PauseGlyph = () => (
  <svg {...glyph} data-glyph="pause">
    <circle cx="10" cy="10" r="7.5" />
    <path d="M8 7v6M12 7v6" />
  </svg>
);

const setLevelDemander = (actionId: string) => setLevel(actionId, 'demander');

export type ModeKind = 'auto' | 'suspendue' | 'pause';

export function ModeBadge({ mode, children }: { mode: ModeKind; children?: React.ReactNode }) {
  const label = mode === 'auto' ? 'Auto' : mode === 'suspendue' ? 'Suspendue' : 'En pause';
  return (
    <span className="badge modebadge" data-mode={mode}>
      {mode === 'auto' ? <AutoGlyph /> : <PauseGlyph />}
      {children ?? label}
    </span>
  );
}

/** Heure locale courte (« 11 h 02 ») d'une date ISO ; « ? » si illisible. */
export function hourLabel(iso: string | null): string {
  if (iso === null) return '?';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '?';
  return `${String(d.getHours()).padStart(2, '0')} h ${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Bandeau « Autonomie » : actions en automatique, gestes du jour, pause globale. Rien quand aucune action n'est en
 * automatique et que la pause est levée : le bandeau ne parle que s'il a quelque chose à dire.
 */
export function AutonomyStrip({ state, onChanged }: { state: AutonomyState | null; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (state === null) return null;
  const paused = state.pause.active;
  const departures = departuresText(state);
  if (!paused && state.activeCount === 0 && state.readable && departures === null) return null;

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      await setPause(!paused);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="autostrip" data-paused={paused ? '' : undefined} aria-label="Autonomie">
      {paused ? (
        <>
          <ModeBadge mode="pause" />
          <span className="autostrip__v">
            Aucun geste automatique depuis {hourLabel(state.pause.at)}. Les runs finissent dans « À décider ».
          </span>
        </>
      ) : !state.readable ? (
        <>
          <ModeBadge mode="suspendue">Illisible</ModeBadge>
          <span className="autostrip__v">autonomie.json illisible : rien d’automatique. {state.error ?? ''}</span>
        </>
      ) : (
        <>
          <span className="autostrip__k">Autonomie</span>
          <span className="autostrip__v">
            <b className="num">{state.activeCount}</b> {state.activeCount > 1 ? 'actions' : 'action'} en automatique
          </span>
          <span className="autostrip__v">
            {state.gestesToday === 0 ? 'aucun geste automatique aujourd’hui' : `${plural(state.gestesToday, 'geste automatique', 'gestes automatiques')} aujourd’hui`}
          </span>
          {departures ? (
            <span className="autostrip__v autostrip__dep" data-tone={departures.tone}>
              <AutoGlyph />
              {departures.text}
            </span>
          ) : null}
        </>
      )}
      {error ? (
        <span className="autostrip__err" role="alert">
          {error}
        </span>
      ) : null}
      <button
        type="button"
        className="btn btn--sm btn--toggle autostrip__btn"
        aria-pressed={paused}
        aria-busy={busy || undefined}
        disabled={busy || (!state.readable && !paused)}
        onClick={() => void toggle()}
      >
        {paused ? (
          'Reprendre'
        ) : (
          <>
            <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M9 5v14M15 5v14" />
            </svg>
            Pause autonome
          </>
        )}
      </button>
    </section>
  );
}

interface AutoField { geste: 'repondre' | 'autoriser'; at: string; ids?: string[]; allowed?: number[] }
interface FollowUpField { at: string; outcome: 'lance' | 'refuse' | 'erreur'; childRunId?: string; reason?: string }

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Champ `auto` d'un meta relu (donnée synchronisée) : forme vérifiée, sinon null. */
export function readAutoField(v: unknown): AutoField | null {
  if (!isRec(v) || (v.geste !== 'repondre' && v.geste !== 'autoriser') || v.niveau !== 'automatique' || typeof v.at !== 'string') return null;
  if (typeof v.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(v.fingerprint)) return null;
  return {
    geste: v.geste, at: v.at,
    ...(Array.isArray(v.ids) && v.ids.every((x) => typeof x === 'string') && { ids: v.ids as string[] }),
    ...(Array.isArray(v.allowed) && v.allowed.every((x) => Number.isInteger(x)) && { allowed: v.allowed as number[] }),
  };
}

/** Champ `autoFollowUp` d'un meta relu : forme vérifiée, sinon null. */
export function readFollowUpField(v: unknown): FollowUpField | null {
  if (!isRec(v) || typeof v.at !== 'string' || (v.outcome !== 'lance' && v.outcome !== 'refuse' && v.outcome !== 'erreur')) return null;
  return {
    at: v.at, outcome: v.outcome,
    ...(typeof v.childRunId === 'string' && { childRunId: v.childRunId }),
    ...(typeof v.reason === 'string' && { reason: v.reason }),
  };
}

/**
 * Trace d'un geste automatique sur la page d'un run (#44) : « Décidé par iZy OS » sur la suite, « Suite automatique » ou
 * « Pas de geste automatique » sur le run d'origine. Rien pour un run sans ces champs.
 */
export function AutoTrace({ actionId, meta, parentRunId }: {
  actionId: string;
  meta: Record<string, unknown> | null;
  parentRunId: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const auto = readAutoField(meta?.auto);
  const follow = readFollowUpField(meta?.autoFollowUp);
  if (auto === null && follow === null) return null;

  const backToAsk = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await setLevelDemander(actionId);
      setDone('Action repassée à « Demander » : plus de geste automatique.');
    } catch (err) {
      setFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {auto ? (
        <section className="autotrace" aria-label="Geste automatique">
          <ModeBadge mode="auto" />
          <p>
            {auto.geste === 'repondre' ? 'Décidé par iZy OS : réponses envoyées sans toi' : 'Décidé par iZy OS : propositions autorisées sans toi'}
            <small>
              {auto.geste === 'repondre' && auto.ids ? `${plural(auto.ids.length, 'question', 'questions')} · ` : ''}
              {auto.geste === 'autoriser' && auto.allowed ? `propositions ${auto.allowed.join(', ')} · ` : ''}
              {parentRunId ? (
                <>
                  parent <Link to={runPath(parentRunId)}>{parentRunId}</Link> ·{' '}
                </>
              ) : null}
              {hourLabel(auto.at)}
            </small>
          </p>
          <button type="button" className="btn btn--sm" disabled={busy || done !== null} onClick={() => void backToAsk()}>
            Toujours demander
          </button>
          {done ? <small role="status">{done}</small> : null}
          {failure ? (
            <small className="auto__err" role="alert">
              {failure}
            </small>
          ) : null}
        </section>
      ) : null}
      {follow ? (
        <section className="autotrace" aria-label="Suite automatique">
          {follow.outcome === 'lance' ? <ModeBadge mode="auto" /> : <ModeBadge mode="suspendue">{follow.outcome === 'refuse' ? 'Pas de geste' : 'Erreur'}</ModeBadge>}
          <p>
            {follow.outcome === 'lance'
              ? `Suite automatique partie à ${hourLabel(follow.at)}`
              : follow.outcome === 'refuse'
                ? 'Pas de geste automatique : ce run reste à toi'
                : 'Le geste automatique n’a pas pu partir : ce run reste à toi'}
            <small>
              {follow.childRunId ? <Link to={runPath(follow.childRunId)}>{follow.childRunId}</Link> : follow.reason ?? ''}
            </small>
          </p>
        </section>
      ) : null}
    </>
  );
}
