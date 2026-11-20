import type { RunStatus } from '../api.ts';
import { IzyFigure, izyStateOf } from './IzyFigure.tsx';
import type { IzyActivity as StateActivity, IzyExpression as StateExpression } from './state.ts';

/** Les six mines d'iZy (plan M4, section 1). La première condition vraie l'emporte ; ce composant ne décide pas. */
export type IzyExpression = StateExpression;
export type IzyActivity = StateActivity;

/** Mine en clair, pour les libellés accessibles (« iZy, au travail : un run est en cours »). */
export const IZY_EXPRESSION_LABELS: Record<IzyExpression, string> = {
  neutre: 'tout est calme',
  concentre: 'un run est en cours',
  a_valider: 'un compte rendu attend votre décision',
  content: 'tout est lu',
  panne: 'un run vient d’échouer',
  hors_ligne: 'connexion au serveur perdue',
};

export interface IzyFaceProps {
  expression: IzyExpression;
  /** Largeur CSS : `var(--izy-size)` par défaut. */
  size?: string;
  /** Ancien anneau d'activité : sans effet (le compte des runs passe par l'annonciateur). */
  activity?: IzyActivity;
  mark?: RunStatus;
  /** Ancien ton « bandeau laque » : sans effet. */
  tone?: 'shell' | 'surface';
  label?: string;
  className?: string;
}

/**
 * Compatibilité : l'ancienne tête d'iZy (galet laiton) est remplacée par le robot de `IzyFigure`. Ce composant garde
 * l'API d'avant (une mine de `state.ts`) pour les écrans pas encore portés ; le code neuf emploie `IzyFigure` et
 * `izyStateOf` directement.
 */
export function IzyFace({ expression, size, mark, label, className }: IzyFaceProps) {
  return <IzyFigure state={izyStateOf(expression)} size={size} mark={mark} label={label} className={className} />;
}
