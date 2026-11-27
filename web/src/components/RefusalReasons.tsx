// Motif de refus (#42, D209) : cinq puces, une seule active, retirable d'un second clic ; précision en texte libre
// facultative (2 000 caractères). Un refus sans motif ni texte reste possible. Le composant rend `{ motif?, texte? }` à son
// parent (corps de POST /api/runs/:id/decision) ; il n'envoie rien lui-même. Le texte n'est qu'affiché, jamais interprété.

import { useId } from 'react';
import type { RefusalMotif } from '../qualityApi.ts';
import { toggleMotif } from '../qualityModel.ts';
import '../quality.css';

/** Mêmes motifs, même ordre que `REFUSAL_MOTIFS` de src/quality/mark.ts (le front n'importe rien de src/). */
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

export interface RefusalReasonsProps {
  value: RefusalDraft;
  onChange: (next: RefusalDraft) => void;
  disabled?: boolean;
}

/** Le texte tel que saisi, sans caractère nul, borné en points de code (le serveur refuse NUL et plus de 2 000). */
function clean(input: string): string {
  const chars = Array.from(input.replace(/\u0000/g, ''));
  return chars.length > MAX_REFUSAL_TEXT ? chars.slice(0, MAX_REFUSAL_TEXT).join('') : chars.join('');
}

export function RefusalReasons({ value, onChange, disabled = false }: RefusalReasonsProps) {
  const legendId = useId();
  const textId = useId();
  const text = value.texte ?? '';
  const used = Array.from(text).length;

  const emit = (motif: RefusalMotif | null, raw: string): void => {
    const texte = clean(raw);
    const next: RefusalDraft = {};
    if (motif !== null) next.motif = motif;
    if (texte.trim() !== '') next.texte = texte;
    onChange(next);
  };

  return (
    <div className="qreasons" role="group" aria-labelledby={legendId}>
      <p className="qreasons__legend" id={legendId}>
        Pourquoi refuser ? <span className="faint">Facultatif.</span>
      </p>
      <div className="qreasons__chips">
        {REFUSAL_MOTIFS.map((motif) => (
          <button
            key={motif}
            type="button"
            className="qchip"
            aria-pressed={value.motif === motif}
            disabled={disabled}
            onClick={() => emit(toggleMotif(value.motif ?? null, motif), text)}
          >
            {MOTIF_LABELS[motif]}
          </button>
        ))}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={textId}>
          Précision
        </label>
        <textarea
          id={textId}
          className="input input--area"
          value={text}
          disabled={disabled}
          rows={3}
          placeholder="Ce qu’il fallait faire autrement (facultatif)"
          onChange={(event) => emit(value.motif ?? null, event.target.value)}
        />
        <p className="qreasons__count num" data-near={used >= MAX_REFUSAL_TEXT - 100 ? 'true' : undefined} aria-live="polite">
          {used}/{MAX_REFUSAL_TEXT}
        </p>
      </div>
    </div>
  );
}
