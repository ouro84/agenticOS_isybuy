// Forme des actions du registre (PRD section 6.1, ADR-0001).

import { SUBJECT_ID_PATTERN } from '../contract/ids.ts';
import type { ProviderStatus } from '../contract/providers.ts';
import type { CorrectionsRule } from '../quality/corrections.ts';
import type { Frequency } from '../schedule/models.ts';

export const RUNNERS = ['claude', 'script', 'cloud-trigger'] as const;
export type RunnerKind = (typeof RUNNERS)[number];

/**
 * `questions` (ADR-0031) : les questions d'un autre run, composées par le CLI et reçues par « Envoyer à… » seulement ;
 * jamais saisies ni données en ligne de commande. Une action qui le déclare est une cible compatible.
 */
export const PARAM_TYPES = ['string', 'path', 'text', 'questions'] as const;
export type ParamType = (typeof PARAM_TYPES)[number];

/**
 * Sources que le sujet choisi dans le lanceur peut fournir à un paramètre (`from_subject`, #119). Une seule aujourd'hui :
 * `jira` = la première clé Jira du sujet qui respecte le `pattern` du paramètre.
 */
export const PARAM_SUBJECT_SOURCES = ['jira'] as const;
export type ParamSubjectSource = (typeof PARAM_SUBJECT_SOURCES)[number];

export interface ActionParam {
  name: string;
  type: ParamType;
  required: boolean;
  default?: string;
  /** Motif d'une valeur (types string et text) : source d'expression régulière, appliquée à la valeur entière. */
  pattern?: string;
  /** Valeur que le lanceur propose depuis le sujet choisi (types string et text) ; l'étape de parcours du sujet passe avant. */
  fromSubject?: ParamSubjectSource;
}

/** Le paramètre `questions` d'une action (le chargeur en accepte un seul), ou null : l'action n'est pas une cible d'envoi. */
export function questionsParamOf(action: Action): ActionParam | null {
  return action.params.find((param) => param?.type === 'questions') ?? null;
}

/** Longueur maximale d'un `pattern` de paramètre. */
export const MAX_PARAM_PATTERN_LENGTH = 200;

/** Expression d'un `pattern` : la valeur entière doit correspondre. Lève une SyntaxError si la source est invalide. */
export function paramPatternRegExp(pattern: string): RegExp {
  // Compilé seul d'abord : « [0-9]+)|(?:.* » deviendrait sinon l'alternative ^(?:[0-9]+)|(?:.*)$, qui accepte presque tout.
  new RegExp(pattern, 'u');
  return new RegExp('^(?:' + pattern + ')$', 'u');
}

/**
 * Chemin d'appareil Windows : préfixe \\?\ ou \\.\ (ou ses formes en barres obliques //?/ et //./). Refusé pour les
 * dossiers en plus : \\?\UNC\localhost\C$ désigne un disque entier sans que le contrôle de racine de volume le voie.
 */
