# #37 — To-do Notion : plan

**But :** Arnaud voit dans iZy OS les items Notion qui lui sont assignés et non terminés, groupés Now / Next / Later, et en fait un sujet d'un clic.

**Spec :** issue #37, décisions D19 à D33 du grilling du 24 novembre 2026, **ADR-0030** (`docs/adr/0030-todo-notion.md`, à lire avant tout lot), ADR-0029 pour le sujet et `agenticos sujet new`.

**Branche :** `feat/37-todo-notion`, worktree `C:\dev\agenticos-m7`. La PR touche le worker : fusion après accord d'Arnaud (D33).

## Contraintes

- M5 en observation : une action **sans** `fournit` garde sa consigne (stdin et `system-prompt.md`) à l'octet, son `meta.json` et son dossier à l'identique. `meta.json` ne gagne aucun champ, même pour `notion-todo`.
- Aucun id d'action, nom de personne, identifiant de base ou adresse Notion dans le code (ADR-0001, ADR-0026). Aucune clé de configuration nouvelle : 30 min, 15 min et 100 items sont des constantes nommées.
- `todo.json` et le CR sont des données non fiables (ADR-0015) : revalidés à chaque lecture ; « Suivre » ne prend que des valeurs du cache courant, le CLI revalide tout.
- Tests : faux claude (`AGENTICOS_CLAUDE`, `FAKE_CLAUDE_SCENARIO`), `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR` et `AGENTICOS_SUBJECTS_DIR` vers des dossiers temporaires. Au plus 2 runs Haiku réels, depuis une tâche planifiée ponctuelle, par la session principale (D32).
- CI locale (`npm run ci`, suite seule, veille bloquée) verte avant push ; une seule PR pour les lots A à D.

## Contrat (fixé ; les lots codent contre lui)

