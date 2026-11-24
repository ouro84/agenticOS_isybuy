// Aides de chemins partagées (serveur, registre, fournisseurs).

/** Port du dashboard sans configuration ; `port` de la configuration le remplace (ADR-0026), serveur et toast le lisent là. */
export const DEFAULT_PORT = 4680;

import path from 'node:path';

/** `file` est-il strictement sous `dir` (ni égal, ni au-dessus, ni sur un autre volume) ? */
export function isInside(dir: string, file: string): boolean {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}
