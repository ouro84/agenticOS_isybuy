# #36 — Notion de sujet : plan

**But :** un run sait à quel sujet il sert ; un sujet suit un parcours déclaré par son fournisseur ; Arnaud ouvre la page d'un sujet, voit ses liens, ses étapes et ses runs, et lance l'étape suivante avec les paramètres préremplis.

**Spec :** issue #36, décisions D5 à D13 du grilling du 24 novembre 2026, **ADR-0029** (`docs/adr/0029-sujets-et-parcours.md`, à lire avant tout lot).

**Branche :** `feat/36-sujets`, worktree `C:\dev\agenticos-m7`.

## Contraintes

- M5 en observation : un run **sans sujet** garde exactement son comportement et la forme de son `meta.json` (`run`, `continue`, worker, serveur). `subjectId` n'est écrit que s'il y a un sujet ; `schemaVersion` reste 1.
- Rien en dur (ADR-0026) : `subjectsDir` et `jiraBrowseUrl` passent par `src/config.ts` et `config.example.yaml`.
- `sujet.yaml` : écrit par `agenticos sujet new` à la création, à la main ensuite. Le serveur ne l'écrit jamais en #36.
- `sujet.yaml` et `meta.json` sont des données non fiables (ADR-0015) : tout est revalidé à la lecture ; rien de ce qu'ils contiennent n'entre dans une ligne de commande de claude.
- Identifiants de code en anglais, messages et docs en français. Le concept « parcours » s'écrit `Journey` dans le code, « sujet » `Subject`.
- Tests qui lancent un run : `AGENTICOS_CONFIG` vers un fichier temporaire, `AGENTICOS_RUNS_DIR` et `AGENTICOS_SUBJECTS_DIR` vers des dossiers temporaires (CLAUDE.md, pièges).
- CI locale (`npm run ci`) verte avant push, une seule PR pour les lots A, B et D.

## 1. Schémas

### `sujet.yaml` (`<subjectsDir>/<id>/sujet.yaml`)

```yaml
# Sujet iZy OS (ADR-0029). Modifiable à la main ; l'identifiant est le nom du dossier.
titre: Facturation électronique, lot 2
parcours: produit
notion: https://www.notion.so/isybuy/Facturation-lot-2-0123456789abcdef
jira: [IDT-1234, IDT-1240]
documents:
  - { titre: Cadrage, url: https://www.notion.so/isybuy/Cadrage-abcdef }
statut: actif
createdAt: 2026-11-24T10:12:00.000Z
```

Écrit par le CLI avec ce commentaire de tête, `notion: ''` pour un sujet local, `jira: []` et `documents: []` si vides (le fichier reste lisible et complétable à la main).

| Champ | Règle | Faute |
|---|---|---|
| `titre` | texte, une ligne, 1 à 120 caractères après `trim`, sans caractère de contrôle | **illisible** |
| `parcours` | motif `SUBJECT_ID_PATTERN` (forme d'un id de parcours) ; parcours inconnu du registre : avertissement à la lecture (refus seulement à la création) | **illisible** |
| `statut` | `actif` ou `clos` | **illisible** |
| `notion` | absent, `null` ou `''` → null ; sinon URL http(s) sans identifiants, 2 000 caractères au plus | ignoré, avertissement |
| `jira` | liste (absente → `[]`) de 20 clés au plus, motif `JIRA_KEY_PATTERN` ; doublon retiré | clé fautive ignorée, avertissement ; liste non liste → `[]`, avertissement |
| `documents` | liste de 50 au plus, chaque élément `{ titre?, url }` (`titre` une ligne de 120 au plus, `url` comme `notion`) | élément fautif ignoré, avertissement |
| `createdAt` | date ISO lisible par `Date.parse` | null, avertissement |
| autre clé | — | ignorée, avertissement |

Lecture : 64 Ko au plus, UTF-8 (BOM UTF-8 accepté ; BOM UTF-16 ou octets invalides → illisible, « réenregistrer en UTF-8 »), `parseDocument(text, { uniqueKeys: true })`, `toJS({ maxAliasCount: 20 })`, racine table. Dossier du sujet ou `sujet.yaml` en lien symbolique ou jonction (`lstat`) → illisible (« lien refusé »). Un message ne cite jamais un chemin absolu.

### Bloc `parcours` d'un manifeste

```yaml
parcours:
  - id: produit
    label: Sujet produit
    etapes:
      - { id: discovery, label: Discovery }                       # jalon, entrée du parcours
      - id: spec
        label: Spécification
        action: product-spec
        apres: [discovery, refinement]                            # complet : remplace le prédécesseur implicite ; retour = révision
        params: { besoin: "Spécifier le sujet « {{sujet.titre}} » ({{sujet.jira}})" }
      - { id: testabilite, label: Testabilité, action: qa-testabilite, params: { campagne: "{{sujet.jira}}" } }
      - { id: refinement, label: Refinement, action: refinement-council, params: { cle: "{{sujet.jira}}" } }
      - { id: ready, label: Ready }
      - { id: recette, label: Recette, action: product-recette, params: { cible: "{{sujet.jira}}" } }
      - { id: release, label: Release, action: product-release, params: { demande: "Où en est {{sujet.jira}} ?" } }
      - { id: livre, label: Livré }
      - { id: post-mortem, label: Post-mortem }
```

| Élément | Règle | Faute |
|---|---|---|
| `parcours` | liste, à tout niveau de manifeste (racine ou inclus), 50 parcours au plus dans le registre | erreur (bloc entier) |
| parcours `id` | `SUBJECT_ID_PATTERN`, unique dans tout le registre | erreur ; doublon : le second est ignoré, message « déjà déclaré en fichier:ligne » |
| parcours `label` | texte, une ligne, 1 à 120 | erreur |
| `etapes` | liste non vide, 30 étapes au plus | erreur |
| étape `id` | `SUBJECT_ID_PATTERN`, unique dans le parcours | erreur |
| étape `label` | texte, une ligne, 1 à 120 | erreur |
| étape `action` | `ID_PATTERN` | erreur ; **introuvable au registre ou `cloud-trigger` : avertissement, étape jalon** (`declaredAction`) |
| étape `apres` | liste de 1 à 20 ids d'étape du même parcours, sans doublon (soi-même permis) | erreur |
| étape `params` | table de 20 entrées au plus ; clé `PARAM_NAME_PATTERN` ; valeur texte de 500 caractères au plus, sans caractère de contrôle sauf `\n` et `\t` ; seuls jetons `{{sujet.titre}}` et `{{sujet.jira}}` (espaces permis dans les accolades) ; `params` sur un jalon : erreur | erreur ; **nom non déclaré par l'action résolue : avertissement, entrée ignorée** |
| clé inconnue (parcours ou étape) | — | avertissement, ignorée |
| étape inatteignable depuis l'entrée | parcours d'arêtes `after` | avertissement |

Une erreur écarte **ce parcours seul** ; actions et autres parcours restent chargés (R4). Les vérifications qui dépendent d'un autre manifeste (action, paramètres de l'action) passent après le chargement complet (comme `checkStateRefs`) et ne donnent que des avertissements. Les avertissements se lisent par `agenticos actions` et sur la page du sujet (étape « jalon : action introuvable »).

