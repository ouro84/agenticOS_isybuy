// Registre relu à la demande (R2, ADR-0013) : chaque appel à current() compare la signature des fichiers surveillés et
// des dossiers de dérive, et recharge si l'une a changé. Aucune version précédente conservée : un manifeste illisible
// perd ses actions jusqu'à sa réparation, comme le CLI le verrait. Aucun minuteur : le hub sonde current().

import { createHash } from 'node:crypto';
import path from 'node:path';
import { dirMtime, scanDrift } from './drift.ts';
import type { DriftEntry, DriftScan } from './drift.ts';
import { fileSignature, loadRegistry } from './load.ts';
import type { LoadOptions, RegistryStat } from './load.ts';
import type { FileSignature, LegacyJournal, Registry, RegistryIssue } from './schema.ts';

/** Un fichier modifié il y a moins de 2 s est relu à chaque appel (horloge de fichiers grossière, OneDrive). */
export const FRESH_MTIME_MS = 2_000;
export const MAX_REGISTRY_ERRORS = 50;
export const MAX_ERROR_MESSAGE = 300;

export interface TimedIssue extends RegistryIssue {
  /** Première fois que cette erreur (fichier, ligne, champ, message) a été vue depuis le démarrage. */
  since: string;
}

export interface LiveSnapshot {
  registry: Registry;
  /** Dossier du manifeste racine : le dashboard y affiche les chemins en relatif. */
  root: string;
  /** Augmente à chaque empreinte nouvelle ; les appelants mémorisent par version. */
  version: number;
  fingerprint: string;
  /** Erreurs du registre, de la dérive et du journal hérité ; 50 au plus, messages bornés. */
  errors: TimedIssue[];
  errorsTruncated: number;
  undeclared: DriftEntry[];
  /** Un manifeste est en erreur de fichier : la liste des consignes non déclarées est à confirmer. */
  driftIncomplete: boolean;
}

export interface LiveRegistryOptions {
  stat?: RegistryStat;
  now?: () => number;
  load?: (file: string, options: LoadOptions) => Registry;
  scan?: typeof scanDrift;
  /** `legacy_journal` lu au démarrage du serveur : sa modification demande un redémarrage. */
  legacyBaseline?: LegacyJournal | null;
}

const sameSignature = (a: FileSignature, b: FileSignature): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Configuration comparée d'un journal hérité (la ligne de déclaration n'entre pas en compte). */
function legacyKey(journal: LegacyJournal | null | undefined): string | null {
  if (!journal) return null;
  const { provider, file, format, actions, statuses } = journal;
  return JSON.stringify({ provider, file: file.toLowerCase(), format, actions, statuses });
}

/** mtime « frais » : dans les 2 s autour du chargement ; un mtime dans le futur lointain (autre PC) ne l'est pas. */
const isFresh = (mtimeMs: number, statAt: number): boolean => mtimeMs >= statAt - FRESH_MTIME_MS && mtimeMs <= statAt + FRESH_MTIME_MS;

export class LiveRegistry {
  private readonly file: string;
  private readonly stat: RegistryStat | undefined;
  private readonly now: () => number;
  private readonly load: (file: string, options: LoadOptions) => Registry;
  private readonly scan: typeof scanDrift;
  private readonly legacyBaseline: string | null | undefined;
  private snapshot: LiveSnapshot | null = null;
  /** Instantané issu d'une exception : ses fichiers sont inconnus, chaque appel retente le chargement. */
  private failed = false;
  private dirs: DriftScan['dirs'] = [];
  private since = new Map<string, string>();
  private version = 0;

  constructor(file: string, options: LiveRegistryOptions = {}) {
    this.file = path.resolve(file);
    this.stat = options.stat;
    this.now = options.now ?? Date.now;
    this.load = options.load ?? loadRegistry;
    this.scan = options.scan ?? scanDrift;
    this.legacyBaseline = options.legacyBaseline === undefined ? undefined : legacyKey(options.legacyBaseline);
  }

  /** Registre courant : rechargé si un fichier, un dossier de dérive ou un mtime récent l'exige. Ne lève jamais. */
  current(): LiveSnapshot {
    if (this.snapshot && !this.stale(this.snapshot.registry)) return this.snapshot;
    this.snapshot = this.reload();
    return this.snapshot;
  }

