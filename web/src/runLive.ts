// Écran Run (« Le QG d'iZy », DESIGN.md) : ce que l'écran lit dans les étapes et le détail d'un run, sans DOM.
//
// Les étapes viennent de `useLiveSteps` (liveSteps.ts) ; ce module en tire la dernière action, les instruments
// (étapes, dernier signe, outils appelés), l'enregistreur (axe horaire, repères) et les étapes précédentes. Le détail
// (`RunDetail`) donne le délai accordé, le modèle, les paramètres et le verdict du CR. Tout est pur et testé
// (`test/run-live.test.ts`) ; seul `useNow` touche à React.
import { useEffect, useState } from 'react';
import type { RunStatus, Step } from './api.ts';
import type { LiveItem } from './liveSteps.ts';
import { summarizeQuestionsParam } from './questions.ts';

const NBSP = ' ';

// ---------------------------------------------------------------------------------------------------------------
// Horloge

/** Instant courant, rafraîchi toutes les `everyMs` tant que `active` (une seconde pour un chrono). */
export function useNow(everyMs: number, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs, active]);
  return now;
}

// ---------------------------------------------------------------------------------------------------------------
// Outils et familles

/** Famille d'outil : le pictogramme et le mot que l'écran montre (« Lecture Jira », « Commande »…). */
export type FamilyKey = 'jira' | 'equip' | 'cmd' | 'read' | 'explo' | 'write' | 'agent' | 'web' | 'artifact' | 'other';

export interface Family {
  key: FamilyKey;
  label: string;
}

const FAMILIES: Record<FamilyKey, string> = {
  jira: 'Jira',
  equip: 'Équipement',
  cmd: 'Commande',
  read: 'Lecture',
  explo: 'Exploration',
  write: 'Écriture',
  agent: 'Sous-agent',
  web: 'Web',
  artifact: 'Artifact',
  other: 'Outil',
};

/** Famille d'un nom d'outil Claude Code ou MCP. */
export function toolFamily(name: string | undefined): Family {
  const n = name ?? '';
  let key: FamilyKey = 'other';
  if (/^mcp__.*(atlassian|jira)/i.test(n) || /jira/i.test(n)) key = 'jira';
  else if (n === 'ToolSearch' || n === 'Skill') key = 'equip';
  else if (n === 'Bash' || n === 'PowerShell') key = 'cmd';
  else if (n === 'Read' || n === 'NotebookRead') key = 'read';
  else if (n === 'Glob' || n === 'Grep' || n === 'LS') key = 'explo';
  else if (n === 'Write' || n === 'Edit' || n === 'MultiEdit' || n === 'NotebookEdit') key = 'write';
  else if (n === 'Agent' || n === 'Task') key = 'agent';
  else if (n === 'WebFetch' || n === 'WebSearch') key = 'web';
  else if (/^Artifact/.test(n)) key = 'artifact';
  return { key, label: FAMILIES[key] };
}

/** « mcp__claude_ai_Atlassian__getJiraIssue » → { short: « getJiraIssue », source: « Atlassian » }. */
export function prettyTool(name: string | undefined): { short: string; source: string | null } {
  const n = name ?? 'outil';
  const match = /^mcp__(.+?)__(.+)$/.exec(n);
  if (!match) return { short: n, source: null };
  const source = match[1]
    .replace(/^claude_ai_/i, '')
    .replace(/_/g, ' ')
    .replace(/ MCP$/i, '')
    .trim();
  // Un serveur nommé par un identifiant opaque (uuid) ne dit rien : on le tait.
  return { short: match[2], source: /^[0-9a-f-]{20,}$/i.test(source) ? null : source };
}

