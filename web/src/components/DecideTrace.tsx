// Trace d'une ligne en tête de la file « À décider » (#41, D207) : la dernière décision, avec « Annuler » quand le geste
// s'annule, « Voir la suite » après une autorisation ou une réponse. Ne sert aussi qu'à dire qu'un lien profond ne
// mène à rien (« Ce run n'attend plus de décision »).

import { hm } from '../homeData.ts';
import { runPath } from '../routes.ts';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

export interface TraceData {
  /** Change à chaque trace : relance l'annonce aux lecteurs d'écran. */
  key: number;
  tone: 'done' | 'absent';
  /** « Refusée », « Recette faite »… */
  verb: string;
  /** Libellé de l'élément décidé ; absent pour une trace « absent ». */
  label?: string;
  at: number;
  /** Geste annulable : DELETE sur `decision`, `recette` ou `brouillon`, par `decideOn`. */
  cancel?: { decideOn: string; runId: string; mode: 'decision' | 'recette' | 'brouillon' };
  /** Run à ouvrir (la suite lancée, ou le run introuvable dans la file). */
  followRunId?: string | null;
  followLabel?: string;
  error?: string | null;
}

interface DecideTraceProps {
  trace: TraceData;
  cancelling: boolean;
  onCancel: () => void;
  onDismiss: () => void;
}

export function DecideTrace({ trace, cancelling, onCancel, onDismiss }: DecideTraceProps) {
  const absent = trace.tone === 'absent';
  return (
    <div className="dtrace" data-tone={trace.tone}>
      <StatusGlyph status={absent ? 'TIMEOUT' : 'ARRETE'} />
      <span role="status">
        <b>{trace.verb}</b>
        {absent ? null : (
          <>
            {' '}
            à <span className="num">{hm(trace.at)}</span>
          </>
        )}
        {trace.label ? <> : {trace.label}</> : null}
      </span>
      {trace.cancel ? (
        <button type="button" className="dlinkbtn" onClick={onCancel} disabled={cancelling}>
          {cancelling ? 'Annulation…' : 'Annuler'}
        </button>
      ) : null}
      {trace.followRunId ? (
        <Link to={runPath(trace.followRunId)} className="dlinkbtn">
          {trace.followLabel ?? 'Voir la suite'}
        </Link>
      ) : null}
      {trace.error ? <span className="decide__late">{trace.error}</span> : null}
      <button type="button" className="dlinkbtn" onClick={onDismiss} aria-label="Fermer ce message">
        Fermer
      </button>
    </div>
  );
}