export const DEVICE_PATH_PATTERN = /^[\\/]{2}[?.][\\/]/;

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
  /** Globs des fichiers produits, relatifs au `cwd` (R14). */
  outputs: string[];
  /**
   * Globs d'`outputs` ouverts par une valeur de poste (`{{poste.nom}}/glob`, #250, ADR-0065) : `root` absolu résolu par le
   * registre, `glob` relatif à lui, sans `..` ni lettre de lecteur. Toujours présent (`[]` sans référence). Vient du seul
   * registre courant : un instantané d'action relu d'un meta.json n'en fournit jamais (ADR-0015), la garde d'ouverture
   * relit le registre.
   */
  outputRoots: OutputRoot[];
  model?: string;
  gainMinutes?: number;
  /** Lien d'ouverture de la ressource suivie (http ou https, sans identifiants). */
  url?: string;
  /** Horaire déclaré, texte libre sur une ligne : affiché, jamais interprété. */
  schedule?: string;
  /** Texte brut d'une à deux phrases, 240 caractères au plus, sur une ligne : affiché, jamais interprété ni passé à claude (ADR-0034). */
  description?: string;
  /**
   * Infobulle d'action (ADR-0040) : texte du fournisseur pour Départ, Déroulé, Arrivée, chacun sur une ligne de 240 points
   * de code au plus. Affiché en tête de sa partie, avant ce que l'OS déduit du manifeste ; jamais interprété ni passé à claude.
   * Absent sans `details` valide (au moins une clé).
   */
  details?: ActionDetails;
  /** Id de l'action cloud-trigger dont cette action lit l'état. */
  stateOf?: string;
  /** Nom d'un paramètre string de l'action : sa valeur (date AAAA-MM-JJ) est l'échéance de l'item d'« À décider » (#47, D323). */
  echeance?: string;
  /**
   * Ce que le fournisseur suggère (ADR-0064) : cadence de la tâche, niveau et accords d'autonomie. Jamais appliqué seul :
   * `izy-os suggestions` le présente, `izy-os schedule` et `izy-os autonomie` écrivent. Hors instantané d'un run.
   */
  suggestion?: ActionSuggestion;
  /**
   * Entrées retirées faute de valeur de poste facultative réglée (#231, ADR-0065, D476, D479) : une ligne par valeur, ses
   * entrées d'`add_dirs` et ses règles d'`allowedTools` telles qu'écrites. Absent si rien n'est tombé. Affiché sur la
   * fiche de l'action ; hors instantané d'un run.
   */
  stationOmitted?: StationOmitted[];
  source: SourceLocation;
}

/** Racine déclarée d'un glob d'`outputs` (#250) : dossier absolu et glob relatif à lui. */
export interface OutputRoot {
  root: string;
  glob: string;
}

/** Valeur de poste facultative non réglée et ce qu'elle a fait tomber d'une action (#231). */
export interface StationOmitted {
  name: string;
  description?: string;
  addDirs: string[];
  allowedTools: string[];
}

/** Cadence suggérée (ADR-0064) : un modèle d'ADR-0051 sous sa forme canonique, ses paramètres permis (D283), une condition. */
export interface SuggestedCadence {
  frequency: Frequency;
  /** Valeurs à écrire dans la tâche, dans l'ordre du manifeste ; une valeur égale au défaut n'y figure pas. */
  params: Record<string, string>;
  /** `cloud` : sans objet tant qu'aucune action `cloud: true` n'est au registre. */
  si?: 'cloud';
}

/** Autonomie suggérée (ADR-0064) : action claude seulement ; au moins l'un des deux champs. */
export interface SuggestedAutonomy {
  niveau?: 'demander' | 'apres-5' | 'automatique';
  /** Outils des `proposable_tools` de l'action, sans doublon. */
  accords: string[];
}

export interface ActionSuggestion {
  cadence?: SuggestedCadence;
  autonomie?: SuggestedAutonomy;
}

/** Rôles qu'une action peut fournir à l'OS (ADR-0030, clé de manifeste `fournit`) : liste fermée. */
export const PROVIDES_KINDS = ['todo', 'proposition-notion', 'recette', 'pieces', 'brouillon', 'agenda', 'attentes', 'depots', 'releves'] as const;
export type ProvidesKind = (typeof PROVIDES_KINDS)[number];

