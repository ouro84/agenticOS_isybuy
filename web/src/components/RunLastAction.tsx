import type { Step } from '../api.ts';
import type { LiveItem } from '../liveSteps.ts';
import { lastActionText } from '../runDetailModel.ts';
import { BOOT_SLOW_MS, formatAge, formatBoot, stepKey, timeOf } from '../runLive.ts';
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
}

/**
 * Démarrage de claude (ADR-0058), à la place de la dernière action tant qu'aucune étape n'est arrivée : le chrono ne
 * tourne plus dans le vide. Au-delà de `BOOT_SLOW_MS`, il dit que c'est plus long que d'habitude, et pourquoi le plus
 * souvent.
 */
export function RunBoot({ elapsed }: { elapsed: number }) {
  const slow = elapsed >= BOOT_SLOW_MS;
  return (
    <div className="run-last" data-kind="init" data-slow={slow ? 'true' : undefined} role="status">
      <Slot size={40} className="run-last__slot">
        <StepIcon kind="init" />
      </Slot>
      <div className="run-last__body">
        <span className="run-last__k">Démarrage</span>
        <span className="run-last__tool">L’agent démarre</span>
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
 * « Dernière action » (#131) : ce que fait l'agent, dit en clair (« Lit le ticket IDT-15798 dans Jira »), ou ses mots
 * entre guillemets quand il a écrit ; âge à droite. Le nom technique de l'outil reste dans les détails techniques. Une
 * étape arrivée en direct joue le surlignage « frais » une fois (le bloc est remonté par la clé de l'étape). Texte brut
 * partout : rien d'un transcript n'est interprété.
 */
export function RunLastAction({ item, result, waiting = false, now, stopped = false }: RunLastActionProps) {
  if (!item) return null;
  const { step, fresh } = item;
  const head = stopped ? 'Dernière action avant l’arrêt' : 'Dernière action';
  const at = timeOf(step.at);
  const classes = ['run-last', fresh && !stopped ? 'is-fresh' : null].filter(Boolean).join(' ');
  const said = lastActionText(step);

  return (
    <div key={stepKey(step)} className={classes} data-stopped={stopped ? 'true' : undefined} data-kind={step.kind}>
      <Slot size={40} className="run-last__slot">
        <StepIcon kind={step.kind} name={step.name} />
      </Slot>
      <div className="run-last__body">
        <span className="run-last__k">{head}</span>
        {said.kind === 'say' ? (
          <q className="run-last__say">{said.text}</q>
        ) : (
          <>
            <span className="run-last__tool">{said.text}</span>
            {result && result.ok === false ? <span className="run-last__ret">l’outil a répondu par une erreur</span> : null}
            {waiting && !stopped ? <span className="run-last__ret">en attente du résultat</span> : null}
          </>
        )}
      </div>
      {Number.isFinite(at) ? (
        <time className="run-last__age" dateTime={step.at}>
          {formatAge(now - at)}
        </time>
      ) : null}
    </div>
  );
}
