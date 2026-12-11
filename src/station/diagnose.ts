// Diagnostic du poste, étage Node (#223, ADR-0063) : les contrôles qui demandent le code du serveur. `scripts/Test-Station.ps1`
// fait l'étage PowerShell (outils, dossier, clone, node_modules, tâche serveur) puis appelle `izy-os diagnostic --json`
// et fusionne les deux résultats.
//
// Lecture seule (D462) : rien n'est écrit, ni fichier, ni tâche, ni configuration. Chaque écart porte un code de
// correction stable et, s'il y a lieu, la commande PowerShell exacte, que la session lance après accord. Aucun secret
// (D470) : le login se lit dans /api/health, qui n'en sort ni email ni organisation ; claude n'est jamais lancé. Toutes les entrées sont injectables : les tests ne touchent ni au Planificateur ni à claude.

import path from 'node:path';
import type { ConsentRead } from '../federation/consent-file.ts';
import type { LoadedConfig } from '../config.ts';
import type { ProviderStatus } from '../contract/providers.ts';
import type { Action, Registry, RegistryIssue } from '../registry/schema.ts';
import type { ClaudeLookup } from '../runners/claude.ts';
import { describeRoutes } from '../runners/claude.ts';
import { commandLocations } from '../schedule/command.ts';
import { unknownActionTasks, type ScheduledTask } from '../server/schedule.ts';
import { servesRoot } from './update-git.ts';

/** Version du format de sortie, partagée avec `Test-Station.ps1` et le diagnostic d'un fournisseur. */
export const DIAGNOSTIC_FORMAT = 1;

export type ControlState = 'ok' | 'ecart' | 'avertissement' | 'ignore';
export type Gravity = 'bloquant' | 'facultatif';
/** `commande` : lancée par la session après accord ; `terminal` : geste humain hors de l'app ; `info` : rien à lancer. */
export type FixMode = 'commande' | 'terminal' | 'info';

export interface Fix {
  code: string;
  mode: FixMode;
  /** Commande PowerShell exacte. */
  commande?: string;
  /** Dossier où lancer la commande. */
  dossier?: string;
}

export interface Control {
  id: string;
  etat: ControlState;
  gravite: Gravity;
  constat: string;
  correction?: Fix;
}

export interface NodeDiagnostic {
  format: typeof DIAGNOSTIC_FORMAT;
  contexte: {
    port: number;
    scheduleFolder: string;
    /** Fournisseurs chargés : leur diagnostic est appelé par l'étage PowerShell (D464). */
    fournisseurs: { nom: string; dossier: string }[];
  };
  controles: Control[];
}

/** Ce que le diagnostic lit de /api/health : jamais de chemin, seulement la voie de claude et les erreurs. */
export interface HealthReading {
  /** `loginCheckedAt` : heure du dernier verdict de la sonde du login (#227) ; null sans verdict ; absent d'un serveur plus ancien. */
  claude: { found: boolean; via: string | null; loginCheckedAt?: string | null };
  errors: { id: string; message: string; level?: string; fix?: string }[];
  startedAt: string | null;
  /** Commit servi, lu par le serveur à son démarrage (#50, D507) ; null pour un serveur d'avant #50. */
  commit: string | null;
  /** Empreinte de la racine servie (rootFingerprint) ; null pour un serveur d'avant #50. */
  empreinte: string | null;
}

/** Un constat ne dépasse pas cette longueur ; une liste de messages est coupée avant. */
export const CONSTAT_MAX = 1200;
/** Messages listés au plus dans un constat. */
const MESSAGES_MAX = 10;

/** Chaîne PowerShell entre apostrophes : rien n'y est développé (`$`, accent grave). */
export function psQuote(text: string): string {
  // PowerShell lit aussi U+2018 à U+201B comme des apostrophes : doublées comme l'apostrophe ASCII.
  return `'${text.replace(/['‘-‛]/g, '$&$&')}'`;
}

function cap(text: string): string {
  return text.length <= CONSTAT_MAX ? text : `${text.slice(0, CONSTAT_MAX - 1)}…`;
}

