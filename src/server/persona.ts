// Persona d'iZy (ADR-0008, plan M4 §1) : persona.yaml relu à la demande par signature stat, validé strictement.
// Une réplique fautive est écartée avec une erreur fichier:ligne, les autres restent. Un fichier devenu inutilisable
// (absent, illisible, trop gros, YAML cassé, version inconnue) laisse servie la dernière version valide, l'erreur à
// côté. Aucun minuteur : le hub sonde current() par personaProbe, comme le registre (ADR-0013).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LineCounter, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import type { Pair, YAMLMap } from 'yaml';
import { fileSignature } from '../registry/load.ts';
import type { RegistryStat } from '../registry/load.ts';
import type { FileSignature } from '../registry/schema.ts';
import { currentConfig, DEFAULT_OPERATOR_NAME } from '../config.ts';
import type { IndexError } from './index.ts';
import { stripBom } from '../util/guards.ts';

export const PERSONA_VERSION = 1;
export const MAX_PERSONA_BYTES = 64 * 1024;
export const MAX_LINE_LENGTH = 280;
export const MAX_NAME_LENGTH = 40;
/** Sous ce nombre de répliques, une banque se répète vite : avertissement (ADR-0008), pas d'erreur. */
export const MIN_BANK_LINES = 5;
/** Un fichier modifié il y a moins de 2 s est relu à chaque appel (horloge de fichiers grossière, OneDrive). */
export const FRESH_MTIME_MS = 2_000;

/**
 * Événements connus, leurs variables, la présence d'une banque glados (plan M4, section 1), d'une banque de saison
 * `noel` (ADR-0035) et des sous-blocs de ton `confiant` et `prudent` (ADR-0048). `noel` n'est permise que sur les cinq
 * événements joyeux : le schéma tient la règle de ton (aucun ton festif sur panne, échec, à valider, à répondre, lien
 * coupé ou CR oublié). `{resume}` (ADR-0048) est la phrase de l'agent, sur les cinq fins de run à verdict (pas run_inconnu : sans ligne STATUT, pas de phrase) ; celle
 * de `lot_termine` est le décompte du lot, plus ancienne. `{prenom}` (#224) est `operatorName` de la configuration, résolu
 * par le serveur dans `payload()` : le client ne la voit jamais.
 */
export const PERSONA_EVENTS = {
  run_lance: { vars: ['action'], glados: false, noel: false, ton: false },
  run_ok: { vars: ['action', 'duree', 'cout', 'resume'], glados: false, noel: true, ton: true },
  run_partiel: { vars: ['action', 'duree', 'cause', 'resume'], glados: false, noel: false, ton: true },
  run_panne: { vars: ['action', 'duree', 'cause', 'resume'], glados: true, noel: false, ton: true },
  run_echec: { vars: ['action', 'statut_libelle'], glados: true, noel: false, ton: false },
  run_a_valider: { vars: ['action', 'n_propositions', 'resume'], glados: false, noel: false, ton: true },
  run_a_repondre: { vars: ['action', 'resume'], glados: false, noel: false, ton: true },
  run_inconnu: { vars: ['action'], glados: false, noel: false, ton: false },
  run_arrete: { vars: ['action'], glados: false, noel: false, ton: false },
  lot_termine: { vars: ['n', 'resume'], glados: false, noel: true, ton: false },
  inbox_zero: { vars: [], glados: false, noel: true, ton: false },
  debut_journee: { vars: ['heure', 'n_cr', 'prenom'], glados: false, noel: true, ton: true },
  debut_journee_vide: { vars: ['heure', 'prenom'], glados: false, noel: true, ton: false },
  inactivite: { vars: [], glados: false, noel: false, ton: true },
  cr_oublie: { vars: ['action', 'jours'], glados: true, noel: false, ton: false },
  lien_coupe: { vars: [], glados: true, noel: false, ton: false },
  lien_retabli: { vars: [], glados: false, noel: false, ton: false },
  persona_rechargee: { vars: ['n'], glados: false, noel: false, ton: false },
} as const satisfies Record<string, { vars: readonly string[]; glados: boolean; noel: boolean; ton: boolean }>;

