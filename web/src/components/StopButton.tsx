import { useEffect, useRef } from 'react';
import type { StopControl, StopPhase } from '../hooks.ts';
import { Spinner, StopIcon } from './Icons.tsx';

const LABELS: Record<'idle' | 'confirm' | 'sending', string> = {
  idle: 'Arrêter',
  confirm: 'Confirmer l’arrêt',
  sending: 'Envoi de la demande…',
};

/**
 * Arrêt d'un run : un bouton danger qui s'arme lui-même (second appui dans les 4 s, pas de modale : fond plein PANNE,
 * « Confirmer l'arrêt »), puis l'état « Arrêt demandé… » jusqu'au statut final. Le focus suit la commande : bouton →
 * état, et retour au bouton si l'envoi échoue, pour qu'un clavier ne se retrouve jamais sur rien. Pendant l'envoi, le
 * bouton reste focalisable (`aria-disabled`), il n'agit plus. `big` : 52 px (barre de mission).
 */
export function StopButton({ control, big = false }: { control: StopControl; big?: boolean }) {
  const { phase } = control;
  const button = useRef<HTMLButtonElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const before = useRef<StopPhase>(phase);

  useEffect(() => {
    const was = before.current;
    before.current = phase;
    if (was !== 'sending') return;
    if (phase === 'requested' || phase === 'late') anchor.current?.focus();
    else if (phase === 'idle') button.current?.focus();
  }, [phase]);

  if (phase === 'requested' || phase === 'late') {
    const late = phase === 'late';
    return (
      // Le focus va sur un conteneur neutre ; c'est la région `role="status"` à l'intérieur qui annonce.
      <div className="stopanchor" ref={anchor} tabIndex={-1}>
        <p className="stopstate" role="status" data-late={late} data-big={big ? 'true' : undefined}>
          {late ? <span className="stopstate__dot" aria-hidden="true" /> : <Spinner className="icon spinner stopstate__spin" />}
          {late ? 'Arrêt demandé, le worker ne répond pas' : 'Arrêt demandé…'}
        </p>
      </div>
    );
  }

  const label = LABELS[phase];
  const sending = phase === 'sending';
  return (
    <>
      <button
        ref={button}
        type="button"
        className={['btn btn--danger stopbtn', big ? 'btn--big' : null].filter(Boolean).join(' ')}
        data-phase={phase}
        data-armed={phase === 'confirm' ? '' : undefined}
        aria-disabled={sending ? 'true' : undefined}
        aria-busy={sending ? 'true' : undefined}
        onClick={(event) => {
          if (sending) return;
          // Double-clic : le second clic n'est pas une confirmation (le délai de garde du hook couvre le reste).
          if (event.detail > 1) return;
          control.press();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && phase === 'confirm') {
            event.stopPropagation();
            control.cancel();
          } else if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
            // Touche maintenue : pas de clic répété, donc pas de confirmation par inertie.
            event.preventDefault();
          }
        }}
      >
        {sending ? <Spinner /> : <StopIcon />}
        {label}
        {phase === 'confirm' ? <span className="stopbtn__timer" aria-hidden="true" /> : null}
      </button>
      <span className="visually-hidden" role="status">
        {phase === 'confirm' ? 'Appuyer encore pour confirmer l’arrêt, ou Échap pour annuler.' : ''}
      </span>
    </>
  );
}
