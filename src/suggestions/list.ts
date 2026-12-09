// Liste des suggestions du poste (#222, ADR-0064) : ce que `agenticos suggestions` montre et que la procédure
// d'installation lit en JSON. Pur : registre, tâches lues du Planificateur et `autonomie.json` sont injectés.
//
// Rien ne s'écrit ici. Chaque case porte les arguments de la commande à lancer (`agenticos schedule …`,
// `agenticos autonomie …`), qui reste le seul écrivain et revérifie tout. Rien ne remplace l'existant (D451) : une tâche
// ou un niveau déjà choisis ne sont jamais proposés cochés à la place.

import type { AutonomyRead } from '../autonomy/file.ts';
import type { Action, SuggestedCadence } from '../registry/schema.ts';
import { describeFrequency } from '../schedule/models.ts';
import type { Frequency } from '../schedule/models.ts';
import { planningView } from '../server/schedule.ts';
import type { PlanningContext, ScheduledTask } from '../server/schedule.ts';

export type CadenceState = 'absente' | 'posee' | 'differente' | 'heritee' | 'lecture-seule' | 'sans-objet' | 'inconnu';
export type AutonomyState = 'a-poser' | 'deja' | 'different' | 'inconnu';

export interface CadenceItem {
  cadence: Frequency;
  /** Réglage suggéré en une phrase. */
  libelle: string;
  params: Record<string, string>;
  si: 'cloud' | null;
  etat: CadenceState;
  /** Case cochée par défaut (D452) : seulement une cadence `absente`. */
  cochee: boolean;
  /** Arguments à passer à `agenticos` pour poser la case ; null : pas de case. */
  commande: string[] | null;
  /** Tâche lue qui planifie déjà l'action. */
  tache: { chemin: string; reglage: string; active: boolean } | null;
  raison: string | null;
}

export interface AutonomyItem {
  case: 'niveau' | 'accord';
  niveau?: string;
  outil?: string;
  etat: AutonomyState;
  /** Niveau lu dans `autonomie.json` (`apres-5` par défaut) ; absent si le fichier est illisible. */
  actuel?: string;
  /** Toujours décochée (D428). */
  cochee: false;
  /** Ce que la case permet. */
  effet: string;
  commande: string[] | null;
}

export interface ActionSuggestions {
  action: string;
  label: string;
  fournisseur: string;
  cadence: CadenceItem | null;
  autonomie: AutonomyItem[];
}

export interface SuggestionsReport {
  schemaVersion: 1;
  planificateur: { lisible: boolean; erreur: string | null; dossier: string };
  autonomie: { lisible: boolean; erreur: string | null };
  actions: ActionSuggestions[];
}

export interface SuggestionsInput {
  actions: readonly Action[];
  /** Tâches lues (tous les `taskFolders`) ; null si le Planificateur est illisible. */
  tasks: readonly ScheduledTask[] | null;
  taskError: string | null;
  autonomy: AutonomyRead;
  context: PlanningContext;
  /** Registre explicite (`--registry`) : repris dans chaque commande. */
  registryFile?: string;
}

const LEVEL_EFFECTS: Record<string, string> = {
  automatique: 'iZy OS répond seul aux questions de cette action et autorise ses propositions accordées, sans te demander, tant qu’elle n’est pas suspendue ni en pause.',
  'apres-5': 'iZy OS propose de passer en automatique après 5 décisions prises telles quelles d’affilée.',
  demander: 'iZy OS ne propose jamais de passer cette action en automatique.',
};

const sorted = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => (
  item !== null && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
    : item
));

/** Arguments de `agenticos schedule set` pour une cadence suggérée. */
export function scheduleSetArgs(actionId: string, cadence: SuggestedCadence): string[] {
  const f = cadence.frequency;
  const args = ['schedule', 'set', actionId, '--modele', f.type];
  if (f.type === 'quotidien' || f.type === 'jours-ouvres') args.push('--heure', f.heure);
  else if (f.type === 'hebdomadaire') args.push('--heure', f.heure, '--jours', f.jours.join(','), '--semaines', String(f.semaines));
  else args.push('--heures', String(f.heures), '--debut', f.debut, '--fin', f.fin, '--jours', f.jours);
  for (const [name, value] of Object.entries(cadence.params)) args.push('--param', `${name}=${value}`);
  return args;
}

