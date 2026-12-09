// `agenticos fournisseur` (issue #11) : seul écrivain de `fournisseurs.json`. Le serveur la lance par le launcher ;
// rien d'autre n'écrit le fichier. Une décision se calcule par une fonction pure (`applyProviderDecision`), puis
// s'écrit sous le verrou de la file, sur l'état courant du registre du poste.

import path from 'node:path';
import { currentConfig, isFullAbsolutePath } from '../config.ts';
import type { ProviderStatus } from '../contract/providers.ts';
import { LockTimeoutError, withQueueLock } from '../runs/lock.ts';
import { consentPath, decisionFor, isConsentDir, isProviderName, MAX_PROVIDER_NAME_LENGTH, readConsent, writeConsent } from './consent-file.ts';
import type { ConsentDecision, ConsentFile, ConsentRead } from './consent-file.ts';
import { pathIdentity } from './discover.ts';
import { loadPosteRegistry } from './poste.ts';

/** Préfixe d'un refus : le launcher le traduit en 409 (comme « Autonomie impossible : »). */
export const FEDERATION_PREFIX = 'Fournisseur impossible : ';

/** Lecture des arguments (déjà séparés par parseArgs) ; message d'erreur d'usage sinon. */
export function parseProviderArgs(input: { positionals: string[]; dossier?: string }): { decision: ConsentDecision; dir: string } | { error: string } {
  const [verb, ...extra] = input.positionals;
  if (verb !== 'accepter' && verb !== 'refuser') return { error: verb ? `sous-commande inconnue : fournisseur ${verb}` : 'sous-commande attendue : fournisseur accepter | fournisseur refuser' };
  if (extra.length > 0) return { error: `argument en trop : ${extra[0]}` };
  if (input.dossier === undefined || input.dossier === '') return { error: `--dossier manquant : agenticos fournisseur ${verb} --dossier <chemin absolu>` };
  if (!isFullAbsolutePath(input.dossier)) return { error: '--dossier : chemin absolu attendu' };
  return { decision: verb === 'accepter' ? 'accepte' : 'refuse', dir: path.resolve(input.dossier) };
}

/**
 * Applique une décision à un fournisseur du registre du poste. Pur. Seul un fournisseur découvert se décide : l'explicite
 * est chargé sans accord (D387). Un écarté ne s'accepte jamais (D395) mais se refuse, pour le faire taire (D402). L'entrée
 * écrite reprend `name` et `dir` de la découverte ; une décision précédente du même couple est remplacée.
 */
export function applyProviderDecision(
  current: ConsentRead, target: ProviderStatus, decision: ConsentDecision, now: Date,
): { ok: true; file: ConsentFile; message: string; changed: boolean } | { ok: false; reason: string } {
  if (target.source === 'explicite') return { ok: false, reason: `${target.name} est déclaré dans la configuration : il se charge sans accord` };
  // Un nom ou un dossier que le lecteur ignorerait ferait refuser toute décision suivante (entrée ignorée) : rien
  // n'est écrit.
  const shownDir = target.dir.slice(0, 200);
  if (!isProviderName(target.name)) return { ok: false, reason: `nom de fournisseur invalide (texte de ${MAX_PROVIDER_NAME_LENGTH} caractères au plus, sans caractère de contrôle) pour ${shownDir}` };
  if (!isConsentDir(target.dir)) return { ok: false, reason: `dossier que fournisseurs.json ne relirait pas (caractère de contrôle ou de format, ou chemin trop long) : ${shownDir}` };
  if (target.state === 'ecarte' && decision === 'accepte') return { ok: false, reason: `${target.name} est écarté${target.reason ? ` (${target.reason})` : ''} : il ne peut pas être accepté` };
  const verb = decision === 'accepte' ? 'accepté' : 'refusé';
  if (decisionFor(current, target.name, target.dir) === decision) {
    return { ok: true, file: current.file, message: `Fournisseur ${target.name} déjà ${verb} (${target.dir}).`, changed: false };
  }
  const identity = pathIdentity(target.dir);
  const providers = current.file.providers.filter((entry) => !(entry.name === target.name && pathIdentity(entry.dir) === identity));
  providers.push({ name: target.name, dir: target.dir, decision, at: now.toISOString() });
  return { ok: true, file: { schemaVersion: 1, providers }, message: `Fournisseur ${target.name} ${verb} (${target.dir}).`, changed: true };
}

export interface ProviderDecisionIo {
  now?: () => Date;
  log?: (line: string) => void;
  error?: (line: string) => void;
  /** Registre racine ; celui de la configuration du poste par défaut. */
  registryFile?: string;
}

/**
 * Prend le verrou de la file, relit les accords et le registre du poste, applique, écrit. Un fichier illisible n'est
 * jamais écrasé (refus). Codes : 0 écrit ou déjà dans cet état, 2 refus préfixé, 1 verrou non obtenu ou écriture impossible.
 */
export async function runProviderDecision(dir: string, decision: ConsentDecision, io: ProviderDecisionIo = {}): Promise<0 | 1 | 2> {
  const log = io.log ?? ((line: string) => console.log(line));
  const error = io.error ?? ((line: string) => console.error(line));
  try {
    return await withQueueLock((): 0 | 1 | 2 => {
      const read = readConsent();
      if (read.state === 'invalid') {
        error(`${FEDERATION_PREFIX}${read.error} : corriger ou retirer le fichier d’abord (il n’est jamais écrasé)`);
        return 2;
      }
      // Une entrée ignorée à la lecture disparaîtrait à la réécriture : refus, rien d'écrasé.
      if (read.state === 'ok' && read.warnings.length > 0) {
        error(`${FEDERATION_PREFIX}${read.warnings[0]} : corriger le fichier d’abord (une entrée ignorée serait effacée)`);
        return 2;
      }
      let providers: ProviderStatus[];
      try {
        providers = loadPosteRegistry(io.registryFile ?? currentConfig().values.registry).providers ?? [];
      } catch (failure) {
        error(`${FEDERATION_PREFIX}registre illisible : ${(failure as Error).message.split('\n')[0]}`);
        return 2;
      }
      const wanted = pathIdentity(dir);
      // Seul un découvert se décide (comme la route) : un explicite du même dossier ne le masque pas.
      const target = providers.find((entry) => entry.source === 'decouvert' && pathIdentity(entry.dir) === wanted);
      if (!target) {
        error(`${FEDERATION_PREFIX}dossier non découvert : ${dir}`);
        return 2;
      }
      const result = applyProviderDecision(read, target, decision, io.now?.() ?? new Date());
      if (!result.ok) {
        error(`${FEDERATION_PREFIX}${result.reason}`);
        return 2;
      }
      if (result.changed) {
        try {
          writeConsent(result.file, consentPath());
        } catch (failure) {
          error(`fournisseurs.json non écrit (${(failure as NodeJS.ErrnoException).code ?? 'erreur'})`);
          return 1;
        }
      }
      log(result.message);
      return 0;
    });
  } catch (failure) {
    if (!(failure instanceof LockTimeoutError)) throw failure;
    error(`${FEDERATION_PREFIX}file d'attente occupée : verrou non obtenu`);
    return 1;
  }
}
