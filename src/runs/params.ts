// Paramètres d'un run : validation contre la déclaration de l'action, puis substitution.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Action } from '../registry/schema.ts';
import { PLACEHOLDER_PATTERN } from '../registry/schema.ts';

export type ParamValues = Record<string, string>;

/** Valide les paramètres passés en ligne de commande. Les chemins sont résolus depuis le dossier de l'appelant. */
export function resolveParams(
  action: Action,
  raw: ParamValues,
  callerCwd: string,
): { values: ParamValues } | { error: string } {
  const declared = new Map(action.params.map((param) => [param.name, param]));
  const unknown = Object.keys(raw).filter((name) => !declared.has(name));
  if (unknown.length > 0) {
    const known = action.params.map((param) => `--${param.name}`).join(', ') || 'aucun';
    return { error: `paramètre inconnu pour ${action.id} : ${unknown.map((name) => `--${name}`).join(', ')} (attendus : ${known})` };
  }

  const values: ParamValues = {};
  const missing: string[] = [];
  for (const param of action.params) {
    const given = raw[param.name];
    if (given === undefined) {
      if (param.default !== undefined) values[param.name] = param.default;
      else if (param.required) missing.push(`--${param.name}`);
      continue;
    }
    values[param.name] = param.type === 'path' ? path.resolve(callerCwd, given) : given;
  }
  if (missing.length > 0) return { error: `paramètre requis manquant pour ${action.id} : ${missing.join(', ')}` };
  return { values };
}

/** Remplace chaque {{nom}} par sa valeur ; un paramètre facultatif non fourni devient une chaîne vide. */
export function substitute(text: string, values: ParamValues): string {
  return text.replace(PLACEHOLDER_PATTERN, (_, name: string) => values[name] ?? '');
}

/**
 * Instantané de l'action tel qu'il sera exécuté : arguments et consigne substitués.
 * Une consigne en prompt_file est lue ici, au lancement : le worker n'ouvre plus le fichier.
 */
export function snapshotAction(action: Action, values: ParamValues): Action {
  if (action.runner === 'script') return { ...action, args: action.args.map((arg) => substitute(arg, values)) };
  if (action.runner === 'claude') {
    const template = action.prompt ?? readFileSync(action.promptFile!, 'utf8');
    return { ...action, prompt: substitute(template, values) };
  }
  return { ...action };
}