function listMessages(messages: readonly string[]): string {
  const shown = messages.slice(0, MESSAGES_MAX).join(' | ');
  return messages.length > MESSAGES_MAX ? `${shown} | (et ${messages.length - MESSAGES_MAX} autres)` : shown;
}

const ok = (id: string, constat: string, gravite: Gravity = 'bloquant'): Control => ({ id, etat: 'ok', gravite, constat: cap(constat) });

function issueText(issue: RegistryIssue): string {
  return issue.field ? `${issue.field} : ${issue.message}` : issue.message;
}

/** `config.yaml` (ADR-0026) : une erreur ignore la clé (ou tout le fichier) ; un avertissement laisse la valeur. */
export function configControl(config: LoadedConfig): Control {
  const fix: Fix = { code: 'corriger-config', mode: 'info' };
  const errors = config.issues.filter((issue) => issue.level === 'error').map((issue) => issue.message);
  const warnings = config.issues.filter((issue) => issue.level === 'warning').map((issue) => issue.message);
  const where = config.source === 'absent' ? 'aucun config.yaml, défauts neutres' : 'config.yaml lu';
  if (errors.length > 0) return { id: 'config', etat: 'ecart', gravite: 'bloquant', constat: cap(`${where} : ${listMessages(errors)}`), correction: fix };
  if (warnings.length > 0) return { id: 'config', etat: 'avertissement', gravite: 'facultatif', constat: cap(`${where} : ${listMessages(warnings)}`), correction: fix };
  return ok('config', where);
}

/** dist/ construit et plus récent que web/ (règle de `isDashboardStale`, celle du démarrage du serveur). */
export function buildControl(state: 'absent' | 'perime' | 'ok', root: string): Control {
  if (state === 'ok') return ok('build', 'dashboard construit et à jour');
  const fix: Fix = { code: 'lancer-build', mode: 'commande', commande: 'npm.cmd run build', dossier: root };
  return {
    id: 'build', etat: 'ecart', gravite: 'bloquant', correction: fix,
    constat: state === 'absent' ? 'dashboard non construit (dist\\index.html absent)' : 'dashboard plus ancien que web\\src',
  };
}

/**
 * Un contrôle par fournisseur connu (`fournisseur:<nom>`), plus `fournisseurs` pour le fichier des accords. Un découvert
 * en attente se propose à l'accord, par la commande du CLI (ADR-0062) ; un refus reste la décision de l'utilisateur.
 */
