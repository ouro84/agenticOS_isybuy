import { useEffect, useState } from 'react';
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
 * Pastille d'autonomie de la barre haute (#45, ADR-0050) : « Auto 3/10 », « Pause autonome », « Plafond atteint » ou « Coupé ».
 * Un clic bascule la pause globale par `POST /api/autonomy/pause` ; l'état revient de la relecture, jamais d'un calcul local.
 * Inactive en `aria-disabled` (requête en cours, fichier illisible) : le focus et l'infobulle restent au clavier. Un refus ou
 * un échec du POST (429, 503, refus du CLI) s'affiche sous la pastille, comme dans le bandeau d'autonomie.
 */
export function AutonomyPill() {
  const { data, reload } = useAutonomy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pill = pillOf(data);
  // Un changement d'état venu du flux (autre onglet, CLI) rend le message d'échec caduc.
  const stateKey = pill?.state ?? '';
  useEffect(() => setError(null), [stateKey]);
  if (pill === null || data === null) return null;
  const inactive = busy || pill.disabled;
  const toggle = async () => {
    if (inactive) return;
    setBusy(true);
    setError(null);
    try {
      await setPause(!data.pause.active);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      reload();
    }
  };
  return (
    <span className="topbar__auto-wrap">
      <button
        type="button"
        className="topbar__auto"
        data-state={pill.state}
        aria-label={pill.aria}
        aria-busy={busy || undefined}
        aria-disabled={inactive ? 'true' : undefined}
        title={pill.title}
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
      {error ? (
        <span className="topbar__auto-err" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
