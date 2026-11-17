// Aides de chemins partagées (serveur, registre, fournisseurs).

/** Port par défaut du dashboard ; le serveur l'utilise, le toast Windows y renvoie (ADR-0017). */
export const DEFAULT_PORT = 4680;

import path from 'node:path';

/** `file` est-il strictement sous `dir` (ni égal, ni au-dessus, ni sur un autre volume) ? */
export function isInside(dir: string, file: string): boolean {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}
