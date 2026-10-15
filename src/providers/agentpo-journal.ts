// Adaptateur de transition, spécifique au journal AgentPO (`journal/routines/_execution.log`) ; retiré en M5 (ADR-0001, R17).
// Squelette : signatures fixées par le plan 02-01 ; l'implémentation arrive dans la tâche 2.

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

/** Lecture pure du texte du journal. */
export function parseJournal(_text: string, _config: LegacyJournalConfig, _now = Date.now()): JournalParse {
  throw new Error('non implémenté');
}

/** Lit le fichier du journal ; un journal absent ou illisible donne `error` et aucune entrée. */
export function loadJournal(_config: LegacyJournalConfig, _now = Date.now()): JournalLoad {
  throw new Error('non implémenté');
}

/** Rapport d'une entrée, lu seulement sous le dossier du journal. */
export function legacyReport(_entry: LegacyEntry, _journalDir: string): LegacyReport {
  throw new Error('non implémenté');
}

/** Masque les entrées héritées qui chevauchent un run AgenticOS de la même action (marge 60 s). */
export function dedupe(
  entries: LegacyEntry[],
  _runs: { actionId: string; createdAt: string; startedAt: string | null; endedAt: string | null }[],
  _now = Date.now(),
): LegacyEntry[] {
  return entries;
}
