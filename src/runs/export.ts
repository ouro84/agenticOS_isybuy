// Export des marques (#23) : une ligne par run AgenticOS, avec ce qu'Arnaud en a fait (lu, refusé, autorisé,
// rejoué, continué, et la marque `qualite` d'ADR-0039). L'OS donne les faits ; le fournisseur en tire ses taux
// d'acceptation (ADR-0001). Lecture seule des dossiers de runs : fichiers = vérité (ADR-0003).

import { readdirSync } from 'node:fs';
import { parseQualityMark } from '../quality/mark.ts';
import type { QualityMark } from '../quality/mark.ts';
import { isRunIdShape, readMarks, readMeta, runsDir } from './store.ts';
import type { RunMarks, RunMeta } from './store.ts';

export interface MarkRow {
  id: string;
  actionId: string;
  provider: string;
  status: RunMeta['status'];
  createdAt: string;
  endedAt: string | null;
  costUsd: number | null;
  /** Modèle de la session principale (ADR-0042) ; null avant #81 ou sans init. */
  model: string | null;
  /** Coût propre par modèle, sous-agents compris (ADR-0042) ; null sans relevé. */
  costByModel: Record<string, number> | null;
  /** Résumé du CR en une phrase (ADR-0048), revalidé à la relecture ; null sans phrase. */
  resume: string | null;
  /** Minutes gagnées déclarées par l'action au lancement (`gain_minutes`), null sans déclaration. */
  gainMinutes: number | null;
  readAt: string | null;
  /** `refused` : refus posé sur un A_VALIDER ; `authorized` : une suite autorisée en est partie ; null sinon. */
  decision: 'refused' | 'authorized' | null;
  /** Runs lancés par Rejouer depuis celui-ci. */
  replayedBy: string[];
  /** Suites (Continuer, Autoriser et continuer) parties de celui-ci. */
  continuedBy: string[];
  /** Run parent si celui-ci est une suite, run rejoué s'il vient de Rejouer. */
  parentRunId: string | null;
  replayOf: string | null;
  /**
   * Marque `qualite` (ADR-0039) : verdict, geste, motif et texte du dernier geste d'Arnaud, revalidés par
   * `parseQualityMark` (marks.json est une donnée modifiable). null sans marque ou si elle ne se relit pas.
   */
  qualite: QualityMark | null;
}

export interface MarkFilter {
  /** Runs créés à partir de cet instant. */
  since?: Date;
  provider?: string;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const PROVIDER = /^[A-Za-z0-9 ._-]{1,64}$/;

/** Filtre lu d'un texte (CLI, requête HTTP) : jour `AAAA-MM-JJ` en heure locale, nom de fournisseur borné. */
export function parseMarkFilter(since: string | undefined, provider: string | undefined): MarkFilter | { error: string } {
  const filter: MarkFilter = {};
  if (since !== undefined && since !== '') {
    const day = DAY.exec(since);
    const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : null;
    if (!day || !date || date.getDate() !== Number(day[3])) return { error: `--since : jour AAAA-MM-JJ attendu, reçu « ${since.slice(0, 40)} »` };
    filter.since = date;
  }
  if (provider !== undefined && provider !== '') {
    if (!PROVIDER.test(provider)) return { error: `--provider : nom invalide « ${provider.slice(0, 40)} »` };
    filter.provider = provider;
  }
  return filter;
}

/**
 * Lignes d'export, triées par date de création. Fonction pure : les marques se lisent par `marksOf`, `now` borne la
 * date d'une marque `qualite` relue (5 min dans le futur au plus).
 */
export function buildMarkRows(metas: RunMeta[], marksOf: (id: string) => RunMarks | null, filter: MarkFilter = {}, now = Date.now()): MarkRow[] {
  const replayedBy = new Map<string, string[]>();
  const continuedBy = new Map<string, string[]>();
  const authorized = new Set<string>();
  for (const meta of metas) {
    if (meta.replayOf) replayedBy.set(meta.replayOf, [...(replayedBy.get(meta.replayOf) ?? []), meta.id]);
    if (meta.parentRunId) {
      continuedBy.set(meta.parentRunId, [...(continuedBy.get(meta.parentRunId) ?? []), meta.id]);
      if (meta.authorization) authorized.add(meta.parentRunId);
    }
  }
  const since = filter.since?.getTime();
  return metas
    .filter((meta) => (since === undefined || Date.parse(meta.createdAt) >= since) && (filter.provider === undefined || meta.provider === filter.provider))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((meta) => {
      const marks = marksOf(meta.id);
      const refused = typeof marks?.decision === 'object' && marks.decision !== null
        && (marks.decision as { outcome?: unknown }).outcome === 'refused';
      const gain: unknown = (meta.action as { gainMinutes?: unknown }).gainMinutes;
      return {
        id: meta.id,
        actionId: meta.actionId,
        provider: meta.provider,
        status: meta.status,
        createdAt: meta.createdAt,
        endedAt: meta.endedAt,
        costUsd: meta.costUsd,
        model: meta.model ?? null,
        costByModel: meta.costByModel ?? null,
        resume: meta.resume ?? null,
        gainMinutes: typeof gain === 'number' ? gain : null,
        readAt: marks?.readAt ?? null,
        decision: refused ? 'refused' : authorized.has(meta.id) ? 'authorized' : null,
        replayedBy: replayedBy.get(meta.id) ?? [],
        continuedBy: continuedBy.get(meta.id) ?? [],
        parentRunId: meta.parentRunId ?? null,
        replayOf: meta.replayOf ?? null,
        qualite: parseQualityMark(marks?.qualite, now),
      };
    });
}

/** Lit tous les runs de `runsDir()` ; un run illisible est ignoré (il apparaît déjà en erreur au dashboard). */
export function exportMarks(filter: MarkFilter = {}): MarkRow[] {
  let names: string[];
  try {
    names = readdirSync(runsDir());
  } catch {
    return [];
  }
  const metas: RunMeta[] = [];
  for (const name of names) {
    if (!isRunIdShape(name)) continue;
    try {
      metas.push(readMeta(name));
    } catch {
      // meta.json absent ou illisible : pas une ligne d'export.
    }
  }
  return buildMarkRows(metas, readMarks, filter);
}
