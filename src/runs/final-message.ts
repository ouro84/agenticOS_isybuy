// Lecture du message final d'un run claude (#192) : quel bloc du compte rendu s'applique selon `provides`, le verdict et
// le parent, en un seul lieu (ADR-0005, ADR-0025, ADR-0030, ADR-0052, ADR-0053, ADR-0055, ADR-0056, ADR-0057). Le module
// est pur : les lectures dont il a besoin (sujets, runs précédents, ids envoyés, demande d'arrêt) arrivent par
// `FinalLookups`, appelées seulement quand le bloc s'applique. Il rend les champs de meta.json, les caches à écrire, les
// lignes de transcript et les événements ; le worker les écrit, dans l'ordre, et garde les gestes qui écrivent ailleurs
// (rapatriement cloud, rangement des relevés, issue du run, départs de la sonde).

import { questionsParamOf, SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import type { ClaudeAction, TriggerRule } from '../registry/schema.ts';
import type { SubjectRead } from '../subjects/store.ts';
import type { RecordResult } from '../subjects/followup.ts';
import { AGENDA_FILE, agendaFileContent, extractAgenda } from './agenda.ts';
import { ATTENTES_FILE, attentesFileContent, extractAttentes } from './attentes.ts';
import { readTriggerTable, sameTriggerTable, TABLE_MISMATCH_REASON } from './declenche.ts';
import type { RefusedTable } from './declenche.ts';
import { parseEvents } from './events.ts';
import type { TriggerEvent } from './events.ts';
import { parsePieces } from './pieces.ts';
import { parseProposals } from './proposals.ts';
import { extractQuestions, storedQuestions } from './questions.ts';
import { MAX_RELEVES_WARNINGS, parseReleves } from './releves.ts';
import { RESUME_MAX, resumeAfterStatus } from './resume.ts';
import type { ResumeCheck } from './resume.ts';
import type { RunStatus } from './status.ts';
import type { RunMeta } from './store.ts';
import { TODO_FILE, extractTodo, todoFileContent } from './todo.ts';
import { filterTreated, parseTreated } from './treated.ts';

/**
 * Une écriture du worker, dans l'ordre : `line` passe par `appendTranscript` et peut lever (comme avant #192), `note` ne
 * lève jamais, `cache` écrit un fichier de rôle (todo.json, agenda.json, attentes.json) ou, s'il n'y a rien à écrire,
 * dit pourquoi au transcript ; une écriture en échec laisse une note.
 */
export type FinalStep =
  | { kind: 'line'; line: string }
  | { kind: 'note'; line: string }
  | { kind: 'cache'; label: string; file: string; content: object }
  | { kind: 'cache'; label: string; file: string; skipped: string };

/** Verdicts déclarés par la ligne STATUT : seuls à porter un résumé (ADR-0048). */
const DECLARED: readonly RunStatus[] = ['OK', 'PARTIEL', 'PANNE', 'A_VALIDER', 'A_REPONDRE'];

/**
 * Quel bloc s'applique, selon l'instantané, le verdict et le parent : la politique entière, testée par table.
 * `questions` vaut pour tout verdict ; `resume` demande en plus un message final (claude) ou une sortie (script) ;
 * `retrieval` demande en plus qu'aucun arrêt ne soit demandé ; `events`, que l'issue soit écrite par ce worker.
 */
export interface BlockPolicy {
  proposals: boolean;
  questions: true;
  todo: boolean;
  agenda: boolean;
  attentes: boolean;
  resume: boolean;
  retrieval: boolean;
  releves: boolean;
  treated: boolean;
  pieces: boolean;
  events: boolean;
}

export function blocksFor(action: Pick<ClaudeAction, 'provides' | 'declenche' | 'params'>, status: RunStatus, hasParent: boolean): BlockPolicy {
  const done = status === 'OK' || status === 'PARTIEL';
  return {
    // A_VALIDER seul : le bloc `propositions` est lu sur le message final complet, avant plafonnement du CR (ADR-0005).
    proposals: status === 'A_VALIDER',
    // Questions (#29, ADR-0025) : lues pour tout verdict.
    questions: true,
    // Caches de rôle (ADR-0030, ADR-0055) : quel que soit le verdict.
    todo: action.provides === 'todo',
    agenda: action.provides === 'agenda',
    attentes: action.provides === 'attentes',
    resume: DECLARED.includes(status),
    // Rapatriement cloud (ADR-0056) : OK ou PARTIEL, run sans parent.
    retrieval: done && action.provides === 'depots' && !hasParent,
    // Relevés d'un suivi (ADR-0057) : OK, PARTIEL et A_REPONDRE, avec ou sans parent.
    releves: action.provides === 'releves' && (done || status === 'A_REPONDRE'),
    // Traitées (ADR-0031) : un instantané qui déclare un paramètre `questions`, tout verdict.
    treated: Array.isArray(action.params) && questionsParamOf(action as ClaudeAction) !== null,
    // Pièces (ADR-0053) : tout verdict sauf ECHEC, TIMEOUT et ARRETE.
    pieces: action.provides === 'pieces' && status !== 'ECHEC' && status !== 'TIMEOUT' && status !== 'ARRETE',
    // Sonde d'événements (ADR-0052) : instantané qui déclare `declenche`, OK ou PARTIEL, run sans parent.
    events: done && !hasParent && action.declenche !== undefined,
  };
}

/**
 * Résumé lu sous la ligne STATUT (ADR-0048), seulement quand le verdict vient de l'agent ou du script : `lines` est le
 * message final (claude, `maxLines` 1) ou la sortie standard (script, 5).
 */
export function readResume(status: RunStatus, lines: readonly string[] | null, maxLines: number): ResumeCheck | null {
  if (!DECLARED.includes(status) || lines === null) return null;
  return resumeAfterStatus(lines, maxLines);
}

/** Champ `resume` à écrire (absent sans phrase gardée) ; un refus ou une coupe laisse une ligne dans le transcript. */
export function resumeReading(check: ResumeCheck | null): { fields: { resume?: string }; steps: FinalStep[] } {
  if (check === null) return { fields: {}, steps: [] };
  if (check.resume === undefined) return { fields: {}, steps: [{ kind: 'line', line: `résumé écarté : ${check.refused ?? 'motif inconnu'}` }] };
  const steps: FinalStep[] = check.cut ? [{ kind: 'line', line: `résumé coupé à ${RESUME_MAX} caractères` }] : [];
  return { fields: { resume: check.resume }, steps };
}

/** Lectures dont la politique a besoin, appelées seulement quand le bloc concerné s'applique. */
export interface FinalLookups {
  /** stop.request présent : le rapatriement n'a pas lieu. */
  stopRequested(): boolean;
  readSubject(id: string): SubjectRead | null;
  /** Ids de pièces écartés par Arnaud dans les runs précédents de l'action (D302) ; appelé une fois au plus. */
  declinedPieceIds(): Set<string>;
  /** Ids des questions envoyées au run, ou à sa racine pour une suite (ADR-0031). */
  sentQuestionIds(): string[];
}

/** Relevés à ranger (ADR-0057) : entrées brutes, avertissements de l'analyse, portée. */
export interface RelevesPlan {
  entries: Record<string, unknown>[];
  warnings: string[];
  scope: string | null;
}

/** Bloc `evenements` lu (ADR-0052) : notes à écrire, table de l'instantané revérifiée (null : illisible), événements. */
export interface EventsReading {
  steps: FinalStep[];
  rules: TriggerRule[] | null;
  events: TriggerEvent[];
}

/** Départs que la sonde d'un run fini doit lancer (ADR-0052) : table de l'instantané (ou son refus) et événements du bloc. */
export interface PendingTriggers {
  sourceId: string;
  rules: TriggerRule[] | RefusedTable;
  events: TriggerEvent[];
}

export interface FinalReading {
  /** Message final tel quel s'il est un texte, sinon null (résumé, rapatriement, événements). */
  finalText: string | null;
  /** Avant le rapatriement : avertissements des questions, caches de rôle, résumé. */
  steps: FinalStep[];
  proposals: Pick<RunMeta, 'proposals' | 'proposalsError'>;
  questions: Pick<RunMeta, 'questions' | 'questionsError'>;
  resume: { resume?: string };
  retrieval: boolean;
  releves: RelevesPlan | null;
  /** Après le rangement des relevés, avant l'issue : traitées puis pièces. */
  lateSteps: FinalStep[];
  treated: Pick<RunMeta, 'treatedQuestions' | 'treatedQuestionsError'> | Record<string, never>;
  pieces: Pick<RunMeta, 'pieces' | 'piecesError'> | Record<string, never>;
  /** Null : la sonde ne lit rien (pas de `declenche`, verdict, parent). */
  events: EventsReading | null;
}

export interface FinalInput {
  action: ClaudeAction;
  meta: Pick<RunMeta, 'actionId' | 'parentRunId' | 'subjectId'>;
  /** `result` du message final de claude (ou du dépôt rapatrié). */
  message: string | undefined;
  status: RunStatus;
}

const runSubjectOf = (meta: Pick<RunMeta, 'subjectId'>): string | null =>
  typeof meta.subjectId === 'string' && SUBJECT_ID_PATTERN.test(meta.subjectId) ? meta.subjectId : null;

/** Le message final lu selon la politique : rien n'est écrit ici. */
export function readFinalMessage(input: FinalInput, lookups: FinalLookups): FinalReading {
  const { action, meta, status } = input;
  const hasParent = Boolean(meta.parentRunId);
  const policy = blocksFor(action, status, hasParent);
  const text = input.message ?? '';
  const finalText = typeof input.message === 'string' ? input.message : null;
  const steps: FinalStep[] = [];

  const parsed = policy.proposals ? parseProposals(text) : { proposals: null, error: null };
  // Aucune question trouvée n'est pas une erreur : `questionsError` ne dit que « bloc présent mais inexploitable ».
  const found = extractQuestions(text);
  for (const warning of found.warnings ?? []) steps.push({ kind: 'line', line: `questions : ${warning}` });
  if (policy.todo) steps.push(todoStep(text));
  if (policy.agenda) steps.push(feedStep('agenda', text));
  if (policy.attentes) steps.push(feedStep('attentes', text));
  const resume = resumeReading(policy.resume ? readResume(status, finalText === null ? null : finalText.split(/\r?\n/), 1) : null);
  steps.push(...resume.steps);

  const lateSteps: FinalStep[] = [];
  const treated = policy.treated ? treatedReading(text, lookups, lateSteps) : {};
  const pieces = policy.pieces ? piecesReading(text, runSubjectOf(meta), lookups, lateSteps) : {};

  return {
    finalText,
    steps,
    proposals: { proposals: parsed.proposals, proposalsError: parsed.error },
    questions: { questions: storedQuestions(found.questions), questionsError: found.absent ? null : found.error },
    resume: resume.fields,
    retrieval: policy.retrieval && !lookups.stopRequested(),
    releves: policy.releves ? relevesPlan(text, meta) : null,
    lateSteps,
    treated,
    pieces,
    events: policy.events ? eventsReading(action, meta.actionId, finalText ?? '') : null,
  };
}

/** To-do Notion (ADR-0030) : bloc exploitable → todo.json ; sinon une ligne au transcript. */
function todoStep(message: string): FinalStep {
  const base = { kind: 'cache' as const, label: 'to-do', file: TODO_FILE };
  try {
    const found = extractTodo(message);
    if (found.list === null) {
      return { ...base, skipped: found.absent ? 'to-do : aucun bloc todo dans le compte rendu, todo.json non écrit' : `to-do : bloc inexploitable (${found.error}), todo.json non écrit` };
    }
    return { ...base, content: todoFileContent(found.list) };
  } catch (error) {
    return { kind: 'note', line: `to-do : todo.json non écrit (${(error as Error).message})` };
  }
}

/** Agenda et attentes (ADR-0055) : même règle que la to-do, dans agenda.json ou attentes.json. */
function feedStep(role: 'agenda' | 'attentes', message: string): FinalStep {
  const file = role === 'agenda' ? AGENDA_FILE : ATTENTES_FILE;
  try {
    let content: object | null;
    let error: string | null;
    let absent: true | undefined;
    if (role === 'agenda') {
      const found = extractAgenda(message);
      content = found.agenda === null ? null : agendaFileContent(found.agenda);
      ({ error, absent } = found);
    } else {
      const found = extractAttentes(message);
      content = found.attentes === null ? null : attentesFileContent(found.attentes);
      ({ error, absent } = found);
    }
    if (content === null) {
      return { kind: 'cache', label: role, file, skipped: absent ? `${role} : aucun bloc ${role} dans le compte rendu, ${file} non écrit` : `${role} : bloc inexploitable (${error}), ${file} non écrit` };
    }
    return { kind: 'cache', label: role, file, content };
  } catch (error) {
    return { kind: 'note', line: `${role} : ${file} non écrit (${(error as Error).message})` };
  }
}

/**
 * Bloc `traitees` (ADR-0031) : `treatedQuestions` filtré aux ids envoyés (null sans bloc exploitable) et
 * `treatedQuestionsError` ; une note par avertissement et par id ignoré. Ne lève jamais.
 */
function treatedReading(message: string, lookups: FinalLookups, notes: FinalStep[]): Pick<RunMeta, 'treatedQuestions' | 'treatedQuestionsError'> {
  const note = (line: string) => notes.push({ kind: 'note', line });
  try {
    const parsed = parseTreated(message);
    for (const warning of parsed.warnings) note(`traitées : ${warning}`);
    if (parsed.items === null) return { treatedQuestions: null, treatedQuestionsError: parsed.error };
    const { kept, ignored } = filterTreated(parsed.items, lookups.sentQuestionIds());
    for (const ignoredId of ignored) note(`traitées : id ${ignoredId} absent des questions envoyées, ignoré`);
    return { treatedQuestions: kept, treatedQuestionsError: parsed.error };
  } catch (error) {
    note(`traitées : bloc non lu (${(error as Error).message})`);
    return { treatedQuestions: null, treatedQuestionsError: 'bloc traitees non lu' };
  }
}

/**
 * Pièces proposées (ADR-0053, D301) : une pièce dont le sujet n'existe pas, n'est pas lisible, sort de la portée du run
 * (avec un sujet de run, seul ce sujet ; sans, les seuls sujets `actif`), dont l'URL est déjà dans ses `documents` ou
 * dont le lien a été écarté lors d'un passage précédent (D302) est écartée avec une note. Ne lève jamais.
 */
function piecesReading(message: string, runSubject: string | null, lookups: FinalLookups, notes: FinalStep[]): Pick<RunMeta, 'pieces' | 'piecesError'> {
  const note = (line: string) => notes.push({ kind: 'note', line });
  try {
    const parsed = parsePieces(message);
    for (const warning of parsed.warnings) note(`pieces : ${warning}`);
    if (parsed.absent) return { pieces: [], piecesError: null };
    if (parsed.error !== null) return { pieces: [], piecesError: parsed.error };
    let declined: Set<string> | null = null;
    const kept = parsed.pieces.filter((piece) => {
      const read = lookups.readSubject(piece.subject);
      if (read === null) { note(`pieces : pièce « ${piece.title} » écartée : sujet ${piece.subject} introuvable.`); return false; }
      if (!read.ok) { note(`pieces : pièce « ${piece.title} » écartée : sujet ${piece.subject} illisible.`); return false; }
      if (runSubject !== null && piece.subject !== runSubject) { note(`pieces : pièce « ${piece.title} » écartée : sujet ${piece.subject} différent du sujet du run.`); return false; }
      if (runSubject === null && read.subject.status !== 'actif') { note(`pieces : pièce « ${piece.title} » écartée : sujet ${piece.subject} non actif.`); return false; }
      if (read.subject.documents.some((doc) => doc.url === piece.url)) { note(`pieces : pièce « ${piece.title} » écartée : URL déjà jointe au sujet ${piece.subject}.`); return false; }
      declined ??= lookups.declinedPieceIds();
      if (declined.has(piece.id)) { note(`pieces : pièce « ${piece.title} » écartée : lien déjà écarté lors d'un passage précédent.`); return false; }
      return true;
    });
    return { pieces: kept, piecesError: null };
  } catch (error) {
    note(`pieces : bloc non lu (${(error as Error).message})`);
    return { pieces: [], piecesError: 'bloc pieces non lu' };
  }
}

/** Relevés (ADR-0057) : bloc analysé ; portée : le sujet du run (`meta.subjectId`) sinon les sujets actifs. */
function relevesPlan(message: string, meta: Pick<RunMeta, 'subjectId'>): RelevesPlan {
  const parsed = parseReleves(message);
  const warnings = [...parsed.warnings];
  if (parsed.error !== null) warnings.push(parsed.error);
  return { entries: parsed.entries, warnings, scope: runSubjectOf(meta) };
}

/**
 * Champ `releves` et notes, une fois les entrées rangées par `recordReleves` (`recorded` : null sans entrée, l'erreur
 * levée sinon). Les avertissements vont au transcript et, au nombre de 20, dans `meta.releves`.
 */
export function relevesOutcome(plan: RelevesPlan, recorded: RecordResult | null | Error): { fields: Pick<RunMeta, 'releves'>; steps: FinalStep[] } {
  if (recorded instanceof Error) {
    return {
      fields: { releves: { enregistres: 0, ecartes: 0, avertissements: ['Rangement des relevés impossible.'], bilans: 0, suivis: [] } },
      steps: [{ kind: 'note', line: `releves : rangement impossible (${recorded.message})` }],
    };
  }
  const result = recorded ?? { recorded: 0, discarded: 0, bilans: 0, suivis: [], warnings: [] };
  const warnings = [...plan.warnings, ...result.warnings];
  return {
    fields: { releves: { enregistres: result.recorded, ecartes: result.discarded, avertissements: warnings.slice(0, MAX_RELEVES_WARNINGS), bilans: result.bilans, suivis: result.suivis } },
    steps: warnings.map((warning) => ({ kind: 'note', line: `releves : ${warning}` })),
  };
}

/** Table de l'instantané revérifiée, puis bloc `evenements` lu ; une table illisible ne fait rien lire. */
function eventsReading(action: ClaudeAction, sourceId: string, message: string): EventsReading {
  const rules = readTriggerTable(action.declenche, sourceId);
  if (rules === null) {
    return { steps: [{ kind: 'line', line: 'evenements : table declenche de l’instantané illisible, aucun événement lancé' }], rules: null, events: [] };
  }
  const parsed = parseEvents(message);
  const steps: FinalStep[] = parsed.warnings.map((warning) => ({ kind: 'note', line: `evenements : ${warning}` }));
  if (parsed.error !== null) steps.push({ kind: 'note', line: `evenements : ${parsed.error} Aucun événement lancé.` });
  return { steps, rules, events: parsed.events };
}

/**
 * Départs de la sonde (ADR-0052) : aucun sans table ou sans événement. L'instantané est une donnée modifiable : la table
 * doit être celle de l'action courante du registre (`currentTable`, appelée seulement s'il y a des événements), sinon
 * chaque événement part refusé.
 */
export function planDepartures(reading: EventsReading, sourceId: string, currentTable: () => TriggerRule[] | null): { steps: FinalStep[]; pending: PendingTriggers | null } {
  if (reading.rules === null || reading.events.length === 0) return { steps: [], pending: null };
  const current = currentTable();
  if (current === null || !sameTriggerTable(reading.rules, current)) {
    return {
      steps: [{ kind: 'line', line: `evenements : ${TABLE_MISMATCH_REASON}, aucun événement lancé` }],
      pending: { sourceId, rules: { refused: TABLE_MISMATCH_REASON }, events: reading.events },
    };
  }
  return { steps: [], pending: { sourceId, rules: reading.rules, events: reading.events } };
}

/**
 * Rapatriement en échec (ADR-0056) : un OK passe en PARTIEL, avec la liste ; un compte rendu cloud perdu ne doit pas
 * passer pour une vérification silencieuse. Rend l'issue et la section à ajouter au CR.
 */
export function retrievalVerdict(outcome: { status: RunStatus; cause: string | null }, problems: readonly string[]): { outcome: { status: RunStatus; cause: string | null }; section: string } {
  const next = problems.length > 0 && outcome.status === 'OK'
    ? { ...outcome, status: 'PARTIEL' as const, cause: problems.length > 1 ? `${problems.length} rapatriements en échec` : 'un rapatriement en échec' }
    : outcome;
  const section = problems.length === 0 ? '' : `\n\n## Rapatriements en échec\n\n${problems.map((line) => `- ${line}`).join('\n')}\n`;
  return { outcome: next, section };
}