```ts
// src/registry/schema.ts (lot A)
export const PROVIDES_KINDS = ['todo'] as const;
export type ProvidesKind = (typeof PROVIDES_KINDS)[number];
// ClaudeAction : provides?: ProvidesKind   (clé de manifeste `fournit`)

// src/runs/todo.ts (lot A, nouveau, pur, sans exception)
export const TODO_FILE = 'todo.json';
export const MAX_TODO_ITEMS = 100;
export const MAX_TODO_BLOCK_BYTES = 256 * 1024;
export type Horizon = 'Now' | 'Next' | 'Later';
export interface TodoItem { title: string; url: string; status: string | null; horizon: Horizon | null; jiraUrl: string | null; jiraKey: string | null }
export interface TodoList { truncated: boolean; items: TodoItem[] }
/** Bloc ```todo du message final ; `absent` si aucun bloc. */
export function extractTodo(text: string): { list: TodoList | null; error: string | null; absent?: true };
/** Relecture de todo.json (même règles que le bloc). */
export function parseTodoFile(raw: unknown): { list: TodoList | null; error: string | null };
/** Clé Jira tirée d'une URL (motif JIRA_KEY_PATTERN d'ADR-0029), null sinon. */
export function jiraKeyOf(url: string): string | null;
/** Identifiant de page Notion (32 hexadécimaux en fin de chemin, tirets retirés), null sinon. */
export function notionPageId(url: string): string | null;
```

`todo.json` : `{ "schemaVersion": 1, "truncated": bool, "items": [TodoItem…] }`, écrit par `writeJsonAtomic`. Bloc de l'agent en clés françaises (`tronque`, `titre`, `url`, `statut`, `horizon`, `jira`), fichier en clés anglaises, comme `questions`.

**API (lot B)**

- `GET /api/todo` → 200 `{ available: false }` sans action `fournit: todo` ; sinon `{ available: true, actionId, items: [TodoItem & { subjectId: string | null }], truncated, readAt, cacheRunId, runningRunId, lastFailure: { runId, at, status } | null, journeys: [{ id, label }] }` (`readAt` = fin du run du cache ; `null` partout sans cache).
- `POST /api/todo/refresh` → 202 `{ runId }` (run lancé) ou 200 `{ runId }` (run déjà en cours) ; 404 sans action ; erreurs du launcher traduites comme `POST /api/runs`.
- `POST /api/todo/follow` `{ url, journeyId? }` → 201 `{ subjectId }` ; 200 `{ subjectId, existing: true }` si déjà suivie ; 400 corps fautif ou parcours manquant alors qu'il y en a plusieurs ; 404 URL absente du cache courant ; 409 aucun parcours, ou sujet de même id déjà existant (message du CLI) ; 422 refus du CLI. Routes derrière la garde Host/Origin existante.

## Lots

### Lot A — registre, runner, worker (sonnet ; **touche le worker et le chemin d'exécution de `agenticos run`**)

| Fichier | Nature |
|---|---|
| `src/registry/schema.ts` | `PROVIDES_KINDS`, `ProvidesKind`, `ClaudeAction.provides` |
| `src/registry/load.ts` | clé `fournit` dans `COMMON_KEYS` ; erreurs R4 : runner non claude, valeur inconnue, paramètre requis sans défaut, seconde action `fournit: todo` (« déjà fourni par <id> en fichier:ligne », la seconde est écartée) |
| `src/registry/live.ts` | `provides` ajouté à l'empreinte (`fingerprint`, champs listés un à un) : ajouter ou retirer `fournit` change `version` et l'écran to-do apparaît ou disparaît sans redémarrage |
| `src/runs/todo.ts` | nouveau (contrat ci-dessus), réutilise `scanFencedBlocks`, `sanitize`, `cut`, `own` de `proposals.ts` et `httpUrlProblem` |
| `prompts/_todo.md` | nouveau : format du bloc `todo`, règles OK / PARTIEL / PANNE (ADR-0030) |
| `src/runners/claude.ts` | `_todo.md` ajouté après `_statut.md` si `action.provides === 'todo'`, rien sinon |
| `src/runs/worker.ts` | branche `claude` : si `action.provides === 'todo'`, `extractTodo` puis `todo.json`, ou ligne `system` au transcript ; jamais d'effet sur le verdict ni `meta.json` |
| `test/todo.test.ts` | nouveau : analyseur (bornes, 100 items, doublons d'URL, horizon inconnu → null, clé Jira, id de page Notion, invisibles, deux blocs, bloc hors colonne 0) |
| `test/todo-run.test.ts` | nouveau : faux claude, scénarios OK, PARTIEL tronqué, PANNE sans bloc, bloc illisible ; **non-régression** : action sans `fournit`, stdin, `system-prompt.md` et clés de `meta.json` identiques à avant |
| `test/registry.test.ts`, `test/fixtures/registry/todo/` | cas R4 de `fournit` |
| `test/fixtures/claude/todo-ok.jsonl`, `todo-partiel.jsonl`, `todo-illisible.jsonl` | nouveaux scénarios |

### Lot B — serveur (sonnet ; parallèle à A sur le contrat)

| Fichier | Nature |
|---|---|
| `src/server/todo.ts` | nouveau : `TodoService` (action trouvée par `provides` dans le registre vivant ; cache = dernier run OK/PARTIEL avec `todo.json` valide, relu par signature `stat` ; `lastFailure` ; `refresh()` ; `startupRefresh()` avec report de créneau ; `follow()`), horloge et minuteur injectables |
| `src/server/launcher.ts` | `SubjectNewLaunchRequest { command: 'subject-new', title, journeyId, notion, jiraKey, registryFile }` ; `cliArgs` : `sujet new --titre=… --parcours=… --notion=… [--jira=…] --registry <fichier>` (valeur collée à l'option : un titre en `-` reste une valeur) ; traduction de la sortie `Sujet <id>` et des codes 2 |
| `src/server/subjects.ts` | `findByNotion(url)` : même `notionPageId`, sinon égalité exacte, sujets lisibles seulement |
| `src/server/app.ts` | trois routes `/api/todo*`, `AppOptions.todo?` |
| `src/server/serve.ts` | création du `TodoService`, `startupRefresh()` après le premier scan de l'index, arrêt du minuteur à la fermeture |
| `test/todo-server.test.ts` | nouveau : cache, repli sur le run précédent, `lastFailure`, démarrage (frais / périmé / run en cours / tâche en cours / tâche dans 15 min → un seul report), refresh idempotent, follow (cache seul, parcours unique ou choisi, déjà suivie, titre `-x --registry=y` créé tel quel par le vrai CLI) |
| `test/launcher.test.ts` | `cliArgs` et traduction de `subject-new` |

### Lot C — dashboard (sonnet ; après validation des maquettes et le contrat d'API)

| Fichier | Nature |
|---|---|
| `web/src/api.ts` | types `TodoView`, `fetchTodo`, `refreshTodo`, `followTodo` |
| `web/src/todoModel.ts` | nouveau, pur : groupes Now / Next / Later / Sans horizon, état (lecture, échec, périmé), âge « Lu il y a N min » |
| `web/src/components/TodoSection.tsx` | nouveau : section « À faire dans Notion » de `/sujets`, menu de parcours si plusieurs |
| `web/src/components/TodoCard.tsx` | nouveau : carte compacte de l'accueil |
| `web/src/todo.css` | nouveau |
| `web/src/components/SubjectsView.tsx`, `HomeMission.tsx` (ou le composant d'accueil retenu par la maquette), `CommandPalette.tsx` | montage de la section et de la carte ; entrées palette « Rafraîchir la to-do Notion » et « Suivre : titre » |
| `test/todo-model.test.ts` | nouveau |

Rafraîchissement par les événements `run` du flux SSE existant (`web/src/events.ts`) ; aucun type d'événement nouveau. Critères visuels : thèmes clair et sombre, 375 px sans défilement horizontal, focus visible, état lisible sans la couleur.

### Lot D — docs (après A, B, C)

- `docs/guide-utilisateur.md` : section « To-do Notion » (où elle s'affiche, quand elle se lit, états, Suivre), champ `fournit` sous « Déclarer une action », `todo.json` dans « Où sont les fichiers », lexique, sommaire.
- `docs/PRD.md` : concept « Rôle fourni » (§5), `fournit` dans le format du manifeste (§6.1), exigences R36 à-faire Notion et R37 Suivre en §6.9.
- `config.example.yaml` : rien (aucune clé nouvelle). `CLAUDE.md` : seulement si les runs réels révèlent un piège (filtre « me », `has_more`, Haiku et le bloc).

### Lot AgentPO (session principale, hors sous-agents)

Dans `AgentPO/.agenticos/actions.yaml`, action `notion-todo` : `runner: claude`, `cwd: ..`, `mcp: claudeai`, `model: haiku`, `fournit: todo`, `prompt_file` vers la consigne, aucun paramètre, aucun `agent`, `timeout: 5m`, `allowedTools` : `mcp__claude_ai_Notion__notion-query-data-sources`, `mcp__claude_ai_Notion__notion-fetch`, aucun `outputs`. Consigne : base « Roadmap Produit 2026 » (`collection://46cdd216-ce37-836d-be87-07168e55e75f`), filtre `Owner` contient « me », statut hors groupe `complete`, propriétés titre, URL, `Statut `, horizon, Jira ; relire le schéma par `notion-fetch` si la requête échoue ; bloc « au format défini par l'OS ». Commit et push dans AgentPO, bilan après (D21).

