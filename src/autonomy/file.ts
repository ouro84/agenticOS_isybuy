// Fichier d'autonomie (issue #44, ADR-0047) : `<stateDir>/autonomie.json`, seul écrivain `agenticos autonomie`.
// Lecture défensive : le fichier est synchronisé par OneDrive, donc modifiable. Un fichier illisible ou mal formé ne
// donne RIEN d'automatique (échec fermé) ; une entrée d'action mal formée est ignorée seule (l'action retombe à « après 5 »).

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isProposableToolName } from '../runs/proposals.ts';
import { stateDir, writeJsonAtomic } from '../runs/store.ts';
import { ID_PATTERN } from '../registry/schema.ts';

export const AUTONOMY_FILE = 'autonomie.json';
export const AUTONOMY_LEVELS = ['demander', 'apres-5', 'automatique'] as const;
export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];
/** Niveau d'une action absente du fichier (D238). */
export const DEFAULT_LEVEL: AutonomyLevel = 'apres-5';
export const MAX_ACCORDS = 20;
/** Au-delà, le fichier n'est pas lu (il tient en quelques Ko). */
export const MAX_AUTONOMY_BYTES = 256 * 1024;

export interface AutonomyAccord { outil: string; at: string }
export interface AutonomyEntry {
  niveau: AutonomyLevel;
  /** Date du passage en `automatique` ; présente pour ce niveau seulement. */
  depuis?: string;
  accords: AutonomyAccord[];
}
export interface AutonomyPause { active: boolean; at: string }
export interface AutonomyFile {
  schemaVersion: 1;
  pause: AutonomyPause | null;
  actions: Record<string, AutonomyEntry>;
}

export type AutonomyRead =
  | { state: 'absent'; file: AutonomyFile; warnings: string[] }
  | { state: 'ok'; file: AutonomyFile; warnings: string[] }
  | { state: 'invalid'; error: string };

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

/** `actions` est un objet ordinaire : un id d'action suit `ID_PATTERN` (`[a-z0-9-]`), donc jamais `__proto__`. */
export const emptyAutonomy = (): AutonomyFile => ({ schemaVersion: 1, pause: null, actions: {} });

/** Chemin du fichier : toujours déduit de `stateDir` (configuration, `AGENTICOS_STATE_DIR` en test), jamais d'une donnée relue. */
export const autonomyPath = (): string => path.join(stateDir(), AUTONOMY_FILE);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const own = (record: Record<string, unknown>, key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);
const isIso = (value: unknown): value is string => typeof value === 'string' && ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value));
const inLevels = (value: unknown): value is AutonomyLevel => typeof value === 'string' && (AUTONOMY_LEVELS as readonly string[]).includes(value);

/** Entrée d'action relue : null (avec la raison) si sa forme est mauvaise. */
function readEntry(raw: unknown): AutonomyEntry | string {
  if (!isRecord(raw)) return 'entrée non objet';
  for (const key of Object.keys(raw)) if (!['niveau', 'depuis', 'accords'].includes(key)) return `clé inconnue « ${key.slice(0, 40)} »`;
  const niveau = own(raw, 'niveau');
  if (!inLevels(niveau)) return 'niveau inconnu';
  const depuis = own(raw, 'depuis');
  if (niveau === 'automatique' && !isIso(depuis)) return 'niveau automatique sans date « depuis » valide';
  if (niveau !== 'automatique' && depuis !== undefined) return '« depuis » réservé au niveau automatique';
  const rawAccords = own(raw, 'accords') ?? [];
  if (!Array.isArray(rawAccords) || rawAccords.length > MAX_ACCORDS) return `accords : liste de ${MAX_ACCORDS} au plus attendue`;
  const accords: AutonomyAccord[] = [];
  const seen = new Set<string>();
  for (const item of rawAccords) {
    if (!isRecord(item) || Object.keys(item).some((key) => key !== 'outil' && key !== 'at')) return 'accord mal formé';
    const outil = own(item, 'outil');
    const at = own(item, 'at');
    if (typeof outil !== 'string' || !isProposableToolName(outil) || !isIso(at)) return 'accord mal formé';
    if (seen.has(outil)) return `accord en double (${outil})`;
    seen.add(outil);
    accords.push({ outil, at });
  }
  return niveau === 'automatique' ? { niveau, depuis: depuis as string, accords } : { niveau, accords };
}

/** Relit le contenu d'`autonomie.json`. Pur. */
export function parseAutonomy(raw: unknown): { ok: true; file: AutonomyFile; warnings: string[] } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: 'autonomie.json n’est pas un objet JSON' };
  for (const key of Object.keys(raw)) {
    if (!['schemaVersion', 'pause', 'actions'].includes(key)) return { ok: false, error: `clé inconnue « ${key.slice(0, 40)} »` };
  }
  if (own(raw, 'schemaVersion') !== 1) return { ok: false, error: 'schemaVersion 1 attendu' };
  const rawPause = own(raw, 'pause');
  let pause: AutonomyPause | null = null;
  if (rawPause !== undefined && rawPause !== null) {
    if (!isRecord(rawPause) || typeof own(rawPause, 'active') !== 'boolean' || !isIso(own(rawPause, 'at'))) {
      return { ok: false, error: 'pause mal formée' };
    }
    pause = { active: own(rawPause, 'active') as boolean, at: own(rawPause, 'at') as string };
  }
  const rawActions = own(raw, 'actions') ?? {};
  if (!isRecord(rawActions)) return { ok: false, error: 'actions : objet attendu' };
  const file = emptyAutonomy();
  file.pause = pause;
  const warnings: string[] = [];
  for (const [actionId, value] of Object.entries(rawActions)) {
    if (!ID_PATTERN.test(actionId) || actionId.length > 100) {
      warnings.push(`autonomie.json : id d’action invalide ignoré (${JSON.stringify(actionId.slice(0, 40))})`);
      continue;
    }
    const entry = readEntry(value);
    if (typeof entry === 'string') {
      warnings.push(`autonomie.json : entrée de ${actionId} ignorée (${entry})`);
      continue;
    }
    file.actions[actionId] = entry;
  }
  return { ok: true, file, warnings };
}

/** Lit le fichier : absent → vide ; illisible ou mal formé → `invalid` (rien d'automatique). Ne lève jamais. */
export function readAutonomy(file: string = autonomyPath()): AutonomyRead {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { state: 'absent', file: emptyAutonomy(), warnings: [] };
    return { state: 'invalid', error: `autonomie.json illisible (${code ?? 'erreur'})` };
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_AUTONOMY_BYTES) return { state: 'invalid', error: 'autonomie.json trop gros' };
  let raw: unknown;
  try {
    raw = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { state: 'invalid', error: 'autonomie.json : JSON illisible' };
  }
  const parsed = parseAutonomy(raw);
  if (!parsed.ok) return { state: 'invalid', error: `autonomie.json : ${parsed.error}` };
  return { state: 'ok', file: parsed.file, warnings: parsed.warnings };
}

/** Écriture atomique ; réservée à `agenticos autonomie` (seul écrivain, ADR-0047). */
export function writeAutonomy(file: AutonomyFile, target: string = autonomyPath()): void {
  writeJsonAtomic(target, file);
}

/** Niveau déclaré d'une action (défaut « après 5 »). */
export const levelOf = (file: AutonomyFile, actionId: string): AutonomyLevel =>
  (Object.hasOwn(file.actions, actionId) ? file.actions[actionId]!.niveau : DEFAULT_LEVEL);
