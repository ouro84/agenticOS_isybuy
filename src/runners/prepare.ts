// Étape de préparation d'une action claude (ADR-0019) : un script du fournisseur lancé par le worker avant claude,
// par le même mécanisme que le runner script, dans un dossier créé par l'OS (`runs/<id>/prepare/`).
// L'OS ne sait rien de ce que le script prépare : il juge sur le code de sortie, le délai et le contenu du dossier.

import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  DEVICE_PATH_PATTERN, PREPARE_DIR_TOKEN, PREPARE_MAX_ARGS, PREPARE_MAX_SUCCESS_CODES, PREPARE_MAX_TIMEOUT_MS,
  prepareArgProblem, prepareExpectProblem,
} from '../registry/schema.ts';
import type { ClaudeAction, PrepareStep } from '../registry/schema.ts';
import { maskSecrets } from '../runs/secrets.ts';
import type { TranscriptEvent } from '../runs/store.ts';
import type { KillResult } from './kill.ts';
import { LaunchError } from './process.ts';
import type { KilledBy } from './process.ts';
import { runScript } from './script.ts';

/** Nom du dossier préparé dans le dossier du run. */
export const PREPARE_DIR_NAME = 'prepare';

/** Ce que meta.json garde de la préparation (champ `prepare`), écrit par le worker seul. */
export interface PrepareRecord {
  status: 'OK' | 'PANNE' | 'ARRETE';
  cause: string | null;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  exitCode: number | null;
  timedOut: boolean;
  /** Dossier préparé (chemin absolu dérivé de l'identifiant du run). */
  dir: string;
}

/**
 * Revalide l'étape relue d'un instantané (meta.json synchronisé, donc modifiable, ADR-0015) : même forme que le
 * chargeur l'a produite. Rend le problème en une ligne, ou null. Le fichier de commande doit encore exister.
 */
export function prepareProblem(step: unknown): string | null {
  if (typeof step !== 'object' || step === null || Array.isArray(step)) return 'étape de préparation illisible';
  const { command, args, timeoutMs, successCodes, expect } = step as Record<string, unknown>;
  if (typeof command !== 'string' || command.startsWith('-') || DEVICE_PATH_PATTERN.test(command) || /^[\\/]{2}/.test(command) || !path.isAbsolute(command)) {
    return `commande de préparation invalide : ${JSON.stringify(String(command).slice(0, 200))}`;
  }
  if (!['.ps1', '.exe'].includes(path.extname(command).toLowerCase())) return `commande de préparation non gérée : ${command}`;
  if (!Array.isArray(args) || args.length > PREPARE_MAX_ARGS) return 'arguments de préparation illisibles';
  for (const arg of args) {
    const problem = prepareArgProblem(arg);
    if (problem) return `argument de préparation refusé : ${problem}`;
  }
  if (typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > PREPARE_MAX_TIMEOUT_MS) {
    return 'délai de préparation invalide';
  }
  if (!Array.isArray(successCodes) || successCodes.length === 0 || successCodes.length > PREPARE_MAX_SUCCESS_CODES
    || !successCodes.every((code) => typeof code === 'number' && Number.isInteger(code) && code >= 0 && code <= 255)) {
    return 'codes de succès de préparation invalides';
  }
  if (expect !== undefined) {
    const problem = prepareExpectProblem(expect);
    if (problem) return `fichier attendu refusé : ${problem}`;
  }
  return null;
}

export type PrepareOutcome =
  | { status: 'OK'; record: PrepareRecord }
  | { status: 'PANNE'; record: PrepareRecord; report: string }
  /** `launched` : false si le Stop est arrivé avant le spawn du script. */
  | { status: 'ARRETE'; record: PrepareRecord; report: string; launched: boolean };

const TAIL = 50;
const CAUSE_MAX = 200;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

/** Dernière ligne non vide, sans contrôle, secrets masqués, 200 caractères au plus ; null s'il n'y en a pas. */
function lastLine(lines: readonly string[]): string | null {
  const last = [...lines].reverse().map((line) => line.replace(CONTROL_CHARS, ' ').trim()).find((line) => line !== '');
  if (!last) return null;
  const masked = maskSecrets(last, CAUSE_MAX);
  return masked.length > CAUSE_MAX ? `${masked.slice(0, CAUSE_MAX - 1)}…` : masked;
}

function formatMs(ms: number): string {
  return ms % 60_000 === 0 ? `${ms / 60_000} min` : `${Math.round(ms / 1000)} s`;
}

/**
 * Lance l'étape : crée le dossier, remplace `{{prepare_dir}}`, lance le script (sortie et erreur dans le transcript),
 * puis juge. Code hors `successCodes`, délai dépassé, fichier attendu absent ou dossier vide : PANNE. Stop : ARRETE.
 * `dir` vient du worker (identifiant du run), jamais de l'instantané. LaunchError si l'étape relue est invalide.
 */
