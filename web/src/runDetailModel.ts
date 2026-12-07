// Écran d'un run épuré (#131, ADR-0058) : ce que l'écran décide sans DOM. La dernière action dite en clair, le fil « Ce
// que dit Claude » (messages et appels en erreur), le bouton principal de la barre de gestes, le tampon d'une décision
// déjà prise, le titre lisible d'une proposition et la jauge fine du délai. Tout est pur et testé
// (`test/run-detail-model.test.ts`).
//
// Les étapes et le détail du run sont des données relues (transcript, meta.json, marks.json) : on n'en tire que du texte
// affiché, jamais une commande ni du HTML.
import type { Proposal, RunDetail, RunStatus, Step } from './api.ts';
import { readDecisionMark, targetDecision } from './questions.ts';
import { stepKey } from './runLive.ts';
import type { StepsDigest } from './runLive.ts';

const NBSP = ' ';

// ---------------------------------------------------------------------------------------------------------------
// Dernière action, en clair

/**
 * Nom d'outil découpé : `mcp__claude_ai_Atlassian__getJiraIssue` (nom brut) ou `claude_ai_Atlassian/getJiraIssue` (nom
 * affiché par le serveur des étapes) donnent `{ server: 'claude_ai_Atlassian', tool: 'getJiraIssue' }` ; un outil natif
 * n'a pas de serveur.
 */
export function toolParts(name: string | undefined): { server: string | null; tool: string } {
  const n = name ?? '';
  const mcp = /^mcp__(.+?)__(.+)$/.exec(n);
  if (mcp) return { server: mcp[1] ?? null, tool: mcp[2] ?? '' };
  const slash = /^([^/\s]+)\/([^/\s]+)$/.exec(n);
  if (slash) return { server: slash[1] ?? null, tool: slash[2] ?? '' };
  return { server: null, tool: n };
}

/** Dernier segment d'un chemin (Windows ou POSIX), sans les points de suspension d'un chemin tronqué. */
function fileName(summary: string): string | null {
  const first = summary.trim().split(/\s+(?=[A-Za-z]:[\\/])/)[0] ?? '';
  const parts = first.replace(/^…/, '').split(/[\\/]+/).filter(Boolean);
  const last = parts[parts.length - 1];
  return last && /\.[A-Za-z0-9]{1,8}$/.test(last) ? last : null;
}

const JIRA_KEY = /\b[A-Z][A-Z0-9]+-\d+\b/;
const SCRIPT = /([\w.-]+\.(?:ps1|py|mjs|cjs|js|ts|sh))\b/;

/** Serveur MCP nommé par un identifiant opaque (uuid) : il ne dit rien, on le tait. */
const opaqueServer = (server: string): boolean => /^[0-9a-f-]{20,}$/i.test(server);

function jiraAction(tool: string, key: string | null): string {
  if (/confluence/i.test(tool)) return 'Consulte Confluence';
  if (/search|jql/i.test(tool)) return 'Cherche des tickets dans Jira';
  if (/comment/i.test(tool)) return key ? `Commente le ticket ${key} dans Jira` : 'Commente un ticket dans Jira';
  if (/create/i.test(tool)) return 'Crée un ticket dans Jira';
  if (/edit|update|transition/i.test(tool)) return key ? `Modifie le ticket ${key} dans Jira` : 'Modifie un ticket dans Jira';
  if (/issue/i.test(tool)) return key ? `Lit le ticket ${key} dans Jira` : 'Lit un ticket dans Jira';
  return 'Interroge Jira';
}

function notionAction(tool: string): string {
  if (/fetch|view|read/i.test(tool)) return 'Lit une page Notion';
  if (/search/i.test(tool)) return 'Cherche dans Notion';
  if (/query/i.test(tool)) return 'Interroge une base Notion';
  if (/create/i.test(tool)) return 'Crée une page dans Notion';
  if (/update|move|delete/i.test(tool)) return 'Modifie une page Notion';
  return 'Interroge Notion';
}

/**
 * Ce que fait un appel d'outil, en une phrase de PO : « Lit le ticket IDT-15798 dans Jira », « Lit le fichier SKILL.md »,
 * « Lance le script recap.mjs ». Jamais le nom technique seul quand on sait mieux dire.
 */
