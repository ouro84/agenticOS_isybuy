// Envoi des questions d'un run à une autre action, côté CLI (issue #30, ADR-0031) : préparation (contrôles 1 à 5 de
// `agenticos run <cible> --questions-from <id> --expect <empreinte>`, texte composé) et garde sous le verrou de la file
// (contrôle 6). Le CLI fait foi : le serveur pré-contrôle depuis son index, ce module recalcule tout depuis les fichiers.
// Tout contenu relu (meta.json, reponses.json, marks.json) est une donnée modifiable : revalidé, jamais cru.
// Lecture seule : marks.json et reponses.json n'ont qu'un écrivain, le serveur (ADR-0010).

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { questionsParamOf } from '../registry/schema.ts';
import type { Action } from '../registry/schema.ts';
import { ANSWERS_FILE, readAnswersFile } from './answers.ts';
import type { AnswersFile } from './answers.ts';
import { FINGERPRINT_PATTERN } from './proposals.ts';
import { questionsFingerprint, readQuestions } from './questions.ts';
import type { Question } from './questions.ts';
import { isLocked, MAX_SEND_BYTES, composeQuestionsText, decisionMarkOf, openQuestionIds, paramsForSend, sendStateOf, stringParams } from './sends.ts';
import type { ChainRun, SendView } from './sends.ts';
import { isFinal } from './status.ts';
import { isRunIdShape, markOrphan, normalizeMeta, readQuestionsFrom } from './store.ts';
import type { QuestionsFrom, RunMeta } from './store.ts';

/** Début de tout refus d'une précondition de l'envoi : le serveur le traduit en 409 `cli-refused`. */
export const SEND_PREFIX = 'Envoi impossible : ';

/** Statuts après lesquels les réponses d'un envoi par Continuer peuvent repartir (comme `checkAnswerable` du serveur). */
const RETRYABLE: readonly string[] = ['ECHEC', 'TIMEOUT', 'ARRETE'];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** meta.json relu et normalisé ; null s'il est absent, illisible ou invalide. */
function readMetaFile(file: string): RunMeta | null {
  try {
    return normalizeMeta(JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')));
  } catch {
    return null;
  }
}

/** Date en millisecondes ; NaN si illisible. */
const timeOf = (value: string | null): number => (value === null ? Number.NaN : Date.parse(value));

/**
 * Marque de la racine d'un envoi, relue de son marks.json (jamais écrit ici) : `accepted` ou `refused` avec sa date.
 * Absent, illisible ou de forme inconnue : sans marque (le verrou tient, ADR-0031).
 */
function readRootDecision(runsDir: string, rootId: string): { decision: 'accepted' | 'refused' | null; at: string | null } {
  try {
    const raw: unknown = JSON.parse(readFileSync(path.join(runsDir, rootId, 'marks.json'), 'utf8').replace(/^﻿/, ''));
    const mark = decisionMarkOf(isRecord(raw) ? raw.decision : null);
    return mark === null ? { decision: null, at: null } : { decision: mark.outcome, at: mark.at };
  } catch {
    return { decision: null, at: null };
  }
}

/** Jour AAAAMMJJ précédent (sans fuseau) ; le jour reçu inchangé s'il est illisible. */
function dayBefore(day: string): string {
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8))));
  if (Number.isNaN(date.getTime())) return day;
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10).replace(/-/g, '');
}

/**
 * Envois d'une origine, depuis les fichiers : les runs créés après elle dont `questionsFrom.runId` la désigne (action à
 * paramètre `questions` seulement : le champ ajouté à la main sur un run ordinaire n'en fait pas une cible), leurs
 * chaînes par `rootRunId`, le marks.json de chaque racine (en lecture). Un lien mal formé est ignoré par `normalizeMeta`.
 */