/** Sous-blocs de ton (ADR-0048) ; le ton `neutre` tire dans les banques ordinaires. */
export const PERSONA_TONES = ['confiant', 'prudent'] as const;
export type PersonaTone = (typeof PERSONA_TONES)[number];

export type PersonaEventName = keyof typeof PERSONA_EVENTS;
export const PERSONA_BANKS = ['jarvis', 'glados'] as const;
export type PersonaBank = (typeof PERSONA_BANKS)[number];

export interface PersonaSettings {
  /** Probabilité de tirer dans la banque glados quand l'événement en a une (0 à 1). */
  part_glados: number;
  /** En saison de Noël, part des tirages pris dans la banque `noel` de l'événement (0 à 1). Le serveur ne connaît pas la saison. */
  part_noel: number;
  panne_heures: number;
  oubli_jours: number;
  inactivite_minutes: number;
}

export const DEFAULT_SETTINGS: Readonly<PersonaSettings> = { part_glados: 0.35, part_noel: 0.4, panne_heures: 24, oubli_jours: 3, inactivite_minutes: 45 };
const SETTING_RANGES: Record<keyof PersonaSettings, readonly [number, number]> = {
  part_glados: [0, 1], part_noel: [0, 1], panne_heures: [1, 24 * 30], oubli_jours: [1, 365], inactivite_minutes: [1, 24 * 60],
};

/** Banque de saison d'un événement : glados est permise même quand l'événement n'a pas de glados ordinaire. */
export interface PersonaNoelBanks {
  jarvis: string[];
  glados?: string[];
}

/** Sous-bloc de ton (ADR-0048) : même forme que `noel`, glados permise partout. */
export type PersonaToneBanks = PersonaNoelBanks;

export interface PersonaEventBanks {
  jarvis: string[];
  glados?: string[];
  /** Remplace reglages.part_glados pour cet événement. */
  part_glados?: number;
  /** Répliques de saison (ADR-0035), seulement sur run_ok, lot_termine, inbox_zero, debut_journee, debut_journee_vide. */
  noel?: PersonaNoelBanks;
  /** Répliques du ton confiant (ADR-0048), sur les sept événements à ton. */
  confiant?: PersonaToneBanks;
  /** Répliques du ton prudent (ADR-0048), sur les sept événements à ton. */
  prudent?: PersonaToneBanks;
}

export interface PersonaData {
  version: typeof PERSONA_VERSION;
  nom: string;
  reglages: PersonaSettings;
  evenements: Partial<Record<PersonaEventName, PersonaEventBanks>>;
}

export interface PersonaIssue {
  file: string;
  line: number;
  /** Chemin du champ fautif : `evenements.run_ok.jarvis`, `reglages.part_glados`… */
  field?: string;
  message: string;
  level: 'error' | 'warning';
}

/** Corps de GET /api/persona ; `evenements: {}` tant qu'aucune version valide n'a été chargée (iZy se tait). */
export interface PersonaPayload extends PersonaData {
  erreurs: PersonaIssue[];
  empreinte: string;
}

export interface ParsedPersona {
  /** null : fichier inutilisable en entier ; la version précédente reste servie. */
  data: PersonaData | null;
  issues: PersonaIssue[];
}

const EMPTY_PERSONA: PersonaData = { version: PERSONA_VERSION, nom: 'iZy', reglages: { ...DEFAULT_SETTINGS }, evenements: {} };
const TOP_KEYS = new Set(['version', 'nom', 'reglages', 'evenements']);
const EVENT_KEYS = new Set(['jarvis', 'glados', 'part_glados', 'noel', ...PERSONA_TONES]);
const NOEL_KEYS = new Set(['jarvis', 'glados']);
/** Contrôles C0 (hors tabulation et sauts de ligne, traités à part), DEL et C1. */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
/** Marques et isolats bidirectionnels : invisibles, ils retourneraient l'affichage de la bulle. */
const BIDI = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const LINE_BREAK = /[\r\n\u0085\u2028\u2029]/;
const VARIABLE = /\{([^{}]*)\}/g;

