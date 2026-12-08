// Motifs d'identifiants partagés par le serveur et le front (ADR-0060) : une seule définition, importée des deux côtés.
// Module pur : ni Node, ni import de valeur hors de src/contract/.

/**
 * Id de sujet, de parcours ou d'étape (ADR-0029) : minuscules, chiffres et tirets, 64 au plus, sans tiret en tête.
 * Sert aussi de nom de dossier sous `sujets/`.
 */
export const SUBJECT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Longueur maximale d'un id de run. */
export const RUN_ID_MAX_LENGTH = 200;

/**
 * Forme d'un id de run : un nom de dossier seul (ni séparateur, ni `:`, ni caractère de contrôle, ni point initial),
 * 200 caractères au plus. Le motif seul laisse passer `..` en milieu de nom : `isRunIdShape` l'écarte en plus.
 */
export const RUN_ID_PATTERN = /^(?!\.)[^\\/:\u0000-\u001f\u007f]{1,200}$/;

/**
 * Forme acceptable d'un id de run avant toute résolution : `RUN_ID_PATTERN`, et jamais `..`. Partagée par le serveur
 * (routes, ingestion, `agenticos stop`) et le front (Rejouer).
 */
export function isRunIdShape(id: string): boolean {
  return RUN_ID_PATTERN.test(id) && !id.includes('..');
}
