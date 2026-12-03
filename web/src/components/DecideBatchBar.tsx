// Barre de sélection de la file « À décider » (#41, D185, D190, D208) : collée en bas de la file. Trois états, qui se
// remplacent : la sélection (trois gestes, chacun dit combien d'éléments il touche), le récapitulatif du garde-fou
// (premier clic : il reste ouvert jusqu'à « Confirmer » ou Échap, sans délai), puis le résultat ligne par ligne.

import { useEffect, useRef } from 'react';
import type { BatchOutcome, BatchStep, SkippedItem } from '../decideBatch.ts';
import type { BatchState } from '../decide.tsx';
import type { DecideItem } from '../decideApi.ts';
import { gestureTargets } from '../decideModel.ts';
import type { Gesture } from '../decideModel.ts';
import { hm } from '../homeData.ts';
import { runPath } from '../routes.ts';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import type { RunStatus } from '../api.ts';

/** Récapitulatif relu avant l'envoi : ce que `planBatch` rend. */
export interface BatchPlan {
  steps: BatchStep[];
  tools: Map<string, string[]>;
  unopened: number;
  outside: DecideItem[];
  skipped: SkippedItem[];
}

export interface ConfirmState {
  gesture: Gesture;
  /** Null tant que le récapitulatif se prépare (relecture des propositions). */
  plan: BatchPlan | null;
  error: string | null;
}

const VERB: Record<Gesture, { noun: string; long: string; short: string }> = {
  classify: { noun: 'classer', long: 'Classer la sélection', short: 'Classer' },
  refuse: { noun: 'refuser', long: 'Refuser la sélection', short: 'Refuser' },
  authorize: { noun: 'autoriser', long: 'Autoriser la sélection', short: 'Autoriser' },
};

const toolName = (tool: string): string => tool.replace(/^mcp__.+?__/, '');
const many = (n: number, one: string, other: string): string => `${n} ${n > 1 ? other : one}`;

function RecapLines({ gesture, plan, onReview }: { gesture: Gesture; plan: BatchPlan; onReview: () => void }) {
  const props = plan.steps.filter((s) => s.item.kind === 'proposition').length;
  const revisions = plan.steps.filter((s) => s.item.kind === 'revision').length;
  const recettes = plan.steps.filter((s) => s.item.kind === 'recette').length;
  const questions = plan.steps.filter((s) => s.item.kind === 'question').length;
  const brouillons = plan.steps.filter((s) => s.item.kind === 'brouillon').length;
  const collectes = plan.steps.filter((s) => s.item.kind === 'pieces').length;
  const parts: string[] = [];
  if (gesture === 'authorize') {
    if (props) parts.push(`${many(props, 'suite lancée', 'suites lancées')}`);
    if (revisions) parts.push(many(revisions, 'révision validée', 'révisions validées'));
    if (recettes) parts.push(many(recettes, 'recette marquée faite', 'recettes marquées faites'));
  } else if (gesture === 'refuse') {
    parts.push(many(props, 'proposition refusée', 'propositions refusées'));
  } else {
    if (questions) parts.push(many(questions, 'question classée', 'questions classées'));
    if (revisions) parts.push(many(revisions, 'révision classée', 'révisions classées'));
    if (recettes) parts.push(many(recettes, 'recette classée', 'recettes classées'));
    if (brouillons) parts.push(many(brouillons, 'brouillon classé', 'brouillons classés'));
    if (collectes) parts.push(many(collectes, 'collecte : toutes ses pièces écartées', 'collectes : toutes leurs pièces écartées'));
  }
  return (
    <ul>
      <li>
        <StatusGlyph status="EN_COURS" />
        <span>
          {parts.join(', ') || 'Rien à envoyer.'}
          {gesture === 'authorize' && props > 0 ? ' Les suites partent une par une ; si la limite de runs simultanés est atteinte, le lot s’arrête et les lignes restantes ne sont pas lancées.' : ''}
        </span>
      </li>
      {gesture === 'authorize' && plan.tools.size > 0 ? (
        <li>
          <StatusGlyph status="A_VALIDER" />
          <span>
            Outils accordés, toutes les propositions accordables de chaque run :
            {[...plan.tools].map(([server, names]) => (
              <span key={server}>
                <br />
                <span className="dprov">{server}</span>{' '}
                {names.map((name) => (
                  <code className="ptool" key={name}>
                    {toolName(name)}
                  </code>
                ))}
              </span>
            ))}
          </span>
        </li>
      ) : null}
      {gesture === 'refuse' ? (
        <li>
          <StatusGlyph status="ARRETE" />
          <span>Aucun droit accordé. Chaque refus reste annulable.</span>
        </li>
      ) : null}
      {gesture === 'classify' && collectes > 0 ? (
        <li data-warn>
          <StatusGlyph status="TIMEOUT" />
          <span>Rien n’est joint. Un lien écarté ne se rouvre pas : il se joint à la main depuis la fiche du sujet.</span>
        </li>
      ) : null}
      {plan.unopened > 0 ? (
        <li data-warn>
          <StatusGlyph status="TIMEOUT" />
          <span>
            {many(plan.unopened, 'proposition dont l’aperçu n’a pas été ouvert', 'propositions dont l’aperçu n’a pas été ouvert')}.{' '}
            <button type="button" className="dlinkbtn" onClick={onReview}>
              Les ouvrir avant d’envoyer
            </button>
          </span>
        </li>
      ) : null}
      {plan.skipped.length > 0 ? (
        <li data-warn>
          <StatusGlyph status="TIMEOUT" />
          <span>
            {many(plan.skipped.length, 'élément écarté du lot', 'éléments écartés du lot')} : {plan.skipped.some((s) => s.reason === 'unreadable') ? 'détail illisible' : plan.skipped.some((s) => s.reason === 'nothing-to-decide') ? 'plus rien à trancher' : 'plus rien d’accordable'}. Ils ne partent pas.
          </span>
        </li>
      ) : null}
      {plan.outside.length > 0 ? (
        <li>
          <StatusGlyph status="INCONNU" />
          <span>
            Hors de ce geste : {many(plan.outside.length, 'élément coché', 'éléments cochés')}, qu’il ne touche pas.
          </span>
        </li>
      ) : null}
    </ul>
  );
}