const isEventName = (key: string): key is PersonaEventName => Object.hasOwn(PERSONA_EVENTS, key);

/** persona.yaml : `AGENTICOS_PERSONA_FILE` (tests), sinon `personaFile` de la configuration (ADR-0026), sinon `<racine>/persona.yaml`. */
export function defaultPersonaFile(): string {
  const override = process.env.AGENTICOS_PERSONA_FILE;
  return override ? path.resolve(override) : currentConfig().values.personaFile;
}

/** Retire contrôles et bidi, remplace les tabulations ; ne touche pas aux sauts de ligne (refusés avant). */
export function sanitizeLine(text: string): string {
  return text.replace(/\t/g, ' ').replace(CONTROL, '').replace(BIDI, '').trim();
}

/** Contrôle d'une réplique déjà nettoyée : message d'erreur, ou null si elle est valide pour ces variables. */
export function checkLine(text: string, vars: readonly string[]): string | null {
  const length = [...text].length;
  if (length === 0) return 'réplique vide';
  if (length > MAX_LINE_LENGTH) return `réplique trop longue (${length} caractères, ${MAX_LINE_LENGTH} au plus)`;
  const unknown: string[] = [];
  for (const match of text.matchAll(VARIABLE)) {
    // Pas de trim : le client remplace `{action}` à la lettre, `{ action }` resterait affiché tel quel.
    if (!vars.includes(match[1]!)) unknown.push(`{${match[1]}}`);
  }
  if (unknown.length > 0) {
    const known = vars.length > 0 ? vars.map((name) => `{${name}}`).join(' ') : 'aucune';
    return `variable inconnue ${unknown.join(' ')} (connues : ${known})`;
  }
  if (/[{}]/.test(text.replace(VARIABLE, ''))) return 'accolade orpheline';
  return null;
}

const keyOf = (pair: Pair): string => (isScalar(pair.key) ? String(pair.key.value) : String(pair.key));

