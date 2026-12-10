// Configuration par utilisateur (ADR-0026) : `%USERPROFILE%\.izy-os\config.yaml`, surchargée par `IZY_OS_CONFIG`.
//
// Ordre de priorité, clé par clé : variable `IZY_OS_*` existante (ou option du CLI) > fichier > défaut. Les défauts
// sont les emplacements d'aujourd'hui, déduits de la racine du code (ADR-0009) : sans fichier, rien ne bouge.
// Un fichier invalide ne lève jamais : une clé invalide est ignorée avec un avertissement, un fichier illisible donne
// tous les défauts avec une erreur. Les messages ne citent jamais un chemin absolu (ils remontent dans /api/health).
//
// Lu une fois par process (CLI, worker, serveur), au premier besoin, puis gardé en mémoire. Sous `node --test`, sans
// `IZY_OS_CONFIG`, le fichier du poste n'est jamais lu : les tests prennent les défauts.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseDocument } from 'yaml';
import { DEFAULT_PORT } from './paths.ts';
import { httpUrlProblem } from './registry/schema.ts';
import { type DefaultModel, isModelChoice } from './runs/model.ts';
import { parseStationConfig, type StationConfig } from './registry/station-values.ts';

/** Racine d'iZy OS, déduite de l'emplacement du code (ce fichier est dans `src/`), jamais du dossier courant. */
export const IZY_OS_ROOT = path.resolve(import.meta.dirname, '..');

export interface UserConfig {
  /** Dossier des runs (ADR-0003). */
  runsDir: string;
  /** Dossier d'état du serveur. */
  stateDir: string;
  /** Registre racine (`actions.yaml`). */
  registry: string;
  /** Répliques d'iZy (ADR-0008). */
  personaFile: string;
  /** Port du dashboard, sur 127.0.0.1 seulement. */
  port: number;
  /** claude.exe à essayer avant la recherche habituelle ; null : recherche habituelle seule. */
  claudePath: string | null;
  /** Manifestes de fournisseurs (.yaml) ajoutés au registre, chemins absolus (#11) ; liste vide : aucun. */
  providers: string[];
  /** Dossiers dont chaque sous-dossier peut porter `.izy-os/actions.yaml` (#11). Défaut : le dossier parent de la racine du code. */
  providerRoots: string[];
  /** Dossiers du Planificateur lus pour R24 (ADR-0018) ; liste vide : aucune lecture. */
  taskFolders: string[];
  /** Dossier où `izy-os schedule` écrit ses tâches (#75, ADR-0051) ; doit figurer dans `taskFolders`. */
  scheduleFolder: string;
  /** Nom de la personne qui répond et autorise, dans les consignes envoyées à claude. */
  operatorName: string;
  /** Âge (jours depuis la fin du run) au-delà duquel transcript et `prepare/` sont compressés (ADR-0028). */
  retentionCompressAfterDays: number;
  /** Âge (jours depuis la fin du run) au-delà duquel transcript et `prepare/` sont supprimés (ADR-0028). */
  retentionDeleteAfterDays: number;
  /** Dossier des sujets (ADR-0029). */
  subjectsDir: string;
  /** Préfixe d'adresse d'un ticket Jira (http ou https) : lien = préfixe + clé ; null : clés affichées en texte. */
  jiraBrowseUrl: string | null;
  /**
   * Journal de débogage de claude (#85) : `--debug-file` vers `claude-debug.log` du dossier du run, et vers
   * `claude-auth-debug.log` du dossier d'état pour la sonde du login. Diagnostic à couper après mesure.
   */
  claudeDebugLog: boolean;
  /**
   * Modèle d'une action claude sans `model:` ni fiche d'agent (#81, ADR-0042) ; `inherit` : aucun `--model`, le modèle
   * de `~\.claude\settings.json` s'applique.
   */
  defaultModel: DefaultModel;
  /** Plafond des départs de déclencheur par jour local (#45, ADR-0050) ; 0 coupe tout départ automatique d'événement. */
  autoRunsPerDay: number;
  /**
   * Page claude.ai de dépôt des runs cloud (#7, ADR-0056) : `https://claude.ai/artifact/<id>`. null : déport cloud coupé,
   * `cloud: true` des manifestes ignoré sans erreur.
   */
  cloudDropPage: string | null;
  /**
   * Chemin du dossier d'état vu depuis la racine du OneDrive (`Documents/…/state`), barres obliques. null : déduit de
   * `stateDir` relatif à `%OneDriveCommercial%` ou `%OneDrive%` (cloudDrivePathOf).
   */
  cloudDrivePath: string | null;
  /** Connecteurs claude.ai par nom (`Notion`, `Microsoft_365`) : identifiant et adresse, pour le corps d'une routine. */
  cloudConnectors: Record<string, CloudConnector>;
  /** Environnement cloud des routines (`env_…`) ; null : celui que claude.ai choisit par défaut. */
  cloudEnvironmentId: string | null;
  /** Identifiant complet de modèle par alias, pour le corps d'une routine (le cloud n'accepte pas l'alias). */
  cloudModelIds: Record<'haiku' | 'sonnet' | 'opus', string>;
  /**
   * Valeurs de poste des fournisseurs (#221, ADR-0065) : fournisseur, puis nom de valeur, vers un chemin. Seule la forme
   * est validée ici ; le type et l'existence se vérifient au chargement du registre, qui connaît la déclaration.
   */
  poste: StationConfig;
  /** Heures entre deux lectures de l'avis de mise à jour (#225, D530) ; 0 coupe l'avis. */
  updateCheckHours: number;
}

