// Issue d'un geste qui lance un run (#200) : lancé, doublon, précondition, paramètres refusés, trop long, saturé,
// indisponible, injoignable, et le message de chaque geste. Pendant de `src/server/run-gestures.ts` (#195) : le serveur
// traduit une issue en HTTP, ce module relit le HTTP en issue puis en phrase. Pur, sans DOM ni classe d'erreur : une
// `ApiError` convient, un objet de test aussi.

/** Erreur de l'API vue de loin : statut et message, plus `runId`, `reason`, `code` quand le serveur les donne. */
export interface LaunchErrorLike {
  status: number;
  message: string;
  runId?: string | null;
  reason?: string | null;
  code?: string | null;
}

/** Champs communs d'un refus : statut (-1 hors API), message, et ce que le serveur a dit en plus. */
interface RefusalFields {
  status: number;
  message: string;
  runId: string | null;
  reason: string | null;
  code: string | null;
}

/**
 * Issue typée d'un lancement : `launched` (202), `duplicate` (409 avec le run en cours), `precondition` (autre 409),
 * `params` (400), `too-long` (413), `saturated` (429), `unavailable` (503), `unreachable` (statut 0 : serveur
 * injoignable), `refused` (tout autre statut), `error` (pas une erreur de l'API ; `known` : c'est une `Error`).
 */
export type LaunchIssue =
  | { kind: 'launched'; id: string }
  | ({ kind: 'duplicate' | 'precondition' | 'params' | 'too-long' | 'saturated' | 'unavailable' | 'unreachable' | 'refused' } & RefusalFields)
  | ({ kind: 'error'; known: boolean } & RefusalFields);

export type LaunchRefusal = Exclude<LaunchIssue, { kind: 'launched' }>;

const isErrorLike = (err: unknown): err is LaunchErrorLike =>
  typeof err === 'object' && err !== null && typeof (err as { status?: unknown }).status === 'number' && typeof (err as { message?: unknown }).message === 'string';

/** Lit un refus : la forme d'une erreur de l'API (statut numérique et message), sinon une erreur quelconque. */
export function launchIssueOf(err: unknown): LaunchRefusal {
  if (!isErrorLike(err)) {
    return { kind: 'error', known: err instanceof Error, status: -1, message: err instanceof Error ? err.message : String(err), runId: null, reason: null, code: null };
  }
  const fields: RefusalFields = { status: err.status, message: err.message, runId: err.runId ?? null, reason: err.reason ?? null, code: err.code ?? null };
  switch (err.status) {
    case 0: return { kind: 'unreachable', ...fields };
    case 400: return { kind: 'params', ...fields };
    // Doublon : un run en cours désigné (chaîne non vide) ; sinon une précondition, `runId` gardé tel quel.
    case 409: return { kind: fields.runId ? 'duplicate' : 'precondition', ...fields };
    case 413: return { kind: 'too-long', ...fields };
    case 429: return { kind: 'saturated', ...fields };
    case 503: return { kind: 'unavailable', ...fields };
    default: return { kind: 'refused', ...fields };
  }
}

/**
 * Gestes qui lancent un run, chacun avec ses phrases : `replay` et `continue` (page du run), `authorize` (propositions,
 * aussi pour le refus), `answers` (réponses aux questions), `send` (« Envoyer à… »), `step-launch` et `step-replay`
 * (frise d'un sujet), `prep` (préparation d'une réunion, Aujourd'hui), `pieces` (tri des pièces proposées).
 */
export type LaunchGesture = 'replay' | 'continue' | 'authorize' | 'answers' | 'send' | 'step-launch' | 'step-replay' | 'prep' | 'pieces';

/** Ce qu'un refus dit à l'écran : la phrase, le run en cours à ouvrir (doublon), le formulaire prérempli à ouvrir (400). */
export interface LaunchFailure {
  message: string;
  runId: string | null;
  form: boolean;
}

const sentence = (text: string): string => text.replace(/[.\s]+$/u, '');
const saturated = (message: string): string => `Trop de runs en cours : ${sentence(message)}. Réessayer dans un instant.`;
const unavailable = (message: string): string => `Lancement indisponible : ${sentence(message)}. Réessayer dans un instant.`;

/** Raisons par code des refus 409 de l'envoi, quand le serveur n'en donne pas. */
const SEND_REASONS: Record<string, string> = {
  locked: 'ces questions sont déjà envoyées à une révision : la valider ou la classer d’abord',
  sent: 'ces questions sont déjà envoyées à une révision : la valider ou la classer d’abord',
  'not-final': 'ce run n’est pas fini',
  refused: 'les questions sont classées sans réponse : annuler le classement d’abord',
  'already-answered': 'ces réponses sont déjà envoyées : une suite est en cours ou terminée',
  'no-question': 'aucune question ouverte à envoyer',
  'answers-unreadable': 'reponses.json illisible : le supprimer ou le corriger avant d’envoyer',
  busy: 'un envoi ou une réponse de ce run est déjà en cours : réessayer dans un instant',
  'cli-refused': 'le lancement a été refusé',
};

/** Refus 409 « les propositions ont changé depuis leur affichage » (empreinte différente). */
export function proposalsChanged(issue: LaunchRefusal): boolean {
  return issue.kind !== 'error' && issue.status === 409 && (/chang|stale|fingerprint|empreinte/iu.test(issue.code ?? '') || /chang/iu.test(issue.reason ?? ''));
}