export function providerControls(providers: readonly ProviderStatus[], consent: ConsentRead, nodeCli: string): Control[] {
  const controls: Control[] = [];
  if (consent.state === 'invalid') {
    controls.push({
      id: 'fournisseurs', etat: 'ecart', gravite: 'bloquant', correction: { code: 'corriger-fournisseurs-json', mode: 'info' },
      constat: cap(`state\\fournisseurs.json illisible, aucun fournisseur découvert n'est chargé : ${consent.error ?? 'erreur inconnue'}`),
    });
  } else {
    const counts = new Map<string, number>();
    for (const provider of providers) counts.set(provider.state, (counts.get(provider.state) ?? 0) + 1);
    const summary = [...counts].map(([state, count]) => `${count} ${state}`).join(', ');
    controls.push(providers.every((provider) => provider.state !== 'charge')
      ? { id: 'fournisseurs', etat: 'avertissement', gravite: 'facultatif', constat: `aucun fournisseur chargé${summary ? ` (${summary})` : ''} : seules les actions du code sont disponibles`, correction: { code: 'installer-fournisseur', mode: 'info' } }
      : ok('fournisseurs', `fournisseurs : ${summary}`));
  }
  // Copies écartées (même nom qu'un fournisseur retenu) : un contrôle par nom, qui liste les dossiers.
  const discarded = new Map<string, string[]>();
  for (const provider of providers) {
    if (provider.state === 'ecarte') discarded.set(provider.name, [...(discarded.get(provider.name) ?? []), provider.dir]);
  }
  for (const [name, dirs] of discarded) {
    controls.push({
      id: `fournisseur:${name}:copies`, etat: 'avertissement', gravite: 'facultatif', correction: { code: 'fournisseur-en-double', mode: 'info' },
      constat: cap(`${dirs.length} autre(s) copie(s) de ${name} écartée(s), le nom étant déjà pris : ${listMessages(dirs)}`),
    });
  }
  for (const provider of providers) {
    const id = `fournisseur:${provider.name}`;
    const reason = provider.reason ? ` : ${provider.reason}` : '';
    switch (provider.state) {
      case 'charge':
        controls.push(ok(id, `${provider.name} chargé (${provider.source}, ${provider.actions.length} action(s))`));
        break;
      case 'en-attente':
        controls.push({
          id, etat: 'ecart', gravite: 'facultatif', constat: cap(`${provider.name} découvert, en attente d'accord (${provider.dir})`),
          correction: { code: 'accepter-fournisseur', mode: 'commande', commande: `node ${psQuote(nodeCli)} fournisseur accepter --dossier ${psQuote(provider.dir)}` },
        });
        break;
      case 'refuse':
        controls.push({ id, etat: 'ignore', gravite: 'facultatif', constat: cap(`${provider.name} refusé par l'utilisateur (${provider.dir})`) });
        break;
      case 'ecarte':
        break;
      case 'absent':
        controls.push({ id, etat: 'ecart', gravite: 'facultatif', constat: cap(`${provider.name} introuvable${reason}`), correction: { code: 'corriger-config', mode: 'info' } });
        break;
      case 'invalide':
        controls.push({ id, etat: 'ecart', gravite: 'bloquant', constat: cap(`manifeste de ${provider.name} invalide${reason}`), correction: { code: 'corriger-manifeste', mode: 'info' } });
        break;
    }
  }
  return controls;
}

/** Erreur du bloc `poste:` d'un manifeste ou de `config.yaml` (ADR-0065) : champ `poste.<fournisseur>.<nom>` ou `poste`. */
function isStationDeclarationIssue(issue: RegistryIssue): boolean {
  return issue.field !== undefined && (issue.field === 'poste' || issue.field.startsWith('poste.'));
}

/** Vrai pour une erreur de valeur de poste : déclaration, ou valeur citée qui ne se substitue pas (#227). */
function isStationIssue(issue: RegistryIssue): boolean {
  return issue.kind === 'poste' || isStationDeclarationIssue(issue);
}

/**
 * Valeurs de poste (ADR-0065) : une valeur absente ou invalide fait disparaître les actions qui la citent. Une facultative
 * non réglée (#231, D479) laisse le contrôle vert ; il la cite.
 *
 * Une valeur citée qui n'est pas encore en place (dossier pas créé, clone pas fait) donne une erreur par champ et par action
 * qui la cite : le constat la compte une fois (#227, D551). Elle est facultative ici : la procédure du fournisseur la met en
 * place, et son propre diagnostic dit lesquelles bloquent. Une erreur de déclaration du bloc `poste:` reste bloquante.
 */
export function stationValuesControl(errors: readonly RegistryIssue[], actions: readonly Pick<Action, 'provider' | 'stationOmitted'>[] = []): Control {
  const issues = errors.filter(isStationIssue);
  if (issues.length === 0) {
    const omitted = [...new Set(actions.flatMap((action) => (action.stationOmitted ?? []).map((entry) => `${action.provider}.${entry.name}`)))].sort();
    const tail = omitted.length > 0 ? ` ; facultative(s) non réglée(s) : ${omitted.join(', ')}` : '';
    return ok('valeurs-poste', `aucune valeur de poste manquante ou invalide${tail}`);
  }
  // Une ligne par valeur : la première erreur qui la cite, sans le champ substitué (le même texte revient pour chaque action).
  const byValue = new Map<string, string>();
  for (const issue of issues) {
    // Une valeur par fournisseur : le fichier du manifeste distingue deux fournisseurs qui nomment pareil une valeur.
    const named = isStationDeclarationIssue(issue) ? null : /\{\{((?:poste|os)\.[^}]{1,80})\}\}/.exec(issue.message);
    const key = named ? `${issue.file}\u0000${named[1]!}` : issueText(issue);
    if (!byValue.has(key)) byValue.set(key, named ? issue.message : issueText(issue));
  }
  return {
    id: 'valeurs-poste', etat: 'ecart', gravite: issues.some(isStationDeclarationIssue) ? 'bloquant' : 'facultatif',
    correction: { code: 'regler-valeur-poste', mode: 'info' },
    constat: cap(`${byValue.size} valeur(s) de poste à régler dans config.yaml ou à mettre en place par la procédure du fournisseur ; les actions qui les citent sont retirées : ${listMessages([...byValue.values()])}`),
  };
}

