// Motif de refus (#42, D209) : cinq puces, une seule active, retirable d'un second clic ; précision en texte libre
// facultative (2 000 caractères). Un refus sans motif ni texte reste possible. Le composant rend `{ motif?, texte? }` à son
// parent (corps de POST /api/runs/:id/decision) ; il n'envoie rien lui-même. Le texte n'est qu'affiché, jamais interprété.

import { useId } from 'react';
import { MAX_REFUSAL_TEXT, MOTIF_LABELS, REFUSAL_MOTIFS, cleanRefusalText, clickMotif, counterLive, typeRefusal } from '../refusalModel.ts';
import type { RefusalDraft } from '../refusalModel.ts';
import '../quality.css';

export type { RefusalDraft };

export interface RefusalReasonsProps {
  value: RefusalDraft;
  onChange: (next: RefusalDraft) => void;
  disabled?: boolean;
}

export function RefusalReasons({ value, onChange, disabled = false }: RefusalReasonsProps) {
  const legendId = useId();
  const textId = useId();
  const text = value.texte ?? '';
  const used = Array.from(cleanRefusalText(text)).length;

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
            onClick={() => onChange(clickMotif(value, motif))}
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
          onChange={(event) => onChange(typeRefusal(value.motif ?? null, event.target.value))}
        />
        <p className="qreasons__count num" data-near={used >= MAX_REFUSAL_TEXT - 100 ? 'true' : undefined} aria-live={counterLive(used) ? 'polite' : 'off'}>
          {used}/{MAX_REFUSAL_TEXT}
        </p>
      </div>
    </div>
  );
}
