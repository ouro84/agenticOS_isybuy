# #41 — Boîte « À décider » unique : plan d'implémentation

> **Pour les exécutants :** sous-skill requis : `superpowers:subagent-driven-development` (recommandé) ou `superpowers:executing-plans`. Les étapes se cochent (`- [ ]`). Messages de commit en français, écrits dans un `.txt` passé par `git commit -F` (accents, mémoire « .ps1 sans BOM »), fin de message : `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Implémenteur de chaque lot : **sonnet**, modèle fixé à la délégation.

**But :** une seule file `/decider` pour tout ce qui attend un geste d'Arnaud (questions, propositions, révisions à valider, recettes), décidable élément par élément ou en lot, sans nouvelle route d'écriture pour le lot.

**Spec :** issue #41 (`gh issue view 41 --comments` : D183 à D194, D202, D207 à D209, D216 à D219), maquette validée `C:\Users\Arnaud\AppData\Local\Temp\claude\d83fc83ca2e97c49\e034bed9-e369-416c-9283-be9fb4812f2f\scratchpad\maquettes\41\index.html` (lecture seule), ADR-0038 (`docs/adr/0038-boite-a-decider.md`, brouillon livré avec ce plan). Motif de refus : #42 (D196), hors de ce plan.

**Branche :** `feat/41-boite-a-decider`, worktree `C:\dev\agenticos-m8-41`. Ordre de fusion : #101, puis #41, puis #42.

## Décisions d'Arnaud sur les points ouverts (27 novembre 2026)

1. **D216 — Classer une recette** : `recette: { classedAt }`, même clé `recette` que `doneAt`, annulable ; jamais `decision: { outcome: 'refused' }`. Non compté dans les taux de #42.
2. **D217 — Recette continuée** : une recette qui a une suite (Continuer) sort de la file, comme tout run qui a une suite. La suite, de même action, entre à son tour si elle finit `OK` ou `PARTIEL`. Piège : une suite ne porte jamais `fournit` dans son instantané (`continue.ts:287`, vérifié par le lot A) ; le rôle d'une suite se lit donc sur la **racine de sa chaîne** (lot C).
3. **D218 — Étape du sujet** : une marque `fait` **ou** `sans-objet` sort la recette.
4. **D219 — Corps d'une recette** : résumé du CR, « Ouvrir la fiche » (fichier produit, ADR-0033) et lien vers le run ; rien n'est extrait du CR par l'OS (ADR-0001). Même règle pour une révision : résumé et lien, pas de comparaison de versions.
5. **Une seule action `fournit: recette`** : règle générique « déjà fourni par » (`load.ts:877`) acceptée, à rediscuter quand AgentQA en déclarera une.
6. `NotionLink.tsx` attribué au lot G : accepté.

La ligne `fournit: recette` de `product-recette` (manifeste d'AgentPO) sera proposée à part, jamais écrite sans accord (D183). Tous les tests passent par la fixture `test/fixtures/decide/`.

## Contraintes globales

- Aucune modification de `src/runs/`, `src/runners/`, du worker, de `continue`, de `src/cli.ts`, des permissions, de `prompts/_statut.md`, ni d'un manifeste de fournisseur. `test/fixtures/m5/` intact. Vérifié à la fin de chaque lot : `git diff origin/main --stat -- src/runs src/runners src/cli.ts prompts test/fixtures/m5 providers actions.yaml` vide.
- `/api/inbox` ne change pas (réponse identique à l'octet sur la fixture du lot C). `buildInbox` garde son code ; `view.ts` ne fait qu'exporter `awaitsDecision` et `awaitsAnswer`.
- Le lot ne crée aucune route d'écriture : il appelle, une fois par run et en série, `POST /api/runs/:id/authorize`, `POST|DELETE /api/runs/:id/decision` et la route de recette du lot B, sans rien changer à ce qu'elles font. Seules routes nouvelles : `POST|DELETE /api/runs/:id/recette` (marque) et `GET /api/decide` (lecture).
- `marks.json` reste écrit par le serveur seul, par `MarksStore` (ADR-0010). `RunMarks` (`src/runs/store.ts:648`) garde déjà les champs inconnus : rien à changer dans `src/runs/`.
- Rien en dur (ADR-0026) : aucun id d'action, de fournisseur ou d'outil dans `src/` ni `web/src/`. La recette se trouve par `meta.action.provides === 'recette'` (instantané générique, déjà écrit par `run`).
- Fichiers de #101 et docs partagées : lots G et H seulement, **après la fusion de #101** (rebase sur `origin/main`, un seul agent). Propriété stricte : `proprietes.md` de la session #109.
- Tests : `node --test`, `createApp` pour le serveur, faux claude (`AGENTICOS_CLAUDE=test/fixtures/fake-claude.mjs`) pour un vrai run, `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR`, `AGENTICOS_SUBJECTS_DIR` temporaires. Aucun appel réseau. Le web se teste par ses modules purs.
- Animation : pas de `infinite` hors `skeleton.css` (`test/skeleton-css.test.ts`). Repli 200 ms (`--motion-base`), sec en mouvement réduit.
- Docs et messages en français, identifiants en anglais. Après chaque lot de code : `graphify update .`.

## Revue ciblée (cas que les lots testent explicitement)

1. Propositions réécrites entre le récapitulatif et l'envoi du lot : 409 `proposals-changed` sur cette ligne seule, « Erreur », élément gardé et décoché ; les autres lignes partent (lots D, F).
2. Double clic sur « Confirmer » ou second lot lancé pendant un lot : un seul envoi par run (lot D).
3. Run d'une chaîne cible : le geste part sur la **racine** (`decideOn`), pas sur le run affiché ; une chaîne en échec n'offre que « Classer » (lots C, D).
4. `/decider?run=<id>` pour un run absent de la file (décidé entre-temps, id inconnu, entrée héritée) : trace « Ce run n'attend plus de décision » et lien vers le run, aucune erreur (lot F).
5. `marks.json` illisible ou `recette` mal formée (deux clés, date invalide, chaîne) : la recette reste dans la file, aucune écriture par-dessus un fichier illisible (503) (lots B, C).

## Propriété des fichiers et dépendances

| Lot | Fichiers possédés (C création, M modification) | Attend |
|---|---|---|
| A | M `src/registry/schema.ts`, M `src/registry/load.ts` ; C `test/fixtures/decide/` ; C `test/registry-provides-recette.test.ts`, C `test/decide-recette-run.test.ts` | rien |
| B | M `src/server/marks.ts` ; C `src/server/decide.ts` (`isRecetteRun` seul) ; M `src/server/app.ts` (routes recette) ; C `test/marks-recette.test.ts`, C `test/recette-route.test.ts` | A |
| C | M `src/server/decide.ts` (file) ; M `src/server/view.ts` (exports) ; M `src/server/app.ts` (`GET /api/decide`) ; C `test/decide.test.ts`, C `test/decide-route.test.ts` | B (même `app.ts`) |
| D | C `web/src/decideApi.ts`, C `web/src/decideModel.ts`, C `web/src/decideBatch.ts`, C `web/src/proposalDiff.ts` ; C `test/decide-model.test.ts`, C `test/decide-batch.test.ts`, C `test/proposal-diff.test.ts` | contrat de C (types ci-dessous) ; parallèle à A, B, C |
| E | M `web/src/components/Proposals.tsx`, M `web/src/proposals.css`, M `web/src/components/QuestionsPanel.tsx` | D |
| F | C `web/src/decide.tsx`, C `web/src/components/DecideView.tsx`, `DecideList.tsx`, `DecideItem.tsx`, `DecideBatchBar.tsx`, `DecideTrace.tsx`, C `web/src/decide.css`, C `web/src/components/skeletons/DecideSkeletons.tsx`, C `web/src/skeletons/decideTemplates.ts`, C `test/skeleton-templates-decide.test.ts` | C, D, E |
| G | M `web/src/notionLinkModel.ts`, M `web/src/components/NotionLink.tsx` (hors liste de #101 et #42), M `test/notion-link-model.test.ts` | D ; parallèle à E, F |
| H | **après #101** : M `web/src/routes.ts`, M `web/src/App.tsx`, M `web/src/components/Header.tsx`, M `HomeAnnunciator.tsx`, M `HomeInbox.tsx`, M `InboxView.tsx`, M `web/src/palette.ts`, M `web/src/inbox.tsx` ; C `test/routes-decide.test.ts`, M `test/palette-commands.test.ts` | F, G, fusion de #101 |
| I | polish (`decide.css` et composants de F) ; **après #101** : M `docs/guide-utilisateur.md`, M `docs/PRD.md`, M `DESIGN.md`, M `docs/adr/0038-boite-a-decider.md` | H |
| J à M | vérification à l'écran, revue finale, CI locale, run réel | I |

A puis B puis C en série (même `app.ts`). D en parallèle dès le départ ; E et G après D ; F après C, D et E.

Tests de #41 d'un coup :

```bash
node --test --test-concurrency=4 test/registry-provides-recette.test.ts test/decide-recette-run.test.ts test/marks-recette.test.ts test/recette-route.test.ts test/decide.test.ts test/decide-route.test.ts test/decide-model.test.ts test/decide-batch.test.ts test/proposal-diff.test.ts test/skeleton-templates-decide.test.ts test/notion-link-model.test.ts
```

---

### Task 1 — Lot A : Le rôle `fournit: recette`

**Fichiers :** M `src/registry/schema.ts:72-78`, M `src/registry/load.ts:656-677`, C `test/fixtures/decide/actions.yaml` (+ consignes vides), C `test/registry-provides-recette.test.ts` (modèle : `test/registry-provides-notion.test.ts`), C `test/decide-recette-run.test.ts` (modèle : `test/todo-run.test.ts`).

**Produit :** `PROVIDES_KINDS = ['todo', 'proposition-notion', 'recette'] as const`. Contrat du rôle : action claude (règle existante) ; aucune contrainte de paramètres (Arnaud la lance du catalogue, le serveur ne la lance jamais) ; une seule par registre (règle générique existante). Fixture `test/fixtures/decide/actions.yaml` : `provider: decide-test`, actions `recette-test` (claude, `fournit: recette`, param `ticket` requis), `ecriture-test` (claude, `proposable_tools: [mcp__test__ecrire]`), `questions-test` (claude) ; un parcours `parcours-test` avec une étape `recette` dont `action: recette-test`.

- [ ] **Étape 1 : tests d'abord.** `registry-provides-recette.test.ts` : `accepte fournit: recette avec un paramètre requis sans défaut` ; `refuse fournit: recette sur une action script` ; `une seconde action fournit: recette est écartée avec « déjà fourni par »` ; `todo et proposition-notion gardent leurs contrats` (non-régression). `decide-recette-run.test.ts` (faux claude, vrai `agenticos run recette-test`) : `meta.action.provides vaut 'recette' dans meta.json du run` ; `une suite (agenticos continue) n'a pas provides dans son instantané` ; `la consigne du run ne contient pas le fragment _todo.md` (rien de nouveau côté runner).
- [ ] **Étape 2 :** FAIL (valeur inconnue). **Étape 3 :** ajouter la valeur ; dans `load.ts`, le contrôle de paramètres ne s'applique qu'à `todo` et `proposition-notion` ; commentaire de `provides` (`schema.ts:77`) complété.
- [ ] **Étape 4 :** ce lot plus `test/registry.test.ts test/registry-provides-notion.test.ts test/todo.test.ts` : PASS ; `git diff origin/main -- src/runs src/runners` vide.
- [ ] **Étape 5 :** commit `feat(#41): rôle fournit recette`.

