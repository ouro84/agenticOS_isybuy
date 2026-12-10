// `izy-os config ajouter <clé> <valeur>` (#49, D495) : seul écrivain programmatique de config.yaml. Il ajoute une clé
// absente et ne change jamais une clé déjà réglée ; la valeur passe par la règle du chargement ; le document YAML est
// modifié en place, commentaires compris. L'humain reste libre d'éditer le fichier à la main.

import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isMap, parseDocument } from 'yaml';
import { CONFIG_KEYS, checkConfigValue, configFile, MAX_CONFIG_BYTES } from './config.ts';
import type { ConfigKey } from './config.ts';
import { STATION_NAME_PATTERN, stationPathProblem } from './registry/station-values.ts';
import { writeTextAtomic } from './runs/store.ts';

/** Préfixe d'un refus (code 2), comme « Fournisseur impossible : ». */
export const CONFIG_PREFIX = 'Configuration impossible : ';

/** Nom de fournisseur dans `poste.<fournisseur>.<valeur>` : celui d'un dossier de fournisseur, sans point. */
const PROVIDER_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

/** Lit `operatorName` ou `poste.<fournisseur>.<valeur>`. Le bloc `poste` entier ne s'écrit pas d'un coup. */
export function parseConfigKeyPath(key: string): { path: string[] } | { error: string } {
  const segments = key.split('.');
  const [top, ...rest] = segments;
  if (top === undefined || !(CONFIG_KEYS as readonly string[]).includes(top)) {
    return { error: `clé inconnue « ${key.slice(0, 60)} » (clés : celles de config.example.yaml, ou poste.<fournisseur>.<valeur>)` };
  }
  if (top === 'poste') {
    if (rest.length !== 2) return { error: 'une valeur de poste s’écrit poste.<fournisseur>.<valeur>' };
    const [provider, name] = rest as [string, string];
    if (!PROVIDER_SEGMENT.test(provider)) return { error: `nom de fournisseur « ${provider.slice(0, 60)} » refusé` };
    if (!STATION_NAME_PATTERN.test(name)) return { error: `nom de valeur « ${name.slice(0, 60)} » refusé (une lettre puis lettres et chiffres)` };
    return { path: segments };
  }
  if (rest.length > 0) return { error: `${top} se règle en entier : pas de sous-clé` };
  return { path: [top] };
}

export type AddResult =
  | { kind: 'written'; text: string }
  | { kind: 'same' }
  | { kind: 'different'; current: string }
  | { kind: 'refused'; reason: string };

export interface AddOptions {
  platform?: NodeJS.Platform;
  /** Existence sur le disque d'une valeur de poste (dossier ou fichier) ; son type se vérifie au chargement du registre. */
  exists?: (file: string) => boolean;
}

