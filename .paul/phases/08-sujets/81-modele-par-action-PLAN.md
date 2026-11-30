# #81 — Modèle par défaut selon l'action : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** toute action `claude` sans `model:` ni fiche d'agent part en `defaultModel` (Sonnet par défaut), Arnaud peut choisir Haiku, Sonnet ou Opus au lancement, et chaque run montre son modèle et son coût par modèle.

**Architecture :** le modèle se résout au lancement, côté CLI, et s'écrit dans l'instantané (`meta.action.model`) que `claudeArgs` revalide déjà. Le choix d'Arnaud passe au CLI par `--modele <haiku|sonnet|opus>`, liste fermée, et se garde dans `meta.modelChoice` pour Rejouer et les suites. Le worker relève le modèle de `system/init` et le coût par modèle de `result.modelUsage`.

**Tech Stack :** Node 24 + TypeScript (types retirés nativement), Hono, React + Vite + Motion + Radix, `node --test`.

**Spec :** issue #81 (décisions du 25 novembre 2026) et grilling du 30 novembre 2026, repris ci-dessous.

## Décisions du grilling (30 novembre 2026)

1. `defaultModel` : `haiku | sonnet | opus | null`, défaut `sonnet` ; `null` = aucun `--model`, héritage de `~\.claude\settings.json`. Ordre : `model:` du manifeste, puis fiche d'agent, puis `defaultModel`.
2. Sélecteur « Modèle » visible et compact au lancement, prérempli avec le défaut de l'action. Sous fiche d'agent, option « Fiche d'agent » : pas de `--model`. Choix revalidé par le CLI. Rejouer et les suites gardent le choix du parent. Tâches planifiées : aucun choix, défaut de l'action.
3. `meta.json` garde le modèle de `system/init` et le coût par modèle (`result.modelUsage[m].costUSD`). Affichage : CR (modèle, coût, détail si plusieurs modèles), puce dans l'historique, colonne dans l'export.
4. `providers/specs-reader/actions.yaml` : `model: sonnet` sur `specs-reader-dossier` et `specs-reader-ticket`. `brief-matinal` reste en `haiku`.
5. ADR-0042 « Modèle par défaut et choix au lancement » (précise ADR-0021 et ADR-0026) ; guide, PRD, CLAUDE.md.
6. Après fusion : #81 en Stand by jusqu'au run réel de refinement-council et à la comparaison des coûts du 7 décembre 2026.

## Global Constraints

- Choix au lancement : liste fermée `haiku`, `sonnet`, `opus` (constante `MODEL_CHOICES`), revalidée par le CLI et par le serveur ; jamais une valeur libre en ligne de commande (ADR-0015).
- Option CLI : `--modele` (français, comme `--sujet`), ajoutée à `CLI_FLAG_NAMES` : un paramètre de manifeste ne peut plus s'appeler `modele`.
- Rien en dur (ADR-0026) : `defaultModel` dans `UserConfig`, `CONFIG_KEYS`, `defaultConfig()`, `config.example.yaml`.
- `claudeArgs` reste le seul endroit qui pousse `--model`, avec `MODEL_PATTERN` inchangé.
- Runner `script` et `cloud-trigger` : aucun modèle, aucun sélecteur.
- Docs, commentaires de haut niveau, messages de commit en français ; identifiants en anglais.
- Travail dans un worktree hors OneDrive (`C:\dev\agenticos-81`, branche `feat/81-modele-par-action`). `npm run ci` vert avant tout push.

## Review Focus

