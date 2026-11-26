import { useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { fetchTranscript } from '../api.ts';
import { TranscriptSkeleton } from './skeletons/DetailSkeletons.tsx';
import { waitingLocal } from '../skeletons/detailTemplates.ts';
import { SkeletonZone } from './Skeleton.tsx';

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; text: string }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };

/** Transcript replié : rien n'est chargé tant que la section n'est pas ouverte (R15). */
export function Transcript({ runId }: { runId: string }) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const started = useRef(false);

  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>): void => {
    if (!event.currentTarget.open || started.current) return;
    started.current = true;
    setState({ kind: 'loading' });
    fetchTranscript(runId).then(
      (text) => setState(text === null ? { kind: 'missing' } : { kind: 'ready', text }),
      (err: unknown) => {
        started.current = false;
        setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      },
    );
  };

  return (
    <details className="fold" onToggle={onToggle}>
      <summary className="fold__summary">Transcript</summary>
      <div className="fold__body">
        {/* Squelette seulement pendant l'attente ; les autres états gardent leur texte (erreur : D140). */}
        <SkeletonZone waiting={waitingLocal(state.kind === 'loading')} label="du transcript" skeleton={<TranscriptSkeleton />}>
        {state.kind === 'missing' ? <p className="state">Pas de transcript pour ce run.</p> : null}
        {state.kind === 'error' ? <p className="state state--error">Transcript illisible : {state.message}</p> : null}
        {state.kind === 'ready' ? <pre className="transcript">{state.text}</pre> : null}
        </SkeletonZone>
      </div>
    </details>
  );
}