/** Valide le texte de persona.yaml ; ne lève jamais. */
export function parsePersona(text: string, file: string): ParsedPersona {
  const issues: PersonaIssue[] = [];
  const error = (line: number, message: string, field?: string) => issues.push({ file, line, ...(field && { field }), message, level: 'error' });
  const warn = (line: number, message: string, field?: string) => issues.push({ file, line, ...(field && { field }), message, level: 'warning' });

  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > MAX_PERSONA_BYTES) {
    error(0, `fichier trop gros (${bytes} octets, ${MAX_PERSONA_BYTES} au plus)`);
    return { data: null, issues };
  }
  const lineCounter = new LineCounter();
  const doc = parseDocument(stripBom(text), { lineCounter });
  if (doc.errors.length > 0) {
    for (const parseError of doc.errors) error(parseError.linePos?.[0].line ?? 0, `YAML invalide : ${parseError.message.split('\n')[0]}`);
    return { data: null, issues };
  }
  const lineOf = (node: unknown, fallback = 0): number => {
    const range = (node as { range?: [number, number, number] } | null)?.range;
    return range ? lineCounter.linePos(range[0]).line : fallback;
  };
  const root = doc.contents;
  if (!isMap(root)) {
    error(lineOf(root, 1), 'le fichier doit être un objet (version, nom, reglages, evenements)');
    return { data: null, issues };
  }
  for (const pair of root.items) {
    if (!TOP_KEYS.has(keyOf(pair))) warn(lineOf(pair.key), 'champ inconnu, ignoré', keyOf(pair));
  }

  const versionNode: unknown = root.get('version', true);
  if (!isScalar(versionNode) || versionNode.value !== PERSONA_VERSION) {
    error(lineOf(versionNode, 1), `version ${PERSONA_VERSION} attendue`, 'version');
    return { data: null, issues };
  }

  const data: PersonaData = { version: PERSONA_VERSION, nom: EMPTY_PERSONA.nom, reglages: { ...DEFAULT_SETTINGS }, evenements: {} };

  const nameNode = root.get('nom', true);
  if (nameNode !== undefined) {
    const name = isScalar(nameNode) && typeof nameNode.value === 'string' && !LINE_BREAK.test(nameNode.value) ? sanitizeLine(nameNode.value) : '';
    if (name && [...name].length <= MAX_NAME_LENGTH) data.nom = name;
    else error(lineOf(nameNode), `doit être un texte d'une ligne, ${MAX_NAME_LENGTH} caractères au plus`, 'nom');
  }

  const settingsNode = root.get('reglages', true);
  if (settingsNode !== undefined) {
    if (!isMap(settingsNode)) {
      error(lineOf(settingsNode), 'doit être un objet ; valeurs par défaut', 'reglages');
    } else {
      for (const pair of settingsNode.items) {
        const key = keyOf(pair);
        const field = `reglages.${key}`;
        if (!Object.hasOwn(SETTING_RANGES, key)) {
          warn(lineOf(pair.key), 'réglage inconnu, ignoré', field);
          continue;
        }
        const [min, max] = SETTING_RANGES[key as keyof PersonaSettings];
        const value = isScalar(pair.value) ? pair.value.value : undefined;
        if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) {
          data.reglages[key as keyof PersonaSettings] = value;
        } else {
          error(lineOf(pair.value, lineOf(pair.key)), `nombre de ${min} à ${max} attendu ; ${DEFAULT_SETTINGS[key as keyof PersonaSettings]} par défaut`, field);
        }
      }
    }
  }

  const eventsNode = root.get('evenements', true);
  if (eventsNode === undefined) {
    error(1, 'aucun événement déclaré : iZy se tait', 'evenements');
    return { data, issues };
  }
  if (!isMap(eventsNode)) {
    error(lineOf(eventsNode), 'doit être un objet { événement: { jarvis: [...] } } : iZy se tait', 'evenements');
    return { data, issues };
  }

  for (const pair of eventsNode.items) {
    const name = keyOf(pair);
    const field = `evenements.${name}`;
    const keyLine = lineOf(pair.key);
    if (!isEventName(name)) {
      error(keyLine, `événement inconnu, ignoré (connus : ${Object.keys(PERSONA_EVENTS).join(', ')})`, field);
      continue;
    }
    if (data.evenements[name]) {
      error(keyLine, 'événement déclaré deux fois, seule la première déclaration compte', field);
      continue;
    }
    const spec = PERSONA_EVENTS[name];
    if (!isMap(pair.value)) {
      error(lineOf(pair.value, keyLine), 'doit être un objet avec une banque jarvis', field);
      continue;
    }
    const eventNode = pair.value;
    for (const entry of eventNode.items) {
      const key = keyOf(entry);
      if (!EVENT_KEYS.has(key)) warn(lineOf(entry.key), 'champ inconnu, ignoré', `${field}.${key}`);
    }

    /** Lit la banque `bank` d'un objet (l'événement, ou son bloc `noel`) ; mêmes règles pour les deux, mêmes variables. */
    const readBank = (parent: YAMLMap, bank: PersonaBank, parentField: string, parentLine: number): string[] | null => {
      const node = parent.get(bank, true);
      const bankField = `${parentField}.${bank}`;
      if (node === undefined) return null;
      if (!isSeq(node)) {
        error(lineOf(node, parentLine), 'doit être une liste de répliques', bankField);
        return null;
      }
      const lines: string[] = [];
      const seen = new Set<string>();
      for (const item of node.items) {
        const line = lineOf(item, lineOf(node));
        if (!isScalar(item) || typeof item.value !== 'string') {
          error(line, 'réplique écartée : texte attendu', bankField);
          continue;
        }
        if (LINE_BREAK.test(item.value)) {
          error(line, 'réplique écartée : une réplique tient sur une ligne', bankField);
          continue;
        }
        const text = sanitizeLine(item.value);
        const problem = checkLine(text, spec.vars);
        if (problem) {
          error(line, `réplique écartée : ${problem}`, bankField);
          continue;
        }
        const key = text.toLocaleLowerCase('fr');
        if (seen.has(key)) {
          warn(line, 'réplique en double, écartée', bankField);
          continue;
        }
        seen.add(key);
        lines.push(text);
      }
      if (lines.length > 0 && lines.length < MIN_BANK_LINES) {
        warn(lineOf(node), `${lines.length} réplique(s) seulement, ${MIN_BANK_LINES} au moins pour éviter les redites`, bankField);
      }
      return lines;
    };

    const jarvis = readBank(eventNode, 'jarvis', field, keyLine);
    let glados: string[] | null = null;
    if (spec.glados) {
      glados = readBank(eventNode, 'glados', field, keyLine);
    } else if (eventNode.has('glados')) {
      error(lineOf(eventNode.get('glados', true), keyLine), 'pas de banque glados pour cet événement, ignorée', `${field}.glados`);
    }
    if (!jarvis || jarvis.length === 0) {
      error(keyLine, 'aucune réplique jarvis valide : événement ignoré', `${field}.jarvis`);
      continue;
    }
    const banks: PersonaEventBanks = { jarvis };
    if (glados && glados.length > 0) banks.glados = glados;

    const shareNode = eventNode.get('part_glados', true);
    if (shareNode !== undefined) {
      const value = isScalar(shareNode) ? shareNode.value : undefined;
      if (!spec.glados) error(lineOf(shareNode), 'pas de banque glados pour cet événement, ignoré', `${field}.part_glados`);
      else if (typeof value === 'number' && value >= 0 && value <= 1) banks.part_glados = value;
      else error(lineOf(shareNode), 'nombre de 0 à 1 attendu, ignoré', `${field}.part_glados`);
    }

    if (eventNode.has('noel')) {
      const noelNode: unknown = eventNode.get('noel', true);
      const noelField = `${field}.noel`;
      const noelLine = lineOf(noelNode, keyLine);
      if (!spec.noel) {
        error(noelLine, 'pas de banque noel pour cet événement, ignorée', noelField);
      } else if (!isMap(noelNode)) {
        error(noelLine, 'doit être un objet avec une banque jarvis', noelField);
      } else {
        for (const entry of noelNode.items) {
          const key = keyOf(entry);
          if (!NOEL_KEYS.has(key)) warn(lineOf(entry.key), 'champ inconnu, ignoré', `${noelField}.${key}`);
        }
        const noelJarvis = readBank(noelNode, 'jarvis', noelField, noelLine);
        const noelGlados = readBank(noelNode, 'glados', noelField, noelLine);
        if (!noelJarvis || noelJarvis.length === 0) {
          error(noelLine, 'aucune réplique jarvis valide : banque noel ignorée', `${noelField}.jarvis`);
        } else {
          banks.noel = { jarvis: noelJarvis };
          if (noelGlados && noelGlados.length > 0) banks.noel.glados = noelGlados;
        }
      }
    }
    for (const tone of PERSONA_TONES) {
      if (!eventNode.has(tone)) continue;
      const toneNode: unknown = eventNode.get(tone, true);
      const toneField = `${field}.${tone}`;
      const toneLine = lineOf(toneNode, keyLine);
      if (!spec.ton) {
        error(toneLine, 'pas de sous-bloc de ton pour cet événement, ignoré', toneField);
        continue;
      }
      if (!isMap(toneNode)) {
        error(toneLine, 'doit être un objet avec une banque jarvis', toneField);
        continue;
      }
      for (const entry of toneNode.items) {
        const key = keyOf(entry);
        if (!NOEL_KEYS.has(key)) warn(lineOf(entry.key), 'champ inconnu, ignoré', `${toneField}.${key}`);
      }
      const toneJarvis = readBank(toneNode, 'jarvis', toneField, toneLine);
      const toneGlados = readBank(toneNode, 'glados', toneField, toneLine);
      if (!toneJarvis || toneJarvis.length === 0) {
        error(toneLine, 'aucune réplique jarvis valide : sous-bloc ignoré', `${toneField}.jarvis`);
        continue;
      }
      banks[tone] = { jarvis: toneJarvis, ...(toneGlados && toneGlados.length > 0 && { glados: toneGlados }) };
    }
    data.evenements[name] = banks;
  }
  return { data, issues };
}