/** Autres erreurs de registre : les actions concernées sont retirées, le reste charge. */
export function registryControl(registry: Pick<Registry, 'errors' | 'warnings' | 'actions'>): Control {
  const issues = registry.errors.filter((issue) => !isStationIssue(issue));
  const summary = `${registry.actions.length} action(s) chargée(s), ${registry.warnings.length} avertissement(s)`;
  if (issues.length === 0) return ok('registre', summary);
  return {
    id: 'registre', etat: 'ecart', gravite: 'facultatif', correction: { code: 'corriger-manifeste', mode: 'info' },
    constat: cap(`${summary}, ${issues.length} erreur(s) : ${listMessages(issues.map(issueText))}`),
  };
}

/**
 * Tâches planifiées cassées : action absente du registre (`unknownActionTasks`), ou `node.exe` ou `cli.ts` de la commande
 * introuvable (code déplacé, node désinstallé). La réparation réécrit la planification de l'action.
 */
export function tasksControl(
  read: { tasks: ScheduledTask[] } | { error: string }, actions: Registry['actions'], providers: readonly ProviderStatus[],
  systemRoot: string, exists: (file: string) => boolean,
): Control {
  if ('error' in read) {
    return { id: 'taches', etat: 'avertissement', gravite: 'facultatif', constat: cap(`Planificateur illisible : ${read.error}`), correction: { code: 'relancer-diagnostic', mode: 'info' } };
  }
  const problems = unknownActionTasks(read.tasks, actions, providers, { systemRoot }).map((entry) => entry.message);
  for (const task of read.tasks) {
    const where = commandLocations(task, systemRoot);
    if (where === null) continue;
    const missing = [where.node, where.cli].filter((file) => !exists(file));
    if (missing.length > 0) problems.push(`La tâche ${task.folder}${task.name} lance un fichier introuvable : ${missing.join(', ')}.`);
  }
  if (problems.length === 0) return ok('taches', `${read.tasks.length} tâche(s) lue(s), aucune cassée`, 'facultatif');
  return {
    id: 'taches', etat: 'ecart', gravite: 'facultatif', correction: { code: 'reparer-tache', mode: 'info' },
    constat: cap(`${problems.length} tâche(s) cassée(s) : ${listMessages(problems)}`),
  };
}

/**
 * Serveur qui répond sur 127.0.0.1 et sert le commit du clone ; muet, la tâche serveur se démarre (elle doit exister :
 * contrôle `tache-serveur`). Un commit servi différent de HEAD, ou inconnu (serveur d'avant #50), dit une mise à jour pas
 * encore redémarrée (D507) : le redémarrage passe par la commande gardée, qui attend la fin des runs et des créneaux.
 * Un serveur qui sert un autre clone (diagnostic lancé d'un worktree de dev) n'est pas comparé.
 */
