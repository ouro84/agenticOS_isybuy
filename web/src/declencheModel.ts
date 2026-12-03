// Panneau « Déclenchements » d'un run de sonde (#46, ADR-0052, maquette docs/design/sonde-collecte-46-77) : logique pure,
// sans React. Bilan en une ligne, issue de chaque départ, run vers lequel renvoyer. Tout ce qui vient du `meta.json`
// (clé, raison) est du texte brut : ces fonctions ne produisent que des chaînes.

import type { Declenchement, DeclenchementIssue, RunStatus, RunSummary } from './api.ts';
import { formatDate, plural } from './format.ts';

/** Ordre du bilan et des libellés : ce qui est parti d'abord. */
export const ISSUE_ORDER: readonly DeclenchementIssue[] = ['lance', 'doublon', 'refuse', 'erreur', 'invalide'];

export const ISSUE_LABEL: Record<DeclenchementIssue, string> = {
  lance: 'Lancé',
  doublon: 'Doublon',
  refuse: 'Refusé',
  erreur: 'Erreur',
  invalide: 'Invalide',
};

/** Forme de statut qui porte l'issue (pictogramme de la maquette) : jamais la couleur seule. */
export const ISSUE_GLYPH: Record<DeclenchementIssue, RunStatus> = {
  lance: 'OK',
  doublon: 'ARRETE',
  refuse: 'PARTIEL',
  erreur: 'PANNE',
  invalide: 'PANNE',
};

const NOUN: Record<DeclenchementIssue, [string, string]> = {
  lance: ['lancé', 'lancés'],
  doublon: ['doublon', 'doublons'],
  refuse: ['refusé', 'refusés'],
  erreur: ['erreur', 'erreurs'],
  invalide: ['invalide', 'invalides'],
};

/** Raison affichée : une ligne, 200 caractères au plus. */
const REASON_MAX = 200;
export const cleanReason = (raison: string | undefined): string | null => {
  const text = (raison ?? '').replace(/\s+/gu, ' ').trim();
  if (text === '') return null;
  return text.length > REASON_MAX ? `${text.slice(0, REASON_MAX - 1)}…` : text;
};

export interface SummaryPart {
  issue: DeclenchementIssue;
  /** « 2 lancés », « 1 refusé (plafond atteint) ». */
  text: string;
  /** Les départs réussis se lisent en gras. */
  strong: boolean;
}

/**
 * Bilan : un morceau par issue présente, dans l'ordre de `ISSUE_ORDER`. Les raisons distinctes des refus suivent leur
 * compte entre parenthèses (le plafond atteint, la pause) : c'est ce qu'Arnaud cherche quand rien ne part.
 */
export function summaryParts(list: readonly Declenchement[]): SummaryPart[] {
  const parts: SummaryPart[] = [];
  for (const issue of ISSUE_ORDER) {
    const entries = list.filter((d) => d.issue === issue);
    if (entries.length === 0) continue;
    const [one, many] = NOUN[issue];
    let text = plural(entries.length, one, many);
    if (issue === 'refuse') {
      const reasons = [...new Set(entries.map((d) => cleanReason(d.raison)).filter((r): r is string => r !== null))];
      if (reasons.length > 0) text += ` (${reasons.join(' ; ')})`;
    }
    parts.push({ issue, text, strong: issue === 'lance' });
  }
  return parts;
}

/** Lien de la colonne « Run » : le run, sa pastille compacte si la liste le connaît, et le texte qui le désigne. */
export interface RunLink {
  id: string;
  /** Statut du run, quand la liste des runs le fournit ; sinon pas de pastille. */
  status: RunStatus | null;
  label: string;
}

const clock = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

/**
 * Run vers lequel renvoie un départ : `lance` donne « product-recette · 11:00 », `doublon` « déjà traité · jeu. 3 déc.
 * 15:00 » ; un run absent de la liste (purgé, hors des 500 derniers) garde son id, sans pastille. Aucun lien sans `runId`.
 */
export function runLink(entry: Declenchement, runs: ReadonlyMap<string, RunSummary>): RunLink | null {
  const id = entry.runId;
  if (typeof id !== 'string' || id === '') return null;
  const run = runs.get(id);
  if (!run) return { id, status: null, label: id };
  if (entry.issue === 'doublon') return { id, status: run.status, label: `déjà traité · ${formatDate(run.createdAt)}` };
  const at = clock(run.createdAt);
  return { id, status: run.status, label: at === '' ? run.actionId : `${run.actionId} · ${at}` };
}

/** Index des runs par id, pour `runLink`. */
export const runsById = (items: readonly RunSummary[] | undefined): Map<string, RunSummary> => new Map((items ?? []).map((run) => [run.id, run]));
