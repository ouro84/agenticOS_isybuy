// Paramètres d'un run : validation contre la déclaration de l'action, puis substitution.

import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Action, ClaudeAction } from '../registry/schema.ts';
import { DEVICE_PATH_PATTERN, isSkillMode, paramPatternRegExp, PLACEHOLDER_PATTERN } from '../registry/schema.ts';
import { stripBom } from '../util/guards.ts';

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
  // Motif : une valeur non vide, donnée ou par défaut, doit correspondre en entier (une valeur vide vaut « omis »).
  const invalid: string[] = [];
  for (const param of action.params) {
    const value = values[param.name];
    if (param.pattern === undefined || value === undefined || value === '') continue;
    let matches = false;
    try {
      matches = paramPatternRegExp(param.pattern).test(value);
    } catch {
      // Motif illisible (action construite hors du chargeur) : rien ne peut le respecter.
    }
    if (!matches) invalid.push(`--${param.name} ne respecte pas le motif ${param.pattern}`);
  }
  if (invalid.length > 0) return { error: `paramètre invalide pour ${action.id} : ${invalid.join(' ; ')}` };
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

const SOLE_PLACEHOLDER = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/;

/** Même dossier une fois résolu ; sans casse sous Windows. */
export function sameDir(a: string, b: string): boolean {
  const norm = (value: string) => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(a) === norm(b);
}

/**
 * `add_dirs` d'une action une fois ses `{{param}}` remplacés, sans toucher au disque : chemins résolus, sans doublon.
 * Une entrée `{{param}}` dont le paramètre facultatif est vide est retirée. Lève une erreur sur une entrée qui n'est
 * ni un chemin absolu ni `{{param}}` de type path (action construite hors du chargeur).
 */
export function expandAddDirs(action: Pick<ClaudeAction, 'addDirs' | 'params'>, values: ParamValues): string[] {
  const dirs: string[] = [];
  for (const entry of action.addDirs ?? []) {
    let dir = entry;
    const sole = SOLE_PLACEHOLDER.exec(entry);
    if (sole) {
      const param = action.params.find((candidate) => candidate.name === sole[1]);
      if (param?.type !== 'path') throw new Error(`add_dirs : {{${sole[1]}}} n'est pas un paramètre de type path`);
      const value = Object.hasOwn(values, sole[1]) ? values[sole[1]] : '';
      if (typeof value !== 'string' || value.trim() === '') continue;
      dir = value;
    } else if (entry.includes('{{') || entry.includes('}}')) {
      throw new Error(`add_dirs : entrée refusée « ${entry} » (un chemin, ou {{paramètre}} seul)`);
    }
    if (!path.isAbsolute(dir)) throw new Error(`add_dirs : chemin non absolu : ${dir}`);
    const resolved = path.resolve(dir);
    if (!dirs.some((known) => sameDir(known, resolved))) dirs.push(resolved);
  }
  return dirs;
}

/**
 * Ce qui interdit d'ouvrir un dossier à claude par `--add-dir`, ou null : chemin d'appareil (\\?\ ou \\.\, qui
 * contourne le contrôle de racine : \\?\UNC\localhost\C$), chemin non absolu, racine de volume (un `C:\` ouvrirait
 * tout le disque), introuvable, pas un dossier. `isDirectory` injectable (tests).
 */
export function addDirProblem(dir: string, isDirectory: (dir: string) => boolean | null = statDirectory): string | null {
  if (DEVICE_PATH_PATTERN.test(dir)) return `préfixe de chemin d’appareil refusé : ${dir}`;
  if (!path.isAbsolute(dir)) return `chemin non absolu : ${dir}`;
  const resolved = path.resolve(dir);
  if (path.parse(resolved).root === resolved) return `racine de volume refusée : ${resolved}`;
  const found = isDirectory(resolved);
  if (found === null) return `dossier introuvable : ${resolved}`;
  if (!found) return `pas un dossier : ${resolved}`;
  return null;
}

/** true : dossier ; false : autre chose ; null : introuvable ou illisible. */
function statDirectory(dir: string): boolean | null {
  try {
    return statSync(dir).isDirectory();
  } catch {
    return null;
  }
}

/** Corps d'un SKILL.md : frontmatter YAML de tête (`---` … `---`) et BOM retirés. */
export function skillBody(content: string): string {
  return stripBom(content).replace(/^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/, '').trim();
}

