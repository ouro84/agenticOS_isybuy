// Écran Runs (#131, ADR-0058) : ce que la liste montre au-dessus des filtres classiques, sans React ni DOM. Runs en cours
// épinglés en tête, filtres rapides (Tous, Non lus, À décider, Pannes), runs de maintenance masqués par défaut.
//
// La maintenance se reconnaît aux données du registre (fournisseur d'iZy OS, `state_of`), jamais au nom d'une action
// (coquille neutre, ADR-0001) : la règle est celle de l'écran Lancer (`isMaintenance`, actionsModel.ts).
import { isMaintenance } from './actionsModel.ts';
import type { ActionSummary, RunSummary, Step } from './api.ts';
import { STATUS_GROUPS } from './filters.ts';
import type { FilterState } from './filters.ts';

/** Dit si un run vient d'une action de maintenance. */
export type MaintenanceTest = (run: Pick<RunSummary, 'actionId' | 'provider'>) => boolean;

/**
 * Test de maintenance d'un run, d'après le registre lu par `/api/actions`. Une action absente du registre (supprimée) ne
 * garde que son fournisseur, relevé dans le run : un run d'iZy OS reste de la maintenance.
 */
export function maintenanceTest(actions: readonly Pick<ActionSummary, 'id' | 'provider' | 'stateOf'>[]): MaintenanceTest {
  const stateOf = new Map(actions.map((action) => [action.id, action.stateOf ?? null]));
  return (run) => isMaintenance({ provider: run.provider, stateOf: stateOf.get(run.actionId) ?? null });
}

/* ---------- Runs en cours, épinglés en tête ---------- */

/** Runs en cours : ceux qui tournent, du plus ancien départ au plus récent, puis la file dans l'ordre de départ. */
export function pinnedRuns(items: readonly RunSummary[]): RunSummary[] {
  const running = items.filter((run) => run.status === 'EN_COURS');
  const startOf = (run: RunSummary): number => Date.parse(run.startedAt ?? run.createdAt);
  const active = running.filter((run) => !run.queued).sort((a, b) => startOf(a) - startOf(b));
  const queued = running
    .filter((run) => run.queued)
    .sort((a, b) => (a.queuePosition ?? Number.MAX_SAFE_INTEGER) - (b.queuePosition ?? Number.MAX_SAFE_INTEGER));
  return [...active, ...queued];
}

/**
 * Les runs en cours sont épinglés en tête : la liste ne les répète pas, sauf quand le filtre les demande (groupe « En cours »
 * ou statut `EN_COURS` choisi dans « Plus de filtres »).
 */
export const listsRunning = (filters: Pick<FilterState, 'groups' | 'status'>): boolean =>
  filters.groups.includes('en-cours') || filters.status.includes('EN_COURS');

/** « 12:04 » (minutes et secondes) sous l'heure, « 1:02:04 » au-delà ; « 0:00 » pour un écart négatif ou illisible. */
export function elapsedClock(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/* ---------- Filtres rapides ---------- */

export type QuickFilter = 'tous' | 'non-lus' | 'a-decider' | 'pannes';

export const QUICK_FILTERS: readonly { key: QuickFilter; label: string }[] = [
  { key: 'tous', label: 'Tous' },
  { key: 'non-lus', label: 'Non lus' },
  { key: 'a-decider', label: 'À décider' },
  { key: 'pannes', label: 'Pannes' },
];

type QuickState = Pick<FilterState, 'decide' | 'unread' | 'groups' | 'status'>;

/**
 * Filtres rapides pressés. « À décider » remplace la liste par la file de décision : il est seul pressé. « Tous » est pressé
 * quand ni non-lus, ni groupe, ni statut ne filtre (la recherche, la période et le sujet restent à part).
 */
export function pressedQuick(form: QuickState): ReadonlySet<QuickFilter> {
  if (form.decide) return new Set(['a-decider']);
  const pressed = new Set<QuickFilter>();
  if (form.unread) pressed.add('non-lus');
  if (form.groups.includes('pannes')) pressed.add('pannes');
  if (!form.unread && form.groups.length === 0 && form.status.length === 0) pressed.add('tous');
  return pressed;
}

/**
 * Changement d'état d'un clic sur un filtre rapide. « Tous » retire non-lus, groupes et statuts, et quitte « À décider ».
 * « Non lus » et « Pannes » basculent, et ramènent à la liste ; depuis « À décider », ils s'allument. « À décider » bascule.
 */
export function quickPatch(key: QuickFilter, form: QuickState): Partial<FilterState> {
  switch (key) {
    case 'tous':
      return { decide: false, unread: false, groups: [], status: [] };
    case 'non-lus':
      return { decide: false, unread: form.decide ? true : !form.unread };
    case 'pannes': {
      const on = form.decide || !form.groups.includes('pannes');
      const next = on ? [...form.groups, 'pannes'] : form.groups.filter((group) => group !== 'pannes');
      // Ordre canonique de `group=` dans l'URL (STATUS_GROUPS), sans doublon.
      return { decide: false, groups: STATUS_GROUPS.map((group) => group.key).filter((group) => next.includes(group)) };
    }
    case 'a-decider':
      return { decide: !form.decide };
  }
}

/** Dernière étape qui dit ce que fait l'agent (appel d'outil, message, sortie, refus) ; null avant la première. */
export function lastStepOf(steps: readonly Step[]): Step | null {
  for (let n = steps.length - 1; n >= 0; n -= 1) {
    const step = steps[n];
    if (!step) continue;
    if (step.kind === 'tool' || step.kind === 'denied') return step;
    if ((step.kind === 'text' || step.kind === 'line') && (step.text ?? '').trim() !== '') return step;
  }
  return null;
}
