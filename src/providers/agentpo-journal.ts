// Adaptateur de transition, spécifique au journal AgentPO (`journal/routines/_execution.log`) ; retiré en M5 (ADR-0001, R17).
// Format `agentpo-execution-log` : tout nom de routine ou d'état vient de la configuration `legacy_journal` du registre.

import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { isInside } from '../paths.ts';
import type { LegacyJournal } from '../registry/schema.ts';
import type { RunStatus } from '../runs/status.ts';

export type LegacyJournalConfig = Omit<LegacyJournal, 'source'>;

/** Entrée du journal hérité, projetée comme un run en lecture seule. */
export interface LegacyEntry {
  /** `legacy:<at de la ligne de fin>|<routine>|<état brut>` (ou `|DEBUT` pour un DEBUT orphelin). */
  id: string;
  legacy: true;
  provider: string;
  routine: string;
  rawStatus: string;
  actionId: string;
  actionKnown: boolean;
  status: RunStatus;
  cause: string | null;
  /** ISO (heure locale du journal convertie). */
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  reportPath: string | null;
}

export interface JournalParse {
  entries: LegacyEntry[];
  /** Lignes non conformes ignorées. */
  skipped: number;
}

export interface JournalLoad extends JournalParse {
  error?: string;
}

export type LegacyReport =
  | { frontmatter: Record<string, unknown>; body: string }
  | { error: 'hors du dossier du journal' | 'absent' };

const BOM = '﻿';
const DAY_MS = 24 * 3_600_000;
const DEDUPE_MARGIN_MS = 60_000;
const LINE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}) (\S+) (.*)$/;
const REPORT_PATH = /(?:^|\s)([A-Za-z]:\\.*\.(?:md|log))$/;
const DURATION = /^\d+s$/;
const OPEN_KEYWORD = 'DEBUT';
const MESSAGE_SEPARATOR = ' : ';

interface OpenEntry {
  at: string;
  reportPath: string | null;
}

