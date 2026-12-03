// Pièces proposées par la collecte du contexte (#77, ADR-0053, D302). Un composant, trois endroits : la page du run (dans
// un panneau, regroupé par sujet), le corps d'un élément de « À décider » (sans panneau) et l'encart de la fiche d'un sujet
// (non regroupé, compact). Rien n'est coché d'avance. UN seul geste tranche la liste : les cochées sont jointes, les autres
// écartées ; le bouton dit son effet. Une pièce refusée par le CLI reste à trancher, avec sa raison. Logique : piecesModel.ts.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Ref } from 'react';
import { ApiError, decidePieces } from '../api.ts';
import type { PiecesView } from '../api.ts';
import { hm } from '../homeData.ts';
import {
  barText, gestureError, gestureLabel, groupBySubject, groupCheckState, isPending, keepChecked, mergeRows, outcomesOf, piecesUnit,
  isStaleGesture, planGesture, rowsOfItems, rowState, safeHref, stateLabel, subjectLabel, tally, toggleRows, traceSegments, traceText,
} from '../piecesModel.ts';
import type { LocalOutcome, PieceGroup, PieceRow, Tally } from '../piecesModel.ts';
import { subjectPath } from '../routes.ts';
import { LinkIcon } from './DocumentIcons.tsx';
import { Panel, Slot, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { ExternalIcon } from './SubjectIcons.tsx';
import '../decide.css';
import '../pieces.css';

/** Bilan d'un geste : lignes de texte et liens vers les sujets (« 2 liens joints à <sujet>, 2 écartés, 1 refusé. »). */
export function PiecesTrace({ tally: t, traceRef }: { tally: Tally | null; traceRef?: Ref<HTMLParagraphElement> }) {
  const segments = t ? traceSegments(t) : [];
  return (
    <p className="pc-trace" role="status" tabIndex={-1} ref={traceRef} data-tone={t && t.refused > 0 ? 'partiel' : undefined}>
      {t ? (
        <span>
          <StatusGlyph status={t.refused > 0 ? 'PARTIEL' : 'OK'} />
          {segments.length === 0 ? 'Rien à signaler.' : null}
          {segments.map((seg, i) => (
            <span key={i}>
              {i > 0 ? ', ' : ''}
              {seg.kind === 'joined' ? (
                <>
                  {seg.lead}
                  <Link to={subjectPath(seg.subject.id)}>{subjectLabel(seg.subject)}</Link>
                </>
              ) : (
                seg.text
              )}
              {i === segments.length - 1 ? '.' : ''}
            </span>
          ))}
        </span>
      ) : null}
    </p>
  );
}

function GroupBox({ rows, checked, label, onToggle }: { rows: readonly PieceRow[]; checked: ReadonlySet<string>; label: string; onToggle: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const state = groupCheckState(rows, checked);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some';
  }, [state]);
  if (state === 'empty') return <span className="dbox__wrap" />;
  return (
    <label className="dbox__wrap">
      <input ref={ref} type="checkbox" className="dbox" checked={state === 'all'} onChange={onToggle} aria-label={`Tout le sujet : ${label}`} />
    </label>
  );
}

function Row({ row, checked, onCheck }: { row: PieceRow; checked: boolean; onCheck: (value: boolean) => void }) {
  const state = rowState(row);
  const done = state === 'ajoutee' || state === 'ecartee';
  const href = safeHref(row.url);
  const label = stateLabel(state, row.at, hm);
  return (
    <li className="pc-row" data-state={state === 'a-trancher' ? undefined : state}>
      {done ? (
        <span className="dbox__wrap pc-row__done" />
      ) : (
        <label className="dbox__wrap">
          <input type="checkbox" className="dbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Sélectionner : ${row.title}`} />
        </label>
      )}
      <Slot size={32} status={state === 'ajoutee' ? 'OK' : state === 'erreur' ? 'PANNE' : undefined}>
        {state === 'ajoutee' || state === 'erreur' ? undefined : <LinkIcon />}
      </Slot>
      <span className="pc-row__main">
        {href ? (
          <a className="pc-row__title" href={href} target="_blank" rel="noopener noreferrer">
            {row.title}
            <ExternalIcon />
            <span className="visually-hidden"> (nouvel onglet)</span>
          </a>
        ) : (
          <span className="pc-row__title">{row.title}</span>
        )}
        {/* URL entière, jamais abrégée au milieu : une adresse longue ferait sortir des données au clic sans que l'œil la voie. */}
        <span className="pc-row__url" title={row.url}>
          {row.url}
        </span>
        <span className="pc-row__sub">
          <span className="pc-src">{row.source}</span>
          {state === 'erreur' && row.message ? <span className="pc-row__why pc-row__err">{row.message}</span> : null}
          {!done && row.reason ? <span className="pc-row__why">{row.reason}</span> : null}
        </span>
      </span>
      {label ? (
        <span className="pc-row__state">
          {state === 'ajoutee' || state === 'erreur' ? <StatusGlyph status={state === 'ajoutee' ? 'OK' : 'PANNE'} /> : null}
          {label}
        </span>
      ) : (
        <span />
      )}
    </li>
  );
}

export interface PiecesPanelProps {
  runId: string;
  /** Empreinte des pièces du run (le serveur la compare : 409 `pieces-changed`). */
  fingerprint: string;
  rows: readonly PieceRow[];
  /** Un groupe par sujet, avec sa case et son lien vers la fiche ; sinon une liste seule. */
  grouped: boolean;
  /** Fiche d'un sujet : pas de phrase d'introduction, barre dans le flux. */
  compact?: boolean;
  /** Relire les données du parent après un geste (ou après un 409). */
  onChanged: () => void;
  /** Plus rien ne reste à trancher : le parent referme ou fait sortir l'élément. */
  onSettled?: (info: { tally: Tally; text: string }) => void;
  /** Le parent affiche lui-même le bilan (il survit au retrait des lignes) : le bloc ne le rend pas. */
  onResult?: (tally: Tally) => void;
}

