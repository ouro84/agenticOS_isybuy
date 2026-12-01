// Bloc « Autonomie » de la fiche d'une action (#44, ADR-0047), sous « Qualité · 30 jours ». Trois niveaux, l'état
// (candidate, actif, suspendue, en pause), et les accords d'écriture externe outil par outil, chacun par un dialogue à
// deux clics. Toute écriture passe par le serveur, qui lance `agenticos autonomie` ; le bloc relit l'état rendu.

import * as Dialog from '@radix-ui/react-dialog';
import { useId, useState } from 'react';
import { AUTONOMY_LEVELS, grantTool, levelLabel, revokeTool, setLevel, toolShortName } from '../autonomyApi.ts';
import type { ActionAutonomy, AutonomyLevel, AutonomyState } from '../autonomyApi.ts';
import { Link } from './Link.tsx';
import { ModeBadge } from './AutonomyBits.tsx';
import { runPath } from '../routes.ts';
import '../autonomy.css';

const CANDIDATE = 5;

function dateLabel(iso: string | null): string {
  if (iso === null) return '?';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '?';
  return d.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
}

/** Serveur d'un outil MCP (`mcp__serveur__outil`), pour l'afficher à côté du nom court. */
const serverOf = (tool: string): string => {
  const parts = tool.split('__');
  return parts.length >= 3 ? parts[1]! : '';
};

interface Props {
  actionId: string;
  label: string;
  state: AutonomyState;
  onChanged: () => void;
}

