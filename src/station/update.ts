// `izy-os mise-a-jour` (#50, D505 à D511) : les garde-fous de la porte « mise à jour » d'INSTALL.md, dans le code.
// - verifier : avis commun en lecture seule (le fetch écrit seulement dans `.git`) : commits installé, servi et distant,
//   entrées du journal des versions publiées depuis le commit installé et leurs migrations, pour iZy OS et chaque
//   fournisseur chargé, modifications locales, fenêtre.
// - appliquer : dès qu'iZy OS ou un fournisseur a une mise à jour, dans une fenêtre libre (D506), arrête la tâche serveur,
//   avance rapide, dépendances si le lock a changé, build. Le pull note la mise à jour en cours (`.git/izy-os-mise-a-jour.json`)
//   jusqu'à ce que `redemarrer` voie HEAD servi : une reprise retrouve ainsi les entrées et les migrations déjà tirées.
//   Le serveur reste arrêté pour les migrations et les procédures des fournisseurs ; `redemarrer` le relance.
// - redemarrer : arrête la tâche serveur, la démarre, attend qu'elle serve HEAD. La fenêtre n'est gardée que si le serveur
//   répond : démarrer un serveur arrêté ne gêne aucun run (workers détachés, ADR-0002).
// Les fournisseurs se tirent dans leur propre procédure (D432, D511) : ici, ils ne sont que lus.

import { asciiJson } from '../schedule/writer.ts';
import { newEntries } from './changelog.ts';
import { servesRoot } from './update-git.ts';
import type { ChangelogEntry } from './changelog.ts';
import type { Pending, RepoState } from './update-git.ts';
import type { WindowResult } from './update-window.ts';

export const UPDATE_FORMAT = 1;
/** Intervalle de relecture de la fenêtre sous --attendre. */
export const WINDOW_STEP_MS = 15_000;
/** Attente de l'arrêt du serveur. */
export const STOP_WAIT_MS = 30_000;
/** Attente d'un serveur qui sert HEAD après son démarrage. */
export const START_WAIT_MS = 120_000;
const POLL_MS = 2_000;

export type RepoVerdict = 'a-jour' | 'disponible' | 'divergent' | 'sans-amont' | 'pas-un-clone' | 'illisible' | 'fetch-impossible';

export interface RepoNotice {
  nom: string;
  racine: string;
  etat: RepoVerdict;
  amont: string | null;
  commitInstalle: string | null;
  commitDistant: string | null;
  enRetard: number;
  enAvance: number;
  modifications: string[];
  nbModifications: number;
  fetch: { ok: boolean; erreur: string | null };
  entrees: ChangelogEntry[];
  migrations: { titre: string; texte: string }[];
}

export interface UpdateNotice {
  format: typeof UPDATE_FORMAT;
  outil: 'izy-os';
  izyOs: RepoNotice & { commitServi: string | null; serveur: boolean; miseAJourEnCours: Pending | null };
  fournisseurs: RepoNotice[];
  fenetre: WindowResult;
  /** Une mise à jour est à tirer, pour iZy OS ou un fournisseur. */
  disponible: boolean;
  /** Le serveur répond mais ne sert pas HEAD (D507). */
  redemarrageEnAttente: boolean;
}

export interface UpdateDeps {
  root: string;
  readRepo: (root: string, options: { fetch: boolean }) => Promise<RepoState>;
  fastForward: (root: string) => Promise<{ ok: true } | { ok: false; erreur: string }>;
  /** Fournisseurs chargés du registre du poste. */
  providers: () => { nom: string; dossier: string }[];
  window: () => Promise<WindowResult>;
  /** node_modules plus ancien que package-lock.json, ou absent (même règle que le diagnostic). */
  modulesStale: () => boolean;
  dashboardState: () => 'absent' | 'perime' | 'ok';
  installDependencies: () => Promise<number>;
  build: () => Promise<number>;
  /** /api/health : null si le serveur ne répond pas ; empreinte de la racine servie, null pour un serveur d'avant #50. */
  server: () => Promise<{ commit: string | null; empreinte: string | null } | null>;
  /** Mise à jour tirée pas encore servie (`.git/izy-os-mise-a-jour.json` du clone). */
  pending: { read: () => Promise<Pending | null>; write: (pending: Pending) => Promise<void>; clear: () => Promise<void> };
  /** null : commit sans journal ; undefined : lecture impossible (aucune entrée annoncée plutôt que tout le journal). */
  changelogAt: (root: string, commit: string) => Promise<string | null | undefined>;
  stopServer: () => Promise<void>;
  startServer: () => Promise<void>;
  head: () => Promise<string | null>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** Attente d'une fenêtre libre ; 0 : une seule lecture. */
  attendreMs: number;
  json: boolean;
  log: (line: string) => void;
}