1. **Suite autorisée d'une action sous fiche** (« Autoriser et continuer », ADR-0023 : la suite part sans fiche) : sans choix du parent, elle doit garder le modèle que la fiche donnait, pas tomber sur `defaultModel`. Règle : `modelChoice` du parent, sinon `model` du registre, sinon modèle de `system/init` du parent (motif `MODEL_PATTERN`), sinon `defaultModel`. Test dans la tâche 3.
2. **`meta.json` trafiqué ou ancien** : `modelChoice` hors liste, `costByModel` avec clé en `-…`, coût négatif ou non fini, plus de 8 entrées. Attendu : champ lu `null`, aucun `--modele` au Rejouer, aucune erreur de lecture du run. Tests dans les tâches 2 et 5.
3. **Coût par modèle d'une suite** : `modelUsage` d'une reprise est cumulé sur la session. Attendu : différence par modèle avec le parent, comme `differentialCost` ; un modèle dont le coût baisse garde la valeur rapportée. Test dans la tâche 5.
4. **Choix identique au défaut** : Arnaud laisse le sélecteur sur le défaut. Attendu : aucun `model` envoyé, donc pas de `modelChoice`, et un Rejouer suit le défaut du jour. Test dans la tâche 6 (et tâche 4 pour le serveur).
5. **`defaultModel: null`** : aucune option « Défaut » affichée comme Sonnet ; le sélecteur dit « Défaut de Claude Code ». Tests dans les tâches 1 et 4.

---

### Task 1 : clé `defaultModel` dans la configuration

**Files :**
- Modify : `src/config.ts` (interface `UserConfig`, `CONFIG_KEYS`, `defaultConfig()`, table des validateurs vers l. 206)
- Modify : `config.example.yaml`
- Create : `src/runs/model.ts`
- Test : `test/config.test.ts`, `test/model.test.ts`

**Interfaces :**
- Produces : `export const MODEL_CHOICES = ['haiku', 'sonnet', 'opus'] as const;` `export type ModelChoice = typeof MODEL_CHOICES[number];` `export function isModelChoice(value: unknown): value is ModelChoice` dans `src/runs/model.ts`. `UserConfig.defaultModel: ModelChoice | null`, défaut `'sonnet'`.

- [ ] **Step 1 : tests en échec** — `test/model.test.ts` : `isModelChoice('sonnet') === true`, `isModelChoice('Sonnet') === false`, `isModelChoice('claude-opus-5-5') === false`, `isModelChoice(null) === false`. `test/config.test.ts` : défaut `defaultModel === 'sonnet'` ; `defaultModel: haiku` lu `'haiku'` ; `defaultModel: null` lu `null` ; `defaultModel: gpt` donne une issue `config:defaultModel` de niveau `error` et garde `'sonnet'`.
- [ ] **Step 2 : lancer** `node --test test/model.test.ts test/config.test.ts` → FAIL.
- [ ] **Step 3 : implémenter** `src/runs/model.ts` et la clé dans `src/config.ts` (validateur : `value === null || isModelChoice(value)`). `config.example.yaml` : clé commentée en français, valeurs permises et sens de `null`.
- [ ] **Step 4 : relancer** → PASS.
- [ ] **Step 5 : commit** `feat(#81): clé defaultModel dans la configuration`.

### Task 2 : résolution au lancement, option `--modele`, `meta.modelChoice`

**Files :**
- Modify : `src/runs/model.ts`, `src/cli.ts` (`parseRunArgs`, `commandRun`, `USAGE`), `src/registry/schema.ts:407` (`CLI_FLAG_NAMES`), `src/runs/launch.ts` (`launchRun`), `src/runs/store.ts` (`RunMeta`, `createRun`, lecture vers l. 374)
- Test : `test/model.test.ts`, `test/cli.test.ts` (ou le fichier qui couvre `parseRunArgs`), `test/store.test.ts`

**Interfaces :**
- Consumes : `MODEL_CHOICES`, `isModelChoice`, `loadConfig().values.defaultModel`.
- Produces : `export function resolveModel(action: { model?: string; agent?: string }, choice: ModelChoice | null, defaultModel: ModelChoice | null): string | undefined` — `choice` d'abord, puis `action.model`, puis `undefined` si `action.agent`, puis `defaultModel ?? undefined`. `RunMeta.modelChoice: ModelChoice | null` (lu `null` s'il est absent ou hors liste). `launchRun(..., options.modelChoice?: ModelChoice)` : l'instantané `claude` reçoit `model = resolveModel(...)` ; `RunLink` ou `createRun` écrit `modelChoice`.

