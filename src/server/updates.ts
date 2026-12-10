// Avis de mise à jour dans le serveur (#225, D530 à D539, ADR-0069). Le serveur lit, une fois par jour et au démarrage,
// l'état git d'iZy OS et de chaque fournisseur chargé, par les pièces de `izy-os mise-a-jour verifier` (#50) : fetch sans
// invite et borné, puis entrées nouvelles du CHANGELOG. La lecture tourne en arrière-plan, une seule à la fois, et aucune
// requête ne l'attend. Le serveur n'écrit rien d'autre que ce que `git fetch` écrit dans `.git`.
//
// État relisible : seule la dernière lecture est gardée en mémoire, toujours recalculable (refs distantes et FETCH_HEAD
// dans `.git`). Un fetch en échec ne change rien à l'avis (D535) : il se calcule sur ce que le dernier fetch réussi a
// rapporté. Le serveur ne lance jamais `appliquer` ni `redemarrer` (D533) : l'avis donne la phrase de la porte « mise à
// jour » d'INSTALL.md, que l'utilisateur colle dans une session Claude Code.

import path from 'node:path';
import { newEntries } from '../station/changelog.ts';
import type { ChangelogEntry } from '../station/changelog.ts';
import type { Pending, RepoState } from '../station/update-git.ts';

/** Délai de la première lecture après le démarrage : le premier affichage ne la paie pas. */
export const UPDATE_CHECK_DELAY_MS = 30_000;
/** Écart minimal entre deux lectures, pour la vérification à la demande (D536). */
export const MANUAL_CHECK_GAP_MS = 60_000;
/** Longueur rendue au plus de la phrase d'en-tête d'une entrée. */
export const SUMMARY_MAX = 300;

export type DepotEtat = 'a-jour' | 'disponible' | 'redemarrage' | 'en-avance' | 'sans-amont' | 'pas-un-clone' | 'illisible';
/** `coupe` : avis coupé ; `inconnu` : aucune lecture encore faite. */
export type AvisEtat = 'coupe' | 'inconnu' | 'a-jour' | 'disponible' | 'redemarrage';

export interface DepotView {
  nom: string;
  etat: DepotEtat;
  amont: string | null;
  commitInstalle: string | null;
  commitDistant: string | null;
  enRetard: number;
  enAvance: number;
  nbModifications: number;
  /** Raison du dernier fetch en échec, ou null. */
  fetchErreur: string | null;
  /**
   * Mise à jour tirée pas encore close (`redemarrage`) : `redemarrer`, le serveur sert encore l'ancien commit ; `finir`,
   * il sert déjà HEAD mais `izy-os-mise-a-jour.json` reste (migrations ou procédures pas finies). null sinon.
   */
  attente: 'redemarrer' | 'finir' | null;
  entrees: { titre: string; resume: string }[];
  migrations: { titre: string; texte: string }[];
}

export interface UpdateView {
  etat: AvisEtat;
  /** Une rubrique « Migration » est annoncée par un dépôt à mettre à jour (D538). */
  migration: boolean;
  depots: DepotView[];
  /** Dernière vérification réussie d'iZy OS (date de FETCH_HEAD), ISO, ou null. */
  verifieLe: string | null;
  /** Dernière lecture terminée, ISO, ou null. */
  essaiLe: string | null;
  enCours: boolean;
  /** Phrase de la porte « mise à jour » (D533). */
  phrase: string;
}

export interface UpdateWatchDeps {
  root: string;
  /** Commit que ce serveur sert (D507), null hors d'un clone. */
  commitServi: string | null;
  /** Fournisseurs chargés du registre courant. */
  providers: () => { nom: string; dossier: string }[];
  readRepo: (root: string, options: { fetch: boolean }) => Promise<RepoState>;
  readPending: (root: string) => Promise<Pending | null>;
  /** null : commit sans journal ; undefined : lecture impossible (aucune entrée plutôt que tout le journal). */
  changelogAt: (root: string, commit: string) => Promise<string | null | undefined>;
  /** Date du dernier fetch réussi (FETCH_HEAD), ISO, ou null. */
  fetchedAt: (root: string) => string | null;
  now: () => number;
  /** Intervalle entre deux lectures ; 0 : avis coupé. */
  intervalMs: number;
  delayMs: number;
  phrase: string;
  /** Minuterie (`unref` : elle ne retient pas le process). */
  setTimer?: (fn: () => void, ms: number) => { cancel: () => void };
}

