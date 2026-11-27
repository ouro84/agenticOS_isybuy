// Suite d'une décision réussie (#41) : un rappel du parent (la file « À décider ») prend la main, sinon geste d'origine.

export type FollowUp = 'navigate' | 'reload' | 'none';

export function afterDecision(hasCallback: boolean, fallback: 'navigate' | 'reload'): FollowUp {
  return hasCallback ? 'none' : fallback;
}
