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
  /** `aria-pressed` : vrai en pause. */
  pressed: boolean;
  disabled: boolean;
  title: string;
  aria: string;
}

/** Heure locale courte (« 11 h 02 ») d'une date ISO ; « ? » si illisible. */
export function hourLabel(iso: string | null): string {
  if (iso === null) return '?';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '?';
  return `${String(d.getHours()).padStart(2, '0')} h ${String(d.getMinutes()).padStart(2, '0')}`;
}

const departs = (n: number): string => `${n} ${n > 1 ? 'départs automatiques' : 'départ automatique'}`;

export function pillOf(state: AutonomyState | null): Pill | null {
  if (state === null) return null;
  const base = { count: null, cap: null, pressed: false, disabled: false };
  if (state.pause.active) {
    const since = state.pause.at === null ? '' : ` depuis ${hourLabel(state.pause.at)}`;
    return {
      ...base,
      state: 'pause',
      label: 'Pause autonome',
      pressed: true,
      title: `En pause${since} : rien d’automatique ne part. Cliquer pour reprendre.`,
      aria: `Autonomie en pause${since} : rien d’automatique ne part. Reprendre.`,
    };
  }
  if (!state.readable) {
    return {
      ...base,
      state: 'unreadable',
      label: 'Illisible',
      disabled: true,
      title: 'autonomie.json illisible : rien d’automatique ne part. Corriger le fichier.',
      aria: 'Autonomie : autonomie.json illisible, rien d’automatique ne part.',
    };
  }
  const d = state.declenches;
  if (d === undefined) {
    return {
      ...base,
      state: 'on',
      label: 'Auto',
      title: 'Autonomie en marche. Cliquer pour mettre en pause.',
      aria: 'Autonomie en marche. Mettre en pause.',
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
      aria: `Autonomie : plafond atteint, ${said}. Mettre en pause.`,
    };
  }
  const said = d.today === 0 ? `aucun départ automatique aujourd’hui (plafond : ${d.cap})` : `${departs(d.today)} sur ${d.cap} aujourd’hui`;
  return {
    ...base,
    ...counts,
    state: 'on',
    label: 'Auto',
    title: `${said.charAt(0).toUpperCase()}${said.slice(1)}. Cliquer pour mettre en pause.`,
    aria: `Autonomie en marche : ${said}. Mettre en pause.`,
  };
}