## Ordre

1. A et B en parallèle (contrat figé ; B construit ses `todo.json` de test à la main). Premier commit de A : types de `schema.ts` et signatures de `todo.ts`, pour que B type-checke.
2. Lot AgentPO pendant A et B ; C dès les maquettes validées.
3. Intégration : `npm run ci`, puis les 2 runs Haiku réels (lire `permission_denials` et le bloc), puis D, `graphify update .`, revue opus, PR.

## Critères d'acceptation

- A1. Action sans `fournit` : stdin, `system-prompt.md`, clés de `meta.json` et fichiers du dossier identiques à `main`.
- A2. `notion-todo` en OK avec bloc → `todo.json` ; PARTIEL `tronque` → `truncated: true` ; PANNE sans bloc → pas de fichier ; verdict jamais modifié.
- A3. Deux actions `fournit: todo` → la seconde écartée avec fichier et ligne ; la première reste lançable.
- B1. Cache périmé au démarrage, aucune tâche proche → un run ; tâche en cours → aucun run avant la fin du créneau, puis un seul.
- B2. « Rafraîchir » pendant un run de l'action → même `runId`, aucun second run.
- B3. « Suivre » d'une URL absente du cache → 404, aucun process lancé ; d'une ligne déjà suivie → 200 avec l'id existant.
- C1. Liste gardée pendant une lecture et après un échec ; lien vers le CR de l'échec ; aucun écran to-do sans action `fournit: todo`.