export function plainAction(step: Pick<Step, 'name' | 'summary'>): string {
  const { server, tool } = toolParts(step.name);
  const summary = step.summary ?? '';
  const key = JIRA_KEY.exec(summary)?.[0] ?? null;
  if (server !== null) {
    const where = `${server}/${tool}`;
    if (/atlassian|jira|confluence/i.test(where)) return jiraAction(tool, key);
    if (/notion/i.test(where)) return notionAction(tool);
    if (/outlook|email|mail/i.test(where)) return 'Consulte la messagerie';
    if (/teams|chat_message/i.test(where)) return 'Consulte Teams';
    if (/datadog|ddsql/i.test(where)) return 'Interroge Datadog';
    const source = server.replace(/^claude_ai_/i, '').replace(/_/g, ' ').trim();
    return opaqueServer(server) || source === '' ? `Appelle l’outil ${tool}` : `Appelle l’outil ${tool} (${source})`;
  }
  const file = fileName(summary);
  switch (tool) {
    case 'Read':
    case 'NotebookRead':
      return file ? `Lit le fichier ${file}` : 'Lit un fichier';
    case 'Write':
      return file ? `Écrit le fichier ${file}` : 'Écrit un fichier';
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return file ? `Modifie le fichier ${file}` : 'Modifie un fichier';
    case 'Glob':
    case 'Grep':
    case 'LS':
      return 'Cherche dans les fichiers';
    case 'Bash':
    case 'PowerShell': {
      const script = SCRIPT.exec(summary)?.[1];
      return script ? `Lance le script ${script}` : 'Lance une commande';
    }
    case 'Skill':
      return summary.trim() ? `Charge la skill ${summary.trim()}` : 'Charge une skill';
    case 'ToolSearch':
      return 'Prépare ses outils';
    case 'Agent':
    case 'Task':
      return 'Confie une tâche à un sous-agent';
    case 'WebFetch':
      return 'Lit une page web';
    case 'WebSearch':
      return 'Cherche sur le web';
    case 'TodoWrite':
      return 'Met à jour sa liste de tâches';
    default:
      if (/^Artifact/.test(tool)) return 'Travaille sur un artifact';
      return tool ? `Appelle l’outil ${tool}` : 'Appelle un outil';
  }
}

