// Cycle Notion d'un sujet local (#38, D149 à D153, ADR-0037). Pur : reçoit des données déjà lues, ne touche pas au disque,
// ne lève jamais. Le compte rendu d'un run est une donnée non fiable (ADR-0015) : les URL qu'on y trouve ne sont que des
// candidates, revalidées par le serveur puis par `agenticos sujet lier` avant tout usage.
import { notionPageId } from '../runs/todo.ts';
import type { RunStatus } from '../runs/status.ts';

/** Nombre de candidates gardées au plus. */
export const MAX_NOTION_CANDIDATES = 20;
const MAX_URL_LENGTH = 2000;
/** Caractères qui ne font pas partie d'une URL dans un compte rendu (espaces, guillemets, chevrons, crochets, parenthèses). */
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`()[\]{}\\]+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?*_~|]+$/;

export interface CandidateOptions {
  /** Texte d'un CR (non fiable) : seuls notion.so, www.notion.so et app.notion.com passent ; notion.site reste réservé à la saisie manuelle (S1). */
  strict?: boolean;
}

function isNotionHost(host: string, strict: boolean): boolean {
  return host === 'notion.so' || host === 'www.notion.so' || host === 'app.notion.com' || (!strict && host.endsWith('.notion.site'));
}

/** URL de page Notion exploitable : https, hôte Notion, sans identifiants, identifiant de page présent. */
function isNotionPageUrl(url: string, strict: boolean): boolean {
  if (url.length > MAX_URL_LENGTH) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === ''
      && isNotionHost(parsed.hostname.toLowerCase(), strict) && notionPageId(url) !== null;
  } catch {
    return false;
  }
}

/**
 * Toutes les URL Notion valides du texte, une par page (même identifiant de page = un seul candidat, la première vue),
 * 20 au plus. Aucune ligne à format fixe : on cherche dans le texte.
 */
export function notionCandidates(report: string, options: CandidateOptions = {}): { url: string }[] {
  if (typeof report !== 'string') return [];
  const strict = options.strict === true;
  const seen = new Set<string>();
  const found: { url: string }[] = [];
  for (const match of report.matchAll(URL_IN_TEXT)) {
    const url = match[0].replace(TRAILING_PUNCTUATION, '');
    if (!isNotionPageUrl(url, strict)) continue;
    const page = notionPageId(url);
    if (page === null || seen.has(page)) continue;
    seen.add(page);
    found.push({ url });
    if (found.length >= MAX_NOTION_CANDIDATES) break;
  }
  return found;
}

/** Un run de l'action `fournit: proposition-notion` rattaché au sujet (racine : `parentRunId` nul ; suite : un maillon de la chaîne). */
export interface ProposalRunView {
  id: string;
  parentRunId: string | null;
  /** Racine de la chaîne de suites quand l'appelant la connaît ; sinon elle se déduit des `parentRunId`. */
  rootRunId?: string | null;
  status: RunStatus;
  createdAt: string;
  /** Date du refus (marque `refused`) ; null sinon. */
  refusedAt: string | null;
  /** Vrai pour une suite lancée par « Autoriser et continuer ». */
  authorized: boolean;
}

export type NotionLinkState =
  | { kind: 'indisponible'; reason?: string }
  | { kind: 'lie'; url: string }
  | { kind: 'proposable'; refusedAt: string | null; failedRunId: string | null; failedIsContinuation?: boolean; candidate?: { url: string } }
  | { kind: 'en-cours'; runId: string }
  | { kind: 'a-decider'; runId: string }
  | { kind: 'a-rattacher'; runId: string; candidate: { url: string } | null };

function byNewest(a: ProposalRunView, b: ProposalRunView): number {
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
}

export interface CandidateSources {
  reportOf: (runId: string) => string | null;
  /** Pages que la suite a créées, lues dans le RÉSULTAT de l'outil de création du transcript (S1) ; null : transcript illisible. */
  createdPagesOf?: (runId: string) => string[] | null;
  /** Identifiant de page déjà présent dans le cache de la to-do : une page tout juste créée n'y est pas (S1). */
  isKnownPage?: (pageId: string) => boolean;
}

function attempt<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/**
 * Candidate de rattachement d'un run : l'unique page du RÉSULTAT de l'outil de création (transcript) ; à défaut, l'unique
 * page notion.so du CR. Une page déjà connue de la to-do est écartée. Plusieurs pages restantes : pas de candidate (saisie).
 */
export function candidateOf(sources: CandidateSources, runId: string): { url: string } | null {
  const known = (url: string): boolean => {
    const page = notionPageId(url);
    return page !== null && attempt(() => sources.isKnownPage?.(page) === true, false);
  };
  const created = attempt(() => sources.createdPagesOf?.(runId) ?? null, null);
  if (created !== null && created.length > 0) {
    const kept = notionCandidates(created.join('\n'), { strict: true }).filter((entry) => !known(entry.url));
    return kept.length === 1 ? kept[0]! : null;
  }
  const report = attempt(() => sources.reportOf(runId), null);
  if (typeof report !== 'string') return null;
  const all = notionCandidates(report, { strict: true }).filter((entry) => !known(entry.url));
  return all.length === 1 ? all[0]! : null;
}

/** Racine de la chaîne d'un run : `parentRunId` remontés dans la liste, à défaut `rootRunId` ; null si la chaîne est coupée. */
function chainRootOf(run: ProposalRunView, byId: Map<string, ProposalRunView>): string | null {
  let current = run;
  for (let hops = 0; hops < 100; hops++) {
    if (current.parentRunId === null) return current.id;
    const parent = byId.get(current.parentRunId);
    if (parent === undefined) return run.rootRunId !== undefined && run.rootRunId !== null && byId.get(run.rootRunId)?.parentRunId === null ? run.rootRunId : null;
    current = parent;
  }
  return null;
}

export function notionLinkState(input: {
  status: 'actif' | 'clos';
  notion: string | null;
  hasAction: boolean;
  runs: ProposalRunView[];
  reportOf: (runId: string) => string | null;
  createdPagesOf?: (runId: string) => string[] | null;
  isKnownPage?: (pageId: string) => boolean;
}): NotionLinkState {
  if (input.notion !== null && input.notion !== '') return { kind: 'lie', url: input.notion };
  if (!input.hasAction || input.status === 'clos') return { kind: 'indisponible' };
  const roots = input.runs.filter((r) => r.parentRunId === null).sort(byNewest);
  const root = roots[0];
  if (root === undefined) return { kind: 'proposable', refusedAt: null, failedRunId: null };

  // Chaîne entière de la racine la plus récente : suites « Continuer » et « Autoriser et continuer » à tous les niveaux.
  // Les runs d'une autre chaîne, ou dont la chaîne est coupée, sont ignorés.
  const byId = new Map(input.runs.map((r) => [r.id, r]));
  // Le plus récent décide ; à date égale, une suite l'emporte sur la racine.
  const chain = input.runs.filter((r) => chainRootOf(r, byId) === root.id)
    .sort((a, b) => byNewest(a, b) || Number(a.parentRunId === null) - Number(b.parentRunId === null));
  const decisive = chain[0] ?? root;
  const authorized = chain.filter((r) => r.authorized);

  if (decisive.status === 'EN_COURS') return { kind: 'en-cours', runId: decisive.id };
  if (decisive.status === 'OK') {
    // Suite autorisée terminée : la page est créée. Une suite non autorisée terminée après elle n'a rien effacé.
    const done = decisive.authorized ? decisive : authorized.find((r) => r.status === 'OK');
    if (done !== undefined) return { kind: 'a-rattacher', runId: done.id, candidate: candidateOf(input, done.id) };
    // OK sans suite autorisée : rien n'a été créé, on peut proposer de nouveau.
    return { kind: 'proposable', refusedAt: null, failedRunId: null };
  }
  if (decisive.status === 'A_VALIDER' || decisive.status === 'A_REPONDRE') {
    return decisive.refusedAt === null
      ? { kind: 'a-decider', runId: decisive.id }
      : { kind: 'proposable', refusedAt: decisive.refusedAt, failedRunId: null };
  }
  // Échec. D163 : une chaîne qui a eu une suite autorisée a pu créer la page avant d'échouer ; une seule page citée devient
  // une candidate. Une chaîne sans suite autorisée n'a rien écrit dans Notion (run en lecture seule).
  const continued = authorized.length > 0;
  const candidate = continued ? candidateOf(input, (decisive.authorized ? decisive : authorized[0]!).id) : null;
  return { kind: 'proposable', refusedAt: null, failedRunId: decisive.id, failedIsContinuation: continued, ...(candidate !== null && { candidate }) };
}

/** Item de la to-do qui désigne la même page (identifiant de page, quelle que soit la forme de l'URL), sinon URL égale. */
export function notionItemOf<T extends { url: string }>(items: T[], url: string): T | null {
  const page = notionPageId(url);
  for (const item of items) {
    if (page !== null ? notionPageId(item.url) === page : item.url === url) return item;
  }
  return null;
}