export function AutonomyBlock({ actionId, label, state, onChanged }: Props) {
  const titleId = useId();
  const row: ActionAutonomy | undefined = state.actions[actionId];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmAuto, setConfirmAuto] = useState(false);
  const [granting, setGranting] = useState<string | null>(null);
  if (row === undefined) return null;

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChanged();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const choose = (level: AutonomyLevel) => {
    if (level === row.niveau && level !== 'automatique') return;
    if (level === 'automatique' && row.streak < CANDIDATE && !confirmAuto) {
      setConfirmAuto(true);
      return;
    }
    setConfirmAuto(false);
    void act(() => setLevel(actionId, level));
  };

  const grants = row.accords;
  const granted = grants.filter((g) => g.accorde && g.proposable).length;
  const proposable = grants.filter((g) => g.proposable).length;
  const candidate = row.niveau === 'apres-5' && row.streak >= CANDIDATE;

  return (
    <section className="ordre__section auto" aria-labelledby={titleId}>
      <h4 className="ordre__sub" id={titleId}>
        Autonomie
      </h4>
      <div className="seg auto__levels" role="group" aria-label="Niveau d’autonomie">
        {AUTONOMY_LEVELS.map((level) => (
          <button
            key={level}
            type="button"
            className="seg__item"
            aria-pressed={row.niveau === level}
            disabled={busy || !state.readable}
            onClick={() => choose(level)}
          >
            {levelLabel(level)}
          </button>
        ))}
      </div>

      {confirmAuto ? (
        <div className="auto__confirm" role="alert">
          <p>
            Seulement <b className="num">{row.streak}</b> tel quel d’affilée. iZy OS répondra quand même à ta place dès le prochain run.
          </p>
          <div className="auto__confirm-foot">
            <button type="button" className="btn btn--sm" onClick={() => setConfirmAuto(false)}>
              Annuler
            </button>
            <button type="button" className="btn btn--sm btn--primary" disabled={busy} onClick={() => choose('automatique')}>
              Passer en automatique
            </button>
          </div>
        </div>
      ) : null}

      <StateLine row={row} state={state} />

      {row.niveau === 'automatique' ? (
        <p className="auto__does">
          <strong>Questions</strong> : réponses sur la recommandation, « plus tard » pour une question non bloquante sans recommandation.{' '}
          <strong>Propositions</strong> : seulement si tous leurs outils sont accordés. Révisions et recettes restent à toi.
        </p>
      ) : candidate ? (
        <>
          <p className="auto__does">
            Candidate. En automatique, iZy OS répondra aux questions sur la recommandation
            {proposable > 0 ? ' ; les écritures externes resteront à toi tant que tu n’accordes aucun outil.' : '.'}
          </p>
          <div>
            <button type="button" className="btn" disabled={busy || !state.readable} onClick={() => choose('automatique')}>
              <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" />
              </svg>
              Passer en automatique
            </button>
          </div>
        </>
      ) : null}

      {grants.length > 0 ? (
        <>
          <p className="grants__h">
            <span>Écritures externes accordées</span>
            <span className="num">
              {granted} sur {proposable}
            </span>
          </p>
          <ul className="grants">
            {grants.map((g) => (
              <li key={g.outil} className="grant" data-on={g.accorde ? '' : undefined} data-stale={g.accorde && !g.proposable ? '' : undefined}>
                <span className="grant__tool">
                  {toolShortName(g.outil)}
                  <span className="grant__srv">
                    {serverOf(g.outil)}
                    {g.accorde && g.at ? ` · accordé le ${dateLabel(g.at)}` : ''}
                    {g.accorde && !g.proposable ? ' · plus proposable au manifeste : ne joue pas' : ''}
                  </span>
                </span>
                {g.accorde ? (
                  <span className="grant__side">
                    <span className="grant__on">
                      <svg className="glyph" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                        <circle cx="10" cy="10" r="7.5" />
                        <path d="M6.5 10.2l2.4 2.4 4.6-5" />
                      </svg>
                      Accordé
                    </span>
                    <button type="button" className="btn btn--sm" disabled={busy || !state.readable} onClick={() => void act(() => revokeTool(actionId, g.outil))}>
                      Retirer
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn btn--sm" disabled={busy || !state.readable} onClick={() => setGranting(g.outil)}>
                    Accorder…
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="grants__lock">Sans accord, une proposition reste dans « À décider », même en automatique.</p>
        </>
      ) : null}

      {error && granting === null ? (
        <p className="auto__err" role="alert">
          {error}
        </p>
      ) : null}

      <GrantDialog
        actionLabel={label}
        tool={granting}
        busy={busy}
        error={granting !== null ? error : null}
        onCancel={() => {
          setGranting(null);
          setError(null);
        }}
        onConfirm={async (tool) => {
          if (await act(() => grantTool(actionId, tool))) setGranting(null);
        }}
      />
    </section>
  );
}

function StateLine({ row, state }: { row: ActionAutonomy; state: AutonomyState }) {
  if (!state.readable) {
    return <p className="auto__state">autonomie.json illisible : rien d’automatique. {state.error ?? ''}</p>;
  }
  if (row.niveau !== 'automatique') {
    return (
      <p className="auto__state">
        <span className="line">
          <span className="qrun">
            <span className="gauge" data-tone="OK" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <i key={i} data-on={i < row.streak ? '' : undefined} />
              ))}
            </span>
            <span>
              <b className="num">{row.streak}</b> tel quel d’affilée
            </span>
          </span>
        </span>
      </p>
    );
  }
  if (row.suspendue) {
    return (
      <p className="auto__state">
        <ModeBadge mode="suspendue" />
        <span>
          depuis le <b>{dateLabel(row.suspendue.at)}</b> : deux décisions d’affilée retouchées ou rejetées
          {row.suspendue.runIds.length > 0 ? ' (' : ''}
          {row.suspendue.runIds.map((id, i) => (
            <span key={id}>
              {i > 0 ? ', ' : ''}
              <Link to={runPath(id)}>{id}</Link>
            </span>
          ))}
          {row.suspendue.runIds.length > 0 ? ')' : ''}. Rien ne part seul ; clique « Automatique » pour reprendre.
        </span>
      </p>
    );
  }
  if (state.pause.active) {
    return (
      <p className="auto__state">
        <ModeBadge mode="pause" />
        <span>Pause autonome : aucun geste automatique tant qu’elle dure.</span>
      </p>
    );
  }
  return (
    <p className="auto__state">
      <ModeBadge mode="auto" />
      <span>
        depuis le <b>{dateLabel(row.depuis)}</b> · <b className="num">{row.gestes30}</b>{' '}
        {row.gestes30 > 1 ? 'gestes automatiques' : 'geste automatique'} sur 30 jours
      </span>
    </p>
  );
}

function GrantDialog({ actionLabel, tool, busy, error, onCancel, onConfirm }: {
  actionLabel: string;
  tool: string | null;
  busy: boolean;
  /** Échec du dernier « J'accorde » : affiché dans le dialogue, que la surcouche modale ne cache pas. */
  error: string | null;
  onCancel: () => void;
  onConfirm: (tool: string) => void;
}) {
  return (
    <Dialog.Root open={tool !== null} onOpenChange={(open) => { if (!open) onCancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="sdlg-scrim" />
        <Dialog.Content className="sdlg grantdlg">
          <Dialog.Title className="sdlg__title">Accorder une écriture externe</Dialog.Title>
          <p className="grantdlg__tool">{tool}</p>
          <Dialog.Description className="grantdlg__lede">
            Quand « {actionLabel} » est en automatique, iZy OS autorisera seul ses propositions qui utilisent l’outil{' '}
            <span className="mono">{tool === null ? '' : toolShortName(tool)}</span>, sans te demander.
          </Dialog.Description>
          <ul className="grantdlg__list">
            <li>Seulement pour cette action, et si toutes les propositions du run ont un outil accordé.</li>
            <li>L’accord porte sur l’outil, pas sur la cible : la suite liste ce qu’elle a fait.</li>
            <li>Une écriture faite ne s’annule pas. « Retirer », « Demander » ou la pause coupent les suivantes.</li>
          </ul>
          {error ? (
            <p className="auto__err" role="alert">
              {error}
            </p>
          ) : null}
          <div className="grantdlg__foot">
            <Dialog.Close asChild>
              <button type="button" className="btn">
                Annuler
              </button>
            </Dialog.Close>
            <button type="button" className="btn btn--primary" disabled={busy || tool === null} onClick={() => tool !== null && onConfirm(tool)}>
              J’accorde
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
