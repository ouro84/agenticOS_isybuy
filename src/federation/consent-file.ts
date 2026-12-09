// Fichier d'accords des fournisseurs (#11) : `<stateDir>/fournisseurs.json`, seul écrivain `agenticos fournisseur`.
// Il consigne la décision d'Arnaud (accepte / refuse) pour chaque fournisseur découvert, par couple (nom, dossier).
// Lecture défensive, sur le modèle de `src/autonomy/file.ts` : le fichier est synchronisé par OneDrive, donc modifiable.
// Un fichier illisible ou mal formé est `invalid` (le chargeur du registre échoue fermé) ; une entrée mal formée est
// ignorée seule, avec un avertissement.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isFullAbsolutePath } from '../config.ts';
import { stateDir, writeJsonAtomic } from '../runs/store.ts';
import { isRecord, stripBom } from '../util/guards.ts';

export const CONSENT_FILE = 'fournisseurs.json';
/** Au-delà, le fichier n'est pas lu (il tient en quelques Ko). */
export const MAX_CONSENT_BYTES = 64 * 1024;
/** Longueur maximale d'un nom de fournisseur relu ou écrit. */
export const MAX_PROVIDER_NAME_LENGTH = 128;
const CONTROL_CHAR = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * Nom de fournisseur recevable dans `fournisseurs.json` : ce que le chargeur produit (clé `provider:` trimée, sinon le
 * nom du dossier, D394), soit un texte trimé non vide de 128 caractères au plus, sans caractère de contrôle. Partagé
 * par le lecteur et l'écrivain : une décision écrite est toujours relue.
 */
export function isProviderName(name: unknown): name is string {
  return typeof name === 'string' && name.length > 0 && name.length <= MAX_PROVIDER_NAME_LENGTH && name.trim() === name && !CONTROL_CHAR.test(name);
}
const DECISIONS = ['accepte', 'refuse'] as const;
export type ConsentDecision = (typeof DECISIONS)[number];

export interface ProviderDecision { name: string; dir: string; decision: ConsentDecision; at: string }
export interface ConsentFile { schemaVersion: 1; providers: ProviderDecision[] }
export interface ConsentRead { state: 'absent' | 'ok' | 'invalid'; file: ConsentFile; warnings: string[]; error?: string }

/**
 * Dossier recevable dans `fournisseurs.json` : chemin absolu complet (`isFullAbsolutePath` : ni caractère de contrôle,
 * de format ou de séparation de ligne, 1 024 caractères au plus). Partagé par le lecteur et l'écrivain, comme le nom.
 */
export function isConsentDir(dir: unknown): dir is string {
  return typeof dir === 'string' && isFullAbsolutePath(dir);
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

const emptyConsent = (): ConsentFile => ({ schemaVersion: 1, providers: [] });
const invalid = (error: string): ConsentRead => ({ state: 'invalid', file: emptyConsent(), warnings: [], error });

/** Chemin du fichier : toujours déduit de `stateDir` (configuration, `AGENTICOS_STATE_DIR` en test), jamais d'une donnée relue. */
export const consentPath = (): string => path.join(stateDir(), CONSENT_FILE);

const own = (record: Record<string, unknown>, key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);
const isIso = (value: unknown): value is string => typeof value === 'string' && ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value));
const isDecision = (value: unknown): value is ConsentDecision => typeof value === 'string' && (DECISIONS as readonly string[]).includes(value);

/** Entrée relue : la décision, ou la raison de son rejet. */
function readEntry(raw: unknown): ProviderDecision | string {
  if (!isRecord(raw)) return 'entrée non objet';
  for (const key of Object.keys(raw)) if (!['name', 'dir', 'decision', 'at'].includes(key)) return `clé inconnue « ${key.slice(0, 40)} »`;
  const name = own(raw, 'name');
  const dir = own(raw, 'dir');
  const decision = own(raw, 'decision');
  const at = own(raw, 'at');
  if (!isProviderName(name)) return 'nom de fournisseur invalide';
  if (!isConsentDir(dir)) return 'dossier absolu attendu';
  if (!isDecision(decision)) return 'décision inconnue';
  if (!isIso(at)) return 'date « at » non ISO';
  return { name, dir: path.resolve(dir), decision, at };
}

/** Relit le texte de `fournisseurs.json`. Pur ; ne lève jamais. */
export function parseConsent(text: string): ConsentRead {
  let raw: unknown;
  try {
    raw = JSON.parse(stripBom(text));
  } catch {
    return invalid('fournisseurs.json : JSON illisible');
  }
  if (!isRecord(raw)) return invalid('fournisseurs.json n’est pas un objet JSON');
  for (const key of Object.keys(raw)) {
    if (key !== 'schemaVersion' && key !== 'providers') return invalid(`fournisseurs.json : clé inconnue « ${key.slice(0, 40)} »`);
  }
  if (own(raw, 'schemaVersion') !== 1) return invalid('fournisseurs.json : schemaVersion 1 attendu');
  const rawProviders = own(raw, 'providers');
  if (!Array.isArray(rawProviders)) return invalid('fournisseurs.json : providers : tableau attendu');
  const file = emptyConsent();
  const warnings: string[] = [];
  rawProviders.forEach((item, index) => {
    const entry = readEntry(item);
    if (typeof entry === 'string') warnings.push(`fournisseurs.json : entrée ${index} ignorée (${entry})`);
    else file.providers.push(entry);
  });
  return { state: 'ok', file, warnings };
}

/** Lit le fichier : absent → vide ; illisible ou mal formé → `invalid`. Ne lève jamais. */
export function readConsent(file: string = consentPath()): ConsentRead {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { state: 'absent', file: emptyConsent(), warnings: [] };
    return invalid(`fournisseurs.json illisible (${code ?? 'erreur'})`);
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_CONSENT_BYTES) return invalid('fournisseurs.json trop gros');
  return parseConsent(text);
}

/** Écriture atomique ; réservée à `agenticos fournisseur` (seul écrivain). */
export function writeConsent(file: ConsentFile, target: string = consentPath()): void {
  writeJsonAtomic(target, file);
}

/**
 * Décision enregistrée pour le couple (nom, dossier). Le nom doit correspondre exactement (un même dossier sous un autre
 * nom n'est pas accepté, D390) ; le dossier se compare après `path.resolve`, sans tenir compte de la casse sous Windows.
 * Un couple présent deux fois : la dernière entrée gagne. Fichier invalide : aucune décision.
 */
export function decisionFor(read: ConsentRead, name: string, dir: string, platform: NodeJS.Platform = process.platform): ConsentDecision | undefined {
  if (read.state === 'invalid') return undefined;
  const norm = (value: string): string => (platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value));
  const wanted = norm(dir);
  for (let i = read.file.providers.length - 1; i >= 0; i--) {
    const item = read.file.providers[i]!;
    if (item.name === name && norm(item.dir) === wanted) return item.decision;
  }
  return undefined;
}