/** Nombre de répliques chargées, toutes banques confondues (variable {n} de persona_rechargee). */
export function countLines(data: PersonaData): number {
  let total = 0;
  for (const banks of Object.values(data.evenements)) {
    if (!banks) continue;
    total += banks.jarvis.length + (banks.glados?.length ?? 0);
    for (const sub of [banks.noel, banks.confiant, banks.prudent]) total += (sub?.jarvis.length ?? 0) + (sub?.glados?.length ?? 0);
  }
  return total;
}

const PRENOM = '{prenom}';

/**
 * Résout `{prenom}` (#224) : remplacée par le nom réglé, ou réplique retirée quand aucun nom n'est réglé (même règle
 * que le client pour une variable sans valeur). Une banque glados vidée ainsi disparaît ; jarvis reste, et le fichier
 * du dépôt garde des répliques sans nom dans chaque banque (test du dépôt).
 */
export function addressPersona(data: PersonaData, name: string | null): PersonaData {
  const lines = (bank: string[]): string[] => (name === null
    ? bank.filter((line) => !line.includes(PRENOM))
    : bank.map((line) => line.replaceAll(PRENOM, () => name)));
  const sub = (banks: PersonaNoelBanks): PersonaNoelBanks => {
    const glados = banks.glados && lines(banks.glados);
    return { jarvis: lines(banks.jarvis), ...(glados && glados.length > 0 && { glados }) };
  };
  const evenements: PersonaData['evenements'] = {};
  for (const [event, banks] of Object.entries(data.evenements) as [PersonaEventName, PersonaEventBanks | undefined][]) {
    if (!banks) continue;
    const { glados: ordinary, noel, confiant, prudent, ...rest } = banks;
    const glados = ordinary && lines(ordinary);
    evenements[event] = {
      ...rest, jarvis: lines(banks.jarvis), ...(glados && glados.length > 0 && { glados }),
      ...(noel && { noel: sub(noel) }), ...(confiant && { confiant: sub(confiant) }), ...(prudent && { prudent: sub(prudent) }),
    };
  }
  return { ...data, evenements };
}