/** Connecteur claude.ai attaché à une routine (ADR-0056). */
export interface CloudConnector {
  uuid: string;
  url: string;
}

/** `defaultModel` : un alias du choix au lancement, ou `inherit` (une clé YAML à `null` vaut absente, donc défaut). */
export const DEFAULT_MODEL: DefaultModel = 'sonnet';

export type ConfigKey = keyof UserConfig;

export const CONFIG_KEYS: readonly ConfigKey[] = [
  'runsDir', 'stateDir', 'registry', 'personaFile', 'port', 'claudePath', 'providers', 'providerRoots', 'taskFolders', 'scheduleFolder', 'operatorName',
  'retentionCompressAfterDays', 'retentionDeleteAfterDays', 'subjectsDir', 'jiraBrowseUrl', 'claudeDebugLog',
  'defaultModel', 'autoRunsPerDay', 'cloudDropPage', 'cloudDrivePath', 'cloudConnectors', 'cloudEnvironmentId',
  'cloudModelIds', 'poste', 'updateCheckHours',
];

/** Page de dépôt claude.ai (ADR-0056) : adresse d'un artefact, rien d'autre. */
export const CLOUD_DROP_PAGE_PATTERN = /^https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]{6,64}$/;
/** Heure `HH:MM` sur 24 h. */
export const CLOCK_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
/** Chemin dans le OneDrive : segments sans `..`, sans caractère interdit, séparés par `/`. */
export const DRIVE_PATH_PATTERN = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\/:*?"<>|\r\n\0]{1,120}(?:\/[^\\/:*?"<>|\r\n\0]{1,120}){0,15}$/;
/** Nom d'un connecteur claude.ai tel qu'il apparaît dans `mcp__claude_ai_<Nom>__<outil>`. */
export const CONNECTOR_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ENV_ID_PATTERN = /^env_[A-Za-z0-9]{8,64}$/;
const MODEL_ID_PATTERN = /^claude-[a-z0-9.-]{3,60}$/;
/** Identifiants complets des modèles d'une routine ; la configuration les remplace quand une famille change. */
export const DEFAULT_CLOUD_MODEL_IDS: Readonly<Record<'haiku' | 'sonnet' | 'opus', string>> = {
  haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5',
};
const MAX_CLOUD_CONNECTORS = 16;

/**
 * Chemin du dossier d'état dans le OneDrive (ADR-0056) : `cloudDrivePath`, sinon `stateDir` relatif à la racine du
 * OneDrive professionnel ou personnel. null : dossier d'état hors OneDrive, le cloud ne peut pas lire le paquet.
 */
export function cloudDrivePathOf(values: UserConfig, env: NodeJS.ProcessEnv = process.env): string | null {
  if (values.cloudDrivePath !== null) return values.cloudDrivePath;
  for (const root of [env.OneDriveCommercial, env.OneDrive]) {
    if (!root) continue;
    const relative = path.relative(path.resolve(root), values.stateDir);
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) continue;
    const drive = relative.split(path.sep).join('/');
    if (DRIVE_PATH_PATTERN.test(drive)) return drive;
  }
  return null;
}

