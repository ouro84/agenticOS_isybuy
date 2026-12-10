// `izy-os installation verifier` (#49, D497, D500) : preuve de fin d'une installation, en lecture seule. Elle relit les runs
// commencés depuis le début de l'étape de fin : sante-connecteurs et l'action légère lancée depuis le dashboard doivent finir
// sur OK (D426) ; chaque routine posée (tâche active du dossier scheduleFolder qui lance une action) sur un verdict d'agent.
// Le garde-fou est ici, pas dans la consigne : la session lance seulement les gestes que cette sortie lui donne.

import { asciiJson } from '../schedule/writer.ts';
import { commandTarget } from '../schedule/command.ts';
import type { ScheduledTask } from '../server/schedule.ts';
import { SKIP_UNREADABLE, scanRuns } from '../runs/reader.ts';
import type { RunStatus } from '../runs/status.ts';
import { psQuote } from './diagnose.ts';

export const INSTALL_CHECK_FORMAT = 1;
/** Action de l'OS qui prouve les connecteurs claude.ai (D417, D426). */
export const HEALTH_ACTION = 'sante-connecteurs';
/** Verdicts d'agent qui font passer une routine (D500). */
export const ROUTINE_PASSING: readonly RunStatus[] = ['OK', 'PARTIEL', 'A_VALIDER', 'A_REPONDRE'];
/** Intervalle de relecture de --attendre. */
export const WAIT_STEP_MS = 15_000;

export type Role = 'connecteurs' | 'legere' | 'routine';
export type ItemState = 'ok' | 'en-cours' | 'absent' | 'echec' | 'inconnue';

export interface RunLite {
  id: string;
  actionId: string;
  status: RunStatus;
  cause: string | null;
  createdAt: string;
}

export interface RoutineTask {
  action: string;
  folder: string;
  name: string;
}

export type Launch = { mode: 'commande'; commande: string } | { mode: 'dashboard'; adresse: string };

export interface CheckItem {
  action: string;
  roles: Role[];
  /** `OK` : seul OK passe ; `verdict` : un verdict d'agent de ROUTINE_PASSING. */
  exige: 'OK' | 'verdict';
  etat: ItemState;
  run: string | null;
  statut: RunStatus | null;
  cause: string | null;
  /** Geste qui lance le run manquant ou à refaire ; null pour une action inconnue ou un run réussi. */
  lancer: Launch | null;
  constat: string;
}

export interface CheckResult {
  format: typeof INSTALL_CHECK_FORMAT;
  outil: 'izy-os';
  depuis: string;
  elements: CheckItem[];
  resume: Record<ItemState, number>;
  /** Aucun run exigé n'est en cours. */
  termine: boolean;
  /** Tous les runs exigés sont bons. */
  valide: boolean;
}

export interface CheckInput {
  since: number;
  light: string;
  port: number;
  /** Ids des actions du registre du poste. */
  actions: readonly string[];
  routines: readonly RoutineTask[];
  runs: readonly RunLite[];
}

/** Tâches actives de `scheduleFolder` qui lancent `run <action>` (forme écrite par `izy-os schedule`). */
export function routinesFromTasks(tasks: readonly ScheduledTask[], scheduleFolder: string, systemRoot: string): RoutineTask[] {
  const out: RoutineTask[] = [];
  for (const task of tasks) {
    if (task.folder.toLowerCase() !== scheduleFolder.toLowerCase() || task.state === 'Disabled') continue;
    const action = commandTarget(task, systemRoot);
    if (action !== null) out.push({ action, folder: task.folder, name: task.name });
  }
  return out;
}

/** Runs dont le meta.json est lisible, créés à partir de `since`. Un meta illisible est sauté. */
export function runsSince(dir: string, since: number): RunLite[] {
  // Fenêtre large sur la date de l'id (heure locale), puis filtre exact sur createdAt.
  const scan = scanRuns({ dir, directoriesOnly: true, since: since - 24 * 3_600_000, listError: 'empty', policy: SKIP_UNREADABLE });
  if (!scan.ok) return [];
  return scan.runs
    .filter(({ meta }) => Date.parse(meta.createdAt) >= since)
    .map(({ meta }) => ({ id: meta.id, actionId: meta.actionId, status: meta.status, cause: meta.cause ?? null, createdAt: meta.createdAt }));
}

function dashboardOf(port: number, action: string): Launch {
  return { mode: 'dashboard', adresse: `http://127.0.0.1:${port}/actions/${encodeURIComponent(action)}` };
}

/** Longueur affichée d'une cause. */
const CAUSE_SHOWN_MAX = 300;

/**
 * La cause vient d'un meta.json relu, donnée modifiable (ADR-0015) : sur une seule ligne, sans caractère de contrôle,
 * bornée, pour qu'elle ne fabrique pas une fausse ligne « lancer : » dans la sortie que la session lit.
 */
function cleanCause(cause: string | null): string | null {
  if (cause === null) return null;
  const flat = cause.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (flat === '') return null;
  return flat.length > CAUSE_SHOWN_MAX ? `${flat.slice(0, CAUSE_SHOWN_MAX)}…` : flat;
}

