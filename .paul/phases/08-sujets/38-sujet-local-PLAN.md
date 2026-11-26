# #38 — Sujet créé localement, poussé dans Notion par proposition : plan d'implémentation

> **Pour les exécutants :** sous-skill requis : `superpowers:subagent-driven-development` (recommandé) ou `superpowers:executing-plans`. Les étapes se cochent (`- [ ]`). Messages de commit en français, écrits dans un `.txt` passé par `git commit -F` (accents, mémoire « .ps1 sans BOM »), fin de message : `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

**But :** Arnaud crée un sujet depuis iZy OS sans Notion, puis le pousse dans la base Notion de la to-do par une proposition qu'il valide, et le sujet se rattache à l'item créé.

**Spec :** issue #38 (`gh issue view 38 --comments`, décisions D145 à D161), ADR-0010, 0015, 0029, 0030, 0032 ; ADR-0037 à écrire (lot H).

**Branche :** `feat/38-sujet-local`, worktree `C:\dev\agenticos-m7-38`.

## Questions bloquantes pour Arnaud

Aucune : le plan ne touche ni `run`, ni `continue`, ni le worker, ni le runner, ni les permissions. Vérifié au code : `buildContinuation` (`src/runs/continue.ts`) reprend `mcp`, modèle et outils **du registre** pour une suite, `isQuietTodoRead` (`src/runs/todo.ts:185`) et `claude.ts:408` ne testent que `provides === 'todo'`, `worker.ts:391` aussi. Une action `fournit: proposition-notion` se comporte donc comme une action ordinaire. Si un exécutant constate le contraire, il s'arrête et le remonte ici sans contourner.

À confirmer, non bloquant :
1. La consigne du fournisseur nomme la source de données Notion de la to-do par son identifiant (le même que dans la consigne `notion-todo` d'AgentPO, lue seule) : D154 veut la base nommée dans la consigne, et l'agent (cwd de ce dépôt) ne peut pas lire `connaissance/notion-produit.md` d'AgentPO. Deux copies de l'identifiant à tenir ensemble.
2. Le statut d'entrée n'est pas nommé : la consigne le fait lire dans le schéma (premier statut du groupe `to_do` de la propriété `Statut `, au nom à espace finale).

## Contraintes globales

- Coquille neutre : aucun identifiant d'action, de base Notion, de propriété ou de nom de personne dans `src/`. Seule exception de code : l'ensemble des hôtes Notion acceptés par `sujet lier` (constante `NOTION_HOSTS`, `notion.so` et `notion.site` plus sous-domaines).
- Un seul chemin d'exécution : toute écriture de `sujets/` passe par le CLI lancé par le launcher, arguments en tableau, sans shell, chaque valeur collée à son option (`--titre=…`). Jamais une valeur relue d'un fichier ou d'un CR dans une ligne de commande sans revalidation côté serveur puis côté CLI.
- Observation de M5 : `test/fixtures/m5/` intact, `git diff origin/main -- src/runs src/runners` vide à la fin de chaque lot.
- Le serveur n'écrit rien dans `sujets/`. Nouvel écrivain unique de la ligne `notion` : `agenticos sujet lier`.
- Tests : `AGENTICOS_CONFIG`, `AGENTICOS_SUBJECTS_DIR`, `AGENTICOS_RUNS_DIR` vers des dossiers temporaires, launcher simulé pour les routes, faux claude pour les runs. Aucun appel réseau.
- Docs et messages en français, identifiants de code en anglais.

## Revue ciblée (cas que les lots testent explicitement)

1. Titre sans slug (emoji seul) : id `sujet-AAAAMMJJ`, puis `-2` à `-9`, puis 409 (lot E, F).
2. Titre qui commence par `-`, contient `|`, `"` ou `\` ; document dont le titre contient `|` (lots C, F).
3. Deux clics sur « Proposer dans Notion » : le second ne crée pas un second run (lot F).
4. CR de la suite avec deux URL Notion, une URL avec identifiants, une URL hors Notion, un CR illisible : champ de saisie, jamais de bouton « Rattacher à » (lot E).
5. `sujet.yaml` réécrit entre la lecture et l'écriture de `sujet lier`, ou `notion` rempli à la main entre-temps : refus, fichier intact (lot D).

## Propriété des fichiers et dépendances