- [ ] **Step 1 : tests en échec** — `resolveModel` : (`{}`, null, 'sonnet') → `'sonnet'` ; (`{model:'haiku'}`, null, 'sonnet') → `'haiku'` ; (`{agent:'product-agent-refinement'}`, null, 'sonnet') → `undefined` ; (`{agent:'x'}`, 'opus', 'sonnet') → `'opus'` ; (`{model:'haiku'}`, 'opus', 'sonnet') → `'opus'` ; (`{}`, null, null) → `undefined`. CLI : `run a --modele opus` donne `modelChoice: 'opus'` ; `--modele gpt` → `UsageError` « --modele : haiku, sonnet ou opus » (code 2, aucun run) ; `--modele` deux fois → `UsageError` ; `--modele` avec `--questions-from` → `UsageError`. Registre : un paramètre nommé `modele` est refusé (« nom réservé par le CLI »). Store : `meta.json` avec `modelChoice: "-x"` relu `null` ; avec `"opus"` relu `'opus'` ; sans le champ relu `null`.
- [ ] **Step 2 : lancer** les fichiers de test → FAIL.
- [ ] **Step 3 : implémenter.** Runner `script` : `--modele` refusé (`UsageError` « --modele : action claude seulement »). Le `meta.action.model` écrit est la valeur résolue ; les tâches planifiées n'ont pas `--modele` et prennent donc le défaut.
- [ ] **Step 4 : relancer** → PASS, puis `npm run typecheck`.
- [ ] **Step 5 : commit** `feat(#81): modèle résolu au lancement et option --modele`.

### Task 3 : suites (Continuer, Autoriser et continuer)

**Files :**
- Modify : `src/runs/continue.ts` (`buildContinuation`, l. 286 et 305)
- Test : `test/continue.test.ts`

