// Envoi des questions d'un run à une autre action, côté CLI (issue #30, ADR-0031) : préparation (contrôles 1 à 5 de
// `agenticos run <cible> --questions-from <id> --expect <empreinte>`, texte composé) et garde sous le verrou de la file
// (contrôle 6). Le CLI fait foi : le serveur pré-contrôle depuis son index, ce module recalcule tout depuis les fichiers.
// Tout contenu relu (meta.json, reponses.json, marks.json) est une donnée modifiable : revalidé, jamais cru.
// Lecture seule : marks.json et reponses.json n'ont qu'un écrivain, le serveur (ADR-0010).

import { existsSync } from 'node:fs';
import path from 'node:path';
import { questionsParamOf } from '../registry/schema.ts';
import type { Action } from '../registry/schema.ts';
import { ANSWERS_FILE, readAnswersFile } from './answers.ts';
import type { AnswersFile } from './answers.ts';
import { FINGERPRINT_PATTERN } from './proposals.ts';
import { questionsFingerprint, readQuestions } from './questions.ts';
import type { Question } from './questions.ts';
import { MAX_SEND_BYTES, composeQuestionsText, openQuestionIds, paramsForSend, sendStateOf, stringParams } from './sends.ts';
import type { ChainRun, SendView } from './sends.ts';
import { CLI_SEND_ORDER_AFTER_TARGET, CLI_SEND_ORDER_BEFORE_TARGET, firstSendRefusal, once } from './send-steps.ts';
import { RETRYABLE } from './status.ts';
import type { OriginSource, SendRefusal } from './send-steps.ts';
import { closedReason, FAIL_CLOSED, MAX_AUTO_SCAN_RUNS, readDecision, readJson, readMetaFile, scanRuns, SKIP_UNREADABLE, tryRead } from './reader.ts';
import type { RunsSnapshot } from './reader.ts';
import { isRunIdShape, markOrphan, readQuestionsFrom } from './store.ts';
import type { QuestionsFrom, RunMeta } from './store.ts';
import { isRecord } from '../util/guards.ts';

/** Début de tout refus d'une précondition de l'envoi : le serveur le traduit en 409 `cli-refused`. */
export const SEND_PREFIX = 'Envoi impossible : ';