export interface ClaudeAction extends ActionBase {
  runner: 'claude';
  /** Rôle fourni (`fournit`) : `todo` = la to-do Notion (ADR-0030) ; `proposition-notion` = proposition de création d'une page Notion pour un sujet local (#38 : paramètres `titre` et `jira`) ; `recette` = la recette PO, lancée par Arnaud depuis le catalogue (#41, ADR-0038) : aucune contrainte de paramètres, le serveur ne la lance jamais ; `brouillon` = un brouillon à relire, lancé le plus souvent par une sonde (#46, ADR-0052) : « À décider » le garde jusqu'à « Relu » ou « Classer » ; `agenda` = l'agenda du jour et du prochain jour ouvré, `attentes` = ce qui attend une réponse hors d'iZy OS (#48, ADR-0055) : lancées sans paramètre par le serveur, comme la to-do. Absent pour presque toutes les actions. */
  provides?: ProvidesKind;
  prompt?: string;
  promptFile?: string;
  /**
   * Mode skill : exactement un de `prompt`, `promptFile`, `skill`, `skillFile` dans un manifeste. `skill` = nom d'un
   * skill connu du CLI claude (consigne `/nom arguments`) ; `skillFile` = SKILL.md d'un skill qu'il ne connaît pas
   * (chemin résolu). Dans un instantané, l'un ou l'autre marque le mode : préambule en prompt système, pas sur stdin.
   */
  skill?: string;
  skillFile?: string;
  /** Gabarit des arguments du skill ({{nom}} substitués au lancement). */
  skillArgs?: string;
  /**
   * Dossiers autorisés en plus (`--add-dir`). Registre : chemin résolu ou `{{param}}` (paramètre de type path).
   * Instantané : chemins absolus vérifiés au lancement.
   */
  addDirs?: string[];
  /**
   * Outils MCP que l'agent peut proposer en fin de run (verdict A_VALIDER, ADR-0015) : noms complets, sans joker.
   * Registre : validés au chargement ; instantané : revalidés par le runner. Vide ou absent : aucune proposition.
   */
  proposableTools?: string[];
  /**
   * Étape de préparation (ADR-0019) : script du fournisseur lancé par le worker avant claude, dans `runs/<id>/prepare/`.
   * Interdite avec `skill` (la commande `/skill` doit rester seule en tête du message).
   */
  prepare?: PrepareStep;
  /**
   * Serveurs MCP (ADR-0020). Absent ou `none` : `--strict-mcp-config` et connecteurs claude.ai coupés, aucun serveur.
   * `claudeai` : les connecteurs claude.ai et les serveurs des réglages, chargés comme dans une session ; les
   * `allowedTools` nomment les outils de lecture un par un. Liste fermée : MCP_MODES.
   */
  mcp?: McpMode;
  /**
   * Hooks (ADR-0058). Absent ou `none` : `--settings {"disableAllHooks":true}`, aucun hook du profil, des plugins ni du
   * projet. `keep` : les hooks chargés comme dans une session. Liste fermée : HOOK_MODES.
   */
  hooks?: HookMode;
  /** Sources de réglages chargées par claude (`--setting-sources`), dans l'ordre déclaré. Liste fermée : SETTING_SOURCES. */
  settingSources?: SettingSource[];
  /**
   * Fiche d'agent du fournisseur (ADR-0021) : `--agent <nom>`, nom d'une fiche de `<cwd>/.claude/agents/`. La fiche
   * plafonne les outils et fixe le modèle, sauf `model` déclaré. Motif : AGENT_PATTERN.
   */
  agent?: string;
  /**
   * Contexte du sujet (ADR-0044, clé de manifeste `contexte_sujet`) : le run rattaché à un sujet reçoit ses pièces jointes
   * (dossier `--add-dir` et bloc de texte, calculés par le worker). Absent = faux. Registre : booléen validé au chargement ;
   * instantané : posé depuis le registre à chaque lancement, jamais repris d'un meta.json. Interdit avec `skill`.
   */
  subjectContext?: boolean;
  /**
   * Sujets actifs (ADR-0053, clé de manifeste `contexte_sujets: actifs`) : l'OS ajoute en fin de consigne la liste des
   * sujets actifs (ou le seul sujet du run), en données. Absent = faux. Instantané : posé depuis le registre à chaque
   * lancement, rejeu et suite, jamais repris d'un meta.json.
   */
  activeSubjectsContext?: boolean;
  /**
   * Sujets en suivi (ADR-0057, clé de manifeste `contexte_sujets: suivis`) : comme `actifs` (activeSubjectsContext est alors
   * aussi vrai), suivi de l'état des suivis ouverts de chaque sujet. Absent = faux. Instantané : posé depuis le registre.
   */
  followupSubjectsContext?: boolean;
  /**
   * Corrections réinjectées (ADR-0046, clé de manifeste `corrections`) : règle de sélection des décisions des runs
   * précédents de l'action. Instantané : posé depuis le registre au lancement et au rejeu, retiré des suites. Le fichier
   * est écrit par `izy-os run`, la ligne et le `--add-dir` ajoutés par le worker.
   */
  corrections?: CorrectionsRule;
  /**
   * Sonde d'événements (#46, ADR-0052, clé de manifeste `declenche`) : table des événements que le bloc `evenements` du
   * compte rendu peut déclencher, une action cible par type. Instantané : posé depuis le registre au lancement, jamais
   * repris d'un meta.json ni d'une suite. Absent pour presque toutes les actions.
   */
  declenche?: TriggerRule[];
  /**
   * Déport cloud (#7, ADR-0056, clé de manifeste `cloud`) : le fournisseur permet à l'action de tourner sur claude.ai,
   * poste éteint ; le chargeur vérifie l'éligibilité (src/cloud/eligibility.ts). Sans `cloudDropPage` en configuration,
   * sans effet. Instantané : jamais repris d'un meta.json.
   */
  cloud?: true;
}