/** Ce que la barre du run dit de la dernière étape : une phrase d'action, ou les mots de l'agent. */
export function lastActionText(step: Step): { kind: 'act' | 'say'; text: string } {
  switch (step.kind) {
    case 'text':
    case 'line':
      return { kind: 'say', text: (step.text ?? '').trim() };
    case 'denied':
      return { kind: 'act', text: `Permission refusée${step.name ? ` : ${plainAction(step).toLowerCase()}` : ''}` };
    default:
      return { kind: 'act', text: plainAction(step) };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Fil « Ce que dit Claude »

export interface FeedItem {
  key: string;
  at: string;
  kind: 'say' | 'error';
  /** Message de l'agent (`say`) ou action en clair (`error`). Texte brut. */
  text: string;
  /** `error` : « Permission refusée » ou « Appel en erreur ». */
  label?: string;
  /** `error` : clé de l'étape à montrer dans les détails techniques (`Approfondir`). */
  targetKey?: string;
}

/**
 * Le fil compact : les messages de l'agent principal (pas ceux d'un sous-agent) et tout appel en erreur, dans l'ordre.
 * Un refus de permission et l'erreur de son appel (même `toolUseId`) ne font qu'une ligne, pointée sur l'appel.
 */
export function feedOf(digest: Pick<StepsDigest, 'rows' | 'results'>): FeedItem[] {
  const deniedIds = new Set<string>();
  const toolIds = new Set<string>();
  for (const { step } of digest.rows) {
    if (step.kind === 'denied' && step.toolUseId) deniedIds.add(step.toolUseId);
    if (step.kind === 'tool' && step.toolUseId) toolIds.add(step.toolUseId);
  }
  const items: FeedItem[] = [];
  for (const { step } of digest.rows) {
    const key = stepKey(step);
    if (step.kind === 'text' && !step.parentToolUseId) {
      const text = (step.text ?? '').trim();
      if (text) items.push({ key, at: step.at, kind: 'say', text });
    } else if (step.kind === 'tool' && step.toolUseId && digest.results.get(step.toolUseId)?.ok === false) {
      const denied = deniedIds.has(step.toolUseId);
      items.push({ key, at: step.at, kind: 'error', label: denied ? 'Permission refusée' : 'Appel en erreur', text: plainAction(step), targetKey: key });
    } else if (step.kind === 'denied' && !(step.toolUseId && toolIds.has(step.toolUseId))) {
      items.push({ key, at: step.at, kind: 'error', label: 'Permission refusée', text: step.name ? plainAction(step) : 'Appel refusé', targetKey: key });
    }
  }
  return items;
}

/** Appels en erreur du fil (refus compris). */
export const errorCount = (feed: readonly FeedItem[]): number => feed.filter((item) => item.kind === 'error').length;

// ---------------------------------------------------------------------------------------------------------------
// Barre du run en direct

/** Au-delà, l'absence de signe devient une alerte de la barre du run. */
export const SIGN_ALERT_MS = 5 * 60_000;

/** Jauge fine du délai : minutes écoulées, minutes accordées, part écoulée (0 à 100). */
export function deadlineProgress(elapsedMs: number, timeoutMs: number): { minutes: number; total: number; pct: number } {
  const total = Math.max(1, Math.round(timeoutMs / 60_000));
  const pct = Math.max(0, Math.min(100, (elapsedMs / Math.max(1, timeoutMs)) * 100));
  return { minutes: Math.floor(Math.max(0, elapsedMs) / 60_000), total, pct };
}

// ---------------------------------------------------------------------------------------------------------------
// Barre de gestes : le bouton principal suit le statut

export type PrimaryGesture =
  | { kind: 'validate'; count: number }
  | { kind: 'answer' }
  | { kind: 'replay' }
  | { kind: 'read' }
  | { kind: 'done' };

export interface GestureInput {
  status: RunStatus;
  /** Propositions qu'on peut encore cocher et autoriser (0 si décidé ou en lecture seule). */
  pendingProposals: number;
  /** Les questions se répondent depuis cet écran. */
  answerable: boolean;
  /** Rejouer est possible (pas un déclenchement cloud, pas une cible d'envoi de questions). */
  canReplay: boolean;
  /** Le run se marque comme lu (marquable et pas encore lu). */
  unread: boolean;
}

/** Statuts dont le geste attendu est de rejouer le run. */
const REPLAY_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>(['PARTIEL', 'PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE', 'INCONNU']);

/**
 * Bouton principal de la barre de gestes (decisions.md, « Run, en direct et terminé ») : « Valider les propositions (n) »
 * pour un A_VALIDER qui attend, « Répondre » pour un A_REPONDRE qui attend, « Rejouer » pour un run incomplet ou en
 * panne ; sinon, décision prise ou run OK, « Marquer lu » puis « Terminé ».
 */
export function primaryGesture(input: GestureInput): PrimaryGesture {
  if (input.status === 'A_VALIDER' && input.pendingProposals > 0) return { kind: 'validate', count: input.pendingProposals };
  if (input.status === 'A_REPONDRE' && input.answerable) return { kind: 'answer' };
  if (REPLAY_STATUSES.has(input.status) && input.canReplay) return { kind: 'replay' };
  return input.unread ? { kind: 'read' } : { kind: 'done' };
}

/**
 * Propositions encore à décider : même règle que le panneau des propositions (`Proposals.tsx`). Une suite autorisée
 * finie en état technique rouvre l'autorisation (`authorizable.ok`) : elles redeviennent à décider.
 */
export function pendingProposals(run: Pick<RunDetail, 'proposals' | 'decision' | 'authorizable'>): number {
  const proposals = run.proposals ?? null;
  const authorizable = run.authorizable ?? null;
  if (!proposals || proposals.error !== null || authorizable?.ok !== true) return 0;
  const decision = run.decision ?? null;
  const reopened = decision?.outcome === 'authorized';
  if (decision !== null && !reopened) return 0;
  return proposals.items.filter((item) => item.grantable).length;
}

/** Les questions d'un A_REPONDRE se répondent d'ici (le serveur fait foi par `answerable`). */
export const answerableHere = (run: Pick<RunDetail, 'status' | 'questions'>): boolean =>
  run.status === 'A_REPONDRE' && run.questions?.answerable?.ok === true;

/** Rejouer : ni un déclenchement cloud, ni une cible d'envoi de questions (elle se relance par « Envoyer à… »). */
export const replayable = (run: Pick<RunDetail, 'runner' | 'target'>): boolean => run.runner !== 'cloud-trigger' && run.target == null;

// ---------------------------------------------------------------------------------------------------------------
// Tampon d'une décision déjà prise

export interface DecisionStamp {
  /** « Validé », « Refusé », « Classé », « Répondu ». */
  word: string;
  at: string | null;
  /** Statut dont le tampon prend la couleur. */
  tone: RunStatus;
}

/**
 * Décision prise sur un run A_VALIDER ou A_REPONDRE : le tampon de fin la montre au lieu de « À valider » (decisions.md,
 * écarts de données). Mêmes sources que la liste des runs : suite autorisée ou marque de refus (`decision`), révision
 * validée ou classée (`marks`), réponses envoyées (`reponses.json` relu) ou déjà faites par iZy OS. Null : rien de décidé,
 * ou une suite autorisée finie en état technique a rouvert la décision.
 */
export function decisionStamp(run: Pick<RunDetail, 'id' | 'status' | 'decision' | 'authorizable' | 'marks' | 'questions' | 'target'>): DecisionStamp | null {
  if (run.status !== 'A_VALIDER' && run.status !== 'A_REPONDRE') return null;
  const decision = run.decision ?? null;
  if (decision?.outcome === 'authorized') return run.authorizable?.ok === true ? null : { word: 'Validé', at: decision.at, tone: 'OK' };
  if (decision?.outcome === 'refused') return { word: run.status === 'A_REPONDRE' ? 'Classé' : 'Refusé', at: decision.at, tone: 'ARRETE' };
  if (run.target) {
    const target = targetDecision(run);
    if (target.kind === 'accepted') return { word: 'Validé', at: target.at, tone: 'OK' };
    if (target.kind === 'refused') return { word: 'Classé', at: target.at, tone: 'ARRETE' };
  }
  const mark = readDecisionMark(run.marks);
  if (mark?.outcome === 'accepted') return { word: 'Validé', at: mark.at, tone: 'OK' };
  if (run.status === 'A_REPONDRE') {
    const sentAt = run.questions?.draft?.sentAt ?? null;
    if (sentAt) return { word: 'Répondu', at: sentAt, tone: 'OK' };
    const answerable = run.questions?.answerable;
    if (answerable && !answerable.ok && answerable.code === 'already-answered') return { word: 'Répondu', at: null, tone: 'OK' };
  }
  return null;
}

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

/** « 4 déc. » ; chaîne vide si la date est illisible. */
export function formatDay(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dayFormat.format(date);
}

/** « Validé le 4 déc. », ou le mot seul sans date lisible. */
export function stampLabel(stamp: DecisionStamp): string {
  const day = formatDay(stamp.at);
  return day ? `${stamp.word} le${NBSP}${day}` : stamp.word;
}

// ---------------------------------------------------------------------------------------------------------------
// Propositions : titre lisible

/** Cible illisible pour un PO : un identifiant (`collection://…`, uuid, URL), jamais un titre. */
const OPAQUE_TARGET = /^[a-z][a-z0-9+.-]*:\/\/|^[0-9a-f]{8}-[0-9a-f]{4}-|^[0-9a-f-]{20,}$/i;

/** Longueur au-delà de laquelle le titre est coupé (le texte entier reste sous « Texte brut de l'agent »). */
const TITLE_MAX = 140;

/**
 * Titre d'une proposition : sa cible quand elle se lit, sinon le premier segment de l'aperçu (« Règle : Point de vente
 * présélectionné quand il est seul | … » → « Point de vente présélectionné quand il est seul »). Texte brut.
 */
export function proposalTitle(item: Pick<Proposal, 'target' | 'preview'>): string {
  const target = item.target.trim();
  if (target !== '' && !OPAQUE_TARGET.test(target)) return target;
  const first = (item.preview.split(/\r?\n|\s\|\s/).find((part) => part.trim() !== '') ?? '').trim();
  const head = first.replace(/^[^:|]{1,30}?\s:\s+/u, '').trim();
  if (head !== '') return head.length > TITLE_MAX ? `${head.slice(0, TITLE_MAX - 1).trimEnd()}…` : head;
  return target === '' ? '(cible absente)' : target;
}

/** La cible est un identifiant qu'on range sous « Texte brut de l'agent » (le titre vient alors de l'aperçu). */
export const targetIsOpaque = (target: string): boolean => OPAQUE_TARGET.test(target.trim());

// ---------------------------------------------------------------------------------------------------------------
// Détails techniques : la ligne de résumé du repli

export interface TechSummaryInput {
  live: boolean;
  steps: number;
  tools: number;
  errors: number;
  duration: string | null;
  cost: string | null;
}

/** « 24 étapes · 31 appels d'outils, dont 1 en erreur » en direct ; « 3 min 58 s · 2,11 $ · 61 étapes » à la fin. */
export function techSummary(input: TechSummaryInput): string {
  const parts: string[] = [];
  const count = (n: number, one: string, many: string): string => `${n}${NBSP}${n > 1 ? many : one}`;
  if (!input.live) {
    if (input.duration) parts.push(input.duration);
    if (input.cost) parts.push(input.cost);
  }
  if (input.steps > 0) parts.push(count(input.steps, 'étape', 'étapes'));
  if (input.live && input.tools > 0) {
    parts.push(`${count(input.tools, 'appel d’outil', 'appels d’outils')}${input.errors > 0 ? `, dont ${input.errors} en erreur` : ''}`);
  }
  parts.push(input.live ? 'fiche, transcript' : 'runner, session, métadonnées, transcript');
  return parts.join(' · ');
}
