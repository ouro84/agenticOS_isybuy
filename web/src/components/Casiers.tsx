// Briques de la boîte CR gardées du tableau des casiers (« La loge ») : le tableau lui-même est remplacé sur l'accueil
// par l'annonciateur (HomeAnnunciator.tsx) et les groupes d'« À relire » (HomeInbox.tsx). Restent la marque de non-lu
// (`Lamp`, aussi employée par RunRow dans l'Historique), les ancres des groupes et le défilement doux vers une ancre.
import { useState } from 'react';
import type { InboxGroup, RunSummary } from '../api.ts';

/** Ordre des groupes de la boîte (R26). */
export const CASIER_GROUPS: readonly InboxGroup[] = ['a-valider', 'echecs', 'partiels', 'ok'];

export const RUNNING_ANCHOR = 'band-title';
export const groupAnchor = (group: InboxGroup): string => `group-${group}`;

/** Instant d'arrivée d'un CR dans la boîte : sa fin, à défaut sa création. */
export const arrivedAt = (run: RunSummary): number => Date.parse(run.endedAt ?? run.createdAt);

/**
 * Marque de non-lu (losange sarcelle de 8 px, `.lamp` de styles.css). `ignite` est lu au montage seulement : une marque
 * qui s'allume sous les yeux joue « allumer » une fois (fondu, puis un losange qui s'étend et s'éteint) ; une marque
 * déjà allumée au chargement, non.
 */
export function Lamp({ ignite = false, label }: { ignite?: boolean; label?: string }) {
  const [play] = useState(ignite);
  return (
    <span
      className="lamp"
      data-ignite={play ? '' : undefined}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
    />
  );
}

/**
 * Défile jusqu'au titre d'un groupe (doux, ou instantané en mouvement réduit), sous le bandeau collant, puis y pose
 * le focus sans faire défiler une seconde fois.
 */
export function goToAnchor(id: string): boolean {
  const target = document.getElementById(id);
  if (!target) return false;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const header = document.querySelector('.topbar')?.getBoundingClientRect().height ?? 0;
  const gap = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const top = target.getBoundingClientRect().top + window.scrollY - header - gap;
  window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  return true;
}