/** Argument court : chemins Windows réduits à leurs deux derniers segments, noms MCP à leur outil, une ligne. */
export function shortArg(summary: string | undefined): string {
  if (!summary) return '';
  return summary
    .replace(/mcp__[A-Za-z0-9_-]+?__([A-Za-z]\w*)/g, '$1')
    .replace(/[A-Za-z]:[\\/](?:[^"'{},\\/\n]+[\\/]+)*[^\s"'{},\\/]*/g, (path) => {
      const parts = path.split(/[\\/]+/).filter(Boolean);
      return parts.length > 3 ? `…/${parts.slice(-2).join('/')}` : path;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------------------------------------------
// Lecture des étapes

/** Une étape qui compte pour Arnaud : appel d'outil, message de l'agent, sortie de script, refus. */
const isAction = (step: Step): boolean => step.kind === 'tool' || step.kind === 'text' || step.kind === 'line' || step.kind === 'denied';

export interface FamilyCount {
  family: Family;
  count: number;
}

export interface StepsDigest {
  /** Étapes montrées dans la liste (les résultats rattachés à leur appel en sont retirés). */
  rows: LiveItem[];
  /** Résultat de chaque appel d'outil, par `toolUseId`. */
  results: Map<string, Step>;
  /** Clé (`o:i`) du dernier appel sans retour : le run attend sa réponse. */
  waitingKey: string;
  /** Dernière action (outil, message, sortie, refus) ; null avant la première. */
  last: LiveItem | null;
  /** Étape de démarrage (`init`), si elle est arrivée. */
  start: Step | null;
  /** Nombre d'étapes qui comptent, en ajoutant celles retirées de la liste plafonnée. */
  steps: number;
  /** Messages de l'agent (« rapports d'agent »). */
  says: number;
  /** Appels d'outil. */
  tools: number;
  /** Refus de permission vus pendant le run. */
  denied: number;
  /** Appels par famille, la plus fréquente d'abord. */
  families: FamilyCount[];
  /** Instant de la toute dernière étape, quelle qu'elle soit (« dernier signe »). */
  lastSignAt: string | null;
}

export const stepKey = (step: Step): string => `${step.o}:${step.i}`;

/** Lit la liste des étapes d'un run. `hidden` : étapes plus anciennes retirées de la liste (comptées quand même). */
export function digestSteps(items: readonly LiveItem[], hidden = 0): StepsDigest {
  const toolIds = new Set<string>();
  const results = new Map<string, Step>();
  for (const { step } of items) {
    if (step.kind === 'tool' && step.toolUseId) toolIds.add(step.toolUseId);
    else if (step.kind === 'result' && step.toolUseId) results.set(step.toolUseId, step);
  }
  const rows = items.filter(({ step }) => step.kind !== 'result' || !step.toolUseId || !toolIds.has(step.toolUseId));

  let waitingKey = '';
  for (let n = items.length - 1; n >= 0; n -= 1) {
    const step = items[n]?.step;
    if (step?.kind === 'tool' && step.toolUseId && !results.has(step.toolUseId)) {
      waitingKey = stepKey(step);
      break;
    }
    if (step?.kind === 'tool' || step?.kind === 'text') break;
  }

  let last: LiveItem | null = null;
  let start: Step | null = null;
  let steps = 0;
  let says = 0;
  let tools = 0;
  let denied = 0;
  const byFamily = new Map<FamilyKey, FamilyCount>();
  for (const item of items) {
    const { step } = item;
    if (step.kind === 'init' && !start) start = step;
    if (!isAction(step)) continue;
    last = item;
    steps += 1;
    if (step.kind === 'text') says += 1;
    else if (step.kind === 'denied') denied += 1;
    else if (step.kind === 'tool') {
      tools += 1;
      const family = toolFamily(step.name);
      const entry = byFamily.get(family.key);
      if (entry) entry.count += 1;
      else byFamily.set(family.key, { family, count: 1 });
    }
  }
  const families = [...byFamily.values()].sort((a, b) => b.count - a.count);
  const lastSignAt = items.length > 0 ? (items[items.length - 1]?.step.at ?? null) : null;
  return { rows, results, waitingKey, last, start, steps: steps + hidden, says, tools, denied, families, lastSignAt };
}

// ---------------------------------------------------------------------------------------------------------------
// Durées

/** Chrono « 04:12 », « 1:02:07 » au-delà d'une heure. */
export function formatChrono(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Âge d'une étape : « il y a 5 s », « il y a 2 min 05 », « il y a 1 h 12 ». */
export function formatAge(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `il y a${NBSP}${s}${NBSP}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `il y a${NBSP}${m}${NBSP}min${NBSP}${String(s % 60).padStart(2, '0')}`;
  return `il y a${NBSP}${Math.floor(m / 60)}${NBSP}h${NBSP}${String(m % 60).padStart(2, '0')}`;
}

/** « 12:45 », heure locale 24 h. */
export function formatHm(time: number): string {
  if (!Number.isFinite(time)) return '—';
  const date = new Date(time);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Instant d'une date ISO, NaN si absente ou illisible. */
export const timeOf = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

/** Échelle du dernier signe : une case par 30 s, dix cases (5 min) ; au-delà, le run est « sans signe ». */
export const SIGN_STEP_MS = 30_000;
export const SIGN_CELLS = 10;
export const SIGN_STALE_MS = SIGN_STEP_MS * SIGN_CELLS;

/** Cases allumées de la jauge du dernier signe : la case qui court compte (une dès la première seconde). */
export const signCells = (sinceMs: number): number => Math.min(SIGN_CELLS, Math.floor(Math.max(0, sinceMs) / SIGN_STEP_MS) + 1);

/** Jauge du délai : une case par minute jusqu'à 60 cases, sinon une case par 5, 10, 15 ou 30 min. */
export function deadlineScale(timeoutMs: number): { cells: number; stepMs: number; unit: string } {
  const minutes = Math.max(1, Math.round(timeoutMs / 60_000));
  for (const step of [1, 5, 10, 15, 30, 60]) {
    if (minutes / step <= 60) {
      return { cells: Math.ceil(minutes / step), stepMs: step * 60_000, unit: step === 1 ? 'une case par minute' : step === 60 ? 'une case par heure' : `une case par ${step}${NBSP}min` };
    }
  }
  return { cells: Math.ceil(minutes / 120), stepMs: 7_200_000, unit: 'une case par 2 h' };
}

// ---------------------------------------------------------------------------------------------------------------
// Enregistreur

/** Pas des graduations : la minute tant que l'axe compte moins de 12 graduations, puis 2, 5, 10, 15, 30, 60 min. */
export function tickStep(spanMs: number): number {
  for (const minutes of [1, 2, 5, 10, 15, 30, 60, 120]) {
    if (spanMs / (minutes * 60_000) <= 12) return minutes * 60_000;
  }
  return 240 * 60_000;
}

export interface RecorderAxis {
  start: number;
  end: number;
  ticks: number[];
}

/**
 * Axe de l'enregistreur : du démarrage à « maintenant » (ou à la fin), au moins 4 minutes, avec 20 s de marge.
 * En direct, la fin est arrondie à la minute suivante : les repères ne bougent qu'une fois par minute, seul le trait
 * « maintenant » avance à la seconde.
 */
export function recorderAxis(start: number, end: number, live: boolean): RecorderAxis {
  const min = start + 4 * 60_000;
  let stop = Math.max(end, min) + 20_000;
  if (live) stop = Math.ceil(stop / 60_000) * 60_000;
  const step = tickStep(stop - start);
  const ticks: number[] = [];
  for (let t = Math.ceil(start / step) * step; t <= stop; t += step) ticks.push(t);
  return { start, end: stop, ticks };
}

/** Position (0 à 100 %) d'un instant sur l'axe. */
export const axisPct = (time: number, axis: RecorderAxis): number =>
  Math.max(0, Math.min(100, ((time - axis.start) / Math.max(1, axis.end - axis.start)) * 100));

// ---------------------------------------------------------------------------------------------------------------
// Détail du run (meta.json relu : données, jamais une commande)

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** Délai accordé à l'action (`meta.action.timeoutMs`), null s'il est absent. */
export function timeoutOf(meta: Record<string, unknown> | null): number | null {
  const value = record(meta?.action)?.timeoutMs;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** Au-delà, le démarrage de claude est dit plus long que d'habitude (ADR-0033 : 3 à 15 s sur un poste calme). */
export const BOOT_SLOW_MS = 30_000;

/** Durée de démarrage de claude (`meta.bootMs`, ADR-0033), null si absente ou hors forme. */
export function bootOf(meta: Record<string, unknown> | null): number | null {
  const value = meta?.bootMs;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** claude démarre encore : run actif sans aucune étape (ni init, ni action, ni ligne de préparation). */
export function bootPending(digest: StepsDigest, queued: boolean): boolean {
  return !queued && digest.start === null && digest.last === null && digest.rows.length === 0;
}

/** « 4,2 s » sous la minute, « 7 min 11 s » au-delà. */
export function formatBoot(ms: number): string {
  if (ms < 60_000) return `${(Math.round(ms / 100) / 10).toLocaleString('fr-FR')}${NBSP}s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}${NBSP}min${NBSP}${s % 60}${NBSP}s`;
}

/** Modèle demandé par l'action (`meta.action.model`), null s'il est absent. */
export function modelOf(meta: Record<string, unknown> | null): string | null {
  const value = record(meta?.action)?.model;
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** Paramètres du run, en texte ; le paramètre `questions` d'une cible (#30) est résumé, jamais montré en entier. */
export function paramsOf(meta: Record<string, unknown> | null): { name: string; value: string }[] {
  const params = record(meta?.params);
  if (!params) return [];
  const entries = Object.entries(params)
    .filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '')
    .map(([name, value]) => ({ name, value: typeof value === 'string' ? value : JSON.stringify(value) }));
  return summarizeQuestionsParam(meta, entries);
}

// ---------------------------------------------------------------------------------------------------------------
// Compte rendu

const STATUS_WORDS: ReadonlySet<string> = new Set(['OK', 'PARTIEL', 'PANNE', 'ECHEC', 'A_VALIDER', 'A_REPONDRE', 'EN_COURS', 'TIMEOUT', 'ARRETE', 'INCONNU']);

export interface ReportHead {
  /** Statut écrit par l'agent sur la ligne `STATUT:`, null sans ligne lisible. */
  verdict: RunStatus | null;
  /** Corps sans la ligne `STATUT:` (le verdict est posé une fois, dans le bilan) ; la ligne `RESUME:` qui la suit perd son préfixe. */
  body: string;
  /** Points numérotés du compte rendu. */
  points: number;
}

/** Ligne `RESUME: …` (même motif que `src/runs/resume.ts`) : le texte de la phrase en groupe 1. */
const RESUME_LINE = /^\W*RESUME\s*:[\s*_]*(.*?)[\s*_]*$/;
/** Au-delà, la ligne n'est pas lue comme RESUME (même borne que `src/runs/resume.ts`). */
const RESUME_SCAN = 1000;

/** Sépare la ligne `STATUT: X …` (première ligne non vide) du reste du compte rendu. */
export function readReport(source: string): ReportHead {
  const lines = source.split(/\r?\n/);
  const first = lines.findIndex((line) => line.trim() !== '');
  let verdict: RunStatus | null = null;
  let body = source;
  if (first >= 0) {
    const match = /^\s*\**STATUT\**\s*:\s*\**([A-Z_]+)\b/.exec(lines[first] ?? '');
    if (match && STATUS_WORDS.has(match[1] ?? '')) {
      verdict = match[1] as RunStatus;
      const rest = lines.slice(first + 1);
      // Ligne RESUME (ADR-0048) juste sous STATUT : seule la phrase reste, en tête du compte rendu.
      const next = rest.findIndex((line) => line.trim() !== '');
      // Une ligne démesurée reste telle quelle : le motif est quadratique sur un long blanc (revue #9).
      const line = next >= 0 ? (rest[next] ?? '') : '';
      const resume = line.length <= RESUME_SCAN ? RESUME_LINE.exec(line) : null;
      if (resume) rest[next] = resume[1] ?? '';
      body = rest.join('\n').replace(/^\s*\n/, '');
    }
  }
  const points = body.split(/\r?\n/).filter((line) => /^\s{0,3}\d+[.)]\s/.test(line)).length;
  return { verdict, body, points };
}