function verdictOf(state: RepoState): RepoVerdict {
  if (!state.clone) return 'pas-un-clone';
  if (state.erreur !== null) return 'illisible';
  if (state.amont === null) return 'sans-amont';
  if (!state.fetch.ok) return 'fetch-impossible';
  if (state.enAvance > 0) return 'divergent';
  return state.enRetard > 0 ? 'disponible' : 'a-jour';
}

/** `depuis` : journal du commit d'avant une mise à jour déjà tirée (reprise) ; sinon celui du commit installé. */
function noticeOf(nom: string, state: RepoState, depuis?: { journal: string | null | undefined }): RepoNotice {
  const cible = state.enRetard > 0 ? state.journal.amont : state.journal.installe;
  const base = depuis === undefined ? state.journal.installe : depuis.journal;
  const entrees = cible === null || base === undefined || (state.enRetard === 0 && depuis === undefined) ? [] : newEntries(base, cible);
  return {
    nom, racine: state.racine, etat: verdictOf(state), amont: state.amont, commitInstalle: state.head, commitDistant: state.distant,
    enRetard: state.enRetard, enAvance: state.enAvance, modifications: state.modifications, nbModifications: state.nbModifications,
    fetch: state.fetch, entrees,
    migrations: entrees.filter((entry) => entry.migration !== null && entry.migration !== '').map((entry) => ({ titre: entry.titre, texte: entry.migration! })),
  };
}

const short = (commit: string | null) => (commit === null ? 'inconnu' : commit.slice(0, 12));

const VERDICT_TEXT: Record<RepoVerdict, string> = {
  'a-jour': 'à jour', disponible: 'à tirer', divergent: 'divergent : des commits locaux que l\'amont n\'a pas',
  'sans-amont': 'branche sans amont', 'pas-un-clone': 'pas un clone git', illisible: 'dépôt illisible', 'fetch-impossible': 'fetch impossible',
};

function repoLines(notice: RepoNotice): string[] {
  const head = notice.etat === 'disponible'
    ? `${notice.nom} : ${notice.enRetard} commit(s) à tirer (${short(notice.commitInstalle)} -> ${short(notice.commitDistant)}, ${notice.amont})`
    : `${notice.nom} : ${VERDICT_TEXT[notice.etat]}${notice.etat === 'fetch-impossible' && notice.fetch.erreur ? ` (${notice.fetch.erreur})` : ''}${notice.etat === 'divergent' && notice.enRetard > 0 ? ` ; ${notice.enRetard} commit(s) distants` : ''} (${short(notice.commitInstalle)})`;
  const lines = [head];
  for (const entry of notice.entrees) {
    lines.push(`  ## ${entry.titre}`);
    for (const line of entry.texte.split('\n')) lines.push(`    ${line}`);
  }
  for (const migration of notice.migrations) lines.push(`  Migration annoncée (${migration.titre}) : à faire après accord, geste par geste.`);
  if (notice.nbModifications > 0) {
    lines.push(`  ${notice.nbModifications} modification(s) locale(s) : la mise à jour s'arrête pour demander quoi en faire.`);
    for (const change of notice.modifications) lines.push(`    ${change}`);
  }
  return lines;
}

function windowLines(window: WindowResult): string[] {
  if (window.libre) return [`Fenêtre libre${window.prochaine ? ` (prochain départ : ${window.prochaine.tache} à ${window.prochaine.depart})` : ''}.`];
  return [`Fenêtre occupée : ${window.raisons.join(' ; ')}.`];
}

/**
 * `verifier` : codes 0 tout à jour, 1 mise à jour disponible ou tirée pas encore servie, 2 iZy OS illisible (pas un clone,
 * git en échec, fetch impossible), 3 mise à jour bloquée (commits locaux absents de l'amont alors que l'amont a avancé,
 * branche sans amont) : `appliquer` la refuserait.
 */