/** Lecture d'un fichier de consigne au lancement ; l'erreur dit lequel. */
function readPromptSource(kind: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`${kind} illisible : ${(error as Error).message}`);
  }
}

/**
 * Instantané de l'action tel qu'il sera exécuté : arguments et consigne substitués.
 * Une consigne en prompt_file est lue ici, au lancement : le worker n'ouvre plus le fichier.
 * {{now}} prend l'instant du lancement (`now` injectable pour les tests) et reste figé dans l'instantané.
 * Mode skill : `skill` donne la consigne `/nom arguments` (une commande ne s'étend qu'en tête de message) ; `skillFile`
 * donne le corps du SKILL.md précédé de ses arguments. L'instantané garde `skill` ou `skillFile`, marqueur du mode.
 * `addDirs` : substitués puis vérifiés un par un. Toute exception ici = aucun run créé (launchRun, code 2).
 */
export function snapshotAction(action: Action, values: ParamValues, now: Date = new Date(), read: SourceReader = readPromptSource): Action {
  return withoutRegistryOnly(buildSnapshot(action, values, now, read));
}

/** Lecture d'un fichier de consigne (`kind` le nomme dans l'erreur) ; le paquet cloud lit la branche principale du fournisseur (ADR-0056). */
export type SourceReader = (kind: string, file: string) => string;

/**
 * `echeance` (ADR-0054) se lit dans le registre courant, à la lecture ; `suggestion` (ADR-0064) ne sert qu'à
 * `agenticos suggestions` ; `stationOmitted` (#231) qu'à la fiche de l'action. Aucune n'entre dans l'instantané : un run
 * reste identique à l'octet.
 */
function withoutRegistryOnly(action: Action): Action {
  if (!Object.hasOwn(action, 'echeance') && !Object.hasOwn(action, 'suggestion') && !Object.hasOwn(action, 'stationOmitted')) return action;
  const copy = { ...action };
  delete copy.echeance;
  delete copy.suggestion;
  delete copy.stationOmitted;
  return copy;
}

function buildSnapshot(action: Action, values: ParamValues, now: Date, readPromptSource: SourceReader): Action {
  const reserved = { now: formatNow(now) };
  if (action.runner === 'script') return { ...action, args: action.args.map((arg) => substitute(arg, values, reserved)) };
  if (action.runner === 'claude') {
    const { addDirs: _declared, ...rest } = action;
    const addDirs = expandAddDirs(action, values);
    for (const dir of addDirs) {
      const problem = addDirProblem(dir);
      if (problem) throw new Error(`add_dirs : ${problem}`);
    }
    // subjectContext reste tel que le registre le déclare (ADR-0044) ; absent pour une action qui ne le déclare pas.
    const base = { ...rest, ...(addDirs.length > 0 && { addDirs }) };
    // Préambule de l'étape de préparation (ADR-0019) : texte du fournisseur en tête de la consigne, jamais substitué.
    // Lu ici, au lancement, comme un prompt_file. La ligne finale du dossier préparé est ajoutée par le runner.
    if (action.prepare !== undefined && action.skill !== undefined) throw new Error('prepare : interdit avec skill');
    const preamble = action.prepare?.preambleFile === undefined ? '' : readPromptSource('préambule de préparation', action.prepare.preambleFile).replace(/^﻿/, '').trim();
    const withPreamble = (prompt: string) => (preamble === '' ? prompt : `${preamble}\n\n${prompt}`);
    if (isSkillMode(action)) {
      const args = action.skillArgs === undefined ? '' : substitute(action.skillArgs, values, reserved).trim();
      if (action.skill !== undefined) return { ...base, prompt: `/${action.skill}${args ? ` ${args}` : ''}` };
      const body = skillBody(readPromptSource('skill_file', action.skillFile!));
      if (body === '') throw new Error(`skill_file vide : ${action.skillFile}`);
      return { ...base, prompt: withPreamble(`Applique le skill ci-dessous.\n\nArguments : ${args || 'aucun'}\n\n---\n\n${body}`) };
    }
    const template = action.prompt ?? readPromptSource('consigne', action.promptFile!);
    return { ...base, prompt: withPreamble(substitute(template, values, reserved)) };
  }
  return { ...action };
}