/** Le bloc : lignes, barre et bilan. Sans panneau autour : l'appelant le pose où il veut. */
export function PiecesPanel({ runId, fingerprint, rows, grouped, compact = false, onChanged, onSettled, onResult }: PiecesPanelProps) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [local, setLocal] = useState<Readonly<Record<string, LocalOutcome>>>({});
  const [busy, setBusy] = useState(false);
  const [trace, setTrace] = useState<Tally | null>(null);
  const [error, setError] = useState<string | null>(null);
  const traceEl = useRef<HTMLParagraphElement>(null);
  const busyRef = useRef(false);
  const uid = useId();

  const shown = useMemo(() => mergeRows(rows, local), [rows, local]);
  const picked = useMemo(() => keepChecked(shown, checked), [shown, checked]);
  const pending = shown.filter(isPending);
  const plan = planGesture(shown, picked);
  const total = plan.joindre.length + plan.ecarter.length;
  const bar = barText(plan.joindre.length, plan.ecarter.length);

  // Plus rien à trancher : la barre part, le focus va au bilan (sinon il tomberait sur <body>).
  const settled = pending.length === 0 && trace !== null;
  useEffect(() => {
    if (settled && !onResult) traceEl.current?.focus();
  }, [settled, onResult]);

  const setOne = (id: string, value: boolean): void =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });

  const go = async (): Promise<void> => {
    if (busyRef.current || total === 0) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const results = await decidePieces(runId, { fingerprint, joindre: plan.joindre, ecarter: plan.ecarter });
      const outcomes = outcomesOf(results, new Date().toISOString());
      const t = tally(results, shown);
      setLocal((prev) => ({ ...prev, ...outcomes }));
      if (onResult) onResult(t);
      else setTrace(t);
      onChanged();
      const left = pending.filter((row) => outcomes[row.id] === undefined || outcomes[row.id]?.state === 'a-trancher');
      if (left.length === 0) onSettled?.({ tally: t, text: traceText(t) });
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      const code = err instanceof ApiError ? err.code : null;
      setError(gestureError(status, code, err instanceof Error ? err.message : String(err)));
      if (isStaleGesture(status, code)) onChanged();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const renderRows = (list: readonly PieceRow[]) => (
    <ul className="pc-list">
      {list.map((row) => (
        <Row key={row.id} row={row} checked={picked.has(row.id)} onCheck={(value) => setOne(row.id, value)} />
      ))}
    </ul>
  );
  const groups: PieceGroup[] = grouped ? groupBySubject(shown) : [];

  return (
    <div className="pc" data-compact={compact ? '' : undefined}>
      {compact ? null : (
        <p className="pc__lead">
          Coche les liens à joindre à leur sujet. iZy OS les ajoute à la fiche par <span className="mono">sujet attach</span> ; rien n’est téléchargé.
        </p>
      )}
      {onResult ? null : <PiecesTrace tally={trace} traceRef={traceEl} />}
      {shown.length === 0 ? <p className="pc__lead">Aucune pièce proposée.</p> : null}
      {grouped
        ? groups.map((group, i) => {
            const titleId = `${uid}-g${i}`;
            const label = subjectLabel(group.subject);
            const n = group.rows.length;
            return (
              <section className="pc-group" key={group.subject.id} aria-labelledby={titleId}>
                <div className="pc-group__head">
                  <GroupBox rows={group.rows} checked={picked} label={label} onToggle={() => setChecked(toggleRows(group.rows, picked))} />
                  <span className="pc-group__title" id={titleId}>
                    <Link to={subjectPath(group.subject.id)}>{label}</Link>
                  </span>
                  <span className="pc-group__count">
                    <b className="num">{n}</b> {n > 1 ? 'liens' : 'lien'}
                  </span>
                </div>
                {renderRows(group.rows)}
              </section>
            );
          })
        : shown.length > 0
          ? renderRows(shown)
          : null}
      {error ? (
        <p className="pc-error" role="alert">
          <StatusGlyph status="PANNE" />
          <span>{error}</span>
        </p>
      ) : null}
      {pending.length > 0 ? (
        <div className="pc-bar" data-compact={compact ? '' : undefined}>
          <p className="pc-bar__count">
            {bar.count}
            <small>{bar.detail}</small>
          </p>
          <div className="pc-bar__acts">
            <button
              type="button"
              className={`btn btn--primary${compact ? ' btn--sm' : ''}`}
              aria-busy={busy ? 'true' : undefined}
              aria-disabled={busy ? 'true' : undefined}
              onClick={() => void go()}
            >
              {gestureLabel(plan.joindre.length, plan.ecarter.length)}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Page du run : le bloc dans son panneau, sous le compte rendu. */
export function RunPiecesPanel({ runId, pieces, reload }: { runId: string; pieces: PiecesView; reload: () => void }) {
  const rows = useMemo(() => rowsOfItems(pieces.items), [pieces.items]);
  const head = piecesUnit(rows);
  return (
    <Panel tick="A_VALIDER" aria-labelledby="pc-title" id="pieces">
      <ZoneHeader title="Pièces proposées" id="pc-title" level={3} count={head.count} unit={head.unit} />
      {pieces.error ? (
        <p className="pc-error" role="alert">
          <StatusGlyph status="PARTIEL" />
          <span>Le bloc des pièces du compte rendu est inexploitable : {pieces.error}</span>
        </p>
      ) : null}
      <PiecesPanel runId={runId} fingerprint={pieces.fingerprint} rows={rows} grouped onChanged={reload} />
    </Panel>
  );
}