/** Raison pour laquelle l'avis est coupé, ou null (D530). */
export function updateCheckDisabled(hours: number, env: NodeJS.ProcessEnv = process.env): string | null {
  if (hours <= 0) return 'updateCheckHours: 0';
  if (env.IZY_OS_NO_UPDATE_CHECK === '1') return 'IZY_OS_NO_UPDATE_CHECK=1';
  if (env.NODE_TEST_CONTEXT) return 'NODE_TEST_CONTEXT';
  return null;
}

/** Phrase de la porte « mise à jour » (README, D533) ; la racine s'écrit `%USERPROFILE%\…` sous le profil. */
export function updatePhrase(root: string, env: NodeJS.ProcessEnv = process.env): string {
  const resolved = path.win32.resolve(root).replace(/[\\/]+$/, '');
  const profile = (env.USERPROFILE ?? '').replace(/[\\/]+$/, '');
  const shown = profile !== '' && resolved.toLowerCase().startsWith(`${profile.toLowerCase()}\\`)
    ? `%USERPROFILE%${resolved.slice(profile.length)}`
    : resolved;
  return `Lis ${shown}\\INSTALL.md en entier, puis suis-le pas à pas.`;
}

/** Phrase d'en-tête d'une entrée : son premier paragraphe, avant toute rubrique, lignes jointes et borné. */
export function entrySummary(entry: ChangelogEntry): string {
  const paragraph: string[] = [];
  for (const line of entry.texte.split('\n')) {
    if (line.startsWith('#')) break;
    if (line.trim() === '') {
      if (paragraph.length > 0) break;
      continue;
    }
    paragraph.push(line.trim());
  }
  const text = paragraph.join(' ');
  return text.length > SUMMARY_MAX ? `${text.slice(0, SUMMARY_MAX - 1)}…` : text;
}

function etatOf(state: RepoState, redemarrage: boolean): DepotEtat {
  if (!state.clone) return 'pas-un-clone';
  if (state.erreur !== null) return 'illisible';
  if (state.amont === null) return 'sans-amont';
  if (state.enAvance > 0) return 'en-avance';
  if (state.enRetard > 0) return 'disponible';
  return redemarrage ? 'redemarrage' : 'a-jour';
}

/** Mise à jour tirée pas encore close : journal du commit d'avant (null : sans journal ; undefined : illisible). */
interface Attente {
  journal: string | null | undefined;
  quoi: 'redemarrer' | 'finir';
}

/** Vue d'un dépôt ; `attente` : mise à jour tirée pas encore close, dont les entrées se comptent depuis le commit d'avant. */
function depotView(nom: string, state: RepoState, attente?: Attente): DepotView {
  const etat = etatOf(state, attente !== undefined);
  // Journal d'avant illisible : aucune entrée plutôt que tout le journal présenté comme nouveau.
  const base = attente === undefined ? state.journal.installe : attente.journal;
  let entries: ChangelogEntry[] = [];
  if (base !== undefined && etat === 'disponible' && state.journal.amont !== null) {
    entries = newEntries(base, state.journal.amont);
  } else if (base !== undefined && etat === 'redemarrage' && state.journal.installe !== null) {
    entries = newEntries(base, state.journal.installe);
  }
  return {
    nom, etat, amont: state.amont, commitInstalle: state.head, commitDistant: state.distant,
    enRetard: state.enRetard, enAvance: state.enAvance, nbModifications: state.nbModifications,
    fetchErreur: state.fetch.ok ? null : state.fetch.erreur,
    attente: etat === 'redemarrage' ? attente!.quoi : null,
    entrees: entries.map((entry) => ({ titre: entry.titre, resume: entrySummary(entry) })),
    migrations: entries.filter((entry) => entry.migration !== null && entry.migration !== '').map((entry) => ({ titre: entry.titre, texte: entry.migration! })),
  };
}

