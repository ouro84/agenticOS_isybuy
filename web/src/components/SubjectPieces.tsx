// Collecte du contexte sur la fiche d'un sujet (#77, ADR-0053, D303, D306) : le bouton « Collecter le contexte » dans l'en-tête
// du panneau Documents (remplacé par l'état du run pendant une collecte) et l'encart des pièces en attente pour ce sujet,
// quel que soit le run qui les a proposées. Le geste n'envoie que les pièces de ce sujet : celles des autres sujets du run
// restent à trancher. Plusieurs runs : un bloc par run, donc une requête par empreinte.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, launchRun } from '../api.ts';
import type { SubjectDetail } from '../api.ts';
import { formatDate } from '../format.ts';
import { collectElapsed, groupPendingByRun } from '../piecesModel.ts';
import type { Tally } from '../piecesModel.ts';
import { useNow } from '../runLive.ts';
import { runPath } from '../routes.ts';
import { Link } from './Link.tsx';
import { SearchIcon } from './Icons.tsx';
import { PiecesPanel, PiecesTrace } from './PiecesPanel.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import '../pieces.css';

const LAUNCH_GRACE_MS = 20_000;

/**
 * Bouton « Collecter le contexte » (petit, loupe) ; tant qu'un run de cette action tourne pour ce sujet, l'état « Collecte en
 * cours depuis N min · voir le run » prend sa place. Absent sans action `fournit: pieces` au registre, ou pour un sujet clos.
 */
export function CollectControl({ data, reload }: { data: SubjectDetail; reload: () => void }) {
  const collect = data.collect ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; runId: string | null } | null>(null);
  const [launched, setLaunched] = useState<{ id: string; at: number } | null>(null);
  const busyRef = useRef(false);
  const running = collect ? data.runs.find((run) => run.actionId === collect.actionId && run.status === 'EN_COURS') : undefined;
  const now = useNow(15_000, running !== undefined || launched !== null);
  if (!collect || data.subject.status !== 'actif') return null;

  const recent = launched !== null && now - launched.at < LAUNCH_GRACE_MS ? launched : null;
  const watched = running ? { id: running.id, since: running.startedAt ?? running.createdAt } : recent ? { id: recent.id, since: new Date(recent.at).toISOString() } : null;

  const start = async (): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const { id } = await launchRun({ actionId: collect.actionId, params: {}, subjectId: data.subject.id });
      setLaunched({ id, at: Date.now() });
      reload();
    } catch (err) {
      const text = err instanceof ApiError && err.status === 409 && err.runId ? 'Une collecte tourne déjà (autre sujet ou passage planifié).' : err instanceof Error ? err.message : String(err);
      setError({ text, runId: err instanceof ApiError ? err.runId : null });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <span className="pc-collect">
      {watched ? (
        <span className="pc-collect__state" role="status">
          <StatusGlyph status="EN_COURS" />
          <span>
            {collectElapsed(watched.since, now)} · <Link to={runPath(watched.id)}>voir le run</Link>
          </span>
        </span>
      ) : (
        <button type="button" className="btn btn--sm" aria-busy={busy ? 'true' : undefined} aria-disabled={busy ? 'true' : undefined} onClick={() => void start()}>
          <SearchIcon />
          Collecter le contexte
        </button>
      )}
      {error ? (
        <span className="pc-collect__err" role="alert">
          {error.text} {error.runId ? <Link to={runPath(error.runId)}>Ouvrir le run</Link> : null}
        </span>
      ) : null}
    </span>
  );
}

/** Encart « N pièces proposées par la collecte », en tête du panneau Documents tant qu'il reste des pièces à trancher. */
export function SubjectPieces({ data, reload }: { data: SubjectDetail; reload: () => void }) {
  const pending = data.pendingPieces;
  const subject = useMemo(() => ({ id: data.subject.id, title: data.subject.title }), [data.subject.id, data.subject.title]);
  const runs = useMemo(() => groupPendingByRun(pending ?? [], subject), [pending, subject]);
  const [tally, setTally] = useState<Tally | null>(null);
  const traceEl = useRef<HTMLParagraphElement>(null);
  const total = runs.reduce((sum, run) => sum + run.rows.length, 0);
  const done = runs.length === 0;

  // Un geste a fait disparaître le bloc d'un run (tout tranché) : le focus va au bilan, sinon il tomberait sur <body>.
  const shownRuns = useRef(runs.length);
  useEffect(() => {
    if (tally && runs.length < shownRuns.current) traceEl.current?.focus();
    shownRuns.current = runs.length;
  }, [runs.length, tally]);

  if (done && tally === null) return null;
  return (
    <section className={`pc-subj${done ? ' pc-subj--done' : ''}`} aria-label="Pièces proposées par la collecte">
      {done ? null : (
        <div className="pc-subj__head">
          <h3 className="pc-subj__title">
            {total} {total > 1 ? 'pièces proposées' : 'pièce proposée'} par la collecte
          </h3>
          {runs.length === 1 ? <RunFrom run={runs[0]!} /> : null}
        </div>
      )}
      <PiecesTrace tally={tally} traceRef={traceEl} />
      {runs.map((run) => (
        <div className="pc-subj__run" key={run.runId}>
          {runs.length > 1 ? <RunFrom run={run} /> : null}
          <PiecesPanel runId={run.runId} fingerprint={run.fingerprint} rows={run.rows} grouped={false} compact onChanged={reload} onResult={setTally} />
        </div>
      ))}
    </section>
  );
}

function RunFrom({ run }: { run: { runId: string; createdAt: string; rows: readonly { source: string }[] } }) {
  const sources = [...new Set(run.rows.map((row) => row.source))].join(', ');
  return (
    <span className="pc-subj__from">
      Collecte du <Link to={runPath(run.runId)}>{formatDate(run.createdAt)}</Link>
      {sources ? ` · ${sources}` : ''}
    </span>
  );
}