**Interfaces :**
- Consumes : `resolveModel`, `RunMeta.modelChoice`, `RunMeta.model` (tâche 5 ; si la tâche 5 n'est pas faite, lire `parent.model ?? null`).
- Produces : la suite porte `model` selon : `parent.modelChoice` revalidé, sinon `registryAction.model`, sinon (suite sous fiche, `io.chief !== true` et `registryAction.agent`) aucun, sinon `parent.model` s'il passe `MODEL_PATTERN` (exporté de `src/runners/claude.ts`), sinon `defaultModel`. La suite recopie `modelChoice` du parent dans son `meta.json`.

- [ ] **Step 1 : tests en échec** — parent `modelChoice: 'opus'`, registre `model: 'haiku'` → suite `model: 'opus'`. Parent sans choix, registre `model: 'haiku'` → `'haiku'`. Parent sans choix sous fiche, suite normale → pas de `model`. Suite autorisée (`chief: true`) d'une action sous fiche, parent `model: 'claude-opus-5-5'` → `model: 'claude-opus-5-5'`. Même cas avec parent `model: '-x'` → `defaultModel`. Parent `modelChoice: 'gpt'` (trafiqué) → traité comme absent.
- [ ] **Step 2 : lancer** `node --test test/continue.test.ts` → FAIL.
- [ ] **Step 3 : implémenter** dans `buildContinuation` (le `defaultModel` arrive par `io`, lu par l'appelant dans `src/cli.ts`).
- [ ] **Step 4 : relancer** → PASS.
- [ ] **Step 5 : commit** `feat(#81): les suites gardent le modèle du parent`.

### Task 4 : serveur — lancement, Rejouer, défaut affiché

**Files :**
- Modify : `src/server/app.ts` (`prepareLaunch` l. 814, `POST /api/runs`, `POST /api/runs/:id/replay` l. 1355, vue des actions), `src/server/launcher.ts` (`cliArgs`, `LaunchRequest`)
- Test : `test/server.test.ts` (ou les fichiers qui couvrent ces routes), `test/launcher.test.ts`

**Interfaces :**
- Consumes : `isModelChoice`, `RunMeta.modelChoice`, `UserConfig.defaultModel`.
- Produces : corps de `POST /api/runs` : champ facultatif `model` ; hors liste → 400 `{ error: 'modèle invalide : haiku, sonnet ou opus' }`, sur action non `claude` → 400. `RunLaunchRequest.model?: ModelChoice` ; `cliArgs` ajoute `--modele=<m>`. Rejouer transmet `meta.modelChoice` s'il passe `isModelChoice`. Chaque action `claude` de la vue porte `modelDefault: { kind: 'model'; model: string } | { kind: 'agent' } | { kind: 'claude-code' }` (manifeste, fiche, ou `defaultModel` nul).

- [ ] **Step 1 : tests en échec** — `cliArgs({..., model: 'opus'})` contient `--modele=opus`. `POST /api/runs` avec `model: 'gpt'` → 400 sans spawn ; avec `model: 'opus'` → la requête lancée porte `model: 'opus'`. Rejouer d'un run `modelChoice: 'haiku'` → `--modele=haiku` ; d'un run `modelChoice: null` → pas de `--modele`. Vue d'actions : action sans modèle ni fiche → `{kind:'model', model:'sonnet'}` ; action sous fiche → `{kind:'agent'}` ; `defaultModel: null` → `{kind:'claude-code'}`.
- [ ] **Step 2 : lancer** → FAIL.
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : relancer** → PASS.
- [ ] **Step 5 : commit** `feat(#81): modèle au lancement et au Rejouer côté serveur`.

### Task 5 : modèle et coût par modèle relevés sur chaque run

**Files :**
- Modify : `src/runners/claude.ts` (`ClaudeResultEvent.modelUsage`, `ClaudeRun.initModel`), `src/runs/worker.ts` (fin de run vers l. 385 et l. 640), `src/runs/continue.ts` (différentiel par modèle), `src/runs/store.ts` (`RunMeta.model`, `RunMeta.costByModel`, lecture validée), `src/runs/export.ts`, `src/runs/report.ts`, `src/server/app.ts` (résumé l. 2102 et détail)
- Test : `test/worker.test.ts`, `test/store.test.ts`, `test/export.test.ts`, `test/continue.test.ts`

**Interfaces :**
- Produces : `RunMeta.model: string | null` (modèle de `system/init`) ; `RunMeta.costByModel: Record<string, number> | null` (de `modelUsage[m].costUSD`, arrondi comme `costUsd`) ; `RunMeta.reportedCostByModel` pour le différentiel des suites ; `export function differentialCostByModel(reported: Record<string, number> | null, parent: Record<string, number> | null): Record<string, number> | null` dans `src/runs/continue.ts`. Lecture : clés au motif `MODEL_PATTERN`, valeurs finies ≥ 0, 8 entrées au plus, sinon `null`. Résumé et détail d'API : `model`, `costByModel`. Export : colonne `model`.

- [ ] **Step 1 : tests en échec** — worker avec un faux claude (fixture existante) qui émet `system/init` `model: "claude-sonnet-5-5"` et `result.modelUsage` `{ "claude-sonnet-5-5": {costUSD: 0.42}, "claude-haiku-5-5": {costUSD: 0.03} }` → `meta.model === 'claude-sonnet-5-5'`, `costByModel` égal à ces deux coûts. `differentialCostByModel({a: 1.5, b: 0.2}, {a: 1.0})` → `{a: 0.5, b: 0.2}` ; `({a: 0.5}, {a: 1.0})` → `{a: 0.5}`. Store : `costByModel` `{"-x": 1}` relu `null` ; `{a: -1}` relu `null`. Export : ligne avec `model`.
- [ ] **Step 2 : lancer** → FAIL.
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : relancer** → PASS.
- [ ] **Step 5 : commit** `feat(#81): modèle et coût par modèle sur chaque run`.

### Task 6 : interface — sélecteur, CR, historique

**Files :**
- Modify : `web/src/api.ts` (`launchRun` : paramètre `model?: ModelChoice`, types `modelDefault`, `model`, `costByModel`), `web/src/components/ActionFormView.tsx`, `web/src/components/RunFinale.tsx`, `web/src/components/HistoryRow.tsx`, styles associés
- Test : tests web existants du formulaire s'il y en a, sinon vérification dans le volet navigateur

**Interfaces :**
- Consumes : `modelDefault` de la vue d'action, `model` et `costByModel` du run.

- [ ] **Step 1 : charger le skill impeccable** pour la direction du contrôle segmenté et de la puce.
- [ ] **Step 2 : sélecteur** — contrôle segmenté sous les paramètres, actions `claude` seulement. Options : défaut de l'action (libellé « Sonnet · défaut », « Fiche d'agent » ou « Défaut de Claude Code »), puis les choix de `MODEL_CHOICES` différents du défaut. Choix égal au défaut → aucun `model` envoyé.
- [ ] **Step 3 : CR** — `RunFinale` affiche le modèle (nom court : `claude-sonnet-5-5` → « Sonnet 5.5 ») à côté du coût ; plusieurs modèles → détail par modèle.
- [ ] **Step 4 : historique** — puce de modèle courte dans `HistoryRow`, à côté du coût.
- [ ] **Step 5 : vérifier** `npm run build`, puis le serveur de prévisualisation : lancer une action de test, le sélecteur s'affiche, la requête `POST /api/runs` porte `model` seulement si changé, capture d'écran du formulaire, du CR et de l'historique (clair et sombre).
- [ ] **Step 6 : commit** `feat(#81): sélecteur de modèle, modèle et coût au CR et dans l'historique`.

### Task 7 : manifestes, ADR, documentation

**Files :**
- Modify : `providers/specs-reader/actions.yaml` (`model: sonnet` sur les deux actions)
- Create : `docs/adr/0042-modele-par-defaut-et-choix-au-lancement.md`
- Modify : `docs/adr/0021-*.md` (ligne « Précisée par ADR-0042 »), `docs/guide-utilisateur.md`, `docs/PRD.md`, `CLAUDE.md` (piège « modèle par défaut »)

- [ ] **Step 1 : manifestes** puis `node src/cli.ts actions` : aucune erreur de registre.
- [ ] **Step 2 : ADR-0042** (contexte : relevé du 25 novembre ; décision : décisions 1 à 3 ci-dessus et Review Focus 1 ; conséquences : coût attendu, `modele` réservé, sous-agents qui héritent du modèle de la session).
- [ ] **Step 3 : guide, PRD, CLAUDE.md** : le piège devient « défaut : `model:` du manifeste, sinon fiche d'agent, sinon `defaultModel` de la configuration (Sonnet), sinon `~\.claude\settings.json` si `defaultModel: null` ».
- [ ] **Step 4 : commit** `docs(#81): ADR-0042, guide, PRD et manifestes specs-reader`.

### Task 8 : revue, CI locale, PR, suivi

- [ ] **Step 1 :** revue de branche entière (reviewer frais), corrections dans la même branche.
- [ ] **Step 2 :** `npm run ci` seul, veille bloquée → vert.
- [ ] **Step 3 :** push, PR liée à #81, CI GitHub verte, fusion à jour de `main` (accord d'Arnaud).
- [ ] **Step 4 :** `graphify update .`
- [ ] **Step 5 :** commentaire de fin de session sur #81 (fait, reste, décisions), cases cochées, statut « Stand by » : run réel de refinement-council (lire `costByModel` du run), comparaison des coûts le 7 décembre 2026.