/** Jour local AAAAMMJJ d'une date. */
const localDay = (date: Date): string =>
  `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;

/** Date en millisecondes ; NaN si illisible. */
const timeOf = (value: string | null): number => (value === null ? Number.NaN : Date.parse(value));

/**
 * Marque de la racine d'un envoi, relue de son marks.json (jamais écrit ici) : `accepted` ou `refused` avec sa date.
 * Absent, illisible ou de forme inconnue : sans marque (le verrou tient, ADR-0031).
 */
function readRootDecision(runsDir: string, rootId: string): { decision: 'accepted' | 'refused' | null; at: string | null } {
  const raw = tryRead(() => readJson(path.join(runsDir, rootId, 'marks.json')));
  const mark = readDecision(isRecord(raw) ? raw.decision : null).mark;
  return mark === null ? { decision: null, at: null } : { decision: mark.outcome, at: mark.at };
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
 * `snapshot` : l'instantané de la section critique (#189), d'où se lisent les meta.json des runs.
 */
export function readSendViewsFromFiles(
  runsDir: string, originId: string, options: { knownRoots?: readonly string[]; now?: number; snapshot?: RunsSnapshot } = {},
): SendView[] {
  const origin = readMetaFile(path.join(runsDir, originId, 'meta.json'));
  const originAt = origin === null ? Number.NaN : timeOf(origin.createdAt);
  // L'id d'un run commence par sa date locale (AAAAMMJJ) : un dossier antérieur d'au moins un jour entier à l'origine n'est
  // jamais lu (marge pour des machines de fuseaux différents ; le tri exact reste le `createdAt`).
  let day = /^\d{8}-/.test(originId) ? dayBefore(originId.slice(0, 8)) : null;
  // Sous le verrou de la file (M5) : seules les racines trouvées à la préparation et les dossiers récents (ceux des deux
  // derniers jours d'id, soit les dernières 24 h) sont relus ; une chaîne plus ancienne se lit depuis son plus vieux jour.
  if (options.knownRoots !== undefined) {
    const now = new Date(options.now ?? Date.now());
    const today = localDay(now);
    let lower = dayBefore(today);
    for (const known of options.knownRoots) {
      if (/^\d{8}-/.test(known)) {
        const before = dayBefore(known.slice(0, 8));
        if (before < lower) lower = before;
      }
    }
    if (day === null || lower > day) day = lower;
  }
  const floor = day;
  // Dossier des runs illisible : aucun envoi. Un meta.json illisible est sauté ; l'id du dossier fait foi, jamais celui
  // que le meta.json prétend.
  const scan = scanRuns({
    dir: runsDir, ...(options.snapshot && { snapshot: options.snapshot }), directoriesOnly: true, listError: 'empty', policy: SKIP_UNREADABLE,
    accept: (name) => isRunIdShape(name) && !(floor !== null && /^\d{8}-/.test(name) && name.slice(0, 8) < floor),
  });
  const metas: RunMeta[] = scan.ok ? scan.runs.map((run) => run.meta) : [];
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
    const draft = readAnswersFile(readJson(file));
    return draft === null ? { file: null, unreadable: true } : { file: draft, unreadable: false };
  } catch {
    return { file: null, unreadable: true };
  }
}

/**
 * Suite automatique `geste: 'repondre'` (ADR-0047) de l'origine qui n'a pas fini en état technique : runs dont
 * `parentRunId` désigne l'origine (l'id du dossier, jamais celui du meta.json), dossiers d'au plus un jour avant elle.
 * Même règle que l'index du serveur (écart E5 de #197, aligné le 7 décembre 2026). Échec fermé, comme le geste
 * automatique (`collectAutoContext`) : dossier des runs illisible, meta.json illisible ou corrompu, id différent du
 * dossier ou plafond dépassé donnent `{ unreadable }`, donc un refus. `snapshot` : l'instantané de la section critique.
 * `underLock` (garde de `sendGuard`) : la fenêtre se borne aux dossiers d'hier et d'aujourd'hui (comme `lower` dans
 * `readSendViewsFromFiles`) ; une suite créée depuis `prepareSend`, qui a lu tout le reste hors verrou, a un id récent.
 * Le verrou de la file n'est ainsi jamais tenu le temps de relire les runs d'une origine ancienne.
 */
function automaticAnswerFromFiles(
  runsDir: string, originId: string, options: { snapshot?: RunsSnapshot; underLock?: boolean; now?: number } = {},
): string | null | { unreadable: string } {
  const { snapshot } = options;
  let floor = /^\d{8}-/.test(originId) ? dayBefore(originId.slice(0, 8)) : null;
  if (options.underLock) {
    const recent = dayBefore(localDay(new Date(options.now ?? Date.now())));
    if (floor === null || recent > floor) floor = recent;
  }
  const scan = scanRuns({
    dir: runsDir, ...(snapshot && { snapshot }), directoriesOnly: true, listError: 'fail', max: MAX_AUTO_SCAN_RUNS, policy: FAIL_CLOSED,
    accept: (name) => isRunIdShape(name) && name !== originId && !(floor !== null && /^\d{8}-/.test(name) && name.slice(0, 8) < floor),
  });
  if (!scan.ok) return { unreadable: closedReason(scan.failure, `plus de ${MAX_AUTO_SCAN_RUNS} runs`) };
  const found = scan.runs.find(({ meta }) => meta.parentRunId === originId && meta.auto?.geste === 'repondre' && !RETRYABLE.includes(meta.status));
  return found === undefined ? null : found.name;
}

/**
 * Source de l'origine depuis les fichiers (adapter du CLI, qui fait foi, ADR-0031) : questions relues du meta.json, marque
 * de la racine dans marks.json (datée), brouillon reponses.json relu strictement, statut d'une suite relu de son meta.json,
 * suite automatique cherchée dans runs/. `originId` est l'id du dossier (forme déjà validée) : seule source des chemins et
 * des liens cherchés, jamais l'`id` du meta.json, donnée modifiable (ADR-0015).
 */
function filesOriginSource(
  runsDir: string, originId: string, origin: RunMeta, sends: () => SendView[], lock: { snapshot?: RunsSnapshot; underLock?: boolean; now?: number } = {},
): OriginSource {
  return {
    status: origin.status,
    questions: once(() => readQuestions(origin.questions)),
    sends,
    refused: () => readRootDecision(runsDir, originId).decision === 'refused',
    draft: once(() => readDraft(runsDir, originId)),
    childStatus: (runId) => readMetaFile(path.join(runsDir, runId, 'meta.json'))?.status ?? null,
    automaticAnswer: once(() => automaticAnswerFromFiles(runsDir, originId, lock)),
  };
}

/** Raison d'un refus du CLI, préfixe compris (messages d'avant #197). `originId` : l'id du dossier. */
function cliReason(refusal: SendRefusal, originId: string, origin: RunMeta): string {
  if (refusal.step === 'auto-answered' && refusal.unreadable !== undefined) {
    return `${SEND_PREFIX}les suites du run d'origine ne peuvent pas être vérifiées (${refusal.unreadable})`;
  }
  const reasons: Record<SendRefusal['step'], string> = {
    'not-final': `le run d'origine n'est pas terminé (${origin.status})`,
    'no-questions': "le run d'origine n'a pas de questions lisibles dans son meta.json",
    'questions-changed': "les questions du run d'origine ont changé depuis leur affichage",
    'no-exploitable': "aucune question exploitable dans le run d'origine",
    'no-open': "toutes les questions du run d'origine sont déjà traitées",
    refused: "les questions du run d'origine sont classées sans réponse : annuler le classement d'abord",
    'answers-unreadable': 'reponses.json illisible',
    'already-answered': 'les réponses de ce run sont déjà parties par Continuer : une suite est en cours ou terminée',
    // Suite automatique (E5 de #197 aligné sur le serveur) : refus de même nature, même message.
    'auto-answered': 'les réponses de ce run sont déjà parties par Continuer : une suite est en cours ou terminée',
    // Hors des ordres de prepareSend : le verrou a son message dans sendGuard.
    locked: `les questions de ${originId} sont déjà envoyées`,
  };
  return `${SEND_PREFIX}${reasons[refusal.step]}`;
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
  // Étapes communes avec le serveur (src/runs/send-steps.ts), dans l'ordre du CLI ; sans verrou, seuls les envois réglés comptent.
  const allSends = once(() => readSendViewsFromFiles(io.runsDir, originId));
  const source = filesOriginSource(io.runsDir, originId, origin, () => settledSends(allSends()));
  const early = firstSendRefusal(CLI_SEND_ORDER_BEFORE_TARGET, source, expect);
  if (early !== null) return refuse(cliReason(early, originId, origin));
  // 3. Action cible : au registre, à paramètre `questions`.
  const param = Array.isArray(target.params) ? questionsParamOf(target) : null;
  if (target.runner !== 'claude' || param === null) return refuse(`${SEND_PREFIX}l'action ${target.id} ne reçoit pas de questions`);
  // 4. Empreinte des questions d'origine. 5. Questions exploitables et ouvertes, origine non classée, réponses non déjà
  // parties ; puis texte de 64 Ko au plus.
  const late = firstSendRefusal(CLI_SEND_ORDER_AFTER_TARGET, source, expect);
  if (late !== null) return refuse(cliReason(late, originId, origin));
  const questions = source.questions() as Question[];
  const fingerprint = questionsFingerprint(questions);
  const ids = openQuestionIds(questions, source.sends());
  const draftFile = source.draft().file;
  // Un brouillon d'empreinte différente est ignoré, comme à l'écran de réponse.
  const draft = draftFile !== null && draftFile.fingerprint === fingerprint ? draftFile : null;
  const originParam = Array.isArray(origin.action?.params) ? questionsParamOf(origin.action) : null;
  let text: string;
  try {
    text = composeQuestionsText({
      origin: {
        id: originId, actionId: origin.actionId,
        // Libellé non vide, sinon l'id de l'action : même règle que le serveur (E5 de #197, aligné le 7 décembre 2026).
        actionLabel: typeof origin.action?.label === 'string' && origin.action.label !== '' ? origin.action.label : origin.actionId,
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
      knownRoots: allSends().map((send) => send.rootId),
    },
  };
}

/**
 * Garde sous le verrou de la file (contrôle 6), après l'anti-doublon : recalcule l'état depuis les fichiers et refuse un
 * dernier envoi en cours ou à valider, une suite automatique de l'origine (échec fermé), ou des questions ouvertes qui ne
 * sont plus celles composées. Rend le refus, sinon null.
 * `snapshot` : l'instantané de `runs/` de la section critique (#189).
 */
export function sendGuard(
  link: QuestionsFrom, io: { runsDir: string; knownRoots?: readonly string[]; snapshot?: RunsSnapshot; now?: number },
): string | null {
  const origin = readMetaFile(path.join(io.runsDir, link.runId, 'meta.json'));
  if (origin === null) return `${SEND_PREFIX}les questions du run d'origine ont changé depuis leur affichage`;
  // Sous le verrou : tous les envois comptent (le verrou d'un envoi en cours ou à valider se juge ici).
  const sends = once(() => readSendViewsFromFiles(io.runsDir, link.runId, {
    ...(io.knownRoots !== undefined && { knownRoots: io.knownRoots }), ...(io.snapshot !== undefined && { snapshot: io.snapshot }),
  }));
  const source = filesOriginSource(io.runsDir, link.runId, origin, sends, {
    ...(io.snapshot !== undefined && { snapshot: io.snapshot }), underLock: true, ...(io.now !== undefined && { now: io.now }),
  });
  // Suite automatique revérifiée sous le verrou, sur l'instantané et les dossiers récents : un `continue --auto` créé depuis
  // prepareSend refuse.
  const refusal = firstSendRefusal(['questions-changed', 'locked', 'auto-answered'], source, link.fingerprint);
  if (refusal?.step === 'locked') {
    return `${SEND_PREFIX}les questions de ${link.runId} sont déjà envoyées (run ${refusal.runId}, ${refusal.lockState === 'running' ? 'en cours' : 'à valider'}) : le valider ou le classer d'abord`;
  }
  if (refusal !== null) return cliReason(refusal, link.runId, origin);
  const open = openQuestionIds(source.questions() as Question[], sends());
  if (open.length !== link.ids.length || open.some((id, index) => id !== link.ids[index])) {
    return `${SEND_PREFIX}les questions ouvertes de ${link.runId} ont changé depuis la composition du texte`;
  }
  return null;
}
