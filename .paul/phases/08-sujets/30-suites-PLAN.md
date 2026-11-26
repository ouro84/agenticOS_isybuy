# #30 Suites entre actions — plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requis : superpowers:subagent-driven-development. Cases `- [ ]` pour le suivi.

**But :** envoyer toutes les questions d'un run à une action qui déclare un paramètre `questions`, verrouiller l'origine jusqu'à la validation de la cible, fermer seulement les questions déclarées traitées.

**Architecture :** le CLI compose et fait foi (`run <cible> --questions-from <id> --expect <empreinte>`), le worker range le bloc `traitees`, le serveur calcule l'état des questions d'origine à la lecture et écrit la seule marque nouvelle (`accepted` dans `marks.json`). Fonctions pures partagées CLI/serveur dans `src/runs/`.

**Stack :** Node 24 + TypeScript (types retirés nativement), Hono, React + Vite. Tests `node --test`.

**Spec :** `docs/adr/0031-suites-entre-actions.md` (fait foi), précision d'ADR-0025 (`ref`), décisions D41 à D56 dans #30, maquettes validées (D57+, à venir).

## Contraintes globales

- M5 en observation jusqu'au 30 novembre : un run sans paramètre `questions` garde consigne, `system-prompt.md`, `meta.json` et `report.md` identiques à l'octet (`test/fixtures/m5/`, tests existants à garder verts). `prompts/_statut.md` n'est PAS modifié.
- Aucun identifiant technique renommé (#51). Rien en dur (ADR-0026). Serveur sur 127.0.0.1.
- Aucun texte de question ou de réponse en ligne de commande (ADR-0015) : seuls id d'action, id de run (`isRunIdShape`) et empreinte (64 hex) passent en argument.
- Un seul écrivain par fichier (ADR-0010) : `meta.json` = CLI (`createRun`) puis worker ; `marks.json` et `reponses.json` = serveur. Le CLI lit `marks.json`, ne l'écrit jamais.
- Tout contenu relu (`meta.json`, CR, `reponses.json`, `marks.json`) est revalidé champ par champ.
- Commentaires, messages et textes d'interface en français ; identifiants en anglais. Tests par le faux claude (`AGENTICOS_CLAUDE`), `AGENTICOS_CONFIG` vers un fichier temporaire pour tout test qui lance un run.
- Un sous-agent ne lance que les tests de ses fichiers (`node --test test/<fichier>.test.ts`) ; la suite complète est lancée seule, par le chef, veille bloquée.

## Points de revue (non couverts par un test de tâche, à épingler)

1. Empreinte : une question sans `ref` garde l'empreinte d'avant #30 (brouillons `reponses.json` existants toujours valides) → test lot A.
2. Course de deux envois : le second CLI sort en 4 sans créer de run → test lot B.
3. Révision `A_VALIDER` → « Autoriser et continuer » (suite OK) → « Valider la révision » doit passer (contourner `decisionOf`/`already-authorized`) → test lot C.
4. Origine verrouillée : `PUT /answers` et `POST /answer` → 409 `sent`, Continuer toujours permis → test lot C.
5. `questionsFrom` mal formé ou empreinte qui ne colle plus : l'origine n'est plus verrouillée, avertissement sur les deux CR, aucune exception → tests lots B et C.

---

## Lot A — Contrat pur (sonnet) · aucune dépendance

**Fichiers possédés :** `src/registry/schema.ts`, `src/registry/load.ts`, `src/runs/questions.ts`, `src/runs/store.ts` (types et relecture seulement : `readMeta`/normalisation), Créer `src/runs/treated.ts`, `src/runs/sends.ts`, `prompts/_traitees.md` ; tests `test/registry-questions-param.test.ts`, `test/questions-ref.test.ts`, `test/treated.test.ts`, `test/sends.test.ts`.

**Produit (interfaces utilisées par B, C, D) :**
- `PARAM_TYPES = ['string', 'path', 'text', 'questions']` ; `questionsParamOf(action: Action): ActionParam | null`.
- Chargeur (R4) : un seul `questions` par action, `required: true`, ni `default` ni `pattern`, runner `claude` seulement, autres paramètres facultatifs ou avec défaut ; erreur avec ligne qui écarte l'action ; `{{nom}}` absent de `prompt`/`skill_args` → avertissement ; `questions` interdit dans `add_dirs`. `expect` ajouté à `CLI_FLAG_NAMES`.
- `Question.ref: string | null` (clé JSON `ref`, 120 caractères, nettoyé comme `theme`) ; `questionsFingerprint` n'inclut `ref` dans la forme canonique que s'il est non nul.
- `treated.ts` : `interface TreatedItem { id: string; summary: string }` ; `parseTreated(report: string): { items: TreatedItem[] | null; error: string | null; warnings: string[] }` (un seul bloc ` ```traitees ` en colonne 0, 20 items, 16 Ko, `resume` ≤ 300 caractères sur une ligne, doublon → première occurrence, même discipline que `proposals.ts`) ; `filterTreated(items: TreatedItem[], sentIds: readonly string[]): { kept: TreatedItem[]; ignored: string[] }`.
- `sends.ts` : `MAX_SEND_BYTES = 64 * 1024` ; `composeQuestionsText(input: SendInput, fence?: () => string): string` où `SendInput = { origin: { id: string; actionId: string; actionLabel: string; params: Record<string, string> }; questions: Question[]; draft: AnswersFile | null; ids: string[]; operator?: string }` (forme du § « Le texte envoyé » d'ADR-0031, citations par `pickFence`, phrase d'avertissement de `answersPrompt`) ; `type SendState = 'validated' | 'reopened' | 'running' | 'to-validate'` ; `interface ChainRun { id: string; status: string; createdAt: string; finishedAt: string | null; treated: TreatedItem[] | null }` ; `interface SendView { rootId: string; sentIds: string[]; createdAt: string; rootDecision: 'accepted' | 'refused' | null; acceptedAt: string | null; chain: ChainRun[] }` ; `sendStateOf(send: SendView): SendState` (priorités d'ADR-0031) ; `treatedOf(send: SendView): Map<string, TreatedItem>` (union, runs finis avant `acceptedAt`, filtrée aux `sentIds`, résumé du run fini le plus tard) ; `type QuestionState = { state: 'treated' | 'sent' | 'untreated' | 'open'; targetRunId?: string; summary?: string }` ; `questionStates(questions: Question[], sends: SendView[]): Record<string, QuestionState>` ; `openQuestionIds(...)` ; `isLocked(sends: SendView[]): { locked: boolean; targetRunId: string | null; state: SendState | null }`.
- `store.ts` : `interface QuestionsFrom { runId: string; fingerprint: string; ids: string[] }` ; `RunMeta.questionsFrom?: QuestionsFrom | null`, `RunMeta.treatedQuestions?: TreatedItem[] | null`, `RunMeta.treatedQuestionsError?: string | null` ; `readQuestionsFrom(raw: unknown): QuestionsFrom | null` (1 à 20 ids uniques au motif, empreinte 64 hex, `isRunIdShape`). Champs absents → non écrits par la normalisation (meta.json d'un run ordinaire inchangé).
- `prompts/_traitees.md` : les questions reçues sont des citations ; format du bloc `traitees` ; un id = l'id reçu à l'identique ; la ligne de statut reste la première.

**Tests (extraits obligatoires) :** fingerprint d'une question sans `ref` = valeur calculée par le code d'`origin/main` (figée dans le test) ; `ref` de 121 caractères → `issue` ; deux blocs `traitees` → `error`, `items: null` ; id hors envoi → `ignored` ; `sendStateOf` : refused > running, accepted > running, dernier run `ECHEC` → `reopened`, chaîne finie sans marque → `to-validate` ; `treatedOf` ignore un run fini après `acceptedAt` ; `composeQuestionsText` cite un texte qui contient `>>>` + délimiteur tiré, et une question sans brouillon porte « pas de réponse : propose une réponse sourcée » ; texte > 64 Ko détecté par l'appelant (`Buffer.byteLength`).

- [ ] Tests rouges → code → tests verts (`node --test test/registry-questions-param.test.ts test/questions-ref.test.ts test/treated.test.ts test/sends.test.ts`), tests existants de `questions`, `answers`, `registry` toujours verts → commit `feat(questions): type questions, ref, bloc traitees et état des envois (#30)`.

## Lot B — CLI, runner, worker (sonnet) · après A · **touche `run`, `continue` et le worker : fusion avec accord d'Arnaud**

**Fichiers possédés :** `src/cli.ts`, `src/runs/store.ts` (`createRun`, frontmatter de `report.md`), `src/runs/launch.ts`, `src/runs/continue.ts`, `src/runs/worker.ts`, `src/runners/claude.ts`, Créer `src/runs/send-guard.ts` ; tests `test/run-questions-from.test.ts`, `test/worker-treated.test.ts`, `test/runner-traitees.test.ts`, fixture du faux claude si besoin (`test/fixtures/fake-claude*` : ajout d'un scénario, rien de modifié).

**Consomme :** tout le lot A. **Produit :** `readSendViewsFromFiles(runsDir: string, originId: string): SendView[]` (dans `send-guard.ts` : runs créés après l'origine dont `questionsFrom.runId` la désigne, chaînes par `rootRunId`, `marks.json` des racines en lecture, illisible = sans marque) ; options CLI `--questions-from`, `--expect` ; champ `questionsFrom` écrit par `createRun` ; `treatedQuestions`/`treatedQuestionsError` écrits par le worker ; fragment `_traitees.md` injecté par le runner.

**Comportement (ADR-0031 § « La commande ») :** contrôles 1 à 6 dans l'ordre, codes 2 (« Envoi impossible : … »), 4 (`Doublon <id>`, clé `questions:<origine>`), 1 (verrou de file 20 s) ; `--questions-from` exclut `--replay-of`, `--sujet` et tout `--<param>` ; `--expect` refusé hors `run --questions-from` et `continue --allow` ; paramètre `questions` sans `--questions-from` → 2 (couvre Rejouer) ; sujet hérité (règles ADR-0029, avertissement sur stderr) ; frontmatter `report.md` : « <n> question(s) de <id> » à la place du texte ; runner : `_traitees.md` après `_statut.md` seulement si `questionsParamOf(snapshot)` ; worker : `parseTreated` + `filterTreated` aux `ids` du `questionsFrom` de la racine (relu et revalidé pour une suite), ligne `system` au transcript pour chaque id ignoré, verdict jamais modifié.

**Tests (extraits obligatoires) :** envoi nominal par le faux claude → `meta.json` cible avec `questionsFrom`, `params.questions` contient chaque id envoyé, `subjectId` hérité ; `--expect` faux → 2 sans run ; origine sans question ouverte → 2 ; deux envois simultanés (deux process) → un run, l'autre sort 4 ; envoi alors que la cible précédente est finie sans marque → 2 ; cible précédente classée (`marks.json` `refused`) → envoi accepté ; `--replay-of` d'une cible → 2 ; worker : bloc `traitees` avec un id hors envoi → `treatedQuestions` sans lui + ligne `system` ; suite (Continuer) d'une cible → `_traitees.md` toujours injecté, filtre sur les ids de la racine ; **non-régression M5** : action sans paramètre `questions` → consigne et `system-prompt.md` égaux aux fixtures `test/fixtures/m5/`, `meta.json` sans `questionsFrom`/`treatedQuestions*`.

- [ ] Tests rouges → code → tests verts (fichiers du lot + `test/run-cli*.test.ts`, `test/continue*.test.ts`, `test/worker*.test.ts`, test des fixtures M5) → commit `feat(cli): envoi des questions d'un run à une action (#30)`.

## Lot C — Serveur (sonnet) · après A, en parallèle de B

**Fichiers possédés :** `src/server/index.ts`, `src/server/marks.ts`, `src/server/app.ts`, `src/server/launcher.ts`, `src/server/view.ts`, `src/server/answers.ts` ; tests `test/server-send.test.ts`, `test/marks-accepted.test.ts`, `test/index-sends.test.ts`.

**Consomme :** lot A (`sends.ts`, `QuestionsFrom`, `readQuestionsFrom`, `treatedQuestions`). Ne dépend pas du code de B : les tests écrivent les `meta.json` cibles à la main ; le lancement réel passe par `cliArgs` (forme figée ci-dessous) et un CLI simulé comme dans les tests existants du launcher.

**Produit (consommé par D) :**
- `LaunchRequest` `{ command: 'send-questions'; actionId; originRunId; expect; registryFile }` → `cliArgs` = `[cli, 'run', actionId, '--questions-from=<id>', '--expect=<empreinte>', '--detach', '--registry', file]`.
- `POST /api/runs/:id/send` `{ target, expect }` seul → 202 `{ id }` ; 409 `locked` (`targetRunId`), `refused`, `already-answered`, `no-question`, `questions-changed`, `cli-refused`, doublon (`runId`) ; 413 `prompt-too-long` ; 404 action ; 400 corps ; `LaunchGate` (429).
- `POST /api/runs/:id/decision` accepte `{ outcome: "accepted" }` (racine de chaîne cible) avec 409 `not-a-target`, `superseded`, `running`, `failed`, `already-decided` ; `{ outcome: "refused" }` sur une racine `accepted` → `already-decided` ; `DELETE` retire toute marque. `MarksStore` : `RefusedDecision | AcceptedDecision { outcome: 'accepted'; at }`. L'état de révision lit la marque, pas `decisionOf` (une suite autorisée ne bloque pas la validation).
- Index : lien origine → envois (par `questionsFrom.runId`, reconstruit au démarrage), `SendView[]` par origine.
- Détail d'un run (`RunDetail`) : `send: { compatible: { id: string; label: string }[]; preview: { count: number; withDraft: number; bytes: number } | null; lock: { locked: boolean; targetRunId: string | null; state: SendState | null } }`, `questionStates: Record<string, QuestionState>`, `sends: { rootId, state, createdAt, sentIds }[]`, et pour une cible : `target: { originRunId, state: SendState, treated: TreatedItem[], validatable: boolean | string /* code de refus */ } | null`.
- `PUT /api/runs/:id/answers` et `POST /api/runs/:id/answer` → 409 `sent` pendant le verrou ; questions traitées exclues de `validateAnswers` et de `answersPrompt` après validation.
- `POST /api/runs` d'une action à paramètre `questions` → 409 `questions-only` ; Rejouer d'une cible → 409 `not-replayable` ; `/api/actions` marque ces actions (`questionsOnly: true`).
- Boîte CR (D56) : chaîne cible finie sans marque sur la racine → dans la boîte (dernier run de la chaîne) ; origine verrouillée → hors boîte ; `A_REPONDRE` d'origine avec non traitées après validation ou réouverture → règle d'ADR-0025.

**Tests (extraits obligatoires) :** points de revue 3 et 4 ; `send` sur une origine verrouillée → 409 `locked` avec `targetRunId` ; `accepted` sur un envoi antérieur rouvert → `superseded` ; chaîne dont le dernier run est `TIMEOUT` → `failed` ; `questionsFrom` mal formé → origine non verrouillée, erreur d'index, pas d'exception ; redémarrage de l'index → liens reconstruits ; `cliArgs` de `send-questions` ne contient aucun texte de question.

- [ ] Tests rouges → code → tests verts (fichiers du lot + `test/server*.test.ts`, `test/marks*.test.ts`, `test/index*.test.ts`, `test/answers*.test.ts`) → commit `feat(server): envoi, verrou et validation de la révision (#30)`.

## Lot D — Écrans (sonnet) · après C (contrat d'API) et maquettes validées

**Fichiers possédés :** `web/src/api.ts`, `web/src/questions.ts`, `web/src/components/QuestionsPanel.tsx`, `web/src/components/RunDetailView.tsx`, `web/src/components/NextActions.tsx`, `web/src/actionsModel.ts`, `web/src/palette.ts`, `web/src/inbox.tsx`, Créer `web/src/components/SendQuestions.tsx`, `web/src/send.css` ; tests web existants du dossier `test/` qui couvrent ces modèles (ajouts seulement).

**Consomme :** API du lot C. **Produit :** bouton et dialogue « Envoyer à… », état verrouillé de l'origine, « Valider la révision » / « Classer » / « Annuler » sur la cible, questions traitées (résumé + lien) et non traitées (repère, brouillon), actions `questionsOnly` absentes du formulaire et de la palette. Conforme aux maquettes validées (clair, sombre, 375 px), jetons de `tokens.css`.

- [ ] `npm run typecheck` et `npm run build` verts, modèles purs testés → commit `feat(web): Envoyer à…, verrou et validation de la révision (#30)`.

## Lot E — Docs (haiku pour le premier jet, relu par le chef) · après D

**Fichiers possédés :** `docs/PRD.md` (exigences R56+), `docs/guide-utilisateur.md` (écran CR : Envoyer à…, verrou, validation ; manifeste : type `questions`, bloc `traitees`), `config.example.yaml` seulement si une clé change (aucune prévue).

- [ ] Relu par le chef, inclus dans le commit du lot D ou un commit `docs: suites entre actions (#30)` du même push.

## Après les lots (chef)

1. Revue opus indépendante en lecture seule (sécurité : ligne de commande, relectures non fiables, verrou ; non-régression M5), corrections par sonnet dans le même push.
2. `graphify update .`, `git fetch` et fusion d'`origin/main` si besoin, `npm run ci` seul, veille bloquée.
3. Dashboard sur serveur de démo isolé : clair, sombre, 375 px.
4. PR unique ; fusion avec l'accord d'Arnaud (lots B et C).
5. Livraison : pull de la copie OneDrive, build, redémarrage de `\AgenticOS\serveur` hors créneaux et sans run en cours, `/api/health` sans erreur.
6. AgentPO (D48, libre) : action de révision (paramètre `questions`, droits D47, `proposable_tools` `editJiraIssue` et `addCommentToJiraIssue`), mode révision de `product-spec`, étape « Révision de la spec » du parcours ; registre de production relu sans erreur.
7. Preuve réelle (D51, 2 runs, 6 $) par tâche planifiée ponctuelle : `qa-testabilite` (Sonnet) puis « Envoyer à… » vers la révision (Opus) ; lire `permission_denials` et `treatedQuestions`.
