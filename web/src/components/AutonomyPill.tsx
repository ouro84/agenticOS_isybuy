import { useState } from 'react';
import { setPause } from '../autonomyApi.ts';
import { pillOf } from '../autonomyPill.ts';
import { useAutonomy } from '../hooks.ts';
import { AutoGlyph, PauseGlyph } from './AutonomyBits.tsx';
import '../autonomy.css';

const glyph = { className: 'glyph', viewBox: '0 0 20 20', 'aria-hidden': true, focusable: false } as const;

const WarnGlyph = () => (
  <svg {...glyph} data-glyph="plafond">
    <path d="M10 2.5l8 14.5H2z" />
    <path d="M10 8v4.2M10 14.6v.1" />
  </svg>
);

/**
 * Pastille d'autonomie de la barre haute (#45, ADR-0050) : « Auto 3/10 », « Pause autonome » ou « Plafond atteint ».
 * Un clic bascule la pause globale par `POST /api/autonomy/pause` ; l'état revient de la relecture, jamais d'un calcul local.
 */
export function AutonomyPill() {
  const { data, reload } = useAutonomy();
  const [busy, setBusy] = useState(false);
  const pill = pillOf(data);
  if (pill === null || data === null) return null;
  const toggle = async () => {
    setBusy(true);
    try {
      await setPause(!data.pause.active);
    } catch {
      // l'état affiché reste celui du serveur : la relecture ci-dessous le montre
    } finally {
      setBusy(false);
      reload();
    }
  };
  return (
    <button
      type="button"
      className="topbar__auto"
      data-state={pill.state}
      aria-pressed={pill.pressed}
      aria-label={pill.aria}
      aria-busy={busy || undefined}
      title={pill.title}
      disabled={busy || pill.disabled}
      onClick={() => void toggle()}
    >
      <span className="topbar__auto-in">
        {pill.state === 'pause' ? <PauseGlyph /> : pill.state === 'on' ? <AutoGlyph /> : <WarnGlyph />}
        <span className="topbar__auto-label">{pill.label}</span>
        {pill.count !== null ? (
          <b className="num">
            {pill.count}
            <small>{pill.cap}</small>
          </b>
        ) : null}
      </span>
    </button>
  );
}