export function serverControl(health: HealthReading | null, port: number, scheduleFolder: string, head: string | null, nodeCli: string, root: string): Control {
  if (health !== null) {
    if (!servesRoot(health.empreinte, root)) {
      return ok('serveur', `serveur à l'écoute sur 127.0.0.1:${port}, sur un autre clone que ${root} : commit servi non comparé`);
    }
    if (head !== null && health.commit !== head) {
      return {
        id: 'serveur', etat: 'ecart', gravite: 'bloquant',
        constat: `le serveur sert ${health.commit === null ? 'un commit inconnu (version d\'avant la mise à jour)' : `le commit ${health.commit.slice(0, 12)}`}, le clone est à ${head.slice(0, 12)} : redémarrer le serveur`,
        correction: { code: 'redemarrer-serveur', mode: 'commande', commande: `node ${psQuote(nodeCli)} mise-a-jour redemarrer --attendre 30` },
      };
    }
    return ok('serveur', `serveur à l'écoute sur 127.0.0.1:${port}${health.startedAt ? `, démarré le ${health.startedAt}` : ''}${health.commit ? `, commit ${health.commit.slice(0, 12)}` : ''}`);
  }
  return {
    id: 'serveur', etat: 'ecart', gravite: 'bloquant',
    constat: `aucun serveur ne répond sur http://127.0.0.1:${port}/api/health`,
    correction: { code: 'demarrer-serveur', mode: 'commande', commande: `Start-ScheduledTask -TaskPath ${psQuote(scheduleFolder)} -TaskName 'serveur'` },
  };
}

/** Installeur natif de Claude Code (hors AppData, D463), page « Advanced setup » de code.claude.com/docs/en/setup. */
export const CLAUDE_INSTALL = 'irm https://claude.ai/install.ps1 | iex';
const INSTALL_CLAUDE: Fix = { code: 'installer-claude', mode: 'commande', commande: CLAUDE_INSTALL };

export interface ClaudeInput {
  health: HealthReading | null;
  appDesktop: boolean;
  lookup: () => ClaudeLookup;
  /** Une copie de claude.exe existe dans le dossier virtuel de l'app (vu par Test-Station.ps1). */
  virtualCopy: boolean;
}

/**
 * claude.exe dans le monde du serveur (D466). Serveur qui répond : sa réponse fait foi. Sinon, la recherche du runner ;
 * depuis l'app, un claude.exe trouvé dans le dossier npm (sous AppData) peut n'être que la copie virtuelle.
 */
export function claudeControl(input: ClaudeInput): Control {
  if (input.health !== null) {
    if (input.health.claude.found) return ok('claude', `claude.exe trouvé par le serveur (${input.health.claude.via ?? 'voie inconnue'})`);
    return { id: 'claude', etat: 'ecart', gravite: 'bloquant', constat: 'le serveur ne trouve pas claude.exe', correction: INSTALL_CLAUDE };
  }
  const lookup = input.lookup();
  if (lookup.path === null) {
    return { id: 'claude', etat: 'ecart', gravite: 'bloquant', constat: `claude.exe introuvable (cherché : ${describeRoutes(lookup.tried)})`, correction: INSTALL_CLAUDE };
  }
  if (input.appDesktop && lookup.via === 'npm' && input.virtualCopy) {
    return {
      id: 'claude', etat: 'avertissement', gravite: 'bloquant',
      constat: 'claude.exe vu dans le dossier npm depuis l\'app desktop : c\'est peut-être la copie virtuelle de l\'app, que le serveur ne voit pas',
      correction: { code: 'verifier-claude-hors-app', mode: 'terminal', commande: `Test-Path ${psQuote(lookup.path)}` },
    };
  }
  return ok('claude', `claude.exe trouvé (${lookup.via})`);
}

export interface LoginInput {
  health: HealthReading | null;
  appDesktop: boolean;
  claudeFound: boolean;
  now: number;
}

/** Après son démarrage, le serveur met jusqu'à une minute à sonder le login : avant, l'absence d'alerte ne prouve rien. */
export const LOGIN_PROBE_GRACE_MS = 2 * 60_000;

const LOGIN_FIX: Fix = { code: 'login-claude', mode: 'terminal', commande: 'claude auth login' };

/** Erreurs de santé du login (ids `login` et `claude-lent` de login.ts) en un contrôle. */
function loginFromErrors(errors: readonly { id: string; message: string; level?: string }[]): Control | null {
  const login = errors.find((error) => error.id === 'login');
  if (login) {
    return { id: 'login', etat: login.level === 'warning' ? 'avertissement' : 'ecart', gravite: 'bloquant', constat: cap(login.message), correction: LOGIN_FIX };
  }
  const slow = errors.find((error) => error.id === 'claude-lent');
  if (slow) return { id: 'login', etat: 'avertissement', gravite: 'facultatif', constat: cap(slow.message) };
  return null;
}