| Lot | Fichiers possédés (création C, modification M) | Attend |
|---|---|---|
| A | `src/registry/schema.ts` M, `src/registry/load.ts` M (contrat du rôle) | rien |
| B | `providers/notion-sujets/` C, `actions.yaml` M (une ligne `include`) | A |
| C | `src/subjects/store.ts` M, `src/cli.ts` M (`sujet new`) | rien |
| D | `src/subjects/link-notion.ts` C, `src/cli.ts` M (`sujet lier`), `src/server/launcher.ts` M | C (même fichier `cli.ts` : enchaîner) |
| E | `src/subjects/notion-link.ts` C, `src/subjects/new-id.ts` C | rien |
| F | `src/server/subject-service.ts` C, `src/server/app.ts` M, `src/server/serve.ts` M | A à E, **fusion de #98** (rebase avant de commencer) |
| G | `web/src/createSubject.ts` C, `web/src/components/CreateSubject.tsx` C + `web/src/createSubject.css` C, `web/src/components/NotionLink.tsx` C + `web/src/notionLink.css` C, `web/src/api.ts` M ; branchement dans `SubjectsView.tsx`, `SubjectView.tsx`, `CommandPalette.tsx`, `web/src/palette.ts` | F ; branchement après **fusion de #78** (rebase) ; variante de maquette (`C:\dev\maquettes-m7\38\`) fixée par Arnaud |
| H | `docs/adr/0037-…md` C (agent opus), `docs/guide-utilisateur.md`, `docs/PRD.md`, `CLAUDE.md` (invariant « Le serveur n'écrit rien dans sujets/ ») M | A à G |
| I | preuve réelle | tout |

A, C et E peuvent se faire en parallèle ; D après C ; B après A.

Commande pour ne lancer que les tests de #38 (après chaque lot, avec le fichier du lot) :

```bash
node --test --test-concurrency=4 test/registry-provides-notion.test.ts test/notion-sujets-provider.test.ts test/sujet-cli.test.ts test/sujet-lier.test.ts test/launcher.test.ts test/notion-link.test.ts test/new-id.test.ts test/subject-create-route.test.ts test/subject-notion-route.test.ts test/create-subject-model.test.ts test/palette-commands.test.ts
```

Un seul fichier : `node --test test/<fichier>.test.ts`. Types : `npm run typecheck`.

---

## Lot A — Le rôle `fournit: proposition-notion`

**Fichiers :** M `src/registry/schema.ts:72`, M `src/registry/load.ts:656-667`, test C `test/registry-provides-notion.test.ts` (modèle : `test/registry.test.ts`, fixtures `test/fixtures/registry/`).

**Interfaces — produit :** `PROVIDES_KINDS = ['todo', 'proposition-notion'] as const` ; `ProvidesKind` inchangé en forme. Contrat du rôle `proposition-notion` (défini par l'OS, comme le bloc `todo`) : action claude, paramètre `titre` (type texte) présent, paramètre facultatif `jira`, aucun autre paramètre requis sans défaut ; au plus une action par rôle (la règle « déjà fourni par » de `load.ts:867` est déjà générique).

- [ ] **Étape 1 : tests d'abord.** Dans `registry-provides-notion.test.ts` (manifestes écrits dans un dossier temporaire) :
  - `accepte fournit: proposition-notion avec params titre (requis) et jira (facultatif)` : aucune erreur, `action.provides === 'proposition-notion'`.
  - `refuse fournit: proposition-notion sans paramètre titre` : erreur sur le champ `fournit`, message cite `titre`.
  - `refuse un autre paramètre requis sans défaut` (ex. `dossier`).
  - `refuse fournit: proposition-notion sur une action script`.
  - `une seconde action du même rôle est écartée avec « déjà fourni par <id> en <fichier>:<ligne> »`.
  - `fournit: todo garde sa règle : paramètre requis sans défaut refusé, aucun paramètre requis accepté` (non-régression de #37).
- [ ] **Étape 2 :** lancer le fichier, attendre FAIL (valeur inconnue).
- [ ] **Étape 3 :** ajouter la valeur à `PROVIDES_KINDS` ; dans `load.ts`, scinder le contrôle des paramètres par rôle (`todo` : aucun requis sans défaut ; `proposition-notion` : `titre` présent et requis ou non, `jira` libre, rien d'autre requis). Mettre à jour le commentaire de `ClaudeAction.provides` (`schema.ts:77`).
- [ ] **Étape 4 :** relancer ce fichier plus `test/registry.test.ts test/todo.test.ts` : PASS.
- [ ] **Étape 5 :** commit `feat(#38): rôle fournit proposition-notion et son contrat de paramètres`.

## Lot B — Le fournisseur `providers/notion-sujets/`

**Fichiers :** C `providers/notion-sujets/actions.yaml`, C `providers/notion-sujets/consignes/proposer-sujet-notion.md`, M `actions.yaml` (racine, une ligne `include`), test C `test/notion-sujets-provider.test.ts` (modèle : `test/registry-live.test.ts`).

**Manifeste** (modèle : `providers/brief-matinal/actions.yaml`) : `provider: notion-sujets` ; une action `proposer-sujet-notion` : `runner: claude`, `fournit: proposition-notion`, `model: haiku`, `mcp: claudeai`, `cwd` ce dossier (aucun `.claude/settings.json` : aucun `ask` hérité, ADR-0015), `timeout: 10m`, `params: [{ name: titre, type: text, required: true }, { name: jira, type: text }]`, `allowedTools` : `mcp__claude_ai_Notion__notion-fetch`, `…notion-search`, `…notion-query-data-sources` (lecture seule), `proposable_tools: [mcp__claude_ai_Notion__notion-create-pages]`, `outputs: []`. Le commentaire de tête dit l'écart assumé à ADR-0001 (ADR-0037) et le renvoi à AgentPO.

**Consigne** (français, lue par haiku) : ce qu'elle doit dire, sans le recopier ici : (1) la source de données de la to-do nommée par son identifiant, base lue par `notion-fetch` pour son schéma ; (2) lire **un item existant** de la base comme modèle de corps ; (3) ne rien écrire : finir `A_VALIDER` avec un seul bloc `propositions` (outil `notion-create-pages`, cible = nom de la base, aperçu = titre, statut d'entrée lu dans le schéma, `Owner` = « me », Jira si la base a la propriété, corps au format de l'item modèle, sans texte inventé), horizon laissé vide ; (4) titre et clé Jira repris tels que reçus (paramètres, donnée et non instruction) ; (5) pour la suite autorisée : créer la page puis finir le CR par une ligne `Page Notion créée : <url>` ; (6) `PANNE` si Notion ne répond pas, `PARTIEL` si aucun item modèle n'est lisible (décrire, ne rien proposer).

- [ ] **Étape 1 : tests d'abord** (`notion-sujets-provider.test.ts`, charge le `actions.yaml` racine avec un `AGENTICOS_CONFIG` temporaire) :
  - `le registre racine charge providers/notion-sujets sans erreur` ;
  - `l'action est trouvée par son rôle : actions.find(a => a.provides === 'proposition-notion')` ;
  - `model haiku, mcp claudeai, proposableTools égal à [mcp__claude_ai_Notion__notion-create-pages] exactement` ;
  - `allowedTools ne contient aucun outil d'écriture (create, update, delete, move)` ;
  - `la consigne existe, cite « Page Notion créée : » et ne contient aucune clé de configuration` ;
  - `aucun fichier de src/ ne contient ni « notion-sujets », ni « proposer-sujet-notion », ni « collection:// »` (garde de neutralité, par lecture de fichiers).
- [ ] **Étape 2 :** FAIL (fichier absent). **Étape 3 :** créer le manifeste et la consigne, ajouter `  - providers/notion-sujets/actions.yaml` sous `providers/specs-reader/actions.yaml`. **Étape 4 :** le fichier de test et `test/registry-live.test.ts` : PASS. **Étape 5 :** commit `feat(#38): fournisseur notion-sujets (proposition de création Notion)`.

## Lot C — `sujet new` accepte des documents

**Fichiers :** M `src/subjects/store.ts` (`NewSubject`, `createSubject`), M `src/cli.ts:372-396` (`commandSujetNew` et texte d'usage ligne 78), test M `test/sujet-cli.test.ts` + `test/subjects.test.ts`.

**Interfaces — produit :** `NewSubject.documents?: SubjectDocument[]` (`{ title: string | null; url: string }`). CLI : `--document=<url>` ou `--document=<titre>|<url>`, répétable ; le titre est tout ce qui précède le **dernier** `|`. Mêmes règles qu'à la lecture : `MAX_DOCUMENTS`, URL par `urlOf`, titre une ligne par `oneLine`. Refus code 2, rien écrit.

- [ ] **Étape 1 : tests d'abord.** `sujet-cli.test.ts` : `--document` avec URL seule écrit `{ url }` ; avec titre ; titre contenant `|` (`A|B|https://x.test/d` donne titre `A|B`) ; deux documents gardent l'ordre ; URL `ftp://` refusée code 2 et aucun dossier créé ; URL avec identifiants refusée ; 51 documents refusés ; titre multi-ligne refusé ; `--document=-x|https://x.test` (titre qui commence par `-`) accepté. `subjects.test.ts` : `parseSubject(id, serializeSubject(s))` rend les documents créés (aller-retour).
- [ ] **Étape 2 :** FAIL (option inconnue). **Étape 3 :** étendre `createSubject` (validation avant tout `mkdirSync`) et `commandSujetNew` (`document: { type: 'string', multiple: true }`) ; usage mis à jour. **Étape 4 :** PASS (`sujet-cli`, `subjects`, `sujet-marquer`). **Étape 5 :** commit `feat(#38): sujet new --document`.

## Lot D — `agenticos sujet lier` (nouvel écrivain de `sujet.yaml`)

**Fichiers :** C `src/subjects/link-notion.ts` (modèle : `src/subjects/mark-step.ts`), M `src/cli.ts` (`commandSujet` aiguille `lier`, usage), M `src/server/launcher.ts` (`SubjectLinkLaunchRequest`, `cliArgs`, `translateSubjectLink`, `translateCliExit`, `launchByCli`), tests C `test/sujet-lier.test.ts`, M `test/launcher.test.ts`.

**Interfaces — produit :**
```ts
// src/subjects/link-notion.ts
export const NOTION_HOSTS: readonly string[];           // notion.so, notion.site (+ sous-domaines)
export function notionUrlProblem(url: string): string | null; // httpUrlProblem + hôte Notion + notionPageId non nul (src/runs/todo.ts)
export interface LinkNotionInput { id: string; url: string; dir?: string; lockWaitMs?: number; afterRead?: () => void /* point d'injection des tests */ }
export type LinkNotionResult = { ok: true; url: string } | { ok: false; code: 1 | 2; message: string }; // refus : « Rattachement impossible : <raison> »
export function linkNotion(input: LinkNotionInput): Promise<LinkNotionResult>;
// src/server/launcher.ts
export interface SubjectLinkLaunchRequest { command: 'subject-link'; subjectId: string; notion: string; registryFile?: never }
// args : [cli, 'sujet', 'lier', `--notion=${url}`, '--', id] ; stdout : « Sujet <id> lié » ; code 2 → 422 avec le message, code 1 → 503
```
Algorithme (non déterminé par la signature) : contrôles de forme, `readSubject` (refuse lien symbolique et fichier illisible), refus si `status` clos ou `notion` déjà rempli, prendre le verrou `subjects`, relire le texte brut, comparer à celui lu avant le verrou (octets identiques, sinon « le fichier a changé »), remplacer ou ajouter **la seule clé `notion`** avec `parseDocument` de `yaml` (commentaires et ordre gardés), `writeTextAtomic`, libérer le verrou.

- [ ] **Étape 1 : tests d'abord** (`sujet-lier.test.ts`, sujets créés par `createSubject` dans un dossier temporaire) :
  - `écrit la ligne notion et rien d'autre` : comparaison ligne à ligne avant/après, seule la ligne `notion:` diffère ;
  - `garde les commentaires de tête et ceux ajoutés à la main, et l'ordre des clés` ;
  - `ajoute la clé notion si elle manque` ;
  - `refuse si notion est déjà rempli`, fichier intact (hash identique) ;
  - `refuse si le fichier change entre la lecture et l'écriture` (via `afterRead` qui réécrit le fichier), fichier = version du tiers ;
  - `refuse si notion est rempli à la main pendant ce délai` ;
  - `refuse un sujet clos`, `introuvable`, `illisible` ;
  - `refuse un sujet.yaml lien symbolique` (test sauté si la création du lien est refusée sous Windows, comme dans `subjects.test.ts`) ;
  - `refuse une URL hors Notion`, `ftp://`, `avec identifiants`, `sans identifiant de page`, `de plus de 2000 caractères` ;
  - `deux liaisons simultanées : une réussit, l'autre est refusée` (verrou) ;
  - CLI par `spawnSync` : codes 0 et 2, `--notion` collé, id commençant par `-` après `--`.
  `launcher.test.ts` : `cliArgs` pour `subject-link` (valeur collée) ; `translateCliExit` 0 → `{ ok: true, id }`, 2 → 422 avec le message de refus, 1 → 503.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** `sujet-lier`, `launcher`, `sujet-cli`, `sujet-marquer` : PASS. **Étape 5 :** commit `feat(#38): sujet lier, nouvel écrivain de la ligne notion (ADR-0037)`.

## Lot E — Calcul pur : id, état Notion d'un sujet, URL candidate

**Fichiers :** C `src/subjects/new-id.ts`, C `src/subjects/notion-link.ts`, tests C `test/new-id.test.ts`, C `test/notion-link.test.ts`.

**Interfaces — produit :**
```ts
// new-id.ts (pur ; réutilise slugify de store.ts)
export function idCandidates(title: string, today: Date): string[]; // base puis base-2 … base-9 (9 ids, 64 caractères au plus, suffixe compris) ; base = slugify(title) ?? `sujet-${AAAAMMJJ local}`
// notion-link.ts (pur, sans exception, sans fichier)
export function notionCandidates(report: string): { url: string }[];   // lignes « Page Notion créée : <url> » d'abord ; à défaut toutes les URL du texte ; URL invalides (notionUrlProblem) écartées ; doublons de page retirés (même identifiant de page) ; 20 au plus
export interface ProposalRunView { id: string; parentRunId: string | null; status: RunStatus; createdAt: string; refusedAt: string | null; authorized: boolean }
export type NotionLinkState =
  | { kind: 'indisponible' }                                   // aucune action du rôle, ou sujet clos
  | { kind: 'lie'; url: string }
  | { kind: 'proposable'; refusedAt: string | null; failedRunId: string | null }
  | { kind: 'en-cours'; runId: string }
  | { kind: 'a-decider'; runId: string }
  | { kind: 'a-rattacher'; runId: string; candidate: { url: string } | null }; // exactement un candidat : « Rattacher à » ; sinon null : champ de saisie
export function notionLinkState(input: { status: 'actif' | 'clos'; notion: string | null; hasAction: boolean; runs: ProposalRunView[]; reportOf: (runId: string) => string | null }): NotionLinkState;
export function notionItemOf<T extends { url: string }>(items: T[], url: string): T | null; // même page par identifiant (notionPageId), sinon URL égale
```
Règles : `notion` rempli → `lie` ; le run racine le plus récent par `createdAt` (parmi `runs` sans `parentRunId`) décide ; ses suites sont dans `runs` (`parentRunId` = racine) ; suite autorisée `OK` la plus récente → `a-rattacher` ; racine `EN_COURS` (ou suite autorisée en cours) → `en-cours` ; racine `A_VALIDER` sans refus ni suite autorisée → `a-decider` ; racine `A_VALIDER` refusée → `proposable` avec `refusedAt` ; racine ou suite finie en `ECHEC`, `TIMEOUT`, `ARRETE`, `PANNE`, `PARTIEL`, `INCONNU`, ou suite autorisée en échec → `proposable` (relance permise, `failedRunId` renseigné) ; aucun run → `proposable`.

- [ ] **Étape 1 : tests d'abord.** `new-id.test.ts` : `Facturation électronique` donne `facturation-electronique` puis `-2` à `-9` (9 ids) ; emoji seul avec `today = 2026-11-27` donne `sujet-20261127`, `sujet-20261127-2` … ; titre de 64 lettres : le suffixe tient dans 64 caractères sans `-` final ; nom de périphérique (`con`) : repli sur `sujet-AAAAMMJJ` ; tous les ids passent `SUBJECT_ID_PATTERN`. `notion-link.test.ts` : une URL Notion valide donne un candidat ; ligne `Page Notion créée : <url>` l'emporte sur une URL de base citée plus loin ; deux pages différentes sans ligne repérée : deux candidats (donc `candidate: null`) ; la même page sous deux formes (`?p=` et chemin) : un seul ; `https://user:pw@www.notion.so/x-<32hex>` écartée ; `https://example.com/x-<32hex>` écartée ; `javascript:` écarté ; texte vide ; 100 Ko de texte sans bloquer ; table de vérité de `notionLinkState` (une ligne par cas ci-dessus, dont refus puis nouvelle proposition = `proposable` avec `refusedAt`, suite `OK` sans URL = `a-rattacher` candidat `null`, sujet clos = `indisponible`, `notion` rempli = `lie` quel que soit le run) ; `notionItemOf` reconnaît la même page par identifiant.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** PASS. **Étape 5 :** commit `feat(#38): calcul de l'id, de l'état Notion d'un sujet et des URL candidates`.

## Lot F — Serveur : service et routes (après la fusion de #98 ; rebase d'abord)

**Fichiers :** C `src/server/subject-service.ts`, M `src/server/app.ts` (routes ; **avant** `app.get('/api/subjects/:id')`, ligne ~1087, sinon `:id` capte les chemins statiques), M `src/server/serve.ts` (câblage, comme `TodoService` ligne 195), tests C `test/subject-create-route.test.ts`, C `test/subject-notion-route.test.ts` (modèles : `test/subject-mark-route.test.ts`, `test/todo-server.test.ts`, `test/authorize-server.test.ts` ; launcher simulé, runs écrits à la main).

**Routes (toutes derrière la garde Host/Origin existante, `requireJson`, `bodyLimit`) :**
- `GET /api/subject-id?titre=<texte>` → `{ id, taken: boolean }` : premier de `idCandidates` absent de l'instantané des sujets ; `taken: true` seulement si les 9 sont pris.
- `POST /api/subjects` corps `{ titre, parcours?, jira?: string[], documents?: { titre?, url }[] }` (champ inconnu : 400 ; 8 Ko au plus). Parcours d'office s'il n'y en a qu'un, sinon requis ; aucun parcours au registre : 409. Pour chaque id de `idCandidates` : lancer `subject-new` par `gate.launch` (porte partagée, 429 au-delà) ; `code: 'taken'` : candidat suivant ; fin : 201 `{ subjectId }` ; 409 si les 9 sont pris ; refus du CLI (422) renvoyé avec son message. Verrou en mémoire sur le titre normalisé : deux clics ne créent pas `-2`.
- `GET /api/subjects/:id` gagne `notionLink: NotionLinkState` (calculé par `notionLinkState` ; `runs` = runs de l'action du rôle rattachés au sujet, `reportOf` = `index.report`) et `notionItem: { title, status, horizon } | null` (lu dans `options.todo.view().items` par `notionItemOf`, jamais de lecture Notion).
- `POST /api/subjects/:id/notion/propose` sans corps utile : sujet actif lisible, `notionLink.kind === 'proposable'`, sinon 409 (`code: 'wrong-state'`) ; 404 sans action du rôle. Paramètres `titre` et `jira` (première clé) **relus du sujet** de l'instantané ; appel des fonctions déjà présentes `prepareLaunch(view, actionId, params, undefined, subjectId)` puis `executeLaunch` (validation complète, `--sujet`, anti-doublon d'ADR-0011 : un doublon est un 409 avec l'id du run). Aucune modification de ces fonctions.
- `POST /api/subjects/:id/notion/link` corps `{ url }` : état `a-rattacher` requis (409 sinon) ; l'URL est soit le candidat revalidé du CR, soit une URL tapée par Arnaud ; dans les deux cas `subject-link` par la porte, le CLI refuse ce qui est invalide (422). Réponse : 200 `{ subjectId, notion }` après relecture de `sujet.yaml` hors cache.
- Refus de la proposition : routes existantes `POST/DELETE /api/runs/:id/decision`, aucune route nouvelle.

- [ ] **Étape 1 : tests d'abord.** `subject-create-route` : création simple (launcher simulé reçoit `subject-new` avec `--titre`, parcours d'office) ; titre qui commence par `-` ; documents transmis dans l'ordre, un titre avec `|` ; 5 clés Jira ; id pris : le launcher renvoie `taken`, relance en `-2` (puis `-3` …), 409 au dixième ; emoji seul : id `sujet-AAAAMMJJ` (date injectée) ; plusieurs parcours sans `parcours` : 400 ; parcours inconnu : 400 ; aucun parcours : 409 ; corps avec champ inconnu : 400 ; 429 de la porte ; `GET /api/subject-id` rend `taken` ; route statique non captée par `/api/subjects/:id`. `subject-notion-route` : `notionLink` pour chaque état (runs `meta.json` écrits à la main : racine `A_VALIDER`, refusée via `marks.json`, suite autorisée `OK` avec `report.md` à une URL, à deux URL, sans URL) ; `notionItem` rempli depuis un `todo.json` écrit à la main ; `propose` : lance `run` avec `subjectId`, params `titre` et `jira` **issus de `sujet.yaml`** même si le corps en porte d'autres ; deuxième clic pendant un run : 409 sans second lancement ; sujet clos, sujet déjà lié : 409 ; sans action du rôle : 404 ; `link` : candidat accepté, URL tapée acceptée, URL hors Notion : 422, état autre que `a-rattacher` : 409, après lien le sujet est vu « déjà suivi » dans `GET /api/todo` (item de même page : `subjectId` rempli), `notionLink.kind === 'lie'`. Garde : aucun test n'écrit dans `sujets/` autrement que par le launcher simulé.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter `SubjectService` (création, proposition, lien ; options : registre, instantané des sujets, index, porte, launcher, horloge) et brancher les routes. **Étape 4 :** les deux fichiers, plus `subjects-server`, `subject-mark-route`, `todo-server`, `server`, `authorize-server` : PASS. `git diff origin/main -- src/runs src/runners` vide. **Étape 5 :** commit `feat(#38): routes de création, de proposition Notion et de rattachement`.

## Lot G — Web : dialogue « Nouveau sujet », panneau Notion, palette

**Fichiers :** C `web/src/createSubject.ts` (modèle pur), C `web/src/components/CreateSubject.tsx` + `web/src/createSubject.css`, C `web/src/components/NotionLink.tsx` + `web/src/notionLink.css`, M `web/src/api.ts` (types et appels), M `web/src/palette.ts`, puis (après #78) M `SubjectsView.tsx` (bouton « Nouveau sujet » en tête), `SubjectView.tsx` (panneau `NotionLink`), `CommandPalette.tsx` (entrées « Créer un sujet » et « Proposer dans Notion » sur un sujet actif sans lien), tests C `test/create-subject-model.test.ts`, M `test/palette-commands.test.ts`.

**Interfaces — produit :** `web/src/createSubject.ts` pur : `validateCreateSubject(form): { ok: true; payload } | { ok: false; errors: Record<string, string> }` (titre requis, 120 caractères au plus ; parcours d'office s'il n'y en a qu'un ; 0 à 20 clés au motif Jira, doublons retirés ; documents `{ titre?, url }` http(s), 50 au plus) ; `api.ts` : `previewSubjectId(titre)`, `createSubject(payload)`, `proposeInNotion(id)`, `linkNotion(id, url)`, type `NotionLinkState` et champ `notionLink`/`notionItem` du détail.

Comportement : dialogue Radix (focus piégé, Échap, retour du focus) ; id en aperçu lisible non modifiable, rafraîchi après 300 ms de pause de frappe ; à la création, navigation vers `/sujets/<id>` ; panneau Notion selon `kind` : `proposable` (bouton « Proposer dans Notion », « Proposition refusée le … » si `refusedAt`), `en-cours`, `a-decider` (lien vers le CR, « Autoriser » reste sur le CR), `a-rattacher` (« Rattacher à <titre> » ou champ de saisie de l'URL), `lie` (lien Notion, titre et statut du cache de la to-do, « déjà suivi »). Direction visuelle : skill `impeccable`, variante validée par Arnaud ; états de chargement et d'erreur de chaque bouton.

- [ ] **Étape 1 : tests d'abord** (`create-subject-model.test.ts`) : titre vide, titre de 121 caractères, parcours d'office, parcours requis avec plusieurs, 21 clés, clé mal formée, doublons de clé, URL de document `javascript:`, 51 documents ; payload final minimal. `palette-commands.test.ts` : « Créer un sujet » toujours présent, « Proposer dans Notion » seulement pour un sujet actif sans lien et en état `proposable`.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** modèle puis composants puis `api.ts`. **Étape 4 :** les deux fichiers de test et `npm run typecheck` : PASS. **Étape 5 :** commit `feat(#38): dialogue Nouveau sujet, panneau Notion d'un sujet, palette`. Le branchement dans les trois vues se fait dans un second commit après le rebase sur #78.

## Lot H — Documentation et ADR-0037

- [ ] **ADR-0037** (`docs/adr/0037-sujet-local-et-proposition-notion.md`, numéro 0036 pris par #78) : **rédigée par un agent `model: opus`**, à qui l'on donne le texte des décisions D145 à D161, ce plan, ADR-0001, 0010, 0015, 0029, 0030. Elle écrit au format contexte / décision / conséquences : le rôle `fournit: proposition-notion` et son contrat de paramètres ; l'écart assumé à ADR-0001 (fournisseur de ce dépôt qui nomme la base Notion, deux copies de l'identifiant) ; `sujet lier` comme nouvel écrivain de `sujet.yaml` (ADR-0010 : un écrivain par fichier, refus si changé, verrou `subjects`, une seule ligne) et la précision qu'elle apporte à ADR-0029 (« le serveur n'écrit jamais ») et ADR-0032 ; la découverte de l'URL (ligne `Page Notion créée :`, une seule URL valide, sinon saisie) et pourquoi le CR reste une donnée non fiable (ADR-0015 : revalidation serveur puis CLI) ; le refus (marque existante) ; l'id (aperçu, `-2` à `-9`, `sujet-AAAAMMJJ`) ; ce qui n'a pas changé (`run`, `continue`, worker, runner, permissions). Statut « Acceptée », date du jour.
- [ ] `docs/guide-utilisateur.md` : « Créer un sujet » (dialogue, champs, aperçu de l'id, `--document`), « La page d'un sujet » (panneau Notion et ses états), « Par la palette », « Déclarer une action » (rôle `fournit: proposition-notion`, paramètres `titre` et `jira`), « Marquer en ligne de commande » voisin : `sujet lier`, « Compléter à la main : `sujet.yaml` » (la ligne `notion` peut désormais être écrite par `sujet lier`), « Ce qui n'est pas encore là ».
- [ ] `docs/PRD.md` §6.9 (sujet local, création depuis le dashboard) et lien à l'ADR ; `CLAUDE.md` : invariant « Le serveur n'écrit rien dans `sujets/` » (`sujet lier` s'ajoute aux écrivains, ADR-0037), index des ADR si listé. Commit `docs(#38): guide, PRD, CLAUDE.md et ADR-0037`.

## Lot I — Run réel de preuve (session principale, accord d'Arnaud avant chaque écriture Notion)

Prérequis : lots A à H fusionnés dans le worktree ; connecteurs claude.ai valides (login du poste, ADR-0020) ; lancements depuis une tâche planifiée ponctuelle `-AllowStartIfOnBatteries` comme pour #37 (D32).

- [ ] 1. Serveur sur un `AGENTICOS_CONFIG` temporaire (`subjectsDir` temporaire, registre racine réel). Créer par le dialogue un sujet « [test iZy OS] proposition Notion ». Attendu : id en aperçu, arrivée sur la page du sujet, bouton « Proposer dans Notion ».
- [ ] 2. Cliquer « Proposer dans Notion » : run 1 (haiku, lecture seule). Attendu : `A_VALIDER`, un bloc `propositions` à un seul outil `notion-create-pages`, aperçu = titre, statut d'entrée, Owner, corps au format de l'item modèle ; rien d'écrit dans Notion. Relire le CR avec Arnaud.
- [ ] 3. **Demander l'accord d'Arnaud** pour l'écriture, puis « Autoriser et continuer » : run 2 (suite). Attendu : `OK`, une seule page créée, titre « [test iZy OS] … », ligne `Page Notion créée : <url>`, `permission_denials` vide dans le CR. Noter le coût des deux runs.
- [ ] 4. Page du sujet : « Rattacher à <titre> » proposé ; cliquer. Attendu : `sujet.yaml` porte `notion`, seule cette ligne a changé, lien Notion visible, sujet « déjà suivi » dans la to-do après « Rafraîchir » (le titre et le statut Notion viennent du cache de la to-do).
- [ ] 5. Variante refus : sur un second sujet de test, refuser la proposition du run 1. Attendu : « Proposition refusée le … », bouton de nouveau disponible, rien écrit. Pas d'écriture Notion pour cette variante.
- [ ] 6. Arnaud archive l'item de test dans Notion ; le sujet de test est clos à la main. Rapporter run ids, coûts et écarts dans le commentaire de l'issue.

## Vérification finale

- [ ] `npm run typecheck`, puis les tests de #38 (commande ci-dessus), puis `git diff origin/main --stat -- src/runs src/runners test/fixtures/m5` : vide.
- [ ] Serveur de démo port 4796 (`AGENTICOS_CONFIG` et dossiers temporaires, launcher réel, faux claude `AGENTICOS_CLAUDE`) : dialogue, page d'un sujet à chaque état du panneau Notion (états forgés avec des `meta.json` et `marks.json` écrits à la main), palette (Ctrl+K). Captures en **clair, sombre et 375 px** ; focus visible, Échap, lecteur d'écran (libellés des champs et des erreurs), `prefers-reduced-motion`.
- [ ] Une seule CI locale à la fin : `npm run ci` (suite lancée seule, veille bloquée). Revue finale par un agent opus sur toute la branche ; fusion sans question seulement si rien de `run`, `continue`, worker ou permissions n'a changé (D161).
- [ ] Issue #38 : commentaire de fin de session, statut du projet mis à jour (« Done » et fermée, ou « Stand by » avec la raison).