function cadenceItem(action: Action, cadence: SuggestedCadence, input: SuggestionsInput, cloudPresent: boolean): CadenceItem {
  const withRegistry = (args: string[]): string[] => (input.registryFile === undefined ? args : [...args, '--registry', input.registryFile]);
  const base = {
    cadence: cadence.frequency, libelle: describeFrequency(cadence.frequency), params: { ...cadence.params }, si: cadence.si ?? null,
  };
  const item = (etat: CadenceState, extra: Partial<CadenceItem> = {}): CadenceItem => ({
    ...base, etat, cochee: false, commande: null, tache: null, raison: null, ...extra,
  });
  if (cadence.si === 'cloud' && !cloudPresent) return item('sans-objet', { raison: 'aucune action cloud au registre' });
  if (input.context.unavailable !== null) return item('inconnu', { raison: input.context.unavailable });
  if (input.tasks === null) return item('inconnu', { raison: input.taskError ?? 'Planificateur illisible' });
  const view = planningView(action, input.tasks, input.context);
  const set = withRegistry(scheduleSetArgs(action.id, cadence));
  if (view.task === null) return item('absente', { cochee: true, commande: set });
  const task = view.task;
  const tache = { chemin: task.path, reglage: task.label, active: task.enabled };
  if (task.modifiable) {
    if (view.others.length > 0) return item('lecture-seule', { tache, raison: `l’action est aussi planifiée par ${view.others.join(', ')}` });
    const same = task.frequency !== null && sorted(task.frequency) === sorted(cadence.frequency) && sorted(task.params) === sorted(cadence.params);
    if (same && task.enabled) return item('posee', { tache });
    return item('differente', { tache, commande: set, raison: task.enabled ? null : 'tâche désactivée' });
  }
  if (task.reason === 'heritee' && task.reprisable) {
    return item('heritee', { tache, commande: withRegistry(['schedule', 'reprendre', action.id]), raison: task.detail });
  }
  return item('lecture-seule', { tache, raison: task.detail });
}

function autonomyItems(action: Action, input: SuggestionsInput): AutonomyItem[] {
  const suggested = action.suggestion?.autonomie;
  if (suggested === undefined) return [];
  const withRegistry = (args: string[]): string[] => (input.registryFile === undefined ? args : [...args, '--registry', input.registryFile]);
  const read = input.autonomy;
  const entry = read.state === 'invalid' ? undefined : read.file.actions[action.id];
  const current = read.state === 'invalid' ? undefined : entry?.niveau ?? 'apres-5';
  const items: AutonomyItem[] = [];
  if (suggested.niveau !== undefined) {
    const niveau = suggested.niveau;
    const etat: AutonomyState = current === undefined ? 'inconnu' : current === niveau ? 'deja' : current === 'apres-5' ? 'a-poser' : 'different';
    items.push({
      case: 'niveau', niveau, etat, ...(current !== undefined && { actuel: current }), cochee: false,
      effet: LEVEL_EFFECTS[niveau]!,
      commande: etat === 'a-poser' ? withRegistry(['autonomie', action.id, '--niveau', niveau]) : null,
    });
  }
  for (const outil of suggested.accords) {
    const given = entry?.accords.some((accord) => accord.outil === outil) ?? false;
    const etat: AutonomyState = read.state === 'invalid' ? 'inconnu' : given ? 'deja' : 'a-poser';
    items.push({
      case: 'accord', outil, etat, ...(current !== undefined && { actuel: current }), cochee: false,
      effet: `Autorise ${outil} sans ton clic : une écriture hors du poste. L’accord ne joue que si l’action est au niveau automatique.`,
      commande: etat === 'a-poser' ? withRegistry(['autonomie', action.id, '--accorder', outil]) : null,
    });
  }
  return items;
}