/** Nom à saluer : `operatorName` de la configuration, null quand il garde son défaut neutre (« l'utilisateur »). */
export function operatorGreetingName(): string | null {
  const name = currentConfig().values.operatorName;
  return name === DEFAULT_OPERATOR_NAME ? null : name;
}

export interface PersonaSnapshot {
  /** Version servie : celle du fichier, ou la dernière valide si le fichier est devenu inutilisable. */
  data: PersonaData;
  /** Erreurs et avertissements du dernier chargement. */
  issues: PersonaIssue[];
  /** Condensat de la version servie (pas des erreurs) : c'est lui que le hub compare. */
  fingerprint: string;
  /** Augmente à chaque empreinte nouvelle. */
  version: number;
  /** Vrai si la version servie n'est pas celle du fichier actuel. */
  stale: boolean;
  loadedAt: string;
}

export interface LivePersonaOptions {
  stat?: RegistryStat;
  read?: (file: string) => string;
  now?: () => number;
  /** Nom à saluer dans `{prenom}` ; null : répliques à `{prenom}` retirées. Défaut : `operatorGreetingName`. */
  operator?: () => string | null;
}

const sameSignature = (a: FileSignature, b: FileSignature): boolean => JSON.stringify(a) === JSON.stringify(b);
const isFresh = (mtimeMs: number, statAt: number): boolean => mtimeMs >= statAt - FRESH_MTIME_MS && mtimeMs <= statAt + FRESH_MTIME_MS;
const digest = (data: PersonaData): string => createHash('sha256').update(JSON.stringify(data)).digest('hex');

export class LivePersona {
  readonly file: string;
  private readonly stat: RegistryStat | undefined;
  private readonly read: (file: string) => string;
  private readonly now: () => number;
  private readonly operator: () => string | null;
  private snapshot: PersonaSnapshot | null = null;
  private lastValid: PersonaData | null = null;
  private signature: FileSignature | null = null;
  private statAt = 0;
  private version = 0;

