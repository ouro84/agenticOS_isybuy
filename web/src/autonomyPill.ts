// Pastille d'autonomie de la barre haute (#45, ADR-0050) : l'état, les textes et l'effet du clic, sans React ni DOM.
// Priorité des états : pause, fichier illisible, plafond atteint, en marche. Le clic bascule la pause (route existante) ;
// fichier illisible, rien à basculer : le bouton est inactif et dit pourquoi.
import type { AutonomyState } from './autonomyApi.ts';

export type PillState = 'on' | 'pause' | 'cap' | 'unreadable';

export interface Pill {
  state: PillState;
  label: string;
  /** Départs du jour (« 3 »), ou null quand l'état ne le dit pas. */
  count: string | null;
  /** Plafond (« /10 »), ou null. */
  cap: string | null;
  /** Rendu `aria-disabled` (le focus et l'infobulle restent au clavier) : rien à basculer. */
  disabled: boolean;
  title: string;
  /**
   * Nom accessible : il commence par le texte visible (« Auto 3/10 », WCAG 2.5.3), puis dit l'action. Pas d'`aria-pressed` :
   * l'action est dans le nom, l'état dans le libellé.
   */
  aria: string;
}

/** Heure locale courte (« 11 h 02 ») d'une date ISO ; « ? » si illisible. */
export function hourLabel(iso: string | null): string {
  if (iso === null) return '?';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '?';
  return `${String(d.getHours()).padStart(2, '0')} h ${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Texte visible de la pastille (libellé, puis « 3/10 ») : le nom accessible commence par lui. */
const visible = (label: string, count: string | null, cap: string | null): string => (count === null ? label : `${label} ${count}${cap ?? ''}`);

const departs = (n: number): string => `${n} ${n > 1 ? 'départs automatiques' : 'départ automatique'}`;

export function pillOf(state: AutonomyState | null): Pill | null {
  if (state === null) return null;
  const base = { count: null, cap: null, disabled: false };
  if (state.pause.active) {
    const since = state.pause.at === null ? '' : ` depuis ${hourLabel(state.pause.at)}`;
    return {
      ...base,
      state: 'pause',
      label: 'Pause autonome',
      title: `En pause${since} : rien d’automatique ne part. Cliquer pour reprendre.`,
      aria: `Pause autonome${since} — cliquer pour reprendre`,
    };
  }
  if (!state.readable) {
    return {
      ...base,
      state: 'unreadable',
      label: 'Illisible',
      disabled: true,
      title: 'autonomie.json illisible : rien d’automatique ne part. Corriger le fichier.',
      aria: 'Illisible — autonomie.json illisible, rien d’automatique ne part',
    };
  }
  const d = state.declenches;
  if (d === undefined) {
    return {
      ...base,
      state: 'on',
      label: 'Auto',
      title: 'Autonomie en marche. Cliquer pour mettre en pause.',
      aria: 'Auto — cliquer pour mettre en pause',
    };
  }
  if (d.cap === 0) {
    // Plafond à 0 : coupé par la configuration, ce n'est pas un plafond atteint.
    return {
      ...base,
      state: 'cap',
      label: 'Coupé',
      title: 'Départs d’événement coupés (autoRunsPerDay: 0). Cliquer pour mettre en pause.',
      aria: 'Coupé — départs d’événement coupés (autoRunsPerDay: 0), cliquer pour mettre en pause',
    };
  }
  const counts = { count: String(d.today), cap: `/${d.cap}` };
  if (d.today >= d.cap) {
    const said = `${departs(d.today)} aujourd’hui ; les suivants attendront demain`;
    return {
      ...base,
      ...counts,
      state: 'cap',
      label: 'Plafond atteint',
      title: `Plafond atteint : ${said}. Cliquer pour mettre en pause.`,
      aria: `${visible('Plafond atteint', counts.count, counts.cap)} — ${said}, cliquer pour mettre en pause`,
    };
  }
  const said = d.today === 0 ? `aucun départ automatique aujourd’hui (plafond : ${d.cap})` : `${departs(d.today)} sur ${d.cap} aujourd’hui`;
  return {
    ...base,
    ...counts,
    state: 'on',
    label: 'Auto',
    title: `${said.charAt(0).toUpperCase()}${said.slice(1)}. Cliquer pour mettre en pause.`,
    aria: `${visible('Auto', counts.count, counts.cap)} — ${said}, cliquer pour mettre en pause`,
  };
}
