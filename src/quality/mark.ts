// Marque de qualité d'un geste d'Arnaud (issue #42, ADR-0039) : forme, bornes et relecture défensive.
// Pur. Une marque relue du disque est une donnée modifiable (OneDrive) : `parseQualityMark` la revalide champ par champ.

export const QUALITY_VERDICTS = ['tel-quel', 'retouche', 'rejete'] as const;
export const REFUSAL_MOTIFS = ['inexact', 'incomplet', 'mauvaise-cible', 'deja-fait', 'pas-maintenant'] as const;
export const QUALITY_GESTURES = ['autoriser', 'refuser', 'repondre', 'valider-revision', 'recette'] as const;
export type QualityVerdict = (typeof QUALITY_VERDICTS)[number];
export type RefusalMotif = (typeof REFUSAL_MOTIFS)[number];
export type QualityGesture = (typeof QUALITY_GESTURES)[number];

export const MOTIF_LABELS: Record<RefusalMotif, string> = {
  inexact: 'Inexact',
  incomplet: 'Incomplet',
  'mauvaise-cible': 'Mauvaise cible',
  'deja-fait': 'Déjà fait',
  'pas-maintenant': 'Pas maintenant',
};

/** Texte libre d'une marque : 2 000 points de code au plus. */
export const MAX_QUALITY_TEXT = 2000;

export interface QualityMark {
  verdict: QualityVerdict;
  geste: QualityGesture;
  motif?: RefusalMotif;
  texte?: string;
  at: string;
}

// Même motif que `ISO_INSTANT` de `src/server/marks.ts` (non exporté).
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const MAX_FUTURE_MS = 5 * 60_000;

/** Texte nettoyé : trim ; vide → `undefined` ; coupé au point de code (jamais au milieu d'une paire de substitution), suivi de « … ». */
export function clipText(text: string): string | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  const points = Array.from(trimmed);
  return points.length > MAX_QUALITY_TEXT ? `${points.slice(0, MAX_QUALITY_TEXT).join('')}…` : trimmed;
}

const inList = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/**
 * Relit une marque : objet, verdict et geste connus, `at` ISO pas plus de 5 min dans le futur, motif connu s'il est
 * là, texte de `MAX_QUALITY_TEXT + 1` points de code au plus (le « … » compris). Tout écart rend `null`.
 * Rend une copie : les champs inconnus tombent.
 */
export function parseQualityMark(raw: unknown, now: number): QualityMark | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const own = (key: string): unknown => (Object.hasOwn(raw, key) ? (raw as Record<string, unknown>)[key] : undefined);
  const verdict = own('verdict');
  const geste = own('geste');
  const at = own('at');
  if (!inList(QUALITY_VERDICTS, verdict) || !inList(QUALITY_GESTURES, geste)) return null;
  if (typeof at !== 'string' || !ISO_INSTANT.test(at)) return null;
  const time = Date.parse(at);
  if (Number.isNaN(time) || time > now + MAX_FUTURE_MS) return null;
  const mark: QualityMark = { verdict, geste, at };
  const motif = own('motif');
  if (motif !== undefined) {
    if (!inList(REFUSAL_MOTIFS, motif)) return null;
    mark.motif = motif;
  }
  const texte = own('texte');
  if (texte !== undefined) {
    if (typeof texte !== 'string' || Array.from(texte).length > MAX_QUALITY_TEXT + 1) return null;
    mark.texte = texte;
  }
  return mark;
}
