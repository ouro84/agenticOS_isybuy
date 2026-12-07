// Suite d'un run (issue #191) : Continuer (ADR-0012), Autoriser et continuer (ADR-0015, ADR-0024), geste automatique
// (ADR-0047), et l'héritage d'un run d'origine par Rejouer et par les suites (sujet ADR-0029, modèle ADR-0042, pièces
// ADR-0045). Le module rend un plan de lancement ou un refus complet (préfixe compris) ; le CLI parse, affiche et lance :
// tout run passe encore par `launchRun` (ADR-0002, ADR-0009). Le dossier préparé se restaure hors du verrou de la file,
// puis se constate dessous (ADR-0028). Rien de relu n'entre dans une ligne de commande (ADR-0015).

import { existsSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import type { Action, ClaudeAction, ClaudeSnapshot } from '../registry/schema.ts';
import { AUTHORIZE_PREFIX, decodeNote, MAX_NOTE_BYTES, parseAllow, prepareAuthorization } from './authorize.ts';
import { AUTO_PREFIX, prepareAuto } from './auto.ts';
import { buildContinuation, checkContinuable, claudeConfigDir, decodePrompt, MAX_CONTINUE_PROMPT_BYTES } from './continue.ts';
import { isModelChoice } from './model.ts';
import type { ModelChoice } from './model.ts';
import { resolveParams } from './params.ts';
import type { ParamValues } from './params.ts';
import { FINGERPRINT_PATTERN } from './proposals.ts';
import type { RunsSnapshot } from './reader.ts';
import { confirmPreparedDir, preparedDirsOf, restorePreparedDir } from './retention.ts';
import { isRunIdShape, markOrphan, normalizeMeta, runPath } from './store.ts';
import type { RunLink, RunMeta } from './store.ts';
import { piecesProblem } from '../subjects/attachments.ts';
import { readPieces } from '../subjects/pieces.ts';
import { attachableSubject, inheritedSubject } from '../subjects/store.ts';

/** Genre de suite : `agenticos continue <id>`, avec `--allow`, ou avec `--auto`. */
export type SuiteKind = 'continuer' | 'autoriser' | 'auto';

/** Début de tout refus d'une suite, par genre (le serveur et le worker retrouvent ces préfixes). */
export const SUITE_PREFIX: Readonly<Record<SuiteKind, string>> = {
  continuer: 'Continuer impossible : ',
  autoriser: AUTHORIZE_PREFIX,
  auto: AUTO_PREFIX,
};

/** Borne de lecture de la consigne (Continuer) ou de la précision (Autoriser), passée au lecteur du CLI. */
export interface PromptLimit { bytes: number; label: string; optional: boolean }
export const PROMPT_LIMIT: PromptLimit = { bytes: MAX_CONTINUE_PROMPT_BYTES, label: 'consigne trop longue (64 Ko au plus)', optional: false };
export const NOTE_LIMIT: PromptLimit = { bytes: MAX_NOTE_BYTES, label: 'précision trop longue (8 Ko au plus)', optional: true };

export type PromptBytes = { bytes: Uint8Array } | { error: string };

/** Entrée d'une suite, telle que le CLI l'a parsée. */
export interface SuiteInput {
  /** `--allow` brut (Autoriser ; refusé avec `--auto`). */
  allow?: string;
  /** `--expect`. */
  expect?: string;
  /** `--prompt-file` (refusé avec `--auto` ; lu par `readPrompt` sinon). */
  promptFile?: string;
  /**
   * Octets de la consigne (Continuer) ou de la précision (Autoriser), lus après le parent et avant le registre ; jamais
   * appelé pour le geste automatique (rien n'est lu sur l'entrée standard).
   */
  readPrompt?: (limit: PromptLimit) => Promise<PromptBytes>;
}

/** Points d'injection : valeurs du poste par défaut, sauf le registre, chargé par le CLI après la consigne. */
export interface SuiteIo {
  /** Actions valides du registre courant. */
  loadActions: () => readonly Action[];
  /** Avertissements (sujet non rattaché, dossier non reconduit) : stderr pour le CLI. */
  warn?: (line: string) => void;
  host?: string;
  configDir?: string;
  isDirectory?: (dir: string) => boolean;
  findSession?: Parameters<typeof checkContinuable>[1]['findSession'];
  /** Options de `prepareAuthorization` (tests). */
  authorize?: Omit<NonNullable<Parameters<typeof prepareAuthorization>[5]>, 'warn' | 'parentId'>;
  /** Options de `prepareAuto` (tests). */
  auto?: Omit<Parameters<typeof prepareAuto>[3], 'warn' | 'parentId'>;
}

/** Plan de lancement d'une suite : `launchRun(snapshot, params, invocation, { prebuilt: true, link, guard })`. */
export interface SuitePlan {
  snapshot: ClaudeSnapshot;
  /** Paramètres du parent, tels que relus. */
  params: ParamValues;
  link: RunLink;
  /** Sous le verrou de la file, juste avant la création : refus complet, ou null. */
  guard: (runs: RunsSnapshot) => string | null;
}

export type SuiteOutcome = { ok: true; plan: SuitePlan } | { ok: false; message: string };

/** Formes de l'entrée, avant toute lecture : raison du refus, sinon null. */
function formProblem(kind: SuiteKind, input: SuiteInput): string | null {
  if (kind === 'auto') {
    if (input.allow !== undefined) return '--auto exclut --allow';
    if (input.promptFile !== undefined) return '--auto exclut --prompt-file : la consigne est composée par le CLI';
    if (input.expect === undefined) return '--expect <empreinte des questions ou des propositions> est obligatoire avec --auto';
    if (!FINGERPRINT_PATTERN.test(input.expect)) return '--expect attend une empreinte (64 caractères hexadécimaux minuscules)';
    return null;
  }
  if (kind === 'autoriser') {
    const allow = parseAllow(input.allow ?? '');
    if ('error' in allow) return allow.error;
    if (input.expect === undefined) return '--expect <empreinte des propositions affichées> est obligatoire avec --allow';
    if (!FINGERPRINT_PATTERN.test(input.expect)) return '--expect attend l’empreinte des propositions (64 caractères hexadécimaux minuscules)';
    return null;
  }
  return input.expect !== undefined ? '--expect ne s’emploie qu’avec --allow' : null;
}

/**
 * Parent d'une suite, une seule règle pour les trois genres : forme de l'id, existence du meta.json, `markOrphan` (un run
 * au worker mort devient ECHEC, donc continuable). Ni chemin absolu ni message système dans un refus : le serveur relaie
 * la raison au navigateur (revue M3).
 * `normalized` (geste automatique seulement) : le meta relu passe en plus par `normalizeMeta` ; Continuer et Autoriser
 * gardent le meta brut de `markOrphan`, comme avant #191 (un meta incomplet y va jusqu'à `checkContinuable`).
 * Un meta.json avec BOM fait lever `markOrphan` (écart E1 de #188, gardé) : « run illisible » pour les trois genres.
 */
export function readSuiteParent(
  id: string, normalized: boolean, io: { exists?: (file: string) => boolean; markOrphan?: (id: string) => RunMeta } = {},
): { ok: true; parent: RunMeta } | { ok: false; reason: string } {
  if (!isRunIdShape(id)) return { ok: false, reason: `id de run invalide : ${JSON.stringify(id.length > 80 ? `${id.slice(0, 80)}…` : id)}` };
  if (!(io.exists ?? existsSync)(runPath(id, 'meta.json'))) return { ok: false, reason: `run introuvable : ${id}` };
  let parent: RunMeta | null;
  try {
    const raw = (io.markOrphan ?? markOrphan)(id);
    parent = normalized ? normalizeMeta(raw) : raw;
  } catch (error) {
    return { ok: false, reason: `run illisible : ${id} (${(error as NodeJS.ErrnoException).code ?? 'contenu invalide'})` };
  }
  if (parent === null) return { ok: false, reason: `run illisible : ${id}` };
  return { ok: true, parent };
}

/**
 * Plan d'une suite de `parentId`. Ordre : formes de l'entrée, parent (`readSuiteParent`), consigne ou précision
 * (Continuer, Autoriser), registre, `checkContinuable`, préparation propre au genre, restauration du dossier préparé hors
 * du verrou. Le premier refus rend le message complet ; aucun run n'est créé.
 */
export async function planSuite(kind: SuiteKind, parentId: string, input: SuiteInput, io: SuiteIo): Promise<SuiteOutcome> {
  const refuse = (reason: string): SuiteOutcome => ({ ok: false, message: `${SUITE_PREFIX[kind]}${reason}` });
  const warn = io.warn ?? (() => {});
  const form = formProblem(kind, input);
  if (form !== null) return refuse(form);
  const read = readSuiteParent(parentId, kind === 'auto');
  if (!read.ok) return refuse(read.reason);
  const { parent } = read;

  let decoded: { prompt: string } | { note: string } | null = null;
  if (kind !== 'auto') {
    const bytes = input.readPrompt === undefined ? { error: 'consigne absente' } : await input.readPrompt(kind === 'autoriser' ? NOTE_LIMIT : PROMPT_LIMIT);
    if ('error' in bytes) return refuse(bytes.error);
    const text = kind === 'autoriser' ? decodeNote(bytes.bytes) : decodePrompt(bytes.bytes);
    if ('error' in text) return refuse(text.error);
    decoded = text;
  }

  const actions = io.loadActions();
  const verdict = checkContinuable(parent, {
    actions, host: io.host ?? hostname(), configDir: io.configDir ?? claudeConfigDir(),
    ...(io.isDirectory && { isDirectory: io.isDirectory }), ...(io.findSession && { findSession: io.findSession }),
  });
  if (!verdict.ok) return refuse(verdict.reason);
  const declared = actions.find((action) => action.id === parent.actionId) as ClaudeAction;
  const ids = [parentId, parent.rootRunId];

  if (kind === 'autoriser') {
    const allow = parseAllow(input.allow as string) as { numbers: number[] };
    const prepared = prepareAuthorization(parent, declared, allow.numbers, (decoded as { note: string }).note, input.expect as string, {
      ...io.authorize, warn, parentId,
    });
    if (!prepared.ok) return refuse(prepared.reason);
    // Héritage lu avant la restauration : son avertissement précède un refus de restauration (ordre d'avant #191).
    const inherited = inheritedLink(parent, declared, warn);
    const restored = restoreOutsideLock(prepared.snapshot, ids);
    if (restored !== null) return refuse(restored);
    return {
      ok: true,
      plan: {
        snapshot: prepared.snapshot, params: parent.params, link: { ...prepared.link, ...inherited },
        guard: restoreGuard(prepared.snapshot, ids, (reason) => `${AUTHORIZE_PREFIX}${reason}`, prepared.guard),
      },
    };
  }

  if (kind === 'auto') {
    const prepared = prepareAuto(parent, declared, input.expect as string, { ...io.auto, parentId, warn });
    if (!prepared.ok) return refuse(prepared.reason);
    const restored = restoreOutsideLock(prepared.snapshot, ids);
    if (restored !== null) return refuse(restored);
    return {
      ok: true,
      plan: {
        snapshot: prepared.snapshot, params: parent.params, link: { ...prepared.link, ...inheritedLink(parent, declared, warn) },
        guard: restoreGuard(prepared.snapshot, ids, (reason) => `${AUTO_PREFIX}${reason}`, prepared.guard),
      },
    };
  }

  if (decoded === null || !('prompt' in decoded)) return refuse('consigne absente');
  const snapshot = buildContinuation(parent, decoded.prompt, declared, [], { warn, parentId });
  const restored = restoreOutsideLock(snapshot, ids);
  if (restored !== null) return refuse(restored);
  return {
    ok: true,
    plan: {
      snapshot, params: parent.params,
      link: { parentRunId: parent.id, rootRunId: parent.rootRunId ?? parent.id, ...inheritedLink(parent, declared, warn) },
      guard: restoreGuard(snapshot, ids, (reason) => `${SUITE_PREFIX.continuer}${reason}`),
    },
  };
}

// --- héritage d'un run d'origine ----------------------------------------------------------------------------------

/**
 * Sujet repris par une suite (ADR-0029) : lu dans le meta.json du parent, revalidé ; un sujet clos s'hérite, un sujet
 * disparu ou illisible donne un run non rattaché avec un avertissement, jamais un refus. Le modèle choisi au lancement
 * (ADR-0042) passe aussi à la suite, revalidé contre la liste fermée : la suite suivante le reprendra à son tour.
 */
export function inheritedLink(
  parent: { subjectId?: unknown; subjectPieces?: unknown; modelChoice?: unknown }, declared: { runner: string; subjectContext?: boolean },
  warn: (line: string) => void,
): { subjectId?: string; subjectPieces?: string[]; modelChoice?: ModelChoice } {
  const inherited = inheritedSubject(parent.subjectId);
  if (inherited.warning !== null) warn(inherited.warning);
  // Pièces du parent (ADR-0045) : mêmes pièces que la session reprise, forme revérifiée, existence revalidée par le worker ; seulement si
  // l'action du registre déclare encore `contexte_sujet` (même contrôle que Rejouer).
  const declares = declared.runner === 'claude' && declared.subjectContext === true;
  const pieces = inherited.subjectId === null || !declares ? [] : readPieces(parent.subjectPieces);
  return {
    ...(inherited.subjectId !== null && { subjectId: inherited.subjectId }),
    ...(pieces.length > 0 && { subjectPieces: pieces }),
    ...(isModelChoice(parent.modelChoice) && { modelChoice: parent.modelChoice }),
  };
}

/**
 * Sujet repris par Rejouer : lu dans le meta.json du run d'origine (donnée modifiable), donc revalidé par
 * `inheritedSubject` ; jamais un refus : sujet disparu ou illisible, run non rattaché avec un avertissement.
 * Lecture propre à Rejouer, gardée telle quelle : ni `markOrphan` ni retrait du BOM (un meta.json avec BOM ne transmet
 * rien, sans avertissement), contrairement à `readSuiteParent`.
 */
export function replayedSubject(replayOf: string, warn: (line: string) => void): { subjectId: string | null; pieces: string[] } {
  const none = { subjectId: null, pieces: [] };
  if (!isRunIdShape(replayOf)) return none;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(runPath(replayOf, 'meta.json'), 'utf8'));
  } catch {
    return none;
  }
  const origin = normalizeMeta(raw);
  if (origin === null) return none;
  const inherited = inheritedSubject(origin.subjectId);
  if (inherited.warning !== null) warn(inherited.warning);
  // Pièces choisies du run d'origine (ADR-0045) : reprises avec le sujet seulement, forme revérifiée par normalizeMeta.
  return { subjectId: inherited.subjectId, pieces: inherited.subjectId === null ? [] : readPieces(origin.subjectPieces) };
}

