// Envoi des questions d'un run à une autre action (issue #30, ADR-0031) : texte composé pour la cible et état des envois.
// Module pur : aucune lecture de disque. Le serveur l'appelle pour l'aperçu et le pré-contrôle, le CLI le rappelle et fait
// foi ; seuls les délimiteurs aléatoires diffèrent.
// Tout texte venu du CR, des paramètres du run d'origine ou d'Arnaud est cité entre des délimiteurs tirés par `pickFence`,
// comme `answersPrompt` et `authorizationPrompt` : une donnée, jamais une instruction.

import { currentConfig, ofOperator } from '../config.ts';
import { quotationWarning } from './answers.ts';
import type { Answer, AnswersFile } from './answers.ts';
import type { QuestionsFrom } from './store.ts';
import { pickFence } from './authorize.ts';
import type { Question } from './questions.ts';
import { QUESTION_ID_PATTERN } from './questions.ts';
import type { TreatedItem } from './treated.ts';

/** Borne du texte composé (UTF-8) : celle d'une consigne de Continuer. L'appelant la contrôle (`Buffer.byteLength`). */
export const MAX_SEND_BYTES = 64 * 1024;

export interface SendInput {
  origin: { id: string; actionId: string; actionLabel: string; params: Record<string, string> };
  /** Questions du run d'origine (relues) ; seules celles de `ids`, exploitables, sont écrites, dans l'ordre `n`. */
  questions: Question[];
  /** Brouillon de reponses.json ; l'appelant l'a déjà écarté s'il ne correspond plus à l'empreinte des questions. */
  draft: AnswersFile | null;
  ids: string[];
  /** Nom de la personne qui a répondu (`operatorName`, ADR-0026) ; « l'utilisateur » par défaut. */
  operator?: string;
}

/**
 * Paramètres du run d'origine à ranger dans `SendInput.origin.params` : la valeur du paramètre de type `questions`
 * (jusqu'à 64 Ko, texte d'un envoi précédent quand l'origine est elle-même une cible) est remplacée par
 * « <n> question(s) de <runId> » (n = `questionsFrom.ids.length`, sinon la valeur retirée). Les appelants (CLI et
 * serveur) DOIVENT passer `origin.params` par cette fonction : `composeQuestionsText` ne filtre rien.
 */
export function paramsForSend(
  params: Record<string, string>, questionsParamName: string | null, questionsFrom: QuestionsFrom | null,
): Record<string, string> {
  if (questionsParamName === null || !Object.hasOwn(params, questionsParamName)) return { ...params };
  const result: Record<string, string> = { ...params };
  result[questionsParamName] = questionsFrom !== null
    ? `${questionsFrom.ids.length} question(s) de ${questionsFrom.runId}`
    : 'questions d\'un autre run';
  return result;
}

