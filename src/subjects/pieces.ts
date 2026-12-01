// Pièces jointes choisies au lancement d'un run (#133, ADR-0045) : forme d'une entrée et lecture défensive d'une liste.
// Module pur, sans dépendance : partagé par le serveur, le CLI, le magasin des runs et le worker.

/** 50 pièces au plus par run. */
export const MAX_PIECES = 50;
export const PIECE_FILE_PREFIX = 'pj:';
export const PIECE_LINK_PREFIX = 'lien:';
/** Longueur maximale d'une entrée (une URL de document fait 2 000 caractères au plus). */
export const MAX_PIECE_LENGTH = 2100;

/** Contrôles, caractères de format, séparateurs de ligne : jamais dans une entrée. */
const BAD_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** Nom de fichier d'une entrée `pj:` : non vide, ni séparateur ni caractère invisible (jamais un chemin). */
function fileNameShapeOk(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name) && !BAD_CHARS.test(name);
}

function linkShapeOk(url: string): boolean {
  if (url === '' || BAD_CHARS.test(url) || /\s/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** true : `pj:<nom>` ou `lien:<url http(s)>` de forme valide. Ne dit rien de l'existence de la pièce. */
export function isPieceShape(entry: unknown): entry is string {
  if (typeof entry !== 'string' || entry.length > MAX_PIECE_LENGTH) return false;
  if (entry.startsWith(PIECE_FILE_PREFIX)) return fileNameShapeOk(entry.slice(PIECE_FILE_PREFIX.length));
  if (entry.startsWith(PIECE_LINK_PREFIX)) return linkShapeOk(entry.slice(PIECE_LINK_PREFIX.length));
  return false;
}

/**
 * Liste lue d'une donnée modifiable (meta.json) : tableau, entrées de forme valide, sans doublon, 50 au plus ;
 * le reste est écarté. Tout autre type donne la liste vide.
 */
export function readPieces(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (!isPieceShape(entry) || out.includes(entry)) continue;
    out.push(entry);
    if (out.length >= MAX_PIECES) break;
  }
  return out;
}