/**
 * Login claude.ai dans le monde du serveur (D466, précisé par D471) : seule la réponse de /api/health fait foi. Le
 * diagnostic ne lance jamais `claude auth status` lui-même : toute instance de claude réécrit `~\.claude.json` (lecture
 * seule, D462). Sans serveur, le login est à vérifier, par la session hors de l'app, dans un terminal depuis l'app.
 */
export function loginControl(input: LoginInput): Control {
  if (input.health !== null && input.health.claude.found) {
    const fromErrors = loginFromErrors(input.health.errors);
    if (fromErrors !== null) return fromErrors;
    // Serveur qui date son verdict (#227) : sans verdict, l'absence d'alerte ne prouve rien (claude installé après son
    // démarrage, première sonde en vol) ; avec, le login est vérifié.
    const checkedAt = input.health.claude.loginCheckedAt;
    if (checkedAt === null) {
      return {
        id: 'login', etat: 'avertissement', gravite: 'bloquant', correction: { code: 'relancer-diagnostic', mode: 'info' },
        constat: 'le serveur n\'a pas encore vérifié le login (sonde en cours, ou claude installé après son démarrage) : relancer le diagnostic dans une minute',
      };
    }
    if (checkedAt !== undefined) return ok('login', `login claude.ai vérifié par le serveur (${checkedAt})`);
    const started = input.health.startedAt === null ? Number.NaN : Date.parse(input.health.startedAt);
    if (Number.isNaN(started) || input.now - started < LOGIN_PROBE_GRACE_MS) {
      return {
        id: 'login', etat: 'avertissement', gravite: 'bloquant', correction: { code: 'relancer-diagnostic', mode: 'info' },
        constat: 'serveur démarré il y a moins de deux minutes : sa sonde du login n\'a peut-être pas encore répondu, relancer le diagnostic',
      };
    }
    return ok('login', 'login claude.ai valide (aucune alerte du serveur)');
  }
  if (!input.claudeFound) return { id: 'login', etat: 'ignore', gravite: 'bloquant', constat: 'claude.exe introuvable : login non vérifié' };
  if (input.appDesktop) {
    return {
      id: 'login', etat: 'avertissement', gravite: 'bloquant',
      constat: 'lancé depuis l\'app desktop sans serveur : le login vu d\'ici n\'est pas celui des runs, à vérifier dans un terminal Windows',
      correction: { code: 'verifier-login-hors-app', mode: 'terminal', commande: 'claude auth status' },
    };
  }
  return {
    id: 'login', etat: 'avertissement', gravite: 'bloquant',
    constat: 'serveur muet : login non vérifié par le diagnostic, à lire par claude auth status (ou relancer le diagnostic une fois le serveur démarré)',
    correction: { code: 'verifier-login', mode: 'commande', commande: 'claude auth status' },
  };
}

/** Lit la réponse de /api/health ; null si elle n'a pas la forme attendue. */
export function parseHealth(value: unknown): HealthReading | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const claude = raw.claude as Record<string, unknown> | undefined;
  if (typeof claude !== 'object' || claude === null || typeof claude.found !== 'boolean' || !Array.isArray(raw.errors)) return null;
  const errors = raw.errors
    .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null && typeof (entry as Record<string, unknown>).id === 'string')
    .map((entry) => ({
      id: String(entry.id),
      message: typeof entry.message === 'string' ? entry.message : '',
      ...(typeof entry.level === 'string' && { level: entry.level }),
    }));
  const checked = claude.loginCheckedAt;
  return {
    claude: {
      found: claude.found, via: typeof claude.via === 'string' ? claude.via : null,
      // Donnée relue (ADR-0015) : jamais reprise telle quelle, seulement l'instant normalisé.
      ...('loginCheckedAt' in claude && { loginCheckedAt: typeof checked === 'string' && checked.length <= 40 && /^\d{4}-\d{2}-\d{2}T/.test(checked) && !Number.isNaN(Date.parse(checked)) ? new Date(checked).toISOString() : null }),
    },
    errors,
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : null,
    commit: typeof raw.commit === 'string' && /^[0-9a-f]{40}$/.test(raw.commit) ? raw.commit : null,
    empreinte: typeof raw.empreinte === 'string' && /^[0-9a-f]{16}$/.test(raw.empreinte) ? raw.empreinte : null,
  };
}