/** Ligne de la table `declenche` d'une sonde : événement de type `evenement` lance `action` avec ces `params` (gabarits). */
export interface TriggerRule {
  evenement: string;
  action: string;
  params?: Record<string, string>;
}

/** Lignes de `declenche` au plus (ADR-0052). */
export const MAX_TRIGGER_RULES = 20;
/** Motif d'un type d'événement (`evenement`) : celui du bloc `evenements` (src/runs/events.ts). */
export const TRIGGER_EVENT_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Motif de la source d'un départ de déclencheur (ADR-0050) : l'id d'une sonde qui déclare `declenche` doit le respecter. */
export const TRIGGER_SOURCE_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Seuls jetons d'un gabarit de `declenche.params`. */
export const TRIGGER_TOKENS = ['ref', 'cible'] as const;
/** Longueur maximale d'un gabarit de paramètre de déclenchement. */
export const MAX_TRIGGER_TEMPLATE_LENGTH = 500;

/** Ce qui interdit un gabarit de `declenche.params`, ou null : texte sur une ligne, seuls jetons {{ref}} et {{cible}}. */
export function triggerTemplateProblem(template: unknown): string | null {
  if (typeof template !== 'string') return 'texte attendu';
  if (template.length > MAX_TRIGGER_TEMPLATE_LENGTH) return `${template.length} caractères, ${MAX_TRIGGER_TEMPLATE_LENGTH} au plus`;
  if (CONTROL_OR_SEPARATOR.test(template)) return 'texte sur une ligne attendu (ni saut de ligne, ni caractère de contrôle)';
  const rest = template.replace(PLACEHOLDER_PATTERN, (whole, name: string) => ((TRIGGER_TOKENS as readonly string[]).includes(name) ? '' : whole));
  if (rest.includes('{{') || rest.includes('}}')) return `seuls jetons permis : ${TRIGGER_TOKENS.map((token) => `{{${token}}}`).join(' et ')}`;
  return null;
}

/** Nom d'une fiche d'agent : minuscules, chiffres, tirets ; jamais de `-` en tête (ce serait une option de claude). */
export const AGENT_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Outils qui lancent un sous-agent : un sous-agent ne garde pas le plafond de la fiche (ADR-0021). */
export const SUBAGENT_TOOLS = ['Agent', 'Task'] as const;
/**
 * Outils interdits à une sonde (action qui déclare `declenche`) sauf si elle les déclare elle-même (ADR-0054, complément
 * de D322) : exécution, écriture, Web et sous-agents. Passés en `--disallowedTools`, qui l'emporte sur les règles `allow`
 * héritées des réglages du poste et du projet.
 */
