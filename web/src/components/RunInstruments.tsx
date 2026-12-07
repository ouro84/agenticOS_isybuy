import { plural } from '../format.ts';
import { SIGN_ALERT_MS } from '../runDetailModel.ts';
import { formatBoot, formatChrono, timeOf } from '../runLive.ts';
import type { StepsDigest } from '../runLive.ts';

interface RunInstrumentsProps {
  digest: StepsDigest;
  now: number;
  /** En direct : le dernier signe a sa case ; à la fin, il ne dit plus rien. */
  live: boolean;
  /** Démarrage de claude (`meta.bootMs`), null s'il est inconnu. */
  boot: number | null;
  /** Modèle de la session, pour la case Démarrage. */
  model: string | null;
}

/** Familles les plus appelées, en une ligne : « Jira ×14, Lecture ×9, Commande ×6 ». */
function topFamilies(digest: StepsDigest): string {
  return digest.families
    .slice(0, 3)
    .map(({ family, count }) => `${family.label} ×${count}`)
    .join(', ');
}

/**
 * Instruments du run (#131), en tête des détails techniques : une rangée de cases sobres, valeur et légende écrites.
 * Étapes, dernier signe (en direct), outils appelés, démarrage. Le coût n'y est plus : il n'est connu qu'à la fin et se
 * lit dans la fiche technique.
 */
export function RunInstruments({ digest, now, live, boot, model }: RunInstrumentsProps) {
  const signAt = timeOf(digest.lastSignAt);
  const since = Number.isFinite(signAt) ? Math.max(0, now - signAt) : null;
  const stale = since !== null && since > SIGN_ALERT_MS;
  return (
    <dl className="run-stats" aria-label="Instruments du run">
      <div className="run-stat">
        <dt>Étapes</dt>
        <dd className="run-stat__v num">{digest.steps}</dd>
        <dd className="run-stat__s">dont {plural(digest.says, 'message', 'messages')}</dd>
      </div>
      {live ? (
        <div className="run-stat" data-stale={stale ? 'true' : undefined}>
          <dt>Dernier signe</dt>
          <dd className="run-stat__v num">{since === null ? '—' : formatChrono(since)}</dd>
          <dd className="run-stat__s">{since === null ? 'aucune étape pour l’instant' : 'alerte au-delà de 5 min'}</dd>
        </div>
      ) : null}
      <div className="run-stat">
        <dt>Outils appelés</dt>
        <dd className="run-stat__v num">{digest.tools}</dd>
        <dd className="run-stat__s">{digest.tools > 0 ? topFamilies(digest) : 'aucun appel pour l’instant'}</dd>
      </div>
      {boot !== null ? (
        <div className="run-stat">
          <dt>Démarrage</dt>
          <dd className="run-stat__v num">{formatBoot(boot)}</dd>
          <dd className="run-stat__s">{model ?? 'modèle par défaut'}</dd>
        </div>
      ) : null}
    </dl>
  );
}