export function readSendViewsFromFiles(runsDir: string, originId: string, options: { knownRoots?: readonly string[]; now?: number } = {}): SendView[] {
  let entries;
  try {
    entries = readdirSync(runsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const origin = readMetaFile(path.join(runsDir, originId, 'meta.json'));
  const originAt = origin === null ? Number.NaN : timeOf(origin.createdAt);
  // L'id d'un run commence par sa date locale (AAAAMMJJ) : un dossier antérieur d'au moins un jour entier à l'origine n'est
  // jamais lu (marge pour des machines de fuseaux différents ; le tri exact reste le `createdAt`).
  let day = /^\d{8}-/.test(originId) ? dayBefore(originId.slice(0, 8)) : null;
  // Sous le verrou de la file (M5) : seules les racines trouvées à la préparation et les dossiers récents (ceux des deux
  // derniers jours d'id, soit les dernières 24 h) sont relus ; une chaîne plus ancienne se lit depuis son plus vieux jour.
  if (options.knownRoots !== undefined) {
    const now = new Date(options.now ?? Date.now());
    const today = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    let lower = dayBefore(today);
    for (const known of options.knownRoots) {
      if (/^\d{8}-/.test(known)) {
        const before = dayBefore(known.slice(0, 8));
        if (before < lower) lower = before;
      }
    }
    if (day === null || lower > day) day = lower;
  }
  const metas: RunMeta[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isRunIdShape(entry.name)) continue;
    if (day !== null && /^\d{8}-/.test(entry.name) && entry.name.slice(0, 8) < day) continue;
    const meta = readMetaFile(path.join(runsDir, entry.name, 'meta.json'));
    // L'id du dossier fait foi, jamais celui que le meta.json prétend.
    if (meta !== null && meta.id === entry.name) metas.push(meta);
  }
  const chainRun = (meta: RunMeta): ChainRun => ({
    id: meta.id, status: meta.status, createdAt: meta.createdAt, finishedAt: meta.endedAt, treated: meta.treatedQuestions ?? null,
  });
  // Comme `originSends` du serveur : une empreinte qui ne colle plus aux questions relues de l'origine écarte l'envoi.
  const originQuestions = origin === null ? null : readQuestions(origin.questions);
  const fingerprint = originQuestions === null ? null : questionsFingerprint(originQuestions);
  const views: SendView[] = [];
  for (const root of metas) {
    if (root.parentRunId || root.id === originId) continue;
    const from = readQuestionsFrom(root.questionsFrom);
    if (from === null || from.runId !== originId || fingerprint === null || from.fingerprint !== fingerprint) continue;
    if (!Array.isArray(root.action?.params) || questionsParamOf(root.action) === null) continue;
    if (!Number.isNaN(originAt) && !(timeOf(root.createdAt) > originAt)) continue;
    const { decision, at } = readRootDecision(runsDir, root.id);
    views.push({
      rootId: root.id,
      sentIds: from.ids,
      createdAt: root.createdAt,
      rootDecision: decision,
      acceptedAt: decision === 'accepted' ? at : null,
      chain: [chainRun(root), ...metas.filter((meta) => meta.rootRunId === root.id && meta.parentRunId).map(chainRun)],
    });
  }
  return views;
}

/** Envois sans le verrou : seuls ceux qui ferment (validés) ou rouvrent des questions comptent (contrôles avant le verrou de la file). */
function settledSends(sends: SendView[]): SendView[] {
  return sends.filter((send) => {
    const state = sendStateOf(send);
    return state === 'validated' || state === 'reopened';
  });
}

export interface PreparedSend {
  /** Lien à écrire dans le meta.json de la cible. */
  link: QuestionsFrom;
  /** Texte composé : valeur du paramètre `questions` de la cible. */
  text: string;
  /** Nom du paramètre `questions` de l'action cible. */
  paramName: string;
  /** Sujet du run d'origine, à hériter (ADR-0029) ; la validation est celle de `inheritedSubject`. */
  originSubject: unknown;
  /** Racines d'envoi vues à la préparation : la garde sous le verrou ne relit que celles-là et les dossiers récents (M5). */
  knownRoots: string[];
}

export type SendPreparation = { ok: true; prepared: PreparedSend } | { ok: false; reason: string };

const refuse = (reason: string): SendPreparation => ({ ok: false, reason });

/** Contrôle 1 de l'ADR-0031 : forme de l'id d'origine et de `--expect`. Rend le refus, sinon null. */
export function checkSendForms(originId: string, expect: string | undefined): string | null {
  if (!isRunIdShape(originId)) return `${SEND_PREFIX}id de run d'origine invalide : ${JSON.stringify(originId.length > 80 ? `${originId.slice(0, 80)}…` : originId)}`;
  if (expect === undefined) return `${SEND_PREFIX}--expect <empreinte des questions affichées> est obligatoire avec --questions-from`;
  if (!FINGERPRINT_PATTERN.test(expect)) return `${SEND_PREFIX}--expect attend l'empreinte des questions (64 caractères hexadécimaux minuscules)`;
  return null;
}

/**
 * Brouillon de reponses.json de l'origine, relu strictement : `{ file: null }` s'il est absent, `{ unreadable: true }` s'il
 * existe sans être lisible ou valide (M8 : l'envoi est alors refusé, il ne compte pas comme absent).
 */
function readDraft(runsDir: string, originId: string): { file: AnswersFile | null; unreadable: boolean } {
  const file = path.join(runsDir, originId, ANSWERS_FILE);
  if (!existsSync(file)) return { file: null, unreadable: false };
  try {
    const draft = readAnswersFile(JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')));
    return draft === null ? { file: null, unreadable: true } : { file: draft, unreadable: false };
  } catch {
    return { file: null, unreadable: true };
  }
}

/**
 * Contrôles 1 à 5 de l'envoi (aucun run créé au premier refus), dans l'ordre de l'ADR-0031, puis composition du texte.
 * Le verrou d'envoi (dernier envoi en cours ou à valider) n'est PAS regardé ici : il se juge sous le verrou de la file,
 * après l'anti-doublon, pour que la course de deux envois donne le code 4 au second (ADR-0031, « Course de deux envois »).
 */
export function prepareSend(
  input: { originId: string; expect: string | undefined; target: Action },
  io: { runsDir: string; fence?: () => string },
): SendPreparation {
  const { originId, expect, target } = input;
  // 1. Forme de l'id d'origine et de l'empreinte attendue (le CLI l'a déjà contrôlée avant de chercher l'action).
  const form = checkSendForms(originId, expect);
  if (form !== null) return refuse(form);
  // 2. Run d'origine lisible, passé par markOrphan, fini, avec des questions relues.
  if (!existsSync(path.join(io.runsDir, originId, 'meta.json'))) return refuse(`${SEND_PREFIX}run d'origine introuvable : ${originId}`);
  try {
    markOrphan(originId);
  } catch (error) {
    return refuse(`${SEND_PREFIX}run d'origine illisible : ${originId} (${(error as NodeJS.ErrnoException).code ?? 'contenu invalide'})`);
  }
  const origin = readMetaFile(path.join(io.runsDir, originId, 'meta.json'));
  if (origin === null) return refuse(`${SEND_PREFIX}run d'origine illisible : ${originId} (contenu invalide)`);
  if (!isFinal(origin.status)) return refuse(`${SEND_PREFIX}le run d'origine n'est pas terminé (${origin.status})`);
  const questions: Question[] | null = readQuestions(origin.questions);
  if (questions === null) return refuse(`${SEND_PREFIX}le run d'origine n'a pas de questions lisibles dans son meta.json`);
  // 3. Action cible : au registre, à paramètre `questions`.
  const param = Array.isArray(target.params) ? questionsParamOf(target) : null;
  if (target.runner !== 'claude' || param === null) return refuse(`${SEND_PREFIX}l'action ${target.id} ne reçoit pas de questions`);
  // 4. Empreinte des questions d'origine.
  const fingerprint = questionsFingerprint(questions);
  if (fingerprint !== expect) return refuse(`${SEND_PREFIX}les questions du run d'origine ont changé depuis leur affichage`);
  // 5. Questions exploitables et ouvertes, origine non classée, réponses non déjà parties, texte de 64 Ko au plus.
  if (!questions.some((question) => question.issue === null)) return refuse(`${SEND_PREFIX}aucune question exploitable dans le run d'origine`);
  const allSends = readSendViewsFromFiles(io.runsDir, originId);
  const ids = openQuestionIds(questions, settledSends(allSends));
  if (ids.length === 0) return refuse(`${SEND_PREFIX}toutes les questions du run d'origine sont déjà traitées`);
  if (origin.status === 'A_REPONDRE' && readRootDecision(io.runsDir, originId).decision === 'refused') {
    return refuse(`${SEND_PREFIX}les questions du run d'origine sont classées sans réponse : annuler le classement d'abord`);
  }
  const { file: draftFile, unreadable } = readDraft(io.runsDir, originId);
  if (unreadable) return refuse(`${SEND_PREFIX}reponses.json illisible`);
  if (draftFile !== null && draftFile.sentAt !== null) {
    const child = draftFile.childRunId === null ? null : readMetaFile(path.join(io.runsDir, draftFile.childRunId, 'meta.json'));
    if (child === null || !RETRYABLE.includes(child.status)) {
      return refuse(`${SEND_PREFIX}les réponses de ce run sont déjà parties par Continuer : une suite est en cours ou terminée`);
    }
  }
  // Un brouillon d'empreinte différente est ignoré, comme à l'écran de réponse.
  const draft = draftFile !== null && draftFile.fingerprint === fingerprint ? draftFile : null;
  const originParam = Array.isArray(origin.action?.params) ? questionsParamOf(origin.action) : null;
  let text: string;
  try {
    text = composeQuestionsText({
      origin: {
        id: originId, actionId: origin.actionId,
        actionLabel: typeof origin.action?.label === 'string' ? origin.action.label : origin.actionId,
        params: paramsForSend(stringParams(origin.params), originParam?.name ?? null, readQuestionsFrom(origin.questionsFrom)),
      },
      questions, draft, ids,
    }, io.fence);
  } catch (error) {
    // Aucun délimiteur de citation libre : refus de précondition, jamais une trace de pile (M10).
    return refuse(`${SEND_PREFIX}${error instanceof Error ? error.message : 'composition du texte impossible'}`);
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_SEND_BYTES) return refuse(`${SEND_PREFIX}texte des questions au-delà de 64 Ko`);
  return {
    ok: true,
    prepared: {
      link: { runId: originId, fingerprint, ids }, text, paramName: param.name, originSubject: origin.subjectId,
      knownRoots: allSends.map((send) => send.rootId),
    },
  };
}

/**
 * Garde sous le verrou de la file (contrôle 6), après l'anti-doublon : recalcule l'état depuis les fichiers et refuse un
 * dernier envoi en cours ou à valider, ou des questions ouvertes qui ne sont plus celles composées. Rend le refus, sinon null.
 */
export function sendGuard(link: QuestionsFrom, io: { runsDir: string; knownRoots?: readonly string[] }): string | null {
  const origin = readMetaFile(path.join(io.runsDir, link.runId, 'meta.json'));
  const questions = origin === null ? null : readQuestions(origin.questions);
  if (questions === null || questionsFingerprint(questions) !== link.fingerprint) {
    return `${SEND_PREFIX}les questions du run d'origine ont changé depuis leur affichage`;
  }
  const sends = readSendViewsFromFiles(io.runsDir, link.runId, io.knownRoots === undefined ? {} : { knownRoots: io.knownRoots });
  const lock = isLocked(sends);
  if (lock.locked) return `${SEND_PREFIX}les questions de ${link.runId} sont déjà envoyées (run ${lock.targetRunId}, ${lock.state === 'running' ? 'en cours' : 'à valider'}) : le valider ou le classer d'abord`;
  const open = openQuestionIds(questions, sends);
  if (open.length !== link.ids.length || open.some((id, index) => id !== link.ids[index])) {
    return `${SEND_PREFIX}les questions ouvertes de ${link.runId} ont changé depuis la composition du texte`;
  }
  return null;
}