export async function runUpdateCheck(deps: UpdateDeps): Promise<0 | 1 | 2 | 3> {
  const own = await deps.readRepo(deps.root, { fetch: true });
  const health = await deps.server();
  const ours = health !== null && servesRoot(health.empreinte, deps.root);
  const stored = await deps.pending.read();
  const pending = stored !== null && own.head !== null && stored.avant !== own.head ? stored : null;
  const depuis = pending === null ? undefined : { journal: await deps.changelogAt(deps.root, pending.avant) };
  const izyOs = { ...noticeOf('iZy OS', own, depuis), commitServi: ours ? health.commit : null, serveur: health !== null, miseAJourEnCours: pending };
  const fournisseurs: RepoNotice[] = [];
  for (const provider of deps.providers()) fournisseurs.push(noticeOf(provider.nom, await deps.readRepo(provider.dossier, { fetch: true })));
  const fenetre = await deps.window();
  const disponible = [izyOs, ...fournisseurs].some((notice) => notice.etat === 'disponible');
  const notice: UpdateNotice = {
    format: UPDATE_FORMAT, outil: 'izy-os', izyOs, fournisseurs, fenetre, disponible,
    redemarrageEnAttente: ours && own.head !== null && health.commit !== own.head,
  };
  const bloquee = izyOs.etat === 'sans-amont' || (izyOs.etat === 'divergent' && izyOs.enRetard > 0);
  if (deps.json) {
    deps.log(asciiJson(notice));
  } else {
    for (const line of repoLines(izyOs)) deps.log(line);
    for (const provider of fournisseurs) for (const line of repoLines(provider)) deps.log(line);
    for (const line of windowLines(fenetre)) deps.log(line);
    if (pending !== null) deps.log(`Mise à jour d'iZy OS tirée (${short(pending.avant)} -> ${short(pending.apres)}), pas encore servie : finir les migrations et les procédures, puis mise-a-jour redemarrer.`);
    if (notice.redemarrageEnAttente) deps.log(`Le serveur sert ${short(izyOs.commitServi)}, le clone est à ${short(own.head)} : redémarrage en attente (mise-a-jour redemarrer).`);
    if (health !== null && !ours) deps.log('Le serveur de ce poste sert un autre clone : son commit n\'est pas comparé.');
    deps.log(izyOs.etat === 'illisible' || izyOs.etat === 'pas-un-clone' || izyOs.etat === 'fetch-impossible'
      ? `iZy OS illisible${own.erreur ? ` (${own.erreur})` : ''} : rien ne se juge.`
      : bloquee ? 'Mise à jour bloquée : mise-a-jour appliquer la refuserait ; demander à l\'utilisateur.'
      : disponible ? 'Mise à jour disponible.' : pending !== null ? 'Mise à jour en cours.' : 'Tout est à jour.');
  }
  if (izyOs.etat === 'pas-un-clone' || izyOs.etat === 'illisible' || izyOs.etat === 'fetch-impossible') return 2;
  if (bloquee) return 3;
  return disponible || pending !== null ? 1 : 0;
}

/** Relit la fenêtre jusqu'à ce qu'elle soit libre ou que le délai d'attente soit passé. */
async function waitWindow(deps: UpdateDeps): Promise<WindowResult> {
  const deadline = deps.now() + deps.attendreMs;
  let window = await deps.window();
  while (!window.libre && deps.now() < deadline) {
    await deps.sleep(Math.min(WINDOW_STEP_MS, deadline - deps.now()));
    window = await deps.window();
  }
  return window;
}

/**
 * Arrête toujours la tâche serveur (sans effet si elle ne tourne pas) : un health muet peut être un serveur lent ou en
 * démarrage. Puis attend qu'il se taise ; faux s'il répond encore au délai.
 */
async function stopServer(deps: UpdateDeps): Promise<boolean> {
  await deps.stopServer();
  const deadline = deps.now() + STOP_WAIT_MS;
  while ((await deps.server()) !== null) {
    if (deps.now() >= deadline) return false;
    await deps.sleep(POLL_MS);
  }
  return true;
}

/**
 * `appliquer` : codes 0 fait (serveur arrêté) ou rien à faire (serveur laissé tel quel, dit), 1 fenêtre occupée (rien
 * touché), 3 refus (modifications locales, divergence, pas d'amont : rien touché), 2 échec d'une étape (dite, serveur
 * arrêté ; après un pull en échec, rien ne se relance avant que l'utilisateur ait vu git status).
 */
