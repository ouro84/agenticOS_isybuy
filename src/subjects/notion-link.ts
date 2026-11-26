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

function isNotionHost(host: string): boolean {
  return host === 'notion.so' || host === 'www.notion.so' || host.endsWith('.notion.site');
}

/** URL de page Notion exploitable : https, hôte Notion, sans identifiants, identifiant de page présent. */
function isNotionPageUrl(url: string): boolean {
  if (url.length > MAX_URL_LENGTH) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === ''
      && isNotionHost(parsed.hostname.toLowerCase()) && notionPageId(url) !== null;
  } catch {
    return false;
  }
}

/**
 * Toutes les URL Notion valides du texte, une par page (même identifiant de page = un seul candidat, la première vue),
 * 20 au plus. Aucune ligne à format fixe : on cherche dans le texte.
 */
export function notionCandidates(report: string): { url: string }[] {
  if (typeof report !== 'string') return [];
  const seen = new Set<string>();
  const found: { url: string }[] = [];
  for (const match of report.matchAll(URL_IN_TEXT)) {
    const url = match[0].replace(TRAILING_PUNCTUATION, '');
    if (!isNotionPageUrl(url)) continue;
    const page = notionPageId(url);
    if (page === null || seen.has(page)) continue;
    seen.add(page);
    found.push({ url });
    if (found.length >= MAX_NOTION_CANDIDATES) break;
  }
  return found;
}

/** Un run de l'action `fournit: proposition-notion` rattaché au sujet (racine : `parentRunId` nul ; suite : racine en parent). */
export interface ProposalRunView {
  id: string;
  parentRunId: string | null;
  status: RunStatus;
  createdAt: string;
  /** Date du refus (marque `refused`) ; null sinon. */
  refusedAt: string | null;
  /** Vrai pour une suite lancée par « Autoriser et continuer ». */
  authorized: boolean;
}

export type NotionLinkState =
  | { kind: 'indisponible' }
  | { kind: 'lie'; url: string }
  | { kind: 'proposable'; refusedAt: string | null; failedRunId: string | null; failedIsContinuation?: boolean; candidate?: { url: string } }
  | { kind: 'en-cours'; runId: string }
  | { kind: 'a-decider'; runId: string }
  | { kind: 'a-rattacher'; runId: string; candidate: { url: string } | null };

function byNewest(a: ProposalRunView, b: ProposalRunView): number {
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
}

function candidateOf(reportOf: (runId: string) => string | null, runId: string): { url: string } | null {
  let report: string | null = null;
  try {
    report = reportOf(runId);
  } catch {
    report = null;
  }
  if (typeof report !== 'string') return null;
  const all = notionCandidates(report);
  return all.length === 1 ? all[0] : null;
}

export function notionLinkState(input: {
  status: 'actif' | 'clos';
  notion: string | null;
  hasAction: boolean;
  runs: ProposalRunView[];
  reportOf: (runId: string) => string | null;
}): NotionLinkState {
  if (input.notion !== null && input.notion !== '') return { kind: 'lie', url: input.notion };
  if (!input.hasAction || input.status === 'clos') return { kind: 'indisponible' };
  const roots = input.runs.filter((r) => r.parentRunId === null).sort(byNewest);
  const root = roots[0];
  if (root === undefined) return { kind: 'proposable', refusedAt: null, failedRunId: null };

  const follow = input.runs.filter((r) => r.parentRunId === root.id && r.authorized).sort(byNewest)[0];
  if (follow !== undefined) {
    if (follow.status === 'OK') return { kind: 'a-rattacher', runId: follow.id, candidate: candidateOf(input.reportOf, follow.id) };
    if (follow.status === 'EN_COURS') return { kind: 'en-cours', runId: follow.id };
    // D163 : la suite a pu créer la page avant d'échouer ; une seule URL Notion valide dans son CR devient une candidate.
    const candidate = candidateOf(input.reportOf, follow.id);
    return { kind: 'proposable', refusedAt: null, failedRunId: follow.id, failedIsContinuation: true, ...(candidate !== null && { candidate }) };
  }
  if (root.status === 'EN_COURS') return { kind: 'en-cours', runId: root.id };
  if (root.status === 'A_VALIDER') {
    return root.refusedAt === null
      ? { kind: 'a-decider', runId: root.id }
      : { kind: 'proposable', refusedAt: root.refusedAt, failedRunId: null };
  }
  // OK sans suite : rien n'a été créé, on peut proposer de nouveau. Les autres issues sont des échecs relançables.
  if (root.status === 'OK') return { kind: 'proposable', refusedAt: null, failedRunId: null };
  // Un run racine en échec est en lecture seule : il n'a rien écrit dans Notion, pas d'avertissement D163.
  return { kind: 'proposable', refusedAt: null, failedRunId: root.id, failedIsContinuation: false };
}

/** Item de la to-do qui désigne la même page (identifiant de page, quelle que soit la forme de l'URL), sinon URL égale. */
export function notionItemOf<T extends { url: string }>(items: T[], url: string): T | null {
  const page = notionPageId(url);
  for (const item of items) {
    if (page !== null ? notionPageId(item.url) === page : item.url === url) return item;
  }
  return null;
}