  private stale(registry: Registry): boolean {
    if (this.failed) return true;
    const statAt = registry.statAt ?? 0;
    for (const watched of registry.files ?? []) {
      const signature = fileSignature(watched.path, this.stat);
      if (!sameSignature(signature, watched.signature)) return true;
      if (signature.state === 'file' && isFresh(signature.mtimeMs, statAt)) return true;
    }
    // Le mtime d'un dossier est grossier : deux créations en rafale peuvent le laisser inchangé ; règle des 2 s aussi.
    return this.dirs.some((dir) => {
      const mtime = dirMtime(dir.path);
      return mtime !== dir.mtimeMs || (mtime !== null && isFresh(mtime, statAt));
    });
  }

  private reload(): LiveSnapshot {
    let registry: Registry;
    let scan: DriftScan;
    this.failed = false;
    try {
      registry = this.load(this.file, { ...(this.stat && { stat: this.stat }), now: this.now });
      scan = this.scan(registry.drift ?? [], registry.promptRefs ?? []);
    } catch (error) {
      // Exception inattendue : registre vide avec l'erreur, jamais la version précédente (ADR-0013).
      registry = {
        actions: [], legacyJournals: [], warnings: [],
        errors: [{ file: this.file, line: 0, message: `registre illisible : ${(error as Error).message}` }],
        files: [{ path: this.file, signature: fileSignature(this.file, this.stat) }], statAt: this.now(), fileErrors: 1,
        rootBroken: true,
      };
      scan = { undeclared: [], errors: [], dirs: [] };
      this.failed = true;
    }
    this.dirs = scan.dirs;

    const issues: RegistryIssue[] = [...registry.errors, ...scan.errors];
    if (this.legacyBaseline !== undefined && !registry.rootBroken && legacyKey(registry.legacyJournals[0]) !== this.legacyBaseline) {
      issues.push({ file: this.file, line: 0, field: 'legacy_journal', message: 'journal hérité : configuration modifiée, redémarrage nécessaire' });
    }

    const seen = new Map<string, string>();
    const at = new Date(this.now()).toISOString();
    const timed: TimedIssue[] = issues.map((issue) => {
      const message = issue.message.length > MAX_ERROR_MESSAGE ? `${issue.message.slice(0, MAX_ERROR_MESSAGE - 1)}…` : issue.message;
      const key = JSON.stringify([issue.file, issue.line, issue.field ?? '', issue.message]);
      const since = this.since.get(key) ?? seen.get(key) ?? at;
      seen.set(key, since);
      return { ...issue, message, since };
    });
    this.since = seen;
    const errors = timed.slice(0, MAX_REGISTRY_ERRORS);
    const errorsTruncated = Math.max(0, timed.length - MAX_REGISTRY_ERRORS);
    const driftIncomplete = (registry.fileErrors ?? 0) > 0;

    const fingerprint = createHash('sha256').update(JSON.stringify({
      actions: registry.actions.map((action) => ({
        id: action.id, label: action.label, provider: action.provider, runner: action.runner, url: action.url ?? null,
        schedule: action.schedule ?? null, stateOf: action.stateOf ?? null, params: action.params,
        skill: action.runner === 'claude' ? action.skill ?? action.skillFile ?? null : null,
        proposableTools: action.runner === 'claude' ? action.proposableTools ?? [] : [],
        provides: action.runner === 'claude' ? action.provides ?? null : null,
      })),
      // Un parcours modifié (étape, action, modèle) change la version : la page d'un sujet se recharge (ADR-0029).
      journeys: (registry.journeys ?? []).map((journey) => ({
        id: journey.id, label: journey.label, provider: journey.provider,
        steps: journey.steps.map((step) => ({ id: step.id, label: step.label, action: step.action ?? null, declaredAction: step.declaredAction ?? null, after: step.after, params: step.params })),
      })),
      errors: errors.map(({ since: _since, ...issue }) => issue),
      errorsTruncated,
      undeclared: scan.undeclared,
      driftIncomplete,
    })).digest('hex');
    if (this.snapshot?.fingerprint !== fingerprint) this.version++;
    return { registry, root: path.dirname(this.file), version: this.version, fingerprint, errors, errorsTruncated, undeclared: scan.undeclared, driftIncomplete };
  }
}

/**
 * Sonde du hub : vrai si l'empreinte a changé depuis le sondage précédent (pas « rechargé depuis » : une requête qui
 * recharge entre deux balayages ne masque pas le changement). Le premier appel mémorise seulement.
 */
export function fingerprintProbe(live: Pick<LiveRegistry, 'current'>): () => boolean {
  let last: string | null = null;
  return () => {
    const { fingerprint } = live.current();
    const changed = last !== null && fingerprint !== last;
    last = fingerprint;
    return changed;
  };
}

function samePath(a: string, b: string): boolean {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}
