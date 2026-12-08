// Chargement fédéré des fournisseurs (#11, D387 à D398), appelé par `loadRegistry` après le manifeste racine.
// Ordre (D396) : liste explicite dans l'ordre de la configuration, puis découverts acceptés dans l'ordre des dossiers.
// Un explicite charge sans accord (le citer vaut accord, D387) ; un découvert seulement si `fournisseurs.json` porte
// l'accord pour son couple (nom, dossier) (D389, D390). Le chargeur du registre fournit ses primitives par `hooks` :
// ce module ne connaît ni le contexte de chargement ni l'analyse des manifestes.

import path from 'node:path';
import type { ProviderActionSummary, ProviderStatus } from '../contract/providers.ts';
import type { FileSignature, RegistryIssue } from '../registry/schema.ts';
import { decisionFor } from './consent-file.ts';
import type { ConsentRead } from './consent-file.ts';
import { discoverDirs, MAX_DISCOVERED_DIRS, pathIdentity } from './discover.ts';
import type { DiscoverFs, DiscoveredDirs } from './discover.ts';

/** Entrée de la fédération : construite par `posteFederation()` pour le registre du poste, à la main dans les tests. */
export interface FederationInput {
  /** Manifestes cités par `providers` (absolus). */
  explicit: string[];
  /** Racines de découverte (`providerRoots`). */
  roots: string[];
  /** Accords relus de `fournisseurs.json`. */
  consent: ConsentRead;
  /** Chemin de `fournisseurs.json`, signé pour qu'un accord nouveau relise le registre. */
  consentFile: string;
}

/** Lecture jetable d'un manifeste : rien n'entre au registre. */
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
  /** Lit un manifeste dans un contexte jetable, sans rien fusionner au registre. */
  probe(file: string): ManifestProbe;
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

/** Dossier d'un fournisseur : celui qui porte `.agenticos`, sinon le dossier du manifeste. */
export function providerDir(manifest: string): string {
  const parent = path.dirname(manifest);
  return path.basename(parent) === '.agenticos' ? path.dirname(parent) : parent;
}

export function loadFederation(input: FederationInput, hooks: FederationHooks): FederationResult {
  // Signé d'abord, même absent : le premier accord relit le registre.
  hooks.watch(input.consentFile);
  const consentAt = { file: input.consentFile, line: 0, field: 'fournisseurs' };
  if (input.consent.state === 'invalid') {
    // Échec fermé : aucun découvert ne charge, les explicites si.
    hooks.error({ ...consentAt, message: input.consent.error ?? 'fournisseurs.json invalide' });
  }
  for (const message of input.consent.warnings) hooks.warning({ ...consentAt, message });

  const providers: ProviderStatus[] = [];
  /** Premier dossier retenu pour chaque nom (D395). */
  const winners = new Map<string, string>();
  const explicitKeys = new Set<string>();

  for (const manifest of input.explicit) {
    const key = pathIdentity(manifest);
    if (explicitKeys.has(key)) continue;
    explicitKeys.add(key);
    const file = path.resolve(manifest);
    const probe = hooks.probe(file);
    const dir = providerDir(file);
    if (!winners.has(probe.name)) winners.set(probe.name, dir);
    // Chargé même cassé : l'erreur de registre vient du chargement, comme pour un include.
    hooks.load(file);
    const state = probe.state === 'ok' ? 'charge' : probe.state;
    providers.push({ name: probe.name, dir, manifest: file, source: 'explicite', state, actions: probe.actions, ...(probe.reason !== undefined && { reason: probe.reason }) });
  }

  const discovered = discoverDirs(input.roots, hooks.fs);
  for (const root of discovered.truncated) {
    hooks.warning({ file: '<config>', line: 0, field: 'providerRoots', message: `plus de ${MAX_DISCOVERED_DIRS} dossiers sous ${root} : seuls les ${MAX_DISCOVERED_DIRS} premiers sont lus` });
  }
  for (const { manifest, dir } of discovered.dirs) {
    // Signé présent ou absent : un manifeste créé, modifié ou supprimé relit le registre. Un manifeste illisible
    // (EBUSY sous OneDrive) reste un candidat : la lecture jetable le dit invalide, l'accord le charge avec son erreur.
    const signature = hooks.watch(manifest);
    if (signature.state === 'absent' || (signature.state === 'error' && signature.code === 'EISDIR')) continue;
    // Chemin déjà cité par la liste explicite : le même fournisseur, sans bruit.
    if (explicitKeys.has(pathIdentity(manifest))) continue;
    const probe = hooks.probe(manifest);
    const status: ProviderStatus = { name: probe.name, dir, manifest, source: 'decouvert', state: 'en-attente', actions: probe.actions };
    const decision = decisionFor(input.consent, probe.name, dir);
    // Un dossier refusé est tu (D392) : il ne prend pas le nom, l'autre dossier du même nom concourt normalement.
    if (decision === 'refuse') {
      providers.push({ ...status, state: 'refuse' });
      continue;
    }
    const winner = winners.get(probe.name);
    if (winner !== undefined) {
      providers.push({ ...status, state: 'ecarte', reason: `nom « ${probe.name} » déjà pris par le fournisseur de ${winner}` });
      continue;
    }
    winners.set(probe.name, dir);
    if (decision === 'accepte') hooks.load(manifest);
    if (probe.state !== 'ok') providers.push({ ...status, state: 'invalide', ...(probe.reason !== undefined && { reason: probe.reason }) });
    else providers.push({ ...status, state: decision === 'accepte' ? 'charge' : 'en-attente' });
  }
  return { providers, roots: discovered.roots };
}