export async function runUpdateApply(deps: UpdateDeps): Promise<0 | 1 | 2 | 3> {
  const state = await deps.readRepo(deps.root, { fetch: true });
  const refuse = (text: string) => {
    deps.log(`Mise à jour refusée : ${text}. Rien n'a été touché.`);
    return 3 as const;
  };
  if (!state.clone || state.head === null || state.erreur !== null) {
    deps.log(`Mise à jour impossible : la racine n'est pas un clone git lisible${state.erreur ? ` (${state.erreur})` : ''}. Rien n'a été touché.`);
    return 2;
  }
  if (state.amont === null) return refuse('la branche courante n\'a pas d\'amont (git branch --set-upstream-to)');
  if (!state.fetch.ok) {
    deps.log(`Mise à jour impossible : fetch en échec (${state.fetch.erreur ?? 'erreur'}). Vérifier le réseau et l'accès au dépôt, puis relancer.`);
    return 2;
  }
  if (state.nbModifications > 0) {
    return refuse(`${state.nbModifications} modification(s) locale(s) (${state.modifications.slice(0, 5).join(' | ')}) ; demander à l'utilisateur quoi en faire, ne jamais les écraser`);
  }
  if (state.enAvance > 0) return refuse(`${state.enAvance} commit(s) locaux absents de ${state.amont} : l'avance rapide est impossible`);

  const pull = state.enRetard > 0;
  const pending = await deps.pending.read();
  const providersDue: string[] = [];
  for (const provider of deps.providers()) {
    if (verdictOf(await deps.readRepo(provider.dossier, { fetch: true })) === 'disponible') providersDue.push(provider.nom);
  }
  if (!pull && pending === null && providersDue.length === 0 && !deps.modulesStale() && deps.dashboardState() === 'ok') {
    deps.log(`iZy OS et ses fournisseurs sont à jour (${short(state.head)}) : rien à faire, serveur laissé tel quel.`);
    return 0;
  }
  const window = await waitWindow(deps);
  if (!window.libre) {
    deps.log(`Pas maintenant : ${window.raisons.join(' ; ')}. Relancer plus tard, ou avec --attendre <minutes>.`);
    return 1;
  }
  const fail = (step: string, detail: string) => {
    deps.log(`Échec à l'étape « ${step} » : ${detail}. Le serveur est arrêté ; corriger puis relancer mise-a-jour appliquer, qui reprend là.`);
    return 2 as const;
  };
  if (!(await stopServer(deps))) {
    deps.log('Le serveur répond encore 30 s après l\'arrêt de sa tâche : rien n\'a été tiré. Relancer mise-a-jour appliquer.');
    return 2;
  }
  if (pull) {
    const merged = await deps.fastForward(deps.root);
    if (!merged.ok) {
      deps.log(`Échec du pull : ${merged.erreur}. Le serveur est arrêté. Le clone peut être à moitié mis à jour : montrer `
        + `git -C '${deps.root}' status à l'utilisateur et décider avec lui ; ne rien écraser, ne pas relancer avant.`);
      return 2;
    }
    const after = await deps.head();
    if (after !== null) await deps.pending.write({ avant: pending?.avant ?? state.head, apres: after });
  }
  let installed = false;
  if (deps.modulesStale()) {
    const code = await deps.installDependencies();
    if (code !== 0) return fail('npm ci', `code ${code}`);
    installed = true;
  }
  // Le web importe aussi du code de src/, et le lock peut changer react ou vite : après un pull, une installation ou à
  // la reprise d'une mise à jour en cours, le dashboard se reconstruit toujours.
  if (pull || installed || pending !== null || deps.dashboardState() !== 'ok') {
    const code = await deps.build();
    if (code !== 0) return fail('build', `code ${code}`);
  }
  const head = await deps.head();
  deps.log(pull || pending !== null
    ? `iZy OS mis à jour : ${short(pending?.avant ?? state.head)} -> ${short(head)}.`
    : `iZy OS déjà à jour (${short(head)}).`);
  if (providersDue.length > 0) deps.log(`Mise à jour à tirer pour : ${providersDue.join(', ')} (leur procédure).`);
  deps.log('Le serveur est arrêté : faire les migrations annoncées et les procédures des fournisseurs, puis mise-a-jour redemarrer.');
  return 0;
}

/**
 * `redemarrer` : codes 0 le serveur sert HEAD, 1 fenêtre occupée (serveur qui répond, intact), 2 échec ou serveur d'une
 * autre racine (rien touché).
 */
export async function runRestart(deps: UpdateDeps): Promise<0 | 1 | 2> {
  const before = await deps.server();
  if (before !== null && !servesRoot(before.empreinte, deps.root)) {
    deps.log(`Le serveur de ce poste sert un autre clone que ${deps.root} : rien n'est redémarré d'ici.`);
    return 2;
  }
  if (before !== null) {
    const window = await waitWindow(deps);
    if (!window.libre) {
      deps.log(`Pas maintenant : ${window.raisons.join(' ; ')}. Relancer plus tard, ou avec --attendre <minutes>.`);
      return 1;
    }
  }
  const head = await deps.head();
  if (!(await stopServer(deps))) {
    deps.log('Le serveur répond encore 30 s après l\'arrêt de sa tâche : redémarrage abandonné.');
    return 2;
  }
  await deps.startServer();
  const deadline = deps.now() + START_WAIT_MS;
  let seen: { commit: string | null; empreinte: string | null } | null = null;
  while (deps.now() < deadline) {
    await deps.sleep(POLL_MS);
    seen = await deps.server();
    if (seen !== null && (head === null || seen.commit === head)) {
      await deps.pending.clear();
      deps.log(`Serveur redémarré${seen.commit ? ` sur ${short(seen.commit)}` : ''}.`);
      return 0;
    }
  }
  deps.log(seen === null
    ? 'Le serveur ne répond pas 2 min après le démarrage de sa tâche : relancer le diagnostic, qui dit la cause.'
    : `Le serveur répond mais sert ${short(seen.commit)} au lieu de ${short(head)} : relancer le diagnostic.`);
  return 2;
}
