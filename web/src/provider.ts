// Libellé d'affichage d'un fournisseur. La valeur stockée (meta.json, API, filtre d'URL) n'est pas modifiée :
// `izy-os` désigne les actions de l'OS lui-même, que l'interface montre sous son nom de produit.

/** Valeur du champ `provider` des actions de l'OS lui-même (ADR-0066, D485). */
export const OS_PROVIDER = 'izy-os';

/** Valeur stockée par les runs d'avant #51 ; le serveur la sert déjà sous `izy-os`, reconnue ici par prudence. */
const LEGACY_OS_PROVIDER = 'AgenticOS';

/** Nom du produit tel que l'affiche l'interface. */
const OS_LABEL = 'iZy OS';

/** Vrai pour le fournisseur de l'OS, sous son nom actuel ou sous celui des anciens runs. */
export function isOsProvider(provider: string): boolean {
  return provider === OS_PROVIDER || provider === LEGACY_OS_PROVIDER;
}

/** Nom actuel d'un fournisseur lu d'un filtre (URL, préférence) : `AgenticOS` d'avant #51 devient `izy-os`. */
export function currentProvider(provider: string): string {
  return provider === LEGACY_OS_PROVIDER ? OS_PROVIDER : provider;
}

/** Libellé d'un fournisseur pour l'écran ; tout autre fournisseur (AgentPO, dossier du projet) passe tel quel. */
export function providerLabel(provider: string): string {
  return isOsProvider(provider) ? OS_LABEL : provider;
}