/** Demande d'un `agenticos run <action>` ordinaire, après le choix de l'action. */
export interface RunRequest {
  params: ParamValues;
  cwd: string;
  replayOf?: string;
  subject?: string;
  pieces: readonly string[];
  modelChoice?: ModelChoice;
}

/**
 * Plan d'un run ordinaire (ni envoi, ni rapatriement) : modèle (action claude seulement), paramètres résolus, puis
 * rattachement (ADR-0029) : `--sujet` explicite et vérifié, sinon héritage du run rejoué ; pièces choisies (ADR-0045) :
 * explicites (validées une à une) ou, sans `--piece`, reprises du run rejoué. Rend les valeurs et le lien, ou le refus.
 */
export function planRun(
  action: Action, request: RunRequest, io: { warn?: (line: string) => void } = {},
): { ok: true; values: ParamValues; link: RunLink } | { ok: false; message: string } {
  const warn = io.warn ?? (() => {});
  const { replayOf, subject, pieces, modelChoice } = request;
  if (modelChoice !== undefined && action.runner !== 'claude') {
    return { ok: false, message: `--modele : action claude seulement (${action.id} est une action ${action.runner})` };
  }
  const resolved = resolveParams(action, request.params, request.cwd);
  if ('error' in resolved) return { ok: false, message: resolved.error };
  // Rattachement (ADR-0029), après les paramètres et avant tout run : --sujet explicite et vérifié, sinon héritage du run rejoué.
  let subjectId: string | null = null;
  let inheritedPieces: string[] = [];
  if (subject !== undefined) {
    const attachable = attachableSubject(subject);
    if (!attachable.ok) return { ok: false, message: attachable.error };
    subjectId = attachable.subject.id;
    // Rejouer avec le même sujet que l'origine : pièces d'origine reprises (ADR-0045) ; un autre sujet n'en hérite aucune.
    if (replayOf !== undefined) {
      const replayed = replayedSubject(replayOf, warn);
      if (replayed.subjectId === subjectId) inheritedPieces = replayed.pieces;
    }
  } else if (replayOf !== undefined) {
    const replayed = replayedSubject(replayOf, warn);
    subjectId = replayed.subjectId;
    inheritedPieces = replayed.pieces;
  }
  // Pièces choisies (ADR-0045) : explicites (validées une à une, refus = code 2 sans run) ou, sans --piece, reprises du run
  // rejoué (relues, forme revérifiée ; la disparition d'une pièce est traitée par le worker, pas par un refus).
  let subjectPieces: string[] = [];
  if (pieces.length > 0) {
    if (action.runner !== 'claude' || action.subjectContext !== true) return { ok: false, message: `--piece : l'action ${action.id} ne déclare pas contexte_sujet` };
    if (subjectId === null) return { ok: false, message: '--piece : un sujet est nécessaire (--sujet <id>, ou le sujet du run rejoué)' };
    const problem = piecesProblem(subjectId, [...pieces]);
    if (problem !== null) return { ok: false, message: problem };
    subjectPieces = [...new Set(pieces)];
  } else if (subjectId !== null && action.runner === 'claude' && action.subjectContext === true) {
    subjectPieces = inheritedPieces;
  }
  return {
    ok: true,
    values: resolved.values,
    link: {
      replayOf: replayOf ?? null, ...(subjectId !== null && { subjectId }), ...(subjectPieces.length > 0 && { subjectPieces }),
      ...(modelChoice !== undefined && { modelChoice }),
    },
  };
}

