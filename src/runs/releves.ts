// Bloc `releves` d'un compte rendu (#159, ADR-0057) : relevés d'un suivi post-livraison, une entrée par sujet et par
// livraison. Donnée NON FIABLE : ce module extrait le tableau (128 Ko, 20 entrées) sans en valider le contenu, que
// `subjects/followup.ts` contrôle entrée par entrée. `readReleves` revalide le résumé `meta.releves` relu d'un meta.json.

import { SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import { capWarnings, parseArrayBlock } from './blocks.ts';
import { isRecord } from './proposals.ts';

export const MAX_RELEVES = 20;
export const MAX_RELEVES_BLOCK_BYTES = 128 * 1024;
export const MAX_RELEVES_WARNINGS = 20;
const MAX_WARNING_LENGTH = 300;
const MAX_SUMMARIES = 20;

export interface ParsedReleves {
  absent: boolean;
  /** Entrées brutes (objets) : à valider une à une par `validateReleveEntry`. */
  entries: Record<string, unknown>[];
  error: string | null;
  warnings: string[];
}

/** Extrait le bloc ```releves d'un compte rendu. Ne lève jamais. */
export function parseReleves(report: string): ParsedReleves {
  try {
    const block = parseArrayBlock(report, 'releves', { maxBytes: MAX_RELEVES_BLOCK_BYTES, maxItems: MAX_RELEVES });
    return { absent: block.absent, entries: block.items, error: block.error, warnings: capWarnings(block.warnings, MAX_RELEVES_WARNINGS) };
  } catch {
    return { absent: false, entries: [], error: 'Analyse du bloc releves impossible.', warnings: [] };
  }
}

export interface RelevesSummary {
  sujet: string;
  version: string;
  semaines: number;
  ouvert: boolean;
  bilan: boolean;
  attente: boolean;
}
/** Ce que le worker écrit dans `meta.json` : ce qui est entré, ce qui a été écarté et pourquoi. */
export interface RelevesRecord {
  enregistres: number;
  ecartes: number;
  avertissements: string[];
  bilans: number;
  suivis: RelevesSummary[];
}

const count = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000 ? value : null);

/** `meta.releves` relu champ par champ (meta.json est modifiable) ; `null` si la forme est mauvaise. */
export function readReleves(raw: unknown): RelevesRecord | null {
  if (!isRecord(raw)) return null;
  const enregistres = count(raw.enregistres);
  const ecartes = count(raw.ecartes);
  const bilans = count(raw.bilans);
  if (enregistres === null || ecartes === null || bilans === null) return null;
  if (!Array.isArray(raw.avertissements) || raw.avertissements.length > MAX_RELEVES_WARNINGS) return null;
  const avertissements: string[] = [];
  for (const line of raw.avertissements) {
    if (typeof line !== 'string') return null;
    // Ligne d'une ligne, bornée : le texte vient d'un fichier modifiable.
    avertissements.push(line.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').trim().slice(0, MAX_WARNING_LENGTH));
  }
  if (!Array.isArray(raw.suivis) || raw.suivis.length > MAX_SUMMARIES * 5) return null;
  const suivis: RelevesSummary[] = [];
  for (const item of raw.suivis) {
    if (!isRecord(item)) return null;
    const semaines = count(item.semaines);
    if (typeof item.sujet !== 'string' || !SUBJECT_ID_PATTERN.test(item.sujet) || typeof item.version !== 'string' || !/^[0-9]{1,12}$/.test(item.version)) return null;
    if (semaines === null || semaines > 12 || typeof item.ouvert !== 'boolean' || typeof item.bilan !== 'boolean' || typeof item.attente !== 'boolean') return null;
    suivis.push({ sujet: item.sujet, version: item.version, semaines, ouvert: item.ouvert, bilan: item.bilan, attente: item.attente });
  }
  return { enregistres, ecartes, avertissements, bilans, suivis };
}