export async function runPrepare(
  action: ClaudeAction & { prepare: PrepareStep },
  dir: string,
  options: {
    onSpawn: (pid: number) => void;
    onLine: (event: TranscriptEvent) => void;
    env?: NodeJS.ProcessEnv;
    signal?: AbortSignal;
    onKill?: (result: KillResult, by: KilledBy) => void;
  },
): Promise<PrepareOutcome> {
  const problem = prepareProblem(action.prepare);
  if (problem) throw new LaunchError(problem);
  const step = action.prepare;
  const started = new Date();
  const record = (patch: Partial<PrepareRecord>): PrepareRecord => {
    const ended = new Date();
    return {
      status: 'OK', cause: null, exitCode: null, timedOut: false, ...patch,
      startedAt: started.toISOString(), endedAt: ended.toISOString(), durationMs: ended.getTime() - started.getTime(), dir,
    };
  };
  const panne = (cause: string, extra: Partial<PrepareRecord> = {}, details: string[] = []): PrepareOutcome => ({
    status: 'PANNE',
    record: record({ ...extra, status: 'PANNE', cause }),
    report: [`La préparation a échoué : ${cause}.`, 'Claude n’a pas été lancé : coût nul.', ...details].join('\n\n'),
  });

  if (!existsSync(step.command) || !statSync(step.command).isFile()) return panne(`script de préparation introuvable : ${step.command}`);
  try {
    mkdirSync(dir, { recursive: true });
  } catch (error) {
    return panne(`dossier préparé impossible à créer : ${(error as Error).message}`);
  }
  options.onLine({ stream: 'system', line: `préparation : ${path.basename(step.command)} lancé, dossier ${dir}` });
  const result = await runScript(
    {
      ...action, runner: 'script', command: step.command, timeoutMs: step.timeoutMs,
      args: step.args.map((arg) => arg.split(PREPARE_DIR_TOKEN).join(dir)),
    },
    {
      ...options,
      env: { ...options.env, AGENTICOS_PREPARE_DIR: dir },
      // Sortie d'un script qui manipule un jeton : secrets masqués ligne à ligne avant le transcript.
      onLine: (event) => options.onLine(event.stream === 'claude' ? event : { ...event, line: maskSecrets(event.line) }),
    },
  );
  // Et avant le CR.
  const tail = (lines: readonly string[]) => lines.slice(-TAIL).map((line) => maskSecrets(line)).join('\n');
  const sections: string[] = [];
  if (result.stdout.length > 0) sections.push(`## Sortie de la préparation\n\n\`\`\`\n${tail(result.stdout)}\n\`\`\``);
  if (result.stderr.length > 0) sections.push(`## Erreurs de la préparation\n\n\`\`\`\n${tail(result.stderr)}\n\`\`\``);

  if (!result.launched || result.stopped) {
    const rec = record({ status: 'ARRETE', cause: 'arrêtée à la demande', exitCode: result.exitCode });
    options.onLine({ stream: 'system', line: 'préparation : arrêtée à la demande' });
    return {
      status: 'ARRETE', record: rec, launched: result.launched,
      report: ['La préparation a été arrêtée à la demande. Claude n’a pas été lancé : coût nul.', ...sections].join('\n\n'),
    };
  }
  let outcome: PrepareOutcome;
  if (result.timedOut) {
    outcome = panne(`préparation : délai de ${formatMs(step.timeoutMs)} dépassé`, { timedOut: true, exitCode: result.exitCode }, sections);
  } else if (result.exitCode === null || !step.successCodes.includes(result.exitCode)) {
    const detail = lastLine(result.stderr) ?? lastLine(result.stdout);
    outcome = panne(`préparation : code de sortie ${result.exitCode ?? 'inconnu'}${detail ? ` : ${detail}` : ''}`, { exitCode: result.exitCode }, sections);
  } else if (step.expect !== undefined && !isFile(path.join(dir, step.expect))) {
    outcome = panne(`préparation : fichier attendu absent : ${step.expect}`, { exitCode: result.exitCode }, sections);
  } else if (step.expect === undefined && isEmptyDir(dir)) {
    outcome = panne('préparation : dossier préparé vide', { exitCode: result.exitCode }, sections);
  } else {
    outcome = { status: 'OK', record: record({ exitCode: result.exitCode }) };
  }
  options.onLine({
    stream: 'system',
    line: `préparation : ${outcome.status}${outcome.record.cause ? ` (${outcome.record.cause})` : ''} en ${Math.round(outcome.record.durationMs / 1000)} s`,
  });
  return outcome;
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function isEmptyDir(dir: string): boolean {
  try {
    return readdirSync(dir).length === 0;
  } catch {
    return true;
  }
}
