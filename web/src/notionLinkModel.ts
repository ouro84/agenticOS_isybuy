// Logique pure du bloc Notion d'un sujet (#38, ADR-0037, maquette cycle-notion, placement 1 « dans l'en-tête ») :
// la ligne qui change avec l'état, ses libellés, la plaque Notion rattachée, la lecture des refus des routes `propose` et `link`.
// Aucun accès au DOM ni au réseau : tout se teste sans navigateur.
import { urlProblem } from './createSubjectModel.ts';
import { decidePath } from './decideModel.ts';
import type { NotionItemView, NotionLinkState } from './api.ts';

/** Avertissement de D163 : une suite autorisée en échec a pu créer la page. */
export const FAILED_CONTINUATION_WARNING = 'La suite a échoué : vérifiez dans Notion qu’aucune page n’a été créée avant de reproposer.';

export const PROPOSE_LABEL = 'Proposer dans Notion';

export type NotionLineKind = 'proposable' | 'en-cours' | 'a-decider' | 'a-rattacher' | 'indisponible';

/** Ce que la ligne affiche : jamais calculé dans le composant. `null` : aucune ligne (rien à proposer, ou déjà rattaché). */
export interface NotionLineView {
  kind: NotionLineKind;
  /** Statut qui teinte la ligne (pastille et filet) ; null : ligne neutre. */
  status: 'EN_COURS' | 'A_VALIDER' | 'OK' | null;
  /** Intitulé en gras, sans pictogramme. */
  title: string;
  /** Phrase d'explication ; null si l'intitulé suffit. */
  text: string | null;
  /** Avertissement de D163 ; null hors suite en échec. */
  warning: string | null;
  /** Bouton « Proposer dans Notion ». */
  propose: boolean;
  /** Run vers lequel pointe le lien de la ligne (suivre, décider, voir le CR en échec) ; null sans lien. */
  runId: string | null;
  runLabel: string | null;
  /** Chemin du lien quand il ne mène pas à la page du run (D193 : `/runs?view=a-decider&run=<id>`, par `decidePath`) ; null : lien vers le run. */
  runTo: string | null;
  /** Unique URL candidate du CR : bouton « Rattacher à ». */
  candidateUrl: string | null;
  /** Champ de saisie de l'URL (aucune candidate, ou plusieurs). */
  askUrl: boolean;
  /**
   * Sujet simplement local (#131) : rien n'est en cours ni refusé, la ligne se réduit à la pastille « sans Notion ·
   * Proposer dans Notion » de l'en-tête, l'explication en infobulle. Tout autre état garde sa ligne.
   */
  compact: boolean;
}

export interface NotionLineOptions {
  /** Date lisible d'un ISO ; injectée pour garder le module pur. */
  formatDate: (iso: string) => string;
}

export function notionLineView(link: NotionLinkState | undefined | null, options: NotionLineOptions): NotionLineView | null {
  const { formatDate } = options;
  if (!link || link.kind === 'lie') return null;
  if (link.kind === 'indisponible' && !link.reason) return null;
  const base = { warning: null, propose: false, runId: null, runLabel: null, runTo: null, candidateUrl: null, askUrl: false, text: null, compact: false };
  switch (link.kind) {
    case 'indisponible':
      // Valeur `notion` illisible : proposer risquerait un doublon, le motif dit quoi corriger.
      return { ...base, kind: 'indisponible', status: null, title: 'Proposition impossible', text: link.reason ?? null };
    case 'proposable': {
      const failed = link.failedRunId !== null;
      // D163 : seule une suite autorisée a pu créer la page ; le serveur le dit (`failedIsContinuation`), vrai par prudence s'il se tait.
      const warn = failed && link.failedIsContinuation !== false;
      const candidate = link.candidate?.url ?? null;
      const refused = link.refusedAt !== null;
      return {
        ...base,
        kind: 'proposable',
        status: null,
        title: failed ? 'Proposition non aboutie' : refused ? `Proposition refusée le ${formatDate(link.refusedAt as string)}` : 'Pas encore dans Notion',
        text: failed
          ? warn
            ? 'Le compte rendu de la suite dit ce qui a été fait avant l’échec.'
            : 'Rien n’a été écrit dans Notion : ce run était en lecture seule.'
          : refused
            ? 'Rien n’a été écrit dans Notion. Reproposer remplace cette décision.'
            : 'Proposer lance un run qui finit en « À valider » : rien n’est écrit dans Notion avant votre décision.',
        warning: warn ? FAILED_CONTINUATION_WARNING : null,
        propose: true,
        runId: link.failedRunId,
        runLabel: failed ? 'Voir le CR en échec' : null,
        candidateUrl: warn ? candidate : null,
        compact: !failed && !refused,
      };
    }
    case 'en-cours':
      return { ...base, kind: 'en-cours', status: 'EN_COURS', title: 'Proposition en cours', text: 'Rien n’est écrit dans Notion pendant ce run.', runId: link.runId, runLabel: 'Suivre le run' };
    case 'a-decider':
      return { ...base, kind: 'a-decider', status: 'A_VALIDER', title: 'Proposition à valider', text: 'Rien n’est écrit dans Notion avant votre décision.', runId: link.runId, runLabel: 'Décider', runTo: decidePath(link.runId) };
    case 'a-rattacher':
      return {
        ...base,
        kind: 'a-rattacher',
        status: 'OK',
        title: 'Item créé dans Notion',
        text: link.candidate
          ? 'Le compte rendu de la suite cite une seule adresse Notion : le rattachement reste votre clic.'
          : 'Le compte rendu de la suite ne cite pas une seule adresse Notion : collez celle de l’item.',
        runId: link.runId,
        runLabel: 'Voir le CR de la suite',
        candidateUrl: link.candidate?.url ?? null,
        askUrl: link.candidate === null,
      };
  }
}