/** Juge les runs exigés. Pure. */
export function judgeInstallation(input: CheckInput): CheckResult {
  const wanted = new Map<string, { roles: Role[]; task: RoutineTask | null }>();
  const want = (action: string, role: Role, task: RoutineTask | null = null) => {
    const entry = wanted.get(action) ?? { roles: [], task: null };
    if (!entry.roles.includes(role)) entry.roles.push(role);
    entry.task ??= task;
    wanted.set(action, entry);
  };
  want(HEALTH_ACTION, 'connecteurs');
  want(input.light, 'legere');
  for (const routine of input.routines) want(routine.action, 'routine', routine);

  const known = new Set(input.actions);
  const elements: CheckItem[] = [];
  for (const [action, { roles, task }] of wanted) {
    const exige = roles.includes('connecteurs') || roles.includes('legere') ? 'OK' : 'verdict';
    // L'action légère se lance depuis le dashboard (D496) ; une routine, par sa tâche ; sinon, le dashboard.
    const launch: Launch = !roles.includes('legere') && task !== null
      ? { mode: 'commande', commande: `Start-ScheduledTask -TaskPath ${psQuote(task.folder)} -TaskName ${psQuote(task.name)}` }
      : dashboardOf(input.port, action);
    const item = (etat: ItemState, last: RunLite | null, lancer: Launch | null, constat: string): CheckItem => ({
      action, roles, exige, etat, run: last?.id ?? null, statut: last?.status ?? null, cause: cleanCause(last?.cause ?? null), lancer, constat,
    });
    if (!known.has(action)) {
      elements.push(item('inconnue', null, null, `${action} n'est pas une action du registre du poste`));
      continue;
    }
    const last = input.runs
      .filter((runItem) => runItem.actionId === action && Date.parse(runItem.createdAt) >= input.since)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id))
      .at(-1) ?? null;
    if (last === null) {
      elements.push(item('absent', null, launch, 'aucun run depuis le début de la vérification'));
    } else if (last.status === 'EN_COURS') {
      elements.push(item('en-cours', last, null, `run ${last.id} en cours`));
    } else if (exige === 'OK' ? last.status === 'OK' : ROUTINE_PASSING.includes(last.status)) {
      elements.push(item('ok', last, null, `run ${last.id} fini sur ${last.status}`));
    } else {
      const wantedText = exige === 'OK' ? 'OK attendu' : 'verdict d\'agent attendu (OK, PARTIEL, A_VALIDER, A_REPONDRE)';
      elements.push(item('echec', last, launch, `run ${last.id} fini sur ${last.status} : ${wantedText}`));
    }
  }
  const resume: Record<ItemState, number> = { ok: 0, 'en-cours': 0, absent: 0, echec: 0, inconnue: 0 };
  for (const element of elements) resume[element.etat]++;
  return {
    format: INSTALL_CHECK_FORMAT, outil: 'izy-os', depuis: new Date(input.since).toISOString(), elements, resume,
    termine: resume['en-cours'] === 0, valide: elements.every((element) => element.etat === 'ok'),
  };
}

const ROLE_TEXT: Record<Role, string> = { connecteurs: 'santé des connecteurs', legere: 'action légère', routine: 'routine' };
const STATE_TEXT: Record<ItemState, string> = { ok: 'ok', 'en-cours': 'en cours', absent: 'à lancer', echec: 'à reprendre', inconnue: 'inconnue' };

/** Une ligne par élément, puis le verdict. */
export function checkLines(result: CheckResult): string[] {
  const lines = result.elements.map((item) => {
    const head = `${STATE_TEXT[item.etat].padEnd(12)}${item.action} (${item.roles.map((role) => ROLE_TEXT[role]).join(', ')}) : ${item.constat}${item.cause ? ` — ${item.cause}` : ''}`;
    if (item.lancer === null) return head;
    return `${head}\n              ${item.lancer.mode === 'commande' ? `lancer : ${item.lancer.commande}` : `lancer depuis le dashboard : ${item.lancer.adresse}`}`;
  });
  lines.push(result.valide ? 'Installation vérifiée : tous les runs exigés sont bons.' : result.termine ? 'Installation pas encore vérifiée.' : 'Installation pas encore vérifiée : des runs tournent encore.');
  return lines;
}

export interface InstallCheckDeps {
  since: number;
  light: string;
  port: number;
  actions: readonly string[];
  /** Délai d'attente des runs en cours ; 0 : une seule lecture. */
  attendreMs: number;
  readRoutines: () => Promise<readonly RoutineTask[]>;
  readRuns: () => readonly RunLite[];
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  json: boolean;
  log: (line: string) => void;
}

/**
 * Lit, juge et relit tant que des runs tournent, jusqu'au délai. Codes : 0 validé, 1 pas encore (run absent, en cours,
 * raté ou action inconnue).
 */
export async function runInstallCheck(deps: InstallCheckDeps): Promise<0 | 1> {
  let routines: readonly RoutineTask[];
  try {
    routines = await deps.readRoutines();
  } catch (error) {
    // Sans la liste des tâches, une routine posée passerait inaperçue : rien n'est validé.
    deps.log(`Routines non vérifiées : ${error instanceof Error ? error.message.slice(0, 200) : 'erreur'}. Rien n'est validé ; corriger puis relancer la vérification.`);
    return 1;
  }
  const deadline = deps.now() + deps.attendreMs;
  let result = judgeInstallation({ since: deps.since, light: deps.light, port: deps.port, actions: deps.actions, routines, runs: deps.readRuns() });
  // Sous --attendre, un run pas encore apparu compte comme à venir : la tâche vient d'être lancée, ou l'utilisateur va
  // cliquer. Un run fini sur un échec n'est pas attendu : il faut le relancer.
  const pending = (current: CheckResult) => current.resume['en-cours'] + current.resume.absent > 0;
  while (pending(result) && deps.now() < deadline) {
    await deps.sleep(Math.min(WAIT_STEP_MS, deadline - deps.now()));
    result = judgeInstallation({ since: deps.since, light: deps.light, port: deps.port, actions: deps.actions, routines, runs: deps.readRuns() });
  }
  if (deps.json) deps.log(asciiJson(result));
  else for (const line of checkLines(result)) deps.log(line);
  return result.valide ? 0 : 1;
}