### Task 2 — Lot B : La marque `recette` et ses routes

**Fichiers :** M `src/server/marks.ts` (après `accept`, `:230-255`), C `src/server/decide.ts` (seulement `isRecetteRun`, signature au lot C), M `src/server/app.ts` (à côté de `decide` et `accept`, `:1727-1793`), C `test/marks-recette.test.ts` (modèle : `test/marks-accepted.test.ts`), C `test/recette-route.test.ts`.

**Produit :**
```ts
// src/server/marks.ts
export type RecetteMark = { doneAt: string } | { classedAt: string };
/** Marque relue (donnée modifiable) : exactement une des deux clés, date ISO valide (ISO_INSTANT) ; null sinon. */
export function recetteMarkOf(value: unknown): RecetteMark | null;
export type RecetteResult = { ok: true; recette: RecetteMark | null } | { ok: false; error: string };
// MarksStore : pose (outcome 'done' | 'classed') ou retire (null) `recette` en gardant les autres champs ; idempotent
// (même issue déjà posée, ou rien à retirer : aucune écriture) ; marks.json illisible : aucune écriture, setError.
recette(id: string, outcome: 'done' | 'classed' | null): RecetteResult;
```
Routes : `POST /api/runs/:id/recette` corps `{ outcome: 'done' | 'classed' }` seul (`requireJson`, 1 Ko, champ inconnu → 400) ; `DELETE /api/runs/:id/recette`. 404 : id hors forme, héritée, absent. 409 `{ error, code, reason }` : `not-a-recette` (`isRecetteRun` faux : ni l'instantané du run ni celui de la racine de sa chaîne, même action, ne porte `provides: 'recette'`), `not-final` (statut autre que `OK` ou `PARTIEL`). Une issue posée remplace l'autre (« Classer » après « Recette faite » et l'inverse). 200 `{ id, recette }`. 503 sur écriture impossible. La route n'écrit rien d'autre.

- [ ] **Étape 1 : tests d'abord.** `marks-recette.test.ts` : pose `doneAt` en gardant `readAt`, `decision`, `notifiedAt` et une clé inconnue ; idempotent (mtime inchangé) ; `classed` remplace `done` ; `null` retire la clé seule ; marks.json illisible → `ok: false`, fichier intact ; `recetteMarkOf` refuse deux clés, une date invalide, une chaîne, un tableau. `recette-route.test.ts` (`createApp`, runs écrits dans un dossier temporaire avec un instantané `provides: 'recette'`) : 200 et marque écrite ; 200 sur une suite (instantané sans `provides`) dont la racine est une recette de même action ; 409 `not-a-recette` (aussi pour une suite d'une autre action) ; 409 `not-final` sur `EN_COURS` et `ECHEC` ; 400 sur `{ outcome: 'x' }` et champ en trop ; 404 sur `legacy:…` ; DELETE retire ; `GET /api/inbox` identique avant et après la marque.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter (même discipline que `accept` : un seul tour de boucle, aucune attente).
- [ ] **Étape 4 :** ce lot plus `test/marks.test.ts test/marks-accepted.test.ts` : PASS. **Étape 5 :** commit `feat(#41): marque recette posée par le serveur`.

### Task 3 — Lot C : La file : `src/server/decide.ts` et `GET /api/decide`

**Fichiers :** C `src/server/decide.ts`, M `src/server/view.ts:927,935` (ajouter `export` à `awaitsDecision` et `awaitsAnswer`, rien d'autre), M `src/server/app.ts` (route à côté de `/api/inbox`, `:1874`), C `test/decide.test.ts`, C `test/decide-route.test.ts`.

**Produit (contrat partagé avec le lot D, copié dans `web/src/decideApi.ts`) :**
```ts
export type DecideKind = 'question' | 'proposition' | 'revision' | 'recette';
export const DECIDE_ORDER: readonly DecideKind[] = ['question', 'proposition', 'revision', 'recette'];
export interface DecideItem {
  kind: DecideKind;
  run: RunSummary;                 // run affiché : le dernier de la chaîne pour une révision
  decideOn: string;                // id qui reçoit le geste : racine de la chaîne cible pour une révision, sinon run.id
  waitingSince: string;            // run.endedAt ?? run.createdAt
  subject: { id: string; title: string; inferred: boolean } | null;  // attachmentOf, ambigu → null
  questions?: { total: number; blocking: number };                   // question
  proposals?: { total: number; grantable: number; authorizable: boolean; tools: string[] }; // proposition
  validatable?: boolean;           // révision : checkValidatable(racine) === true ; sinon « Classer » seul
}
export interface DecideQueue { items: DecideItem[]; total: number; byKind: Record<DecideKind, number> }

/** Une file au plus par run. null : verrouillé par un envoi, lecture to-do silencieuse, ou rien à décider. */
export function decideKindOf(run: RunSummary, flag: InboxFlags | undefined, recettePending: boolean): DecideKind | null;
/** Rôle recette d'un run (D217) : son instantané porte provides 'recette', ou c'est une suite dont la racine de chaîne
 *  (rootRunId, sinon index.rootOf) porte provides 'recette' et a le même actionId. */
export function isRecetteRun(provides: unknown, root: { provides: unknown; actionId: string } | null, actionId: string): boolean;
/** Recette en attente : rôle recette, OK ou PARTIEL, pas héritée, sans suite (childrenCount 0, D217), aucune marque `recette`
 *  lisible, et aucune étape (action de l'étape = run.actionId, parcours du sujet rattaché) marquée `fait` ou `sans-objet`
 *  (D218) dont `at` > run.createdAt (ADR-0032). */
export function isRecettePending(input: { status: RunStatus; legacy: boolean; recette: boolean; childrenCount: number; mark: RecetteMark | null; createdAt: string; stepMarkedAt: readonly string[] }): boolean;
/** Tri : rang de DECIDE_ORDER, puis waitingSince croissant (plus ancien d'abord), puis id. */
export function buildDecideQueue(items: readonly DecideItem[]): DecideQueue;
```
Règle de sortie de `decideKindOf` (piège : l'ordre compte) : `flag?.locked` ou `run.quietTodo` → `null` ; `awaitsAnswer(run, flag?.openQuestions)` → `question` ; `awaitsDecision(run)` → `proposition` ; `flag?.targetPending` → `revision` ; `recettePending` → `recette` ; sinon `null`. La recette ignore `readAt` (une recette lue reste à faire) mais sort quand elle a une suite (D217). La route assemble : candidats de `merged(view).candidates` (comme `/api/inbox`), drapeaux `inboxFlagsOf(index.list(), sendIndex)`, rôle par `isRecetteRun` (instantané du run, sinon celui de la racine de sa chaîne), marque par `recetteMarkOf(entry.marks.recette)`, marques d'étape par `snapshot.marksOf(subjectId)` et le parcours du registre, `proposalsView` + `checkAuthorizable` pour une proposition, `targetRootOf` + `checkValidatable` pour une révision. Réponse : `DecideQueue`. Sans index de sujets : `subject: null`, aucune sortie par étape.

- [ ] **Étape 1 : tests d'abord.** `decide.test.ts` (pur, résumés littéraux) : une question, une proposition, une révision, une recette, chacune dans son groupe ; un `A_VALIDER` refusé, un `A_REPONDRE` classé, un run avec suite, un run `locked`, un `quietTodo` : absents ; recette lue : présente ; recette avec suite : absente, et sa suite (instantané sans `provides`, racine recette, même action) finie `OK` ou `PARTIEL` : présente ; suite d'une autre action ou racine sans rôle : absente ; recette `doneAt`, `classedAt` : absente ; marque mal formée : présente ; étape `fait` ou `sans-objet` après le run : absente, avant ou à la même date : présente ; recette `ECHEC` : absente ; tri par groupe puis plus ancien d'abord ; `byKind` et `total`. `decide-route.test.ts` (`createApp`, fixture du lot A, sujets temporaires) : réponse attendue sur un jeu des quatre types ; révision : `decideOn` = racine, `validatable: false` pour une chaîne en échec ; proposition sans session : `authorizable: false` ; `GET /api/inbox` identique à l'octet à la réponse de `main` sur le même jeu (copie figée dans le test) ; aucun fichier écrit par `GET /api/decide` (mtimes inchangés).
- [ ] **Étape 2 :** FAIL. **Étape 3 :** compléter `decide.ts` (pur, sans import de `app.ts` ; `isRecetteRun` vient du lot B), exports de `view.ts`, route.
- [ ] **Étape 4 :** ce lot plus `test/inbox*.test.ts test/send*.test.ts test/proposals*.test.ts` : PASS. **Étape 5 :** commit `feat(#41): file à décider calculée à la lecture (GET /api/decide)`.

### Task 4 — Lot D : Modèles du web : file, lot, diff

**Fichiers :** C `web/src/decideApi.ts` (types du lot C, `fetchDecide`, `setRecette(id, outcome)`, `clearRecette(id)` ; reprend `authorizeRun`, `fetchRun` et les appels de décision d'`api.ts` sans modifier `api.ts`), C `web/src/decideModel.ts`, C `web/src/decideBatch.ts`, C `web/src/proposalDiff.ts`, tests C `test/decide-model.test.ts`, `test/decide-batch.test.ts`, `test/proposal-diff.test.ts`.

**Produit :**
```ts
// decideModel.ts
export const DECIDE_PATH = '/decider';
export const decidePath = (runId?: string) => runId ? `${DECIDE_PATH}?run=${encodeURIComponent(runId)}` : DECIDE_PATH;
export type Gesture = 'authorize' | 'refuse' | 'classify';
/** Éléments qu'un geste touche (D208) : authorize = propositions authorizable && grantable > 0, révisions validatable,
 *  recettes ; refuse = propositions ; classify = questions, révisions, recettes. */
export function gestureTargets(items: readonly DecideItem[], gesture: Gesture): DecideItem[];
export function isOverdue(item: DecideItem, now: number, oubliJours: number): boolean;
/** « À relire » = boîte CR moins la file (D188), par id de run. */
export function rereadOutsideQueue(inbox: readonly { id: string }[], queue: DecideQueue): number;
export function nextOpen(items: readonly DecideItem[], decidedId: string): string | null; // élément suivant, sinon précédent

// decideBatch.ts
export interface BatchStep { item: DecideItem; gesture: Gesture; allow?: number[]; expect?: string }
export type BatchOutcome = 'started' | 'done' | 'refused' | 'classified' | 'validated' | 'error';
export interface BatchLine { runId: string; outcome: BatchOutcome; childRunId?: string; message?: string }
/** Récapitulatif (D190) : relit le détail de chaque proposition (fetchRun), allow = tous les n accordables, expect = empreinte lue. */
export function planBatch(items: readonly DecideItem[], gesture: Gesture, fetchRun: (id: string) => Promise<RunDetail>): Promise<{ steps: BatchStep[]; tools: Map<string, string[]>; unopened: number; outside: DecideItem[] }>;
/** Envoi en série, un appel par run, jamais deux en vol ; une erreur n'arrête pas le lot. */
export function runBatch(steps: readonly BatchStep[], api: BatchApi): Promise<BatchLine[]>;

// proposalDiff.ts
export type DiffLine = { kind: 'change'; field: string; before: string; after: string } | { kind: 'add'; text: string } | { kind: 'remove'; text: string } | { kind: 'raw'; text: string };
export function parsePreview(text: string): { lines: DiffLine[]; recognized: number };
```
Correspondance geste → appel (piège : `decideOn`, pas `run.id`) : proposition `authorize` → `authorizeRun(decideOn, allow, expect)` (sans précision), `refuse` → `POST decision { outcome: 'refused' }` ; révision `authorize` → `POST decision { outcome: 'accepted' }`, `classify` → `POST decision { outcome: 'refused' }` ; question `classify` → `POST decision { outcome: 'refused' }` ; recette `authorize` → `setRecette(id, 'done')`, `classify` → `setRecette(id, 'classed')`. Règles de `parsePreview` : `champ : avant → après` (aussi `->`) ; `+ x`, `ajouter x` → add ; `- x`, `− x`, `retirer x` → remove ; le reste → raw, texte tel quel. Groupement des outils du récapitulatif : par serveur MCP (`mcp__<serveur>__<outil>`), nom d'outil complet affiché.

- [ ] **Étape 1 : tests d'abord.** Comptes de la maquette (1 question, 2 propositions, 1 recette cochées → autoriser 3, refuser 2, classer 2) ; proposition `authorizable: false` hors d'« authorize » et listée dans `outside` ; révision non validable hors d'« authorize » ; `decidePath('a b')` encodé ; `rereadOutsideQueue` ; `isOverdue` au seuil exact ; `runBatch` : appels en série (un faux `BatchApi` qui compte les appels en vol, maximum 1), 409 `proposals-changed` → ligne `error` et les suivantes partent, 429 → `error` avec le message du serveur, révision envoyée sur `decideOn` ; `parsePreview` : les quatre formes, `→` dans une valeur, ligne vide, texte sans aucune forme (tout raw, `recognized: 0`), caractères de contrôle gardés en texte.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** PASS, `npm run typecheck`. **Étape 5 :** commit `feat(#41): modèles du web de la file à décider`.

### Task 5 — Lot E : Propositions et questions intégrables dans la file

**Fichiers :** M `web/src/components/Proposals.tsx`, M `web/src/proposals.css`, M `web/src/components/QuestionsPanel.tsx`.

**Produit :** `Proposals({ run, reload, onDecided?, refusalSlot? })` : l'aperçu passe par `parsePreview` (diff en Barlow : avant barré rouge, après vert, `+` et `−`, lignes raw en mono, « n lignes repérées sur m », bouton « Texte brut de l'agent » qui montre le texte d'origine) ; `onDecided(kind: 'authorized' | 'refused')` appelé après succès ; `refusalSlot?: ReactNode` rendu au premier clic sur « Refuser », vide en #41. #41 réserve la place et n'envoie aucun champ de plus : #42 fournira `RefusalReasons.tsx` et ajoutera après la fusion de #41 les champs facultatifs `motif` et `texte` au corps de `POST /api/runs/:id/decision` (D196). `QuestionsPanel({ run, reload, onSent? })` : `onSent` appelé après envoi ou classement. Sans ces props, rendu et comportement identiques à aujourd'hui dans `RunDetailView`.

- [ ] **Étape 1 :** tests : `proposal-diff.test.ts` couvre déjà le format ; ajouter dans ce fichier un cas « aperçu réel d'une proposition Notion du run de preuve de #38 » (texte copié dans le test) rendu sans perte (concaténation des `raw` + champs = texte d'origine, à l'espace près).
- [ ] **Étape 2 :** implémenter ; **Étape 3 :** `npm run typecheck`, page d'un run `A_VALIDER` inchangée à l'écran (faux claude). **Étape 4 :** commit `feat(#41): aperçu diff des propositions, rappels de décision`.

### Task 6 — Lot F : L'écran `/decider`

**Fichiers :** C `web/src/decide.tsx` (`DecideProvider`, `useDecide()` : même rechargement que `inbox.tsx`, flux SSE, 500 ms ; porte aussi le lot en cours pour qu'un changement d'écran ne le coupe pas), C `web/src/components/DecideView.tsx`, `DecideList.tsx`, `DecideItem.tsx`, `DecideBatchBar.tsx`, `DecideTrace.tsx`, C `web/src/decide.css`, C `web/src/components/skeletons/DecideSkeletons.tsx`, C `web/src/skeletons/decideTemplates.ts`, C `test/skeleton-templates-decide.test.ts` (modèle : `test/skeleton-templates-lists.test.ts`).

**Comportement (maquette, D187, D189, D194, D207 à D209) :**
- Groupes dans l'ordre `DECIDE_ORDER`, titres « Questions », « Propositions », « Révisions à valider », « Recettes » ; groupe vide masqué ; plus ancien d'abord ; « en retard depuis n jours » au-delà de `oubli_jours` (persona) ; puce de sujet ; en tête « n à décider · m en retard ».
- ≥ 820 px : deux volets (liste compacte, élément ouvert à droite), J et K, l'élément suivant s'ouvre après une décision. < 820 px : liste unique, un seul élément déplié sur place.
- Corps : question → `QuestionsPanel` (lot E) ; proposition → `Proposals` ; révision → résumé, lien vers le run, « Classer » et « Valider la révision » (désactivé si `validatable` faux) ; recette → résumé du CR, « Ouvrir la fiche » (fichier produit, ADR-0033, route `outputs/:n/open` existante), lien vers le run, « Classer » et « Recette faite ». Rien n'est extrait du CR (D219).
- Case à cocher sur chaque élément, ouvert ou non (D185) ; barre de sélection collée en bas : « Classer n », « Refuser n », « Autoriser n » (`gestureTargets`), libellés courts sous 560 px. Premier clic : récapitulatif (`planBatch` : nombre de suites, outils par serveur, aperçus non ouverts, éléments hors geste) ; il reste ouvert jusqu'à « Confirmer » ou Échap ; second clic : `runBatch`. Résultat ligne par ligne (Partie, Faite, Validée, Refusée, Classée, Erreur) à la place de la barre ; une ligne en erreur garde l'élément, décoché.
- Après une décision : l'élément se replie et s'efface en 200 ms, les suivants remontent (Motion, hauteur et opacité, sans rebond) ; trace d'une ligne en tête avec « Annuler » quand le geste s'annule (DELETE `decision` ou `recette` sur `decideOn`), « Voir la suite » après une autorisation ou une réponse.
- `?run=<id>` : ouvre et fait défiler l'élément ; absent de la file → trace « Ce run n'attend plus de décision » + lien vers le run.
- Squelette : `SkeletonZone` + `DecideSkeletons` aux vraies classes de `decide.css`, titres de groupe en dur (ADR-0036).

- [ ] **Étape 1 : tests d'abord.** `skeleton-templates-decide.test.ts` : chaque classe de `DECIDE_TEMPLATES` existe dans `decide.css` ; `decide.css` sans couleur en dur ni `infinite` (complète `skeleton-css.test.ts`).
- [ ] **Étape 2 :** implémenter. L'écran n'a pas encore de route : le vérifier par un montage temporaire non commité, ou attendre H.
- [ ] **Étape 3 :** `npm run typecheck`, `npm run build`. **Étape 4 :** commit `feat(#41): écran de la file à décider`.

### Task 7 — Lot G : Le lien du panneau Notion mène à la file

**Fichiers :** M `web/src/notionLinkModel.ts:78,163` (champ `runTo: string | null` ; `a-decider` → `decidePath(runId)`, libellé « Décider ») , M `web/src/components/NotionLink.tsx:163,215` (`line.runTo ?? runPath(line.runId)`), M `test/notion-link-model.test.ts`.

- [ ] **Étape 1 :** tests : `a-decider` donne `runTo === '/decider?run=<id>'` ; les autres états gardent `runTo: null` (lien vers le run). **Étape 2 :** FAIL, implémenter, PASS. **Étape 3 :** commit `feat(#41): « Décider » du panneau Notion vers /decider`.

`src/subjects/notion-link.ts` ne change pas : il donne déjà l'id du run.

### Task 8 — Lot H : Branchement (après la fusion de #101)

**Avant de commencer :** `git fetch && git rebase origin/main`, un seul agent sur ces fichiers.

**Fichiers :** M `web/src/routes.ts` (`{ name: 'decide'; run: string | null }`, `/decider` et `/decider/`, `run` lu dans la query string) ; M `web/src/App.tsx` (`DecideProvider` à côté d'`InboxProvider`, route) ; M `Header.tsx` (onglet « Décider » juste après Accueil, losange magenta quand `total > 0` ; compteurs dans l'ordre en cours · à décider · à relire · pannes ; « à décider » = `total`, lien `/decider` ; « à relire » = `rereadOutsideQueue`) ; M `HomeAnnunciator.tsx` (voyant « À valider » → « À décider », compte la file, sous-titre des en retard, lien `/decider`) ; M `HomeInbox.tsx` (les cases « CR à répondre » et « Propositions à valider » cèdent la place à une ligne « n à décider → ») ; M `InboxView.tsx` (lignes de décision vers `decidePath(id)`) ; M `palette.ts` (entrée « Décider ») ; M `inbox.tsx` si le compte « à relire » doit y vivre ; C `test/routes-decide.test.ts`, M `test/palette-commands.test.ts`.

- [ ] **Étape 1 : tests d'abord** : `parseRoute('/decider')`, `('/decider/')`, `('/decider?run=x')` via la fonction de lecture de la query, id mal encodé → `run: null` ; entrée de palette présente. **Étape 2 :** implémenter. **Étape 3 :** suite de ces fichiers plus `test/palette.test.ts test/home-subjects.test.ts` : PASS ; `npm run build`. **Étape 4 :** commit `feat(#41): onglet Décider, compteur et voyant à décider`.

### Task 9 — Lot I : Polish et documentation

- [ ] **Polish impeccable** (skill `impeccable`, direction de `DESIGN.md`) sur `/decider` : deux thèmes, 375 / 820 / 1440 px, focus visibles, cibles de 44 px au pouce, noms d'outils MCP coupés n'importe où (jamais tronqués), repli et mouvement réduit. Corrections dans les fichiers du lot F seulement.
- [ ] **Après #101 :** `docs/guide-utilisateur.md` (écran « Décider » : file, gestes, lot et garde-fou, recette faite, annuler), `docs/PRD.md` (concept « À décider », rôle `fournit: recette`, exigence de la file), `DESIGN.md` (file, barre de sélection, récapitulatif, diff, trace, repli). ADR-0038 relue et passée à « Acceptée » (D216 à D219 tranchées le 27 novembre 2026).
- [ ] Commit `docs(#41): guide, PRD, DESIGN et ADR-0038`.

### Task 10 — Lot J : Vérification à l'écran

Serveur de vérification sur le port **4796**, `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR` et `AGENTICOS_SUBJECTS_DIR` temporaires, `AGENTICOS_CLAUDE` = faux claude, registre = fixture du lot A. Jeu : 2 questions, 3 propositions (dont une sans session), 2 révisions (dont une chaîne en échec), 2 recettes, un sujet avec une étape `fait`.

- [ ] Clair, sombre, 375 px, 820 px, 1440 px : groupes, ordre, retard, puces, deux volets, J/K.
- [ ] Un geste de chaque type, puis « Annuler » ; un lot Autoriser 3 avec une proposition réécrite entre récapitulatif et envoi (ligne Erreur) ; Échap ferme le récapitulatif ; double clic sur Confirmer.
- [ ] `/decider?run=` d'un run décidé ; lien du panneau Notion ; compteurs de la barre et voyant de l'accueil cohérents avec `/api/decide` et `/api/inbox`.
- [ ] Réseau ralenti (DevTools) : squelette après 150 ms, fondu à l'arrivée, fixe en mouvement réduit.
- [ ] Arrêter le serveur et le navigateur à la fin (mémoire « process laissés »).

### Task 11 — Lot K : Revue finale (opus)

- [ ] Revue de code et de sécurité de toute la branche, sous-agent **opus** : contrats des routes, `decideOn` des révisions, aucune donnée de CR dans un appel autre que les routes existantes, `recetteMarkOf` sur fichier modifié à la main, propriété des fichiers respectée, `git diff origin/main -- src/runs src/runners src/cli.ts prompts test/fixtures/m5` vide. Corrections dans le même lot de travail.

### Task 12 — Lot L : CI locale et PR

- [ ] `npm run ci` seule, veille bloquée (`request_keep_awake`), après la revue et ses corrections ; verte avant le push. Une PR pour #41, à jour de `main`. `graphify update .`. Issue #41 : commentaire de fin (fait, reste, décisions, blocages), statut du projet.

### Task 13 — Lot M : Run réel après livraison (D202)

- [ ] Après fusion et mise en production (mémoire « Livraison en production » : worktree hors OneDrive, pull, build, redémarrage hors créneaux).
- [ ] Sur un sujet local de test « [test iZy OS] boîte à décider », « Proposer dans Notion » (action haiku, environ 0,03 $) : le run `A_VALIDER` paraît dans `/decider`, avec son aperçu diff. Arnaud décide depuis `/decider` ; « Autoriser » (écriture dans Notion) seulement sur son accord explicite, sinon « Refuser ». Lire `permission_denials` dans le CR de la suite. Arnaud archive l'item s'il a été créé.
- [ ] Proposer à Arnaud, à part, la ligne `fournit: recette` de `product-recette` dans le manifeste d'AgentPO (texte prêt, jamais écrite sans accord).
