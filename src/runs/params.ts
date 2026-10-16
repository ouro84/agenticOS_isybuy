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
  const empty: string[] = [];
  for (const param of action.params) {
    // Propriété propre seulement : un nom déclaré comme `toString` ne lit jamais le prototype.
    const given = Object.hasOwn(raw, param.name) ? raw[param.name] : undefined;
    if (given === undefined) {
      if (param.default !== undefined) values[param.name] = param.default;
      else if (param.required) missing.push(`--${param.name}`);
      continue;
    }
    // Un requis vide ou fait d'espaces ne vaut pas une valeur (et `path.resolve('')` rendrait le dossier courant).
    if (param.required && given.trim() === '') {
      empty.push(`--${param.name}`);
      continue;
    }
    // Un chemin facultatif donné vide reste vide, comme omis : `path.resolve(cwd, '')` rendrait le dossier courant.
    values[param.name] = param.type === 'path' && given.trim() !== '' ? path.resolve(callerCwd, given) : given;
  }
  if (missing.length > 0) return { error: `paramètre requis manquant pour ${action.id} : ${missing.join(', ')}` };
  if (empty.length > 0) return { error: `paramètre requis vide pour ${action.id} : ${empty.join(', ')}` };
  return { values };
}

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

/** Instant au format `2026-10-15T07:15:00+02:00 (jeudi)` : ISO 8601 en heure locale avec décalage, jour en français. */
export function formatNow(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const offset = -now.getTimezoneOffset();
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)} (${WEEKDAYS[now.getDay()]})`
  );
}

/**
 * Remplace chaque {{nom}} par sa valeur ; un paramètre facultatif non fourni devient une chaîne vide.
 * `reserved` porte les variables d'AgenticOS (now) : elles passent avant les paramètres, qui ne peuvent pas les porter.
 */
export function substitute(text: string, values: ParamValues, reserved: ParamValues = {}): string {
  return text.replace(PLACEHOLDER_PATTERN, (_, name: string) => reserved[name] ?? values[name] ?? '');
}

/**
 * Instantané de l'action tel qu'il sera exécuté : arguments et consigne substitués.
 * Une consigne en prompt_file est lue ici, au lancement : le worker n'ouvre plus le fichier.
 * {{now}} prend l'instant du lancement (`now` injectable pour les tests) et reste figé dans l'instantané.
 */
export function snapshotAction(action: Action, values: ParamValues, now: Date = new Date()): Action {
  const reserved = { now: formatNow(now) };
  if (action.runner === 'script') return { ...action, args: action.args.map((arg) => substitute(arg, values, reserved)) };
  if (action.runner === 'claude') {
    const template = action.prompt ?? readFileSync(action.promptFile!, 'utf8');
    return { ...action, prompt: substitute(template, values, reserved) };
  }
  return { ...action };
}