export interface DiagnoseDeps {
  root: string;
  appDesktop: boolean;
  virtualClaude: boolean;
  env: NodeJS.ProcessEnv;
  config: LoadedConfig;
  registry: () => Registry;
  consent: () => ConsentRead;
  dashboard: () => 'absent' | 'perime' | 'ok';
  /** Tâches des dossiers lus du Planificateur. */
  tasks: () => Promise<ScheduledTask[]>;
  health: (port: number) => Promise<HealthReading | null>;
  /** HEAD du clone de la racine (#50, D507), comparé au commit servi ; null s'il ne se lit pas. */
  head: () => Promise<string | null>;
  claude: () => ClaudeLookup;
  exists: (file: string) => boolean;
  now: () => number;
}

/** L'étage Node, dans l'ordre où la session corrige : configuration, build, fournisseurs, registre, tâches, serveur, claude. */
export async function diagnose(deps: DiagnoseDeps): Promise<NodeDiagnostic> {
  const port = deps.config.values.port;
  const scheduleFolder = deps.config.values.scheduleFolder;
  const registry = deps.registry();
  const providers = registry.providers ?? [];
  const nodeCli = path.join(deps.root, 'src', 'cli.ts');
  const systemRoot = deps.env.SystemRoot ?? deps.env.windir ?? 'C:\\Windows';

  let tasks: { tasks: ScheduledTask[] } | { error: string };
  try {
    tasks = { tasks: await deps.tasks() };
  } catch (error) {
    tasks = { error: error instanceof Error ? error.message : String(error) };
  }
  const health = await deps.health(port);
  const claude = claudeControl({ health, appDesktop: deps.appDesktop, lookup: deps.claude, virtualCopy: deps.virtualClaude });

  const controles: Control[] = [
    configControl(deps.config),
    buildControl(deps.dashboard(), deps.root),
    ...providerControls(providers, deps.consent(), nodeCli),
    stationValuesControl(registry.errors, registry.actions),
    registryControl(registry),
    tasksControl(tasks, registry.actions, providers, systemRoot, deps.exists),
    serverControl(health, port, scheduleFolder, health === null ? null : await deps.head(), nodeCli, deps.root),
    claude,
    loginControl({ health, appDesktop: deps.appDesktop, claudeFound: claude.etat !== 'ecart', now: deps.now() }),
  ];
  return {
    format: DIAGNOSTIC_FORMAT,
    contexte: {
      port, scheduleFolder,
      fournisseurs: providers.filter((provider) => provider.state === 'charge').map((provider) => ({ nom: provider.name, dossier: provider.dir })),
    },
    controles: uniqueIds(controles),
  };
}

/** Ids uniques dans un résultat : un id déjà vu reçoit `#2`, `#3`… (deux fournisseurs en attente du même nom). */
export function uniqueIds(controls: readonly Control[]): Control[] {
  const seen = new Map<string, number>();
  return controls.map((control) => {
    const count = (seen.get(control.id) ?? 0) + 1;
    seen.set(control.id, count);
    return count === 1 ? control : { ...control, id: `${control.id}#${count}` };
  });
}

/** Vrai si au moins un contrôle est un écart bloquant. */
export function hasBlocking(controls: readonly Control[]): boolean {
  return controls.some((control) => control.etat === 'ecart' && control.gravite === 'bloquant');
}

/** Lignes lisibles, pour `izy-os diagnostic` sans `--json`. */
export function diagnosticLines(result: NodeDiagnostic): string[] {
  return result.controles.map((control) => {
    const fix = control.correction ? ` -> ${control.correction.code}${control.correction.commande ? ` : ${control.correction.commande}` : ''}` : '';
    return `${control.etat.padEnd(13)} ${control.id} : ${control.constat}${fix}`;
  });
}
