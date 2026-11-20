import type { StepKind } from '../api.ts';
import { toolFamily } from '../runLive.ts';
import { FamilyIcon, RunChatIcon, RunDeniedIcon, RunFlagIcon, RunOutputIcon, RunPlayIcon, RunReplayIcon } from './RunIcons.tsx';

/**
 * Pictogramme d'une étape (repère 24×24 du QG) : la famille de l'outil pour un appel (`name`), sinon une forme par
 * nature d'étape. Même trait que les autres icônes (`.icon`).
 */
export function StepIcon({ kind, name, className }: { kind: StepKind; name?: string; className?: string }) {
  switch (kind) {
    case 'tool':
      return <FamilyIcon family={toolFamily(name).key} className={className} />;
    case 'text':
      return <RunChatIcon className={className} />;
    case 'denied':
      return <RunDeniedIcon className={className} />;
    case 'init':
      return <RunPlayIcon className={className} />;
    case 'end':
      return <RunFlagIcon className={className} />;
    case 'result':
      return <RunReplayIcon className={className} />;
    default:
      return <RunOutputIcon className={className} />;
  }
}
