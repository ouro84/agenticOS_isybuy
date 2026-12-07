// Routes Hono du serveur local : API des runs et dashboard statique (ADR-0007).
// Un id n'est jamais transformé en chemin : il se résout dans l'index.

import { createReadStream, fstatSync, readFileSync, readSync, rmSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { hostname } from 'node:os';
import path from 'node:path';
import { pipeline, Readable, Transform } from 'node:stream';
import { serveStatic } from '@hono/node-server/serve-static';
import type { HttpBindings } from '@hono/node-server';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { declaredParams, prefillFor } from '../registry/journeys.ts';
import { CLI_FLAG_NAMES, ID_PATTERN, SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import { isModelChoice, MODEL_CHOICES } from '../runs/model.ts';
import type { ModelChoice } from '../runs/model.ts';
import { journeysView, subjectFieldsOf, subjectRefsOf } from '../registry/view.ts';
import { describeRoutes, findClaude } from '../runners/claude.ts';
import type { ClaudeLookup } from '../runners/claude.ts';
import type { Journey, Registry } from '../registry/schema.ts';
import type { LiveSnapshot } from '../registry/live.ts';
import type { TodoService } from './todo.ts';
import type { AgendaService } from './agenda.ts';
import type { AttentesService } from './attentes.ts';
import { LaunchGate } from './launch-gate.ts';
import { answersPrompt, MAX_ANSWERS_NOTE_BYTES, validateAnswers } from '../runs/answers.ts';
import type { Answer, AnswersFile } from '../runs/answers.ts';
import { questionsFingerprint, readQuestions } from '../runs/questions.ts';
import type { Question } from '../runs/questions.ts';
import { firstSendRefusal, SERVER_SEND_ORDER } from '../runs/send-steps.ts';
import { composeQuestionsText, isLocked, MAX_SEND_BYTES, openQuestionIds, paramsForSend, questionStates, sendStateOf, stringParams } from '../runs/sends.ts';
import { readStepMarks } from '../subjects/marks.ts';
import type { StepMarkState } from '../subjects/marks.ts';
import { subjectDocuments } from '../subjects/documents.ts';
import type { DocumentAccess, DocumentProbeResult, DocumentRefusal, DocumentRun, DocumentStep, SubjectDocuments } from '../subjects/documents.ts';
import { currentStepOf, subjectResume } from '../subjects/resume.ts';
import type { ResumeRun } from '../subjects/resume.ts';
import { subjectTimeline } from '../subjects/timeline.ts';
import type { Timeline, TimelineRun, TimelineSend } from '../subjects/timeline.ts';
import type { Subject } from '../subjects/store.ts';
import { blockedExtension, cleanAttachmentName, listAttachments, MAX_ATTACHMENT_BYTES, pjPath } from '../subjects/attachments.ts';
import { isPieceShape, MAX_PIECES } from '../subjects/pieces.ts';
import { declaredLength, markInternetZone, MAX_DEPOSITS_IN_FLIGHT, pjAccessOf, receiveDeposit, resolvePj, uploadNameProblem } from './attachments.ts';
import { checkContinuable, claudeConfigDir, MAX_CONTINUE_PROMPT_BYTES } from '../runs/continue.ts';
import { exportMarks, parseMarkFilter } from '../runs/export.ts';
import { resolveParams } from '../runs/params.ts';
import type { ParamValues } from '../runs/params.ts';
import { FINGERPRINT_PATTERN, PROPOSALS_CHANGED } from '../runs/proposals.ts';
import { isFinal } from '../runs/status.ts';
import { AGENTICOS_ROOT, isForeignHost, isRunIdShape, markOrphan, requestStop, runPath, stateDir } from '../runs/store.ts';
import type { EventHub, EventSink } from './events.ts';
import { MAX_WATCH } from './events.ts';
import { answersUnreadable, loadAnswers, markSent, saveDraft } from './answers.ts';
import { isOpenBlockedOutput, MAX_PREVIEW_BYTES, openVerified, PREVIEW_EXTENSIONS, realRootCache, resolveOpenable, resolveRunOutput, safeDisplayName, servedHeaders } from './open.ts';
import type { FileOpener, OpenFs } from './open.ts';
import { createGuard } from './guard.ts';
import { latestFinalRun, orphanHealthErrors } from './health.ts';
import { actionCloudView, cloudFileReader, cloudHealth, packInfoReader, retrievalView } from './cloud.ts';
import type { ConnectorsHealth, HealthEntry } from './health.ts';
import { followupBadge, followupResponse, followupSummary } from './followup-view.ts';
import { readFollowup, stateOf as followupStateOf } from '../subjects/followup.ts';
import { buildDecideQueue, decideKindOf, echeanceOf, isBrouillonPending, localDay, isBrouillonRun, isRecettePending, isRecetteRun } from './decide.ts';
import { decidePieces, isPiecesRun, loadPieceDecisions, MAX_PENDING_PIECES, piecesViewOf, runPiecesOf } from './pieces.ts';
import { piecesFingerprint } from '../runs/pieces.ts';
import { buildAutonomyView } from './autonomy.ts';
import { buildToneView, toneViewBefore } from '../izy/tone.ts';
import type { AutonomyRunInput } from './autonomy.ts';
import { readAutonomy } from '../autonomy/file.ts';
import { isProposableToolName } from '../runs/proposals.ts';
import { readRunAuto } from '../runs/store.ts';
import { currentConfig } from '../config.ts';
import type { DecideItem, DecideQueue } from './decide.ts';
import { declaresQuestions, questionsParamName, sendOriginOf } from './index.ts';
import type { IndexedRun, RunIndex } from './index.ts';
import type { LivePersona } from './persona.ts';
import { parseCreateBody, PROPOSAL_ROLE, proposalActionOf, SubjectService } from './subject-service.ts';
import { attachmentOf } from './subjects.ts';
import type { SubjectIndex, SubjectSnapshot } from './subjects.ts';
import { planningView, plannedView, taskFor } from './schedule.ts';
import type { PlanningContext, ScheduleReader } from './schedule.ts';
import { DEFAULT_SCHEDULE_FOLDER, scheduleFolderProblem } from '../config.ts';
import { checkParamValues, planifiability } from '../schedule/command.ts';
import { validateFrequency } from '../schedule/models.ts';
import { cliArgs, commandLineLength, MAX_COMMAND_LINE } from './launcher.ts';
import type { LaunchRequest, LaunchResult, Launcher, RunLaunchRequest } from './launcher.ts';
import { brouillonMarkOf, recetteMarkOf } from './marks.ts';
import { inList, MAX_QUALITY_TEXT, parseQualityMark, REFUSAL_MOTIFS } from '../quality/mark.ts';
import { buildQualityReport, parseDays } from '../quality/report.ts';
import type { QualityRun } from '../quality/aggregate.ts';
import { qualityMiddlewares } from '../quality/record.ts';
import type { MarksStore } from './marks.ts';
import { parseRunQuery } from './search.ts';
import type { SearchCandidate, SearchIndex } from './search.ts';
import { grantedCalls, projectLine } from './steps.ts';
import type { Step } from './steps.ts';
import { readTranscriptLines } from './tail.ts';
import { locateTranscript, MAX_TRANSCRIPT_BYTES, TRANSCRIPT_TOO_BIG } from '../runs/transcript.ts';
import {
  actionSummary, answerRefusal, buildInbox, byStartDesc, chainRef, checkAnswerable, checkAuthorizable, checkDecidable, checkValidatable, decisionMark,
  inboxFlagsOf, indexOriginSource, inheritedAnswers, originSends, proposalsView, questionsView, runDetail, runSummary, sendExtras, sentReason,
  targetRootOf, VALIDATION_REASONS, withoutTreated,
} from './view.ts';
import type { ChainRef, OutputState, ChainView, ContinuableView, ProposalsView, QuestionsExtras, QuestionsView, RunSummary, SendIndex } from './view.ts';

/** CSP des pages HTML (AC-9) : aucune ressource hors origine, ce qui ferme l'exfiltration par image d'un CR. */
export const CONTENT_SECURITY_POLICY = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

/** Pré-filtre des ids : longueur, caractères de contrôle, segments `..` ; la résolution passe uniquement par l'index. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const MAX_ID_LENGTH = 200;
/**
 * Reprise des étapes (AC-4) : environ 2 Mo de transcript lus par réponse (une ligne prolongée au-delà peut les
 * dépasser), par fenêtres de 256 Ko, et au plus 2 000 étapes par réponse (coupure sur une frontière de ligne).
 */
const STEPS_MAX_BYTES = 2 * 1024 * 1024;
const STEPS_MAX_COUNT = 2_000;
const STEPS_WINDOW_BYTES = 256 * 1024;
const OFFSET = /^\d{1,15}$/;

/** Lancement (03-01) : corps de 64 Ko au plus, 4 lancements en vol, run attendu dans l'index 2 s au plus avant le 202. */
const MAX_LAUNCH_BODY = 64 * 1024;
const MAX_TODO_FOLLOW_BODY = 8 * 1024;
/** Création d'un sujet (#38, ADR-0037) : 8 Ko au plus. Rattachement : `{ url }`, 8 Ko. Proposition : aucun corps utile, 1 Ko. */
// 50 documents au plus, chacun avec une URL de 2 000 caractères et un titre de 120 : environ 126 Ko, d'où 128 Ko.
const MAX_SUBJECT_CREATE_BODY = 128 * 1024;
const MAX_NOTION_BODY = 8 * 1024;
const MAX_PROPOSE_BODY = 1024;
/** Noms jamais transmis au CLI, même déclarés : flags qu'il consomme lui-même (CLI_FLAG_NAMES), et clés de prototype. */
const RESERVED_PARAMS = new Set<string>(CLI_FLAG_NAMES);
/** Continuer (ADR-0012) : consigne de 64 Ko UTF-8 au plus ; corps porté à 192 Ko pour qu'elle passe échappée en JSON. */
const MAX_CONTINUE_BODY = 192 * 1024;
const CONTINUE_FIELDS = new Set(['prompt']);
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const LAUNCH_FIELDS = new Set(['actionId', 'params', 'subjectId', 'model', 'pieces']);
/** Décision sur les pièces proposées (ADR-0053) : `{ fingerprint, joindre, ecarter }`, 8 Ko au plus, 50 ids par liste. */
const PIECES_FIELDS = new Set(['fingerprint', 'joindre', 'ecarter']);
const MAX_PIECES_BODY = 8 * 1024;
const PIECE_ID_PATTERN = /^[0-9a-f]{16}$/;
/** Runs rattachés listés sur la page d'un sujet (ADR-0029) ; le total réel est rendu à part. */
const MAX_SUBJECT_RUNS = 200;
/** Entrées de `meta.outputs` prises par run pour les documents d'un sujet : le plafond de `collectOutputs` (ADR-0033). */
const MAX_RUN_OUTPUTS = 50;
/** Texte de la liste des documents quand leur calcul échoue : la route ne tombe jamais pour cela. */
const NO_DOCUMENTS: SubjectDocuments = {
  groups: [], total: 0, runsScanned: 0, runsTotal: 0, partial: false, truncated: false, undeclared: [], warnings: ['documents indisponibles'],
  attachments: { maxBytes: MAX_ATTACHMENT_BYTES, writable: false, folderExists: false },
};
/** Marque d'étape (ADR-0032) : `{ "state": "fait" }` seul ; corps de 1 Ko au plus. */
const MAX_MARK_BODY = 1024;
/** Autoriser (ADR-0015) : 1 à 20 numéros de 1 à 99 ; précision de 8 Ko UTF-8 au plus ; corps porté à 64 Ko pour qu'elle passe échappée en JSON. */
const MAX_AUTHORIZE_BODY = 64 * 1024;
const MAX_AUTHORIZE_NOTE_BYTES = 8 * 1024;
const MAX_AUTHORIZE_ITEMS = 20;
const MAX_PROPOSAL_NUMBER = 99;
const AUTHORIZE_FIELDS = new Set(['allow', 'expect', 'note']);
/** Réponses aux questions (#29) : `{ expect, answers, note? }`, corps de 64 Ko au plus ; note de 8 Ko UTF-8 au plus. */
const MAX_ANSWERS_BODY = 64 * 1024;
const ANSWERS_FIELDS = new Set(['expect', 'answers', 'note']);
const QUESTIONS_CHANGED = 'les questions ont changé depuis l’affichage : recharger l’écran avant de répondre';
/** Consigne générée au-delà de la borne du CLI (`MAX_CONTINUE_PROMPT_BYTES`) : refusée dès le brouillon, pas à l'envoi. */
const PROMPT_TOO_LONG = {
  error: 'consigne trop longue',
  code: 'prompt-too-long',
  reason: `la consigne générée dépasse ${MAX_CONTINUE_PROMPT_BYTES / 1024} Ko : raccourcir les réponses, les commentaires ou la note`,
} as const;
const promptTooLong = (prompt: string): boolean => Buffer.byteLength(prompt, 'utf8') > MAX_CONTINUE_PROMPT_BYTES;
/** Chaîne d'ancêtres remontée pour les réponses héritées. */
const MAX_ANCESTOR_STEPS = 50;
/** Décision (ADR-0015, ADR-0039) : `{ outcome, motif?, texte? }` ; corps de 12 Ko au plus (le texte libre compte jusqu'à 2 000 points de code). */
const MAX_DECISION_BODY = 12 * 1024;
const DECISION_FIELDS = new Set(['outcome', 'motif', 'texte']);
/** Recette (ADR-0038) : `{ outcome }` seul ; corps de 1 Ko au plus. */
const MAX_RECETTE_BODY = 1024;
const RECETTE_FIELDS = new Set(['outcome']);
/** Brouillon (#46, D293) : `{ outcome }` seul ; corps de 1 Ko au plus. */
const MAX_BROUILLON_BODY = 1024;
const BROUILLON_FIELDS = new Set(['outcome']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Nom cité dans un message d'erreur : borné, jamais le corps entier en écho. */
const quoteName = (name: string) => `--${name.length > 64 ? `${name.slice(0, 64)}…` : name}`;
const quoteNames = (names: string[]) => names.slice(0, 5).map(quoteName).join(', ') + (names.length > 5 ? `, … (${names.length})` : '');

/**
 * Forme stricte du corps de POST /api/runs : objet simple, `actionId` chaîne, `params` absent ou objet simple
 * de chaînes (aucune coercition), sans NUL et bien formées en UTF-16. Les noms se lisent par `Object.entries`.
 */
function parseLaunchBody(
  body: unknown,
): { ok: true; actionId: string; params: [string, string][]; subjectId?: string; model?: ModelChoice; pieces?: string[] } | { ok: false; error: string; code?: string } {
  if (!isPlainObject(body)) return { ok: false, error: 'le corps doit être un objet JSON { actionId, params }' };
  const extra = Object.keys(body).filter((key) => !LAUNCH_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, error: `champ inattendu : ${extra.slice(0, 5).map((key) => (key.length > 64 ? `${key.slice(0, 64)}…` : key)).join(', ')}` };
  const { actionId, params, subjectId, model, pieces } = body;
  if (typeof actionId !== 'string' || actionId === '') return { ok: false, error: 'actionId doit être une chaîne non vide' };
  if (params !== undefined && !isPlainObject(params)) return { ok: false, error: 'params doit être un objet { nom: valeur }' };
  // Le motif est le seul garde-fou avant le CLI : un id de sujet n'est jamais autre chose que [a-z0-9-].
  if (subjectId !== undefined && (typeof subjectId !== 'string' || !SUBJECT_ID_PATTERN.test(subjectId))) return { ok: false, error: 'subjectId invalide' };
  // Liste fermée (ADR-0042, ADR-0015) : jamais une valeur libre jusqu'à `--modele`.
  if (model !== undefined && !isModelChoice(model)) return { ok: false, error: `modèle invalide : ${MODEL_CHOICES.join(', ').replace(/, (?=[^,]*$)/, ' ou ')} attendu` };
  // Pièces choisies (ADR-0045) : 50 au plus, `pj:<nom>` ou `lien:<url>` ; l'existence est contrôlée par le CLI, qui fait foi.
  if (pieces !== undefined) {
    if (!Array.isArray(pieces)) return { ok: false, error: 'pieces doit être une liste de chaînes', code: 'pieces' };
    if (pieces.length > MAX_PIECES) return { ok: false, error: `pieces : ${MAX_PIECES} pièces au plus`, code: 'pieces' };
    if (!pieces.every((piece) => isPieceShape(piece))) return { ok: false, error: 'pieces : entrée hors forme (pj:<nom> ou lien:<url http(s)>)', code: 'pieces' };
  }
  const entries = Object.entries(params ?? {});
  for (const [name, value] of entries) {
    if (typeof value !== 'string') return { ok: false, error: `${quoteName(name)} : la valeur doit être une chaîne` };
    if (value.includes('\u0000')) return { ok: false, error: `${quoteName(name)} : caractère NUL refusé` };
    if (!value.isWellFormed()) return { ok: false, error: `${quoteName(name)} : chaîne UTF-16 mal formée` };
  }
  return {
    ok: true, actionId, params: entries as [string, string][], ...(subjectId !== undefined && { subjectId: subjectId as string }),
    ...(model !== undefined && { model: model as ModelChoice }),
    ...(Array.isArray(pieces) && pieces.length > 0 && { pieces: [...new Set(pieces as string[])] }),
  };
}

/**
 * Corps de POST /api/runs/:id/continue : objet `{ prompt }` seul, consigne chaîne non vide hors espaces, sans NUL, bien
 * formée en UTF-16, 64 Ko UTF-8 au plus (413 au-delà). La consigne n'est ni substituée ni journalisée.
 */
function parseContinueBody(body: unknown): { ok: true; prompt: string } | { ok: false; status: 400 | 413; error: string } {
  if (!isPlainObject(body)) return { ok: false, status: 400, error: 'le corps doit être un objet JSON { prompt }' };
  const extra = Object.keys(body).filter((key) => !CONTINUE_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, status: 400, error: `champ inattendu : ${extra.slice(0, 5).map((key) => (key.length > 64 ? `${key.slice(0, 64)}…` : key)).join(', ')}` };
  const { prompt } = body;
  if (typeof prompt !== 'string') return { ok: false, status: 400, error: 'prompt doit être une chaîne' };
  if (prompt.trim() === '') return { ok: false, status: 400, error: 'consigne vide' };
  if (prompt.includes('\u0000')) return { ok: false, status: 400, error: 'consigne : caractère NUL refusé' };
  if (!prompt.isWellFormed()) return { ok: false, status: 400, error: 'consigne : chaîne UTF-16 mal formée' };
  if (Buffer.byteLength(prompt, 'utf8') > MAX_CONTINUE_PROMPT_BYTES) return { ok: false, status: 413, error: 'consigne trop longue (64 Ko au plus)' };
  return { ok: true, prompt };
}

/**
 * Corps de POST /api/runs/:id/authorize : objet `{ allow, expect, note? }` seul. `allow` : 1 à 20 entiers uniques entre
 * 1 et 99 (les numéros des propositions, jamais un nom d'outil) ; `expect` : empreinte des propositions affichées
 * (`proposals.fingerprint` du détail, 64 caractères hexadécimaux minuscules), obligatoire ; `note` : précision
 * facultative, vide acceptée, sans NUL, bien formée en UTF-16, 8 Ko UTF-8 au plus (413 au-delà).
 */
function parseAuthorizeBody(body: unknown): { ok: true; allow: number[]; expect: string; note: string } | { ok: false; status: 400 | 413; error: string } {
  if (!isPlainObject(body)) return { ok: false, status: 400, error: 'le corps doit être un objet JSON { allow, expect, note }' };
  const extra = Object.keys(body).filter((key) => !AUTHORIZE_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, status: 400, error: `champ inattendu : ${extra.slice(0, 5).map((key) => (key.length > 64 ? `${key.slice(0, 64)}…` : key)).join(', ')}` };
  const { allow, expect, note } = body;
  if (!Array.isArray(allow) || allow.length === 0) return { ok: false, status: 400, error: 'allow doit être un tableau non vide de numéros de proposition' };
  if (allow.length > MAX_AUTHORIZE_ITEMS) return { ok: false, status: 400, error: `allow : ${MAX_AUTHORIZE_ITEMS} numéros au plus` };
  const numbers: number[] = [];
  for (const item of allow) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 1 || item > MAX_PROPOSAL_NUMBER) {
      return { ok: false, status: 400, error: `allow : des entiers de 1 à ${MAX_PROPOSAL_NUMBER} attendus` };
    }
    numbers.push(item);
  }
  if (new Set(numbers).size !== numbers.length) return { ok: false, status: 400, error: 'allow : un numéro ne figure qu’une fois' };
  if (typeof expect !== 'string' || !FINGERPRINT_PATTERN.test(expect)) {
    return { ok: false, status: 400, error: 'expect : empreinte des propositions affichées attendue (64 caractères hexadécimaux minuscules)' };
  }
  if (note !== undefined && typeof note !== 'string') return { ok: false, status: 400, error: 'note doit être une chaîne' };
  const precision = note ?? '';
  if (precision.includes('\u0000')) return { ok: false, status: 400, error: 'note : caractère NUL refusé' };
  if (!precision.isWellFormed()) return { ok: false, status: 400, error: 'note : chaîne UTF-16 mal formée' };
  if (Buffer.byteLength(precision, 'utf8') > MAX_AUTHORIZE_NOTE_BYTES) return { ok: false, status: 413, error: 'note trop longue (8 Ko au plus)' };
  return { ok: true, allow: numbers.sort((a, b) => a - b), expect, note: precision };
}

/**
 * Corps de PUT /api/runs/:id/answers et POST /api/runs/:id/answer : objet `{ expect, answers, note? }` seul. `expect` :
 * empreinte des questions affichées (`questions.fingerprint` du détail) ; `answers` : objet, validé ensuite contre les
 * questions servies ; `note` : facultative, sans NUL, bien formée en UTF-16, 8 Ko UTF-8 au plus (413 au-delà). Aucun champ
 * de consigne : la consigne se calcule côté serveur.
 */
function parseAnswersBody(body: unknown): { ok: true; expect: string; answers: unknown; note: string } | { ok: false; status: 400 | 413; error: string } {
  if (!isPlainObject(body)) return { ok: false, status: 400, error: 'le corps doit être un objet JSON { expect, answers, note }' };
  const extra = Object.keys(body).filter((key) => !ANSWERS_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, status: 400, error: `champ inattendu : ${extra.slice(0, 5).map((key) => (key.length > 64 ? `${key.slice(0, 64)}…` : key)).join(', ')}` };
  const { expect, answers, note } = body;
  if (typeof expect !== 'string' || !FINGERPRINT_PATTERN.test(expect)) {
    return { ok: false, status: 400, error: 'expect : empreinte des questions affichées attendue (64 caractères hexadécimaux minuscules)' };
  }
  if (!isPlainObject(answers)) return { ok: false, status: 400, error: 'answers doit être un objet' };
  if (note !== undefined && typeof note !== 'string') return { ok: false, status: 400, error: 'note doit être une chaîne' };
  const text = note ?? '';
  if (text.includes('\u0000')) return { ok: false, status: 400, error: 'note : caractère NUL refusé' };
  if (!text.isWellFormed()) return { ok: false, status: 400, error: 'note : chaîne UTF-16 mal formée' };
  if (Buffer.byteLength(text, 'utf8') > MAX_ANSWERS_NOTE_BYTES) return { ok: false, status: 413, error: 'note trop longue (8 Ko au plus)' };
  return { ok: true, expect, answers, note: text };
}

/** Corps de POST /api/runs/:id/decision : `{ outcome: "refused" }` ou `{ outcome: "accepted" }` (validation de la révision, ADR-0031), et rien d'autre. */
function parseDecisionBody(body: unknown): { ok: true; outcome: 'refused' | 'accepted' } | { ok: false; error: string } {
  if (!isPlainObject(body)) return { ok: false, error: 'le corps doit être un objet JSON { outcome }' };
  const extra = Object.keys(body).filter((key) => !DECISION_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, error: `champ inattendu : ${extra.slice(0, 5).map((key) => (key.length > 64 ? `${key.slice(0, 64)}…` : key)).join(', ')}` };
  if (body.outcome !== 'refused' && body.outcome !== 'accepted') return { ok: false, error: 'outcome doit valoir "refused" ou "accepted"' };
  // Motif et texte (ADR-0039) : facultatifs, réservés à un refus ; la route ne les écrit pas, le middleware de qualité les relit.
  const { motif, texte } = body;
  if (motif !== undefined || texte !== undefined) {
    if (body.outcome !== 'refused') return { ok: false, error: 'motif et texte ne vont qu’avec un refus' };
    if (motif !== undefined && !inList(REFUSAL_MOTIFS, motif)) return { ok: false, error: `motif doit valoir l’un de : ${REFUSAL_MOTIFS.join(', ')}` };
    if (texte !== undefined) {
      if (typeof texte !== 'string') return { ok: false, error: 'texte doit être une chaîne' };
      if (texte.includes('\u0000')) return { ok: false, error: 'texte : caractère NUL refusé' };
      if (!texte.isWellFormed()) return { ok: false, error: 'texte : chaîne UTF-16 mal formée' };
      if (Array.from(texte).length > MAX_QUALITY_TEXT) return { ok: false, error: `texte : ${MAX_QUALITY_TEXT} points de code au plus` };
    }
  }
  return { ok: true, outcome: body.outcome };
}

/** Corps de POST /api/runs/:id/recette : `{ outcome: "done" | "classed" }` et rien d'autre (ADR-0038). */
function parseRecetteBody(body: unknown): { ok: true; outcome: 'done' | 'classed' } | { ok: false; error: string } {
  if (!isPlainObject(body)) return { ok: false, error: 'le corps doit être un objet JSON { outcome }' };
  const extra = Object.keys(body).filter((key) => !RECETTE_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, error: `champ inattendu : ${extra.slice(0, 5).map((key) => (key.length > 64 ? `${key.slice(0, 64)}…` : key)).join(', ')}` };
  if (body.outcome !== 'done' && body.outcome !== 'classed') return { ok: false, error: 'outcome doit valoir "done" ou "classed"' };
  return { ok: true, outcome: body.outcome };
}

/** Corps de POST /api/runs/:id/brouillon : `{ outcome: "relu" | "classe" }` et rien d'autre (#46, D293). */
function parseBrouillonBody(body: unknown): { ok: true; outcome: 'relu' | 'classe' } | { ok: false; error: string } {
  if (!isPlainObject(body)) return { ok: false, error: 'le corps doit être un objet JSON { outcome }' };
  const extra = Object.keys(body).filter((key) => !BROUILLON_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, error: `champ inattendu : ${extra.slice(0, 5).map((key) => (key.length > 64 ? `${key.slice(0, 64)}…` : key)).join(', ')}` };
  if (body.outcome !== 'relu' && body.outcome !== 'classe') return { ok: false, error: 'outcome doit valoir "relu" ou "classe"' };
  return { ok: true, outcome: body.outcome };
}

/** Corps de POST /api/runs/:id/send : `{ target, expect }` et rien d'autre ; la consigne est composée par le CLI. */
const SEND_FIELDS = new Set(['target', 'expect']);
const MAX_SEND_BODY = 4 * 1024;
function parseSendBody(body: unknown): { ok: true; target: string; expect: string } | { ok: false; error: string } {
  if (!isPlainObject(body)) return { ok: false, error: 'le corps doit être un objet JSON { target, expect }' };
  const extra = Object.keys(body).filter((key) => !SEND_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, error: `champ inattendu : ${extra.slice(0, 5).map((key) => (key.length > 64 ? `${key.slice(0, 64)}…` : key)).join(', ')}` };
  if (typeof body.target !== 'string' || body.target === '' || body.target.length > MAX_ID_LENGTH || CONTROL_CHARS.test(body.target)) {
    return { ok: false, error: 'target : id de l’action cible attendu' };
  }
  if (typeof body.expect !== 'string' || !FINGERPRINT_PATTERN.test(body.expect)) {
    return { ok: false, error: 'expect : empreinte des questions affichées attendue (64 caractères hexadécimaux minuscules)' };
  }
  return { ok: true, target: body.target, expect: body.expect };
}

/**
 * Corps JSON des routes d'écriture : UTF-8 strict (un corps mal encodé ne devient pas un texte plein de U+FFFD, comme
 * pour le CLI), puis JSON. Rend l'erreur 400 à renvoyer, ou la valeur.
 */
async function readJsonBody(c: Context): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await c.req.arrayBuffer());
  } catch {
    return { ok: false, error: 'corps : UTF-8 invalide' };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: 'JSON invalide' };
  }
}