/** Consigne générée trop longue (413 `prompt-too-long`) : la raison du serveur, sinon son message ; null pour tout autre refus. */
export function promptTooLong(issue: LaunchRefusal): string | null {
  if (issue.kind !== 'too-long' || issue.code !== 'prompt-too-long') return null;
  return issue.reason ?? issue.message;
}

const plain = (message: string, runId: string | null = null, form = false): LaunchFailure => ({ message, runId, form });

/** Phrase d'un refus pour un geste : mot pour mot celle de l'écran qui la montrait avant #200. */
export function launchFailure(err: unknown, gesture: LaunchGesture): LaunchFailure {
  const issue = launchIssueOf(err);
  switch (gesture) {
    case 'replay':
    case 'continue': {
      if (issue.kind === 'error') return plain(issue.message);
      if (issue.kind === 'duplicate') return plain(gesture === 'continue' ? 'Une suite de ce run tourne déjà.' : 'Un run identique tourne déjà.', issue.runId);
      if (issue.kind === 'precondition' && issue.reason) return plain(`${gesture === 'continue' ? 'Continuer' : 'Rejouer'} impossible : ${issue.reason}.`);
      if (gesture === 'replay' && issue.kind === 'params') return plain(`Paramètres refusés : ${issue.message}`, null, true);
      return plain(issue.message);
    }
    case 'authorize': {
      if (proposalsChanged(issue)) return plain('Les propositions ont changé depuis leur affichage. Les relire avant de recocher.');
      if (issue.kind === 'error') return plain(issue.message);
      if (issue.kind === 'duplicate') return plain('Une suite autorisée de ce run existe déjà.', issue.runId);
      if (issue.kind === 'precondition' && issue.reason) return plain(`Autoriser impossible : ${sentence(issue.reason)}.`);
      if (issue.kind === 'too-long') return plain('Précision trop longue : 8 Ko au plus.');
      if (issue.kind === 'saturated') return plain(saturated(issue.message));
      if (issue.kind === 'unavailable') return plain(unavailable(issue.message));
      return plain(issue.message);
    }
    case 'answers': {
      if (issue.kind === 'error') return plain(issue.message);
      if (issue.kind === 'duplicate') return plain('Une suite de ce run tourne déjà.', issue.runId);
      if (issue.kind === 'precondition' && issue.reason) return plain(`Envoi impossible : ${sentence(issue.reason)}.`);
      const tooLong = promptTooLong(issue);
      if (tooLong !== null) return plain(`Envoi impossible : ${sentence(tooLong)}.`);
      if (issue.kind === 'too-long') return plain('Note trop longue : 8 Ko au plus.');
      if (issue.kind === 'saturated') return plain(saturated(issue.message));
      if (issue.kind === 'unavailable') return plain(unavailable(issue.message));
      return plain(issue.message);
    }
    case 'send': {
      if (issue.kind === 'error') return plain(issue.message);
      if (issue.kind === 'duplicate') return plain('Un envoi identique tourne déjà.', issue.runId);
      if (issue.kind === 'precondition' && issue.code === 'questions-changed') {
        return plain('Les questions de ce run ont changé depuis leur affichage : le détail est relu, vérifier puis renvoyer.');
      }
      if (issue.kind === 'precondition') {
        const why = issue.reason ?? (issue.code !== null && Object.hasOwn(SEND_REASONS, issue.code) ? SEND_REASONS[issue.code] : issue.message);
        return plain(`Envoi impossible : ${sentence(why)}.`);
      }
      if (issue.kind === 'too-long') return plain(`Envoi impossible : ${sentence(issue.reason ?? 'le texte à envoyer est trop long')}.`);
      if (issue.kind === 'saturated') return plain(saturated(issue.message));
      if (issue.kind === 'unavailable') return plain(unavailable(issue.message));
      return plain(issue.message);
    }
    case 'step-launch':
    case 'step-replay': {
      // Frise : un `runId` présent, même vide, vaut doublon (lecture d'avant #200, gardée).
      if (issue.status === 409 && issue.runId !== null) return plain('Un run identique tourne déjà.', issue.runId);
      if (issue.kind === 'precondition' && issue.reason) {
        return plain(`${gesture === 'step-launch' ? 'Lancement' : 'Rejouer'} impossible : ${sentence(issue.reason)}.`);
      }
      if (issue.kind === 'params') return plain(`Paramètres refusés : ${issue.message}`, null, true);
      return plain(issue.message);
    }
    case 'prep':
      return plain(issue.kind === 'error' && !issue.known ? 'Erreur inattendue.' : issue.message);
    case 'pieces':
      return plain(issue.kind === 'saturated' ? 'Trop de lancements en cours : réessayer dans un instant.' : issue.message);
  }
}

/** Titres d'un refus au lancement depuis la fiche ou la palette : le code HTTP dit ce qui s'est passé. */
const TITLES: Record<number, string> = {
  0: 'Serveur injoignable',
  400: 'Paramètres refusés',
  409: 'Déjà en cours',
  413: 'Valeur trop longue',
  415: 'Requête mal formée',
  422: 'Action non lançable',
  429: 'Trop de lancements en même temps',
  500: 'Run créé, mais le worker n’a pas démarré',
  503: 'Le CLI ne répond pas',
};

/** Titre d'un refus au lancement ; « Lancement impossible » hors API ou pour un statut sans titre. */
export function launchTitle(issue: LaunchRefusal): string {
  return issue.kind === 'error' ? 'Lancement impossible' : TITLES[issue.status] ?? 'Lancement impossible';
}
