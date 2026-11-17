import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { fetchHealth } from '../api.ts';
import type { HealthError } from '../api.ts';
import { subscribe } from '../events.ts';
import { formatAgo, plural } from '../format.ts';
import { healthMessage, healthSource } from '../health.ts';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Sondage de /api/health tant que l'onglet est visible : une panne de claude se voit sans recharger la page. */
export const HEALTH_POLL_MS = 20_000;
/** Au-delà, « et N autres » : le bandeau ne doit pas pousser l'écran hors de vue. */
const MAX_SHOWN = 4;

/** Erreurs de /api/health : relues toutes les 20 s (onglet visible), à chaque (re)connexion du flux et sur demande. */
function useHealthErrors(): { errors: HealthError[]; reload: () => void } {
  const [errors, setErrors] = useState<HealthError[]>([]);
  const reloadRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    let controller: AbortController | null = null;
    let lastJson = '[]';
    let alive = true;
    const load = async (): Promise<void> => {
      controller?.abort();
      const mine = new AbortController();
      controller = mine;
      try {
        const health = await fetchHealth(mine.signal);
        if (!alive || mine.signal.aborted) return;
        const next = Array.isArray(health.errors) ? health.errors : [];
        const json = JSON.stringify(next);
        if (json !== lastJson) {
          lastJson = json;
          setErrors(next);
        }
      } catch {
        // Serveur injoignable : la ligne « hors ligne » et iZy le disent déjà ; on garde la dernière liste.
      }
    };
    reloadRef.current = () => void load();
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, HEALTH_POLL_MS);
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    const unsubscribe = subscribe((event) => {
      if (event.type === 'hello' || event.type === 'rescan' || event.type === 'persona') void load();
    });
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
      controller?.abort();
    };
  }, []);
  const reload = useCallback(() => reloadRef.current(), []);
  return { errors, reload };
}

/** Commande de réparation, avec un bouton pour la copier (le presse-papiers peut être refusé : on le dit). */
function FixCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  useEffect(() => {
    if (copied === 'idle') return undefined;
    const timer = setTimeout(() => setCopied('idle'), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <span className="health__fix">
      <span className="health__fixlabel">Pour réparer, dans PowerShell :</span>
      <code className="health__command">{command}</code>
      <button
        type="button"
        className="btn health__copy"
        onClick={() => {
          void navigator.clipboard?.writeText(command).then(() => setCopied('ok'), () => setCopied('failed'));
        }}
      >
        Copier
      </button>
      <span className="health__copied" role="status">
        {copied === 'ok' ? 'Copiée.' : copied === 'failed' ? 'Copie refusée par le navigateur.' : ''}
      </span>
    </span>
  );
}

/**
 * Bandeau des erreurs du serveur (issue #21), sous le bandeau laque, sur tous les écrans : visible sans clic dès qu'il
 * y en a, absent sinon. Même modèle « Erreur » que les erreurs du registre (DESIGN.md) : fond PANNE, liseré, triangle.
 * Les messages viennent du serveur et s'affichent en texte brut.
 */
export function ServerIssues() {
  const { errors, reload } = useHealthErrors();
  const titleId = useId();
  if (errors.length === 0) return null;
  const shown = errors.slice(0, MAX_SHOWN);
  const more = errors.length - shown.length;
  return (
    <div className="health">
      <section className="regerr health__panel" aria-labelledby={titleId} role="status">
        <div className="health__head">
          <h2 className="regerr__title" id={titleId}>
            <StatusGlyph status="PANNE" />
            {plural(errors.length, 'problème côté serveur', 'problèmes côté serveur')}
          </h2>
          <button type="button" className="btn health__retry" onClick={reload}>
            Relire
          </button>
        </div>
        <p className="regerr__lead">Le serveur tourne, mais une partie de ce qu’il lit ou lance est en panne. La liste se met à jour seule.</p>
        <ul className="regerr__list">
          {shown.map((error) => (
            <li className="regerr__item health__item" key={error.id}>
              <span className="regerr__where health__source">{healthSource(error.id)}</span>
              <span className="regerr__message">
                {healthMessage(error)}
                {error.fix ? <FixCommand command={error.fix} /> : null}
              </span>
              <time className="regerr__since num" dateTime={error.at} title={error.at}>
                {formatAgo(error.at)}
              </time>
            </li>
          ))}
        </ul>
        {more > 0 ? <p className="regerr__more">et {plural(more, 'autre', 'autres')}, détail dans /api/health</p> : null}
      </section>
    </div>
  );
}