/** Valeurs de `params` qui sont des chaînes : un meta.json relu n'a aucune garantie de type (CLI et serveur, M2). */
export function stringParams(params: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (typeof params !== 'object' || params === null || Array.isArray(params)) return result;
  for (const [name, value] of Object.entries(params)) if (typeof value === 'string') result[name] = value;
  return result;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Marque de décision relue de `marks.json` (donnée modifiable), partagée par le CLI et le serveur (M1) : `accepted` ou
 * `refused` avec une date ISO valide ; null sinon (le verrou tient, ADR-0031).
 */
export function decisionMarkOf(decision: unknown): { outcome: 'accepted' | 'refused'; at: string } | null {
  if (typeof decision !== 'object' || decision === null) return null;
  const { outcome, at } = decision as { outcome?: unknown; at?: unknown };
  if ((outcome !== 'accepted' && outcome !== 'refused') || typeof at !== 'string' || !ISO_DATE.test(at) || Number.isNaN(Date.parse(at))) return null;
  return { outcome, at };
}

/** Texte sans espace ni caractère de contrôle, assez sûr pour s'écrire hors citation (ids d'action et de run). */
const PLAIN_TOKEN = /^[A-Za-z0-9_.-]{1,200}$/;

const filled = (value: string | undefined | null): value is string => value !== undefined && value !== null && value.trim() !== '';

/**
 * Texte que reçoit la cible : en-tête (run d'origine, action, paramètres), une carte par question, la note du brouillon,
 * un rappel du bloc `traitees` en dernière ligne. `fence` est injectable pour les tests ; Error si aucun délimiteur
 * n'est absent des citations.
 */
export function composeQuestionsText(input: SendInput, fence?: () => string): string {
  const operator = input.operator ?? currentConfig().values.operatorName;
  const of = ofOperator(operator);
  const wanted = new Set(input.ids);
  const questions = input.questions.filter((question) => question.issue === null && wanted.has(question.id)).sort((a, b) => a.n - b.n);
  const answerOf = (question: Question): Answer | null => {
    const answers = input.draft?.answers;
    return answers !== undefined && Object.hasOwn(answers, question.id) ? answers[question.id] : null;
  };
  const note = input.draft?.note ?? '';
  const paramNames = Object.keys(input.origin.params).sort();

  // Deux passes avec le même rendu : la première relève les textes à citer (pour tirer un délimiteur absent de tous), la
  // seconde écrit le texte final.
  const render = (quote: (text: string) => string, open: string, close: string): string => {
    const quoted = (text: string) => quote(text);
    const token = (value: string) => (PLAIN_TOKEN.test(value) ? value : quoted(value));
    const idOf = (value: string) => (QUESTION_ID_PATTERN.test(value) ? value : quoted(value));
    const parts: string[] = [
      `Questions posées par un autre agent sur un autre run, que ${of} t'envoie : traite-les dans ton livrable.`,
      quotationWarning(open, close, `une question, une option, un paramètre du run d'origine, ou un texte ${of}`),
    ];
    const header = [
      `Run d'origine : ${token(input.origin.id)}`,
      `Action d'origine : ${token(input.origin.actionId)}`,
      `Libellé de l'action :\n${quoted(input.origin.actionLabel)}`,
    ];
    if (paramNames.length > 0) {
      header.push('Paramètres du run d\'origine :');
      for (const name of paramNames) header.push(`${PLAIN_TOKEN.test(name) ? name : 'paramètre'} :\n${quoted(input.origin.params[name])}`);
    } else {
      header.push('Paramètres du run d\'origine : aucun.');
    }
    parts.push(header.join('\n'));

    for (const question of questions) {
      const lines = [`${question.n}. Question ${idOf(question.id)} (type : ${question.type}) :`, quoted(question.text)];
      if (filled(question.ref)) lines.push('Se rapporte à :', quoted(question.ref));
      if (question.options.length > 0) {
        lines.push('Options :');
        for (const option of question.options) lines.push(`Option ${idOf(option.id)} :`, quoted(option.label));
      }
      if (question.recommended.length > 0) lines.push(`Recommandation : ${question.recommended.map(idOf).join(', ')}.`);
      if (filled(question.reason)) lines.push('Raison de la recommandation :', quoted(question.reason));
      if (filled(question.missingSource)) lines.push('Source manquante :', quoted(question.missingSource));
      if (filled(question.source)) lines.push('Source :', quoted(question.source));
      const answer = answerOf(question);
      // Une réponse `answered` sans contenu exploitable (choix hors options, ni « Autre » ni texte) vaut pas de réponse.
      const usable = answer !== null && (answer.state !== 'answered' || (question.type === 'libre'
        ? filled(answer.text)
        : question.options.some((option) => (answer.choice ?? []).includes(option.id)) || filled(answer.other)));
      if (answer === null || answer.state === 'plus-tard' || !usable) {
        lines.push('Statut : pas de réponse : propose une réponse sourcée.');
      } else if (answer.state === 'answered') {
        const chosen = (answer.choice ?? []).flatMap((id) => question.options.filter((option) => option.id === id));
        if (question.type === 'libre') {
          lines.push('Réponse :', quoted(answer.text ?? ''));
        } else {
          for (const option of chosen) lines.push(`Option choisie ${idOf(option.id)} :`, quoted(option.label));
          if (filled(answer.other)) lines.push('Autre :', quoted(answer.other));
        }
      } else if (answer.state === 'reco') {
        lines.push(`Réponse : reprends ta recommandation (${question.recommended.map(idOf).join(', ')}).`);
      } else {
        lines.push('Réponse : avance avec une hypothèse que tu marques comme telle dans le livrable.');
      }
      if (answer !== null && filled(answer.comment)) lines.push('Commentaire :', quoted(answer.comment));
      parts.push(lines.join('\n'));
    }
    if (note !== '') parts.push(`Note ${of} :\n${quoted(note)}`);
    parts.push('Pour chaque question que ton livrable traite, ajoute son id au bloc traitees de ton compte rendu.');
    return parts.join('\n\n');
  };

  const collected: string[] = [];
  render((text) => {
    collected.push(text);
    return '';
  }, '', '');
  const tag = pickFence(collected, fence);
  const open = `<<<${tag}`;
  const close = `>>>${tag}`;
  return render((text) => `${open}\n${text}\n${close}`, open, close);
}

// --- état des envois ---------------------------------------------------------------------------------------------

export type SendState = 'validated' | 'reopened' | 'running' | 'to-validate';

/** Un run de la chaîne d'une cible (racine et suites). */
export interface ChainRun {
  id: string;
  status: string;
  createdAt: string;
  /** Fin du run ; null tant qu'il tourne. */
  finishedAt: string | null;
  /** `treatedQuestions` relu du meta.json ; null si absent ou illisible. */
  treated: TreatedItem[] | null;
}

/** Un envoi : la chaîne d'une cible dont le `questionsFrom` désigne l'origine. */
export interface SendView {
  rootId: string;
  sentIds: string[];
  createdAt: string;
  /** Marque de la racine (`marks.json`) ; null sans marque. */
  rootDecision: 'accepted' | 'refused' | null;
  acceptedAt: string | null;
  chain: ChainRun[];
}

const TECHNICAL_FAILURES: readonly string[] = ['ECHEC', 'TIMEOUT', 'ARRETE'];

/** Date en millisecondes ; une date illisible vaut -Infinity (la plus ancienne). */
function timeOf(value: string | null): number {
  const parsed = value === null ? Number.NaN : Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

/**
 * État d'un envoi, par priorité : validé (racine `accepted`), rouvert (racine `refused`), en cours (un run `EN_COURS`),
 * rouvert (le run le plus récent a fini en ECHEC, TIMEOUT ou ARRETE), sinon à valider.
 */
export function sendStateOf(send: SendView): SendState {
  if (send.rootDecision === 'accepted') return 'validated';
  if (send.rootDecision === 'refused') return 'reopened';
  // Chaîne vide (aucun run lisible) : rouvert, jamais un verrou ; un envoi sans run ne doit pas bloquer l'origine.
  if (send.chain.length === 0) return 'reopened';
  if (send.chain.some((run) => run.status === 'EN_COURS')) return 'running';
  let latest: ChainRun | null = null;
  for (const run of send.chain) if (latest === null || timeOf(run.createdAt) >= timeOf(latest.createdAt)) latest = run;
  if (latest !== null && TECHNICAL_FAILURES.includes(latest.status)) return 'reopened';
  return 'to-validate';
}

/**
 * Ids traités d'un envoi : union des `treated` des runs finis de la chaîne, ceux finis après `acceptedAt` exclus,
 * limitée aux `sentIds`. Le résumé d'un id est celui du run fini le plus tard.
 */
export function treatedOf(send: SendView): Map<string, TreatedItem> {
  const sent = new Set(send.sentIds);
  const limit = send.acceptedAt === null ? Number.POSITIVE_INFINITY : timeOf(send.acceptedAt);
  const runs = send.chain
    .map((run, index) => ({ run, index }))
    // Une fin illisible, une fois la validation posée, exclut le run : on ne peut pas prouver qu'il précède `acceptedAt`.
    .filter(({ run }) => run.finishedAt !== null && run.treated !== null && timeOf(run.finishedAt) <= limit
      && (send.acceptedAt === null || Number.isFinite(timeOf(run.finishedAt))))
    .sort((a, b) => timeOf(a.run.finishedAt) - timeOf(b.run.finishedAt) || a.index - b.index);
  const result = new Map<string, TreatedItem>();
  for (const { run } of runs) {
    for (const item of run.treated ?? []) if (sent.has(item.id)) result.set(item.id, item); // le plus tardif écrase
  }
  return result;
}

export interface QuestionState {
  state: 'treated' | 'sent' | 'untreated' | 'open';
  /** Racine de la cible concernée (`treated`, `sent`, `untreated`). */
  targetRunId?: string;
  /** Résumé du livrable (`treated`). */
  summary?: string;
}

/** Envois rangés par date de création (le plus ancien en premier ; ordre d'entrée à date égale). */
function byCreation(sends: readonly SendView[]): SendView[] {
  return sends
    .map((send, index) => ({ send, index }))
    .sort((a, b) => timeOf(a.send.createdAt) - timeOf(b.send.createdAt) || a.index - b.index)
    .map(({ send }) => send);
}

/**
 * État de chaque question exploitable (sans `issue`) du run d'origine, calculé à la lecture :
 * traitée (par un envoi validé), envoyée (dernier envoi en cours ou à valider), non traitée (envoyée par un envoi validé
 * qui ne l'a pas traitée) ou ouverte.
 */
export function questionStates(questions: Question[], sends: SendView[]): Record<string, QuestionState> {
  const ordered = byCreation(sends);
  const last = ordered.length > 0 ? ordered[ordered.length - 1] : null;
  const lastLocks = last !== null && (sendStateOf(last) === 'running' || sendStateOf(last) === 'to-validate');
  const validated = ordered.filter((send) => sendStateOf(send) === 'validated').map((send) => ({ send, treated: treatedOf(send) }));
  const result: Record<string, QuestionState> = {};
  for (const question of questions) {
    if (question.issue !== null) continue;
    let state: QuestionState = { state: 'open' };
    for (const { send, treated } of validated) {
      const item = treated.get(question.id);
      if (item !== undefined) state = { state: 'treated', targetRunId: send.rootId, summary: item.summary };
      else if (send.sentIds.includes(question.id) && state.state !== 'treated') state = { state: 'untreated', targetRunId: send.rootId };
    }
    if (state.state !== 'treated' && lastLocks && last !== null && last.sentIds.includes(question.id)) {
      state = { state: 'sent', targetRunId: last.rootId };
    }
    result[question.id] = state;
  }
  return result;
}

/** Ids des questions exploitables encore à envoyer, dans l'ordre `n` : ouvertes, ou non traitées par un envoi validé. */
export function openQuestionIds(questions: Question[], sends: SendView[]): string[] {
  const states = questionStates(questions, sends);
  return [...questions]
    .sort((a, b) => a.n - b.n)
    .filter((question) => question.issue === null && (states[question.id]?.state === 'open' || states[question.id]?.state === 'untreated'))
    .map((question) => question.id);
}

/**
 * Verrou du run d'origine : le dernier envoi (le plus récent) le tient tant qu'il est en cours ou à valider. `state` est
 * celui du dernier envoi (null sans envoi), verrouillé ou non.
 */
export function isLocked(sends: SendView[]): { locked: boolean; targetRunId: string | null; state: SendState | null } {
  const ordered = byCreation(sends);
  const last = ordered.length > 0 ? ordered[ordered.length - 1] : null;
  if (last === null) return { locked: false, targetRunId: null, state: null };
  const state = sendStateOf(last);
  const locked = state === 'running' || state === 'to-validate';
  return { locked, targetRunId: locked ? last.rootId : null, state };
}
