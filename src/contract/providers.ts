// État des fournisseurs fédérés (#11, D387 à D397), partagé par le serveur et le front (ADR-0060).
// Module pur : ni Node, ni import de valeur hors de src/contract/.

/** Ce qu'un fournisseur déclare, montré avant l'accord : une ligne par action (100 au plus). */
export interface ProviderActionSummary {
  id: string;
  label: string;
  allowedTools: string[];
  proposableTools: string[];
  addDirs: string[];
}

/**
 * Fournisseur vu par le chargeur du registre du poste :
 * - `charge` : ses actions sont au registre (explicite, ou découvert accepté) ;
 * - `en-attente` : découvert sans accord valable (aucun, ou nom changé depuis, D390) ;
 * - `refuse` : découvert que l'accord fait taire (D392) ;
 * - `ecarte` : même nom qu'un fournisseur prioritaire (D395), `reason` nomme le dossier retenu ;
 * - `absent` : manifeste explicite introuvable (D397) ;
 * - `invalide` : manifeste illisible, en YAML invalide ou pas un objet, `reason` dit pourquoi.
 */
export interface ProviderStatus {
  name: string;
  /** Dossier du fournisseur : celui qui porte `.agenticos`, sinon le dossier du manifeste. */
  dir: string;
  manifest: string;
  source: 'explicite' | 'decouvert';
  state: 'charge' | 'en-attente' | 'refuse' | 'ecarte' | 'absent' | 'invalide';
  actions: ProviderActionSummary[];
  reason?: string;
  /** Découvert non chargé dont le manifeste déclare `include:` : les manifestes inclus ne sont lus qu'après l'accord. */
  includesNotRead?: true;
}

/** Plafond des actions listées dans le résumé d'un fournisseur. */
export const MAX_PROVIDER_SUMMARY_ACTIONS = 100;