// --- dossier préparé (ADR-0028) -------------------------------------------------------------------------------------

/**
 * Restauration du dossier préparé lu par une suite (ADR-0028), HORS du verrou de la file : la rétention a pu le
 * compresser (run de plus de 7 jours), et décompresser peut être lent (OneDrive). Les droits de la suite ne changent
 * pas : seuls des fichiers déjà présents redeviennent lisibles. Rend la raison d'un refus, sinon null.
 */
export function restoreOutsideLock(snapshot: Parameters<typeof preparedDirsOf>[0], ids: Array<string | null | undefined>): string | null {
  for (const dir of preparedDirsOf(snapshot, ids)) {
    const reason = restorePreparedDir(path.basename(path.dirname(dir)));
    if (reason !== null) return reason;
  }
  return null;
}

/**
 * Sous le verrou de la file, juste avant la création du run : constate que le dossier préparé est lisible (originaux
 * présents, copies retirées), dans un budget de 2 s ; au-delà, refus propre. Échec : refus clair, aucun run créé.
 */
export function restoreGuard(
  snapshot: Parameters<typeof preparedDirsOf>[0], ids: Array<string | null | undefined>, refuse: (reason: string) => string,
  before?: (runs: RunsSnapshot) => string | null,
): (runs: RunsSnapshot) => string | null {
  return (runs) => {
    const first = before?.(runs) ?? null;
    if (first !== null) return first;
    for (const dir of preparedDirsOf(snapshot, ids)) {
      const reason = confirmPreparedDir(path.basename(path.dirname(dir)));
      if (reason !== null) return refuse(reason);
    }
    return null;
  };
}
