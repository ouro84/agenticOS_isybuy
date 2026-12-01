// `agenticos autonomie` (issue #44, ADR-0047) : seul écrivain d'`autonomie.json`. Le serveur la lance par le launcher ;
// rien d'autre n'écrit le fichier. Une modification se calcule par une fonction pure (`applyAutonomyChange`), puis
// s'écrit sous le verrou de la file : le worker et `continue --auto` relisent le fichier au geste.

import type { Action } from '../registry/schema.ts';
import { isProposableToolName } from '../runs/proposals.ts';
import { AUTONOMY_LEVELS, emptyAutonomy, MAX_ACCORDS, readAutonomy, writeAutonomy } from './file.ts';
import type { AutonomyEntry, AutonomyFile, AutonomyLevel } from './file.ts';

/** Préfixe d'un refus : le launcher le traduit en 409 (comme « Marquage impossible : »). */
export const AUTONOMY_PREFIX = 'Autonomie impossible : ';

export type AutonomyChange =
  | { kind: 'niveau'; actionId: string; niveau: AutonomyLevel }
  | { kind: 'accorder'; actionId: string; outil: string }
  | { kind: 'retirer'; actionId: string; outil: string }
  | { kind: 'pause'; active: boolean };

/** Lecture des arguments (déjà séparés par parseArgs) ; message d'erreur d'usage sinon. */
export function parseAutonomyArgs(input: {
  positionals: string[]; niveau?: string; accorder?: string; retirer?: string; pause?: string;
}): AutonomyChange | { error: string } {
  const given = ['niveau', 'accorder', 'retirer', 'pause'].filter((key) => input[key as keyof typeof input] !== undefined);
  if (given.length !== 1) return { error: 'une seule option parmi --niveau, --accorder, --retirer, --pause' };
  if (input.pause !== undefined) {
    if (input.positionals.length > 0) return { error: '--pause ne prend pas d’action' };
    if (input.pause !== 'on' && input.pause !== 'off') return { error: '--pause attend on ou off' };
    return { kind: 'pause', active: input.pause === 'on' };
  }
  const [actionId, ...extra] = input.positionals;
  if (!actionId) return { error: 'action manquante : agenticos autonomie <action> --niveau …' };
  if (extra.length > 0) return { error: `argument en trop : ${extra[0]}` };
  if (input.niveau !== undefined) {
    if (!(AUTONOMY_LEVELS as readonly string[]).includes(input.niveau)) return { error: `--niveau attend ${AUTONOMY_LEVELS.join(', ')}` };
    return { kind: 'niveau', actionId, niveau: input.niveau as AutonomyLevel };
  }
  const outil = (input.accorder ?? input.retirer) as string;
  if (!isProposableToolName(outil)) return { error: 'outil invalide : nom MCP complet attendu (mcp__serveur__outil)' };
  return input.accorder !== undefined ? { kind: 'accorder', actionId, outil } : { kind: 'retirer', actionId, outil };
}

/**
 * Applique une modification. Pur. L'action doit exister au registre (une action valide) ; `accorder` exige un outil de
 * ses `proposable_tools`. `automatique` pose `depuis` = maintenant à chaque écriture (remise à zéro d'une suspension).
 * Retirer un niveau ne retire pas les accords ; une entrée « après 5 » sans accord disparaît du fichier.
 */
export function applyAutonomyChange(
  current: AutonomyFile, change: AutonomyChange, actions: readonly Action[], now: string,
): { ok: true; file: AutonomyFile; message: string; changed: boolean } | { ok: false; reason: string } {
  const file: AutonomyFile = { schemaVersion: 1, pause: current.pause, actions: { ...current.actions } };
  if (change.kind === 'pause') {
    file.pause = { active: change.active, at: now };
    return { ok: true, file, message: `Pause autonome ${change.active ? 'activée' : 'levée'}`, changed: true };
  }
  const action = actions.find((candidate) => candidate.id === change.actionId);
  if (!action) return { ok: false, reason: `action inconnue ou invalide au registre : ${change.actionId}` };
  const before: AutonomyEntry = file.actions[change.actionId] ?? { niveau: 'apres-5', accords: [] };
  let entry: AutonomyEntry;
  let message: string;
  if (change.kind === 'niveau') {
    entry = change.niveau === 'automatique'
      ? { niveau: 'automatique', depuis: now, accords: [...before.accords] }
      : { niveau: change.niveau, accords: [...before.accords] };
    message = `Niveau de ${change.actionId} : ${change.niveau}`;
  } else {
    if (action.runner !== 'claude') return { ok: false, reason: `l’action ${change.actionId} n’est pas une action claude` };
    const declared = (action as { proposableTools?: string[] }).proposableTools ?? [];
    const has = before.accords.some((accord) => accord.outil === change.outil);
    if (change.kind === 'accorder') {
      if (!declared.includes(change.outil)) return { ok: false, reason: `outil absent des proposable_tools de ${change.actionId} : ${change.outil}` };
      if (has) return { ok: true, file: current, message: `Accord déjà donné : ${change.outil}`, changed: false };
      if (before.accords.length >= MAX_ACCORDS) return { ok: false, reason: `${MAX_ACCORDS} accords au plus par action` };
      entry = { ...before, accords: [...before.accords, { outil: change.outil, at: now }] };
      message = `Accord donné à ${change.actionId} : ${change.outil}`;
    } else {
      if (!has) return { ok: true, file: current, message: `Accord déjà absent : ${change.outil}`, changed: false };
      entry = { ...before, accords: before.accords.filter((accord) => accord.outil !== change.outil) };
      message = `Accord retiré à ${change.actionId} : ${change.outil}`;
    }
  }
  if (entry.niveau === 'apres-5' && entry.accords.length === 0) delete file.actions[change.actionId];
  else file.actions[change.actionId] = entry;
  return { ok: true, file, message, changed: true };
}

/**
 * Lit, modifie, écrit. À appeler sous le verrou de la file. Un fichier illisible n'est jamais écrasé (refus). Rend le
 * code de sortie : 0 écrit ou déjà dans cet état, 2 refus, 1 écriture impossible.
 */
export function runAutonomyChange(
  change: AutonomyChange, actions: readonly Action[],
  io: { now?: () => Date; log?: (line: string) => void; error?: (line: string) => void } = {},
): number {
  const log = io.log ?? ((line: string) => console.log(line));
  const error = io.error ?? ((line: string) => console.error(line));
  const read = readAutonomy();
  if (read.state === 'invalid') {
    error(`${AUTONOMY_PREFIX}${read.error} : corriger ou retirer le fichier d’abord (il n’est jamais écrasé)`);
    return 2;
  }
  // Une entrée ignorée à la lecture disparaîtrait à la réécriture (accords écrits à la main compris) : refus, rien d'écrasé.
  if (read.state === 'ok' && read.warnings.length > 0) {
    error(`${AUTONOMY_PREFIX}${read.warnings[0]} : corriger le fichier d’abord (une entrée ignorée serait effacée)`);
    return 2;
  }
  const result = applyAutonomyChange(read.state === 'absent' ? emptyAutonomy() : read.file, change, actions, (io.now?.() ?? new Date()).toISOString());
  if (!result.ok) {
    error(`${AUTONOMY_PREFIX}${result.reason}`);
    return 2;
  }
  if (result.changed) {
    try {
      writeAutonomy(result.file);
    } catch (failure) {
      error(`autonomie.json non écrit (${(failure as NodeJS.ErrnoException).code ?? 'erreur'})`);
      return 1;
    }
  }
  log(result.message);
  return 0;
}