/** « Rattacher à « titre » » : l'item désigné par l'URL candidate porte le titre du sujet, créé depuis lui. */
export const attachLabel = (subjectTitle: string): string => `Rattacher à « ${subjectTitle} »`;

/** Rattachement par saisie : la même règle qu'un document (http ou https, sans identifiants) ; l'hôte Notion, le serveur le vérifie. */
export function attachUrlProblem(raw: string): string | null {
  const value = raw.trim();
  if (value === '') return 'Adresse de l’item Notion attendue.';
  const problem = urlProblem(value);
  if (problem === null) return null;
  // Un texte qui n'est pas une adresse : on dit où la prendre. Les autres refus se disent tels quels.
  return problem === 'URL http ou https attendue' ? 'Adresse complète attendue, en https:// (⋯ de la page Notion, puis « Copier le lien »).' : `${problem}.`;
}

/** Statut Notion de la plaque : lu dans la to-do, ou « statut inconnu » quand l'item n'y est plus (D152). */
export function notionChipStatus(item: NotionItemView | null | undefined): string {
  const status = item?.status?.trim();
  return status ? status : 'statut inconnu';
}

/** Légende sous la plaque : seulement quand l'item est connu (titre lu dans la to-do, lecture seule). */
export function notionItemTitle(item: NotionItemView | null | undefined): string | null {
  const title = item?.title?.trim();
  return title ? title : null;
}

export type NotionErrorKind = 'etat' | 'refus' | 'occupe' | 'panne';

export interface NotionErrorView {
  kind: NotionErrorKind;
  title: string;
  message: string;
  /** Run vers lequel pointe l'erreur (run en cours, ou CR à valider) ; null sinon. */
  runId: string | null;
  /** Libellé du lien vers `runId`. */
  runLabel: string | null;
  /** Chemin du lien quand il ne mène pas à la page du run (D193) ; absent ou null : lien vers le run. */
  runTo?: string | null;
  /** L'état du sujet a changé : relire la page. */
  stale: boolean;
}

/**
 * Erreur d'une action du bloc. `action` : `propose` (POST …/notion/propose) ou `link` (POST …/notion/link).
 * 409 : état autre que prévu, ou run déjà en cours (`runId`) ; 422 : le CLI refuse l'URL (le message du serveur) ;
 * 429 : porte pleine ; 503 : écriture ou verrou impossible ; 0 : serveur injoignable.
 */
export function describeNotionError(error: unknown, action: 'propose' | 'link'): NotionErrorView {
  const status = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : -1;
  const message =
    error instanceof Error ? error.message : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' ? error.message : String(error);
  const runId = typeof error === 'object' && error !== null && 'runId' in error && typeof error.runId === 'string' ? error.runId : null;
  const reason = typeof error === 'object' && error !== null && 'reason' in error && typeof error.reason === 'string' && error.reason !== '' ? error.reason : null;
  const kind = typeof error === 'object' && error !== null && 'kind' in error && typeof error.kind === 'string' ? error.kind : null;
  const verb = action === 'propose' ? 'Proposition non lancée' : 'Rattachement impossible';
  if (status === 409) {
    const changed = `${verb} : l’état du sujet a changé`;
    // Le run n'est cité que pour une proposition en cours (ou son CR à décider) : un autre état n'a pas de run qui bloque.
    if (kind === 'en-cours' || (kind === null && runId !== null)) {
      return { kind: 'occupe', title: `${verb} : un run tourne déjà`, message: 'Une proposition est déjà en cours pour ce sujet.', runId, runLabel: runId ? 'Ouvrir le run en cours' : null, stale: true };
    }
    const by: Record<string, string> = {
      'a-decider': 'Une proposition attend votre décision dans son compte rendu. La page est relue.',
      'a-rattacher': 'La page Notion est créée : il reste à la rattacher. La page est relue.',
      lie: 'Ce sujet est déjà rattaché à une page Notion. La page est relue.',
      indisponible: 'Notion n’est pas disponible pour ce sujet (sujet clos, action absente ou valeur notion illisible). La page est relue.',
      proposable: 'Il n’y a aucune page à rattacher : aucune proposition n’a abouti. La page est relue.',
    };
    return {
      kind: 'etat', title: changed, message: (kind !== null ? by[kind] : undefined) ?? `${message} La page est relue.`,
      runId: kind === 'a-decider' ? runId : null, runLabel: kind === 'a-decider' && runId ? 'Décider' : null,
      runTo: kind === 'a-decider' && runId ? decidePath(runId) : null, stale: true,
    };
  }
  // Le serveur met le motif dans `reason` (le CLI ou la vérification d'hôte) ; `error` n'est que le titre générique.
  if (status === 422) return { kind: 'refus', title: `${verb} : saisie refusée`, message: reason === null ? message : `${reason.replace(/[.]*$/, '')}.`, runId: null, runLabel: null, stale: false };
  if (status === 429) {
    return { kind: 'occupe', title: `${verb} : trop de lancements en cours`, message: 'Rien n’a été écrit. Réessayez dans un instant.', runId: null, runLabel: null, stale: false };
  }
  if (status === 503) {
    return { kind: 'panne', title: `${verb} : écriture impossible`, message: `${message} Rien n’a été changé ; réessayez dans un instant.`, runId: null, runLabel: null, stale: false };
  }
  return {
    kind: 'panne',
    title: `${verb} : le serveur ne répond pas`,
    message: 'Rien n’a été écrit. Réessayez quand le serveur est revenu (bandeau de santé).',
    runId: null,
    runLabel: null,
    stale: false,
  };
}
