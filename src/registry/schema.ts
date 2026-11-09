// Forme des actions du registre (PRD section 6.1, ADR-0001).

export const RUNNERS = ['claude', 'script', 'cloud-trigger'] as const;
export type RunnerKind = (typeof RUNNERS)[number];

export const PARAM_TYPES = ['string', 'path', 'text'] as const;
export type ParamType = (typeof PARAM_TYPES)[number];

export interface ActionParam {
  name: string;
  type: ParamType;
  required: boolean;
  default?: string;
}

/** Emplacement de la déclaration, pour les messages d'erreur et le diagnostic. */
export interface SourceLocation {
  file: string;
  line: number;
}

interface ActionBase {
  id: string;
  label: string;
  provider: string;
  cwd: string;
  params: ActionParam[];
  timeoutMs: number;
  allowedTools: string[];
  outputs: string[];
  model?: string;
  gainMinutes?: number;
  /** Lien d'ouverture de la ressource suivie (http ou https, sans identifiants). */
  url?: string;
  /** Horaire déclaré, texte libre sur une ligne : affiché, jamais interprété. */
  schedule?: string;
  /** Id de l'action cloud-trigger dont cette action lit l'état. */
  stateOf?: string;
  source: SourceLocation;
}

export interface ClaudeAction extends ActionBase {
  runner: 'claude';
  prompt?: string;
  promptFile?: string;
}

/**
 * Instantané d'une suite (ADR-0012) : `resume` = session reprise par `--resume <sid> --fork-session`. Il n'existe que
 * dans l'instantané d'un run, jamais dans un manifeste (le chargeur ignore une clé `resume:`).
 */
export type ClaudeSnapshot = ClaudeAction & { resume?: string };

/** Identifiant de session claude accepté : UUID ou forme proche ; rien qui puisse passer pour une option. */
export const SESSION_ID_PATTERN = /^[0-9a-f-]{8,64}$/;

export interface ScriptAction extends ActionBase {
  runner: 'script';
  command: string;
  args: string[];
}

export interface CloudTriggerAction extends ActionBase {
  runner: 'cloud-trigger';
  triggerId: string;
}

export type Action = ClaudeAction | ScriptAction | CloudTriggerAction;

/** Problème de manifeste. line vaut 0 quand il porte sur le fichier entier. */
export interface RegistryIssue extends SourceLocation {
  field?: string;
  message: string;
}

/** Journal d'exécution hérité d'un fournisseur, lu en lecture seule pendant la transition (R17, ADR-0001). */
export const LEGACY_JOURNAL_FORMATS = ['agentpo-execution-log'] as const;
export type LegacyJournalFormat = (typeof LEGACY_JOURNAL_FORMATS)[number];

export interface LegacyJournal {
  provider: string;
  /** Chemin résolu du journal. */
  file: string;
  format: LegacyJournalFormat;
  /** Nom de routine dans le journal → id d'action du registre. */
  actions: Record<string, string>;
  /** État brut du journal → statut ADR-0005. */
  statuses: Record<string, string>;
  source: SourceLocation;
}

/**
 * Signature d'un fichier lu ou référencé par le registre (ADR-0013), prise par un stat avant la lecture :
 * `ino` voit un remplacement par renommage qui garde le mtime.
 */
export type FileSignature =
  | { state: 'file'; mtimeMs: number; size: number; ino: string }
  | { state: 'absent' }
  | { state: 'error'; code: string };

/** Fichier surveillé : manifeste (racine, inclus), `prompt_file`, `command` d'une action script. */
export interface WatchedFile {
  path: string;
  signature: FileSignature;
}

/** `prompt_file` déclaré par une action, valide ou non (la dérive le compte comme déclaré). */
export interface PromptRef {
  /** Chemin résolu depuis le dossier du manifeste, même introuvable. */
  path: string;
  source: SourceLocation;
  /** Vrai si l'action qui la déclare est chargée (toutes vérifications et contrôle de doublon passés). */
  valid: boolean;
}

/** Bloc `drift` d'actions.yaml racine : consignes d'un dossier qu'aucune action ne déclare (R3). */
export interface DriftConfig {
  /** Dossier résolu depuis le manifeste racine. */
  dir: string;
  glob: string;
  ignore: string[];
  source: SourceLocation;
}

export interface Registry {
  actions: Action[];
  legacyJournals: LegacyJournal[];
  errors: RegistryIssue[];
  warnings: RegistryIssue[];
  /** Fichiers surveillés et leur signature au chargement (absent des registres de test écrits à la main). */
  files?: WatchedFile[];
  /** Heure du chargement (début), pour la règle de l'horloge grossière. */
  statAt?: number;
  promptRefs?: PromptRef[];
  drift?: DriftConfig[];
  /** Nombre d'erreurs de fichier (introuvable, illisible, YAML invalide) : la dérive est alors à confirmer. */
  fileErrors?: number;
  /** Le manifeste racine lui-même est introuvable, illisible, en YAML invalide ou n'est pas un objet. */
  rootBroken?: boolean;
}

export const ID_PATTERN = /^[a-z0-9-]+$/;
export const PARAM_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const PLACEHOLDER_PATTERN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/** Variables fournies par AgenticOS à la substitution : refusées comme noms de paramètres. */
export const RESERVED_PARAMS = ['now'] as const;

/**
 * Flags consommés par `agenticos run` lui-même : refusés comme noms de paramètre (au chargement et par le serveur).
 * `replay-of` et `continue-of` le sont déjà par PARAM_NAME_PATTERN (tiret). Distinct de RESERVED_PARAMS, qui autorise
 * un `{{nom}}` dans une consigne.
 */
export const CLI_FLAG_NAMES = ['detach', 'registry'] as const;
export const MAX_SCHEDULE_LENGTH = 120;