  constructor(file: string = defaultPersonaFile(), options: LivePersonaOptions = {}) {
    this.file = path.resolve(file);
    this.stat = options.stat;
    this.read = options.read ?? ((target) => readFileSync(target, 'utf8'));
    this.now = options.now ?? Date.now;
    this.operator = options.operator ?? operatorGreetingName;
  }

  /** Persona courante : relue si la signature du fichier a changé ou si son mtime est récent. Ne lève jamais. */
  current(): PersonaSnapshot {
    const signature = fileSignature(this.file, this.stat);
    const fresh = signature.state === 'file' && isFresh(signature.mtimeMs, this.statAt);
    if (this.snapshot && this.signature && sameSignature(signature, this.signature) && !fresh) return this.snapshot;
    this.snapshot = this.reload(signature);
    return this.snapshot;
  }

  /** Corps JSON de GET /api/persona (toujours 200). */
  payload(): PersonaPayload {
    const { data, issues, fingerprint } = this.current();
    return { ...addressPersona(data, this.operator()), erreurs: issues, empreinte: fingerprint };
  }

  /** Erreurs pour /api/health (les avertissements restent dans /api/persona). */
  healthErrors(): IndexError[] {
    const { issues, loadedAt } = this.current();
    const used = new Map<string, number>();
    return issues.filter((issue) => issue.level === 'error').map((issue) => {
      const base = `persona:${issue.line}`;
      const n = (used.get(base) ?? 0) + 1;
      used.set(base, n);
      const where = `${path.basename(issue.file)}:${issue.line}${issue.field ? ` (${issue.field})` : ''}`;
      return { id: n === 1 ? base : `${base}#${n}`, message: `${where} — ${issue.message}`, at: loadedAt };
    });
  }

  private reload(signature: FileSignature): PersonaSnapshot {
    // Signature prise avant la lecture : une écriture pendant la lecture sera revue au prochain appel.
    this.signature = signature;
    this.statAt = this.now();
    let parsed: ParsedPersona;
    if (signature.state === 'absent') {
      parsed = { data: null, issues: [{ file: this.file, line: 0, message: 'persona introuvable : iZy se tait', level: 'error' }] };
    } else if (signature.state === 'error') {
      parsed = { data: null, issues: [{ file: this.file, line: 0, message: `lecture impossible : ${signature.code}`, level: 'error' }] };
    } else if (signature.size > MAX_PERSONA_BYTES) {
      parsed = { data: null, issues: [{ file: this.file, line: 0, message: `fichier trop gros (${signature.size} octets, ${MAX_PERSONA_BYTES} au plus)`, level: 'error' }] };
    } else {
      try {
        parsed = parsePersona(this.read(this.file), this.file);
      } catch (error) {
        // Lecture refusée entre le stat et l'ouverture (EBUSY, OneDrive) : signature oubliée, relue au prochain appel.
        this.signature = null;
        parsed = { data: null, issues: [{ file: this.file, line: 0, message: `lecture impossible : ${(error as Error).message}`, level: 'error' }] };
      }
    }

    let data: PersonaData;
    let stale = false;
    if (parsed.data) {
      data = parsed.data;
      this.lastValid = data;
    } else if (this.lastValid) {
      data = this.lastValid;
      stale = true;
      parsed.issues.push({ file: this.file, line: 0, message: 'dernière version valide conservée', level: 'warning' });
    } else {
      data = EMPTY_PERSONA;
    }
    const fingerprint = digest(data);
    if (this.snapshot?.fingerprint !== fingerprint) this.version++;
    return { data, issues: parsed.issues, fingerprint, version: this.version, stale, loadedAt: new Date(this.statAt).toISOString() };
  }
}

/**
 * Sonde du hub : vrai si l'empreinte de la persona servie a changé depuis le sondage précédent. Le premier appel
 * mémorise seulement. Un fichier cassé ne change pas la version servie, donc ne diffuse rien.
 */
export function personaProbe(live: Pick<LivePersona, 'current'>): () => boolean {
  let last: string | null = null;
  return () => {
    const { fingerprint } = live.current();
    const changed = last !== null && fingerprint !== last;
    last = fingerprint;
    return changed;
  };
}
