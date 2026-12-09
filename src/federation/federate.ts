// Chargement fédéré des fournisseurs (#11, D387 à D398), appelé par `loadRegistry` après le manifeste racine.
// Ordre (D396) : liste explicite dans l'ordre de la configuration, puis découverts acceptés dans l'ordre des dossiers.
// Le rapport garde l'ordre des dossiers ; un nom se réserve d'abord par les explicites, puis par les acceptés (D395).
// Un explicite charge sans accord (le citer vaut accord, D387) ; un découvert seulement si `fournisseurs.json` porte
// l'accord pour son couple (nom, dossier) (D389, D390). Le chargeur du registre fournit ses primitives par `hooks` :
// ce module ne connaît ni le contexte de chargement ni l'analyse des actions.

import path from 'node:path';
import type { ProviderActionSummary, ProviderStatus } from '../contract/providers.ts';
import type { FileSignature, RegistryIssue } from '../registry/schema.ts';
import { decisionFor } from './consent-file.ts';
import type { ConsentDecision, ConsentRead } from './consent-file.ts';
import { discoverDirs, MAX_DISCOVERED_DIRS, pathIdentity, providerDir } from './discover.ts';
import type { DiscoverFs, DiscoveredDirs } from './discover.ts';
import { peekManifest } from './peek.ts';

export { providerDir };

/** Entrée de la fédération : construite par `posteFederation()` pour le registre du poste, à la main dans les tests. */
export interface FederationInput {
  /** Manifestes cités par `providers` (absolus). */
  explicit: string[];
  /** Racines de découverte (`providerRoots`). */
  roots: string[];
  /**
   * Accords relus de `fournisseurs.json`. Lu une seule fois, après la signature de `consentFile` : `posteFederation`
   * le rend par un accesseur paresseux, pour qu'une décision et sa signature ne puissent pas se croiser.
   */
  consent: ConsentRead;
  /** Chemin de `fournisseurs.json`, signé pour qu'un accord nouveau relise le registre. */
  consentFile: string;
}

/** Lecture jetable et complète d'un manifeste (includes compris) : rien n'entre au registre. */
export interface ManifestProbe {
  /** Nom du fournisseur : clé `provider:`, sinon le dossier qui porte `.agenticos` (D394). */
  name: string;
  /** `absent` : introuvable ; `invalide` : illisible, YAML invalide ou pas un objet. */
  state: 'ok' | 'absent' | 'invalide';
  reason?: string;
  actions: ProviderActionSummary[];
}

export interface FederationHooks {
  /** Signe un fichier (stat avant lecture, ADR-0013) ; rend sa signature. */
  watch(file: string): FileSignature;
  /** Lit un manifeste à charger dans un contexte jetable, sans rien fusionner au registre. */
  probe(file: string): ManifestProbe;
  /** Lit le texte d'un fichier (aperçu d'un découvert non accepté). */
  read(file: string): string;
  /** Charge un manifeste fournisseur au registre (actions, erreurs, dérive). */
  load(file: string): void;
  error(issue: RegistryIssue): void;
  warning(issue: RegistryIssue): void;
  /** Accès au disque de la découverte (tests). */
  fs?: DiscoverFs;
}

export interface FederationResult {
  providers: ProviderStatus[];
  roots: DiscoveredDirs['roots'];
}

/** Lecture complète puis chargement d'un fournisseur à charger : `charge`, ou son état de fichier s'il est cassé. */
function loadProvider(file: string, hooks: FederationHooks): Pick<ProviderStatus, 'name' | 'state' | 'actions' | 'reason'> {
  const probe = hooks.probe(file);
  // Chargé même cassé : l'erreur de registre vient du chargement, comme pour un include.
  hooks.load(file);
  return { name: probe.name, state: probe.state === 'ok' ? 'charge' : probe.state, actions: probe.actions, ...(probe.reason !== undefined && { reason: probe.reason }) };
}