/**
 * `ingest` est facultatif : sans lui, le run lancé n'apparaît qu'au passage du watcher ou du tick. Les liens de chaîne
 * (`childrenOf`, `replaysOf`, `rootOf`) aussi : sans eux, le détail n'affiche aucune suite.
 */
export type IndexReader = Pick<RunIndex, 'list' | 'get' | 'report' | 'errors' | 'epoch' | 'startedAt'>
  & Partial<Pick<RunIndex, 'ingest' | 'childrenOf' | 'replaysOf' | 'rootOf' | 'targetsOf' | 'chainOf'>>;

/** Lecture d'un fichier produit pour l'aperçu, dans le descripteur déjà vérifié : `size` d'après `fstat`, `read` lit au plus `max` octets du début. */
export interface PreviewIo {
  size: (fd: number) => number;
  read: (fd: number, max: number) => Buffer;
}

const realPreviewIo: PreviewIo = {
  size: (fd) => fstatSync(fd).size,
  read: (fd, max) => {
    const buffer = Buffer.alloc(max);
    let filled = 0;
    while (filled < max) {
      const count = readSync(fd, buffer, filled, max - filled, null);
      if (count === 0) break;
      filled += count;
    }
    return buffer.subarray(0, filled);
  },
};

export type MarksAccess = Pick<MarksStore, 'markRun' | 'decide' | 'accept' | 'recette' | 'errors'>
  & Partial<Pick<MarksStore, 'brouillon' | 'recordQuality' | 'clearQuality' | 'reportQualityError'>>;
export type SearchAccess = Pick<SearchIndex, 'setProvider' | 'reconcile' | 'query' | 'errors'>;