Prédécesseurs calculés (`after`) : `apres` s'il est déclaré, sinon `[id de l'étape précédente]`, `[]` pour la première étape sans `apres`. Cycles permis.

Modèles : `{{sujet.titre}}` → titre ; `{{sujet.jira}}` → **première clé** de `jira` (clé principale), `''` si aucune. Une valeur résultante vide (après `trim`) n'est pas proposée.

## 2. Contrat TypeScript (fixé ; lot B code contre lui)

### `src/registry/schema.ts` (lot A, ajouts)

```ts
/** Id de sujet, de parcours ou d'étape (ADR-0029) : minuscules, chiffres, tirets, 64 au plus, jamais `-` en tête. */
export const SUBJECT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Seuls jetons d'un modèle de `params` d'étape. */
export const SUBJECT_TOKEN_PATTERN = /\{\{\s*sujet\.(titre|jira)\s*\}\}/g;

export interface JourneyStep {
  id: string;
  label: string;
  /** Action lançable résolue au registre ; absente : jalon. */
  action?: string;
  /** Action déclarée mais introuvable ou cloud-trigger : l'étape est un jalon (avertissement au chargement). */
  declaredAction?: string;
  /** Prédécesseurs calculés (voir §1). */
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

// Registry : nouveau champ facultatif (les registres de test écrits à la main restent valides)
//   journeys?: Journey[];          // toujours présent (éventuellement []) après loadRegistry

export const CLI_FLAG_NAMES = ['detach', 'registry', 'sujet'] as const;   // + 'sujet'

/** Ce qui interdit une URL affichée et ouverte par le dashboard, ou null : http(s), sans identifiants, 2 000 caractères au plus. */
export function httpUrlProblem(value: string): string | null;
```

### `src/registry/journeys.ts` (lot A, nouveau)

```ts
export interface JourneyManifestInfo { file: string; provider: string; lineOf: (node: unknown, fallback?: number) => number }
/** Lit un bloc `parcours` ; pousse erreurs et avertissements ; rend les parcours sans erreur (after calculé, actions non résolues). */
export function readJourneys(node: unknown, manifest: JourneyManifestInfo, sink: { errors: RegistryIssue[]; warnings: RegistryIssue[] }): Journey[];
/** Après chargement complet : doublons d'id entre manifestes, résolution des actions, paramètres déclarés, atteignabilité. Pure. */
export function resolveJourneys(raw: Journey[], actions: readonly Action[]): { journeys: Journey[]; errors: RegistryIssue[]; warnings: RegistryIssue[] };
/** Valeurs de préremplissage d'une étape pour un sujet ; entrées vides retirées. Pure. */
// `subject` en type structurel : le registre n'importe pas src/subjects/.
export function expandStepParams(step: Pick<JourneyStep, 'params'>, subject: { title: string; jira: readonly string[] }): ParamValues;
/** Première étape (ordre de la liste) dont l'action résolue est `actionId`, avec ses valeurs ; null sinon. Pure. */
export function prefillFor(journey: Journey, actionId: string, subject: { title: string; jira: readonly string[] }): { stepId: string; params: ParamValues } | null;
```

### `src/subjects/store.ts` (lot A, nouveau)

```ts
export const SUBJECT_FILE = 'sujet.yaml';
export const JIRA_KEY_PATTERN = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/;
export const SUBJECT_STATUSES = ['actif', 'clos'] as const;
export type SubjectStatus = (typeof SUBJECT_STATUSES)[number];
export const MAX_SUBJECT_BYTES = 64 * 1024;
export const MAX_SUBJECT_TITLE = 120;
export const MAX_JIRA_KEYS = 20;
export const MAX_DOCUMENTS = 50;
/** Au-delà, les dossiers suivants (ordre alphabétique) sont ignorés avec un problème de liste. */
export const MAX_SUBJECTS = 500;

export interface SubjectDocument { title: string | null; url: string }
export interface Subject {
  id: string;                 // nom du dossier
  title: string;              // titre
  journeyId: string;          // parcours
  notion: string | null;
  jira: string[];
  documents: SubjectDocument[];
  status: SubjectStatus;      // statut
  createdAt: string | null;
  /** Avertissements de lecture (champ ignoré) ; le sujet reste utilisable. */
  warnings: string[];
}
export type SubjectRead = { ok: true; subject: Subject } | { ok: false; id: string; error: string };
export interface SubjectListing {
  subjects: Subject[];                         // tri : id croissant
  invalid: { id: string; error: string }[];    // sujet.yaml illisible
  /** Dossier illisible, nom de dossier hors motif, plafond atteint : jamais un chemin absolu. */
  issues: string[];
}

/** `AGENTICOS_SUBJECTS_DIR` résolu, sinon `subjectsDir` de la configuration. Relu à chaque appel comme runsDir(). */
export function subjectsDir(): string;
/** Chemin d'un sujet ; lève si `id` est hors motif. */
export function subjectPath(id: string, file?: string, dir?: string): string;
/** Pure : valide un texte de sujet.yaml (id déjà validé). */
export function parseSubject(id: string, text: string): SubjectRead;
/** null : dossier ou fichier absent ; sinon lu (illisible compris). Jamais d'exception. */
export function readSubject(id: string, dir?: string): SubjectRead | null;
/** Jamais d'exception ; dossier absent : listing vide sans problème. */
export function listSubjects(dir?: string): SubjectListing;
/** Signature du dossier (noms des sous-dossiers, mtime et taille de chaque sujet.yaml) pour le cache du serveur. */
export function subjectsSignature(dir?: string): string;
/** Slug d'un titre (accents retirés, œ→oe, æ→ae, ß→ss, autres caractères → `-`, 64 au plus, sans `-` final) ; null s'il est vide ou nom de périphérique Windows. */
export function slugify(title: string): string | null;
/** Nom de périphérique Windows (con, prn, aux, nul, com1-9, lpt1-9). */
export function isReservedName(id: string): boolean;

export interface NewSubject { title: string; journeyId: string; notion?: string | null; jira?: string[]; id?: string }
export type CreateSubjectResult =
  | { ok: true; subject: Subject; file: string }
  | { ok: false; code: 'invalid' | 'taken' | 'io'; error: string };
/** mkdir exclusif du dossier puis écriture atomique (writeTextAtomic) ; dossier retiré si l'écriture échoue. */
export function createSubject(input: NewSubject, options: { knownJourney: (id: string) => boolean; dir?: string; now?: () => Date }): CreateSubjectResult;
/** Texte YAML écrit par le CLI (commentaire de tête compris) ; parseSubject(id, serializeSubject(s)) rend s. */
export function serializeSubject(subject: Subject): string;

/** Rattachement explicite (--sujet) : motif, présent, lisible, actif. Messages : « Sujet introuvable : x », « Sujet illisible : x (raison) », « Sujet clos : x », « --sujet : id de sujet invalide ». */
export function attachableSubject(id: string, dir?: string): { ok: true; subject: Subject } | { ok: false; error: string };
/** Héritage (Rejouer, Continuer) d'une valeur lue dans un meta.json : motif, présent, lisible (clos accepté). Valeur absente ou hors motif : { null, null }. */
export function inheritedSubject(raw: unknown, dir?: string): { subjectId: string | null; warning: string | null };
```

### `src/runs/store.ts` (lot A, modifications)

```ts
// RunMeta
  /** Sujet rattaché explicitement (ADR-0029), champ de lien écrit par createRun seul ; absent sans sujet. */
  subjectId?: string | null;
// RunLink
  subjectId?: string | null;
// createRun : ...(link.subjectId ? { subjectId: link.subjectId } : {})   — aucune clé sans sujet
// fillMeta  : ...(Object.hasOwn(raw, 'subjectId') && { subjectId: typeof raw.subjectId === 'string' && SUBJECT_ID_PATTERN.test(raw.subjectId) ? raw.subjectId : null })
```

`completeMeta`, `updateMeta`, `finishRun`, le worker : inchangés (ils gardent le champ brut, n'en ajoutent aucun).

### `src/config.ts` (lot A, ajouts)

| clé | défaut | validation |
|---|---|---|
| `subjectsDir` | `<racine>\sujets` | comme `runsDir` (chemin absolu complet, hors racine de volume) ; priorité `AGENTICOS_SUBJECTS_DIR` > fichier > défaut |
| `jiraBrowseUrl` | `null` (clés affichées en texte) | `httpUrlProblem(value) === null`, 300 caractères au plus ; lien = valeur + `encodeURIComponent(clé)` |

### `src/server/subjects.ts` (lot B, nouveau ; pour mémoire, B le fixe lui-même)

```ts
export interface SubjectSnapshot {
  signature: string;
  listing: SubjectListing;
  byId: Map<string, Subject>;
  invalidById: Map<string, string>;
  /** Clé Jira → ids des sujets (actifs et clos) qui la portent. */
  jiraIndex: Map<string, string[]>;
}
export class SubjectIndex {
  constructor(options?: { dir?: string; signature?: (dir: string) => string; list?: (dir: string) => SubjectListing });
  /** Recalcule la signature à chaque appel ; relit la liste seulement si elle a changé. Jamais d'exception. */
  current(): SubjectSnapshot;
}
export type SubjectAttachment =
  | { kind: 'explicite'; id: string; title: string | null; missing: boolean }
  | { kind: 'deduit'; id: string; title: string; key: string }
  | { kind: 'ambigu'; keys: string[]; candidates: { id: string; title: string }[] };
/** subjectId présent → explicite (missing si absent ou illisible) ; sinon déduction par égalité exacte des valeurs de params ; null sinon. Pure. */
export function attachmentOf(meta: Pick<RunMeta, 'params' | 'subjectId'>, snapshot: SubjectSnapshot): SubjectAttachment | null;
```

## 3. CLI (lot A)

Codes alignés sur l'existant : 0 fait, 1 échec technique, 2 usage ou précondition (aucune écriture), 3 et 4 inchangés pour `run`.

| Commande | Sortie | Codes |
|---|---|---|
| `agenticos sujet new --titre <t> --parcours <id> [--notion URL] [--jira CLE]… [--id slug] [--registry f]` | stdout : `Sujet <id>` puis le chemin de `sujet.yaml` | 0 créé ; 2 titre absent ou invalide, parcours absent ou inconnu du registre (« parcours inconnu : x (connus : a, b) »), URL refusée, clé Jira refusée, plus de 20 clés, id invalide, nom réservé, titre sans slug (« --id attendu »), id déjà pris (« Sujet déjà existant : x ») ; 1 écriture impossible |
| `agenticos sujet list [--json]` | table `ID  STATUT  PARCOURS  JIRA  TITRE` (actifs d'abord, puis id), `(aucun sujet)` si vide ; illisibles et problèmes sur stderr ; `--json` : `{ subjects, invalid, issues }` | 0 ; 1 s'il y a au moins un sujet illisible ou un problème de liste |
| `agenticos sujet` (sans sous-commande ou inconnue) | usage | 2 |
| `agenticos run <action> --sujet <id>` (`--sujet=<id>` accepté) | inchangée | 2 « --sujet donné deux fois », « --sujet : id de sujet invalide », « Sujet introuvable : x », « Sujet illisible : x (…) », « Sujet clos : x » ; aucun run créé. Contrôle après la résolution des paramètres, avant `launchRun` |
| `agenticos run … --replay-of <id>` sans `--sujet` | si `<id>` a la forme d'un run, lit son `meta.json` (`normalizeMeta`, jamais d'exception) → `inheritedSubject` ; avertissement éventuel sur stderr (« Avertissement : sujet x du run d'origine introuvable : run non rattaché ») | inchangés |
| `agenticos continue <id>` (avec ou sans `--allow`) | `inheritedSubject(parent.subjectId)` ajouté au lien (`{ ...prepared.link, subjectId }` pour `--allow`) | inchangés |

`--jira` : répétable (`parseArgs` `multiple: true`), chaque occurrence peut être une liste séparée par des virgules ; espaces retirés. `--notion ''` = sujet local. L'aide (`USAGE`) décrit `sujet new`, `sujet list` et `--sujet`.

## 4. API (lot B)

Toutes les routes derrière `createGuard` (Host/Origin) ; réponses `Cache-Control: no-store` comme le reste de `/api/`. Jamais de chemin absolu dans une réponse.

**GET `/api/subjects`** → 200
```json
{
  "items": [{
    "id": "facturation-lot-2", "title": "Facturation électronique, lot 2", "status": "actif",
    "journeyId": "produit", "journey": { "id": "produit", "label": "Sujet produit" },
    "notion": "https://…", "jira": ["IDT-1234", "IDT-1240"], "createdAt": "2026-11-24T10:12:00.000Z",
    "runs": 3,
    "prefill": { "product-spec": { "stepId": "spec", "params": { "besoin": "Spécifier le sujet « … » (IDT-1234)" } } },
    "warnings": []
  }],
  "invalid": [{ "id": "vieux-sujet", "error": "statut : actif ou clos attendu" }],
  "issues": [{ "id": "jira:IDT-9", "message": "clé IDT-9 portée par 2 sujets (a, b) : aucun run rattaché par déduction" }],
  "jiraBrowseUrl": "https://exemple.atlassian.net/browse/"
}
```
Tri : actifs d'abord, puis `createdAt` décroissant, puis id. `journey` null si le parcours est inconnu du registre (avertissement dans `warnings`). `prefill` : une entrée par action résolue du parcours (`prefillFor`). `runs` : explicites + déduits. Sans index de sujets (`AppOptions.subjects` absent) : 503 `{ error: 'sujets indisponibles' }`.

**GET `/api/subjects/:id`** → 404 `{ error: 'sujet introuvable' }` (id hors `SUBJECT_ID_PATTERN` ou absent) ; 422 `{ error: 'sujet illisible : <raison>' }` ; 200 :
```json
{
  "subject": { "id": "…", "title": "…", "status": "actif", "journeyId": "produit", "notion": "…", "jira": ["…"], "documents": [{ "title": "Cadrage", "url": "https://…" }], "createdAt": "…", "warnings": [] },
  "journey": {
    "id": "produit", "label": "Sujet produit", "provider": "AgentPO",
    "steps": [{
      "id": "spec", "label": "Spécification", "kind": "action",
      "action": { "id": "product-spec", "label": "Rédiger une spec" }, "declaredAction": null,
      "after": ["discovery", "refinement"], "runs": 2,
      "lastRun": { "id": "20261124-…", "status": "OK", "createdAt": "…" }
    }]
  },
  "journeyMissing": false,
  "runs": [{ "…RunSummary": "…", "attachment": "explicite" }],
  "runsTotal": 3,
  "jiraBrowseUrl": null
}
```
`kind: "jalon"` pour une étape sans action résolue (`action: null`, `declaredAction` renseigné si elle en déclarait une). `runs` : runs explicites (`meta.subjectId === id`) et déduits (`attachmentOf` → `deduit` vers `id`), triés par début décroissant, 200 au plus. `steps[].runs` et `lastRun` : runs rattachés dont l'`actionId` est l'action de l'étape. Parcours inconnu : `journey: null, journeyMissing: true`.

**GET `/api/runs/:id`** : champ ajouté `subject: SubjectAttachment | null` (null pour une entrée héritée, un run sans rattachement, ou sans index de sujets).

**POST `/api/runs`** : `LAUNCH_FIELDS` += `subjectId`. Corps `{ actionId, params, subjectId? }`.
- `subjectId` présent : chaîne au motif `SUBJECT_ID_PATTERN`, sinon 400 `subjectId invalide` ; absent de l'index : 404 `sujet introuvable` ; illisible : 422 `sujet illisible` ; `clos` : 409 `sujet clos` ; sans index : 503.
- `RunLaunchRequest.subjectId?: string` ; `cliArgs` ajoute `--sujet=<id>` après `--replay-of` et avant `--detach`. Le CLI refait le contrôle et fait foi (son code 2 devient 400 par `usageMessage`).
- Rejouer (`POST /api/runs/:id/replay`) : inchangé ; l'héritage se fait dans le CLI.

## 5. Web (lot B)

Direction « iZy OS » de `DESIGN.md`, jetons existants seulement (aucune couleur nouvelle). Composants à réutiliser :

- **Badge** (`SubjectBadge.tsx`) : forme de la pastille de statut (24 px, coupe 6 px), fond `accent-soft`, texte `accent-strong` ; explicite : filet plein `accent` ; déduit : filet pointillé et mot « déduit » écrit ; ambigu ou introuvable : fond `status-timeout-soft`, texte « Sujet ambigu (IDT-9) » ou « Sujet introuvable ». Lien vers `/sujets/<id>` (pas de lien pour ambigu). Posé dans l'en-tête `zone-head` du compte rendu (`RunDetailView.tsx`, à côté de l'id d'action) et en ligne « Sujet » de `RunFiche.tsx` (`Row`).
- **Page sujet** (`SubjectView.tsx`, `/sujets/:id`) : cadre `page`, `h1` avec `screenTitleRef` et `tabIndex={-1}` ; panneaux `panel` + `zone-head` comme le run : « Fiche » (`dl.run-kv` : statut, parcours, Notion, Jira, documents, créé le ; liens `target="_blank" rel="noopener noreferrer"`), « Parcours » (liste ordonnée : case d'objet `slot` 28 px, action en pleine case avec le pictogramme du runner, jalon en case pointillée comme « jamais lancée » ; libellé, action en `mono` ou « jalon » ; `StatusGlyph` du dernier run et « n runs » ; bouton `btn btn--sm` « Lancer » vers `/actions/<action>?sujet=<id>` ; « jalon : action x introuvable » en `text-faint`), « Runs rattachés » (`HistoryRow` pour chaque run, avec la mention « déduit » en enfant). `ErrorBanner` pour 404 et 422.
- **Liste** (`SubjectsView.tsx`, `/sujets`) : une ligne par sujet (actifs, puis clos repliés dans un `details`), titre, id `mono`, parcours, clés Jira, nombre de runs ; `invalid` et `issues` en tête dans une `formalert`. Atteinte par le badge, par la page et par une entrée « Sujets » de la palette Ctrl+K (pas d'onglet dans la barre haute en #36 : #40).
- **Lancement** (`ActionFormView.tsx`) : section `ordre__section` « Sujet » au-dessus des paramètres, visible s'il existe au moins un sujet actif : `select.input` (« Aucun sujet » puis `titre (id)`), aide `field__hint`. Choisir un sujet dont le parcours contient l'action remplace les valeurs des paramètres de l'étape (`prefill`) et affiche « Prérempli depuis l'étape « Spécification » du parcours » ; sinon « Cette action n'est pas une étape du parcours de ce sujet : rien n'est prérempli ». `?sujet=<id>` présélectionne et préremplit ; avec `?from=<run>`, les valeurs du run l'emportent et le sujet explicite du run est présélectionné. `launchRun(actionId, params, subjectId?)` envoie `subjectId` s'il est choisi. Échec de `/api/subjects` : section masquée, sans bruit.
- `web/src/subjectModel.ts` (pur, testé) : `attachmentText(a)`, `activeSubjects(items)`, `prefillOf(item, actionId)`, `jiraHref(base, key)`.

## 6. Découpage en lots

Aucun fichier n'est écrit par deux lots. B importe A uniquement par les signatures du §2.

### Lot A — backend cœur

| Fichier | Nature |
|---|---|
| `src/config.ts` | `subjectsDir`, `jiraBrowseUrl` (clés, défauts, CHECKS, `CONFIG_KEYS`) |
| `config.example.yaml` | les deux clés, commentées, exemples valides (le test « décommenté, chaque exemple est valide » l'exige) |
| `.gitignore` | `/sujets/` |
| `src/registry/schema.ts` | `SUBJECT_ID_PATTERN`, `SUBJECT_TOKEN_PATTERN`, `Journey`, `JourneyStep`, `Registry.journeys`, `CLI_FLAG_NAMES` + `sujet`, `httpUrlProblem` |
| `src/registry/journeys.ts` | nouveau |
| `src/registry/load.ts` | `MANIFEST_KEYS` + `parcours`, appel de `readJourneys` dans `loadManifest`, `resolveJourneys` à la fin de `loadRegistry`, `journeys` dans le résultat |
| `src/registry/live.ts` | parcours dans l'empreinte (`fingerprint`) : un parcours modifié change `version` |
| `src/subjects/store.ts` | nouveau |
| `src/runs/store.ts` | `RunMeta.subjectId`, `RunLink.subjectId`, `createRun`, `fillMeta` |
| `src/cli.ts` | `sujet new`, `sujet list`, `--sujet`, héritage Rejouer et Continuer, `USAGE` |
| `test/config.test.ts` | cas des deux clés |
| `test/journeys.test.ts`, `test/subjects.test.ts`, `test/sujet-cli.test.ts`, `test/run-subject.test.ts` | nouveaux |
| `test/fixtures/registry/parcours/` | `actions.yaml` (racine : actions script de test, `include`), `fournisseur.yaml` (parcours valide, parcours en erreur, étape vers action absente, étape vers cloud-trigger, paramètre non déclaré) |

### Lot B — serveur et web

| Fichier | Nature |
|---|---|
| `src/server/subjects.ts` | nouveau : `SubjectIndex`, `attachmentOf` |
| `src/server/app.ts` | `AppOptions.subjects?`, `AppOptions.jiraBrowseUrl?`, `RegistryView.registry` : `Pick<Registry, 'actions' \| 'journeys'>` (et `staticRegistry`), routes `/api/subjects` et `/api/subjects/:id`, `subject` dans le détail d'un run, `subjectId` dans `parseLaunchBody` et `prepareLaunch` |
| `src/server/launcher.ts` | `RunLaunchRequest.subjectId`, `cliArgs` |
| `src/server/serve.ts` | `new SubjectIndex()` (dossier : `subjectsDir()`), `jiraBrowseUrl` de la configuration, passés à `createApp` |
| `web/src/api.ts` | types `SubjectAttachment`, `SubjectItem`, `SubjectDetail` ; `fetchSubjects`, `fetchSubject` ; `RunDetail.subject` ; `launchRun(actionId, params, subjectId?, signal?)` (aucun appelant ne passe `signal` aujourd'hui : `ActionFormView`, `CommandPalette`) |
| `web/src/routes.ts`, `web/src/App.tsx` | routes `subjects` (`/sujets`) et `subject` (`/sujets/:id`), `subjectsPath`, `subjectPath` |
| `web/src/subjectModel.ts` | nouveau, pur |
| `web/src/components/SubjectBadge.tsx`, `SubjectView.tsx`, `SubjectsView.tsx` | nouveaux |
| `web/src/subjects.css` | nouveau, importé par `SubjectView.tsx` et `SubjectsView.tsx` |
| `web/src/components/RunDetailView.tsx`, `RunFiche.tsx`, `ActionFormView.tsx`, `CommandPalette.tsx` | badge, ligne « Sujet », champ « Sujet », entrée « Sujets » |
| `test/subjects-server.test.ts`, `test/subject-model.test.ts` | nouveaux |
| `test/launcher.test.ts`, `test/server.test.ts` | cas `--sujet` ; ajuster un `deepEqual` sur le détail d'un run si le nouveau champ `subject` le casse |

### Lot D — docs

| Fichier | Contenu |
|---|---|
| `docs/PRD.md` | §5 : concepts **Sujet**, **Parcours**, **Étape** (action ou jalon) ; §6.1 : le bloc `parcours` d'un manifeste (exemple court) ; nouvelle §6.9 « Sujets » : R32 sujet (`sujet.yaml`, CLI), R33 rattachement explicite et hérité, R34 rattachement déduit par clé Jira, R35 page du sujet, badge et préremplissage |
| `docs/guide-utilisateur.md` | section « Suivre un sujet » (créer par `agenticos sujet new`, éditer `sujet.yaml`, rattacher au lancement, déduction, page du sujet), « Déclarer un parcours » sous « Déclarer une action », `subjectsDir` et `jiraBrowseUrl` dans « Configuration par utilisateur », `sujets\` dans « Où sont les fichiers », lexique (sujet, parcours, jalon), sommaire |

`config.example.yaml` est porté par le lot A (test). L'ADR-0029 est écrite. Le parcours d'AgentPO (`AgentPO/.agenticos/actions.yaml`) est écrit par la session principale, hors lots.

### Ordre et parallélisme

- **B peut partir en parallèle de A** : le contrat du §2 est figé. B écrit d'abord `src/server/subjects.ts`, les routes et le web contre ces signatures.
- **Point de synchronisation** : la première tâche de A livre, dans un commit à part, les types et constantes de `src/registry/schema.ts`, le champ `subjectId` de `src/runs/store.ts` et `src/subjects/store.ts` avec ses exports (corps pouvant encore lever `not implemented`). Dès ce commit, B type-checke ; ses tests passent quand A a fini `listSubjects`, `readSubject`, `subjectsSignature` et `prefillFor`.
- Les tests de B écrivent leurs `sujet.yaml` en texte dans un dossier temporaire et construisent leurs registres en mémoire (`journeys` à la main) : ils ne dépendent pas des fixtures de A.
- **D** part quand A et B ont fini (docs fidèles au code livré) ; il peut s'écrire en parallèle de la revue.
- Intégration : la session principale lance `npm run ci` (suite seule, veille bloquée), puis `graphify update .`.

## 7. Critères d'acceptation

### Lot A

- A1. Sans `subjectsDir` ni `AGENTICOS_SUBJECTS_DIR`, les sujets vont dans `<racine>\sujets` ; `AGENTICOS_SUBJECTS_DIR` l'emporte sur le fichier ; `config.example.yaml` décommenté reste valide.
- A2. `agenticos sujet new --titre "Facturation électronique, lot 2" --parcours produit --jira IDT-1234` crée `sujets/facturation-electronique-lot-2/sujet.yaml`, code 0, `Sujet facturation-electronique-lot-2` sur stdout ; relu par `readSubject`, il rend les mêmes valeurs.
- A3. Même commande une seconde fois : code 2, « Sujet déjà existant », fichier inchangé. Parcours inconnu : code 2, rien créé.
- A4. `agenticos run ok --sujet facturation-electronique-lot-2` écrit `subjectId` ; `agenticos run ok` écrit un `meta.json` **sans** clé `subjectId` (mêmes clés qu'avant #36).
- A5. `--sujet` d'un sujet absent, illisible, clos ou hors motif : code 2, aucun dossier de run créé.
- A6. Rejouer (`--replay-of`) et Continuer (faux claude) d'un run rattaché donnent un run rattaché au même sujet ; sujet supprimé entre-temps : run non rattaché, avertissement sur stderr, code inchangé.
- A7. Un parcours en erreur n'empêche ni les actions ni les autres parcours de charger ; chaque erreur porte fichier et ligne ; `agenticos actions` affiche les avertissements (action introuvable, paramètre non déclaré, étape inatteignable).
- A8. Une action qui déclare un paramètre `sujet` est en erreur au chargement.
- A9. `expandStepParams` : `{{sujet.jira}}` = première clé ; sujet sans clé : paramètre absent du résultat.
- A10. `normalizeMeta` : `subjectId` absent → pas de clé ; `"../x"` ou non-texte → `null`.

### Lot B

- B1. `GET /api/subjects` liste les sujets valides, les illisibles et les clés partagées par plusieurs sujets ; `prefill` contient les actions du parcours.
- B2. `GET /api/subjects/:id` : 404, 422 et 200 conformes au §4 ; les étapes sans action résolue sont des jalons ; les runs explicites et déduits apparaissent, avec leur mode.
- B3. `GET /api/runs/:id` : `subject` vaut `explicite`, `deduit` (égalité exacte d'une valeur de paramètre avec une clé d'un seul sujet), `ambigu` (plusieurs sujets) ou null ; jamais déduit pour une valeur contenue (`IDT-1,IDT-2`) ni de casse différente.
- B4. `POST /api/runs` avec `subjectId` : 400, 404, 422, 409, 503 conformes ; accepté, la ligne du CLI contient `--sujet=<id>` ; sans `subjectId`, la ligne du CLI est identique à avant #36.
- B5. Modifier `sujet.yaml` est vu à la requête suivante sans redémarrage ; un fichier non modifié n'est pas relu.
- B6. Le CR d'un run rattaché montre le badge (explicite ou « déduit »), qui mène à la page du sujet ; la page montre liens, étapes (action ou « jalon ») et runs.
- B7. Au lancement, choisir un sujet actif dont le parcours contient l'action préremplit les paramètres de l'étape ; la valeur reste modifiable ; un motif non respecté est refusé comme une saisie.
- B8. Thèmes clair et sombre, 375 px de large sans défilement horizontal, focus visible, badge lisible sans la couleur (mot écrit).

### Lot D

- D1. Le guide décrit la création, l'édition à la main, le rattachement et la page d'un sujet, et la déclaration d'un parcours avec l'exemple du §1.
- D2. PRD : concepts et exigences R32 à R35 cohérents avec ADR-0029.

## 8. Tests attendus

- **A** : `test/config.test.ts` (défauts, priorité, invalides) ; `test/journeys.test.ts` (graphe implicite et `apres`, cycle accepté, doublons de parcours entre manifestes, étape en double, `apres` inconnu avec ligne, jetons inconnus et `{{now}}`, `params` sur un jalon, action absente → jalon, cloud-trigger → jalon, paramètre non déclaré → entrée ignorée, étape inatteignable, empreinte de `LiveRegistry` changée par un parcours, `expandStepParams`, `prefillFor`) ; `test/subjects.test.ts` (`parseSubject` champ par champ, BOM, UTF-16, 64 Ko, clé en double, `slugify` y compris accents, `œ`, 64 caractères, titre sans lettre, noms réservés ; `createSubject` pris, invalide, aller-retour `serializeSubject` ; `listSubjects` nom hors motif, illisible, jonction refusée ; `subjectsSignature` ; `attachableSubject` ; `inheritedSubject`) ; `test/sujet-cli.test.ts` (sorties et codes du §3) ; `test/run-subject.test.ts` (A4 à A6 avec `test/fixtures/scripts` et `test/fixtures/claude`, `AGENTICOS_CONFIG` temporaire).
- **B** : `test/subjects-server.test.ts` (B1 à B5, garde Host/Origin sur une route nouvelle, 503 sans index) ; `test/launcher.test.ts` (ordre de `cliArgs` avec et sans `subjectId`) ; `test/subject-model.test.ts` (fonctions de `web/src/subjectModel.ts`). B6 à B8 : recette dans le navigateur (preview du dashboard, captures clair et sombre).
- Suite complète verte, durée comparable (les nouveaux tests CLI lancent des process : les regrouper, pas de délai d'attente fixe, règle #32).

## 9. Risques et points tranchés par le plan

Tranché ici, hors des décisions D5 à D13 :

1. **`{{sujet.jira}}` = première clé de la liste** (clé principale), vide si aucune ; une valeur vide n'est pas proposée. Préféré à « vide s'il y a plusieurs clés » : le préremplissage est visible et modifiable, et repasse la validation.
2. **`apres` complet** : déclaré, il remplace le prédécesseur implicite (sinon un parcours ne pourrait pas dire que deux étapes suivent la même). Le chemin principal reste l'ordre de la liste.
3. **Erreur ou avertissement** : ce qui se vérifie dans le bloc est une erreur qui écarte le parcours ; ce qui dépend d'un autre manifeste (action, ses paramètres) n'est qu'un avertissement, pour qu'un fournisseur non inclus ou un paramètre renommé ne casse pas le parcours d'un autre.
4. **`subjectId` absent, pas `null`**, dans le `meta.json` d'un run sans sujet ; `schemaVersion` reste 1.
5. **Rattachement explicite refusé sur un sujet clos**, accepté par héritage (continuer un travail clos).
6. **Sujet hérité disparu** : run non rattaché avec avertissement, jamais un refus de Rejouer ou Continuer.
7. **Héritage dans le CLI**, pas dans le serveur : Rejouer en ligne de commande hérite aussi, et aucun `subjectId` lu d'un `meta.json` ne passe par la ligne de commande.
8. **Nouvelle clé `jiraBrowseUrl`** : sans elle, pas de lien Jira sans adresse en dur ; défaut null, clés en texte.
9. **`AGENTICOS_SUBJECTS_DIR`** pour les tests, sur le modèle de `AGENTICOS_RUNS_DIR`.
10. **Déduction sur tous les sujets, actifs et clos** ; égalité exacte, casse comprise ; uniquement par les paramètres (les entrées héritées du journal n'en ont pas).
11. **Champs fatals de `sujet.yaml`** : `titre`, `parcours`, `statut` ; le reste est ignoré avec avertissement.
12. **Liens symboliques et jonctions refusés** dans `sujets/` (dossier synchronisé).
13. **Pas d'onglet « Sujets »** dans la barre haute en #36 : badge, palette Ctrl+K et liste simple suffisent ; l'onglet vient avec la liste filtrable (#40).
14. **Identifiants anglais** (`Subject`, `Journey`, `/api/subjects`) ; URL du dashboard et fichiers en français (`/sujets`, `sujet.yaml`, `parcours`).

Risques :

- **Deux racines** : production (OneDrive) et worktree ont chacune `<racine>\sujets` tant que `subjectsDir` n'est pas configuré. À poser dans `%USERPROFILE%\.agenticos\config.yaml` avant le premier sujet réel.
- **Nom réservé `sujet`** : une action future qui le déclare passe en erreur (aucune aujourd'hui).
- **Déduction fortuite** d'un run dont un paramètre vaut une clé par hasard : accepté, marqué « déduit ».
- **Copie de production plus ancienne** lisant un `meta.json` avec `subjectId` : champ inconnu ignoré et conservé (`completeMeta`) ; rien à faire.
- **Coût de lecture** : un `stat` par sujet à chaque requête qui en a besoin ; plafond de 500 sujets.
- **Cycles** : sans effet en #36 ; la frise #39 devra les dessiner sans boucler.
- **Consigne d'AgentQA** : l'étape testabilité devient un jalon si AgentQA n'est pas inclus au registre (comportement voulu, D9).