export const PROBE_FORBIDDEN_TOOLS = ['Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Agent', 'Task'] as const;
/**
 * Rôles de lecture sans personne devant (#48, ADR-0055) : l'OS les lance seul (démarrage, ouverture de l'écran) et ils
 * lisent du texte externe (invitations, commentaires Jira ; dépôts et passages des routines cloud, ADR-0056). Même bornage qu'une sonde : `PROBE_FORBIDDEN_TOOLS` en
 * `--disallowedTools`, jamais de `proposable_tools`.
 */
export const UNATTENDED_READ_ROLES = ['agenda', 'attentes', 'depots', 'releves'] as const;

/**
 * Étape de préparation d'une action claude (ADR-0019). Registre et instantané ont la même forme : chemins résolus,
 * `{{prepare_dir}}` gardé tel quel dans `args` (le worker le remplace par le dossier qu'il crée).
 */
export interface PrepareStep {
  /** Script du fournisseur (.ps1 ou .exe), chemin résolu ; lancé comme la `command` du runner script. */
  command: string;
  /** Arguments littéraux ; seul jeton permis : `{{prepare_dir}}`. */
  args: string[];
  /** Texte du fournisseur placé en tête de la consigne, lu au lancement (comme un `prompt_file`). */
  preambleFile?: string;
  timeoutMs: number;
  /** Codes de sortie qui valent succès ; [0] par défaut. */
  successCodes: number[];
  /** Fichier que le script doit avoir écrit dans le dossier préparé (nom relatif) ; sinon, le dossier ne doit pas être vide. */
  expect?: string;
}

/** Seul jeton des arguments de préparation. */
export const PREPARE_DIR_TOKEN = '{{prepare_dir}}';
/** Délai de préparation par défaut, et délai maximal accepté. */
export const PREPARE_DEFAULT_TIMEOUT_MS = 10 * 60_000;
export const PREPARE_MAX_TIMEOUT_MS = 60 * 60_000;
/** Bornes d'une étape de préparation : nombre d'arguments, longueur d'un argument, nombre de codes de succès. */
export const PREPARE_MAX_ARGS = 50;
export const PREPARE_MAX_ARG_LENGTH = 1000;
export const PREPARE_MAX_SUCCESS_CODES = 20;