/** Dossiers du Planificateur lus sans configuration : celui d'iZy OS seul ; un dossier de fournisseur se configure. */
export const DEFAULT_TASK_FOLDERS: readonly string[] = ['\\izy-os\\'];
/** Dossier où l'OS écrit ses tâches planifiées (#75) : celui d'iZy OS. */
export const DEFAULT_SCHEDULE_FOLDER = '\\izy-os\\';
/** Nom neutre : aucune identité en dur dans une consigne. */
export const DEFAULT_OPERATOR_NAME = 'l\'utilisateur';
export const OPERATOR_NAME_MAX = 60;
export const MAX_TASK_FOLDERS = 8;
/** Plafond de chacune des listes `providers` et `providerRoots` (#11). */
export const MAX_PROVIDER_PATHS = 32;
export const JIRA_BROWSE_URL_MAX = 300;
/** Plafond des départs de déclencheur par jour (ADR-0050) : défaut et borne haute. */
export const DEFAULT_AUTO_RUNS_PER_DAY = 10;
export const AUTO_RUNS_PER_DAY_MAX = 100;
/** Avis de mise à jour (#225, D530) : une lecture par jour par défaut, une par semaine au plus espacée. */
export const DEFAULT_UPDATE_CHECK_HOURS = 24;
export const UPDATE_CHECK_HOURS_MAX = 168;
export const PORT_MIN = 1024;
export const PORT_MAX = 65_535;
/** Rétention des runs (ADR-0028) : défauts et bornes, en jours. */
export const DEFAULT_RETENTION_COMPRESS_DAYS = 7;
export const DEFAULT_RETENTION_DELETE_DAYS = 90;
export const RETENTION_DAYS_MIN = 1;
export const RETENTION_DAYS_MAX = 3650;
/** Au-delà, le fichier n'est pas lu : une configuration tient en quelques lignes. */
export const MAX_CONFIG_BYTES = 64 * 1024;
const MAX_PATH_LENGTH = 1024;
const MAX_UNKNOWN_REPORTED = 10;

