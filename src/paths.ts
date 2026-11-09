// Aides de chemins partagées (serveur, registre, fournisseurs).

import path from 'node:path';

/** `file` est-il strictement sous `dir` (ni égal, ni au-dessus, ni sur un autre volume) ? */
export function isInside(dir: string, file: string): boolean {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}