const TAG: Record<BatchOutcome, { label: string; status: RunStatus; detail: string }> = {
  started: { label: 'Partie', status: 'EN_COURS', detail: 'suite lancée' },
  done: { label: 'Faite', status: 'OK', detail: 'recette marquée faite' },
  validated: { label: 'Validée', status: 'OK', detail: 'révision validée' },
  refused: { label: 'Refusée', status: 'ARRETE', detail: 'aucun droit accordé' },
  classified: { label: 'Classée', status: 'ARRETE', detail: 'classée sans suite' },
  discarded: { label: 'Écartée', status: 'ARRETE', detail: 'pièces écartées, rien n’est joint' },
  error: { label: 'Erreur', status: 'PANNE', detail: '' },
  'not-launched': { label: 'Non lancée', status: 'ARRETE', detail: 'non lancée, réessayer' },
};

const CANCELLABLE: ReadonlySet<BatchOutcome> = new Set(['done', 'validated', 'refused', 'classified']);

interface ResultProps {
  batch: BatchState;
  onClose: () => void;
  onAbort: () => void;
  onCancelLine: (runId: string) => void;
  onOpenItem: (runId: string) => void;
}

function BatchResult({ batch, onClose, onAbort, onCancelLine, onOpenItem }: ResultProps) {
  if (batch.phase === 'running') {
    return (
      <>
        <p className="dsel__count" role="status">
          <span>
            Envoi en cours : <b className="num">{batch.total}</b> {batch.total > 1 ? 'éléments' : 'élément'}, un par un.
          </span>
        </p>
        <div className="dsel__actions">
          <button type="button" className="btn btn--ghost" onClick={onAbort}>
            Interrompre
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <p className="dsel__count" role="status">
        <span>
          Lot envoyé à <span className="num">{hm(batch.startedAt)}</span> : <b className="num">{batch.total}</b> {batch.total > 1 ? 'éléments' : 'élément'}
        </span>
      </p>
      <ul className="dres">
        {batch.lines.map((line) => {
          const tag = TAG[line.outcome];
          const meta = batch.meta[line.runId];
          const cancelled = batch.cancelled.includes(line.runId);
          const sub = line.outcome === 'error' || line.outcome === 'not-launched' ? (line.message ?? tag.detail) : cancelled ? 'annulé : l’élément revient dans la file' : tag.detail;
          return (
            <li key={line.runId} data-out={line.outcome === 'error' ? 'erreur' : line.outcome === 'not-launched' ? 'non-lancee' : undefined}>
              <span className="badge" data-status={tag.status}>
                <StatusGlyph status={tag.status} />
                {cancelled ? 'Annulée' : tag.label}
              </span>
              <span className="dres__what">
                <b>{meta?.label ?? line.runId}</b>
                <span>{sub}</span>
              </span>
              {line.outcome === 'started' && line.childRunId ? (
                <Link to={runPath(line.childRunId)} className="btn btn--sm">
                  Voir la suite
                </Link>
              ) : CANCELLABLE.has(line.outcome) && !cancelled ? (
                <button type="button" className="btn btn--sm btn--ghost" onClick={() => onCancelLine(line.runId)}>
                  {line.outcome === 'refused' ? 'Annuler le refus' : 'Annuler'}
                </button>
              ) : line.outcome === 'error' ? (
                <button type="button" className="btn btn--sm" onClick={() => onOpenItem(line.runId)}>
                  Ouvrir
                </button>
              ) : (
                <span />
              )}
            </li>
          );
        })}
      </ul>
      <div className="dsel__actions">
        <button type="button" className="btn btn--sm btn--ghost" onClick={onClose}>
          Fermer
        </button>
      </div>
    </>
  );
}

interface BarProps {
  /** Éléments cochés encore dans la file. */
  selected: readonly DecideItem[];
  onClear: () => void;
  confirm: ConfirmState | null;
  onGesture: (gesture: Gesture) => void;
  onConfirm: () => void;
  onDismissConfirm: () => void;
  onReview: () => void;
  batch: BatchState | null;
  onCloseBatch: () => void;
  onAbortBatch: () => void;
  onCancelLine: (runId: string) => void;
  onOpenItem: (runId: string) => void;
}

export function DecideBatchBar(props: BarProps) {
  const { selected, onClear, confirm, onGesture, onConfirm, onDismissConfirm, onReview, batch } = props;
  const recap = useRef<HTMLDivElement>(null);
  const armed = confirm !== null;
  useEffect(() => {
    if (armed) recap.current?.focus();
  }, [armed, confirm?.gesture]);

  if (batch) {
    return (
      <div className="dsel" role="region" aria-label="Résultat du lot">
        <BatchResult batch={batch} onClose={props.onCloseBatch} onAbort={props.onAbortBatch} onCancelLine={props.onCancelLine} onOpenItem={props.onOpenItem} />
      </div>
    );
  }
  if (selected.length === 0 && !confirm) return null;

  const counts: Record<Gesture, number> = {
    classify: gestureTargets(selected, 'classify').length,
    refuse: gestureTargets(selected, 'refuse').length,
    authorize: gestureTargets(selected, 'authorize').length,
  };
  const gestures: Gesture[] = ['classify', 'refuse', 'authorize'];
  const tone = confirm?.gesture === 'refuse' ? 'refuse' : undefined;
  const sending = confirm?.plan?.steps.length ?? 0;

  return (
    <div className="dsel" role="region" aria-label={confirm ? 'Sélection, confirmation' : 'Sélection'} data-tone={tone}>
      {confirm ? (
        <div className="drecap" ref={recap} tabIndex={-1}>
          <p className="drecap__title">
            {many(counts[confirm.gesture], 'élément', 'éléments')} : {VERB[confirm.gesture].noun}, second clic pour envoyer
          </p>
          {confirm.error ? <p className="decide__late" role="alert">{confirm.error}</p> : null}
          {confirm.plan ? <RecapLines gesture={confirm.gesture} plan={confirm.plan} onReview={onReview} /> : <p role="status">Relecture des propositions…</p>}
        </div>
      ) : null}
      <p className="dsel__count">
        <span>
          <b className="num">{selected.length}</b> {selected.length > 1 ? 'sélectionnés' : 'sélectionné'}
        </span>
        {!confirm ? (
          <button type="button" className="dlinkbtn" onClick={onClear}>
            Tout désélectionner
          </button>
        ) : null}
      </p>
      {confirm ? (
        <div className="dsel__actions">
          <button type="button" className="btn btn--ghost" onClick={onDismissConfirm}>
            Annuler <kbd className="kbd">Échap</kbd>
          </button>
          <button
            type="button"
            className={`btn ${confirm.gesture === 'refuse' ? 'btn--danger' : 'btn--primary'}`}
            data-armed=""
            onClick={onConfirm}
            disabled={!confirm.plan || sending === 0}
          >
            Confirmer : {VERB[confirm.gesture].noun} {sending}
          </button>
        </div>
      ) : (
        <div className="dsel__actions">
          {gestures.map((gesture) => (
            <button
              key={gesture}
              type="button"
              data-gesture={gesture}
              className={`btn btn--sm${gesture === 'refuse' ? ' btn--danger' : gesture === 'authorize' ? ' btn--primary' : ''}`}
              onClick={() => onGesture(gesture)}
              disabled={counts[gesture] === 0}
              aria-label={`${VERB[gesture].long} : ${many(counts[gesture], 'élément', 'éléments')}`}
            >
              <span className="dsel__long" aria-hidden="true">{VERB[gesture].long}</span>
              <span className="dsel__short" aria-hidden="true">{VERB[gesture].short}</span> <span className="dcount num" aria-hidden="true">{counts[gesture]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