/** Construit la liste, dans l'ordre du registre ; seules les actions qui portent une suggestion valide y figurent. */
export function buildSuggestions(input: SuggestionsInput): SuggestionsReport {
  const cloudPresent = input.actions.some((action) => action.runner === 'claude' && action.cloud === true);
  const actions: ActionSuggestions[] = [];
  for (const action of input.actions) {
    if (action.suggestion === undefined) continue;
    actions.push({
      action: action.id, label: action.label, fournisseur: action.provider,
      cadence: action.suggestion.cadence === undefined ? null : cadenceItem(action, action.suggestion.cadence, input, cloudPresent),
      autonomie: autonomyItems(action, input),
    });
  }
  return {
    schemaVersion: 1,
    planificateur: {
      lisible: input.tasks !== null && input.context.unavailable === null,
      erreur: input.context.unavailable ?? (input.tasks === null ? input.taskError ?? 'Planificateur illisible' : null),
      dossier: input.context.scheduleFolder,
    },
    autonomie: { lisible: input.autonomy.state !== 'invalid', erreur: input.autonomy.state === 'invalid' ? input.autonomy.error : null },
    actions,
  };
}

const CADENCE_TEXT: Record<CadenceState, string> = {
  absente: 'à poser',
  posee: 'déjà posée',
  differente: 'réglée autrement',
  heritee: 'tâche héritée, à reprendre',
  'lecture-seule': 'tâche existante, gérée à la main',
  'sans-objet': 'sans objet',
  inconnu: 'état inconnu',
};
const AUTONOMY_TEXT: Record<AutonomyState, string> = { 'a-poser': 'à poser', deja: 'déjà donné', different: 'autre choix fait', inconnu: 'état inconnu' };

/** Arguments à montrer dans une ligne de texte : un argument à espace est mis entre guillemets. */
const shown = (args: string[]): string => args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ');

/** Rendu texte, pour l'utilisateur. `[x]` : case cochée par défaut ; `[ ]` : décochée ; sans case : rien à poser. */
export function formatSuggestions(report: SuggestionsReport): string[] {
  const lines: string[] = [];
  if (!report.planificateur.lisible) lines.push(`Planificateur : ${report.planificateur.erreur}`);
  if (!report.autonomie.lisible) lines.push(`Autonomie : ${report.autonomie.erreur}`);
  if (report.actions.length === 0) lines.push('(aucune suggestion au registre)');
  for (const entry of report.actions) {
    lines.push(`${entry.action} — ${entry.label} (${entry.fournisseur})`);
    const box = (cochee: boolean, commande: string[] | null): string => (commande === null ? '   ' : cochee ? '[x]' : '[ ]');
    if (entry.cadence !== null) {
      const c = entry.cadence;
      const params = Object.entries(c.params).map(([name, value]) => `${name}=${value}`).join(' ');
      const detail = [c.tache ? `${c.tache.chemin} : ${c.tache.reglage}${c.tache.active ? '' : ' (désactivée)'}` : null, c.raison === c.tache?.reglage ? null : c.raison].filter(Boolean).join(' ; ');
      lines.push(`  ${box(c.cochee, c.commande)} Cadence : ${c.libelle}${params ? ` (${params})` : ''} — ${CADENCE_TEXT[c.etat]}${detail ? ` (${detail})` : ''}`);
      if (c.commande !== null) lines.push(`        agenticos ${shown(c.commande)}`);
    }
    for (const item of entry.autonomie) {
      const what = item.case === 'niveau' ? `Niveau ${item.niveau}` : `Accord ${item.outil}`;
      const actuel = item.case === 'niveau' && item.etat === 'different' ? ` (niveau actuel : ${item.actuel})` : '';
      lines.push(`  ${box(item.cochee, item.commande)} ${what} — ${AUTONOMY_TEXT[item.etat]}${actuel}`);
      lines.push(`        ${item.effet}`);
      if (item.commande !== null) lines.push(`        agenticos ${shown(item.commande)}`);
    }
  }
  return lines;
}
