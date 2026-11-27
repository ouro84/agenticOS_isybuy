// Motif de refus : logique pure de RefusalReasons (#42, D209). Aucun DOM : testée par test/quality-refusal-model.test.ts.
import type { RefusalMotif } from './qualityApi.ts';
import { toggleMotif } from './qualityModel.ts';

/** Mêmes motifs, même ordre que `REFUSAL_MOTIFS` de src/quality/mark.ts (le front n'importe rien de src/) ; test d'alignement. */
export const REFUSAL_MOTIFS: readonly RefusalMotif[] = ['inexact', 'incomplet', 'mauvaise-cible', 'deja-fait', 'pas-maintenant'];

export const MOTIF_LABELS: Record<RefusalMotif, string> = {
  inexact: 'Inexact',
  incomplet: 'Incomplet',
  'mauvaise-cible': 'Mauvaise cible',
  'deja-fait': 'Déjà fait',
  'pas-maintenant': 'Pas maintenant',
};

/** Libellé d'un compte de refus, « sans motif » compris. */
export const motifLabel = (key: RefusalMotif | 'sans-motif'): string => (key === 'sans-motif' ? 'Sans motif' : MOTIF_LABELS[key]);

/** Limite de la précision, en points de code (comme MAX_QUALITY_TEXT du serveur). */
export const MAX_REFUSAL_TEXT = 2000;

export interface RefusalDraft {
  motif?: RefusalMotif;
  texte?: string;
}

// Contrôles hors tabulation et saut de ligne (NUL compris), et U+007F à U+009F : le serveur les refuse ou les retire.
const CONTROLS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;

/** Texte saisi : contrôles retirés, borné à 2 000 points de code (jamais au milieu d'une paire de substitution). */
export function cleanRefusalText(input: string): string {
  return Array.from(input.replace(CONTROLS, '')).slice(0, MAX_REFUSAL_TEXT).join('');
}

/** Brouillon rendu au parent : motif seulement s'il est actif, texte seulement s'il n'est pas vide. */
export function buildRefusal(motif: RefusalMotif | null, rawText: string): RefusalDraft {
  const texte = cleanRefusalText(rawText);
  const next: RefusalDraft = {};
  if (motif !== null) next.motif = motif;
  if (texte.trim() !== '') next.texte = texte;
  return next;
}

/** Brouillon en cours de saisie : le texte reste brut (espaces, contrôles), seul un texte vide disparaît ; le nettoyage se fait à l'envoi (decisionBody). */
export function typeRefusal(motif: RefusalMotif | null, rawText: string): RefusalDraft {
  const next: RefusalDraft = {};
  if (motif !== null) next.motif = motif;
  if (rawText !== '') next.texte = rawText;
  return next;
}

/** Clic sur une puce : la même puce se retire, une autre remplace ; le texte brut est gardé. */
export const clickMotif = (draft: RefusalDraft, motif: RefusalMotif): RefusalDraft =>
  typeRefusal(toggleMotif(draft.motif ?? null, motif), draft.texte ?? '');

/** Le compteur n'est annoncé aux lecteurs d'écran qu'à l'approche de la limite (200 caractères avant). */
export const counterLive = (used: number): boolean => used >= MAX_REFUSAL_TEXT - 200;

/**
 * Corps de `POST /api/runs/:id/decision` (D220) : `motif` et `texte` seulement pour un refus et seulement s'ils sont posés ;
 * sans eux le corps reste exactement `{ outcome }`.
 */
export function decisionBody(outcome: 'refused' | 'accepted', draft: RefusalDraft = {}): { outcome: 'refused' | 'accepted'; motif?: RefusalMotif; texte?: string } {
  if (outcome !== 'refused') return { outcome };
  const { motif, texte } = buildRefusal(draft.motif ?? null, draft.texte ?? '');
  return { outcome, ...(motif !== undefined && { motif }), ...(texte !== undefined && { texte }) };
}