export class UpdateWatcher {
  private readonly deps: UpdateWatchDeps;
  private depots: DepotView[] = [];
  private read = false;
  private verifieLe: string | null = null;
  private essaiLe: string | null = null;
  private inFlight: Promise<void> | null = null;
  private lastStart = Number.NEGATIVE_INFINITY;
  private timer: { cancel: () => void } | null = null;
  private stopped = false;

  constructor(deps: UpdateWatchDeps) {
    this.deps = deps;
  }

  private get disabled(): boolean {
    return this.deps.intervalMs <= 0;
  }

  private schedule(ms: number): void {
    if (this.stopped || this.disabled) return;
    const setTimer = this.deps.setTimer ?? ((fn, delay) => {
      const handle = setTimeout(fn, delay);
      handle.unref();
      return { cancel: () => clearTimeout(handle) };
    });
    this.timer = setTimer(() => {
      this.timer = null;
      void this.check().finally(() => this.schedule(this.deps.intervalMs));
    }, ms);
  }

  /** Première lecture après le délai de démarrage, puis une par intervalle (D530). */
  start(): void {
    this.schedule(this.deps.delayMs);
  }

  stop(): void {
    this.stopped = true;
    this.timer?.cancel();
    this.timer = null;
  }

  view(): UpdateView {
    let etat: AvisEtat = this.disabled ? 'coupe' : this.read ? 'a-jour' : 'inconnu';
    if (etat === 'a-jour') {
      if (this.depots.some((depot) => depot.etat === 'disponible')) etat = 'disponible';
      else if (this.depots.some((depot) => depot.etat === 'redemarrage')) etat = 'redemarrage';
    }
    const migration = this.depots.some((depot) => (depot.etat === 'disponible' || depot.etat === 'redemarrage') && depot.migrations.length > 0);
    return {
      etat, migration, depots: this.depots, verifieLe: this.verifieLe, essaiLe: this.essaiLe,
      enCours: this.inFlight !== null, phrase: this.deps.phrase,
    };
  }

  /** Lance une lecture, ou rejoint celle en vol. Ne lève pas. */
  check(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    this.lastStart = this.deps.now();
    this.inFlight = this.readAll()
      .catch((error: unknown) => console.error(`avis de mise à jour : lecture impossible (${error instanceof Error ? error.message : String(error)})`))
      .finally(() => {
        this.essaiLe = new Date(this.deps.now()).toISOString();
        this.inFlight = null;
      });
    return this.inFlight;
  }

  /** « Vérifier maintenant » (D536) : 202 lecture lancée ou en vol, 429 moins d'une minute après la précédente, 409 coupé. */
  requestCheck(): { status: 202 | 409 | 429; view: UpdateView } {
    if (this.disabled) return { status: 409, view: this.view() };
    if (this.inFlight === null && this.deps.now() - this.lastStart < MANUAL_CHECK_GAP_MS) return { status: 429, view: this.view() };
    void this.check();
    return { status: 202, view: this.view() };
  }

  private async readAll(): Promise<void> {
    const { deps } = this;
    const own = await deps.readRepo(deps.root, { fetch: true });
    // Mise à jour tirée pas encore servie (D537) : notée par `appliquer`, ou commit servi différent de HEAD.
    const pending = await deps.readPending(deps.root);
    let base: string | null = null;
    if (pending !== null && own.head !== null && pending.avant !== own.head) base = pending.avant;
    else if (deps.commitServi !== null && own.head !== null && deps.commitServi !== own.head) base = deps.commitServi;
    // Le serveur sert déjà HEAD alors que le fichier reste : la procédure n'a pas fini (migrations), le redémarrage la clora.
    const quoi = deps.commitServi !== null && deps.commitServi === own.head ? 'finir' : 'redemarrer';
    const depots = [depotView('iZy OS', own, base === null ? undefined : { journal: await deps.changelogAt(deps.root, base), quoi })];
    for (const provider of deps.providers()) depots.push(depotView(provider.nom, await deps.readRepo(provider.dossier, { fetch: true })));
    this.depots = depots;
    this.verifieLe = deps.fetchedAt(deps.root);
    this.read = true;
  }
}
