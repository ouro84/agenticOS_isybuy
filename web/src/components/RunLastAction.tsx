import type { Step } from '../api.ts';
import type { LiveItem } from '../liveSteps.ts';
import { BOOT_SLOW_MS, formatAge, formatBoot, prettyTool, shortArg, stepKey, timeOf, toolFamily } from '../runLive.ts';
import { Slot } from './Hud.tsx';
import { StepIcon } from './StepIcon.tsx';

interface RunLastActionProps {
  /** Dernière action (outil, message, sortie, refus) ; rien n'est rendu sans elle. */
  item: LiveItem | null;
  /** Résultat de l'appel, s'il est revenu. */
  result?: Step;
  /** L'appel attend encore sa réponse. */
  waiting?: boolean;
  /** Instant courant (le chrono de la vue), pour l'âge qui avance. */
  now: number;
  /** Run arrêté : « Dernière action avant l'arrêt », sur fond éteint. */
  stopped?: boolean;
  /** Forme compacte (accueil, colonne « En cours »). */
  compact?: boolean;
}

/** Famille dite en tête du bloc, selon la nature de l'étape. */
function familyLabel(step: Step): string {
  switch (step.kind) {
    case 'tool':
      return toolFamily(step.name).label;
    case 'text':
      return 'rapport d’agent';
    case 'denied':
      return 'permission refusée';
    default:
      return 'sortie du script';
  }
}

/**
 * Démarrage de claude (ADR-0033), à la place de la dernière action tant qu'aucune étape n'est arrivée : le chrono ne
 * tourne plus dans le vide. Au-delà de `BOOT_SLOW_MS`, il dit que c'est plus long que d'habitude, et pourquoi le plus
 * souvent.
 */
export function RunBoot({ elapsed }: { elapsed: number }) {
  const slow = elapsed >= BOOT_SLOW_MS;
  return (
    <div className="run-last" data-kind="init" data-slow={slow ? 'true' : undefined} role="status">
      <Slot size={52} className="run-last__slot">
        <StepIcon kind="init" />
      </Slot>
      <div className="run-last__body">
        <span className="run-last__k">Démarrage · claude</span>
        <span className="run-last__tool">claude démarre</span>
        <span className="run-last__ret">
          {slow
            ? 'plus long que d’habitude : poste chargé, ou autres sessions de claude ouvertes'
            : 'chargement des plugins et des serveurs MCP'}
        </span>
      </div>
      <span className="run-last__age num">{formatBoot(elapsed)}</span>
    </div>
  );
}

/**
 * « Dernière action » (DESIGN.md) : case de la famille d'outil, nom de l'outil en JetBrains, argument en mono, âge à
 * droite ; la phrase de l'agent entre guillemets quand il a écrit. Une étape arrivée en direct joue le surlignage
 * « frais » une fois (le bloc est remonté par la clé de l'étape). Texte brut partout : rien d'un transcript n'est
 * interprété.
 */
export function RunLastAction({ item, result, waiting = false, now, stopped = false, compact = false }: RunLastActionProps) {
  if (!item) return null;
  const { step, fresh } = item;
  const head = `${stopped ? 'Dernière action avant l’arrêt' : 'Dernière action'} · ${familyLabel(step)}`;
  const at = timeOf(step.at);
  const classes = ['run-last', fresh && !stopped ? 'is-fresh' : null].filter(Boolean).join(' ');

  let body;
  if (step.kind === 'text' || step.kind === 'line') {
    body = <q className="run-last__say">{(step.text ?? '').trim()}</q>;
  } else {
    const tool = prettyTool(step.name);
    const arg = shortArg(step.summary);
    body = (
      <>
        <span className="run-last__tool">
          {tool.short}
          {tool.source && !compact ? <em> · {tool.source}</em> : null}
        </span>
        {arg ? (
          <span className="run-last__arg" title={step.summary}>
            {arg}
          </span>
        ) : null}
        {result && result.ok === false ? <span className="run-last__ret">l’outil a répondu par une erreur</span> : null}
        {waiting && !stopped ? <span className="run-last__ret">en attente du résultat</span> : null}
      </>
    );
  }

  return (
    <div key={stepKey(step)} className={classes} data-stopped={stopped ? 'true' : undefined} data-compact={compact ? 'true' : undefined} data-kind={step.kind}>
      <Slot size={compact ? 40 : 52} className="run-last__slot">
        <StepIcon kind={step.kind} name={step.name} />
      </Slot>
      <div className="run-last__body">
        <span className="run-last__k">{head}</span>
        {body}
      </div>
      {Number.isFinite(at) ? (
        <time className="run-last__age" dateTime={step.at}>
          {formatAge(now - at)}
        </time>
      ) : null}
    </div>
  );
}