/** Caractère de contrôle (C0, DEL, C1) ou séparateur de ligne. */
const CONTROL_OR_SEPARATOR = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** Contr\u00f4les, caract\u00e8res de format (invisibles, bidirectionnels, \u00e9tiquettes) et s\u00e9parateurs de ligne ou de paragraphe : refus\u00e9s dans une URL (revue de #77). */
const URL_FORMAT_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * Caractères de direction du texte (U+061C, U+200E, U+200F, U+202A à U+202E, U+2066 à U+2069) : ils pourraient inverser
 * l'affichage voisin d'un texte du manifeste. Construits par code de point, pour que le fichier reste lisible et en ASCII.
 */
const TEXT_DIRECTION = new RegExp(
  `[${String.fromCodePoint(0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069)}]`,
);

/** Longueur maximale d'une `description` d'action, en points de code (ADR-0034). */
export const MAX_DESCRIPTION_LENGTH = 240;

/**
 * Ce qui interdit une description d'action, ou null : texte (ni nombre, ni liste, ni objet), non vide une fois les bords
 * retirés, 240 points de code au plus, sur une ligne, sans caractère de contrôle ni de direction du texte. « Une phrase, deux au plus » est une
 * consigne de rédaction, pas un contrôle.
 */
export function descriptionProblem(value: unknown): string | null {
  if (typeof value !== 'string') return 'texte sur une ligne attendu';
  const text = value.trim();
  if (text === '') return 'texte non vide attendu';
  if (CONTROL_OR_SEPARATOR.test(text)) return 'texte sur une ligne attendu (ni saut de ligne, ni caractère de contrôle)';
  if (TEXT_DIRECTION.test(text)) return 'caractère de direction du texte refusé';
  const count = Array.from(text).length;
  if (count > MAX_DESCRIPTION_LENGTH) return `${count} caractères, ${MAX_DESCRIPTION_LENGTH} au plus`;
  return null;
}

/** Clés de `details` (ADR-0040), dans l'ordre d'affichage : ce qu'on donne, ce que fait l'action, ce qu'elle produit. */
export const DETAILS_KEYS = ['depart', 'deroule', 'arrivee'] as const;
export type DetailsKey = (typeof DETAILS_KEYS)[number];
/** Texte libre du fournisseur par partie de l'infobulle ; au moins une clé quand l'objet existe. */
export type ActionDetails = Partial<Record<DetailsKey, string>>;

/** Ce qui interdit un argument de préparation, ou null : texte borné, sans contrôle, `{{prepare_dir}}` seul jeton. */
export function prepareArgProblem(arg: unknown): string | null {
  if (typeof arg !== 'string') return 'argument non texte';
  if (arg.length > PREPARE_MAX_ARG_LENGTH) return `argument de ${arg.length} caractères, ${PREPARE_MAX_ARG_LENGTH} au plus`;
  if (CONTROL_OR_SEPARATOR.test(arg)) return 'caractère de contrôle ou saut de ligne refusé';
  const rest = arg.split(PREPARE_DIR_TOKEN).join('');
  if (rest.includes('{{') || rest.includes('}}')) return `seul jeton permis : ${PREPARE_DIR_TOKEN}`;
  return null;
}

/** Ce qui interdit un nom de fichier attendu (`prepare.expect`), ou null : relatif, sans `..`, sans lecteur ni contrôle. */
export function prepareExpectProblem(name: unknown): string | null {
  if (typeof name !== 'string' || name.trim() === '' || name !== name.trim()) return 'nom de fichier non vide attendu, sans espace autour';
  if (name.length > 200 || CONTROL_OR_SEPARATOR.test(name)) return 'nom trop long ou caractère de contrôle';
  if (/^[\\/]/.test(name) || /^[a-zA-Z]:/.test(name) || name.split(/[\\/]/).some((part) => part === '..' || part === '')) {
    return 'chemin relatif au dossier préparé attendu (ni absolu, ni lecteur, ni ..)';
  }
  return null;
}

export const MCP_MODES = ['none', 'claudeai'] as const;
export type McpMode = (typeof MCP_MODES)[number];
export const HOOK_MODES = ['none', 'keep'] as const;
export type HookMode = (typeof HOOK_MODES)[number];
export const SETTING_SOURCES = ['user', 'project', 'local'] as const;
export type SettingSource = (typeof SETTING_SOURCES)[number];

/** Nombre maximal d'entrées de `proposable_tools`. */
export const MAX_PROPOSABLE_TOOLS = 20;

/** Nom de skill accepté : `product-spec`, ou `plugin:skill` ; rien qui puisse passer pour une option ou un chemin. */
export const SKILL_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]*(:[a-z0-9][a-z0-9_-]*)?$/;

/** Une action claude en mode skill (manifeste ou instantané). */
export function isSkillMode(action: Pick<ClaudeAction, 'skill' | 'skillFile'>): boolean {
  return action.skill !== undefined || action.skillFile !== undefined;
}

/**
 * Instantané d'une suite (ADR-0012) : `resume` = session reprise par `--resume <sid> --fork-session`. Il n'existe que
 * dans l'instantané d'un run, jamais dans un manifeste (le chargeur ignore une clé `resume:`).
 */