export function loadFederation(input: FederationInput, hooks: FederationHooks): FederationResult {
  // Signé d'abord, même absent : le premier accord relit le registre. Lu ensuite, une fois.
  hooks.watch(input.consentFile);
  const consent = input.consent;
  const consentAt = { file: input.consentFile, line: 0, field: 'fournisseurs' };
  if (consent.state === 'invalid') {
    // Échec fermé : aucun découvert ne charge, les explicites si.
    hooks.error({ ...consentAt, message: consent.error ?? 'fournisseurs.json invalide' });
  }
  for (const message of consent.warnings) hooks.warning({ ...consentAt, message });

  const providers: ProviderStatus[] = [];
  /** Premier dossier retenu pour chaque nom (D395). */
  const winners = new Map<string, string>();
  const explicitKeys = new Set<string>();

  for (const manifest of input.explicit) {
    const key = pathIdentity(manifest);
    if (explicitKeys.has(key)) continue;
    explicitKeys.add(key);
    const file = path.resolve(manifest);
    const dir = providerDir(file);
    const loaded = loadProvider(file, hooks);
    if (!winners.has(loaded.name)) winners.set(loaded.name, dir);
    providers.push({ ...loaded, dir, manifest: file, source: 'explicite' });
  }

  const discovered = discoverDirs(input.roots, hooks.fs);
  for (const root of discovered.truncated) {
    hooks.warning({ file: '<config>', line: 0, field: 'providerRoots', message: `plus de ${MAX_DISCOVERED_DIRS} dossiers sous ${root} : seuls les ${MAX_DISCOVERED_DIRS} premiers sont lus` });
  }
  /** Découverts retenus, dans l'ordre des dossiers, avec la décision relue. */
  const candidates: Array<{ status: ProviderStatus; decision: ConsentDecision | undefined }> = [];
  for (const { manifest, dir } of discovered.dirs) {
    // Signé présent ou absent : un manifeste créé, modifié ou supprimé relit le registre. Un manifeste illisible
    // (EBUSY sous OneDrive) reste un candidat : l'aperçu en donne la raison, l'accord le charge avec son erreur.
    const signature = hooks.watch(manifest);
    if (signature.state === 'absent' || (signature.state === 'error' && signature.code === 'EISDIR')) continue;
    // Chemin déjà cité par la liste explicite : le même fournisseur, sans bruit.
    if (explicitKeys.has(pathIdentity(manifest))) continue;
    // Aperçu borné au manifeste seul : rien d'autre n'est touché tant que l'accord manque.
    const peek = peekManifest(manifest, signature, hooks.read);
    const status: ProviderStatus = {
      name: peek.name, dir, manifest, source: 'decouvert', state: 'en-attente', actions: peek.actions,
      ...(peek.reason !== undefined && { reason: peek.reason }), ...(peek.includes && { includesNotRead: true }),
    };
    candidates.push({ status, decision: decisionFor(consent, peek.name, dir) });
  }

  const taken = (status: ProviderStatus): ProviderStatus | undefined => {
    const winner = winners.get(status.name);
    return winner === undefined ? undefined : { ...status, state: 'ecarte', reason: `nom « ${status.name} » déjà pris par le fournisseur de ${winner}` };
  };
  // Le nom se réserve dans cet ordre (D395) : explicites, puis découverts acceptés dans l'ordre des dossiers, puis,
  // pour l'affichage seulement, les découverts sans décision. Un dossier en attente ou refusé ne masque donc jamais
  // un accepté, quel que soit l'ordre des dossiers ; les accords invalides ne donnent aucun accepté.
  const resolved = new Map<ProviderStatus, ProviderStatus>();
  for (const { status, decision } of candidates) {
    if (decision !== 'accepte') continue;
    const loser = taken(status);
    if (loser) {
      resolved.set(status, loser);
      continue;
    }
    winners.set(status.name, status.dir);
    resolved.set(status, { ...loadProvider(status.manifest, hooks), name: status.name, dir: status.dir, manifest: status.manifest, source: 'decouvert' });
  }
  for (const { status, decision } of candidates) {
    if (decision === 'accepte') continue;
    // Un dossier refusé est tu (D392) : il ne prend pas le nom, l'autre dossier du même nom concourt normalement.
    if (decision === 'refuse') {
      resolved.set(status, { ...status, state: 'refuse' });
      continue;
    }
    // Sans accord, l'état dit la décision attendue ; un manifeste cassé garde sa raison.
    const loser = taken(status);
    if (!loser) winners.set(status.name, status.dir);
    resolved.set(status, loser ?? status);
  }
  for (const { status } of candidates) providers.push(resolved.get(status)!);
  return { providers, roots: discovered.roots };
}