/** Valeur actuelle telle qu'un message la cite : texte tel quel, sinon JSON, bornée. */
function shown(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

/**
 * Ajoute `value` sous `keyPath` dans le texte d'un config.yaml. Pure. Une clé écrite sans valeur (`null`) compte comme
 * absente, comme au chargement. Rien n'est écrit si le texte est illisible, si une table attendue n'en est pas une, ou si
 * la valeur serait ignorée au chargement.
 */
export function addConfigValue(text: string, keyPath: readonly string[], value: unknown, options: AddOptions = {}): AddResult {
  const platform = options.platform ?? process.platform;
  const exists = options.exists ?? existsSync;
  const doc = parseDocument(text, { uniqueKeys: true, prettyErrors: false });
  if (doc.errors.length > 0) {
    const line = doc.errors[0]!.linePos?.[0]?.line;
    return { kind: 'refused', reason: `YAML illisible${line ? ` ligne ${line}` : ''} : corriger le fichier d’abord (il n’est jamais écrasé)` };
  }
  // `---` suivi de commentaires seuls : un scalaire null, que le chargement lit comme un fichier vide.
  if (isScalarNull(doc.contents)) doc.contents = null;
  if (doc.contents !== null && !isMap(doc.contents)) return { kind: 'refused', reason: 'la racine du fichier n’est pas une table de clés : corriger le fichier d’abord' };

  // Chaque table traversée doit être une table (ou absente).
  for (let depth = 1; depth < keyPath.length; depth++) {
    const node = doc.getIn(keyPath.slice(0, depth), true);
    if (node !== undefined && node !== null && !isMap(node) && !(isScalarNull(node))) {
      return { kind: 'refused', reason: `${keyPath.slice(0, depth).join('.')} n’est pas une table : corriger le fichier d’abord` };
    }
  }

  // La valeur passe la règle du chargement avant toute comparaison : une valeur mal typée est un refus, pas un conflit.
  const top = keyPath[0] as ConfigKey;
  let normalized: unknown;
  if (top === 'poste') {
    if (typeof value !== 'string') return { kind: 'refused', reason: 'une valeur de poste est un chemin (texte)' };
    const problem = stationPathProblem(value, platform);
    if (problem !== null) return { kind: 'refused', reason: `${keyPath.join('.')} : ${problem}` };
    normalized = comparablePath(value, platform);
  } else {
    const checked = checkConfigValue(top, value, platform);
    if (!checked.ok) return { kind: 'refused', reason: `${keyPath.join('.')} : ${checked.reason}` };
    normalized = checked.value;
  }

  // La valeur réglée se compare sous la même normalisation (chemin résolu, nom sans espaces autour).
  const current = doc.getIn(keyPath);
  if (current !== undefined && current !== null && !isScalarNull(current)) {
    const plain = toPlain(current);
    let comparable: unknown = plain;
    if (top === 'poste') {
      if (typeof plain === 'string' && stationPathProblem(plain, platform) === null) comparable = comparablePath(plain, platform);
    } else {
      const checked = checkConfigValue(top, plain, platform);
      if (checked.ok) comparable = checked.value;
    }
    return isDeepStrictEqual(comparable, normalized) ? { kind: 'same' } : { kind: 'different', current: shown(plain) };
  }

  if (top === 'poste' && !exists(value as string)) {
    return { kind: 'refused', reason: `${keyPath.join('.')} : ${value as string} introuvable sur le disque (le créer d’abord)` };
  }

  // Les tables manquantes ou vides (`poste:` sans valeur) se créent ; setIn ne descend pas dans un scalaire null.
  for (let depth = 1; depth < keyPath.length; depth++) {
    const node = doc.getIn(keyPath.slice(0, depth), true);
    if (node === undefined || node === null || isScalarNull(node)) doc.setIn(keyPath.slice(0, depth), doc.createNode({}));
  }
  doc.setIn(keyPath, doc.createNode(value));
  const topValue = toPlain(doc.get(top));
  const checked = checkConfigValue(top, topValue, platform);
  if (!checked.ok) return { kind: 'refused', reason: `${keyPath.join('.')} : ${checked.reason}` };
  const written = doc.toString();
  if (Buffer.byteLength(written, 'utf8') > MAX_CONFIG_BYTES) return { kind: 'refused', reason: `le fichier dépasserait ${MAX_CONFIG_BYTES / 1024} Ko` };
  return { kind: 'written', text: written };
}

/** Chemin comparable : résolu, sans séparateur final ; sans casse sous Windows, comme le système de fichiers. */
function comparablePath(file: string, platform: NodeJS.Platform): string {
  const resolved = platform === 'win32' ? path.win32.resolve(file) : path.posix.resolve(file);
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isScalarNull(node: unknown): boolean {
  return typeof node === 'object' && node !== null && 'value' in node && (node as { value: unknown }).value === null && !isMap(node);
}

function toPlain(node: unknown): unknown {
  return typeof node === 'object' && node !== null && 'toJSON' in node ? (node as { toJSON: () => unknown }).toJSON() : node;
}

export interface ConfigAddIo {
  /** Fichier visé ; `configFile()` par défaut (null sous `node --test` sans IZY_OS_CONFIG). */
  file?: string | null;
  /** La valeur est du JSON (entier, booléen, liste, table) plutôt qu'un texte. */
  json?: boolean;
  /**
   * Fichier UTF-8 qui porte la valeur en JSON (`--fichier`). Windows PowerShell 5.1 retire les guillemets doubles d'un
   * argument passé à un programme : un JSON avec des textes ne passe pas en ligne de commande.
   */
  valueFile?: string;
  exists?: (file: string) => boolean;
  log?: (line: string) => void;
  error?: (line: string) => void;
}

/**
 * Lit le fichier (absent : vide), applique, écrit d'un bloc. Codes : 0 écrit ou déjà à cette valeur, 3 déjà réglée à une
 * autre valeur (rien d'écrit), 2 refus préfixé, 1 écriture impossible. Un fichier illisible n'est jamais écrasé.
 */
export async function runConfigAdd(key: string, rawValue: string | null, io: ConfigAddIo = {}): Promise<0 | 1 | 2 | 3> {
  const log = io.log ?? ((line: string) => console.log(line));
  const error = io.error ?? ((line: string) => console.error(line));
  const refuse = (reason: string): 2 => {
    error(`${CONFIG_PREFIX}${reason}`);
    return 2;
  };
  const file = io.file === undefined ? configFile() : io.file;
  if (file === null) return refuse('aucun fichier de configuration visé (IZY_OS_CONFIG absente sous les tests)');
  const parsedKey = parseConfigKeyPath(key);
  if ('error' in parsedKey) return refuse(parsedKey.error);
  let value: unknown = rawValue;
  if (io.valueFile !== undefined) {
    let source: string;
    try {
      if (statSync(io.valueFile).size > MAX_CONFIG_BYTES) return refuse(`--fichier : plus de ${MAX_CONFIG_BYTES / 1024} Ko`);
      source = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(io.valueFile));
    } catch (failure) {
      return refuse(`--fichier : ${io.valueFile} illisible (${(failure as NodeJS.ErrnoException).code ?? 'pas en UTF-8'})`);
    }
    try {
      value = JSON.parse(source.replace(/^﻿/, ''));
    } catch {
      return refuse('--fichier : JSON invalide');
    }
  } else if (rawValue === null) {
    return refuse('valeur attendue (ou --fichier)');
  } else if (io.json) {
    try {
      value = JSON.parse(rawValue);
    } catch {
      return refuse('--json : valeur JSON invalide');
    }
  }
  // Un nombre, un booléen, une liste ou une table écrits en texte : le refus dit comment les passer.
  const typedHint = io.valueFile === undefined && !io.json && typeof rawValue === 'string' && /^\s*(-?\d+(\.\d+)?|true|false|\[[\s\S]*|\{[\s\S]*)\s*$/.test(rawValue)
    ? ' (une valeur non texte se passe avec --json, ou --fichier pour un JSON qui contient des textes)' : '';

  let text = '';
  if (existsSync(file)) {
    let bytes: Buffer;
    try {
      if (statSync(file).size > MAX_CONFIG_BYTES) return refuse(`fichier de plus de ${MAX_CONFIG_BYTES / 1024} Ko`);
      bytes = readFileSync(file);
    } catch (failure) {
      return refuse(`fichier illisible (${(failure as NodeJS.ErrnoException).code ?? 'erreur de lecture'})`);
    }
    if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
      return refuse('fichier en UTF-16 : le réenregistrer en UTF-8 d’abord (il n’est jamais écrasé)');
    }
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return refuse('encodage non UTF-8 : le réenregistrer en UTF-8 d’abord (il n’est jamais écrasé)');
    }
  }

  const result = addConfigValue(text, parsedKey.path, value, { ...(io.exists !== undefined && { exists: io.exists }) });
  switch (result.kind) {
    case 'refused':
      return refuse(`${result.reason}${typedHint}`);
    case 'same':
      log(`${key} déjà réglée à cette valeur dans ${file} : rien à écrire.`);
      return 0;
    case 'different':
      error(`${key} est déjà réglée à « ${result.current} » dans ${file} : rien n’est changé. La modifier à la main si besoin.`);
      return 3;
    case 'written':
      try {
        mkdirSync(path.dirname(file), { recursive: true });
        writeTextAtomic(file, result.text);
      } catch (failure) {
        // Pas le préfixe des refus : la valeur est bonne, c'est le disque qui a échoué (code 1, à relancer).
        error(`Écriture de ${file} impossible (${(failure as NodeJS.ErrnoException).code ?? 'erreur'}) : rien n’a changé, relancer la commande.`);
        return 1;
      }
      log(`${key} ajoutée à ${file}. Le serveur la prend à son redémarrage.`);
      return 0;
  }
}
