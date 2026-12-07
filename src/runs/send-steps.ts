// Contrôles avant l'envoi des questions d'un run (issue #197, ADR-0031) : chaque étape s'écrit une fois, sur une « source
// de l'origine » que deux adapters remplissent : l'index en mémoire du serveur (refus rapide, `src/server/view.ts`) et
// les fichiers relus par le CLI (`src/runs/send-guard.ts`), qui fait foi sous le verrou de la file (ADR-0011).
// Chaque adapter garde son ordre et ses messages : `SERVER_SEND_ORDER` et les ordres du CLI sont côte à côte ici. Écart E5
// de #197 tranché le 7 décembre 2026 : la règle du serveur (suite automatique `geste: 'repondre'`) vaut aussi pour le CLI.
// Les sources sont paresseuses : une étape non atteinte ne lit rien.

import type { AnswersFile } from './answers.ts';
import { questionsFingerprint } from './questions.ts';
import type { Question } from './questions.ts';
import { isLocked, openQuestionIds } from './sends.ts';
import type { SendState, SendView } from './sends.ts';
import { isFinal, RETRYABLE } from './status.ts';
import type { RunStatus } from './status.ts';

/** Ce que les étapes lisent de l'origine d'un envoi. */
export interface OriginSource {
  status: RunStatus;
  /** Questions relues du meta.json (jamais du CR) ; null si absentes ou illisibles. Appelée plusieurs fois : à mémoriser. */
  questions: () => Question[] | null;
  /** Envois qui comptent pour le verrou et les questions ouvertes (le CLI, avant le verrou, n'y met que les envois réglés). */
  sends: () => SendView[];
  /** Classement sans réponse posé sur l'origine (marque `decision` refusée, lue à la façon de l'adapter). */
  refused: () => boolean;
  /** Brouillon `reponses.json` : absent (file null), lisible, ou illisible. */
  draft: () => { file: AnswersFile | null; unreadable: boolean };
  /** Statut d'un run (la suite d'un envoi par Continuer) ; null s'il est introuvable ou illisible. */
  childStatus: (runId: string) => RunStatus | null;
  /**
   * Suite automatique `geste: 'repondre'` (ADR-0047) qui n'a pas fini en état technique : son id, sinon null ;
   * `{ unreadable }` si les suites ne peuvent pas être vérifiées (échec fermé des fichiers : refus).
   */
  automaticAnswer: () => string | null | { unreadable: string };
}

export type SendStep =
  | 'not-final' | 'no-questions' | 'no-exploitable' | 'questions-changed' | 'locked' | 'refused' | 'answers-unreadable'
  | 'already-answered' | 'auto-answered' | 'no-open';

/**
 * Premier refus : l'étape, le run qu'elle désigne (`locked` : cible du dernier envoi ; `auto-answered` : la suite), pour
 * `locked` l'état du dernier envoi, pour `auto-answered` la raison d'une lecture impossible (`unreadable`).
 */
export interface SendRefusal { step: SendStep; runId: string | null; lockState?: SendState | null; unreadable?: string }

/** Ordre du serveur (POST /send, pré-contrôle depuis l'index). */
export const SERVER_SEND_ORDER: readonly SendStep[] = [
  'not-final', 'no-questions', 'no-exploitable', 'questions-changed', 'locked', 'refused', 'already-answered', 'auto-answered',
  'answers-unreadable', 'no-open',
];

/**
 * Ordre du CLI (`prepareSend`, contrôles 2, 4 et 5 de l'ADR-0031) : le contrôle 3 (action cible) se fait entre
 * `no-questions` et `questions-changed`, hors de la source ; le verrou (`locked`) se juge sous le verrou de la file
 * (`sendGuard`). La suite automatique vient après les réponses parties, comme au serveur.
 */
export const CLI_SEND_ORDER_BEFORE_TARGET: readonly SendStep[] = ['not-final', 'no-questions'];
export const CLI_SEND_ORDER_AFTER_TARGET: readonly SendStep[] = [
  'questions-changed', 'no-exploitable', 'no-open', 'refused', 'answers-unreadable', 'already-answered', 'auto-answered',
];

/** Une étape : null si elle passe, sinon le refus. Seules les étapes qui en ont besoin lisent la source. */
function check(step: SendStep, source: OriginSource, expect: string | undefined): SendRefusal | null {
  const fail = (runId: string | null = null): SendRefusal => ({ step, runId });
  switch (step) {
    case 'not-final':
      return isFinal(source.status) ? null : fail();
    case 'no-questions':
      return source.questions() === null ? fail() : null;
    case 'no-exploitable':
      return source.questions()?.some((question) => question.issue === null) ? null : fail();
    case 'questions-changed': {
      const questions = source.questions();
      return questions !== null && questionsFingerprint(questions) === expect ? null : fail();
    }
    case 'locked': {
      const lock = isLocked(source.sends());
      return lock.locked ? { ...fail(lock.targetRunId), lockState: lock.state } : null;
    }
    case 'refused':
      return source.status === 'A_REPONDRE' && source.refused() ? fail() : null;
    case 'answers-unreadable':
      return source.draft().unreadable ? fail() : null;
    case 'already-answered': {
      // Réponses parties par Continuer : refus tant que leur suite n'a pas fini en état technique (introuvable : refus).
      const { file } = source.draft();
      if (file === null || file.sentAt === null) return null;
      const child = file.childRunId === null ? null : source.childStatus(file.childRunId);
      return child !== null && RETRYABLE.includes(child) ? null : fail();
    }
    case 'auto-answered': {
      const automatic = source.automaticAnswer();
      if (automatic === null) return null;
      return typeof automatic === 'string' ? fail(automatic) : { ...fail(), unreadable: automatic.unreadable };
    }
    case 'no-open': {
      const questions = source.questions();
      return questions !== null && openQuestionIds(questions, source.sends()).length > 0 ? null : fail();
    }
  }
}

/** Premier refus dans l'ordre donné, sinon null. `expect` : empreinte attendue des questions. */
export function firstSendRefusal(order: readonly SendStep[], source: OriginSource, expect?: string): SendRefusal | null {
  for (const step of order) {
    const refusal = check(step, source, expect);
    if (refusal !== null) return refusal;
  }
  return null;
}

/** Lecture faite une fois, au premier appel (sources paresseuses). */
export function once<T>(read: () => T): () => T {
  let done = false;
  let value: T;
  return () => {
    if (!done) {
      value = read();
      done = true;
    }
    return value;
  };
}