/**
 * `chief` (ADR-0023, ADR-0024) : suite issue de « Autoriser et continuer », lancée sous l'agent neutre `general-purpose`
 * au lieu de la fiche ; posé par le CLI, jamais repris d'un meta.json. Le runner y interdit alors Agent et Task, sauf déclarés.
 */
export type ClaudeSnapshot = ClaudeAction & { resume?: string; chief?: true };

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
  /** `poste` : valeur de poste pas encore en place (requise non réglée, chemin introuvable, ADR-0065), portée par le champ où elle est citée (#227). */
  kind?: 'poste';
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
  /** Parcours des fournisseurs (ADR-0029) ; toujours présent après loadRegistry, éventuellement vide. */
  journeys?: Journey[];
  /** Fournisseurs fédérés et leur état (#11) ; présent seulement quand le chargement reçoit une fédération. */
  providers?: ProviderStatus[];
  /** Racines de découverte lues et leur mtime avant lecture (#11) : un dossier nouveau relit le registre. */
  providerRoots?: { path: string; mtimeMs: number | null }[];
}

/** Id de sujet, de parcours ou d'étape (ADR-0029) : minuscules, chiffres, tirets, 64 au plus, jamais `-` en tête. Défini dans le contrat (ADR-0060). */
export { SUBJECT_ID_PATTERN };
/** Seuls jetons d'un modèle de `params` d'étape. */
export const SUBJECT_TOKEN_PATTERN = /\{\{\s*sujet\.(titre|jira)\s*\}\}/g;

export interface JourneyStep {
  id: string;
  label: string;
  /** Action lançable résolue au registre ; absente : jalon. */
  action?: string;
  /** Action déclarée mais introuvable ou cloud-trigger : l'étape est un jalon (avertissement au chargement). */
  declaredAction?: string;
  /** Prédécesseurs calculés (ADR-0029). */
  after: string[];
  /** Modèles de préremplissage par nom de paramètre de l'action ; {} pour un jalon. */
  params: Record<string, string>;
  source: SourceLocation;
}

export interface Journey {
  id: string;
  label: string;
  provider: string;
  steps: JourneyStep[];
  source: SourceLocation;
}

/** Ce qui interdit une URL affichée et ouverte par le dashboard, ou null : http(s), sans identifiants, 2 000 caractères au plus. */
export function httpUrlProblem(value: string): string | null {
  if (value.length > 2000) return 'URL de 2 000 caractères au plus attendue';
  if (CONTROL_OR_SEPARATOR.test(value) || URL_FORMAT_CHARS.test(value) || /\s/.test(value)) return 'URL sans espace ni caractère de contrôle attendue';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'URL http ou https attendue';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'URL http ou https attendue';
  if (url.username !== '' || url.password !== '') return 'URL sans identifiants attendue';
  return null;
}

export const ID_PATTERN = /^[a-z0-9-]+$/;
export const PARAM_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const PLACEHOLDER_PATTERN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/** Variables fournies par iZy OS à la substitution : refusées comme noms de paramètres. */
export const RESERVED_PARAMS = ['now'] as const;

/**
 * Flags consommés par `izy-os run` lui-même : refusés comme noms de paramètre (au chargement et par le serveur).
 * `replay-of`, `continue-of` et `questions-from` le sont déjà par PARAM_NAME_PATTERN (tiret). `expect` (empreinte des
 * propositions ou des questions, ADR-0015 et ADR-0031) l'est depuis #30, `modele` (choix du modèle, ADR-0042) depuis
 * #81, `declencheur` et `evenement` (départ d'un déclencheur d'événement, ADR-0050) depuis #45. Distinct de RESERVED_PARAMS, qui autorise un `{{nom}}` dans une consigne.
 */
export const CLI_FLAG_NAMES = ['detach', 'registry', 'sujet', 'expect', 'modele', 'piece', 'declencheur', 'evenement'] as const;
export const MAX_SCHEDULE_LENGTH = 120;