export interface AppOptions {
  index: IndexReader;
  /** Seul écrivain des marques (ADR-0010) ; les routes ne touchent jamais un fichier de marques elles-mêmes. */
  marks: MarksAccess;
  search: SearchAccess;
  /**
   * Registre courant (ADR-0013) : accesseur lu une fois par requête (`LiveRegistry.current` en production), ou registre
   * figé pour les tests. Libellés, lancement, Rejouer, Continuer, actions et liste déroulante le lisent tous.
   */
  registry?: (() => RegistryView) | Pick<Registry, 'actions' | 'journeys'>;
  /** Index des sujets (ADR-0029), relu à la demande ; sans lui, les routes des sujets répondent 503. */
  subjects?: Pick<SubjectIndex, 'current'>;
  /** Préfixe des liens Jira (configuration `jiraBrowseUrl`) ; null ou absent : les clés s'affichent en texte. */
  jiraBrowseUrl?: string | null;
  distDir: string;
  /** Port réellement ouvert, lu à chaque requête (garde Host). */
  getPort: () => number;
  /** Bus SSE, créé par serve.ts une fois le port ouvert ; null tant qu'il n'existe pas (503 sur /api/events). */
  events?: () => EventHub | null;
  /** Registre chargé par le serveur, transmis au CLI par `--registry` ; sans lui (ou sans `launch`), POST /api/runs répond 503. */
  registryFile?: string;
  /** Lanceur du CLI (`launchByCli` en production), injectable pour les tests. */
  launch?: Launcher;
  /** Ouvreur du fichier source d'une question (`openWithDefaultApp` en production) ; sans lui, la route répond 503. */
  openFile?: FileOpener;
  /** Afficher un fichier produit dans l'explorateur (`revealInExplorer` en production, ADR-0033) ; sans lui, `…/reveal` répond 503. */
  revealFile?: FileOpener;
  /** Dossier des dépôts temporaires de pièces jointes (ADR-0044) ; `<stateDir>\depots` par défaut. Jamais sous `sujets/`. */
  depositDir?: string;
  /** Lecture de l'aperçu (taille puis tête du fichier), remplaçable en test pour simuler un fichier qui grossit. */
  previewIo?: PreviewIo;
  /** Accès disque du calcul des documents d'un sujet (`realpath`, `isFile`), remplaçable en test pour compter les appels. */
  documentsFs?: OpenFs;
  /** Recherche de claude pour /api/health : injectable pour les tests ; `ttlMs` : durée du cache (5 s par défaut). */
  claude?: { find?: () => ClaudeLookup; ttlMs?: number; now?: () => number };
  /** Persona d'iZy (ADR-0008), relue à la demande ; sans elle, GET /api/persona répond 404. */
  persona?: Pick<LivePersona, 'payload' | 'healthErrors'>;
  /** Tâches du Planificateur (R24, ADR-0018), lues en arrière-plan ; sans lecteur, `planned` vaut null partout. */
  schedule?: Pick<ScheduleReader, 'current' | 'healthErrors'> & Partial<Pick<ScheduleReader, 'refreshFresh' | 'folderList'>>;
  /** Dossier où `agenticos schedule` écrit (#75, ADR-0051) ; `\AgenticOS\` par défaut. Sert à juger ce qui est modifiable depuis la fiche. */
  scheduleFolder?: string;
  /** Configuration par utilisateur (ADR-0026) : erreurs et avertissements pour /api/health, sans chemin absolu. */
  config?: { healthErrors(): { id: string; message: string; fix?: string; at: string }[] };
  /** Sonde du login claude.ai (#34, D6) : erreurs du dernier résultat, sans jamais bloquer ; sans elle, rien. */
  login?: { healthErrors(): HealthEntry[] };
  /** Sonde des connecteurs claude.ai (#34, D12, lot B) : analyse du dernier CR de son action ; sans elle, rien. */
  connectors?: ConnectorsHealth;
  /** To-do Notion (#37, ADR-0030) ; sans elle, GET /api/todo répond `{ available: false }` et les POST 404. */
  todo?: Pick<TodoService, 'view' | 'refresh' | 'follow'>;
  /** Agenda (#48, ADR-0055) ; sans lui, GET /api/agenda répond `{ available: false }` et le POST 404. */
  agenda?: Pick<AgendaService, 'view' | 'refresh'>;
  /** Attentes (#48, ADR-0055) ; sans elles, GET /api/attentes répond `{ available: false }` et le POST 404. */
  attentes?: Pick<AttentesService, 'view' | 'refresh'>;
  /** Plafond de lancements en vol partagé avec la to-do (#37) ; un plafond propre à l'application par défaut. */
  gate?: LaunchGate;
  /** Horloge des entrées de santé tirées des runs (orphelins 24 h, connecteurs) ; `Date.now` par défaut (règle #32). */
  now?: () => number;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
/** Commande de réparation quand claude est introuvable : dans le message (CLI, journaux) et à part (`fix`) pour le dashboard. */
const CLAUDE_FIX = 'npm install -g @anthropic-ai/claude-code';
/** Code système d'une erreur (EBUSY, EPERM…), sinon « contenu invalide » : jamais son message, qui cite un chemin absolu. */
const systemCode = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code ?? 'contenu invalide';
/** Run illisible, tel que le navigateur le voit : l'id du run et le code, jamais le chemin du meta.json (revue M3). */
const unreadableRun = (id: string, error: unknown) => `run illisible : ${id} (${systemCode(error)})`;
const isApi = (requestPath: string) => requestPath === '/api' || requestPath.startsWith('/api/');

/** Ce qu'une requête voit du registre courant. */
export type RegistryView = Pick<LiveSnapshot, 'version' | 'errors' | 'errorsTruncated' | 'undeclared' | 'driftIncomplete'> & {
  registry: Pick<Registry, 'actions' | 'journeys'>;
  root?: string;
};

/** Registre figé (tests, ancien appelant) vu comme un registre courant sans erreur. */
export function staticRegistry(registry: Pick<Registry, 'actions' | 'journeys'>): () => RegistryView {
  const view: RegistryView = { registry, version: 1, errors: [], errorsTruncated: 0, undeclared: [], driftIncomplete: false };
  return () => view;
}

/**
 * Chemin envoyé au dashboard : relatif au dossier du registre, séparé par `/` (ex. `../AgentPO/.agenticos/actions.yaml`).
 * Aucun chemin absolu ne sort par l'API des actions (liste blanche de 02-04) ; un fichier sur un autre volume garde
 * seulement son nom.
 */
function displayPath(root: string | undefined, file: string): string {
  if (!root) return path.basename(file);
  const relative = path.relative(root, file);
  return (path.isAbsolute(relative) || relative === '' ? path.basename(file) : relative).replace(/\\/g, '/');
}

/**
 * Chemins absolus cités dans un message (« manifeste introuvable : C:\…\x.yaml », « déclaré en C:\…:12 ; … ») : chacun,
 * jusqu'au premier séparateur de message, devient relatif au registre.
 */
const ABSOLUTE_IN_MESSAGE = /(?:[A-Za-z]:[\\/]|\\\\)[^;\n]*?(?=(?: : | \(| ;|:\d| s'inclut|$))/g;
function displayMessage(root: string | undefined, message: string): string {
  return message.replace(ABSOLUTE_IN_MESSAGE, (match) => displayPath(root, match));
}

/** Erreurs et consignes non déclarées, chemins (champs et messages) rendus relatifs au registre. */
function publicRegistry(view: RegistryView) {
  return {
    registryErrors: view.errors.map((issue) => ({
      ...issue, file: displayPath(view.root, issue.file), message: displayMessage(view.root, issue.message),
    })),
    registryErrorsTruncated: view.errorsTruncated,
    undeclared: view.undeclared.map((entry) => ({
      ...entry,
      file: displayPath(view.root, entry.file),
      dir: displayPath(view.root, entry.dir),
      ...(entry.action && { action: { ...entry.action, file: displayPath(view.root, entry.action.file) } }),
    })),
    driftIncomplete: view.driftIncomplete,
  };
}

function acceptableId(id: string): boolean {
  return id.length > 0 && id.length <= MAX_ID_LENGTH && !CONTROL_CHARS.test(id) && !id.includes('..');
}

/**
 * Sert un fichier par flux, jamais lu en entier en mémoire. Un HEAD n'ouvre aucun flux : le corps serait jeté, et un flux
 * jamais lu garderait son descripteur ouvert. `open` crée le flux au moment de la réponse (injectable en test).
 */
export function streamFile(c: Context, file: string, headers: Record<string, string>, open: (file: string) => Readable = (target) => createReadStream(target)) {
  if (c.req.method === 'HEAD') return c.body(null, 200, headers);
  const nodeStream = open(file);
  // Requête annulée : le flux Node est détruit (sinon le descripteur reste ouvert tant que personne ne lit).
  c.req.raw.signal.addEventListener('abort', () => nodeStream.destroy(), { once: true });
  const body = Readable.toWeb(nodeStream) as unknown as ReadableStream;
  return c.body(body, 200, headers);
}

export function createApp(options: AppOptions): Hono {
  const { index, distDir, getPort } = options;
  const events = () => options.events?.() ?? null;
  const readRegistry: () => RegistryView = typeof options.registry === 'function'
    ? options.registry
    : staticRegistry(options.registry ?? { actions: [] });
  /** Une lecture du registre par requête : toutes les routes d'une même requête voient le même instantané. */
  const views = new WeakMap<Request, RegistryView>();
  const viewOf = (c: Context): RegistryView => {
    let view = views.get(c.req.raw);
    if (!view) views.set(c.req.raw, (view = readRegistry()));
    return view;
  };
  /** Libellés des actions, mémorisés par version du registre. */
  let labelsMemo: { version: number; map: Map<string, string> } | null = null;
  const labelsOf = (view: RegistryView): Map<string, string> => {
    if (labelsMemo?.version !== view.version) {
      labelsMemo = { version: view.version, map: new Map(view.registry.actions.map((action) => [action.id, action.label])) };
    }
    return labelsMemo.map;
  };
  const app = new Hono();

  // En-têtes de sécurité (AC-9), posés sur toute réponse, refus de la garde compris. Aucun en-tête CORS.
  app.use('*', async (c, next) => {
    await next();
    const headers = c.res.headers;
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    if (isApi(c.req.path)) headers.set('Cache-Control', 'no-store');
    if ((headers.get('Content-Type') ?? '').toLowerCase().startsWith('text/html')) {
      headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
      if (!isApi(c.req.path)) headers.set('Cache-Control', 'no-cache');
    }
  });
  app.use('*', createGuard(getPort));

  /** Lancements en vol (CLI pas encore sorti) : plafond de 4, au-delà 429. Le doublon, lui, est jugé par le CLI. */
  const gate = options.gate ?? new LaunchGate();
  /** Runs lancés mais pas encore vus par l'index au moment du 202 : signalés dans health jusqu'à leur ingestion. */
  const launchErrors = gate.errors;

  /** Runs de l'index triés par début décroissant : source unique de /api/runs, /api/inbox et de la recherche. */
  const candidates = (): SearchCandidate[] => index.list()
    .map((entry): SearchCandidate => ({
      summary: runSummary(entry),
      source: isFinal(entry.meta.status) ? { id: entry.folder, file: runPath(entry.folder, 'report.md') } : null,
    }))
    .sort((a, b) => byStartDesc(a.summary, b.summary));
  options.search.setProvider(candidates);

  // Recherche de claude mise en cache quelques secondes (route appelée souvent) : une réparation se voit sans redémarrage.
  const findClaudeNow = options.claude?.find ?? (() => findClaude());
  const claudeTtl = options.claude?.ttlMs ?? 5000;
  const clock = options.claude?.now ?? Date.now;
  let claudeCache: { at: number; lookup: ClaudeLookup } | null = null;
  const claudeLookup = (): { at: number; lookup: ClaudeLookup } => {
    const now = clock();
    if (!claudeCache || now - claudeCache.at >= claudeTtl) claudeCache = { at: now, lookup: findClaudeNow() };
    return claudeCache;
  };
  // Répliques d'iZy : le client les relit à chaque événement SSE `persona` (rechargement à chaud, ADR-0008).
  app.get('/api/persona', (c) => (options.persona ? c.json(options.persona.payload()) : c.json({ error: 'persona indisponible' }, 404)));

  const healthNow = options.now ?? Date.now;
  /** report.md du dernier run de la sonde des connecteurs, relu seulement s'il change. */
  const connectorReports = new Map<string, { key: string; text: string | null }>();
  /** Entrées tirées des runs : orphelins non lus de moins de 24 h, puis connecteurs en panne d'après le dernier CR. */
  /** `autonomie.json` illisible (ADR-0047) : rien d'automatique, et la santé le dit. Relu à chaque sondage (quelques Ko). */
  const autonomyHealth = (): HealthEntry[] => {
    const read = readAutonomy();
    const at = new Date().toISOString();
    if (read.state === 'invalid') {
      return [{ id: 'autonomie', message: `autonomie.json illisible : rien d’automatique (${read.error}). Corriger ou retirer le fichier.`, at }];
    }
    // Entrée mal formée : l'action retombe à « après 5 » et la commande refuse d'écrire tant qu'elle reste.
    return read.warnings.map((warning, n) => ({ id: `autonomie:${n}`, message: `${warning}. Corriger le fichier.`, at, level: 'warning' as const }));
  };
  const readCloud = cloudFileReader();
  const readPack = packInfoReader();
  /** État du rapatriement pour l'Historique (ADR-0056) : `{ cloud }`, ou rien quand le déport est coupé. */
  const cloudRetrievalOf = (view: RegistryView) => {
    const cloud = retrievalView(view.registry.actions, index.list(), currentConfig().values.cloudDropPage);
    return cloud === null ? {} : { cloud };
  };
  const runHealth = (view: RegistryView): HealthEntry[] => {
    const now = healthNow();
    const runs = index.list();
    const labels = labelsOf(view);
    const entries = orphanHealthErrors(runs, (actionId) => labels.get(actionId), now);
    if (options.connectors && (options.connectors.enabled?.() ?? true)) {
      try {
        entries.push(...options.connectors.healthErrors(latestFinalRun(runs, options.connectors.actionId, connectorReports), now));
      } catch (error) {
        // Un CR inattendu ne fait jamais tomber /api/health : la panne de l'analyse se signale elle-même.
        entries.push({ id: 'connecteurs', message: `analyse du dernier passage de la sonde des connecteurs impossible : ${messageOf(error)}`, at: new Date(now).toISOString() });
      }
    }
    // Runs cloud (ADR-0056) : rapatriement en retard, routine absente ou désactivée.
    entries.push(...cloudHealth(view.registry.actions, runs, now, currentConfig().values.cloudDropPage, readCloud));
    return entries;
  };

  app.get('/api/health', (c) => {
    const { at: claudeAt, lookup: claude } = claudeLookup();
    const view = viewOf(c);
    const { indexed } = options.search.reconcile(candidates());
    const hub = events();
    // Un run lancé finit par être vu (watcher, tick) : son erreur de lancement n'a alors plus lieu d'être.
    for (const id of [...launchErrors.keys()]) if (index.get(id.slice('launch:'.length))) launchErrors.delete(id);
    const errors = [
      ...index.errors(),
      ...[...launchErrors].map(([id, error]) => ({ id, ...error })),
      ...options.marks.errors(),
      ...options.search.errors(),
      ...(hub?.errors() ?? []),
      ...(claude.path === null
        ? [{ id: 'claude', message: `claude introuvable (cherché : ${describeRoutes(claude.tried)}). Pour réparer : ${CLAUDE_FIX}`, fix: CLAUDE_FIX, at: new Date(claudeAt).toISOString() }]
        : []),
      // claude introuvable : l'erreur `claude` suffit, un résultat de sonde en cache serait périmé.
      ...(claude.path !== null ? options.login?.healthErrors() ?? [] : []),
      ...runHealth(view),
      ...(options.persona?.healthErrors() ?? []),
      ...(options.schedule?.healthErrors() ?? []),
      ...(options.config?.healthErrors() ?? []),
      ...autonomyHealth(),
    ];
    return c.json({
      epoch: index.epoch,
      runs: index.list().length,
      errors,
      // Jamais de chemin absolu : seulement la voie par laquelle claude a été trouvé.
      claude: { found: claude.path !== null, via: claude.via },
      search: indexed,
      startedAt: index.startedAt,
      events: hub?.stats() ?? { clients: 0, readers: 0, slowDisconnects: 0 },
      // Erreurs de manifeste : hors du tableau errors (une erreur de manifeste n'est pas une panne du serveur).
      registryErrors: publicRegistry(view).registryErrors,
      registryErrorsTruncated: view.errorsTruncated,
    });
  });

  /**
   * Flux SSE unique par onglet (AC-3). Un EventSource de même origine n'envoie pas d'Origin ; un Origin présent et
   * étranger est refusé ici (la garde laisse passer les GET). `watch` : ids séparés par des virgules, pré-filtrés,
   * puis résolus par l'index dans le hub.
   */
  app.get('/api/events', (c) => {
    const hub = events();
    if (!hub) return c.json({ error: 'flux indisponible' }, 503);
    const origin = c.req.header('origin');
    if (origin !== undefined) {
      const port = getPort();
      const allowed = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
      if (!allowed.includes(origin.toLowerCase())) return c.text('origine refusée', 403);
    }
    if (!hub.hasRoom()) return c.json({ error: 'trop de flux ouverts' }, 503);
    const watch = (c.req.query('watch') ?? '')
      .split(',')
      .filter((id) => id !== '')
      .slice(0, MAX_WATCH)
      .filter((id) => acceptableId(id));
    const lastEventId = c.req.header('last-event-id') ?? null;
    const outgoing = (c.env as Partial<HttpBindings> | undefined)?.outgoing;
    return streamSSE(c, async (stream) => {
      const sink: EventSink = {
        writeSSE: (message) => stream.writeSSE(message),
        write: (text) => stream.write(text),
        abort: () => stream.abort(),
        close: () => stream.close(),
        destroy: () => outgoing?.destroy(),
      };
      const client = hub.connect(sink, { watch, lastEventId });
      stream.onAbort(() => hub.disconnect(client));
      await client.done;
    });
  });

  app.get('/api/runs', (c) => {
    const parsed = parseRunQuery(new URL(c.req.url));
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);
    const { limit, ...filters } = parsed.filters;
    const view = viewOf(c);
    const listed = candidates();
    const { matches, indexed } = options.search.query(filters, listed);
    // Liste déroulante : actions du registre courant et de tout l'historique, jamais réduite par les filtres.
    const actions = new Map<string, string>(labelsOf(view));
    for (const { summary } of listed) if (!actions.has(summary.actionId)) actions.set(summary.actionId, summary.label);
    // Rattachement au sujet (ADR-0034 §1) : posé sur des copies, jamais sur les résumés partagés avec la recherche.
    // Les routes d'un seul run ne posent pas ces champs.
    const snapshot = options.subjects?.current() ?? null;
    const items = matches.slice(0, limit).map((summary) => {
      const entry = index.get(summary.id);
      const fields = entry ? subjectFieldsOf(entry.meta, snapshot) : { subjectId: null, subjectInferred: false };
      return { ...summary, ...fields };
    });
    return c.json({
      items,
      total: matches.length,
      overall: listed.length,
      indexed,
      actions: [...actions].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, 'fr')),
      subjects: subjectRefsOf(snapshot),
      // Bouton « Rapatrier » de l'Historique (ADR-0056) : absent quand le déport cloud est coupé.
      ...cloudRetrievalOf(view),
    });
  });

  /** Type MIME JSON seul (paramètres après `;` ignorés) : `application/jsonp` ou `application/json-seq` ne passent pas. */
  const requireJson = async (c: Context, next: () => Promise<void>) => {
    const type = (c.req.header('content-type') ?? '').split(';', 1)[0]!.trim().toLowerCase();
    if (type !== 'application/json') return c.json({ error: 'corps attendu en application/json' }, 415);
    await next();
  };

  type Prepared = { ok: true; request: RunLaunchRequest } | { ok: false; status: 400 | 404 | 409 | 413 | 422 | 503; error: string; code?: string };

  /** Instantané des sujets, ou null sans index (routes en 503). */
  const subjectsNow = (): SubjectSnapshot | null => options.subjects?.current() ?? null;

  /** Sujet d'un lancement (ADR-0029) : motif déjà vérifié ; présent, lisible et actif. Le CLI refait le contrôle et fait foi. */
  const checkSubject = (subjectId: string): { ok: true } | { ok: false; status: 404 | 409 | 422 | 503; error: string } => {
    const snapshot = subjectsNow();
    if (!snapshot) return { ok: false, status: 503, error: 'sujets indisponibles' };
    if (snapshot.invalidById.has(subjectId)) return { ok: false, status: 422, error: 'sujet illisible' };
    const subject = snapshot.byId.get(subjectId);
    if (!subject) return { ok: false, status: 404, error: 'sujet introuvable' };
    if (subject.status === 'clos') return { ok: false, status: 409, error: 'sujet clos' };
    return { ok: true };
  };

  /**
   * Validation partagée par POST /api/runs et Rejouer, avant tout spawn : action du registre du serveur, cloud-trigger
   * refusé, noms réservés (CLI_FLAG_NAMES) et clés de prototype, paramètres déclarés, même résolution que le CLI,
   * longueur de la ligne de commande Windows. Le registre transmis au CLI est toujours celui du serveur.
   */
  const prepareLaunch = (
    view: RegistryView, actionId: string, entries: [string, string][], replayOf?: string, subjectId?: string, model?: ModelChoice, pieces?: string[],
  ): Prepared => {
    // L'action se résout dans le registre courant du serveur ; un 404 n'est jamais déduit du texte du CLI.
    const action = view.registry.actions.find((candidate) => candidate.id === actionId);
    if (!action) return { ok: false, status: 404, error: 'action inconnue' };
    if (action.runner === 'cloud-trigger') return { ok: false, status: 422, error: 'cette action se lit, elle ne se lance pas' };
    // Action à paramètre `questions` : réservée à « Envoyer à… » (ADR-0031).
    if (declaresQuestions(action)) return { ok: false, status: 409, error: 'cette action ne se lance que par « Envoyer à… »', code: 'questions-only' };
    if (model !== undefined && action.runner !== 'claude') return { ok: false, status: 400, error: 'modèle : action claude seulement' };
    // Pièces choisies (ADR-0045) : seulement pour une action qui déclare `contexte_sujet`, et avec un sujet.
    if (pieces !== undefined && pieces.length > 0) {
      if (action.runner !== 'claude' || action.subjectContext !== true) return { ok: false, status: 400, error: 'pieces : cette action ne déclare pas contexte_sujet', code: 'pieces' };
      if (subjectId === undefined) return { ok: false, status: 400, error: 'pieces : un sujet est nécessaire (subjectId)', code: 'pieces' };
    }

    const declared = new Map(action.params.map((param) => [param.name, param]));
    const names = entries.map(([name]) => name);
    const reserved = names.filter((name) => RESERVED_PARAMS.has(name) || PROTOTYPE_KEYS.has(name));
    if (reserved.length > 0) return { ok: false, status: 400, error: `nom réservé par le CLI : ${quoteNames(reserved)}` };
    const unknown = names.filter((name) => !declared.has(name));
    if (unknown.length > 0) {
      const expected = action.params.map((param) => `--${param.name}`).join(', ') || 'aucun';
      return { ok: false, status: 400, error: `paramètre inconnu pour ${action.id} : ${quoteNames(unknown)} (attendus : ${expected})` };
    }

    // Objet sans prototype : seuls les noms déclarés y figurent, aucun ne peut toucher Object.prototype.
    const params: ParamValues = Object.assign(Object.create(null) as ParamValues, Object.fromEntries(entries));
    // Même résolution que le CLI, qui tourne avec cwd = racine d'AgenticOS : un paramètre refusé l'est avant tout
    // spawn (400). Le CLI résout lui-même les valeurs transmises.
    const resolved = resolveParams(action, params, AGENTICOS_ROOT);
    if ('error' in resolved) return { ok: false, status: 400, error: resolved.error };

    if (subjectId !== undefined) {
      const subject = checkSubject(subjectId);
      if (!subject.ok) return subject;
    }

    if (!options.launch || !options.registryFile) return { ok: false, status: 503, error: 'lancement indisponible sur ce serveur' };
    const request: RunLaunchRequest = {
      actionId: action.id, params: { ...params }, registryFile: options.registryFile, ...(replayOf !== undefined && { replayOf }),
      ...(subjectId !== undefined && { subjectId }), ...(model !== undefined && { model }),
      ...(pieces !== undefined && pieces.length > 0 && { pieces }),
    };
    if (commandLineLength([process.execPath, ...cliArgs(request)]) > MAX_COMMAND_LINE) {
      return { ok: false, status: 413, error: 'paramètres trop longs pour la ligne de commande Windows (30 000 caractères au plus)' };
    }
    return { ok: true, request };
  };

  /**
   * Lancement par le CLI (ADR-0002) : plafond de 4 lancements en vol (429), sortie du CLI traduite en réponse, run
   * attendu dans l'index avant le 202. Le serveur n'écrit rien dans runs/.
   */
  const launchOutcome = async (c: Context, request: LaunchRequest): Promise<{ ok: true; id: string } | { ok: false; response: Response }> => {
    if (!options.launch) return { ok: false, response: c.json({ error: 'lancement indisponible sur ce serveur' }, 503) };
    const gated = await gate.launch(options.launch, request, index);
    if (gated.busy) return { ok: false, response: c.json({ error: 'trop de lancements en cours, réessayer dans un instant' }, 429) };
    const result = gated.result;
    if (!result.ok) {
      return {
        ok: false,
        response: c.json({
          error: result.error,
          ...(result.runId !== undefined && { runId: result.runId }),
          ...(result.code !== undefined && { code: result.code }),
          ...(result.reason !== undefined && { reason: result.reason }),
        }, result.status),
      };
    }
    return { ok: true, id: result.id };
  };

  const executeLaunch = async (c: Context, request: LaunchRequest) => {
    const outcome = await launchOutcome(c, request);
    return outcome.ok ? c.json({ id: outcome.id }, 202) : outcome.response;
  };

  /**
   * Lancement d'une action (03-01) : validation complète avant tout spawn, puis `agenticos run … --detach` par le
   * CLI (ADR-0002) ; le serveur n'écrit rien dans runs/. L'anti-doublon est celui du CLI, sous le verrou de la file
   * (ADR-0011) : son code 4 devient 409 { error, runId } ; le serveur n'a plus de pré-contrôle.
   */
  app.post(
    '/api/runs',
    requireJson,
    bodyLimit({ maxSize: MAX_LAUNCH_BODY, onError: (c) => c.json({ error: 'corps trop long (64 Ko au plus)' }, 413) }),
    async (c) => {
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseLaunchBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error, ...(parsed.code !== undefined && { code: parsed.code }) }, 400);
      const view = viewOf(c);
      // Rôle proposition-notion : titre et clé Jira viennent de sujet.yaml, jamais d'un formulaire ; le lancement passe par la page du sujet.
      const requested = view.registry.actions.find((action) => action.id === parsed.actionId);
      if (requested && requested.runner === 'claude' && requested.provides === PROPOSAL_ROLE) {
        return c.json({ error: 'cette action se lance depuis la page d’un sujet (« Proposer dans Notion »)', code: 'subject-only' }, 400);
      }
      const prepared = prepareLaunch(view, parsed.actionId, parsed.params, undefined, parsed.subjectId, parsed.model, parsed.pieces);
      if (!prepared.ok) return c.json({ error: prepared.error, ...(prepared.code !== undefined && { code: prepared.code }) }, prepared.status);
      return executeLaunch(c, prepared.request);
    },
  );

  /** Rattachement d'un run (ADR-0029) ; null sans index de sujets. */
  const attachmentFor = (meta: IndexedRun['meta'], snapshot: SubjectSnapshot | null) => (snapshot ? attachmentOf(meta, snapshot) : null);

  const jiraBase = () => options.jiraBrowseUrl ?? null;
  const unavailable = (c: Context) => c.json({ error: 'sujets indisponibles' }, 503);

  /** Tri de la liste : actifs d'abord, puis création décroissante (date illisible en dernier), puis id. */
  const subjectOrder = (a: { status: string; createdAt: string | null; id: string }, b: { status: string; createdAt: string | null; id: string }) => {
    if (a.status !== b.status) return a.status === 'actif' ? -1 : 1;
    const time = (value: string | null) => (value === null ? Number.NEGATIVE_INFINITY : Date.parse(value) || 0);
    return time(b.createdAt) - time(a.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  };

  /** Runs de l'index rattachés à chaque sujet (explicites et déduits) : id du sujet → résumés + mode. */
  const attachedRuns = (snapshot: SubjectSnapshot): Map<string, { summary: RunSummary; mode: 'explicite' | 'deduit' }[]> => {
    const byId = new Map<string, { summary: RunSummary; mode: 'explicite' | 'deduit' }[]>();
    for (const entry of index.list()) {
      const attachment = attachmentOf(entry.meta, snapshot);
      if (!attachment || attachment.kind === 'ambigu') continue;
      const mode = attachment.kind === 'explicite' ? 'explicite' : 'deduit';
      const list = byId.get(attachment.id);
      const item = { summary: runSummary(entry), mode } as const;
      if (list) list.push(item);
      else byId.set(attachment.id, [item]);
    }
    return byId;
  };

  // --- To-do Notion (#37, ADR-0030) : lecture du cache, lecture par le launcher, création de sujet par le CLI ---------
  app.get('/api/todo', (c) => c.json(options.todo ? options.todo.view() : { available: false }));

  app.post('/api/todo/refresh', async (c) => {
    if (!options.todo) return c.json({ error: 'aucune action ne fournit la to-do' }, 404);
    const reply = await options.todo.refresh();
    return c.json(reply.body, reply.status);
  });

  // --- Agenda et attentes (#48, ADR-0055) : lecture du cache revalidé, lecture par le launcher ; aucun corps lu. ------
  app.get('/api/agenda', (c) => c.json(options.agenda ? options.agenda.view() : { available: false }));
  app.post('/api/agenda/refresh', async (c) => {
    if (!options.agenda) return c.json({ error: 'aucune action ne fournit l’agenda' }, 404);
    const reply = await options.agenda.refresh();
    return c.json(reply.body, reply.status);
  });
  app.get('/api/attentes', (c) => c.json(options.attentes ? options.attentes.view() : { available: false }));
  app.post('/api/attentes/refresh', async (c) => {
    if (!options.attentes) return c.json({ error: 'aucune action ne fournit les attentes' }, 404);
    const reply = await options.attentes.refresh();
    return c.json(reply.body, reply.status);
  });

  // Corps : { url, journeyId? }. Seule l'URL désigne l'item ; titre, lien Notion et clé Jira viennent du cache du serveur.
  app.post(
    '/api/todo/follow',
    requireJson,
    bodyLimit({ maxSize: MAX_TODO_FOLLOW_BODY, onError: (c) => c.json({ error: 'corps trop long (8 Ko au plus)' }, 413) }),
    async (c) => {
      if (!options.todo) return c.json({ error: 'aucune action ne fournit la to-do' }, 404);
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const body = read.value as Record<string, unknown> | null;
      if (typeof body !== 'object' || body === null || Array.isArray(body)) return c.json({ error: 'corps JSON attendu : { url, journeyId? }' }, 400);
      const unknown = Object.keys(body).filter((key) => key !== 'url' && key !== 'journeyId');
      if (unknown.length > 0) return c.json({ error: `champ inconnu : ${unknown.slice(0, 3).join(', ').slice(0, 80)}` }, 400);
      const { url, journeyId } = body;
      if (typeof url !== 'string' || url === '' || url.length > 2000) return c.json({ error: 'url attendue (texte, 2 000 caractères au plus)' }, 400);
      if (journeyId !== undefined && (typeof journeyId !== 'string' || !SUBJECT_ID_PATTERN.test(journeyId))) return c.json({ error: 'journeyId invalide' }, 400);
      const reply = await options.todo.follow(url, journeyId);
      return c.json(reply.body, reply.status);
    },
  );

  const timeMs = (value: string): number => {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
  };

  /**
   * Envois (ADR-0031) dont la racine est un run rattaché au sujet : cibles liées à leur origine par l'index, empreinte
   * encore collée (`originSends` écarte les autres). Une chaîne vide (aucun run lisible) ne donne que sa racine.
   */
  const sendsOfSubject = (attached: { summary: RunSummary }[]): TimelineSend[] => {
    const perOrigin = new Map<string, ReturnType<typeof originSends>['sends']>();
    const result: TimelineSend[] = [];
    for (const { summary } of attached) {
      if (summary.parentRunId) continue;
      const root = index.get(summary.id);
      const originId = root ? sendOriginOf(root.meta) : null;
      const origin = originId === null ? undefined : index.get(originId);
      if (!root || !origin) continue;
      let sends = perOrigin.get(origin.folder);
      if (sends === undefined) {
        sends = originSends(origin, sendIndex).sends;
        perOrigin.set(origin.folder, sends);
      }
      const send = sends.find((candidate) => candidate.rootId === root.folder);
      if (!send) continue;
      let latest = send.chain[0];
      for (const run of send.chain) if (latest === undefined || timeMs(run.createdAt) >= timeMs(latest.createdAt)) latest = run;
      result.push({
        rootId: send.rootId, originRunId: origin.folder, actionId: root.meta.actionId, createdAt: send.createdAt,
        latestRunId: latest?.id ?? send.rootId, latestCreatedAt: latest?.createdAt ?? send.createdAt, latestEndedAt: latest?.finishedAt ?? null,
        state: sendStateOf(send),
      });
    }
    return result;
  };

  /**
   * Frise d'un sujet (ADR-0032) : un seul calcul, `subjectTimeline`, pour la page du sujet et les tuiles de l'accueil.
   * Runs rattachés triés du plus récent au plus ancien par `createdAt` (le premier l'emporte à date égale) ; marques
   * relues d'etapes.json ; un fichier illisible n'est jamais une erreur de la route : aucune marque, un avertissement.
   */
  const timelineOf = (subject: Subject, journey: Journey, view: RegistryView, snapshot: SubjectSnapshot, attached: { summary: RunSummary }[]): Timeline => {
    const ordered = [...attached].sort((a, b) => {
      const left = timeMs(a.summary.createdAt);
      const right = timeMs(b.summary.createdAt);
      return left < right ? 1 : left > right ? -1 : 0;
    });
    const runs: TimelineRun[] = ordered.map(({ summary }) => ({
      id: summary.id, actionId: summary.actionId, status: summary.status, createdAt: summary.createdAt, endedAt: summary.endedAt,
      queued: summary.queued ?? false, refused: summary.status === 'A_VALIDER' && summary.decision?.outcome === 'refused',
      questionsCount: summary.questionsCount ?? 0,
    }));
    const marks = snapshot.marksOf(subject.id);
    return subjectTimeline({
      journey, actions: view.registry.actions,
      subject: { title: subject.title, jira: subject.jira, status: subject.status },
      runs, sends: sendsOfSubject(ordered),
      marks: marks.ok ? marks.marks : {},
      marksWarnings: marks.ok ? marks.warnings : [`etapes.json ignoré : ${marks.error}`],
    });
  };

  /**
   * Documents d'un sujet (ADR-0033) : liens de `sujet.yaml` et fichiers produits par les runs rattachés (`attached`, ordre
   * de l'index), rangés par étape de la frise. Lecture seule : la sonde revalide chaque chemin de `meta.outputs` contre
   * le `cwd` de l'action du registre (`resolveRunOutput`) et ne lève jamais.
   */
  const documentsOf = (subject: Subject, timeline: Timeline | null, view: RegistryView, attached: { summary: RunSummary }[], subjectsRoot: string): SubjectDocuments => {
    try {
      const actions = view.registry.actions;
      const steps: DocumentStep[] = (timeline?.steps ?? []).map((step) => {
        const actionId = step.action?.id ?? null;
        const declared = actionId === null ? undefined : actions.find((candidate) => candidate.id === actionId);
        return { id: step.id, label: step.label, actionId, declaresOutputs: (declared?.outputs.length ?? 0) > 0 };
      });
      const runs: DocumentRun[] = attached.map(({ summary }) => {
        let outputs: unknown[] | null = null;
        try {
          const found: unknown = index.get(summary.id)?.meta.outputs;
          if (Array.isArray(found)) outputs = found.slice(0, MAX_RUN_OUTPUTS);
        } catch {
          outputs = null;
        }
        return { id: summary.id, actionId: summary.actionId, status: summary.status, createdAt: summary.createdAt, outputs };
      });
      const refused = (reason: DocumentAccess['reason']): DocumentProbeResult => ({ access: { preview: false, open: false, reveal: false, reason }, folder: null });
      // Un realpath par `cwd` distinct et par requête (mémo local) : 300 têtes sous le même `cwd` ne le résolvent qu'une fois.
      const realRootOf = realRootCache(options.documentsFs);
      const probe = (head: { runId: string; n: number }): DocumentProbeResult => {
        const entry = index.get(head.runId);
        if (!entry) return refused('unknown');
        const resolved = resolveRunOutput(entry.meta, String(head.n), registryActionOf(view, entry.meta), options.documentsFs, realRootOf);
        if (!resolved.ok) return refused(resolved.reason);
        const preview = (PREVIEW_EXTENSIONS as readonly string[]).includes(path.extname(resolved.file).toLowerCase());
        // `.html` d'un run : visible et révélable, jamais ouvert dans l'application (une page piégée peut charger une ressource distante).
        return { access: { preview, open: !isOpenBlockedOutput(resolved.file), reveal: true, reason: null }, folder: resolved.folder };
      };
      // Pièces jointes (ADR-0044) : lecture de `pj/` (lstat par entrée), accès par nom revalidé sous `pj/`. Jamais d'exception.
      // Une seule lecture de pj/ pour toute la fiche : les noms listés servent de référence à chaque sonde.
      const listing = listAttachments(subject.id, subjectsRoot);
      const listed: ReadonlySet<string> = new Set(listing.files.map((file) => file.name));
      const pj = {
        files: listing.files, ignored: listing.ignored, invisible: listing.invisible, truncated: listing.truncated, folderExists: listing.folderExists,
        writable: subject.status === 'actif',
        probe: (name: string) => pjAccessOf(subject.id, name, subjectsRoot, options.documentsFs, listed),
      };
      return subjectDocuments({ links: subject.documents, steps, runs, probe, pj });
    } catch {
      return NO_DOCUMENTS;
    }
  };

  app.get('/api/subjects', (c) => {
    const snapshot = subjectsNow();
    if (!snapshot) return unavailable(c);
    const view = viewOf(c);
    const actionLabels = labelsOf(view);
    const journeys = view.registry.journeys ?? [];
    const runs = attachedRuns(snapshot);
    // Drapeaux d'envoi de la boîte : un seul calcul par requête, pas un par sujet (M6).
    const flags = inboxFlagsOf(index.list(), sendIndex);
    const items = snapshot.listing.subjects.map((subject) => {
      const journey = journeys.find((candidate) => candidate.id === subject.journeyId) ?? null;
      // Dernier run rattaché (explicite ou déduit), le plus récent par début.
      const sorted = [...(runs.get(subject.id) ?? [])].sort((a, b) => byStartDesc(a.summary, b.summary));
      const latest = sorted[0]?.summary;
      const timeline = journey ? timelineOf(subject, journey, view, snapshot, sorted) : null;
      // « À reprendre » (ADR-0033) : tous les runs rattachés, sans le plafond de 200 ; libellés d'action du registre.
      const resumeRuns: ResumeRun[] = sorted.map(({ summary }) => ({
        id: summary.id, actionId: summary.actionId, actionLabel: actionLabels.get(summary.actionId) ?? summary.actionId, status: summary.status,
        createdAt: summary.createdAt, childrenCount: summary.childrenCount ?? 0, questionsCount: summary.questionsCount ?? 0,
        proposalsCount: summary.proposalsCount ?? 0, decided: summary.decision != null,
      }));
      // `stepId`, `stepLabel` : l'étape qui reçoit l'action du dernier run (la première qui la porte), null sinon.
      const receiving = latest ? timeline?.steps.find((step) => step.action?.id === latest.actionId) : undefined;
      const lastRun = latest ? {
        id: latest.id, actionId: latest.actionId, status: latest.status, createdAt: latest.createdAt, startedAt: latest.startedAt,
        stepId: receiving?.id ?? null, stepLabel: receiving?.label ?? null,
      } : null;
      // `stepId` null : valeurs que le manifeste de l'action tire du sujet seul (`from_subject`, #119). L'étape du parcours
      // passe avant, paramètre par paramètre ; `declared` nomme ceux que seul le manifeste a fournis.
      const prefill: Record<string, { stepId: string | null; params: Record<string, string>; declared?: string[] }> = {};
      if (journey) {
        for (const step of journey.steps) {
          if (!step.action || Object.hasOwn(prefill, step.action)) continue;
          const found = prefillFor(journey, step.action, { title: subject.title, jira: subject.jira });
          if (found) prefill[step.action] = { stepId: found.stepId, params: { ...found.params } };
        }
      }
      for (const action of view.registry.actions) {
        if (!action.params.some((param) => param.fromSubject !== undefined)) continue;
        const own = prefill[action.id];
        const extra = Object.entries(declaredParams(action.params, subject)).filter(([name]) => !own || !Object.hasOwn(own.params, name));
        if (extra.length === 0) continue;
        prefill[action.id] = {
          stepId: own?.stepId ?? null,
          params: { ...own?.params, ...Object.fromEntries(extra) },
          declared: extra.map(([name]) => name),
        };
      }
      return {
        id: subject.id, title: subject.title, status: subject.status, journeyId: subject.journeyId,
        journey: journey ? { id: journey.id, label: journey.label } : null,
        notion: subject.notion, jira: subject.jira, createdAt: subject.createdAt,
        runs: runs.get(subject.id)?.length ?? 0, lastRun, prefill,
        // Étape suivante (calculée par la frise, ADR-0032) et CR non lus : l'accueil en tire « Ensuite » et « N CR à relire ».
        next: timeline?.next ?? null,
        currentStep: currentStepOf(timeline),
        toResume: subjectResume({ status: subject.status, runs: resumeRuns, flags, timeline }),
        unread: buildInbox(sorted.map((run) => run.summary), flags).total,
        // Pastille « Suivi · écart » de la liste (#131, ADR-0057) : `suivi.json` relu et revalidé, null sans suivi.
        followup: followupBadge(readFollowup(subject.id, snapshot.dir)),
        warnings: [...subject.warnings, ...(journey ? [] : [`parcours inconnu du registre : ${subject.journeyId}`])],
      };
    }).sort(subjectOrder);
    const issues = [
      ...snapshot.listing.issues.map((message) => ({ id: 'sujets', message })),
      ...[...snapshot.jiraIndex].filter(([, ids]) => ids.length > 1).map(([key, ids]) => ({
        id: `jira:${key}`, message: `clé ${key} portée par ${ids.length} sujets (${ids.join(', ')}) : aucun run rattaché par déduction`,
      })),
    ];
    return c.json({ items, invalid: snapshot.listing.invalid, issues, jiraBrowseUrl: jiraBase() });
  });

  // --- Sujet local et cycle Notion (#38, ADR-0037) : le CLI écrit `sujets/`, le serveur lance et relit ----------------
  const subjectService = new SubjectService({
    registry: readRegistry, index,
    launch: options.launch ?? (async () => ({ ok: false, status: 503, error: 'lancement indisponible sur ce serveur' })),
    gate, registryFile: options.registryFile ?? '',
    todoItems: () => {
      const todoView = options.todo?.view();
      return todoView && todoView.available ? todoView.items : null;
    },
    ...(options.now !== undefined && { now: options.now }),
  });
  const writable = () => Boolean(options.launch && options.registryFile && subjectsNow());
  const replyJson = (c: Context, reply: { status: number; body: Record<string, unknown> }) => c.json(reply.body, reply.status as 200);

  // Corps : { title, journeyId, jira?, documents? } ; champ inconnu refusé. Réponse 201 { id }.
  app.post(
    '/api/subjects',
    requireJson,
    bodyLimit({ maxSize: MAX_SUBJECT_CREATE_BODY, onError: (c) => c.json({ error: 'corps trop long (128 Ko au plus)' }, 413) }),
    async (c) => {
      if (!writable()) return c.json({ error: 'création indisponible sur ce serveur' }, 503);
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseCreateBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      return replyJson(c, await subjectService.create(parsed.payload));
    },
  );

  /** Sujet lisible et son dossier, ou la réponse d'erreur à rendre. */
  const subjectOr = (c: Context): { subject: Subject; dir: string } | { response: Response } => {
    const id = c.req.param('id') ?? '';
    const snapshot = subjectsNow();
    if (!snapshot) return { response: unavailable(c) };
    if (!SUBJECT_ID_PATTERN.test(id)) return { response: c.json({ error: 'sujet introuvable' }, 404) };
    const invalid = snapshot.invalidById.get(id);
    if (invalid !== undefined) return { response: c.json({ error: `sujet illisible : ${invalid}` }, 422) };
    const subject = snapshot.byId.get(id);
    if (!subject) return { response: c.json({ error: 'sujet introuvable' }, 404) };
    return { subject, dir: snapshot.dir };
  };

  /**
   * « Proposer dans Notion » : lance l'action du rôle `proposition-notion` sur ce sujet. Titre et clé Jira sont relus de
   * sujet.yaml (jamais du corps) et passent par `prepareLaunch` et `executeLaunch` comme un lancement ordinaire (validation,
   * `--sujet`, anti-doublon du CLI). Le corps n'a pas de sens ici : il est ignoré.
   */
  app.post(
    '/api/subjects/:id/notion/propose',
    requireJson,
    bodyLimit({ maxSize: MAX_PROPOSE_BODY, onError: (c) => c.json({ error: 'corps trop long (1 Ko au plus)' }, 413) }),
    async (c) => {
      if (!writable()) return c.json({ error: 'lancement indisponible sur ce serveur' }, 503);
      const found = subjectOr(c);
      if ('response' in found) return found.response;
      const { subject } = found;
      const view = viewOf(c);
      const action = proposalActionOf(view.registry.actions);
      if (action === null) return c.json({ error: 'aucune action ne fournit la proposition Notion', code: 'no-action' }, 404);
      const { notionLink } = subjectService.notionFields(subject, view.registry.actions);
      if (notionLink.kind !== 'proposable') {
        return c.json({
          error: 'ce sujet ne peut pas être proposé dans Notion dans son état actuel', code: 'wrong-state', kind: notionLink.kind,
          ...((notionLink.kind === 'en-cours' || notionLink.kind === 'a-decider') && { runId: notionLink.runId }),
        }, 409);
      }
      const unlock = subjectService.lockProposal(subject.id);
      if (unlock === null) return c.json({ error: 'une proposition est déjà en cours de lancement pour ce sujet', code: 'in-progress' }, 409);
      try {
        const key = subject.jira[0];
        const base = jiraBase();
        const entries: [string, string][] = [['titre', subject.title]];
        // `jira` n'est envoyé que si l'action le déclare : un paramètre inconnu ferait refuser le lancement.
        if (key !== undefined && action.params.some((param) => param.name === 'jira')) entries.push(['jira', base === null ? key : `${base}${key}`]);
        const prepared = prepareLaunch(view, action.id, entries, undefined, subject.id);
        if (!prepared.ok) return c.json({ error: prepared.error, ...(prepared.code !== undefined && { code: prepared.code }) }, prepared.status);
        return await executeLaunch(c, prepared.request);
      } finally {
        unlock();
      }
    },
  );

  // Corps : { url }. Réponse 200 { subjectId, notion }, sujet.yaml relu après le CLI.
  app.post(
    '/api/subjects/:id/notion/link',
    requireJson,
    bodyLimit({ maxSize: MAX_NOTION_BODY, onError: (c) => c.json({ error: 'corps trop long (8 Ko au plus)' }, 413) }),
    async (c) => {
      if (!writable()) return c.json({ error: 'rattachement indisponible sur ce serveur' }, 503);
      const found = subjectOr(c);
      if ('response' in found) return found.response;
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const body = read.value;
      if (!isPlainObject(body) || Object.keys(body).some((key) => key !== 'url')) return c.json({ error: 'corps JSON attendu : { url }' }, 400);
      if (typeof body.url !== 'string' || body.url === '' || body.url.length > 2000) return c.json({ error: 'url attendue (texte, 2 000 caractères au plus)' }, 400);
      return replyJson(c, await subjectService.link(found.subject, body.url, viewOf(c).registry.actions, found.dir));
    },
  );

  app.get('/api/subjects/:id', (c) => {
    const id = c.req.param('id');
    const snapshot = subjectsNow();
    if (!snapshot) return unavailable(c);
    if (!SUBJECT_ID_PATTERN.test(id)) return c.json({ error: 'sujet introuvable' }, 404);
    const invalid = snapshot.invalidById.get(id);
    if (invalid !== undefined) return c.json({ error: `sujet illisible : ${invalid}` }, 422);
    const subject = snapshot.byId.get(id);
    if (!subject) return c.json({ error: 'sujet introuvable' }, 404);
    const view = viewOf(c);
    const journey = (view.registry.journeys ?? []).find((candidate) => candidate.id === subject.journeyId) ?? null;
    // Ordre de l'index conservé pour les documents (départage des dates égales), copie triée pour la page.
    const inIndexOrder = attachedRuns(snapshot).get(id) ?? [];
    const attached = [...inIndexOrder].sort((a, b) => byStartDesc(a.summary, b.summary));
    const timeline = journey ? timelineOf(subject, journey, view, snapshot, attached) : null;
    return c.json({
      subject: {
        id: subject.id, title: subject.title, status: subject.status, journeyId: subject.journeyId, notion: subject.notion,
        jira: subject.jira, documents: subject.documents, createdAt: subject.createdAt, warnings: subject.warnings,
      },
      journey: journey ? { id: journey.id, label: journey.label, provider: journey.provider } : null,
      journeyMissing: journey === null,
      ...subjectService.notionFields(subject, view.registry.actions),
      timeline,
      // Collecte du contexte (ADR-0053) : pièces proposées à trancher et action du rôle `pieces` (bouton « Collecter le contexte »).
      pendingPieces: pendingPiecesOf(id, snapshot),
      collect: ((action) => (action === undefined ? null : { actionId: action.id }))(view.registry.actions.find((action) => action.runner === 'claude' && action.provides === 'pieces')),
      // Suivi post-livraison (ADR-0057) : résumé de l'encart, relu et revalidé à chaque requête ; null sans suivi.json.
      followup: followupSummary(readFollowup(id, snapshot.dir)),
      documents: documentsOf(subject, timeline, view, inIndexOrder, snapshot.dir),
      runs: attached.slice(0, MAX_SUBJECT_RUNS).map((run) => ({ ...run.summary, attachment: run.mode })),
      runsTotal: attached.length,
      jiraBrowseUrl: jiraBase(),
    });
  });

  /** Action du rôle `releves` (suivi post-livraison, ADR-0057) du registre courant, ou null. */
  const followupActionOf = (view: RegistryView) => view.registry.actions.find((action) => action.runner === 'claude' && action.provides === 'releves') ?? null;

  /**
   * Suivi post-livraison d'un sujet (#159, ADR-0057) : `suivi.json` relu et revalidé à chaque requête (fichiers = vérité),
   * livraisons triées (ouvertes par MEP décroissante, en attente, closes) avec les écarts calculés par le code de l'OS.
   * `closing` : run de l'action de suivi en cours (EN_COURS) pour ce sujet. 404 sujet inconnu, 422 sujet illisible, 503 sans index.
   */
  app.get('/api/subjects/:id/suivi', (c) => {
    const found = subjectOr(c);
    if ('response' in found) return found.response;
    const { subject, dir } = found;
    const action = followupActionOf(viewOf(c));
    const running = action === null ? undefined : index.list().find((entry) => entry.meta.actionId === action.id && entry.meta.status === 'EN_COURS' && entry.meta.subjectId === subject.id);
    const closing = running === undefined ? null : { runId: running.folder, status: running.meta.status };
    return c.json(followupResponse(subject, action === null ? null : action.id, readFollowup(subject.id, dir), closing));
  });

  /**
   * « Clore le suivi » (#159, ADR-0057) : `POST /api/subjects/:id/suivi/:version/clore`. Contrôles (sujet actif, version au
   * motif, action `releves` au registre, suivi ouvert), puis `agenticos sujet suivi clore` par le launcher (seul écrivain de la
   * demande, sous la porte des lancements) et l'action de suivi sur le sujet, comme « Collecter le contexte ». 202 { runId } ;
   * 404 sujet ou suivi inconnu, 409 sujet clos, action absente, suivi clos ou en attente, 422 sujet ou suivi.json illisible,
   * version hors motif. Le serveur n'écrit rien dans sujets/.
   */
  app.post('/api/subjects/:id/suivi/:version/clore', async (c) => {
    const version = c.req.param('version') ?? '';
    if (!options.launch || !options.registryFile) return c.json({ error: 'clôture indisponible sur ce serveur' }, 503);
    const found = subjectOr(c);
    if ('response' in found) return found.response;
    const { subject, dir } = found;
    if (!/^[0-9]{1,12}$/.test(version)) return c.json({ error: 'version invalide (1 à 12 chiffres attendus)', code: 'bad-version' }, 422);
    if (subject.status === 'clos') return c.json({ error: 'sujet clos : son suivi ne se clôt plus', code: 'closed' }, 409);
    const view = viewOf(c);
    const action = followupActionOf(view);
    if (action === null) return c.json({ error: 'aucune action du suivi (fournit: releves) au registre', code: 'no-action' }, 409);
    const read = readFollowup(subject.id, dir);
    if (!read.ok) return c.json({ error: `suivi.json illisible : ${read.error}`, code: 'unreadable' }, 422);
    const livraison = Object.hasOwn(read.livraisons, version) ? read.livraisons[version] : undefined;
    if (livraison === undefined) return c.json({ error: 'suivi introuvable', code: 'unknown-followup' }, 404);
    if (followupStateOf(livraison) !== 'ouvert') {
      return c.json({ error: livraison.bilan === null ? 'suivi en attente de périmètre : rien à clore' : 'suivi déjà clos', code: 'not-open' }, 409);
    }
    const gated = await gate.launch(options.launch, { command: 'subject-followup-close', subjectId: subject.id, versionId: version }, index);
    if (gated.busy) return c.json({ error: 'trop de lancements en cours, réessayer dans un instant' }, 429);
    if (!gated.result.ok) {
      const result = gated.result;
      return c.json({ error: result.error, ...(result.code !== undefined && { code: result.code }), ...(result.reason !== undefined && { reason: result.reason }) }, result.status);
    }
    const prepared = prepareLaunch(view, action.id, [], undefined, subject.id);
    if (!prepared.ok) return c.json({ error: prepared.error, ...(prepared.code !== undefined && { code: prepared.code }) }, prepared.status);
    const outcome = await launchOutcome(c, prepared.request);
    return outcome.ok ? c.json({ runId: outcome.id }, 202) : outcome.response;
  });

  /**
   * Marque d'étape (ADR-0032) : `POST { state }` ou `DELETE` sur `/api/subjects/:id/steps/:step/mark`. Pré-contrôles dans
   * l'ordre de l'ADR (le CLI refait les siens et fait foi), puis `sujet marquer` par le launcher, sous le plafond de
   * lancements en vol. Le serveur n'écrit rien dans sujets/ : il relit etapes.json après la sortie du CLI. `body` : null
   * pour DELETE ; sinon le corps lu, validé après les contrôles de sujet et d'étape.
   */
  const markStep = async (c: Context, body: { value: unknown } | { error: string } | null) => {
    const id = c.req.param('id') ?? '';
    const stepId = c.req.param('step') ?? '';
    const snapshot = subjectsNow();
    if (!snapshot || !options.launch || !options.registryFile) return c.json({ error: 'marquage indisponible sur ce serveur' }, 503);
    if (!SUBJECT_ID_PATTERN.test(id)) return c.json({ error: 'sujet introuvable' }, 404);
    if (!SUBJECT_ID_PATTERN.test(stepId)) return c.json({ error: 'étape inconnue du parcours', code: 'unknown-step' }, 404);
    const invalid = snapshot.invalidById.get(id);
    if (invalid !== undefined) return c.json({ error: `sujet illisible : ${invalid}` }, 422);
    const subject = snapshot.byId.get(id);
    if (!subject) return c.json({ error: 'sujet introuvable' }, 404);
    if (subject.status === 'clos') return c.json({ error: 'sujet clos : ses étapes ne se marquent plus', code: 'closed' }, 409);
    const view = viewOf(c);
    const journey = (view.registry.journeys ?? []).find((candidate) => candidate.id === subject.journeyId) ?? null;
    if (journey === null || !journey.steps.some((step) => step.id === stepId)) {
      return c.json({ error: 'étape inconnue du parcours', code: 'unknown-step' }, 404);
    }
    let state: StepMarkState | null = null;
    if (body !== null) {
      if ('error' in body) return c.json({ error: body.error }, 400);
      const value = body.value;
      if (!isPlainObject(value) || Object.keys(value).some((key) => key !== 'state') || (value.state !== 'fait' && value.state !== 'sans-objet')) {
        return c.json({ error: 'le corps doit être { "state": "fait" | "sans-objet" }' }, 400);
      }
      state = value.state;
    }
    // Une marque posée pendant un run cacherait son issue : l'étape en cours (run ou envoi) ne se marque pas.
    const attached = attachedRuns(snapshot).get(id) ?? [];
    const step = timelineOf(subject, journey, view, snapshot, attached).steps.find((candidate) => candidate.id === stepId);
    if (step?.state === 'en-cours') return c.json({ error: 'étape en cours : attendre la fin du run avant de la marquer', code: 'running' }, 409);

    // La porte n'attend pas le résultat dans l'index des runs (comme subject-new) : c'est un id de sujet.
    const gated = await gate.launch(options.launch, { command: 'subject-mark', subjectId: id, stepId, state, registryFile: options.registryFile }, index);
    if (gated.busy) return c.json({ error: 'trop de lancements en cours, réessayer dans un instant' }, 429);
    const result = gated.result;
    if (!result.ok) {
      return c.json({
        error: result.error, ...(result.code !== undefined && { code: result.code }), ...(result.reason !== undefined && { reason: result.reason }),
      }, result.status);
    }
    // etapes.json relu sur le disque, hors du cache de l'instantané.
    const read = readStepMarks(id, snapshot.dir);
    if (!read.ok) return c.json({ error: `etapes.json illisible après le marquage : ${read.error}` }, 503);
    return c.json({ id, step: stepId, mark: Object.hasOwn(read.marks, stepId) ? read.marks[stepId] : null });
  };

  app.post(
    '/api/subjects/:id/steps/:step/mark',
    requireJson,
    bodyLimit({ maxSize: MAX_MARK_BODY, onError: (c) => c.json({ error: 'corps trop long (1 Ko au plus)' }, 413) }),
    async (c) => {
      const read = await readJsonBody(c);
      return markStep(c, read.ok ? { value: read.value } : { error: read.error });
    },
  );
  app.delete('/api/subjects/:id/steps/:step/mark', (c) => markStep(c, null));

  /** Continuer est-il possible pour ce meta ? Même fonction que le CLI, registre et machine du serveur. */
  const continuability = (view: RegistryView, meta: IndexedRun['meta']): ContinuableView =>
    checkContinuable(meta, { actions: view.registry.actions, host: hostname(), configDir: claudeConfigDir() });

  /** Run de l'index relu par markOrphan (worker mort → ECHEC) avant toute décision ; null si son meta.json a disparu. */
  const settled = (entry: IndexedRun): IndexedRun['meta'] | null | Error => {
    try {
      return markOrphan(entry.folder);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      return error as Error;
    }
  };

  /**
   * Rejouer (ADR-0012) : relance l'action du registre actuel avec les valeurs du run (`meta.params`) par le chemin
   * habituel (`agenticos run … --replay-of <id> --detach`). Refus sans spawn : run non final (409), action retirée
   * (409), cloud-trigger (422). Corps ignoré.
   */
  app.post('/api/runs/:id/replay', async (c) => {
    const id = c.req.param('id') ?? '';
    const notFound = () => c.json({ error: 'run introuvable' }, 404);
    if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
    const view = viewOf(c);
    const entry = index.get(id);
    if (!entry) return notFound();
    const meta = settled(entry);
    if (meta === null) return notFound();
    if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
    if (!isFinal(meta.status)) return c.json({ error: 'run en cours' }, 409);
    // Une cible d'envoi ne se rejoue pas : le texte des questions viendrait d'ailleurs (ADR-0031).
    if (declaresQuestions(meta.action)) {
      return c.json({ error: 'rejouer impossible', code: 'not-replayable', reason: 'cette action reçoit des questions d’un autre run : renvoyer les questions depuis le run d’origine' }, 409);
    }
    const actionId = meta.actionId;
    const entries = Object.entries(meta.params);
    // Modèle choisi au lancement (ADR-0042) : relu d'un meta.json synchronisé, donc revérifié.
    const model: ModelChoice | undefined = isModelChoice(meta.modelChoice) ? meta.modelChoice : undefined;
    const action = view.registry.actions.find((candidate) => candidate.id === actionId);
    if (!action) return c.json({ error: 'action retirée du registre' }, 409);
    if (action.runner === 'cloud-trigger') return c.json({ error: 'cette action se lit, elle ne se lance pas' }, 422);
    const prepared = prepareLaunch(view, actionId, entries, id, undefined, model);
    if (!prepared.ok) return c.json({ error: prepared.error, ...(prepared.code !== undefined && { code: prepared.code }) }, prepared.status);
    return executeLaunch(c, prepared.request);
  });

  /**
   * Continuer (ADR-0012) : `agenticos continue <id> --detach --registry <registre du serveur>`, consigne sur l'entrée
   * standard du CLI, jamais en argument ni dans le journal. Précondition non remplie → 409 { error, code, reason }
   * (refus rapide ; le CLI fait foi et son code 2 devient aussi 409).
   */
  app.post(
    '/api/runs/:id/continue',
    requireJson,
    bodyLimit({ maxSize: MAX_CONTINUE_BODY, onError: (c) => c.json({ error: 'corps trop long (192 Ko au plus)' }, 413) }),
    async (c) => {
      const id = c.req.param('id') ?? '';
      const notFound = () => c.json({ error: 'run introuvable' }, 404);
      if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
      const entry = index.get(id);
      if (!entry) return notFound();
      // UTF-8 strict, comme le CLI : un corps mal encodé ne devient pas une consigne pleine de U+FFFD.
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseContinueBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);
      const meta = settled(entry);
      if (meta === null) return notFound();
      if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
      const verdict = continuability(viewOf(c), meta);
      if (!verdict.ok) return c.json({ error: 'continuation impossible', code: verdict.code, reason: verdict.reason }, 409);
      if (!options.registryFile) return c.json({ error: 'lancement indisponible sur ce serveur' }, 503);
      return executeLaunch(c, { command: 'continue', runId: entry.folder, prompt: parsed.prompt, registryFile: options.registryFile });
    },
  );

  /** État de chaque fichier produit d'un run (#98), un seul `realpath` du cwd par requête ; plafonné comme les documents d'un sujet. */
  const outputStatesOf = (entry: IndexedRun, view: RegistryView): OutputState[] => {
    const outputs: unknown = entry.meta.outputs;
    if (!Array.isArray(outputs)) return [];
    const realRootOf = realRootCache(options.documentsFs);
    const registryAction = registryActionOf(view, entry.meta);
    return outputs.map((_, n): OutputState => {
      if (n >= MAX_RUN_OUTPUTS) return 'unknown';
      const resolved = resolveRunOutput(entry.meta, String(n), registryAction, options.documentsFs, realRootOf);
      if (resolved.ok) return 'ok';
      return resolved.reason === 'not-file' ? 'absent' : resolved.reason;
    });
  };

  /** Action du registre courant d'un run (undefined si retirée). */
  const registryActionOf = (view: RegistryView, meta: IndexedRun['meta']) => view.registry.actions.find((candidate) => candidate.id === meta.actionId);

  /**
   * Autoriser et continuer (ADR-0015) : seule route qui élargit des droits, distincte de Continuer. Les propositions se
   * choisissent par numéro (`allow`) ; le CLI reçoit `continue <id> --allow 1,3 --detach`, la précision sur son entrée
   * standard. Précondition non remplie → 409 { error, code, reason } sans spawn (le CLI fait foi : son refus motivé
   * devient aussi 409, un doublon 409 { error, runId }). Le serveur n'écrit rien dans meta.json.
   */
  // Mesure de qualité (ADR-0039, D220) : chaque middleware est posé AVANT la route qu'il enveloppe et agit après elle.
  const quality = options.marks.recordQuality && options.marks.clearQuality
    ? qualityMiddlewares({
      // Appels tardifs : ce que le magasin fait au moment du geste, pas à la création de l'application.
      marks: {
        recordQuality: (id, mark) => options.marks.recordQuality?.(id, mark) ?? { ok: true, quality: mark },
        clearQuality: (id, undone) => options.marks.clearQuality?.(id, undone) ?? { ok: true, quality: null },
      },
      runOf: (id) => {
        const entry = isRunIdShape(id) ? index.get(id) : undefined;
        return entry ? { folder: entry.folder, status: entry.meta.status } : null;
      },
      proposalsOf: (id) => {
        const entry = index.get(id);
        const view = entry ? proposalsView(entry.meta, registryActionOf(readRegistry(), entry.meta)) : null;
        return view ? { fingerprint: view.fingerprint, grantable: view.items.filter((item) => item.grantable).map((item) => item.n) } : null;
      },
      questionsOf: (id) => {
        const entry = index.get(id);
        return entry ? answerableOf(entry, questionsOf(entry, entry.meta))?.items ?? null : null;
      },
      isTargetRoot: (id) => {
        const entry = index.get(id);
        return entry ? sendOriginOf(entry.meta) !== null : false;
      },
      marksOf: (id) => index.get(id)?.marks ?? null,
      now: options.now ?? Date.now,
      report: (id, message) => options.marks.reportQualityError?.(id, message),
      log: (message) => console.error(message),
    })
    : null;
  if (quality) app.use('/api/runs/:id/authorize', quality.authorize);
  app.post(
    '/api/runs/:id/authorize',
    requireJson,
    bodyLimit({ maxSize: MAX_AUTHORIZE_BODY, onError: (c) => c.json({ error: 'corps trop long (64 Ko au plus)' }, 413) }),
    async (c) => {
      const id = c.req.param('id') ?? '';
      const notFound = () => c.json({ error: 'run introuvable' }, 404);
      if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
      const entry = index.get(id);
      if (!entry) return notFound();
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseAuthorizeBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);
      const meta = settled(entry);
      if (meta === null) return notFound();
      if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
      const view = viewOf(c);
      const continuable = continuability(view, meta);
      const proposals = proposalsView(meta, registryActionOf(view, meta));
      const verdict = checkAuthorizable(meta, continuable, proposals, entry.decision ?? null, index.childrenOf?.(entry.folder) ?? []);
      if (!verdict.ok) return c.json({ error: 'autorisation impossible', code: verdict.code, reason: verdict.reason }, 409);
      // Les numéros cochés désignent ce qui était affiché : refus rapide si le meta.json a changé depuis (le CLI refait
      // la comparaison, et encore sous le verrou).
      if (proposals?.fingerprint !== parsed.expect) {
        return c.json({ error: 'autorisation impossible', code: 'proposals-changed', reason: PROPOSALS_CHANGED }, 409);
      }
      // Chaque numéro doit désigner une proposition accordable : refus rapide avant le spawn (le CLI revalide).
      for (const n of parsed.allow) {
        const item = proposals?.items.find((candidate) => candidate.n === n);
        if (!item || !item.grantable) {
          return c.json({ error: 'autorisation impossible', code: 'not-grantable', reason: `proposition ${n} : ${item ? item.blockedReason : 'inexistante'}` }, 409);
        }
      }
      if (!options.registryFile) return c.json({ error: 'lancement indisponible sur ce serveur' }, 503);
      return executeLaunch(c, {
        command: 'authorize', runId: entry.folder, allow: parsed.allow, expect: parsed.expect, note: parsed.note, registryFile: options.registryFile,
      });
    },
  );

  /** Questions servies d'un run AgenticOS (meta.json, sinon CR) : source unique des routes de réponses et du détail. */
  const questionsOf = (entry: IndexedRun, meta: IndexedRun['meta']) => questionsView(meta, index.report(entry.folder)?.body ?? null);

  /** Liens d'envoi de l'index (ADR-0031) vus par la vue ; sans eux (doubles de test), aucun envoi. */
  const sendIndex: SendIndex = {
    get: (id) => index.get(id),
    ...(index.targetsOf && { targetsOf: (id: string) => index.targetsOf!(id) }),
    ...(index.chainOf && { chainOf: (id: string) => index.chainOf!(id) }),
    ...(index.rootOf && { rootOf: (id: string) => index.rootOf!(id) }),
  };
  /** Verrou d'une origine : dernier envoi en cours ou à valider. */
  const lockOf = (entry: IndexedRun) => isLocked(originSends(entry, sendIndex).sends);
  /** Questions servies sans celles qu'un envoi validé a traitées (saisie, `validateAnswers`, consigne de réponse). */
  const answerableOf = (entry: IndexedRun, questions: QuestionsView | null): QuestionsView | null => {
    if (questions === null) return null;
    const own = readQuestions(entry.meta.questions ?? null);
    if (own === null) return questions;
    const states = questionStates(own, originSends(entry, sendIndex).sends);
    return withoutTreated(questions, states);
  };

  /**
   * Verrou en mémoire par origine (ruling 17) : `POST /api/runs/:id/send` et `POST /api/runs/:id/answer` ne se croisent pas
   * entre leur pré-contrôle et le lancement du CLI ; le second reçoit 409 `busy`. Ne protège que ce serveur : entre deux
   * processus, la limite d'ADR-0031 reste vraie. Libéré en fin de requête, quelle qu'en soit l'issue.
   */
  const busyOrigins = new Set<string>();
  const originGuard = (error: string, busyReason = 'un envoi ou une réponse de ce run est déjà en cours : réessayer dans un instant') => async (c: Context, next: () => Promise<void>) => {
    const id = c.req.param('id') ?? '';
    if (!isRunIdShape(id)) {
      await next();
      return;
    }
    if (busyOrigins.has(id)) {
      return c.json({ error, code: 'busy', reason: busyReason }, 409);
    }
    busyOrigins.add(id);
    try {
      await next();
    } finally {
      busyOrigins.delete(id);
    }
  };

  /**
   * Envoyer les questions d'un run à une action compatible (ADR-0031) : POST { target, expect } et rien d'autre. Pré-contrôles
   * rapides depuis l'index (le CLI fait foi) : questions du meta.json seulement, empreinte, verrou, classement, réponses déjà
   * parties, taille du texte ; puis `run <cible> --questions-from=<id> --expect=<empreinte> --detach` par le launcher.
   * Aucun texte de question ne passe en argument. 202 { id }.
   */
  app.post(
    '/api/runs/:id/send',
    requireJson,
    originGuard('envoi impossible'),
    bodyLimit({ maxSize: MAX_SEND_BODY, onError: (c) => c.json({ error: 'corps trop long (4 Ko au plus)' }, 413) }),
    async (c) => {
      const id = c.req.param('id') ?? '';
      const notFound = () => c.json({ error: 'run introuvable' }, 404);
      if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
      const entry = index.get(id);
      if (!entry) return notFound();
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseSendBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      const view = viewOf(c);
      const target = view.registry.actions.find((candidate) => candidate.id === parsed.target);
      if (!target || target.runner !== 'claude' || !declaresQuestions(target)) return c.json({ error: 'action cible inconnue ou sans paramètre questions' }, 404);
      const meta = settled(entry);
      if (meta === null) return notFound();
      if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
      const refuse = (code: string, reason: string, extra: Record<string, unknown> = {}) => c.json({ error: 'envoi impossible', code, reason, ...extra }, 409);
      // Étapes communes avec le CLI (src/runs/send-steps.ts), sur l'index, dans l'ordre du serveur. Les questions d'un envoi
      // viennent du meta.json, jamais du CR : un run antérieur à #29 ne s'envoie pas.
      const source = indexOriginSource(meta, {
        sends: () => originSends(entry, sendIndex).sends, decision: entry.decision ?? null, children: index.childrenOf?.(entry.folder) ?? [],
        answers: () => ({ file: loadAnswers(entry.folder), unreadable: answersUnreadable(entry.folder) }),
      });
      const refusal = firstSendRefusal(SERVER_SEND_ORDER, source, parsed.expect);
      if (refusal !== null) {
        switch (refusal.step) {
          case 'not-final': return refuse('not-final', 'le run n’est pas terminé');
          case 'no-questions':
          case 'no-exploitable': return refuse('no-question', 'aucune question exploitable à envoyer');
          case 'questions-changed': return refuse('questions-changed', QUESTIONS_CHANGED);
          case 'locked': return refuse('locked', sentReason(refusal.runId), { targetRunId: refusal.runId });
          case 'answers-unreadable': return refuse('answers-unreadable', 'reponses.json illisible : le supprimer ou le corriger avant d’envoyer');
          case 'no-open': return refuse('no-question', 'aucune question ouverte à envoyer');
          default: {
            const { code, reason } = answerRefusal(refusal);
            return refuse(code, reason);
          }
        }
      }
      const items = source.questions() as Question[];
      const fingerprint = questionsFingerprint(items);
      const file = source.draft().file;
      const ids = openQuestionIds(items, source.sends());
      const draft = file !== null && file.fingerprint === fingerprint ? file : null;
      let text: string;
      try {
        text = composeQuestionsText({
          origin: {
            id: entry.folder, actionId: meta.actionId,
            actionLabel: typeof meta.action.label === 'string' && meta.action.label !== '' ? meta.action.label : meta.actionId,
            params: paramsForSend(stringParams(meta.params), questionsParamName(meta.action), meta.questionsFrom ?? null),
          },
          questions: items, draft, ids,
        });
      } catch {
        return c.json({ error: 'consigne impossible à composer : aucun délimiteur libre pour citer les textes' }, 503);
      }
      if (Buffer.byteLength(text, 'utf8') > MAX_SEND_BYTES) {
        return c.json({ error: 'texte trop long', code: 'prompt-too-long', reason: `le texte des questions dépasse ${MAX_SEND_BYTES / 1024} Ko` }, 413);
      }
      if (!options.registryFile) return c.json({ error: 'lancement indisponible sur ce serveur' }, 503);
      return executeLaunch(c, {
        command: 'send-questions', actionId: target.id, originRunId: entry.folder, expect: parsed.expect, registryFile: options.registryFile,
      });
    },
  );

  /**
   * Brouillon des réponses (#29) : PUT { expect, answers, note } valide la saisie contre les questions servies et écrit
   * `reponses.json` (seul écrivain : le serveur, ADR-0010). 200 { draft, prompt } où `prompt` est l'aperçu de la consigne
   * (le délimiteur est tiré à nouveau à l'envoi) ; 409 `questions-changed` si l'empreinte n'est plus celle servie,
   * 409 `already-answered` si ces réponses sont déjà parties ; 400 si la saisie est refusée ; 413 `prompt-too-long` si la
   * consigne composée dépasse la borne du CLI (même contrôle à l'envoi).
   */
  app.put(
    '/api/runs/:id/answers',
    requireJson,
    bodyLimit({ maxSize: MAX_ANSWERS_BODY, onError: (c) => c.json({ error: 'corps trop long (64 Ko au plus)' }, 413) }),
    async (c) => {
      const id = c.req.param('id') ?? '';
      const notFound = () => c.json({ error: 'run introuvable' }, 404);
      if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
      const entry = index.get(id);
      if (!entry) return notFound();
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseAnswersBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);
      const meta = settled(entry);
      if (meta === null) return notFound();
      if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
      // Origine verrouillée par un envoi (ADR-0031) : la saisie est refusée, le brouillon gardé tel quel.
      const lock = lockOf(entry);
      if (lock.locked) return c.json({ error: 'réponses impossibles', code: 'sent', reason: sentReason(lock.targetRunId) }, 409);
      const questions = answerableOf(entry, questionsOf(entry, meta));
      if (!questions?.items.some((item) => item.issue === null)) {
        return c.json({ error: 'réponses impossibles', code: 'no-question', reason: 'aucune question exploitable à répondre' }, 409);
      }
      if (questions.fingerprint !== parsed.expect) {
        return c.json({ error: 'réponses impossibles', code: 'questions-changed', reason: QUESTIONS_CHANGED }, 409);
      }
      const verdict = checkAnswerable(meta, { ok: true }, questions, loadAnswers(entry.folder), index.childrenOf?.(entry.folder) ?? []);
      if (!verdict.ok && verdict.code === 'already-answered') {
        return c.json({ error: 'réponses impossibles', code: verdict.code, reason: verdict.reason }, 409);
      }
      const valid = validateAnswers(questions.items, parsed.answers);
      if (!valid.ok) return c.json({ error: valid.reason }, 400);
      let prompt: string;
      try {
        prompt = answersPrompt(questions.items, valid.answers, parsed.note);
      } catch {
        return c.json({ error: 'consigne impossible à composer : aucun délimiteur libre pour citer les textes' }, 503);
      }
      if (promptTooLong(prompt)) return c.json(PROMPT_TOO_LONG, 413);
      // Le brouillon ne garde que les questions présentes dans la saisie : `validateAnswers` complète les absentes en
      // `plus-tard`, ce qui les ferait passer pour répondues au rechargement. L'aperçu, lui, porte la carte complète.
      const submitted = parsed.answers as Record<string, unknown>;
      const touched: Record<string, Answer> = Object.create(null);
      for (const key of Object.keys(valid.answers)) if (Object.hasOwn(submitted, key)) touched[key] = valid.answers[key];
      try {
        const draft = saveDraft(entry.folder, questions.fingerprint, touched, parsed.note);
        return c.json({ draft, prompt });
      } catch (error) {
        return c.json({ error: `brouillon non écrit : ${entry.folder} (${systemCode(error)})` }, 503);
      }
    },
  );

  /**
   * Envoi des réponses (#29) : POST { expect, answers, note } contrôle Continuer et les questions (`checkAnswerable`),
   * l'empreinte, la saisie, puis lance `continue` avec la consigne que le serveur compose lui-même (aucun champ de
   * consigne dans le corps). Sur 202, `reponses.json` reçoit `sentAt` et la suite. Un doublon concurrent est refusé par
   * le CLI sous le verrou (409 { error, runId }), un envoi séquentiel par `already-answered`.
   */
  if (quality) app.use('/api/runs/:id/answer', quality.answer);
  app.post(
    '/api/runs/:id/answer',
    requireJson,
    originGuard('réponses impossibles'),
    bodyLimit({ maxSize: MAX_ANSWERS_BODY, onError: (c) => c.json({ error: 'corps trop long (64 Ko au plus)' }, 413) }),
    async (c) => {
      const id = c.req.param('id') ?? '';
      const notFound = () => c.json({ error: 'run introuvable' }, 404);
      if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
      const entry = index.get(id);
      if (!entry) return notFound();
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseAnswersBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);
      const meta = settled(entry);
      if (meta === null) return notFound();
      if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
      const questions = answerableOf(entry, questionsOf(entry, meta));
      const verdict = checkAnswerable(
        meta, continuability(viewOf(c), meta), questions, loadAnswers(entry.folder), index.childrenOf?.(entry.folder) ?? [],
        entry.decision ?? null, lockOf(entry),
      );
      if (!verdict.ok) return c.json({ error: 'réponses impossibles', code: verdict.code, reason: verdict.reason }, 409);
      if (questions === null || questions.fingerprint !== parsed.expect) {
        return c.json({ error: 'réponses impossibles', code: 'questions-changed', reason: QUESTIONS_CHANGED }, 409);
      }
      const valid = validateAnswers(questions.items, parsed.answers);
      if (!valid.ok) return c.json({ error: valid.reason }, 400);
      if (!options.registryFile) return c.json({ error: 'lancement indisponible sur ce serveur' }, 503);
      let prompt: string;
      try {
        prompt = answersPrompt(questions.items, valid.answers, parsed.note);
      } catch {
        return c.json({ error: 'consigne impossible à composer : aucun délimiteur libre pour citer les textes' }, 503);
      }
      if (promptTooLong(prompt)) return c.json(PROMPT_TOO_LONG, 413);
      const outcome = await launchOutcome(c, { command: 'continue', runId: entry.folder, prompt, registryFile: options.registryFile });
      if (!outcome.ok) return outcome.response;
      // La suite est lancée : le fichier n'en est que la trace. Une écriture qui échoue se signale, elle ne défait rien.
      const sent: AnswersFile = {
        schemaVersion: 1, fingerprint: questions.fingerprint, updatedAt: new Date().toISOString(), sentAt: null, childRunId: null,
        note: parsed.note, answers: valid.answers,
      };
      try {
        markSent(entry.folder, sent, outcome.id);
      } catch (error) {
        launchErrors.set(`answers:${entry.folder}`, {
          message: `réponses envoyées mais reponses.json non écrit : ${entry.folder} (${systemCode(error)})`, at: new Date().toISOString(),
        });
      }
      return c.json({ id: outcome.id }, 202);
    },
  );

  /** Ancêtres du run (le plus proche d'abord) : s'arrête sur un lien absent, une autre action, un cycle ou 50 pas. */
  const ancestorsOf = (entry: IndexedRun): IndexedRun[] => {
    const chain: IndexedRun[] = [];
    const seen = new Set<string>([entry.folder]);
    let parentId = entry.meta.parentRunId;
    while (parentId && chain.length < MAX_ANCESTOR_STEPS && !seen.has(parentId)) {
      const parent = index.get(parentId);
      if (!parent || parent.meta.actionId !== entry.meta.actionId) break;
      seen.add(parentId);
      chain.push(parent);
      parentId = parent.meta.parentRunId;
    }
    return chain;
  };

  /** Envoi possible, brouillon à jour et réponses héritées d'un run : lus sur disque à chaque détail. */
  const questionsExtras = (view: RegistryView, entry: IndexedRun): QuestionsExtras | undefined => {
    const questions = questionsOf(entry, entry.meta);
    if (questions === null) return undefined;
    const file = loadAnswers(entry.folder);
    const continuable = isFinal(entry.meta.status) && entry.meta.runner === 'claude' ? continuability(view, entry.meta) : null;
    return {
      answerable: continuable === null
        ? null
        : checkAnswerable(
          entry.meta, continuable, answerableOf(entry, questions), file, index.childrenOf?.(entry.folder) ?? [], entry.decision ?? null, lockOf(entry),
        ),
      draft: file !== null && file.fingerprint === questions.fingerprint ? file : null,
      inherited: inheritedAnswers(ancestorsOf(entry), loadAnswers),
    };
  };

  /**
   * Décision (ADR-0015) : POST { outcome: "refused" } pose le refus, DELETE l'annule ; marque `decision` du marks.json du
   * parent par MarksStore (jamais meta.json). Sur un A_REPONDRE, la même marque classe le run sans répondre (#29).
   * 409 si le run n'est pas décidable (ni A_VALIDER avec proposition, ni A_REPONDRE avec question exploitable) ou si une
   * suite l'a déjà autorisé. Réponse 200 { id, decision }, `decision` à null après annulation.
   */
  const decide = (c: Context, refused: boolean) => {
    const id = c.req.param('id') ?? '';
    const notFound = () => c.json({ error: 'run introuvable' }, 404);
    if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
    const entry = index.get(id);
    if (!entry) return notFound();
    const meta = settled(entry);
    if (meta === null) return notFound();
    if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
    // Racine d'une chaîne cible (ADR-0031) : « Classer » = le refus quel que soit le verdict ; l'annulation retire toute marque.
    // Une validation posée (même sur un run qui n'est pas une racine cible : meta modifié à la main) ne s'écrase pas par un refus.
    if (refused && decisionMark(entry.marks)?.outcome === 'accepted') {
      return c.json({ error: 'décision impossible', code: 'already-decided', reason: 'la révision est validée : annuler la validation d’abord' }, 409);
    }
    const isTargetRoot = sendOriginOf(meta) !== null;
    if (isTargetRoot) {
      if (refused) {
        if (entry.decision?.outcome === 'authorized') {
          return c.json({ error: 'décision impossible', code: 'already-authorized', reason: 'une suite autorisée existe déjà pour ce run' }, 409);
        }
        if ((index.chainOf?.(entry.folder) ?? [entry]).some((run) => run.meta.status === 'EN_COURS')) {
          return c.json({ error: 'décision impossible', code: 'running', reason: VALIDATION_REASONS.running }, 409);
        }
      }
    } else if (refused || decisionMark(entry.marks)?.outcome !== 'accepted') {
      // Annuler une validation (marque `accepted`) ne passe jamais par `checkDecidable` : elle ne doit pas rester collée (M3).
      const verdict = checkDecidable(meta, entry.decision ?? null, meta.status === 'A_REPONDRE' ? questionsOf(entry, meta) : null);
      if (!verdict.ok) return c.json({ error: 'décision impossible', code: verdict.code, reason: verdict.reason }, 409);
    }
    const result = options.marks.decide(entry.folder, refused);
    if (!result.ok) return c.json({ error: result.error }, 503);
    return c.json({ id: entry.folder, decision: result.decision });
  };
  /**
   * « Valider la révision » (ADR-0031) : POST { outcome: "accepted" } sur la racine d'une chaîne cible. 409 avec un code :
   * `not-a-target`, `superseded`, `running`, `failed`, `already-decided`. Marque `accepted` de marks.json par MarksStore ;
   * la décision `authorized` d'une suite n'entre pas en jeu (la marque est lue directement). 200 { id, decision }.
   */
  const accept = (c: Context) => {
    const id = c.req.param('id') ?? '';
    const notFound = () => c.json({ error: 'run introuvable' }, 404);
    if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
    const entry = index.get(id);
    if (!entry) return notFound();
    const meta = settled(entry);
    if (meta === null) return notFound();
    if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
    const root = targetRootOf(entry, sendIndex);
    const verdict = root !== null && root.folder === entry.folder ? checkValidatable(entry, sendIndex) : 'not-a-target';
    if (verdict !== true) return c.json({ error: 'validation impossible', code: verdict, reason: VALIDATION_REASONS[verdict] ?? verdict }, 409);
    const result = options.marks.accept(entry.folder);
    if (!result.ok) return c.json({ error: result.error }, 503);
    return c.json({ id: entry.folder, decision: result.decision });
  };
  if (quality) app.use('/api/runs/:id/decision', quality.decision, quality.decisionUndo);
  app.post(
    '/api/runs/:id/decision',
    requireJson,
    bodyLimit({ maxSize: MAX_DECISION_BODY, onError: (c) => c.json({ error: 'corps trop long (12 Ko au plus)' }, 413) }),
    async (c) => {
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseDecisionBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      return parsed.outcome === 'accepted' ? accept(c) : decide(c, true);
    },
  );
  app.delete('/api/runs/:id/decision', (c) => decide(c, false));

  /**
   * Marque `recette` (ADR-0038, D191, D216) : POST { outcome: "done" | "classed" } pose « Recette faite » ou « Classer »,
   * DELETE l'annule. 404 : id hors forme ou absent. 409 avec un code : `not-a-recette` (ni l'instantané du run ni
   * celui de la racine de sa chaîne, même action, ne porte `provides: recette`), `not-final` (POST seul : ni OK ni PARTIEL).
   * Écrit la seule marque `recette` de marks.json par MarksStore ; rien d'autre. 200 { id, recette }.
   */
  const recette = (c: Context, outcome: 'done' | 'classed' | null) => {
    const id = c.req.param('id') ?? '';
    const notFound = () => c.json({ error: 'run introuvable' }, 404);
    if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
    const entry = index.get(id);
    if (!entry) return notFound();
    const meta = settled(entry);
    if (meta === null) return notFound();
    if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
    if (!isRecetteRun({ ...entry, meta }, index)) {
      return c.json({ error: 'recette impossible', code: 'not-a-recette', reason: 'ce run n’est pas une recette (action sans rôle recette)' }, 409);
    }
    if (outcome !== null && meta.status !== 'OK' && meta.status !== 'PARTIEL') {
      return c.json({ error: 'recette impossible', code: 'not-final', reason: 'la recette ne se marque qu’une fois le run terminé en OK ou PARTIEL' }, 409);
    }
    const result = options.marks.recette(entry.folder, outcome);
    if (!result.ok) return c.json({ error: result.error }, 503);
    return c.json({ id: entry.folder, recette: result.recette });
  };
  if (quality) app.use('/api/runs/:id/recette', quality.recette, quality.recetteUndo);
  app.post(
    '/api/runs/:id/recette',
    requireJson,
    bodyLimit({ maxSize: MAX_RECETTE_BODY, onError: (c) => c.json({ error: 'corps trop long (1 Ko au plus)' }, 413) }),
    async (c) => {
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseRecetteBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      return recette(c, parsed.outcome);
    },
  );
  app.delete('/api/runs/:id/recette', (c) => recette(c, null));

  /**
   * Marque `brouillon` (#46, D293) : POST { outcome: "relu" | "classe" } pose « Relu » ou « Classer » sur un brouillon de
   * sonde, DELETE l'annule. Même garde et mêmes codes que la recette : 404 (id hors forme ou absent), 503 (meta.json ou
   * marks.json illisible), 409 `not-a-brouillon` (ni l'instantané du run ni celui de la racine de sa chaîne, même action,
   * ne porte `provides: brouillon`), 409 `not-final` (POST seul : ni OK ni PARTIEL). Écrit la seule marque `brouillon` de
   * marks.json par MarksStore ; aucune mesure de qualité. 200 { id, brouillon }.
   */
  const brouillon = (c: Context, outcome: 'relu' | 'classe' | null) => {
    const id = c.req.param('id') ?? '';
    const notFound = () => c.json({ error: 'run introuvable' }, 404);
    if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
    const entry = index.get(id);
    if (!entry) return notFound();
    const meta = settled(entry);
    if (meta === null) return notFound();
    if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
    if (!isBrouillonRun({ ...entry, meta }, index)) {
      return c.json({ error: 'brouillon impossible', code: 'not-a-brouillon', reason: 'ce run n’est pas un brouillon (action sans rôle brouillon)' }, 409);
    }
    if (outcome !== null && meta.status !== 'OK' && meta.status !== 'PARTIEL') {
      return c.json({ error: 'brouillon impossible', code: 'not-final', reason: 'le brouillon ne se marque qu’une fois le run terminé en OK ou PARTIEL' }, 409);
    }
    const result = options.marks.brouillon?.(entry.folder, outcome) ?? { ok: false as const, error: 'marque brouillon indisponible' };
    if (!result.ok) return c.json({ error: result.error }, 503);
    return c.json({ id: entry.folder, brouillon: result.brouillon });
  };
  app.post(
    '/api/runs/:id/brouillon',
    requireJson,
    bodyLimit({ maxSize: MAX_BROUILLON_BODY, onError: (c) => c.json({ error: 'corps trop long (1 Ko au plus)' }, 413) }),
    async (c) => {
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const parsed = parseBrouillonBody(read.value);
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      return brouillon(c, parsed.outcome);
    },
  );
  app.delete('/api/runs/:id/brouillon', (c) => brouillon(c, null));

  /**
   * Stop (ADR-0011) : le serveur n'exécute ni ne tue rien et n'écrit jamais meta.json ; il crée stop.request par
   * `requestStop`, que le worker lit pour tuer son runner et écrire ARRETE. Seul un run AgenticOS de l'index se
   * stoppe : un id inconnu → 404, aucun fichier. Un worker mort passe d'abord par markOrphan.
   */
  app.post('/api/runs/:id/stop', (c) => {
    const id = c.req.param('id') ?? '';
    const notFound = () => c.json({ error: 'run introuvable' }, 404);
    if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
    const entry = index.get(id);
    if (!entry) return notFound();
    let meta;
    try {
      meta = markOrphan(entry.folder);
    } catch (error) {
      // meta.json disparu ou illisible à l'instant : rien n'est écrit.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return notFound();
      return c.json({ error: unreadableRun(entry.folder, error) }, 503);
    }
    if (isFinal(meta.status)) {
      index.ingest?.(entry.folder);
      return c.json({ error: 'run déjà terminé', status: meta.status }, 409);
    }
    // Run d'une autre machine (runs/ synchronisé) : son worker ne tourne pas ici, aucun stop.request n'est écrit.
    if (isForeignHost(meta)) return c.json({ error: 'run d’une autre machine', host: meta.host }, 409);
    let outcome: 'created' | 'exists';
    try {
      outcome = requestStop(entry.folder, 'dashboard');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return notFound();
      return c.json({ error: `demande d’arrêt impossible : ${entry.folder} (${systemCode(error)})` }, 503);
    }
    // Rafraîchi tout de suite : `updated` part avec stopRequestedAt, sans attendre le watcher ni le tick.
    index.ingest?.(entry.folder);
    return outcome === 'created'
      ? c.json({ id: entry.folder, status: 'requested' }, 202)
      : c.json({ id: entry.folder, status: 'already', message: 'arrêt déjà demandé' }, 202);
  });

  /** Original d'une relance, ou rapatriement d'un run cloud : run de l'index ; null s'il est introuvable. */
  const replayOfRef = (replayOf: string): ChainRef | null => {
    const entry = index.get(replayOf);
    return entry ? chainRef(entry) : null;
  };

  /**
   * Chaîne d'un run pour son détail : parent (ou « run d'origine introuvable »), suites, relances, original d'une
   * relance, racine, et `continuable` pour un run final de runner claude seulement (jamais dans les listes ni le SSE).
   */
  const chainOf = (view: RegistryView, entry: IndexedRun, proposals: ProposalsView | null): ChainView => {
    const { meta } = entry;
    const children = index.childrenOf?.(entry.folder) ?? [];
    const continuable = isFinal(meta.status) && meta.runner === 'claude' ? continuability(view, meta) : null;
    const parent = meta.parentRunId ? index.get(meta.parentRunId) : undefined;
    return {
      parent: parent ? chainRef(parent) : null,
      parentMissing: Boolean(meta.parentRunId) && !parent,
      children: children.map(chainRef),
      replays: (index.replaysOf?.(entry.folder) ?? []).map(chainRef),
      replayOfRef: meta.replayOf ? replayOfRef(meta.replayOf) : null,
      rootRunId: meta.rootRunId ?? index.rootOf?.(entry.folder) ?? null,
      continuable,
      authorizable: continuable === null ? null : checkAuthorizable(meta, continuable, proposals, entry.decision ?? null, children),
    };
  };

  // Export des marques (#23) : mêmes lignes que `agenticos marks`, relues sur disque à chaque appel.
  app.get('/api/marks', (c) => {
    const filter = parseMarkFilter(c.req.query('since'), c.req.query('provider'));
    if ('error' in filter) return c.json({ error: filter.error.replace(/^--/, '') }, 400);
    return c.json({ items: exportMarks(filter) });
  });

  app.get('/api/inbox', (c) => c.json(buildInbox(
    candidates().map(({ summary }) => summary),
    inboxFlagsOf(index.list(), sendIndex),
  )));

  /**
   * File « À décider » (ADR-0038, D187) : les mêmes candidats et drapeaux que /api/inbox, classés par geste (question,
   * proposition, révision, recette, brouillon), plus ancien d'abord. Calculée à chaque lecture, rien n'est écrit : ni marque, ni
   * fichier d'un sujet. /api/inbox ne change pas (D192).
   */
  const decideQueueOf = (view: RegistryView): DecideQueue => {
    const flags = inboxFlagsOf(index.list(), sendIndex);
    const snapshot = subjectsNow();
    const journeys = view.registry.journeys ?? [];
    const items: DecideItem[] = [];
    for (const { summary } of candidates()) {
      const entry = index.get(summary.id);
      const flag = flags.get(summary.id);
      // Rattachement au sujet : calculé une fois, et seulement pour un run qui entre dans la file (ou une recette candidate).
      let attachedCache: ReturnType<typeof attachmentOf> | undefined;
      const attachedOf = () => {
        if (attachedCache === undefined) attachedCache = entry && snapshot ? attachmentOf(entry.meta, snapshot) : null;
        const found = attachedCache;
        return found && found.kind !== 'ambigu' && !('missing' in found && found.missing) ? found : null;
      };
      let recettePending = false;
      if (entry && (summary.status === 'OK' || summary.status === 'PARTIEL')) {
        const input = {
          status: summary.status, recette: isRecetteRun(entry, index), childrenCount: summary.childrenCount ?? 0,
          mark: recetteMarkOf(entry.marks.recette), createdAt: summary.createdAt, stepMarkedAt: [] as string[],
        };
        // Sans marque d'étape d'abord : seule une recette encore candidate paie la lecture des étapes du sujet.
        recettePending = isRecettePending(input);
        const attached = recettePending ? attachedOf() : null;
        if (attached && snapshot) {
          const journey = journeys.find((candidate) => candidate.id === snapshot.byId.get(attached.id)?.journeyId);
          const marks = snapshot.marksOf(attached.id);
          if (journey && marks.ok) {
            for (const step of journey.steps) {
              if (step.action === summary.actionId && marks.marks[step.id]) input.stepMarkedAt.push(marks.marks[step.id]!.at);
            }
            recettePending = isRecettePending(input);
          }
        }
      }
      // Brouillon (#46) : rôle, OK ou PARTIEL, sans suite ni marque ; sans lecture des étapes d'un sujet.
      const brouillonPending = entry !== undefined && (summary.status === 'OK' || summary.status === 'PARTIEL') && isBrouillonPending({
        status: summary.status, brouillon: isBrouillonRun(entry, index), childrenCount: summary.childrenCount ?? 0,
        mark: brouillonMarkOf(entry.marks.brouillon),
      });
      // Pièces à trancher (ADR-0053) : seulement un run `fournit: pieces` au meta.json lisible ; relu à chaque lecture.
      const piecesView = entry && isPiecesRun(entry.meta) ? piecesViewOf(entry.meta, loadPieceDecisions(entry.folder), (id) => snapshot?.byId.get(id) ?? null) : null;
      const kind = decideKindOf(summary, flag, recettePending, brouillonPending, piecesView !== null && piecesView.pending.pieces > 0);
      if (kind === null) continue;
      const attached = attachedOf();
      const item: DecideItem = {
        kind, run: summary, decideOn: summary.id, waitingSince: summary.endedAt ?? summary.createdAt,
        echeance: entry ? echeanceOf(registryActionOf(view, entry.meta), entry.meta.params) : null,
        subject: attached && attached.title !== null ? { id: attached.id, title: attached.title, inferred: attached.kind === 'deduit' } : null,
      };
      if (kind === 'question') {
        const open = entry ? answerableOf(entry, questionsOf(entry, entry.meta))?.items.filter((question) => question.issue === null) ?? [] : [];
        item.questions = {
          total: open.length > 0 ? open.length : flag?.openQuestions ?? summary.questionsCount ?? 0,
          blocking: open.filter((question) => question.blocking).length,
        };
      } else if (kind === 'proposition') {
        const proposals = entry ? proposalsView(entry.meta, registryActionOf(view, entry.meta)) : null;
        const grantable = proposals?.items.filter((proposal) => proposal.grantable) ?? [];
        const verdict = entry && proposals
          ? checkAuthorizable(entry.meta, continuability(view, entry.meta), proposals, entry.decision ?? null, index.childrenOf?.(entry.folder) ?? [])
          : null;
        item.proposals = {
          total: proposals?.items.length ?? summary.proposalsCount ?? 0, grantable: grantable.length,
          authorizable: verdict?.ok === true, tools: grantable.map((proposal) => proposal.tool),
        };
      } else if (kind === 'pieces' && piecesView !== null) {
        item.pieces = { total: piecesView.pending.pieces, subjects: piecesView.pending.subjects };
      } else if (kind === 'revision') {
        const root = entry ? targetRootOf(entry, sendIndex) : null;
        if (root) item.decideOn = root.folder;
        item.validatable = root !== null && checkValidatable(root, sendIndex) === true;
      }
      items.push(item);
    }
    return buildDecideQueue(items, localDay(new Date((options.now ?? Date.now)())));
  };
  app.get('/api/decide', (c) => c.json(decideQueueOf(viewOf(c))));

  /**
   * Échelle d'autonomie (#44, ADR-0047) : GET /api/autonomy calcule l'état à la lecture (fichier relu à chaque appel, marques
   * de l'index, registre courant), sans rien écrire. Les réglages lancent `agenticos autonomie` par la porte des lancements,
   * seul écrivain d'`autonomie.json`, puis relisent le fichier. Aucun texte libre ne passe : niveau en liste fermée, outil
   * au format MCP, id d'action au motif des ids ; le CLI revalide contre le registre.
   */
  const autonomyView = (c: Context) => {
    const view = viewOf(c);
    const now = (options.now ?? Date.now)();
    const actions = view.registry.actions
      .filter((action) => action.runner === 'claude')
      .map((action) => ({ id: action.id, proposableTools: [...((action as { proposableTools?: string[] }).proposableTools ?? [])] }));
    const runs: AutonomyRunInput[] = index.list().map((entry) => ({
      id: entry.folder,
      actionId: entry.meta.actionId,
      createdAt: entry.meta.createdAt,
      quality: parseQualityMark(entry.marks.qualite, now),
      auto: readRunAuto((entry.meta as { auto?: unknown }).auto) !== null,
      // Présent, valide ou non : un champ mal formé compte dans le plafond comme dans le CLI (ADR-0050).
      declenche: (entry.meta as { declencheur?: unknown }).declencheur !== undefined,
    }));
    return buildAutonomyView({ read: readAutonomy(), actions, runs, now, cap: currentConfig().values.autoRunsPerDay });
  };

  app.get('/api/autonomy', (c) => c.json(autonomyView(c)));

  const AUTONOMY_LEVEL_VALUES: readonly string[] = ['demander', 'apres-5', 'automatique'];
  const SCHEDULE_OP_VALUES: readonly string[] = ['set', 'enable', 'disable', 'delete', 'reprendre'];
  const MAX_SCHEDULE_BODY = 4096;
  const planningContext = (): PlanningContext => {
    const scheduleFolder = options.scheduleFolder ?? DEFAULT_SCHEDULE_FOLDER;
    const folders = options.schedule?.folderList;
    return {
      scheduleFolder, systemRoot: process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows',
      unavailable: folders ? scheduleFolderProblem(scheduleFolder, folders) : null,
      nodePath: process.execPath, root: AGENTICOS_ROOT,
    };
  };
  const MAX_AUTONOMY_BODY = 1024;
  const autonomyLaunch = async (c: Context, request: LaunchRequest) => {
    if (!options.launch) return c.json({ error: 'réglage indisponible sur ce serveur' }, 503);
    const gated = await gate.launch(options.launch, request, index);
    if (gated.busy) return c.json({ error: 'trop de lancements en cours, réessayer dans un instant' }, 429);
    const result = gated.result;
    if (!result.ok) {
      return c.json({
        error: result.error, ...(result.code !== undefined && { code: result.code }), ...(result.reason !== undefined && { reason: result.reason }),
      }, result.status);
    }
    // Les autres vues (pastille, bandeau) se relisent sur l'événement SSE `autonomy`, comme pour un réglage fait en CLI.
    events()?.notifyAutonomy();
    return c.json(autonomyView(c));
  };

  // Déclarée avant `/api/autonomy/:actionId` : la pause n'est jamais lue comme un id d'action.
  app.post(
    '/api/autonomy/pause',
    requireJson,
    bodyLimit({ maxSize: MAX_AUTONOMY_BODY, onError: (c) => c.json({ error: 'corps trop long (1 Ko au plus)' }, 413) }),
    async (c) => {
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const value = read.value;
      if (!isPlainObject(value) || Object.keys(value).length !== 1 || typeof value.active !== 'boolean') {
        return c.json({ error: 'le corps doit être { "active": true | false }' }, 400);
      }
      if (!options.registryFile) return c.json({ error: 'réglage indisponible sur ce serveur' }, 503);
      return autonomyLaunch(c, { command: 'autonomy', pause: value.active, registryFile: options.registryFile });
    },
  );

  app.post(
    '/api/autonomy/:actionId',
    requireJson,
    bodyLimit({ maxSize: MAX_AUTONOMY_BODY, onError: (c) => c.json({ error: 'corps trop long (1 Ko au plus)' }, 413) }),
    async (c) => {
      const actionId = c.req.param('actionId');
      if (!ID_PATTERN.test(actionId) || actionId.length > 64) return c.json({ error: 'identifiant d’action invalide' }, 400);
      const action = viewOf(c).registry.actions.find((candidate) => candidate.id === actionId);
      if (!action) return c.json({ error: 'action inconnue ou invalide au registre' }, 404);
      if (action.runner !== 'claude') return c.json({ error: 'seule une action claude a un niveau d’autonomie' }, 409);
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const value = read.value;
      const keys = isPlainObject(value) ? Object.keys(value) : [];
      if (!isPlainObject(value) || keys.length !== 1) {
        return c.json({ error: 'le corps doit être { "niveau" }, { "accorder" } ou { "retirer" }' }, 400);
      }
      const registryFile = options.registryFile;
      if (!registryFile) return c.json({ error: 'réglage indisponible sur ce serveur' }, 503);
      if (keys[0] === 'niveau') {
        if (typeof value.niveau !== 'string' || !AUTONOMY_LEVEL_VALUES.includes(value.niveau)) {
          return c.json({ error: 'niveau attendu : demander, apres-5 ou automatique' }, 400);
        }
        return autonomyLaunch(c, { command: 'autonomy', actionId, niveau: value.niveau as 'demander' | 'apres-5' | 'automatique', registryFile });
      }
      if (keys[0] === 'accorder' || keys[0] === 'retirer') {
        const tool = value[keys[0]];
        if (typeof tool !== 'string' || !isProposableToolName(tool)) return c.json({ error: 'outil invalide : nom MCP complet attendu' }, 400);
        return autonomyLaunch(c, keys[0] === 'accorder'
          ? { command: 'autonomy', actionId, accorder: tool, registryFile }
          : { command: 'autonomy', actionId, retirer: tool, registryFile });
      }
      return c.json({ error: 'le corps doit être { "niveau" }, { "accorder" } ou { "retirer" }' }, 400);
    },
  );

  /**
   * Planification (#75, ADR-0051) : POST /api/schedule/:actionId, corps { op: 'set', modele, params? } ou { op: 'enable' | 'disable' | 'delete' |
   * 'reprendre' }. Lance `agenticos schedule` par la porte des lancements, seul écrivain du Planificateur ; le modèle (liste fermée) et les
   * paramètres (motif du manifeste et jeu fermé de caractères) sont validés ici, puis revalidés par le CLI. Après un succès, le serveur relit
   * aussitôt le Planificateur (cache d'ADR-0018 périmé) et rend la planification de l'action ; le flux signale le changement par `rescan`.
   */
  app.post(
    '/api/schedule/:actionId',
    requireJson,
    bodyLimit({ maxSize: MAX_SCHEDULE_BODY, onError: (c) => c.json({ error: 'corps trop long (4 Ko au plus)' }, 413) }),
    async (c) => {
      const actionId = c.req.param('actionId');
      if (!ID_PATTERN.test(actionId) || actionId.length > 64) return c.json({ error: 'identifiant d’action invalide' }, 400);
      const action = viewOf(c).registry.actions.find((candidate) => candidate.id === actionId);
      if (!action) return c.json({ error: 'action inconnue ou invalide au registre' }, 404);
      const registryFile = options.registryFile;
      if (!options.launch || !options.schedule || !registryFile) return c.json({ error: 'planification indisponible sur ce serveur' }, 503);
      const planifiable = planifiability(action);
      if (!planifiable.ok) return c.json({ error: 'action non planifiable', code: 'cli-refused', reason: planifiable.reason }, 409);
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const value = read.value;
      if (!isPlainObject(value) || typeof value.op !== 'string' || !SCHEDULE_OP_VALUES.includes(value.op)) {
        return c.json({ error: 'le corps doit être { "op": "set" | "enable" | "disable" | "delete" | "reprendre" }' }, 400);
      }
      const extra = Object.keys(value).find((key) => key !== 'op' && !(value.op === 'set' && (key === 'modele' || key === 'params')));
      if (extra !== undefined) return c.json({ error: `champ inattendu : ${extra.slice(0, 40)}` }, 400);
      let request: LaunchRequest;
      if (value.op === 'set') {
        const frequency = validateFrequency(value.modele);
        if (!frequency.ok) return c.json({ error: frequency.reason }, 400);
        const params = checkParamValues(planifiable, value.params);
        if (!params.ok) return c.json({ error: params.reason }, 400);
        request = { command: 'schedule', actionId, op: 'set', frequency: frequency.value, params: params.params, registryFile };
      } else {
        request = { command: 'schedule', actionId, op: value.op as 'enable' | 'disable' | 'delete' | 'reprendre', registryFile };
      }
      const gated = await gate.launch(options.launch, request, index);
      if (gated.busy) return c.json({ error: 'trop de lancements en cours, réessayer dans un instant' }, 429);
      const result = gated.result;
      if (!result.ok) {
        // Un échec en cours d'écriture peut avoir changé le Planificateur : relu quand même, sans rien attendre de plus.
        void options.schedule.refreshFresh?.();
        return c.json({
          error: result.error, ...(result.code !== undefined && { code: result.code }), ...(result.reason !== undefined && { reason: result.reason }),
        }, result.status);
      }
      // Écriture réussie mais relecture en échec : la vue du cache est celle d'avant ; on le dit (`stale`) au lieu de la présenter comme fraîche.
      let stale = false;
      try {
        stale = (await options.schedule.refreshFresh?.()) === false;
      } catch {
        stale = true;
      }
      return c.json({ planning: planningView(action, options.schedule.current().tasks, planningContext()), ...(stale && { stale: true }) });
    },
  );

  /**
   * Ton d'iZy (ADR-0048, D257) : GET /api/izy/ton, sans paramètre, ou `?avant=<id>` seul (vue d'avant la fin de ce
   * run, pour sa page ; run inconnu ou pas fini : 404) ; tout autre paramètre : 400. Calculé à chaque requête sur l'index
   * en mémoire et les marques déjà chargées, revalidées par `parseQualityMark` ; aucune lecture ni écriture de fichier.
   * Rend `{ semaine, actions }` : le navigateur choisit la banque de répliques, rien n'est compté à l'écran.
   */
  app.get('/api/izy/ton', (c) => {
    const params = new URL(c.req.url).searchParams;
    const keys = [...params.keys()];
    const before = params.get('avant');
    if (keys.length > 1 || (keys.length === 1 && (keys[0] !== 'avant' || !before))) {
      return c.json({ error: 'seul le paramètre avant=<id> est admis' }, 400);
    }
    const now = (options.now ?? Date.now)();
    const runs = index.list().map((entry) => ({
      id: entry.folder,
      actionId: entry.meta.actionId,
      status: entry.meta.status,
      endedAt: entry.meta.endedAt,
      quality: parseQualityMark(entry.marks.qualite, now),
    }));
    if (before) {
      const view = toneViewBefore(runs, before);
      return view === null ? c.json({ error: 'run inconnu ou pas fini' }, 404) : c.json(view);
    }
    return c.json(buildToneView(runs, now));
  });

  /**
   * Qualité par action (#42, ADR-0039) : GET /api/quality?days=1|7|30 (absent : 30 ; toute autre valeur ou tout autre
   * paramètre : 400). Sans écriture : l'index en mémoire (runs AgenticOS) et les marques chargées,
   * plus, si une ligne d'action en a besoin, la file « À décider » calculée une fois (lecture de fichiers, même coût que /api/decide). Une marque `qualite` relue est revalidée par `parseQualityMark`.
   */
  app.get('/api/quality', (c) => {
    const params = new URL(c.req.url).searchParams;
    const extra = [...params.keys()].filter((key) => key !== 'days');
    const days = extra.length > 0 || params.getAll('days').length > 1 ? null : parseDays(params.get('days') ?? undefined);
    if (days === null) return c.json({ error: 'days doit valoir 1, 7 ou 30, sans autre paramètre' }, 400);
    const view = viewOf(c);
    const labels = labelsOf(view);
    const now = (options.now ?? Date.now)();
    const runs: QualityRun[] = [];
    for (const entry of index.list()) {
      if (!isFinal(entry.meta.status)) continue;
      const quality = parseQualityMark(entry.marks.qualite, now);
      let decidedEndAt = entry.meta.endedAt;
      if (quality !== null && sendOriginOf(entry.meta) !== null && index.chainOf) {
        // Révision : le temps se mesure depuis la fin du dernier run de la chaîne qui précède le geste.
        const before = Date.parse(quality.at);
        let latest: number | null = null;
        for (const run of index.chainOf(entry.folder)) {
          const ended = run.meta.endedAt === null ? Number.NaN : Date.parse(run.meta.endedAt);
          if (!Number.isNaN(ended) && ended <= before && (latest === null || ended > latest)) latest = ended;
        }
        if (latest !== null) decidedEndAt = new Date(latest).toISOString();
      }
      runs.push({
        id: entry.folder, actionId: entry.meta.actionId, providerId: entry.meta.provider ?? null, status: entry.meta.status,
        endedAt: entry.meta.endedAt, durationMs: entry.meta.durationMs, costUsd: entry.meta.costUsd, quality, decidedEndAt,
      });
    }
    // File « À décider » calculée une seule fois, et seulement si une ligne d'action en a besoin.
    let waiting: Set<string> | null = null;
    const pendingOf = (runId: string): boolean => {
      waiting ??= new Set(decideQueueOf(view).items.map((item: DecideItem) => item.run.id));
      return waiting.has(runId);
    };
    return c.json(buildQualityReport({ runs, now, days, labelOf: (actionId) => labels.get(actionId) ?? null, pendingOf }));
  });

  /**
   * Actions du registre courant (projection sur liste blanche) avec, pour un cloud-trigger, l'état lu par ses actions
   * `state_of` ; erreurs du registre (R4) et consignes non déclarées (R3), jamais lançables.
   * `planned` (R24) : tâche du Planificateur qui porte l'identifiant de l'action, prochain passage et dernier run ;
   * null sans tâche, pour un cloud-trigger, ou sans lecteur. La lecture ne bloque jamais : dernier instantané servi.
   */
  app.get('/api/actions', (c) => {
    const view = viewOf(c);
    const actions = view.registry.actions;
    const runs = options.index.list();
    const snapshot = options.schedule?.current() ?? null;
    const summaries = snapshot && snapshot.tasks.length > 0 ? candidates().map(({ summary }) => summary) : [];
    const plannedOf = (action: (typeof actions)[number]) => {
      if (!snapshot || action.runner === 'cloud-trigger') return null;
      const task = taskFor(action.id, snapshot.tasks, planningContext().systemRoot);
      return task ? plannedView(action.id, task, summaries) : null;
    };
    // Planification (#75) : réglage lu, ce qui se modifie depuis la fiche, et pourquoi sinon. Null sans lecteur du Planificateur.
    const context = planningContext();
    const planningOf = (action: (typeof actions)[number]) => (snapshot ? planningView(action, snapshot.tasks, context) : null);
    // Routine cloud (ADR-0056) : clé `cloud` posée pour les seules actions `cloud: true` d'un déport actif.
    const retrieval = retrievalView(actions, runs, currentConfig().values.cloudDropPage);
    const cloudOf = (action: (typeof actions)[number]) => {
      const cloud = actionCloudView(action, retrieval, runs, readCloud, readPack);
      return cloud === null ? {} : { cloud };
    };
    return c.json({
      items: actions.map((action) => ({ ...actionSummary(action, runs, actions), planned: plannedOf(action), planning: planningOf(action), ...cloudOf(action) })),
      ...publicRegistry(view),
      scheduler: snapshot ? { readAt: snapshot.readAt, pending: snapshot.pending, error: snapshot.error?.message ?? null } : null,
      journeys: journeysView(view.registry.journeys ?? []),
    });
  });

  /** POST marque lu, DELETE remet non lu ; réponse 200 { id, readAt } à l'heure du serveur, corps ignoré. */
  const mark = (c: Context, read: boolean) => {
    const id = c.req.param('id') ?? '';
    const notFound = () => c.json({ error: 'run introuvable' }, 404);
    if (!acceptableId(id)) return notFound();
    const entry = index.get(id);
    if (!entry) return notFound();
    if (!isFinal(entry.meta.status)) return c.json({ error: 'run en cours : il ne se marque pas' }, 409);
    const result = options.marks.markRun(id, read);
    if (!result.ok) return c.json({ error: result.error }, 503);
    return c.json({ id, readAt: result.readAt });
  };
  app.post('/api/runs/:id/read', (c) => mark(c, true));
  app.delete('/api/runs/:id/read', (c) => mark(c, false));

  /** Pièces proposées par un run `fournit: pieces`, avec leur état : `pieces.json` relu, sujets de l'instantané (ADR-0053). */
  const piecesOfRun = (entry: IndexedRun) => {
    if (!isPiecesRun(entry.meta)) return null;
    const snapshot = subjectsNow();
    return piecesViewOf(entry.meta, loadPieceDecisions(entry.folder), (id) => snapshot?.byId.get(id) ?? null);
  };

  /**
   * Pièces à trancher d'un sujet, sur tous les runs d'actions `fournit: pieces` (les plus récents d'abord, 20 au plus). Une
   * même pièce (même sujet, même URL) proposée par plusieurs runs ne compte qu'une fois : l'état du run le plus récent fait foi.
   */
  const pendingPiecesOf = (subjectId: string, snapshot: SubjectSnapshot) => {
    const out: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    const runs = index.list()
      .filter((entry) => isPiecesRun(entry.meta) && Array.isArray(entry.meta.pieces) && entry.meta.pieces.some((piece) => piece.subject === subjectId))
      .sort((a, b) => (Date.parse(b.meta.createdAt) || 0) - (Date.parse(a.meta.createdAt) || 0));
    for (const entry of runs) {
      const view = piecesViewOf(entry.meta, loadPieceDecisions(entry.folder), (id) => snapshot.byId.get(id) ?? null);
      if (view === null) continue;
      for (const item of view.items) {
        if (item.subject.id !== subjectId || seen.has(item.id)) continue;
        seen.add(item.id);
        if (item.state !== 'a-trancher') continue;
        const { subject: _subject, state: _state, ...piece } = item;
        out.push({ ...piece, runId: entry.folder, runCreatedAt: entry.meta.createdAt, fingerprint: view.fingerprint });
        if (out.length >= MAX_PENDING_PIECES) return out;
      }
    }
    return out;
  };

  /**
   * Décision sur les pièces d'un run (ADR-0053, D302 à D304) : POST { fingerprint, joindre, ecarter }. Les `joindre` sont
   * revalidées puis jointes une à une par `sujet attach --url` (launcher, porte partagée) ; les `ecarter` sont écartées. Le
   * serveur n'écrit que `pieces.json` du run. 409 `pieces-changed` si l'empreinte n'est plus celle des pièces du meta.json,
   * 422 pour un id inconnu, déjà tranché, en double ou dans les deux listes, 429 si la porte est pleine, 503 si `pieces.json`
   * est illisible. 200 { results } avec le sort de chaque pièce ; une pièce refusée reste à trancher avec son message.
   */
  app.post(
    '/api/runs/:id/pieces',
    requireJson,
    originGuard('décision impossible', 'un tri de pièces de ce run est déjà en cours : réessayer dans un instant'),
    bodyLimit({ maxSize: MAX_PIECES_BODY, onError: (c) => c.json({ error: 'corps trop long (8 Ko au plus)' }, 413) }),
    async (c) => {
      const id = c.req.param('id') ?? '';
      const notFound = () => c.json({ error: 'run introuvable' }, 404);
      if (!acceptableId(id) || !isRunIdShape(id)) return notFound();
      const entry = index.get(id);
      if (!entry) return notFound();
      if (!options.launch || !writable()) return c.json({ error: 'décision indisponible sur ce serveur' }, 503);
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const body = read.value;
      if (!isPlainObject(body) || Object.keys(body).some((key) => !PIECES_FIELDS.has(key))) {
        return c.json({ error: 'corps JSON attendu : { fingerprint, joindre, ecarter }' }, 400);
      }
      const { fingerprint, joindre, ecarter } = body;
      const idList = (value: unknown): string[] | null => (
        Array.isArray(value) && value.length <= 50 && value.every((item) => typeof item === 'string' && item.length <= 64) ? value as string[] : null
      );
      const joindreIds = idList(joindre);
      const ecarterIds = idList(ecarter);
      if (typeof fingerprint !== 'string' || joindreIds === null || ecarterIds === null) {
        return c.json({ error: 'fingerprint (chaîne), joindre et ecarter (listes de 50 ids au plus) attendus' }, 400);
      }
      if (joindreIds.length + ecarterIds.length === 0) return c.json({ error: 'aucune pièce à trancher' }, 400);
      const meta = settled(entry);
      if (meta === null) return notFound();
      if (meta instanceof Error) return c.json({ error: unreadableRun(entry.folder, meta) }, 503);
      const pieces = runPiecesOf(meta);
      if (pieces === null) return c.json({ error: 'ce run ne propose aucune pièce', code: 'no-pieces' }, 409);
      if (piecesFingerprint(pieces) !== fingerprint) {
        return c.json({ error: 'les pièces ont changé depuis l\u2019affichage : recharger', code: 'pieces-changed' }, 409);
      }
      const decisions = loadPieceDecisions(entry.folder);
      if (decisions === null) return c.json({ error: 'pieces.json illisible : supprimer ou corriger le fichier du run' }, 503);
      const snapshot = subjectsNow();
      if (snapshot === null) return c.json({ error: 'sujets indisponibles' }, 503);
      const view = piecesViewOf(meta, decisions, (subjectId) => snapshot.byId.get(subjectId) ?? null)!;
      const pending = new Set(view.items.filter((item) => item.state === 'a-trancher').map((item) => item.id));
      const known = new Set(pieces.map((piece) => piece.id));
      const all = [...joindreIds, ...ecarterIds];
      if (new Set(all).size !== all.length) return c.json({ error: 'une pièce ne se tranche qu\u2019une fois', code: 'duplicate' }, 422);
      if (all.some((pieceId) => !PIECE_ID_PATTERN.test(pieceId) || !known.has(pieceId))) return c.json({ error: 'pièce inconnue de ce run', code: 'unknown-piece' }, 422);
      if (all.some((pieceId) => !pending.has(pieceId))) return c.json({ error: 'pièce déjà tranchée', code: 'already-decided' }, 422);
      let results;
      try {
        results = await decidePieces(entry.folder, pieces, decisions, joindreIds, ecarterIds, {
          dir: snapshot.dir,
          now: () => new Date(options.now?.() ?? Date.now()),
          attach: (request) => gate.launch(options.launch!, { command: 'subject-attach', subjectId: request.subjectId, url: request.url, title: request.title }, index),
        });
      } catch (error) {
        return c.json({ error: `décisions non écrites : ${entry.folder} (${systemCode(error)})` }, 503);
      }
      if (results === null) return c.json({ error: 'trop de lancements en cours, réessayer dans un instant' }, 429);
      return c.json({ results });
    },
  );

  app.get('/api/runs/:id', (c) => {
    const id = c.req.param('id');
    if (!acceptableId(id)) return c.json({ error: 'run introuvable' }, 404);
    const view = viewOf(c);
    const entry = index.get(id);
    if (!entry) return c.json({ error: 'run introuvable' }, 404);
    const proposals = proposalsView(entry.meta, registryActionOf(view, entry.meta));
    // Suite autorisée : les appels réellement faits avec les outils accordés, lus dans le transcript (résumés masqués).
    const cwd = typeof entry.meta.action.cwd === 'string' && entry.meta.action.cwd !== '' ? entry.meta.action.cwd : null;
    const granted = entry.meta.authorization
      ? grantedCalls((offset, maxBytes) => readTranscriptLines(entry.folder, offset, maxBytes), entry.meta.authorization.tools, cwd)
      : null;
    const extras = questionsExtras(view, entry);
    return c.json({
      ...runDetail(entry, index.report(id), chainOf(view, entry, proposals), {
        proposals, grantedCalls: granted, outputStates: outputStatesOf(entry, view), ...(extras && { questionsExtras: extras }),
        pieces: piecesOfRun(entry),
        cloudRetrieval: entry.meta.cloud ? replayOfRef(entry.meta.cloud.rapatrieDe) : null,
        sendExtras: sendExtras(entry, sendIndex, view.registry.actions, loadAnswers(entry.folder), undefined, index.childrenOf?.(entry.folder) ?? []),
      }),
      subject: attachmentFor(entry.meta, subjectsNow()),
    });
  });

  /**
   * Fichiers produits adressés par run et position (#40, ADR-0033). Contrôles communs, dans l'ordre : id accepté et run
   * de l'index (sinon 404 `unknown`), fonction d'ouverture configurée pour les POST (sinon 503), puis `resolveRunOutput`
   * contre le `cwd` de l'action du REGISTRE. Aucune réponse ne cite un chemin : le client ne fournit qu'un id et un `n`.
   */
  const resolveOutput = (c: Context, opener?: { configured: boolean; unavailable: string }):
    { ok: true; file: string; entry: IndexedRun; n: number; root: string } | { ok: false; response: Response } => {
    const id = c.req.param('id') ?? '';
    const n = c.req.param('n') ?? '';
    const fail = (response: Response) => ({ ok: false as const, response });
    if (!acceptableId(id) || !isRunIdShape(id)) return fail(c.json({ error: 'fichier introuvable', code: 'unknown' }, 404));
    const entry = index.get(id);
    if (!entry) return fail(c.json({ error: 'fichier introuvable', code: 'unknown' }, 404));
    if (opener && !opener.configured) return fail(c.json({ error: opener.unavailable }, 503));
    // Même plafond que la liste : une position au-delà des 50 premières entrées n'existe pas pour le client.
    if (Number(n) >= MAX_RUN_OUTPUTS) return fail(c.json({ error: 'fichier introuvable', code: 'unknown' }, 404));
    const resolved = resolveRunOutput(entry.meta, n, registryActionOf(viewOf(c), entry.meta), options.documentsFs);
    if (resolved.ok) return { ok: true, file: resolved.file, entry, n: Number(n), root: registryActionOf(viewOf(c), entry.meta)?.cwd ?? '' };
    return fail(refusalResponse(c, resolved.reason));
  };

  /** Réponse d'un refus d'accès à un fichier (produit ou pièce jointe) : mêmes codes, aucun chemin. */
  function refusalResponse(c: Context, reason: DocumentRefusal): Response {
    switch (reason) {
      case 'outside':
      case 'extension':
        return c.json({ error: 'accès au fichier refusé', reason }, 403);
      case 'action-absente':
        return c.json({ error: 'action introuvable au registre', code: 'action-absente' }, 404);
      case 'unknown':
        return c.json({ error: 'fichier introuvable', code: 'unknown' }, 404);
      default:
        // `absent` et `not-file` : même réponse, le client n'a pas à distinguer.
        return c.json({ error: 'fichier introuvable', code: 'absent' }, 404);
    }
  }

  /** Fichier produit servi par flux (#98) : revalidé comme preview, open et reveal ; types sûrs, jamais de chemin en réponse. */
  app.get('/api/runs/:id/outputs/:n', (c) => {
    const resolved = resolveOutput(c);
    if (!resolved.ok) return resolved.response;
    // Le nom servi vient du fichier réel validé, pas du nom listé dans meta.json (une entrée `.exe` vers un `.docx` réel).
    const headers = servedHeaders(resolved.file, resolved.file);
    if (c.req.method === 'HEAD') return streamFile(c, resolved.file, headers);
    // Ouvrir d'abord, revérifier ensuite (course entre la vérification et la lecture), puis lire dans ce descripteur seul.
    const opened = openVerified(resolved.file, [resolved.root], options.documentsFs);
    if (opened === null) return c.json({ error: 'fichier introuvable', code: 'absent' }, 404);
    return streamFile(c, resolved.file, headers, (target) => createReadStream(target, { fd: opened.fd }));
  });

  const PREVIEW_KINDS: Readonly<Record<string, 'markdown' | 'text' | 'json'>> = { '.md': 'markdown', '.txt': 'text', '.json': 'json' };

  /** Aperçu texte d'un `.md`, `.txt` ou `.json` : 1 Mo au plus, UTF-8 strict, BOM retiré, jamais interprété. */
  app.get('/api/runs/:id/outputs/:n/preview', (c) => {
    const resolved = resolveOutput(c);
    if (!resolved.ok) return resolved.response;
    return previewOf(c, resolved.file, resolved.root, { runId: resolved.entry.folder, n: resolved.n });
  });

  /** Aperçu d'un fichier déjà résolu (produit ou pièce jointe) ; `meta` ouvre le JSON rendu (`runId` et `n`, ou `subjectId`). */
  function previewOf(c: Context, file: string, root: string, meta: Record<string, unknown>): Response {
    const resolved = { file, root };
    const kind = PREVIEW_KINDS[path.extname(resolved.file).toLowerCase()];
    if (kind === undefined) return c.json({ error: 'aperçu indisponible pour ce type de fichier', code: 'no-preview' }, 415);
    // Ouverture vérifiée comme la route du fichier (openVerified) ; la taille et les octets viennent de ce descripteur, pas du chemin.
    const guard = openVerified(resolved.file, [resolved.root], options.documentsFs);
    if (guard === null) return c.json({ error: 'fichier introuvable', code: 'absent' }, 404);
    const io = options.previewIo ?? realPreviewIo;
    const tooLarge = (size: number) => c.json({ error: 'fichier trop volumineux pour l’aperçu', code: 'too-large', size, max: MAX_PREVIEW_BYTES }, 413);
    let size: number;
    let bytes: Buffer | null = null;
    try {
      size = io.size(guard.fd);
      if (size <= MAX_PREVIEW_BYTES) bytes = io.read(guard.fd, MAX_PREVIEW_BYTES + 1);
    } catch {
      return c.json({ error: 'fichier introuvable', code: 'absent' }, 404);
    } finally {
      guard.close();
    }
    if (bytes === null) return tooLarge(size);
    // Un fichier qui grossit entre `stat` et la lecture dépasse le plafond d'un octet au moins.
    if (bytes.length > MAX_PREVIEW_BYTES) return tooLarge(Math.max(size, bytes.length));
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return c.json({ error: 'fichier non textuel', code: 'not-text' }, 415);
    }
    if (content.includes('\u0000')) return c.json({ error: 'fichier non textuel', code: 'not-text' }, 415);
    // Nom : base du fichier réel validé, contrôles, caractères de format et substituts isolés remplacés par `?`, 200 caractères au plus.
    const name = safeDisplayName(resolved.file);
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    return c.json({ ...meta, name, kind, size, content });
  }

  /** Ouvre (ou sélectionne dans l'explorateur) un fichier produit déjà revalidé : POST sans corps, X-AgenticOS exigé par la garde. */
  const launchOutput = (c: Context, opener: FileOpener | undefined, unavailable: string, failed: string, done: 'opened' | 'revealed') => {
    const resolved = resolveOutput(c, { configured: opener !== undefined, unavailable });
    if (!resolved.ok) return resolved.response;
    return launchFile(c, opener!, resolved.file, failed, done);
  };
  /** Lance l'ouvreur sur un fichier revalidé. Refus après revalidation et pour l'ouverture seule : `.html` jamais ouvert, `reveal` permis. Sans chemin. */
  function launchFile(c: Context, opener: FileOpener, file: string, failed: string, done: 'opened' | 'revealed'): Response {
    if (done === 'opened' && isOpenBlockedOutput(file)) return c.json({ error: 'open-blocked', reason: 'html' }, 403);
    try {
      opener(file);
    } catch {
      return c.json({ error: failed }, 500);
    }
    return c.json({ [done]: true }, 202);
  }
  const OPEN_UNAVAILABLE = 'ouverture indisponible sur ce serveur';
  const REVEAL_UNAVAILABLE = 'affichage dans l’explorateur indisponible sur ce serveur';
  app.post('/api/runs/:id/outputs/:n/open', (c) => launchOutput(c, options.openFile, OPEN_UNAVAILABLE, 'ouverture impossible', 'opened'));
  app.post('/api/runs/:id/outputs/:n/reveal', (c) => launchOutput(c, options.revealFile, REVEAL_UNAVAILABLE, 'affichage impossible', 'revealed'));

  // --- Pièces jointes d'un sujet (#76, ADR-0044) ---------------------------------------------------------------------
  let depositsInFlight = 0;
  const depositsDir = () => options.depositDir ?? path.join(stateDir(), 'depots');

  /** Corps d'un POST `links` : `{ titre?, url }`, 8 Ko au plus. */
  const LINK_FIELDS = new Set(['titre', 'url']);

  const attachReply = (c: Context, result: LaunchResult, ok: Record<string, unknown>): Response => {
    if (result.ok) return c.json(ok, 201);
    return c.json({
      error: result.error, ...(result.code !== undefined && { code: result.code }), ...(result.reason !== undefined && { reason: result.reason }),
    }, result.status as 422);
  };

  // Corps : octets du fichier (`application/octet-stream`, pas de multipart), `?nom=` ; `Content-Length` obligatoire, 25 Mo au plus.
  app.post('/api/subjects/:id/attachments', async (c) => {
    if (!writable()) return c.json({ error: 'dépôt indisponible sur ce serveur' }, 503);
    const found = subjectOr(c);
    if ('response' in found) return found.response;
    const nameProblem = uploadNameProblem(c.req.query('nom'));
    if (nameProblem !== null) return c.json({ error: nameProblem }, 400);
    if (found.subject.status === 'clos') return c.json({ error: 'Ajout impossible : sujet clos', code: 'cli-refused', reason: 'sujet clos' }, 422);
    // Nom et type refusés avant de lire le corps : même nettoyage et même liste noire que le CLI (qui revalide).
    const cleaned = cleanAttachmentName(c.req.query('nom') as string);
    const refusedName = !cleaned.ok ? cleaned.reason : blockedExtension(cleaned.name) ? `type de fichier refusé (${path.extname(cleaned.name).toLowerCase()})` : null;
    if (refusedName !== null) return c.json({ error: `Ajout impossible : ${refusedName}`, code: 'cli-refused', reason: refusedName }, 422);
    const declared = declaredLength(c.req.header('content-length'));
    if (declared === null) return c.json({ error: 'Content-Length obligatoire' }, 411);
    if (declared > MAX_ATTACHMENT_BYTES) return c.json({ error: 'fichier trop volumineux (25 Mo au plus)' }, 413);
    if (depositsInFlight >= MAX_DEPOSITS_IN_FLIGHT) return c.json({ error: 'trop de dépôts en cours, réessayer dans un instant' }, 429);
    depositsInFlight++;
    try {
      const deposit = await receiveDeposit(c.req.raw.body, declared, depositsDir());
      if (!deposit.ok) return c.json({ error: deposit.error }, deposit.status as 400);
      // Marque Internet posée avant le CLI : la copie la recopie sur la pièce finale (échec toléré, volume non NTFS).
      markInternetZone(deposit.file);
      try {
        const gated = await gate.launch(options.launch!, {
          command: 'subject-attach', subjectId: found.subject.id, file: deposit.file, name: c.req.query('nom') as string,
        }, index);
        if (gated.busy) return c.json({ error: 'trop de lancements en cours, réessayer dans un instant' }, 429);
        const result = gated.result;
        return attachReply(c, result, { name: result.ok ? result.id : '' });
      } finally {
        try { rmSync(deposit.file, { force: true }); } catch { /* dépôt temporaire : nettoyé au prochain démarrage */ }
      }
    } finally {
      depositsInFlight--;
    }
  });

  // Corps : { titre?, url } ; champ inconnu refusé. Réponse 201 { ok: true }.
  app.post(
    '/api/subjects/:id/links',
    requireJson,
    bodyLimit({ maxSize: MAX_NOTION_BODY, onError: (c) => c.json({ error: 'corps trop long (8 Ko au plus)' }, 413) }),
    async (c) => {
      if (!writable()) return c.json({ error: 'ajout indisponible sur ce serveur' }, 503);
      const found = subjectOr(c);
      if ('response' in found) return found.response;
      const read = await readJsonBody(c);
      if (!read.ok) return c.json({ error: read.error }, 400);
      const body = read.value;
      if (!isPlainObject(body) || Object.keys(body).some((key) => !LINK_FIELDS.has(key))) return c.json({ error: 'corps JSON attendu : { titre?, url }' }, 400);
      if (typeof body.url !== 'string' || body.url === '' || body.url.length > 2000 || !body.url.isWellFormed() || body.url.includes('\u0000')) {
        return c.json({ error: 'url attendue (texte, 2 000 caractères au plus)' }, 400);
      }
      const title = body.titre;
      if (title !== undefined && title !== null && (typeof title !== 'string' || title.length > 500 || !title.isWellFormed() || title.includes('\u0000'))) {
        return c.json({ error: 'titre : texte de 500 caractères au plus' }, 400);
      }
      const gated = await gate.launch(options.launch!, {
        command: 'subject-attach', subjectId: found.subject.id, url: body.url,
        ...(typeof title === 'string' && title.trim() !== '' && { title: title.trim() }),
      }, index);
      if (gated.busy) return c.json({ error: 'trop de lancements en cours, réessayer dans un instant' }, 429);
      return attachReply(c, gated.result, { ok: true });
    },
  );

  /** Pièce de `pj/` désignée par son nom (jamais un chemin) : sujet lisible, nom du listing, résolution sous `pj/`. */
  const resolvePiece = (c: Context, name: unknown): { ok: true; file: string; root: string; subjectId: string } | { ok: false; response: Response } => {
    const found = subjectOr(c);
    if ('response' in found) return { ok: false, response: found.response };
    const resolved = resolvePj(found.subject.id, name, found.dir, options.documentsFs);
    if (!resolved.ok) return { ok: false, response: refusalResponse(c, resolved.reason) };
    return { ...resolved, subjectId: found.subject.id };
  };

  const launchPiece = async (c: Context, opener: FileOpener | undefined, unavailable: string, failed: string, done: 'opened' | 'revealed') => {
    if (opener === undefined) return c.json({ error: unavailable }, 503);
    const read = await readJsonBody(c);
    if (!read.ok) return c.json({ error: read.error }, 400);
    if (!isPlainObject(read.value) || Object.keys(read.value).some((key) => key !== 'name')) return c.json({ error: 'corps JSON attendu : { name }' }, 400);
    const resolved = resolvePiece(c, read.value.name);
    if (!resolved.ok) return resolved.response;
    return launchFile(c, opener, resolved.file, failed, done);
  };
  app.post(
    '/api/subjects/:id/pj/open', requireJson, bodyLimit({ maxSize: MAX_NOTION_BODY, onError: (c) => c.json({ error: 'corps trop long (8 Ko au plus)' }, 413) }),
    (c) => launchPiece(c, options.openFile, OPEN_UNAVAILABLE, 'ouverture impossible', 'opened'),
  );
  app.post(
    '/api/subjects/:id/pj/reveal', requireJson, bodyLimit({ maxSize: MAX_NOTION_BODY, onError: (c) => c.json({ error: 'corps trop long (8 Ko au plus)' }, 413) }),
    (c) => launchPiece(c, options.revealFile, REVEAL_UNAVAILABLE, 'affichage impossible', 'revealed'),
  );

  app.get('/api/subjects/:id/pj/preview', (c) => {
    const resolved = resolvePiece(c, c.req.query('nom'));
    if (!resolved.ok) return resolved.response;
    return previewOf(c, resolved.file, resolved.root, { subjectId: resolved.subjectId });
  });

  // Affiche le dossier `pj/` dans l'explorateur ; sans corps. Chemin déduit de l'id validé et de `subjectsDir`, jamais reçu.
  app.post('/api/subjects/:id/pj/folder/reveal', (c) => {
    if (options.revealFile === undefined) return c.json({ error: REVEAL_UNAVAILABLE }, 503);
    const found = subjectOr(c);
    if ('response' in found) return found.response;
    const folder = pjPath(found.subject.id, found.dir);
    if (folder === null || !listAttachments(found.subject.id, found.dir).folderExists) return c.json({ error: 'dossier introuvable', code: 'absent' }, 404);
    try {
      // La racine des sujets (configuration) borne le script : il n'affiche que racine/id/pj.
      options.revealFile(folder, { AGENTICOS_REVEAL_ROOT: found.dir });
    } catch {
      return c.json({ error: 'affichage impossible' }, 500);
    }
    return c.json({ revealed: true }, 202);
  });

  /**
   * Ouvrir le fichier source d'une question (#29) : POST sans corps. Le `source` du CR est une donnée non fiable ; il est
   * résolu contre le `cwd` et les `addDirs` littéraux de l'action du **registre** (jamais ceux du meta.json), liens
   * résolus, et seuls les documents de la liste blanche s'ouvrent. 202 ouvert ; 403 { reason } hors dossiers ou extension
   * refusée ; 404 absent, question inconnue ou sans source, run ou action introuvables. La garde Host/Origin/X-AgenticOS
   * couvre toute écriture : une page tierce ne peut pas déclencher l'ouverture.
   */
  app.post('/api/runs/:id/questions/:qid/open', (c) => {
    const id = c.req.param('id') ?? '';
    const qid = c.req.param('qid') ?? '';
    const notFound = (error = 'fichier introuvable') => c.json({ error }, 404);
    if (!acceptableId(id) || !isRunIdShape(id)) return notFound('run introuvable');
    const entry = index.get(id);
    if (!entry) return notFound('run introuvable');
    if (!options.openFile) return c.json({ error: 'ouverture indisponible sur ce serveur' }, 503);
    const action = registryActionOf(viewOf(c), entry.meta);
    if (!action || typeof action.cwd !== 'string' || action.cwd === '') return notFound();
    const question = questionsOf(entry, entry.meta)?.items.find((item) => item.id === qid);
    if (!question || question.source === null || question.source === '') return notFound();
    const addDirs = 'addDirs' in action ? (action.addDirs ?? []) : [];
    // Entrées `{{param}}` ignorées : leur valeur ne se lit que dans un meta.json modifiable (comme continuationAddDirs).
    const literal = addDirs.filter((dir) => path.isAbsolute(dir) && !dir.includes('{{') && !dir.includes('}}'));
    const resolved = resolveOpenable(question.source, [action.cwd, ...literal]);
    if (!resolved.ok) {
      return resolved.reason === 'outside' || resolved.reason === 'extension' ? c.json({ error: 'ouverture refusée', reason: resolved.reason }, 403) : notFound();
    }
    try {
      options.openFile(resolved.file);
    } catch {
      return c.json({ error: 'ouverture impossible' }, 500);
    }
    return c.json({ opened: true }, 202);
  });

  /** Reprise sans flux (AC-4) : étapes projetées depuis l'offset `from`, environ 2 Mo lus et 2 000 étapes au plus par réponse. */
  app.get('/api/runs/:id/steps', (c) => {
    const id = c.req.param('id');
    const notFound = () => c.json({ error: 'run introuvable' }, 404);
    if (!acceptableId(id)) return notFound();
    const fromParam = c.req.query('from');
    if (fromParam !== undefined && !OFFSET.test(fromParam)) return c.json({ error: 'from doit être un entier positif ou nul' }, 400);
    const from = fromParam === undefined ? 0 : Number(fromParam);
    const entry = index.get(id);
    if (!entry) return notFound();
    const final = isFinal(entry.meta.status);
    const context = { cwd: typeof entry.meta.action.cwd === 'string' ? entry.meta.action.cwd : null };
    const steps: Step[] = [];
    let offset = from;
    let reset = false;
    let more = false;
    let consumed = 0;
    for (let first = true; ; first = false) {
      // Original ou copie compressée par la rétention (ADR-0028), mêmes offsets ; purgé : aucune étape, sans erreur.
      const result = readTranscriptLines(entry.folder, offset, Math.min(STEPS_WINDOW_BYTES, Math.max(1, STEPS_MAX_BYTES - consumed)));
      if (result.missing && first) return c.json({ from: 0, to: 0, steps: [], final, more: false, reset: false });
      if (result.error) {
        if (first) return c.json({ error: `lecture du transcript impossible : ${result.error}` }, 503);
        // Erreur passagère en cours de boucle : ce qui est lu part, la suite au prochain appel.
        more = true;
        break;
      }
      if (result.reset) reset = true;
      consumed += result.offset - (result.reset ? 0 : offset);
      let cut = false;
      for (const line of result.lines) {
        // Plafond de réponse : on s'arrête sur une frontière de ligne, la suite part au prochain appel.
        if (steps.length >= STEPS_MAX_COUNT) {
          offset = line.o;
          cut = true;
          break;
        }
        steps.push(...projectLine(line.text, line.o, context).steps);
      }
      if (cut) {
        more = true;
        break;
      }
      offset = result.offset;
      more = result.more;
      if (!more) break;
      if (steps.length >= STEPS_MAX_COUNT || consumed >= STEPS_MAX_BYTES) break;
    }
    return c.json({ from: reset ? 0 : from, to: offset, steps, final, more, reset });
  });

  app.get('/api/runs/:id/transcript', (c) => {
    const id = c.req.param('id');
    const notFound = () => c.json({ error: 'transcript introuvable' }, 404);
    if (!acceptableId(id)) return notFound();
    const entry = index.get(id);
    if (!entry) return notFound();
    // Compressé par la rétention (ADR-0028) : servi décompressé, par flux. Purgé : 404, comme un transcript absent.
    const where = locateTranscript(entry.folder);
    if (where.kind === 'none') return notFound();
    if (where.kind === 'gz') {
      // pipeline : une erreur de lecture détruit aussi le flux décompressé (la réponse se termine au lieu de pendre).
      // Au-delà de MAX_TRANSCRIPT_BYTES décompressés (bombe ou fichier forgé), le flux est coupé.
      const gunzip = createGunzip();
      let served = 0;
      const capped = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          served += chunk.length;
          if (served > MAX_TRANSCRIPT_BYTES) callback(new Error(TRANSCRIPT_TOO_BIG));
          else callback(null, chunk);
        },
      });
      pipeline(createReadStream(where.file), gunzip, capped, () => {});
      const body = Readable.toWeb(capped) as unknown as ReadableStream;
      return c.body(body, 200, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    return streamFile(c, where.file, { 'Content-Type': 'text/plain; charset=utf-8' });
  });

  // Dashboard : /assets/* strictement (404 si absent), autres fichiers de dist/, sinon repli SPA.
  const assets = serveStatic({ root: distDir });
  app.get('/assets/*', assets);
  app.get('/assets/*', (c) => c.text('introuvable', 404));
  app.get('*', (c, next) => (isApi(c.req.path) ? next() : assets(c, next)));
  app.get('*', (c) => {
    if (isApi(c.req.path)) return c.notFound();
    return c.html(readFileSync(path.join(distDir, 'index.html'), 'utf8'));
  });

  app.notFound((c) => (isApi(c.req.path) ? c.json({ error: 'introuvable' }, 404) : c.text('introuvable', 404)));
  app.onError((error, c) => {
    console.error(`Erreur interne sur ${c.req.method} ${c.req.path} : ${messageOf(error)}`);
    return c.json({ error: 'erreur interne' }, 500);
  });

  return app;
}