/** Dossier du Planificateur : `\`, ou `\Nom\` (sous-dossiers permis), sans caractère interdit (ADR-0018). */
export const TASK_FOLDER_PATTERN = /^\\(?:[^\\/:*?"<>|\r\n\0]{1,100}\\){0,4}$/;
/** Dossier écrit par `izy-os schedule` : au moins un niveau, jamais la racine du Planificateur. */
export const SCHEDULE_FOLDER_PATTERN = /^\\(?:[^\\/:*?"<>|\r\n\0]{1,100}\\){1,4}$/;

/** Pourquoi `scheduleFolder` ne peut pas servir (absent des dossiers lus), ou null. */
export function scheduleFolderProblem(scheduleFolder: string, taskFolders: readonly string[]): string | null {
  return taskFolders.some((folder) => folder.toLowerCase() === scheduleFolder.toLowerCase())
    ? null
    : `scheduleFolder (${scheduleFolder}) ne figure pas dans taskFolders : la planification est indisponible`;
}

/**
 * Défauts : les emplacements d'aujourd'hui (D11, issue #35). `providerRoots` : le dossier parent de la racine du code
 * (D388), sauf si c'est une racine de volume (code dans `C:\iZy OS`) : aucune découverte plutôt que tout `C:\`.
 */
export function defaultConfig(root: string = IZY_OS_ROOT): UserConfig {
  const parent = path.dirname(root);
  return {
    runsDir: path.join(root, 'runs'),
    stateDir: path.join(root, 'state'),
    registry: path.join(root, 'actions.yaml'),
    personaFile: path.join(root, 'persona.yaml'),
    port: DEFAULT_PORT,
    claudePath: null,
    providers: [],
    providerRoots: isVolumeRoot(parent) ? [] : [parent],
    taskFolders: [...DEFAULT_TASK_FOLDERS],
    scheduleFolder: DEFAULT_SCHEDULE_FOLDER,
    operatorName: DEFAULT_OPERATOR_NAME,
    retentionCompressAfterDays: DEFAULT_RETENTION_COMPRESS_DAYS,
    retentionDeleteAfterDays: DEFAULT_RETENTION_DELETE_DAYS,
    subjectsDir: path.join(root, 'sujets'),
    jiraBrowseUrl: null,
    claudeDebugLog: false,
    defaultModel: DEFAULT_MODEL,
    autoRunsPerDay: DEFAULT_AUTO_RUNS_PER_DAY,
    cloudDropPage: null,
    cloudDrivePath: null,
    cloudConnectors: {},
    cloudEnvironmentId: null,
    cloudModelIds: { ...DEFAULT_CLOUD_MODEL_IDS },
    poste: {},
    updateCheckHours: DEFAULT_UPDATE_CHECK_HOURS,
  };
}

export interface ConfigIssue {
  /** `config` (fichier illisible), `config:<clé>` (clé invalide), `config:inconnue:<clé>` (clé inconnue). */
  id: string;
  level: 'error' | 'warning';
  message: string;
}

export interface LoadedConfig {
  values: UserConfig;
  issues: ConfigIssue[];
  /** `absent` : aucun fichier ; `fichier` : fichier lu (même invalide) ; `test` : sous `node --test`, fichier du poste ignoré. */
  source: 'absent' | 'fichier' | 'test';
  /** Fichier visé ; null sous `node --test` sans `IZY_OS_CONFIG`. Jamais exposé par l'API. */
  file: string | null;
  /** Signature `stat` au chargement (`mtime:taille`, `absent`), pour voir une modification après le démarrage. */
  signature: string | null;
  /** Clés prises du fichier. */
  fromFile: ConfigKey[];
  /** Heure du chargement (ISO). */
  at: string;
}

/**
 * Fichier de configuration : `IZY_OS_CONFIG` s'il est défini, sinon `%USERPROFILE%\.izy-os\config.yaml`
 * (`os.homedir()`, pas AppData : virtualisé pour un process lancé depuis l'app desktop MSIX, ADR-0020).
 * null sous `node --test` sans `IZY_OS_CONFIG` : un test ne lit jamais la configuration réelle du poste.
 */
export function configFile(env: NodeJS.ProcessEnv = process.env, home: () => string = homedir): string | null {
  if (env.IZY_OS_CONFIG) return path.resolve(env.IZY_OS_CONFIG);
  if (env.NODE_TEST_CONTEXT) return null;
  return path.join(home(), '.izy-os', 'config.yaml');
}

/** Nom du fichier tel qu'un message peut le citer : jamais le chemin absolu. */
export function configLabel(env: NodeJS.ProcessEnv = process.env): string {
  return env.IZY_OS_CONFIG ? 'IZY_OS_CONFIG' : '%USERPROFILE%\\.izy-os\\config.yaml';
}

/** Commande PowerShell qui ouvre le fichier (champ `fix` de /api/health). */
export function configFix(env: NodeJS.ProcessEnv = process.env): string {
  return env.IZY_OS_CONFIG ? 'notepad $env:IZY_OS_CONFIG' : 'notepad "$env:USERPROFILE\\.izy-os\\config.yaml"';
}

const CONTROL = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

/**
 * Chemin absolu complet : lettre de lecteur ou partage `\\serveur\partage` sous Windows (ni `\dossier` relatif au
 * lecteur courant, ni `C:dossier`, ni chemin de périphérique `\\?\`), sans caractère de contrôle.
 */
export function isFullAbsolutePath(value: string, platform: NodeJS.Platform = process.platform): boolean {
  if (value.length === 0 || value.length > MAX_PATH_LENGTH || CONTROL.test(value)) return false;
  if (platform === 'win32') return /^(?:[A-Za-z]:[\\/]|\\\\[^\\/?.][^\\/]*[\\/][^\\/]+)/.test(value);
  return path.posix.isAbsolute(value);
}

/**
 * Nom d'opérateur valide : une ligne, 1 à 60 caractères, sans contrôle, format ni bidi, et de la forme d'un nom
 * (lettres, marques, apostrophe, espace, point, trait d'union) : il entre dans une consigne envoyée à claude.
 */
export function isOperatorName(value: string): boolean {
  const trimmed = value.trim();
  const length = Array.from(trimmed).length;
  return length > 0 && length <= OPERATOR_NAME_MAX && !CONTROL.test(trimmed) && /^[\p{L}\p{M}'’ .-]+$/u.test(trimmed);
}

/** Chemin de `claude.exe` : lettre de lecteur (ni UNC, ni préfixe d'appareil), fichier nommé `claude.exe`, sans contrôle. */
export function isClaudeExePath(value: string, platform: NodeJS.Platform = process.platform): boolean {
  if (value.length === 0 || value.length > MAX_PATH_LENGTH || CONTROL.test(value) || /[\\/]$/.test(value)) return false;
  if (platform === 'win32') return /^[A-Za-z]:[\\/]/.test(value) && path.win32.basename(value).toLowerCase() === 'claude.exe';
  return path.posix.isAbsolute(value) && path.posix.basename(value).toLowerCase() === 'claude.exe';
}

/** Racine de volume (`C:\`, `\\serveur\partage\`) : refusée pour un dossier que l'outil écrit. */
function isVolumeRoot(resolved: string): boolean {
  return path.parse(resolved).root === resolved;
}

/**
 * « de » + nom, avec élision devant une voyelle ou un h : « d'Arnaud », « de Laurent », « de l'utilisateur ».
 * `apostrophe` garde la typographie de la phrase (droite dans les réponses, courbe dans l'autorisation).
 */
export function ofOperator(name: string, apostrophe = '\''): string {
  return /^[aeiouyhàâäæéèêëîïôöœùûüÿ]/i.test(name) ? `d${apostrophe}${name}` : `de ${name}`;
}

type Check = (value: unknown, platform: NodeJS.Platform) => { ok: true; value: UserConfig[ConfigKey] } | { ok: false; reason: string };

const yamlFile = (value: string) => /\.ya?ml$/i.test(value);

/** Nombre entier de jours dans les bornes de la rétention (ADR-0028). */
const retentionDays: Check = (value) => typeof value === 'number' && Number.isInteger(value) && value >= RETENTION_DAYS_MIN && value <= RETENTION_DAYS_MAX
  ? { ok: true, value } : { ok: false, reason: `nombre entier de jours de ${RETENTION_DAYS_MIN} à ${RETENTION_DAYS_MAX} attendu` };

const CHECKS: Record<ConfigKey, Check> = {
  runsDir: (value, platform) => typeof value === 'string' && isFullAbsolutePath(value, platform) && !isVolumeRoot(path.resolve(value))
    ? { ok: true, value: path.resolve(value) } : { ok: false, reason: 'chemin absolu d\'un dossier attendu, hors racine de volume' },
  stateDir: (value, platform) => typeof value === 'string' && isFullAbsolutePath(value, platform) && !isVolumeRoot(path.resolve(value))
    ? { ok: true, value: path.resolve(value) } : { ok: false, reason: 'chemin absolu d\'un dossier attendu, hors racine de volume' },
  registry: (value, platform) => typeof value === 'string' && isFullAbsolutePath(value, platform) && yamlFile(value)
    ? { ok: true, value: path.resolve(value) } : { ok: false, reason: 'chemin absolu d\'un fichier .yaml attendu' },
  personaFile: (value, platform) => typeof value === 'string' && isFullAbsolutePath(value, platform) && yamlFile(value)
    ? { ok: true, value: path.resolve(value) } : { ok: false, reason: 'chemin absolu d\'un fichier .yaml attendu' },
  port: (value) => typeof value === 'number' && Number.isInteger(value) && value >= PORT_MIN && value <= PORT_MAX
    ? { ok: true, value } : { ok: false, reason: `entier de ${PORT_MIN} à ${PORT_MAX} attendu` },
  // Jamais claude.cmd ni .bat (un batch demande un shell), ni un autre .exe (`cmd.exe` exécuterait la consigne reçue sur
  // l'entrée standard) : le fichier se nomme claude.exe. Lettre de lecteur seule : un UNC bloquerait /api/health hors
  // réseau et enverrait NTLM.
  claudePath: (value, platform) => typeof value === 'string' && isClaudeExePath(value, platform)
    ? { ok: true, value: path.resolve(value) } : { ok: false, reason: 'chemin de claude.exe attendu, avec lettre de lecteur (ni partage réseau, ni autre programme)' },
  providers: (value, platform) => Array.isArray(value) && value.length <= MAX_PROVIDER_PATHS
    && value.every((file) => typeof file === 'string' && isFullAbsolutePath(file, platform) && yamlFile(file))
    ? { ok: true, value: [...new Set((value as string[]).map((file) => path.resolve(file)))] }
    : { ok: false, reason: `liste de ${MAX_PROVIDER_PATHS} chemins absolus de fichiers .yaml au plus attendue` },
  providerRoots: (value, platform) => Array.isArray(value) && value.length <= MAX_PROVIDER_PATHS
    && value.every((dir) => typeof dir === 'string' && isFullAbsolutePath(dir, platform) && !isVolumeRoot(path.resolve(dir)))
    ? { ok: true, value: [...new Set((value as string[]).map((dir) => path.resolve(dir)))] }
    : { ok: false, reason: `liste de ${MAX_PROVIDER_PATHS} chemins absolus de dossiers au plus attendue, hors racine de volume` },
  taskFolders: (value) => Array.isArray(value) && value.length <= MAX_TASK_FOLDERS
    && value.every((folder) => typeof folder === 'string' && TASK_FOLDER_PATTERN.test(folder))
    ? { ok: true, value: [...new Set(value as string[])] }
    : { ok: false, reason: `liste de ${MAX_TASK_FOLDERS} dossiers au plus, de forme \\Nom\\, attendue` },
  scheduleFolder: (value) => typeof value === 'string' && SCHEDULE_FOLDER_PATTERN.test(value)
    ? { ok: true, value } : { ok: false, reason: 'dossier de forme \\Nom\\ attendu (jamais la racine)' },
  operatorName: (value) => typeof value === 'string' && isOperatorName(value)
    ? { ok: true, value: value.trim() } : { ok: false, reason: `nom d'une ligne (lettres, apostrophe, espace, point, trait d'union), ${OPERATOR_NAME_MAX} caractères au plus, attendu` },
  retentionCompressAfterDays: retentionDays,
  retentionDeleteAfterDays: retentionDays,
  subjectsDir: (value, platform) => typeof value === 'string' && isFullAbsolutePath(value, platform) && !isVolumeRoot(path.resolve(value))
    ? { ok: true, value: path.resolve(value) } : { ok: false, reason: 'chemin absolu d\'un dossier attendu, hors racine de volume' },
  jiraBrowseUrl: (value) => {
    if (typeof value !== 'string') return { ok: false, reason: 'adresse http ou https attendue' };
    if (value.length > JIRA_BROWSE_URL_MAX) return { ok: false, reason: `adresse de ${JIRA_BROWSE_URL_MAX} caractères au plus attendue` };
    const problem = httpUrlProblem(value);
    return problem === null ? { ok: true, value } : { ok: false, reason: problem };
  },
  claudeDebugLog: (value) => typeof value === 'boolean' ? { ok: true, value } : { ok: false, reason: 'true ou false attendu' },
  defaultModel: (value) => value === 'inherit' || isModelChoice(value)
    ? { ok: true, value } : { ok: false, reason: 'haiku, sonnet, opus ou inherit attendu' },
  autoRunsPerDay: (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= AUTO_RUNS_PER_DAY_MAX
    ? { ok: true, value } : { ok: false, reason: `entier de 0 à ${AUTO_RUNS_PER_DAY_MAX} attendu` },
  cloudDropPage: (value) => typeof value === 'string' && CLOUD_DROP_PAGE_PATTERN.test(value)
    ? { ok: true, value } : { ok: false, reason: 'adresse https://claude.ai/artifact/<id> attendue' },
  cloudDrivePath: (value) => typeof value === 'string' && DRIVE_PATH_PATTERN.test(value)
    ? { ok: true, value } : { ok: false, reason: 'chemin relatif au OneDrive attendu, segments séparés par /, sans ..' },
  cloudConnectors: (value) => {
    const reason = `table de ${MAX_CLOUD_CONNECTORS} connecteurs au plus, Nom: { uuid, url https } attendue`;
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, reason };
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > MAX_CLOUD_CONNECTORS) return { ok: false, reason };
    const out: Record<string, CloudConnector> = {};
    for (const [name, raw] of entries) {
      if (!CONNECTOR_NAME_PATTERN.test(name) || raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason };
      const { uuid, url, ...rest } = raw as Record<string, unknown>;
      if (Object.keys(rest).length > 0 || typeof uuid !== 'string' || !UUID_PATTERN.test(uuid) || typeof url !== 'string') return { ok: false, reason };
      if (httpUrlProblem(url) !== null || !url.startsWith('https://')) return { ok: false, reason };
      out[name] = { uuid, url };
    }
    return { ok: true, value: out };
  },
  cloudEnvironmentId: (value) => typeof value === 'string' && ENV_ID_PATTERN.test(value)
    ? { ok: true, value } : { ok: false, reason: 'identifiant env_… attendu' },
  cloudModelIds: (value) => {
    const reason = 'table haiku, sonnet, opus vers un identifiant claude-… attendue';
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, reason };
    const out = { ...DEFAULT_CLOUD_MODEL_IDS };
    for (const [alias, id] of Object.entries(value as Record<string, unknown>)) {
      if (!(alias in out) || typeof id !== 'string' || !MODEL_ID_PATTERN.test(id)) return { ok: false, reason };
      out[alias as keyof typeof out] = id;
    }
    return { ok: true, value: out };
  },
  poste: (value) => parseStationConfig(value),
  updateCheckHours: (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= UPDATE_CHECK_HOURS_MAX
    ? { ok: true, value } : { ok: false, reason: `entier de 0 à ${UPDATE_CHECK_HOURS_MAX} attendu` },
};

/** Valide la valeur d'une clé par la règle du chargement (`izy-os config ajouter`, #49). Pure. */
export function checkConfigValue(key: ConfigKey, value: unknown, platform: NodeJS.Platform = process.platform): { ok: true; value: unknown } | { ok: false; reason: string } {
  const checked = CHECKS[key](value, platform);
  return checked.ok ? { ok: true, value: checked.value } : { ok: false, reason: checked.reason };
}

/** Clé inconnue telle qu'un message peut la citer : nom simple et court, sinon rien. */
const shownKey = (key: string) => (/^[A-Za-z0-9_.-]{1,40}$/.test(key) ? key : null);

/** Valide un texte de configuration. Pure ; jamais d'exception. */
export function parseConfig(text: string, options: { root?: string; platform?: NodeJS.Platform } = {}): { values: UserConfig; issues: ConfigIssue[]; fromFile: ConfigKey[] } {
  const values = defaultConfig(options.root);
  const platform = options.platform ?? process.platform;
  const unreadable = (message: string) => ({ values, issues: [{ id: 'config', level: 'error' as const, message }], fromFile: [] });
  let data: unknown;
  try {
    const doc = parseDocument(text, { uniqueKeys: true, prettyErrors: false });
    if (doc.errors.length > 0) {
      const line = doc.errors[0].linePos?.[0]?.line;
      return unreadable(`YAML illisible${line ? ` ligne ${line}` : ''} : valeurs par défaut pour toutes les clés`);
    }
    data = doc.toJS({ maxAliasCount: 20 });
  } catch {
    return unreadable('YAML illisible : valeurs par défaut pour toutes les clés');
  }
  if (data === null || data === undefined) return { values, issues: [], fromFile: [] };
  if (typeof data !== 'object' || Array.isArray(data)) return unreadable('la racine doit être une table de clés : valeurs par défaut pour toutes les clés');

  const issues: ConfigIssue[] = [];
  const fromFile: ConfigKey[] = [];
  const unknown: string[] = [];
  for (const [key, raw] of Object.entries(data as Record<string, unknown>)) {
    if (!(CONFIG_KEYS as readonly string[]).includes(key)) {
      unknown.push(key);
      continue;
    }
    const configKey = key as ConfigKey;
    // null (clé écrite sans valeur) : défaut, comme une clé absente.
    if (raw === null) continue;
    const checked = CHECKS[configKey](raw, platform);
    if (checked.ok) {
      (values as unknown as Record<string, unknown>)[configKey] = checked.value;
      fromFile.push(configKey);
    } else if (configKey === 'autoRunsPerDay') {
      // Garde-fou fermé (ADR-0050) : un plafond écrit mais invalide coupe les départs de déclencheur, il ne rend pas le défaut.
      values.autoRunsPerDay = 0;
      fromFile.push(configKey);
      issues.push({ id: `config:${configKey}`, level: 'warning', message: `${configKey} ignorée (${checked.reason}) : plafond mis à 0, les départs de déclencheur sont coupés` });
    } else {
      issues.push({ id: `config:${configKey}`, level: 'warning', message: `${configKey} ignorée (${checked.reason}) : valeur par défaut` });
    }
  }
  for (const key of unknown.slice(0, MAX_UNKNOWN_REPORTED)) {
    const shown = shownKey(key);
    issues.push({ id: `config:inconnue:${shown ?? unknown.indexOf(key)}`, level: 'warning', message: shown ? `clé inconnue « ${shown} » ignorée` : 'clé inconnue ignorée' });
  }
  if (unknown.length > MAX_UNKNOWN_REPORTED) {
    issues.push({ id: 'config:inconnue:autres', level: 'warning', message: `${unknown.length - MAX_UNKNOWN_REPORTED} autre(s) clé(s) inconnue(s) ignorée(s)` });
  }
  return { values, issues, fromFile };
}

/** Signature `stat` d'un fichier : `mtime:taille`, `absent`, ou le code d'erreur. */
function signatureOf(file: string): string {
  try {
    const stats = statSync(file);
    return `${stats.mtimeMs}:${stats.size}`;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : `erreur:${code ?? '?'}`;
  }
}

export interface LoadOptions {
  /** Fichier à lire ; null : aucun (défauts). Par défaut `configFile(env)`. */
  file?: string | null;
  env?: NodeJS.ProcessEnv;
  root?: string;
  platform?: NodeJS.Platform;
  now?: () => number;
}

/**
 * Charge et valide la configuration. Jamais d'exception : un fichier absent donne les défauts, un fichier illisible aussi.
 * Sous `node --test` (ou sans fichier visé), `providerRoots` non écrite vaut `[]` : un test ne lit jamais les dossiers
 * voisins de la racine du code ni leurs manifestes (#11) ; celui qui veut la découverte passe ses racines. Hors test, le
 * défaut déduit de `defaultConfig` reste.
 */
export function loadConfig(options: LoadOptions = {}): LoadedConfig {
  const env = options.env ?? process.env;
  const loaded = readConfig(options, env);
  if ((loaded.source === 'test' || env.NODE_TEST_CONTEXT) && !loaded.fromFile.includes('providerRoots')) {
    return { ...loaded, values: { ...loaded.values, providerRoots: [] } };
  }
  return loaded;
}

function readConfig(options: LoadOptions, env: NodeJS.ProcessEnv): LoadedConfig {
  const file = options.file === undefined ? configFile(env) : options.file;
  const at = new Date((options.now ?? Date.now)()).toISOString();
  const base = { values: defaultConfig(options.root), issues: [] as ConfigIssue[], fromFile: [] as ConfigKey[], at };
  if (file === null) return { ...base, source: 'test', file: null, signature: null };
  const signature = signatureOf(file);
  if (signature === 'absent') return { ...base, source: 'absent', file, signature };
  let text: string;
  try {
    const size = statSync(file).size;
    if (size > MAX_CONFIG_BYTES) {
      return { ...base, source: 'fichier', file, signature, issues: [{ id: 'config', level: 'error', message: `fichier trop grand (plus de ${MAX_CONFIG_BYTES / 1024} Ko) : valeurs par défaut pour toutes les clés` }] };
    }
    const bytes = readFileSync(file);
    // BOM UTF-16 (Bloc-notes \u00AB Unicode \u00BB) : un YAML lu en UTF-8 serait du bruit ; le dire plut\u00F4t que d'\u00E9chouer en silence.
    if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
      return { ...base, source: 'fichier', file, signature, issues: [{ id: 'config', level: 'error', message: 'fichier en UTF-16, \u00E0 r\u00E9enregistrer en UTF-8 : valeurs par d\u00E9faut pour toutes les cl\u00E9s' }] };
    }
    try {
      // `fatal` : un octet invalide l\u00E8ve ; le BOM UTF-8 est retir\u00E9 par le d\u00E9codeur.
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return { ...base, source: 'fichier', file, signature, issues: [{ id: 'config', level: 'error', message: 'encodage non UTF-8, \u00E0 r\u00E9enregistrer en UTF-8 : valeurs par d\u00E9faut pour toutes les cl\u00E9s' }] };
    }
  } catch (error) {
    // Le code seul : le message système cite le chemin absolu.
    const code = (error as NodeJS.ErrnoException).code ?? 'erreur de lecture';
    return { ...base, source: 'fichier', file, signature, issues: [{ id: 'config', level: 'error', message: `fichier illisible (${code}) : valeurs par défaut pour toutes les clés` }] };
  }
  const parsed = parseConfig(text, { ...(options.root !== undefined && { root: options.root }), ...(options.platform !== undefined && { platform: options.platform }) });
  return { ...parsed, source: 'fichier', file, signature, at };
}

let cached: { key: string; loaded: LoadedConfig } | null = null;

/**
 * Configuration du process, chargée au premier appel puis gardée : un CLI ou un worker vit le temps d'un run, le serveur
 * se redémarre pour prendre une modification (/api/health la signale). Rechargée si `IZY_OS_CONFIG` change (tests).
 */
export function currentConfig(env: NodeJS.ProcessEnv = process.env): LoadedConfig {
  const file = configFile(env);
  const key = file ?? '<test>';
  if (cached?.key !== key) cached = { key, loaded: loadConfig({ env, file }) };
  return cached.loaded;
}

/** Oublie la configuration gardée (tests). */
export function resetConfigCache(): void {
  cached = null;
}

/** Le fichier a-t-il changé (créé, modifié, supprimé) depuis le chargement ? Toujours faux sans fichier visé. */
export function configChanged(loaded: LoadedConfig): boolean {
  if (loaded.file === null || loaded.signature === null) return false;
  return signatureOf(loaded.file) !== loaded.signature;
}

export interface ConfigHealthError {
  id: string;
  message: string;
  fix?: string;
  at: string;
}

/**
 * Erreurs et avertissements de configuration pour /api/health : préfixe `configuration`, fichier nommé par son
 * emplacement symbolique, jamais par son chemin absolu ; `fix` ouvre le fichier dans le Bloc-notes.
 */
export function configHealthErrors(loaded: LoadedConfig, env: NodeJS.ProcessEnv = process.env, now: () => number = Date.now): ConfigHealthError[] {
  const label = configLabel(env);
  const fix = configFix(env);
  const errors: ConfigHealthError[] = loaded.issues.map((issue) => ({
    id: issue.id,
    message: `configuration (${label}) : ${issue.message}. Pour réparer : ${fix}`,
    fix,
    at: loaded.at,
  }));
  // claudePath valide mais absent du disque : la recherche habituelle prend le relais, l'utilisateur doit le savoir.
  const claude = loaded.values.claudePath;
  if (claude !== null && loaded.fromFile.includes('claudePath') && !existsSync(claude)) {
    errors.push({
      id: 'config:claudePath',
      message: `configuration (${label}) : claudePath introuvable sur le disque : recherche habituelle de claude.exe. Pour réparer : ${fix}`,
      fix,
      at: loaded.at,
    });
  }
  if (configChanged(loaded)) {
    errors.push({
      id: 'config:modifiee',
      message: `configuration (${label}) modifiée depuis le démarrage du serveur : redémarrer le serveur pour l'appliquer`,
      at: new Date(now()).toISOString(),
    });
  }
  return errors;
}

/** Lignes d'avertissement pour la console (CLI, serveur au démarrage). */
export function configConsoleLines(loaded: LoadedConfig, env: NodeJS.ProcessEnv = process.env): string[] {
  const label = configLabel(env);
  return loaded.issues.map((issue) => `configuration (${label}) : ${issue.message}`);
}
