// Registre du poste (#11, D398) : le serveur, `izy-os run`, le worker, les déclencheurs et le rapatriement lisent le
// même ensemble de fournisseurs. La fédération ne vaut que pour le registre de la configuration : un `--registry` de
// fixture reste un registre isolé.

import { currentConfig } from '../config.ts';
import { loadRegistry } from '../registry/load.ts';
import type { LoadOptions } from '../registry/load.ts';
import type { Registry } from '../registry/schema.ts';
import { runsDir } from '../runs/store.ts';
import { subjectsDir } from '../subjects/store.ts';
import { consentPath, readConsent } from './consent-file.ts';
import type { ConsentRead } from './consent-file.ts';
import { pathIdentity } from './discover.ts';
import type { FederationInput } from './federate.ts';

/**
 * Fédération du poste : liste explicite et racines de la configuration, accords de `state/fournisseurs.json`. Les accords
 * sont lus au premier accès, une fois : `loadFederation` y accède après avoir signé le fichier (stat avant lecture).
 */
export function posteFederation(): FederationInput {
  const { values } = currentConfig();
  const consentFile = consentPath();
  let consent: ConsentRead | undefined;
  return {
    explicit: values.providers, roots: values.providerRoots, consentFile,
    get consent(): ConsentRead {
      consent ??= readConsent(consentFile);
      return consent;
    },
  };
}

/** Charge un registre ; fédéré, avec les valeurs de poste, seulement s'il s'agit du registre de la configuration. */
export function loadPosteRegistry(rootFile: string, options: LoadOptions = {}): Registry {
  if (pathIdentity(rootFile) !== pathIdentity(currentConfig().values.registry)) return loadRegistry(rootFile, options);
  // Valeurs de poste (#221, ADR-0065) et dossiers de l'OS (#51, D491) : ceux de la configuration, pour le seul registre
  // du poste. Les dossiers suivent la même résolution que les runs et les sujets (variable, configuration, défaut).
  return loadRegistry(rootFile, {
    ...options,
    federation: options.federation ?? posteFederation(),
    poste: options.poste ?? currentConfig().values.poste,
    osDirs: options.osDirs ?? { runs: runsDir(), sujets: subjectsDir() },
  });
}