/** Heure locale du PC (le journal n'a pas de fuseau) convertie en ISO ; null si illisible. */
function localIso(at: string): string | null {
  const time = new Date(at).getTime();
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** Lecture pure du texte du journal. */
export function parseJournal(text: string, config: LegacyJournalConfig, now = Date.now()): JournalParse {
  const source = text.startsWith(BOM) ? text.slice(1) : text;
  const lines = source.split(/\r?\n/);
  // Texte sans \n final : la dernière ligne est peut-être en cours d'écriture.
  if (!source.endsWith('\n')) lines.pop();

  const entries: LegacyEntry[] = [];
  let skipped = 0;
  const open = new Map<string, OpenEntry>();
  const steps = new Set(config.steps ?? []);

  const base = (routine: string) => {
    const mappedAction = Object.hasOwn(config.actions, routine) ? config.actions[routine] : undefined;
    return {
      legacy: true as const,
      provider: config.provider,
      routine,
      actionId: mappedAction ?? routine,
      actionKnown: mappedAction !== undefined,
    };
  };
  const unfinished = (routine: string, opened: OpenEntry, atEndOfFile: boolean) => {
    const startedAt = localIso(opened.at) as string;
    const running = atEndOfFile && now - Date.parse(startedAt) < DAY_MS;
    entries.push({
      id: `legacy:${opened.at}|${routine}|${OPEN_KEYWORD}`,
      ...base(routine),
      rawStatus: OPEN_KEYWORD,
      status: running ? 'EN_COURS' : 'ECHEC',
      cause: running ? null : 'pas de fin dans le journal',
      startedAt,
      endedAt: null,
      durationMs: null,
      reportPath: opened.reportPath,
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.startsWith(BOM) ? rawLine.slice(1) : rawLine;
    if (line.trim() === '') continue;
    const match = LINE.exec(line);
    const endedAt = match ? localIso(match[1]) : null;
    if (!match || endedAt === null) {
      skipped += 1;
      continue;
    }
    const [, at, routine, rest] = match;

    // Étape intermédiaire (`calcul faits OK 1s …`) : le run reste ouvert, sa fin viendra sur une autre ligne.
    if (steps.has(rest.split(' ', 1)[0])) continue;

    if (rest === OPEN_KEYWORD || rest.startsWith(OPEN_KEYWORD + ' ')) {
      const previous = open.get(routine);
      if (previous) unfinished(routine, previous, false);
      open.set(routine, { at, reportPath: rest.slice(OPEN_KEYWORD.length).trim() || null });
      continue;
    }

    // Les champs ne se cherchent que dans la tête : un `30s` du message n'est jamais une durée.
    const separator = rest.indexOf(MESSAGE_SEPARATOR);
    let head = separator === -1 ? rest : rest.slice(0, separator);
    const message = separator === -1 ? null : rest.slice(separator + MESSAGE_SEPARATOR.length).trim();
    let reportPath: string | null = null;
    const pathMatch = REPORT_PATH.exec(head);
    if (pathMatch) {
      reportPath = pathMatch[1];
      head = head.slice(0, pathMatch.index);
    }
    const tokens = head.split(/\s+/).filter(Boolean);
    let rawStatus = tokens[0] ?? '';
    let stepTokens = tokens.slice(1);
    if (DURATION.test(rawStatus)) {
      rawStatus = '';
      stepTokens = tokens;
    }
    let durationSeconds: number | null = null;
    const durationIndex = stepTokens.findLastIndex((token) => DURATION.test(token));
    if (durationIndex !== -1) {
      durationSeconds = Number.parseInt(stepTokens[durationIndex], 10);
      stepTokens = stepTokens.filter((_, index) => index !== durationIndex);
    }
    const step = stepTokens.join(' ');

    const mapped = (Object.hasOwn(config.statuses, rawStatus) ? config.statuses[rawStatus] : undefined) as RunStatus | undefined;
    const status: RunStatus = mapped ?? 'INCONNU';
    let cause: string | null;
    if (status === 'ECHEC') cause = [step, message].filter((part) => part).join(MESSAGE_SEPARATOR) || null;
    else if (mapped === undefined) cause = `état hérité « ${rawStatus} »`;
    else cause = message || null;

    const opened = open.get(routine);
    open.delete(routine);
    let startedAt: string;
    let durationMs: number | null;
    if (opened) {
      startedAt = localIso(opened.at) as string;
      durationMs = durationSeconds !== null ? durationSeconds * 1000 : Date.parse(endedAt) - Date.parse(startedAt);
    } else if (durationSeconds !== null) {
      durationMs = durationSeconds * 1000;
      startedAt = new Date(Date.parse(endedAt) - durationMs).toISOString();
    } else {
      startedAt = endedAt;
      durationMs = null;
    }
    entries.push({
      id: `legacy:${at}|${routine}|${rawStatus}`,
      ...base(routine),
      rawStatus,
      status,
      cause,
      startedAt,
      endedAt,
      durationMs,
      reportPath: reportPath ?? opened?.reportPath ?? null,
    });
  }

  for (const [routine, opened] of open) unfinished(routine, opened, true);
  entries.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  return { entries, skipped };
}

/** Lit le fichier du journal ; un journal absent ou illisible donne `error` et aucune entrée. */
export function loadJournal(config: LegacyJournalConfig, now = Date.now()): JournalLoad {
  let text: string;
  try {
    text = readFileSync(config.file, 'utf8');
  } catch (error) {
    return { entries: [], skipped: 0, error: `journal illisible (${config.file}) : ${(error as Error).message}` };
  }
  return parseJournal(text, config, now);
}

/** Rapport hérité résolu : fichier réel sous le dossier du journal, avec sa version (mtime, taille). */
export type ResolvedLegacyReport =
  | { file: string; extension: '.md' | '.log'; mtimeMs: number; size: number }
  | { error: 'hors du dossier du journal' | 'absent' };

/**
 * Confinement d'un rapport hérité, partagé par la route de détail et la recherche : extension `.md` ou `.log`,
 * contrôle lexical puis par realpath (liens, casse). Ne lit pas le contenu.
 */
export function resolveLegacyReport(entry: LegacyEntry, journalDir: string, realDirHint?: string): ResolvedLegacyReport {
  if (entry.reportPath === null) return { error: 'absent' };
  const extension = path.extname(entry.reportPath).toLowerCase();
  if (extension !== '.md' && extension !== '.log') return { error: 'hors du dossier du journal' };
  // Contrôle lexical d'abord (hors dossier = refus même si le fichier n'existe pas), puis par realpath (liens, casse).
  if (!isInside(path.resolve(journalDir), path.resolve(entry.reportPath))) return { error: 'hors du dossier du journal' };
  try {
    const realFile = realpathSync(entry.reportPath);
    const realDir = realDirHint ?? realpathSync(journalDir);
    if (!isInside(realDir, realFile)) return { error: 'hors du dossier du journal' };
    const stats = statSync(realFile);
    if (!stats.isFile()) return { error: 'absent' };
    return { file: realFile, extension, mtimeMs: stats.mtimeMs, size: stats.size };
  } catch {
    return { error: 'absent' };
  }
}

/** Texte d'un rapport hérité sans BOM. */
export function stripBom(content: string): string {
  return content.startsWith(BOM) ? content.slice(1) : content;
}

/** Rapport d'une entrée, lu seulement sous le dossier du journal. */
export function legacyReport(entry: LegacyEntry, journalDir: string): LegacyReport {
  const resolved = resolveLegacyReport(entry, journalDir);
  if ('error' in resolved) return { error: resolved.error };
  let content: string;
  try {
    content = stripBom(readFileSync(resolved.file, 'utf8'));
  } catch {
    return { error: 'absent' };
  }
  if (resolved.extension === '.md') return { frontmatter: {}, body: content };
  // Journal brut : clôture plus longue que toute suite de backticks du contenu, pour qu'il ne sorte pas du bloc.
  const longest = Math.max(0, ...(content.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return { frontmatter: {}, body: `${fence}\n${content.replace(/\r?\n$/, '')}\n${fence}\n` };
}

/** Masque les entrées héritées qui chevauchent un run AgenticOS de la même action (marge 60 s). */
export function dedupe(
  entries: LegacyEntry[],
  runs: { actionId: string; createdAt: string; startedAt: string | null; endedAt: string | null }[],
  now = Date.now(),
): LegacyEntry[] {
  const windows = runs.map((run) => ({
    actionId: run.actionId,
    from: Date.parse(run.startedAt ?? run.createdAt),
    to: run.endedAt ? Date.parse(run.endedAt) : now,
  }));
  return entries.filter((entry) => {
    const from = Date.parse(entry.startedAt);
    // Sans fin : l'intervalle court jusqu'à now seulement si l'entrée est EN_COURS ; un DEBUT orphelin (ECHEC) est un instant.
    const to = entry.endedAt ? Date.parse(entry.endedAt) : entry.status === 'EN_COURS' ? now : from;
    return !windows.some(
      (win) => win.actionId === entry.actionId && from - DEDUPE_MARGIN_MS <= win.to && win.from - DEDUPE_MARGIN_MS <= to,
    );
  });
}
