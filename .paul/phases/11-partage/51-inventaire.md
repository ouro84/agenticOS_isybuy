# Inventaire #51 — noms techniques à renommer

9 décembre 2026, trois sous-agents en lecture seule (code, docs, AgentPO et poste). Décisions : `51-grilling.md`.

## #51 – Inventaire code et configuration : « agenticos » → « iZy OS »

Lecture seule, branche main (36f7e19). Périmètre : tout sauf `docs/`, `.paul/`, `graphify-out/`, `package-lock.json` (nom seulement), `.impeccable/`.
Total brut : 1772 lignes (git grep, casse libre) = 545 hors `test/` + 1227 dans `test/` (158 fichiers). `package-lock.json` : `name: "agenticos"` L2, L8 et `bin.agenticos` L16 (3 lignes).
Aucun `.agenticos/` à la racine du dépôt ; `providers/brief-matinal` ne cite aucun nom. La chaîne `agenticOS_isybuy` n'apparaît dans AUCUN code : seulement `CLAUDE.md:1` et `CLAUDE.md:17` (URL repo). `git fetch` du code (`src/cloud/pack.ts:91`) vise `origin` sans nom de repo. Pas d'avis de mise à jour qui cite le nom.

Note : « iZy OS » est déjà le nom d'affichage dans l'UI (`web/index.html:14` titre, `web/src/provider.ts:9` OS_LABEL, `transport.ts:5`, `Show-Toast.ps1:143`, `schedule/command.ts:16` TASK_DESCRIPTION, `prompts/_statut.md:1` ; 63 fichiers src/web/scripts contiennent « iZy OS »). Le renommage de l'identité interne est donc le reste.

### 1. Nom du CLI et binaire
- `package.json:2` name `agenticos` ; `package.json:11` `bin: { agenticos: "bin/agenticos.js" }` ; `package-lock.json:2,8,16`.
- `bin/agenticos.js` (nom de fichier + 1 ligne : `import '../src/cli.ts'`).
- `src/cli.ts:52` USAGE « Usage : agenticos <commande> [options] » ; ~25 messages d'usage/erreur « agenticos <cmd> … » dans `src/cli.ts` (L371, 555, 577, 600, 625, 645, 665-666, 793, 1011, 1029…), `src/autonomy/command.ts:31`, `src/federation/command.ts:22`, `src/schedule/cli.ts:51`, `src/runs/worker.ts:121`, `src/suggestions/list.ts:206,213`.
- Exposition sur le PATH : seulement par `npm link` (shim `%APPDATA%\npm\agenticos.cmd`), facultatif. Contrôle `npm-link` dans `scripts/Test-Station.ps1:371-390` (cherche `%APPDATA%\npm\agenticos.cmd` et `npm\node_modules\agenticos`, L251-254, 377, 383) ; le code dit lui-même « facultatif : la procédure appelle src\cli.ts ».
- Dossiers de worktrees dans `.claude/launch.json` : nom de config `agenticos` (L5) et chemins `C:/dev/agenticos-9|83|131` (L36, 50, 58, 60, 77, 85, 87). Fichier modifié non commité au départ (`git status`).

### 2. Commandes `agenticos …` construites ou lancées par le code
Compte approx. hors tests : 181 lignes. Point important : AUCUN code ne lance le binaire `agenticos`. Tout appelle `node src/cli.ts` :
- `src/server/launcher.ts:14` `CLI_PATH = path.join(AGENTICOS_ROOT,'src','cli.ts')` ; `:667` `spawn(process.execPath, args…)`.
- `src/runs/launch.ts:28,53` (worker détaché), `src/runs/auto.ts:38,225` (`agenticos continue --auto`), `src/cloud/retrieve.ts:37,221`.
- Planificateur : `src/schedule/command.ts` `conhost.exe --headless "<node>" "<racine>\src\cli.ts" run <action> [--p=v]` (L45-61) ; scripts `Install-RoutineTask.ps1:9,114,134`.
- Les mentions « agenticos <cmd> » sont donc du TEXTE affiché (usage, toasts, UI web : `web/src/api.ts`, `cloudModel.ts:102` `prepareCommand` produit `agenticos cloud preparer …` affiché à copier, `SubjectsView.tsx:164`, `HistoryView.tsx:478`, `ProvidersPending.tsx:374,401,599`, `CloudBits.tsx:214`, `CreateSubject.tsx:512`, etc.) et commentaires.
- Un seul texte reconnu par le code : `src/schedule/command.ts:239` (message de refus) ; la reconnaissance d'une tâche (`commandShape` L80-86) teste `\node.exe`, `\src\cli.ts`, `run <id>` — pas le nom `agenticos`.
- `src/server/schedule.ts` / `suggestions/list.ts:206,213` préfixent `agenticos ` à une commande suggérée (affichage).
- Règles d'outil `Bash(agenticos …)` : aucune dans `actions.yaml`, `providers/`, `prompts/`, `.claude/`. Aucune consigne `prompts/*.md` ne cite la commande (seul `prompts/sante-connecteurs.md:7` : terme de sonde `zq9x-sonde-agenticos-vide`, valeur libre sans effet persisté).
- Les actions `prune-runs` / `cloud-paquet` passent par `scripts/Invoke-Prune.ps1` / `Invoke-CloudPack.ps1` qui rappellent `node src\cli.ts` (node via `AGENTICOS_NODE`).

### 3. Dossier du Planificateur `\AgenticOS\`
Compte hors tests : toutes les occurrences de la chaîne `\AgenticOS\` sont dans ~20 lignes de code/config.
- `src/config.ts:141` `DEFAULT_TASK_FOLDERS = ['\\AgenticOS\\']` ; `:143` `DEFAULT_SCHEDULE_FOLDER = '\\AgenticOS\\'`.
- `config.example.yaml:54-55,62-63` (taskFolders, scheduleFolder) ; `:15,18,21,24,79,110` exemples `C:\Donnees\AgenticOS\…`, `cloudDrivePath: 'Documents/AgenticOS/state'`.
- `scripts/Get-ScheduleFolder.ps1:3,7` (défaut), `Install-StartupTask.ps1:4,…`, `Install-RoutineTask.ps1:4`, `Start-Server.ps1:6` (commentaires/défaut ; la valeur vient de `Get-ScheduleFolder`).
- `web/src/health.ts:19` `SERVER_TASK_FIX = "Start-ScheduledTask -TaskPath '\\AgenticOS\\' -TaskName serveur"` (valeur EN DUR, affichée comme correctif : ne lit pas `scheduleFolder`).
- `web/src/planningApi.ts:11` (commentaire d'exemple).
- Noms de tâches : `serveur` (Install-StartupTask) et `<ActionId>` (Install-RoutineTask) ; descriptions « AgenticOS : agenticos run … » (`Install-RoutineTask.ps1:146,158`, `Install-StartupTask.ps1:259`). `TASK_DESCRIPTION` déjà « iZy OS ».
- Impact : le dossier est dans le Planificateur Windows, pas sous contrôle du dépôt. Changer le défaut sans migrer les tâches existantes fait disparaître les tâches (planifiées + `serveur` de démarrage) de la lecture ; `config.yaml` du poste peut surcharger (`taskFolders`, `scheduleFolder`).

### 4. Variables d'environnement `AGENTICOS_*` (40 noms distincts)
« Pose » = qui écrit la variable. Lecteur = code de prod (src/scripts/web) sauf mention.
Config / chemins (posées par l'utilisateur ou les tests ; jamais par le code) :
- `AGENTICOS_CONFIG` : lit `src/config.ts:240,247,252`, `scripts/Get-ScheduleFolder.ps1`. Pose : utilisateur/tests (36 fichiers de test).
- `AGENTICOS_RUNS_DIR` : lit `src/runs/store.ts:254`, `runs/toast.ts:72`, `server/serve.ts:100`, `launcher.ts:644` (laissée passer). Pose : tests (67 fichiers) ; aussi serveur isolé de vérification.
- `AGENTICOS_STATE_DIR` : lit `src/runs/store.ts:263`, `autonomy/file.ts`, `federation/consent-file.ts` (commentaires). Pose : tests (35).
- `AGENTICOS_SUBJECTS_DIR` : lit `src/subjects/store.ts:57`, `serve.ts:196`. Pose : tests (20).
- `AGENTICOS_LOCK_DIR` : lit `src/runs/lock.ts:51`. Pose : tests (54).
- `AGENTICOS_PERSONA_FILE` : lit `src/server/persona.ts:144`, `serve.ts:161`. Pose : tests (2).
- `AGENTICOS_TASK_FOLDERS` : lit `src/server/schedule.ts:199`, `serve.ts:78`. Pose : tests (4).
- `AGENTICOS_DIST_DIR` : lit `src/server/serve.ts:53`. Pose : tests (1).
- `AGENTICOS_PREAMBLE` / `AGENTICOS_SKILL_PREAMBLE` : lit `src/runners/claude.ts:17,45`. Pose : tests (2 / 1).
Faux claude et garde-fous (tests) :
- `AGENTICOS_CLAUDE` : lit `src/runners/claude.ts:121,155`, `runs/toast.ts:71`, `serve.ts:100,101`. Pose : tests (36) et `.github/workflows/ci.yml:27` (CI : exe inexistant).
- `AGENTICOS_NO_TOAST` (`toast.ts:69`, `serve.ts`), `AGENTICOS_TOAST_FORCE` (`toast.ts:70`, citée `CLAUDE.md:61`), `AGENTICOS_NO_LOGIN_PROBE` (`serve.ts:99`), `AGENTICOS_SCHEDULER_REAL` (`server/schedule.ts:128`), `AGENTICOS_DIAG_APP` (`scripts/Test-Station.ps1:221`), `AGENTICOS_TEST_DUMP` (AUCUN lecteur prod : seulement fixtures de test `test/fixtures/scripts/cli-env.mjs`, `cli-authorize.mjs` + 3 tests).
Réglages de délais (lues en prod, posées par tests) : `AGENTICOS_MAX_RUNS` (`runs/queue.ts:40`, mention `web/src/actionsModel.ts:12`), `AGENTICOS_QUEUE_POLL_MS`, `AGENTICOS_QUEUE_MAX_WAIT_MS`, `AGENTICOS_STOP_POLL_MS` (`queue.ts:41-44`, `worker.ts`), `AGENTICOS_STDIN_TIMEOUT_MS` (`src/cli.ts:742`).
Posées par le code de prod (protocole interne process parent -> enfant) :
- `AGENTICOS_RUN_ID` : posée `src/runs/worker.ts:371` (script/runner) ; lue `src/cli.ts:984`, `runs/retention.ts`, fixture `cinq-secondes.ps1`. Part dans l'environnement des scripts d'action (contrat externe : un script d'un fournisseur pourrait la lire).
- `AGENTICOS_NODE` : posée `worker.ts:381` ; lue `scripts/Invoke-Prune.ps1:26`, `Invoke-CloudPack.ps1:25`.
- `AGENTICOS_PARENT_PID` : posée `scripts/Start-Server.ps1:77` ; lue `server/serve.ts:314`, effacée `launcher.ts:647`, `runs/auto.ts:222`.
- `AGENTICOS_PREPARE_DIR` : posée `runners/prepare.ts:108` ; lue par le script de préparation d'un fournisseur (contrat externe ; fixture `test/fixtures/prepare/prepare.ps1:6`).
- `AGENTICOS_SCRIPT`, `AGENTICOS_SCRIPT_ARGS` : posées et lues dans `src/runners/script.ts:19-21,55-56` (le même fichier fabrique le wrapper PowerShell ; aussi variable PS locale `$agenticosArgs`).
- `AGENTICOS_OPEN_PATH` (posée `server/open.ts:278`, lue `scripts/Open-File.ps1:22`), `AGENTICOS_REVEAL_PATH` (posée `open.ts:281`, lue `Show-InExplorer.ps1:31`), `AGENTICOS_REVEAL_ROOT` (posée `server/app.ts:2297`, lue `Show-InExplorer.ps1:46`).
- Toast (posées `src/runs/toast.ts:110-152`, lues `scripts/Show-Toast.ps1:95-143`) : `AGENTICOS_TOAST_RUN_ID`, `_STATUS`, `_LABEL`, `_CAUSE`, `_RESUME`, `_PORT`, `_AUTO`, `_KIND`, `_CAP`.
Identifiant de code (pas une variable d'env) : `AGENTICOS_ROOT` = constante TS exportée `src/config.ts:21`, ré-exportée `runs/store.ts:42`, 45 lignes dans src (14 fichiers prod). Renommer = refactor d'identifiant, sans effet externe.
Aucun `.env`. Total 195 lignes `AGENTICOS_` hors tests, 619 dans les tests.

### 5. Dossier de configuration `%USERPROFILE%\.agenticos\` et `AGENTICOS_CONFIG`
- `src/config.ts:1,242` `path.join(home(),'.agenticos','config.yaml')` ; `:247` libellé, `:252` commande `notepad "$env:USERPROFILE\.agenticos\config.yaml"` (affichée à l'utilisateur, `agenticos config`).
- `config.example.yaml:3,5` ; `scripts/Get-ScheduleFolder.ps1:7` (lit aussi ce fichier), `scripts/Invoke-Prune.ps1:10`.
- Persisté : le fichier réel `%USERPROFILE%\.agenticos\config.yaml` sur le poste d'Arnaud (hors dépôt). Un renommage du dossier sans repli sur l'ancien emplacement = config perdue (retour aux défauts : mauvais dossiers runs/sujets/state, mauvais fournisseurs). Les tâches planifiées et le serveur la lisent toutes.
- `AGENTICOS_CONFIG` : voir 4. Sous `node --test` sans cette variable le fichier réel n'est jamais lu (`config.ts:9,237`).

### 6. Convention fournisseur `.agenticos/`
- `src/federation/discover.ts:11` `PROVIDER_MANIFEST = path.join('.agenticos','actions.yaml')` ; `:45` (nom de dossier retiré pour retrouver le fournisseur) ; commentaire L1-3 « `<racine>/<enfant>/.agenticos/actions.yaml` ».
- `src/registry/load.ts:693` `path.basename(parent) === '.agenticos'` -> nom du fournisseur = dossier parent ; sinon `OS_PROVIDER`.
- `config.example.yaml:37,39` (`providers: ['C:\Projets\AgentPO\.agenticos\actions.yaml']`, `providerRoots`).
- Diagnostic du poste (#223) `scripts/Test-Station.ps1:14,443-470` : cherche `<fournisseur>\.agenticos\Test-Station.ps1` et `<fournisseur>\.agenticos\INSTALL.md` (L459-468), le lance avec `-File … -AgenticOS <Root>` (paramètre nommé `-AgenticOS`, L470) et préfixe ses ids par le nom du fournisseur. JSON de sortie `outil = 'agenticos'` (L206, 213, 524) et id de contrôle `cloner-agenticos` (L335).
- `src/station/diagnose.ts` : consomme le JSON de `Test-Station.ps1` (`outil`, `format`). Voir si `outil` est testé (non vérifié en détail ; `test/station-diagnose.test.ts` cite le nom).
- Impact externe : le dépôt AgentPO (et tout fournisseur) porte un dossier `.agenticos/` et un script avec le paramètre `-AgenticOS`. Renommer la convention casse la découverte tant que AgentPO n'est pas migré ; `config.yaml` du poste peut aussi citer `...\.agenticos\actions.yaml` (clé `providers`). Il faut un double nom (compatibilité) ou une migration coordonnée.

### 7. Valeurs persistées sur disque ou en protocole (à risque)
| Valeur | Où | Un renommage casse-t-il l'existant ? |
|---|---|---|
| `provider: "AgenticOS"` (`OS_PROVIDER`) | `src/registry/provider.ts:5` ; écrit dans `runs/<id>/meta.json` (`store.ts:149,358,438,449`, instantané `action.provider`) ; comparée `runs/autoread.ts:37` (maintenance), `web/src/provider.ts:5`, `web/src/actionsModel.ts:355`, filtres d'URL, API | OUI : les runs existants gardent `AgenticOS` ; si la constante change, ils ne sont plus classés « maintenance » ni lus automatiquement, et l'écran Actions/Historique les filtre mal. Le commentaire du code dit « jamais modifiée ». Valeur à garder ou à accepter en double. |
| En-tête HTTP `X-AgenticOS: 1` | garde `src/server/guard.ts:26` (`x-agenticos`) ; émise `web/src/transport.ts:128`, `web/src/api.ts:865` ; 103 lignes de test (28 fichiers) | Pas de donnée persistée. Protocole serveur/front livrés ensemble. Casse seulement un client tiers ou un onglet ouvert pendant le redémarrage (rechargement suffit). Ajouter l'ancien nom en double pendant la transition. |
| Pipes de verrou `\\.\pipe\agenticos-queue-<empreinte>`, `agenticos-prune-…`, `agenticos-subjects-…`, `agenticos-schedule-…` | `src/runs/lock.ts:17,53` | Non persisté (pipe en mémoire). Pas de rupture sauf cohabitation : pendant une mise à jour, un ancien serveur et un nouveau CLI auraient des noms différents donc plus d'exclusion mutuelle. Faire le changement serveur arrêté. |
| Socket hors Windows `<LOCALAPPDATA|tmp>/AgenticOS/locks/<empreinte>` | `lock.ts:44,55` | Non persisté (hors Windows, sans effet sur ce poste). |
| `os.tmpdir()/agenticos-no-git-hooks` | `src/cloud/pack.ts:75` | Dossier temporaire recréé ; pas de rupture. |
| Clés localStorage : `agenticos:prefs:v1` (`web/src/prefs.ts:51`), `agenticos:theme` (`theme.ts:21`), `agenticos:izy:date` (`izy/season.ts:21`), `agenticos:izy:jour` (`signals.ts:417`), `agenticos:izy:oubli` (`izy/Izy.tsx:57`), 5 clés `agenticos:historique:vue:v1`, `agenticos:actions:carte|regarder|planifiees|maintenance:v1` (`viewPrefs.ts:4-20`, `ActionsView.tsx:253-258`, `HistoryView.tsx:154`) | navigateur d'Arnaud | OUI, perte silencieuse : thème, préférences, replis, l'oubli d'iZy et le jour partent aux défauts. Tests figent les noms (`season.test.ts:147,240`, `view-prefs.test.ts:27-29`, `sound.test.ts`). Lecture défensive : pas de plantage, simple réinitialisation. À migrer par lecture de l'ancienne clé. |
| Verrou Web Locks `agenticos:son:<runId>` | `web/src/finish/sound.ts:11,315` | Non persisté. |
| Événement DOM `agenticos:navigate` | `web/src/routes.ts:124`, `ActionsView.tsx:60,63`, `SubjectsView.tsx:171` | Non persisté, interne au front. |
| Dossier du Planificateur `\AgenticOS\` et tâches dedans | voir 3 | OUI pour le poste (tâches réelles à recréer ou migrer). |
| `%USERPROFILE%\.agenticos\config.yaml` | voir 5 | OUI. |
| Dossier fournisseur `.agenticos\` + `Test-Station.ps1` | voir 6 | OUI (dépôts fournisseurs). |
| Fichier `package.json` `name` / `bin` ; shim `%APPDATA%\npm\agenticos.cmd` | voir 1 | Le shim `npm link` doit être refait ; `Test-Station.ps1` le contrôle. |
| AppUserModelID du toast | `scripts/Show-Toast.ps1:85-87` : AUMID de Windows PowerShell (id connu de Windows, aucun nom AgenticOS) | Rien à changer. |
| Mutex nommés | aucun (grep `Mutex` : 0 résultat) | rien. |
| Préfixes temporaires | seulement tests (`mkdtemp 'agenticos-…'`) et `pack.ts:75` | pas de rupture. |
| `state/*.json` (`autonomie.json`, `fournisseurs.json`, `etapes.json`…) | noms de fichiers sans « agenticos » ; contenu non examiné en détail (hors périmètre code) | à vérifier si un champ stocke le nom (non vu dans le code). |
| `sujets/*/sujet.yaml` | aucun champ au nom du produit vu dans `src/subjects` | rien vu. |
| Sortie JSON du diagnostic `outil: 'agenticos'` | `Test-Station.ps1:206,213,524` ; lue par `src/station/diagnose.ts` | échange interne ; à renommer des deux côtés. |
`runs/<id>/meta.json` ne stocke pas d'autre occurrence du nom que `provider`.

### 8. Tests et fixtures
- 1227 lignes dans 158 fichiers de test. Répartition par motif (approx.) : 619 `AGENTICOS_*` (surtout `AGENTICOS_RUNS_DIR` 224 lignes toutes sources, `_CLAUDE`, `_CONFIG`, `_LOCK_DIR`, `_STATE_DIR`) ; 103 `x-agenticos` (28 fichiers, dont `authorize-server` 13, `server-attachments` 10, `server` 8, `launcher` 7) ; 318 mentions `.agenticos` (inclut les chemins `.agenticos` répétés dans les tests de config, fédération, diagnostic) ; 148 `\AgenticOS` (`schedule-cli.test.ts` 52, `schedule-command` 18, `config` 14, `suggestions` 13, `schedule-route` 10, `station-diagnose` 6…) ; 48 `provider: 'AgenticOS'` (`actions-model`, `autoread`, `cloud-retrieve`…) ; 55 commandes `agenticos <cmd>` ; 12 clés `agenticos:…` (season, view-prefs, sound, decide-wiring) ; ~198 préfixes `mkdtemp('agenticos-xxx-')` (ex. `agenticos-search-`, `agenticos-state-`, `agenticos-fixture-`) ; 2 de pipe.
- Fixtures contenant le nom : `test/fixtures/schedule/real-tasks.json` (11 : `C:\Poste\AgenticOS\src\cli.ts`, dossier `\AgenticOS\`), `scripts/demo-m3.mjs` (3), `cli-env.mjs` (3, scanne les `AGENTICOS_*`), `cli-authorize.mjs` (3), `cinq-secondes.ps1` (3), `runs/setup.ts` (3 : `agenticos-fixture-`, pose `AGENTICOS_RUNS_DIR`), `runs/site/index.html:2` (`<title>AgenticOS</title>`), `registry/valid/actions.yaml:2` (`sub/.agenticos/actions.yaml`), `claude|prepare|skill|scripts/actions.yaml` (commentaires), `prepare/prepare.ps1:6`.
- `test/fixtures/m5/` (3 fichiers : `ordinaire.stdin.txt`, `skill-ordinaire.stdin.txt`, `skill-ordinaire.system-prompt.md`) : AUCUNE occurrence de « agentic » (grep nul, y compris `provider`). Donc le renommage des chaînes ci-dessus ne touche pas leurs octets, sauf si l'on modifie `prompts/_statut.md`, `_skill.md` ou les autres préambules `prompts/_*.md` (injectés dans ces fixtures ; ils citent déjà « iZy OS » et pas « agenticos »). Garde : ne pas modifier le texte de ces préambules.

### 9. Nom du dépôt GitHub `agenticOS_isybuy`
- Code : aucune occurrence (0 ligne hors `CLAUDE.md`). `CLAUDE.md:1` titre `# AgenticOS (agenticOS_isybuy)` ; `CLAUDE.md:17` URL `ouro84/agenticOS_isybuy`. Pas d'URL ou de `gh` dans `src/`, `web/src/`, `scripts/`. `.github/workflows/ci.yml:1` « CI AgenticOS » (commentaire).
- `src/cloud/pack.ts:91-102` utilise `origin`, `refs/remotes/origin/HEAD`, `origin/main` : générique (indépendant du nom du dépôt).
- Le renommage du dépôt GitHub (si fait) laisse la redirection ; `origin` du clone local à mettre à jour par `git remote set-url`.

### 10. Autres
- `CLAUDE.md` (projet) : ~11 lignes (hors périmètre code, mais source des consignes ; cite `agenticos` partout).
- `PRODUCT.md` : 1 ligne.
- `actions.yaml:1,8,32,43,55` : 5 commentaires « AgenticOS / agenticos run … » ; AUCUN id d'action ni champ `provider` écrit : le fournisseur de l'OS est déduit en code (`load.ts:693` : absence de dossier `.agenticos`).
- `config.example.yaml` : 25 lignes (voir 3, 4, 5, 6, `cloudDrivePath`).
- `web/src/tokens.css:2` (« Jetons de design AgenticOS »), `web/src/routineMarker.ts:15` (commentaire), `web/src/provider.ts:2`.
- `src/server/guard.ts` : seul lecteur de `x-agenticos`.
- `docs/` (hors périmètre) très chargé de ces noms : à traiter à part.

### Comment le CLI est trouvé (code)
- Planificateur, tâche d'action : `src/schedule/command.ts:45-61` construit `<SystemRoot>\System32\conhost.exe --headless "<node.exe>" "<racine>\src\cli.ts" run <action> …` avec `process.execPath` et `AGENTICOS_ROOT` (= `path.resolve(import.meta.dirname,'..')`, `src/config.ts:21`). Même forme dans `scripts/Install-RoutineTask.ps1:114,134`. Aucun `agenticos.cmd`, aucun `npm link`, aucun PATH.
- Tâche `serveur` : `scripts/Install-StartupTask.ps1:12,249-251` -> `conhost … powershell.exe -File scripts\Start-Server.ps1 -Node "<node>"`, qui lance `node src\cli.ts serve` (`Start-Server.ps1:10,40`). Le script pose `AGENTICOS_PARENT_PID` (L77).
- Serveur -> CLI : `src/server/launcher.ts:14` `CLI_PATH = AGENTICOS_ROOT/src/cli.ts` ; `spawn(process.execPath, [CLI_PATH,…], { cwd: AGENTICOS_ROOT })` (L667). Idem `runs/launch.ts:28,53`, `runs/auto.ts:38,225`, `cloud/retrieve.ts:37,221`.
- Scripts de l'OS rappelant le CLI : `Invoke-Prune.ps1:26`, `Invoke-CloudPack.ps1:25` utilisent `$env:AGENTICOS_NODE` (posé par `worker.ts:381`) puis `src\cli.ts` sous la racine.
- Le binaire `agenticos` (npm `bin` + `bin/agenticos.js`) ne sert qu'au geste humain en terminal (`agenticos run …`) et à l'affichage ; son absence du PATH n'arrête rien (le diagnostic ne le classe qu'« avertissement facultatif »).
- Conséquence pour le renommage : renommer `bin`/`name` ne casse ni le Planificateur ni le serveur ; l'ancien shim `agenticos.cmd` reste à supprimer et le nouveau à créer (`npm link`).

### Points surprenants
1. Aucun code ne lance le binaire `agenticos` : tout passe par `node src\cli.ts` ; le nom CLI est quasi purement cosmétique (usage, textes UI, shim).
2. `agenticOS_isybuy` n'existe nulle part dans le code, seulement dans `CLAUDE.md`.
3. `OS_PROVIDER = 'AgenticOS'` est persisté dans chaque `meta.json` de run (valeur « jamais modifiée », double définition `src` et `web/src`) et pilote le classement « maintenance » ; c'est la valeur la plus risquée avec `.agenticos/` et `\AgenticOS\`.
4. `web/src/health.ts:19` code en dur `\AgenticOS\` (n'obéit pas à `scheduleFolder`) alors que le code ailleurs lit la configuration.
5. `AGENTICOS_RUN_ID`, `AGENTICOS_PREPARE_DIR` et `AGENTICOS_NODE` sont des contrats avec des scripts externes (fournisseurs) : renommage = coordination avec AgentPO.
6. Test-Station.ps1 passe `-AgenticOS <Root>` aux diagnostics des fournisseurs et attend `.agenticos\Test-Station.ps1` + `INSTALL.md` : contrat inter-dépôts.
7. 8 clés localStorage `agenticos:*` + 3 événements : lecture défensive, perte silencieuse des préférences (thème, replis, iZy).
8. `test/fixtures/m5/` ne contient aucun nom visé ; seul risque : toucher aux préambules `prompts/_*.md`.
9. `AGENTICOS_TEST_DUMP` n'a aucun lecteur en prod (tests seulement) ; `.claude/launch.json` (modifié, non commité) cite des worktrees `C:/dev/agenticos-N`.

## Inventaire docs pour #51 (renommage AgenticOS vers iZy OS)

Lecture seule. Comptes par motif sur 221 fichiers (.md, .yaml, .toml de `docs/`, `.paul/`, racine) ; script Node, casse libre pour le total. Motifs : cmd = `agenticos <mot>` (commande CLI), Nom = `AgenticOS`, ENV = `AGENTICOS_`, dot = `.agenticos`, path = `\AgenticOS\` ou `/AgenticOS/`, repo = `agenticOS_isybuy`, hdr = `X-AgenticOS`. Un motif peut compter dans plusieurs colonnes sur une même ligne (ex. `.agenticos` ne compte pas dans Nom car la casse diffère ; `AgenticOS` seul oui).

Absents à la racine : README*, INSTALL*, CHANGELOG* (livrés plus tard par #49 et #50, ADR-0063 l.55). `DESIGN.md` : 0 occurrence.

### (a) Docs vivantes

| Fichier | total | cmd | Nom | ENV | dot | path | repo |
|---|---|---|---|---|---|---|---|
| CLAUDE.md | 19 | 12 | 2 | 2 | 1 | 0 | 2 |
| PRODUCT.md | 2 | 0 | 1 | 0 | 0 | 1 | 0 |
| config.example.yaml | 26 | 3 | 13 | 7 | 3 | 10 | 0 |
| docs/pieges.md | 12 | 1 | 3 | 7 | 0 | 1 | 0 |
| docs/bascule-routines.md | 13 | 4 | 7 | 0 | 1 | 3 | 0 |
| docs/guide-utilisateur.md (sommaire) | 5 | 2 | 1 | 1 | 0 | 1 | 0 |
| docs/roadmap.md | 10 | 6 | 3 | 0 | 1 | 1 | 0 |
| docs/guide/ (34 fichiers) | 129 | 64 | 31 | 8 | 15 | 24 | 0 |
| docs/prd/ (17 fichiers) | 51 | 37 | 7 | 0 | 7 | 4 | 0 |
| .paul/PROJECT.md, ROADMAP.md, STATE.md | 13+12+19 | 3+7+8 | 5+1+8 | 0 | 1+1+1 | 1+0+5 | 4+3+2 |
| .paul/config.md, paul.toml, SPECIAL-FLOWS.md | 2, 2, 1 | 0 | 0,1,0 | 0 | 0 | 0 | 2,1,1 |

`docs/PRD.md` (sommaire) : 0 occurrence. `docs/design/` (3 fichiers) : 4 Nom, hors périmètre vivant.

### CLAUDE.md : lignes
1 (titre `AgenticOS (agenticOS_isybuy)`), 14, 17 (repo `ouro84/agenticOS_isybuy`, projet « AgenticOS — Roadmap »), 35, 37, 38, 39, 40, 42 (commandes `agenticos run|sujet lier|autonomie|continue|cloud paquet|fournisseur|sujet suivi clore`), 47 (`%USERPROFILE%\.agenticos\config.yaml`, `AGENTICOS_CONFIG`), 61 (`AGENTICOS_TOAST_FORCE=1`). Aussi le `CLAUDE.md` global de l'utilisateur ne cite pas AgenticOS en commande, mais le MEMORY.md oui (hors dépôt).

### config.example.yaml : lignes
1, 3 (`%USERPROFILE%\.agenticos\config.yaml`), 5, 11, 14 (`AGENTICOS_RUNS_DIR`), 15, 17 (`AGENTICOS_STATE_DIR`), 18, 21, 23 (`AGENTICOS_PERSONA_FILE`), 24, 31 (`AGENTICOS_CLAUDE`), 37, 39, 41, 54 (`AGENTICOS_TASK_FOLDERS`, `\AgenticOS\`), 55, 57 (« agenticos schedule »), 62-63 (`scheduleFolder: '\AgenticOS\'`), 70 (« agenticos prune »), 78 (`AGENTICOS_SUBJECTS_DIR`), 79, 98 (`agenticos run <action> --declencheur`), 110 (`Documents/AgenticOS/state`).

### docs/pieges.md : lignes
11 (`AGENTICOS_CLAUDE`), 28 (espace de noms `AgenticOS` d'Add-Type), 39, 43 (`AGENTICOS_CONFIG`), 51 (`AGENTICOS_TOAST_FORCE`), 67, 89 (« copie OneDrive d'AgenticOS »).

### docs/bascule-routines.md : lignes
1 (titre `agenticos run`), 7, 14, 18 (`AgentPO/.agenticos/actions.yaml`), 50, 56, 58, 63, 80 (chemin absolu `...\Projets\AgenticOS\src\cli.ts`), 96 (titre « Reprendre sous \AgenticOS\ »), 98 (`agenticos schedule reprendre <action>`, `\AgenticOS\<action>`).

### docs/roadmap.md : lignes
1 (titre), 26, 28, 30 (`agenticos run audit-hygiene`), 72, 78, 82 (projet « AgenticOS — Roadmap »), 125 (`\AgenticOS\`). Ce sont des critères et états datés : à relire au cas par cas.

### docs/guide/ et docs/prd/ : toutes les lignes (fichier:ligne [motifs] extrait)
Sortie brute ci-dessous. Les `agenticos <mot>` sont ce qu'un utilisateur tape ; Nom/path = dossier de tâche `\AgenticOS\` ; ENV = variables ; dot = `.agenticos`.

```
docs/guide/01-a-quoi-ca-sert.md:12 [cmdx1] Lancer passe par le dashboard (formulaire ou palette) ou par la ligne de commande `agenticos run`. Les deux utilisent le même CLI (ADR-0002), donc un 
docs/guide/02-demarrer.md:19 [Nomx1,pathx1] `npm ci` installe les dépendances exactes du dépôt (`package-lock.json`). `npm link` met le CLI `agenticos` sur le PATH. Le script contrôle Node, cons
docs/guide/02-demarrer.md:26 [Nomx1,pathx1] Stop-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur
docs/guide/02-demarrer.md:27 [Nomx1,pathx1] Start-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur
docs/guide/02-demarrer.md:30 [cmdx1] Arrêter le serveur ne tue pas les runs en cours (leurs workers sont détachés). À la main, `agenticos serve [--port N]` fait la même chose, mais un seu
docs/guide/03-le-tour-des-ecrans/01-la-barre-haute.md:37 [Nomx1,pathx1] - **Serveur injoignable.** Si `/api/health` ne répond plus (serveur arrêté, ou erreur 502, 503, 504), la ligne devient « iZy OS ne répond plus. L'écra
docs/guide/03-le-tour-des-ecrans/05-actions.md:11 [Nomx1] - **Maintenance**, replié de même (« 5 actions · cloud vérifié à 10 h 17 ») : les actions d'iZy OS lui-même, reconnues par le registre (fournisseur Ag
docs/guide/03-le-tour-des-ecrans/05-actions.md:38 [autre] Ce que l'écran retient sur ce poste (préférence du navigateur, jamais dans l'adresse) : « À regarder » ouvert ou replié (`agenticos:actions:regarder:v
docs/guide/03-le-tour-des-ecrans/05-actions.md:47 [Nomx3,ENVx1,pathx3] Le rapprochement se fait par le nom ou par la commande : une tâche est rattachée à l'action dont l'identifiant est son nom, ou dont la commande lance 
docs/guide/03-le-tour-des-ecrans/06-planifier-une-action.md:5 [Nomx1,pathx1] - **Pas de tâche** : « Pas de tâche planifiée. Elle se lance à la main. » Le bouton **Planifier…** ouvre le formulaire ; **Créer la tâche** écrit `<sc
docs/guide/03-le-tour-des-ecrans/06-planifier-une-action.md:9 [Nomx2,pathx2] - **Lecture seule**, avec la raison dite en clair : une action qui ne se planifie pas (paramètre obligatoire, ou déclencheur claude.ai), une tâche **h
docs/guide/03-le-tour-des-ecrans/06-planifier-une-action.md:10 [Nomx1,pathx1] - **Reprendre sous `\AgenticOS\`** (tâche héritée dont le réglage est dans les quatre modèles) : crée la même tâche dans `scheduleFolder` **désactivée
docs/guide/03-le-tour-des-ecrans/06-planifier-une-action.md:14 [Nomx2,pathx2] - **Jamais touchées** : les tâches qui ne lancent aucune action du registre (`\AgenticOS\serveur`). `\AgenticOS\prune` lance `prune-runs` : elle s'aff
docs/guide/03-le-tour-des-ecrans/06-planifier-une-action.md:16 [cmdx1] En ligne de commande, le même geste : `agenticos schedule set <action> --modele quotidien --heure 07:30` (autres options : `--jours lun,jeu --semaines
docs/guide/03-le-tour-des-ecrans/06-planifier-une-action.md:18 [cmdx1] Pour voir les cadences que les fournisseurs suggèrent, face aux tâches déjà posées : `agenticos suggestions` (voir [Suggérer une cadence et des accord
docs/guide/03-le-tour-des-ecrans/07-faire-tourner-une-action-sur-claude-ai.md:7 [cmdx1] - **Le paquet.** Chaque jour, à l'heure choisie en l'installant (étape 3), la tâche `cloud-paquet` du Planificateur écrit `state\cloud\<action>.json` 
docs/guide/03-le-tour-des-ecrans/07-faire-tourner-une-action-sur-claude-ai.md:9 [cmdx1] - **Le rapatriement.** L'action `cloud-rapatrier` (Haiku, environ 0,014 $ par vérification) lit la page de dépôt et les routines `iZy OS · `, sans rie
docs/guide/03-le-tour-des-ecrans/07-faire-tourner-une-action-sur-claude-ai.md:21 [cmdx1] 2. `agenticos cloud preparer <action> --horaire "30 7 * * 1-5"` (ici, jours ouvrés à 7 h 30) écrit le corps de la routine dans `state\cloud\<action>.r
docs/guide/03-le-tour-des-ecrans/08-runs.md:24 [autre] Ce que l'écran retient sur ce poste (préférence du navigateur, jamais dans l'adresse) : la vue Par jour ou Par action (`agenticos:historique:vue:v1`).
docs/guide/04-lancer-une-action.md:9 [cmdx1] Pour une action claude, la rangée **Modèle** est préréglée sur le défaut de l'action, marqué « défaut » : le `model:` du manifeste, « Fiche d'agent » 
docs/guide/04-lancer-une-action.md:11 [cmdx1] Pour une action qui déclare `contexte_sujet`, quand j'ai choisi un sujet, le bloc **Pièces jointes à transmettre** apparaît replié, en une ligne qui r
docs/guide/04-lancer-une-action.md:22 [cmdx1] agenticos actions [--json]
docs/guide/04-lancer-une-action.md:23 [cmdx1] agenticos run <action> [--<param> <valeur>]... [--sujet <id>] [--piece=<pj:nom|lien:url>]... [--declencheur <source> --evenement <cle>] [--detach]
docs/guide/04-lancer-une-action.md:24 [cmdx1] agenticos continue <id> [--prompt-file <chemin>] [--detach]
docs/guide/04-lancer-une-action.md:25 [cmdx1] agenticos show <id>
docs/guide/04-lancer-une-action.md:26 [cmdx1] agenticos stop <id>
docs/guide/04-lancer-une-action.md:27 [cmdx1] agenticos serve [--port N]
docs/guide/04-lancer-une-action.md:28 [cmdx1] agenticos sujet new --titre <texte> --parcours <id> [--notion <URL>] [--jira <CLE>]... [--document <[titre|]URL>]... [--id <slug>]
docs/guide/04-lancer-une-action.md:29 [cmdx1] agenticos sujet list [--json]
docs/guide/04-lancer-une-action.md:30 [cmdx1] agenticos sujet marquer [--annuler] <id> <etape> [fait|sans-objet]
docs/guide/04-lancer-une-action.md:31 [cmdx1] agenticos sujet lier --notion <URL> <id>
docs/guide/05-suivre-un-run-et-l-arreter.md:5 [cmdx1] Pour arrêter un run : « Arrêter » puis « Confirmer l'arrêt » dans les 4 secondes (`Échap` annule), depuis l'écran du run. Le worker tue l'arbre de pro
docs/guide/10-voir-la-qualite-de-mes-agents/02-passer-une-action-en-automatique.md:23 [cmdx1] **Départs de déclencheur.** Un déclencheur (la sonde Jira de demain, un rituel préparé depuis l'agenda) lance un run par `agenticos run <action> --dec
docs/guide/10-voir-la-qualite-de-mes-agents/02-passer-une-action-en-automatique.md:34 [cmdx1] **En ligne de commande.** Le réglage vit dans `state/autonomie.json`, écrit par la seule commande `agenticos autonomie` (le serveur la lance pour moi)
docs/guide/10-voir-la-qualite-de-mes-agents/03-la-sonde-d-evenements.md:11 [cmdx1] **Planification.** Je la pose depuis la fiche de l'action sonde (« Planifier une action ») : toutes les 2 heures, de 09:00 à 17:00, en jours ouvrés (f
docs/guide/10-voir-la-qualite-de-mes-agents/04-la-sonde-d-agenda-les-rituels-prepares-d-avance.md:8 [cmdx1] - **Planification.** Depuis la fiche de la sonde : toutes les 3 heures de 08:00 à 17:00, jours ouvrés (`agenticos schedule set sonde-agenda --modele t
docs/guide/12-retrouver-un-compte-rendu.md:7 [cmdx1] Pour savoir ce qui a été fait des runs, par exemple pour un taux d'acceptation, `agenticos marks` sort en JSON une ligne par run : statut, coût, minut
docs/guide/13-suivre-un-sujet/01-creer-un-sujet.md:15 [cmdx1] agenticos sujet new --titre "Facturation électronique, lot 2" --parcours produit --jira IDT-1234 --jira IDT-1240
docs/guide/13-suivre-un-sujet/01-creer-un-sujet.md:25 [cmdx1] agenticos sujet lier --notion "https://www.notion.so/Mon-item-0123456789abcdef0123456789abcdef" facturation-electronique-lot-2
docs/guide/13-suivre-un-sujet/01-creer-un-sujet.md:30 [cmdx1] `agenticos sujet list` liste les sujets, actifs d'abord, et signale sur la sortie d'erreur les fichiers illisibles ; `--json` donne la même chose pour
docs/guide/13-suivre-un-sujet/03-rattacher-un-run-a-un-sujet.md:5 [cmdx1] - **À la main au lancement.** Le formulaire de lancement propose un champ « Sujet », facultatif : un menu des sujets actifs, groupés par parcours. Qua
docs/guide/13-suivre-un-sujet/06-proposer-un-sujet-dans-notion.md:19 [cmdx1] Ce qui reste à la main : changer ou retirer le lien Notion d'un sujet (`sujet.yaml`, le rattachement refuse un lien déjà posé), lier un sujet à un ite
docs/guide/13-suivre-un-sujet/10-marquer-une-etape.md:8 [cmdx1] - Les marques s'écrivent dans `sujets\<id>\etapes.json`, par la commande `agenticos sujet marquer` seule ; le serveur n'écrit rien dans `sujets\`. Je 
docs/guide/13-suivre-un-sujet/12-marquer-en-ligne-de-commande.md:4 [cmdx1] agenticos sujet marquer [--registry <fichier>] <id> <etape> fait|sans-objet
docs/guide/13-suivre-un-sujet/12-marquer-en-ligne-de-commande.md:5 [cmdx1] agenticos sujet marquer --annuler [--registry <fichier>] <id> <etape>
docs/guide/13-suivre-un-sujet/14-pieces-jointes.md:17 [cmdx2] **En ligne de commande.** `agenticos sujet attach --fichier=<chemin> [--nom=<nom>] [--] <id>` copie un fichier ; `agenticos sujet attach --url=<url> [
docs/guide/13-suivre-un-sujet/15-collecter-le-contexte-d-un-sujet.md:25 [cmdx1] **Ce qui est vérifié à la jonction.** À chaque pièce cochée, iZy OS revérifie : adresse en http ou https sans identifiant, sujet existant et actif, ad
docs/guide/13-suivre-un-sujet/22-le-suivi-post-livraison.md:28 [cmdx1] **Où vivent les relevés.** Dans `<sujets>/<id>/suivi.json`, écrit par le worker en fin de relevé et par `agenticos sujet suivi clore <sujet> <version>
docs/guide/14-declarer-une-action/00-declarer-une-action.md:5 [dotx1] Un exemple réel, tiré de `AgentPO/.agenticos/actions.yaml` :
docs/guide/14-declarer-une-action/00-declarer-une-action.md:70 [Nomx1,dotx1] Une `description` se met entre guillemets dès qu'elle contient `: ` ou `#`, comme tout texte YAML. Sont refusés : un saut de ligne, un caractère de co
docs/guide/14-declarer-une-action/00-declarer-une-action.md:159 [cmdx1] Au lancement, `agenticos run` écrit `runs\<id>\corrections\corrections.json` : les dernières décisions retouchées ou rejetées (`corrections`) et les d
docs/guide/14-declarer-une-action/02-declarer-un-parcours.md:26 [cmdx1] - Une faute de forme (id d'étape en double, `apres` vers une étape inconnue, jeton non permis, id de parcours déjà pris) écarte ce parcours seul, avec
docs/guide/14-declarer-une-action/03-recevoir-les-questions-d-un-autre-run.md:17 [cmdx1] - l'action ne se lance que par « Envoyer à… ». Le formulaire et la palette ne la proposent pas, et `agenticos run` la refuse sans `--questions-from` ;
docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md:3 [dotx1] Un fournisseur est un dossier qui porte ses actions dans `.agenticos/actions.yaml` (AgentPO, AgentQA, le brief…). Le code d'iZy OS n'en cite aucun : c
docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md:11 [dotx1] - C:\Users\moi\Documents\AgentPO\.agenticos\actions.yaml
docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md:12 [dotx1] - C:\Users\moi\.agenticos\fournisseurs\brief-matinal\actions.yaml
docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md:15 [dotx1] **Par découverte.** La clé `providerRoots` liste des dossiers (par défaut, le dossier parent de celui d'iZy OS, sauf s'il s'agit de la racine d'un dis
docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md:31 [cmdx1] agenticos fournisseur accepter --dossier <chemin absolu du dossier du fournisseur>
docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md:32 [cmdx1] agenticos fournisseur refuser --dossier <chemin absolu du dossier du fournisseur>
docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md:41 [cmdx1] - **Écarté** : le même nom existe déjà. La liste de `config.yaml` passe avant la découverte, puis un découvert accepté passe avant un découvert en att
docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md:43 [cmdx1,Nomx1,pathx1] - Une tâche planifiée qui vise l'action d'un fournisseur non chargé finit comme une action inconnue, et l'écran Santé la signale, quel que soit son do
docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md:52 [dotx1] # AgentPO/.agenticos/actions.yaml
docs/guide/14-declarer-une-action/06-declarer-des-valeurs-de-poste.md:10 [dotx1] # AgentPO/.agenticos/actions.yaml
docs/guide/14-declarer-une-action/06-declarer-des-valeurs-de-poste.md:33 [dotx1] Une action cite une valeur par `{{poste.nom}}`. `{{poste.fournisseur}}` existe d'office : c'est le dossier du fournisseur, celui qui contient `.agenti
docs/guide/14-declarer-une-action/06-declarer-des-valeurs-de-poste.md:67 [dotx1] Chaque utilisateur règle les valeurs dans `%USERPROFILE%\.agenticos\config.yaml`, sous `poste:`, puis le nom du fournisseur (`provider:` de son manife
docs/guide/14-declarer-une-action/07-suggerer-une-cadence-et-des-accords.md:51 [cmdx1] `agenticos suggestions` liste les suggestions des fournisseurs acceptés, face à ce qui est déjà en place sur le poste :
docs/guide/14-declarer-une-action/07-suggerer-une-cadence-et-des-accords.md:54 [Nomx1] sante-connecteurs — Santé des connecteurs claude.ai (AgenticOS)
docs/guide/14-declarer-une-action/07-suggerer-une-cadence-et-des-accords.md:56 [cmdx1] agenticos schedule set sante-connecteurs --modele quotidien --heure 07:30
docs/guide/14-declarer-une-action/07-suggerer-une-cadence-et-des-accords.md:58 [Nomx1,pathx1] Cadence : Hebdomadaire, jeudi à 14:30 (equipe=RAS) — déjà posée (\AgenticOS\rituel-sync-po : Hebdomadaire, jeudi à 14:30)
docs/guide/14-declarer-une-action/07-suggerer-une-cadence-et-des-accords.md:61 [cmdx1] agenticos autonomie rituel-sync-po --niveau automatique
docs/guide/14-declarer-une-action/07-suggerer-une-cadence-et-des-accords.md:68 [cmdx2] Rien ne remplace ce que l'utilisateur a réglé : une tâche à une autre heure garde son heure tant qu'il ne coche pas la case. `--json` donne la même li
docs/guide/16-ou-sont-les-fichiers.md:4 [Nomx1] AgenticOS/
docs/guide/16-ou-sont-les-fichiers.md:6 [dotx1] config.example.yaml       modèle de configuration par utilisateur (à copier dans %USERPROFILE%\.agenticos\)
docs/guide/16-ou-sont-les-fichiers.md:11 [cmdx1] sujet.yaml              le sujet : titre, parcours, liens, statut (créé par `agenticos sujet new`, puis modifié à la main)
docs/guide/16-ou-sont-les-fichiers.md:12 [cmdx1] etapes.json             les marques d'étape (écrit par `agenticos sujet marquer` seul, jamais à la main)
docs/guide/16-ou-sont-les-fichiers.md:20 [cmdx1] retention.json          ce que la rétention a compressé ou purgé (écrit par agenticos prune seul)
docs/guide/16-ou-sont-les-fichiers.md:26 [cmdx1] autonomie.json          niveaux d'autonomie, accords d'outils et pause (écrit par `agenticos autonomie` seul)
docs/guide/16-ou-sont-les-fichiers.md:27 [cmdx1] cloud/<action>.json     paquet d'un run cloud, lu par la routine claude.ai (écrit par `agenticos cloud paquet` seul)
docs/guide/16-ou-sont-les-fichiers.md:28 [cmdx1] cloud/<action>.routine.json  corps de la routine à créer sur claude.ai (écrit par `agenticos cloud preparer`)
docs/guide/16-ou-sont-les-fichiers.md:46 [cmdx1] - **Continuer un run de plus de 7 jours** : `agenticos continue` (ou le bouton) décompresse d'abord le dossier préparé du run d'origine, puis lance la
docs/guide/16-ou-sont-les-fichiers.md:48 [cmdx1] - **Chaque nuit** : l'action `prune-runs` du registre racine lance la même commande par `agenticos run`, donc avec un CR dans l'historique (« Rétentio
docs/guide/16-ou-sont-les-fichiers.md:65 [ENVx1] - Un toast désactivé (`AGENTICOS_NO_TOAST=1`, faux claude, dossier de test) laisse la ligne « toast Windows ignoré : <raison> » dans le transcript. Un
docs/guide/16-ou-sont-les-fichiers.md:67 [ENVx2] - Pour tout couper : variable d'environnement `AGENTICOS_NO_TOAST=1`. Les tests et le faux claude n'affichent jamais de toast ; `AGENTICOS_TOAST_FORCE
docs/guide/17-configuration-par-utilisateur.md:3 [Nomx1,dotx1,pathx1] Ce qui dépend du poste ou de la personne se règle dans un fichier à soi, `%USERPROFILE%\.agenticos\config.yaml` (ADR-0026), jamais dans le code. Sans 
docs/guide/17-configuration-par-utilisateur.md:10 [Nomx1,pathx1] taskFolders: ['\Fournisseur\', '\AgenticOS\']
docs/guide/17-configuration-par-utilisateur.md:18 [ENVx1] | `subjectsDir` | dossier des [sujets](13-suivre-un-sujet/00-suivre-un-sujet.md#suivre-un-sujet) : un sous-dossier par sujet, avec son `sujet.yaml` (c
docs/guide/17-configuration-par-utilisateur.md:22 [dotx1] | `providerRoots` | dossiers dont chaque sous-dossier peut porter `.agenticos/actions.yaml` : chemins absolus, 32 au plus, hors racine de volume (#11)
docs/guide/17-configuration-par-utilisateur.md:24 [Nomx1,pathx1] | `taskFolders` | dossiers du Planificateur lus pour « Prochain passage » | `['\AgenticOS\']` |
docs/guide/17-configuration-par-utilisateur.md:25 [cmdx1,Nomx1,pathx1] | `scheduleFolder` | dossier du Planificateur où [`agenticos schedule`](03-le-tour-des-ecrans/06-planifier-une-action.md#planifier-une-action) écrit l
docs/guide/17-configuration-par-utilisateur.md:32 [Nomx1,pathx1] | `cloudDrivePath` | chemin du dossier d'état vu depuis la racine du OneDrive, tel que la routine le lit (`Documents/AgenticOS/state`) | déduit de `st
docs/guide/17-configuration-par-utilisateur.md:34 [cmdx1] | `cloudEnvironmentId` | environnement cloud des routines (`env_…`), exigé par claude.ai : sans lui, `agenticos cloud preparer` refuse | aucun |
docs/guide/17-configuration-par-utilisateur.md:38 [ENVx1] - Une variable `AGENTICOS_*` ou une option du CLI (`--registry`, `--port`) passe avant le fichier.
docs/guide/17-configuration-par-utilisateur.md:39 [cmdx1] - Une clé invalide ou inconnue est ignorée, avec un avertissement ; un fichier illisible donne tous les défauts, avec une erreur. Rien ne bloque un ru
docs/guide/18-quand-ca-ne-marche-pas.md:5 [Nomx1,pathx1] | iZy OS ne répond pas, ou ligne « iZy OS ne répond plus » sous la barre haute | Tâche arrêtée | `Start-ScheduledTask -TaskPath '\AgenticOS\' -TaskNam
docs/guide/18-quand-ca-ne-marche-pas.md:12 [Nomx1,pathx1] | Pas de « Prochain passage » sur une action planifiée | Le nom de la tâche n'est pas l'id de l'action, ou la tâche est hors des dossiers lus (`taskFo
docs/guide/18-quand-ca-ne-marche-pas.md:30 [Nomx1,pathx1] | Avertissement « Runs cloud » : aucun rapatriement réussi depuis 48 h | La tâche `\AgenticOS\cloud-rapatrier` ne tourne plus, ou `claude` a perdu le 
docs/guide/18-quand-ca-ne-marche-pas.md:36 [ENVx1] | Pas de toast Windows après un run en échec | Assistant de concentration actif, toasts de « Windows PowerShell » coupés, ou `AGENTICOS_NO_TOAST=1` | 
docs/guide/19-ce-qui-n-est-pas-encore-la.md:7 [cmdx1] - M5, basculer : routines AgentPO passées à `agenticos run` (24 novembre 2026), journal hérité retiré (30 novembre). Les toasts Windows, le prochain p
docs/guide/20-lexique.md:31 [cmdx1] - Marque d'étape : « fait » ou « sans objet » posée à la main sur une étape, écrite par `agenticos sujet marquer` dans `etapes.json`. Entre une marque
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:19 [cmdx1] `agenticos diagnostic` (sans `--json`) affiche l'étage Node seul, une ligne par contrôle.
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:27 [autre] | `app-desktop` | Lancé depuis l'app desktop (un processus parent sous `\WindowsApps\Claude_`) ; copies virtuelles de `claude.exe` ou d'`agenticos.cmd
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:34 [autre] | `npm-link` | Commande `agenticos` liée à ce clone (facultatif) |
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:60 [autre] "outil": "agenticos",
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:61 [Nomx2,pathx1] "contexte": { "racine": "C:\\Users\\l\\izy\\AgenticOS", "commit": "a653cff…", "appDesktop": true, "port": 4680, "scheduleFolder": "\\AgenticOS\\" },
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:65 [Nomx1] "correction": { "code": "lancer-npm-ci", "mode": "commande", "commande": "npm.cmd ci", "dossier": "C:\\Users\\l\\izy\\AgenticOS" } }
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:87 [autre] | `cloner-agenticos` | info | La racine n'est pas un clone : reprendre le prompt d'installation |
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:92 [dotx1] | `corriger-config` | info | Lire le constat, corriger `config.yaml` (`%USERPROFILE%\.agenticos\config.yaml`) |
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:100 [cmdx1] | `reparer-tache` | info | Réécrire la planification de l'action (écran Lancer, ou `agenticos schedule`) |
docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md:116 [ENVx1] `AGENTICOS_DIAG_APP` force le contexte : `non`, ou un nom de paquet de la forme `Claude_<version>_<archi>__<éditeur>`. Les tests posent aussi `APPDATA
docs/guide/21-installer-et-mettre-a-jour/02-la-procedure-d-un-fournisseur.md:7 [dotx1] .agenticos/
docs/guide/21-installer-et-mettre-a-jour/02-la-procedure-d-un-fournisseur.md:18 [Nomx1] - paramètres : `-AgenticOS <racine d'iZy OS>`, et `-AppDesktop` quand le diagnostic est lancé depuis l'app desktop ;
docs/prd/00-cadre.md:40 [dotx1] - **Fournisseur** : projet qui possède des actions et leurs consignes. AgentPO est le premier ; il déclare ses actions dans `AgentPO/.agenticos/action
docs/prd/00-cadre.md:51 [cmdx1] - **Marque d'étape** : « fait » ou « sans objet » posée à la main sur une étape, datée, écrite dans `sujets/<id>/etapes.json` par `agenticos sujet mar
docs/prd/06-01-registre-des-actions.md:11 [Nomx1] # actions.yaml racine d'AgenticOS : la plomberie de l'OS, rien d'autre
docs/prd/06-01-registre-des-actions.md:19 [dotx1] # %USERPROFILE%\.agenticos\config.yaml du poste : le fournisseur cité vaut accord (D387) ; un autre se découvre
docs/prd/06-01-registre-des-actions.md:21 [dotx1] providers: ['C:\Projets\AgentPO\.agenticos\actions.yaml']
docs/prd/06-01-registre-des-actions.md:23 [dotx1] # C:\Projets\AgentPO\.agenticos\actions.yaml (extrait) : chez le fournisseur, jamais dans le dépôt de l'OS
docs/prd/06-01-registre-des-actions.md:54 [cmdx1] `corrections: true` ou `{ nombre: 1-20, tel_quel: 0-10, jours: 7-90 }` (défauts 5, 3 et 30, action `claude`, permis avec `skill`) : à la création d'un
docs/prd/06-03-execution.md:3 [cmdx1] - R5. Tout run passe par `agenticos run <action> [--param valeur]`, process détaché qui écrit dans `runs/<id>/` (ADR-0002).
docs/prd/06-06-planification.md:3 [cmdx1] - R23. Le Planificateur de tâches Windows reste l'ordonnanceur (ADR-0004). Les routines AgentPO basculent une par une de `Invoke-Routine.ps1` vers `ag
docs/prd/06-06-planification.md:5 [cmdx1] - R150. **Planifier depuis la fiche** (#75, ADR-0051). Le bloc « Planification » de la fiche crée, modifie, active, désactive ou supprime la tâche du 
docs/prd/06-06-planification.md:7 [Nomx2,pathx2] - R152. **Périmètre.** Les écritures visent `<scheduleFolder><action>` (`\AgenticOS\`, configurable, dans `taskFolders`) d'une action planifiable du r
docs/prd/06-06-planification.md:8 [cmdx1] - R153. **Rien de non fiable dans la ligne de commande de la tâche** (ADR-0015). Elle est construite à partir de l'identifiant du registre, de `proces
docs/prd/06-06-planification.md:11 [Nomx1,pathx1] - R156. **Reprendre une tâche héritée.** « Reprendre sous \AgenticOS\ » crée la même tâche désactivée, la relit, désactive l'ancienne sans la supprime
docs/prd/06-09-sujets.md:3 [cmdx3] - R32. **Sujet.** Un sujet est un dossier `<subjectsDir>/<id>/sujet.yaml` : `titre`, `parcours`, `notion` (URL, vide pour un sujet local), `jira` (clé
docs/prd/06-09-sujets.md:4 [cmdx1] - R33. **Rattachement explicite et hérité.** `agenticos run <action> --sujet <id>` et le champ « Sujet » du lancement rattachent un run à un sujet act
docs/prd/06-09-sujets.md:7 [cmdx1] - **Pièce jointe** (ADR-0044, ADR-0045). Un sujet porte deux sortes de pièces : des liens, `documents` de `sujet.yaml` ; des fichiers, copiés dans `<s
docs/prd/06-10-to-do-notion.md:13 [cmdx1] - R46. **Suivre.** « Suivre » crée le sujet local d'un clic par `agenticos sujet new` (titre, URL Notion, clé Jira), à partir du cache courant seuleme
docs/prd/06-11-envoi-de-questions-entre-actions.md:13 [cmdx1] - R64. **Commande d'envoi.** `agenticos run <cible> --questions-from <id> --expect <empreinte>` : le CLI relit les questions et le brouillon du run d'
docs/prd/06-12-frise-d-un-sujet.md:6 [cmdx1] - R68. **Action dans deux étapes.** Une action portée par deux étapes d'un même parcours donne ses runs à la première de la liste. Le chargement du re
docs/prd/06-12-frise-d-un-sujet.md:8 [cmdx1] - R70. **Seul écrivain des marques.** Les marques sont dans `sujets/<id>/etapes.json` (au plus 100 entrées, 16 Ko), écrit par la seule commande `agent
docs/prd/06-12-frise-d-un-sujet.md:22 [Nomx1] - R85. **Limites de lecture.** Le panneau lit les 200 runs rattachés les plus récents (mention « partiel » au-delà) et montre 300 fichiers au plus (« 
docs/prd/06-14-sujet-local-et-proposition-dans-notion.md:5 [cmdx1] - R107. **Créer un sujet depuis le dashboard.** Le bouton « Nouveau sujet » en tête de `/sujets` (et « Créer un sujet » sur l'écran vide) et l'entrée 
docs/prd/06-14-sujet-local-et-proposition-dans-notion.md:9 [cmdx1] - R111. **Rattacher.** Une fois la page créée, la ligne propose « Rattacher à <titre> » quand la suite a créé une seule page (URL lue dans le résultat
docs/prd/06-16-la-mesure-de-qualite-m8.md:12 [cmdx1] - R127. **Ce qui n'est pas affiché.** `gain_minutes` (déclaré par 6 actions seulement) n'est pas affiché ; le temps machine et le temps de décision le
docs/prd/06-16-la-mesure-de-qualite-m8.md:13 [cmdx1] - R128. **Corrections réinjectées.** Une action qui déclare `corrections` reçoit, à chaque lancement sans parent, mes dernières décisions sur ses runs
docs/prd/06-17-l-echelle-d-autonomie-m8.md:3 [cmdx1] - R130. **Trois niveaux par action.** Toujours demander, après 5 (défaut), automatique. Une action passe en automatique sur mon clic seulement : à 5 d
docs/prd/06-17-l-echelle-d-autonomie-m8.md:8 [cmdx1] - R135. **Trace, pas de mesure.** Un geste automatique est fait par le worker en fin de run, par `agenticos continue --auto`, qui revérifie tout. Il s
docs/prd/06-17-l-echelle-d-autonomie-m8.md:9 [cmdx1] - R142. **Run de déclencheur.** `agenticos run <action> --declencheur <source> --evenement <clé>` lance un run sans clic. Contrôles sous le verrou de 
docs/prd/06-19-la-sonde-d-evenements-m9.md:7 [cmdx1] - R159. **Le worker lance, un départ à la fois.** En fin de run de la sonde, verdict OK ou PARTIEL, le worker lit le bloc et lance `agenticos run <act
docs/prd/06-20-la-collecte-du-contexte-d-un-sujet-m9.md:8 [cmdx1] - R168. **Jonction et refus.** Chaque pièce à joindre est revérifiée à l'instant du geste (adresse http ou https sans identifiants, sujet existant, li
docs/prd/06-23-runs-cloud-rapatries-m9.md:6 [cmdx1] - R192. **Le paquet.** `agenticos cloud paquet` écrit `state/cloud/<action>.json` (seul écrivain, écriture atomique) : la consigne complète, composée 
docs/prd/06-23-runs-cloud-rapatries-m9.md:7 [cmdx1,Nomx1,pathx1] - R193. **Construction quotidienne.** Une tâche `\AgenticOS\cloud-paquet` reconstruit les paquets chaque jour (installée à 16:00) ; `agenticos cloud p
docs/prd/06-23-runs-cloud-rapatries-m9.md:8 [cmdx1] - R194. **La routine.** `agenticos cloud preparer <action> --horaire "<cron>"` écrit le corps de la routine claude.ai `iZy OS · <action>` (horaire en 
docs/prd/06-23-runs-cloud-rapatries-m9.md:10 [cmdx1] - R196. **Le rapatriement.** L'action de l'OS `cloud-rapatrier` (Haiku, lecture seule de la page et des routines) copie les dépôts dans son dossier de
docs/prd/06-24-suivi-post-livraison-m9.md:7 [cmdx1] - R203. **`suivi.json`.** L'historique vit dans `<sujets>/<id>/suivi.json`, un suivi par livraison (20 au plus). Le premier relevé fige le périmètre (
docs/prd/06-24-suivi-post-livraison-m9.md:10 [cmdx1] - R206. **Clôture.** Le relevé qui atteint la semaine 12 rend un bilan (verdict `succes`, `mitige`, `echec` ou `indetermine`, texte court). « Clore le
docs/prd/06-26-federation-des-fournisseurs-m10.md:6 [dotx1] - R216. **Découverte.** La clé `providerRoots` (défaut : le dossier parent de la racine du code, sauf racine de volume) désigne les dossiers où l'OS l
docs/prd/06-26-federation-des-fournisseurs-m10.md:8 [cmdx1] - R218. **Geste et état.** L'écran Actions montre un encart « Fournisseurs à accepter » avec les actions et outils déclarés ; « Accepter » et « Refuse
docs/prd/06-26-federation-des-fournisseurs-m10.md:11 [cmdx1] - R221. **Un seul registre.** Le serveur et `agenticos run` lisent le même registre. Une tâche planifiée qui vise l'action d'un fournisseur non accept
docs/prd/06-27-installation-et-mise-a-jour-m10.md:25 [cmdx1] - R230. **Déclaration.** Une action déclare sous `suggestion:` une `cadence` (un des quatre modèles de `agenticos schedule`, avec ses paramètres permi
docs/prd/06-27-installation-et-mise-a-jour-m10.md:27 [cmdx1] - R232. **Liste du poste.** `agenticos suggestions` (texte, ou `--json` pour la procédure) liste, pour chaque action qui porte une suggestion, la cade
docs/prd/06-27-installation-et-mise-a-jour-m10.md:31 [cmdx2] - R236. **Une suggestion n'agit jamais seule.** Rien n'est planifié ni accordé sans `agenticos schedule` ou `agenticos autonomie` lancés après un gest
docs/prd/06-27-installation-et-mise-a-jour-m10.md:37 [cmdx1] - R240. **Diagnostic.** `scripts/Test-Station.ps1` contrôle le poste et rend un objet JSON (format 1) sur la sortie standard : contexte, un contrôle p
docs/prd/06-27-installation-et-mise-a-jour-m10.md:44 [Nomx1,dotx2] - R247. **Procédure d'un fournisseur.** Un fournisseur livre `.agenticos/INSTALL.md` et `.agenticos/Test-Station.ps1`, au même format. Le diagnostic d
```

### (b) Prose datée : comptes seulement

| Groupe | fichiers touchés | total | cmd | Nom | ENV | dot | path | hdr |
|---|---|---|---|---|---|---|---|---|
| docs/adr/ (50 de 65) | 50 | 252 | 112 | 61 | 40 | 13 | 21 | 6 |
| docs/sessions/ (24 fichiers) | 24 | 100 | 22 | 44 | 2 | 12 | 30 | 1 |
| .paul/archive/STATE-historique.md | 1 | 7 | 2 | 1 | 1 | 1 | 1 | 0 |
| .paul/phases/ (plans, résumés, audits, grillings) | 79 | 750 | 204 | 205 | 195 | 60 | 64 | 23 |

`X-AgenticOS` (en-tête HTTP de la garde anti-CSRF) : 6 dans les ADR (0033 l.104 et 186, 0044 l.42 et 71, 0053 l.52, un autre), 1 dans docs/sessions/2026-11-24 (l.62), 23 dans `.paul/phases`. Hors du périmètre prose : c'est du code (garde `src/server/guard.ts`) ; le guide et le PRD n'en parlent pas.

### Ce que les docs disent déjà du renommage

- `.paul/phases/11-partage/49-50-grilling.md:63` **D422** : le renommage de #51 passe avant l'installation de Laurent. CLI, dossier `\AgenticOS\` du Planificateur, variables `AGENTICOS_*` et nom du dépôt sont renommés avant ; la migration ne se fait que sur le poste d'Arnaud. Aussi l.121 (routines documentées dans CLAUDE.md : dossier du Planificateur renommé) et l.127 (#51 : « Renommage complet avant le partage »), l.132 (#49 dépend de #51).
- `.paul/phases/11-partage/49-50-inventaire.md:54` : `runs/` par poste relève de #51.
- `docs/adr/0026-configuration-par-utilisateur.md:14` : rien n'est déplacé avant M10 (production inchangée pendant l'observation de M5).
- `docs/adr/0026-configuration-par-utilisateur.md:51` : `scripts/Start-Server.ps1` écrit ses journaux dans `<racine>\state` malgré `stateDir` ; sera aligné avec M10.
- `docs/adr/0026-configuration-par-utilisateur.md:53` : « Restent pour M10 » : dossier `\AgenticOS\` et nom `serveur` de `Install-StartupTask.ps1`, verrou de file `AGENTICOS_LOCK_DIR`, format `agentpo-execution-log` (déjà retiré le 30 novembre, ADR-0043).
- `docs/guide-utilisateur.md:5` : le nom technique `agenticos` reste (CLI, dossier `\AgenticOS\`, `AGENTICOS_*`, noms de dossiers et de fichiers) « jusqu'à M10 » ; le guide cite donc ce nom dans toute commande, tâche ou chemin. À réécrire au renommage.
- `PRODUCT.md:43` : « Nom : iZy OS (nom technique `agenticos` pour le CLI, `\AgenticOS\` pour les tâches, jusqu'à M10) ».
- `docs/roadmap.md:86` (M6, #31) : « Renommage de l'interface en iZy OS (identifiants techniques inchangés jusqu'à M10) ». #31 est donc livré (interface seule) : roadmap l.93.
- `docs/roadmap.md:135` (M10) : « `runs/` par poste et renommage complet des identifiants techniques, avec migration des tâches planifiées » (c'est #51).
- `docs/sessions/2026-11-24-etat-des-lieux.md:8` : « Aucun identifiant technique renommé (#51 en M10) ». L.37 : #31 = interface renommée iZy OS, logo Z (PR #58, #59). L.62 : restent pour #51 les seuls identifiants : CLI `agenticos`, `\AgenticOS\`, `AGENTICOS_*`, `X-AgenticOS`, dossier `LOCALAPPDATA\AgenticOS`, valeur stockée du fournisseur. L.64 : autres restes M10 (commentaires nommant Arnaud, `persona.yaml`, dossier de tâche d'`Install-StartupTask.ps1`, `cloudId` dans d'anciennes maquettes).
- `.paul/ROADMAP.md:160` : phase 7 / M6 inclut « renommage iZy OS » (#31) ; l.164 : phase 11 / M10 « `runs/` par poste et renommage des identifiants (#49 à #51) » ; l.33 : M10 « Not started » (périmé, M10 a livré #11, #221, #223).
- `docs/bascule-routines.md` : aucun engagement de renommage ; il fige la commande `agenticos run`, le dossier `\AgenticOS\` (l.96-98) et un chemin absolu `...\Projets\AgenticOS\src\cli.ts` (l.80) : à mettre à jour.
- `docs/adr/0062-federation-des-fournisseurs.md:16,18,23` : convention `<fournisseur>/.agenticos/actions.yaml` (découverte, nom de fournisseur = dossier parent de `.agenticos`) et `%USERPROFILE%\.agenticos\fournisseurs\brief-matinal` ; aucune mention du renommage. Le renommer casse la découverte chez AgentPO (`AgentPO/.agenticos/`), à coordonner (ouro84/agentpo#236, #239).
- `docs/adr/0063-installation-et-mise-a-jour-par-procedure-versionnee.md:19,40,55,56` : README (prompt d'amorce) et `INSTALL.md` livrés par #49 ; porte « mise à jour » et CHANGELOG par #50 ; `scripts/Test-Station.ps1` et `agenticos diagnostic --json` par #223 ; fournisseur : `<fournisseur>/.agenticos/INSTALL.md` et `.agenticos/Test-Station.ps1` (agentpo#239). L.25 : dossier d'installation par défaut `%USERPROFILE%\izy` (déjà iZy), mais la racine du diagnostic montre encore `...\izy\AgenticOS` (guide 21/01 l.61, 65) et le paramètre `-AgenticOS` du contrat Test-Station (guide 21/02 l.18, `Test-Station.ps1`).
- `docs/prd/06-27-installation-et-mise-a-jour-m10.md:44` (R247) : un fournisseur livre `.agenticos/INSTALL.md` et `.agenticos/Test-Station.ps1`.
- ADR-0065 (valeurs de poste, #221) : rien sur le renommage ; elle lit la clé `poste` de `config.yaml` (`%USERPROFILE%\.agenticos\`).

### Points à trancher pour #51 (constat, pas de recommandation)

1. `.agenticos/` est une convention de contrat avec les fournisseurs (AgentPO, AgentQA, brief-matinal) et avec le PRD R216, R247 : le renommer touche aussi AgentPO (`.agenticos/actions.yaml`, `INSTALL.md`, `Test-Station.ps1`).
2. L'ADR-0026 liste des restes M10 à solder ensemble (`AGENTICOS_LOCK_DIR`, nom `serveur`, alignement `Start-Server.ps1`).
3. Le nom du dépôt `agenticOS_isybuy` apparaît dans CLAUDE.md l.1 et 17, `.paul/config.md`, `.paul/paul.toml`, `PROJECT.md`, `ROADMAP.md` : la section « Traçabilité des sessions » de CLAUDE.md contient aussi les commandes `gh project item-add 9 --owner ouro84`.
4. Un renommage d'ADR acceptées n'est pas prévu : une nouvelle ADR (numéro suivant) est la voie documentée (CLAUDE.md « Où lire quoi »).

## Inventaire poste pour #51 (renommage AgenticOS -> iZy OS)

Relevé en lecture seule le 2026-12-09 (soir). Rien modifié.

### 1. Dépôt AgentPO

Chemin : `C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Projets\AgentPO`. Branche courante : `master`. `git status --short` : ` M connaissance/capacite-sprints.json`, ` M connaissance/ecrans.md`, `?? .impeccable/`.

Recherche `agenticos|agenticOS_isybuy` (casse libre, hors `.git`, `journal/sorties`) : 747 lignes hors `.claude/worktrees/` (6 worktrees d'agents, copies à ignorer). Liste brute complète : `C:\Users\Arnaud\AppData\Local\Temp\claude\s\963010444287\scratchpad\agentpo-hits.txt` (747 lignes, hors worktrees : h2.txt).

| Catégorie | Lignes | Nature |
|---|---|---|
| Manifeste `.agenticos/actions.yaml` (seul fichier du dossier `.agenticos/`) | 76 | 3 fonctionnelles, reste prose |
| `CLAUDE.md` | 12 | prose + chemins `..\AgenticOS` + nom du dossier `.agenticos/actions.yaml` |
| `CLAUDE.local.md` (généré par `scripts/poste.py ecrire`) | 3 | fonctionnel : `C:/Users/Arnaud/.agenticos/config.yaml`, `<agenticos>` = chemin du dépôt AgenticOS |
| `scripts/` (hors tests, consignes) | 73 | surtout prose ; fonctionnel listé ci-dessous |
| `scripts/consignes/` + `scripts/extractions/` | 7 | prose |
| `scripts/tests/` | 42 | fonctionnel (tests lisent `.agenticos/actions.yaml`, `AGENTICOS_CONFIG`, `~/.agenticos/config.yaml`, chaîne `agenticOS_isybuy#164`) |
| Skills `.claude/skills/` | 53 | prose (1 contrat de forme avec AgenticOS : `ouro84/agenticOS_isybuy` cité dans `product-reponse/references/boite.md:57`) ; `specs-reader/tests/skill.test.mjs` : 2 à vérifier |
| Agents `.claude/agents/` | 2 | prose (`product-agent-delivery.md:38`, `product-agent-refinement.md:26`) |
| `.claude/settings.json`, `settings.local.json` | 0 | aucune |
| Docs (README, PRD, ROADMAP, connaissance, docs, specs, journal, .paul) | 477 | prose historique |
| Autres (`operateur.example.yaml:7`, `connaissance/couverture-preuves.json`, 2 fichiers `.paul/.../10-01-*`) | 4 | prose / données |

`Invoke-Routine.ps1` : absent du dépôt AgentPO et introuvable sous `Projets\` (profondeur 4). Retiré. Plan : `docs/superpowers/plans/2026-11-27-retrait-invoke-routine.md` ; `scripts/Routine-Lib.ps1:2` : « le lanceur des autres routines, est retiré depuis leur bascule vers AgenticOS (#94) ». `README.md:212` : depuis le 24 novembre, les tâches lancent `node src/cli.ts run <routine>`. Aucune tâche planifiée ne l'appelle (voir 3).

### Occurrences fonctionnelles (chemin, variable, commande)

- `.agenticos/actions.yaml` lui-même : nom du dossier de convention fournisseur ; clé de valeur de poste `poste.agenticos` (l.41, défaut l.44 `'%USERPROFILE%\izy\AgenticOS'`), utilisée l.1199, 1251, 1303 (`'{{poste.agenticos}}/runs'`, `/sujets`). Tout le reste (74 lignes) est du commentaire. 39 actions.
- `scripts/commandes.py:24` : `MANIFESTE = DOSSIER.parent / ".agenticos" / "actions.yaml"` (+ l.4 docstring).
- `scripts/poste.py:44` : `MANIFESTE = RACINE / ".agenticos" / "actions.yaml"` ; `:80-82` : lit `AGENTICOS_CONFIG`, sinon `%USERPROFILE%\.agenticos\config.yaml` ; `:350` texte écrit dans `CLAUDE.local.md`.
- `scripts/Get-DerniereVeille.ps1:35-36` : `$env:AGENTICOS_RUNS_DIR`, sinon `..\AgenticOS\runs` (autorisé dans `~/.claude/settings.json:36`, chemin du script, pas le nom).
- `scripts/Test-Agents.ps1:51` : `Join-Path $Racine '.agenticos\actions.yaml'`.
- `scripts/refinement_runs.py:22`, `calibration_runs.py:26`, `boite_questions.py:32`, `mesure_boucles_testabilite.py:28` : `Path(...).parents[2] / "AgenticOS" / "runs"` (nom du dossier frère codé en dur). `scripts/lire_document.py:24` : `os.path.join(..., "AgenticOS", "sujets")`.
- Tests : `scripts/tests/test_manifeste.py:25,846,883`, `test_agents.py:75-133`, `test_poste.py:46-47,131,228`, `test_socle.py:17`, `test_couverture.py`.
- `scripts/Install-Global.ps1` et `scripts/global/*` : aucune occurrence.
- `scripts/Invoke-Preparation.ps1:7`, `Update-Graph.ps1`, `Jira.ps1` : commentaires (ex. « statut pour AgenticOS (agenticos run) »). Prose.
- `CLAUDE.md:51` : « Quatre tâches Windows (`\AgentPO\`) lancent `agenticos run <routine>` » (prose, déjà inexact : voir 3). `CLAUDE.md:55-66` : section « AgenticOS ».
- `scripts/couverture.py:48` : commentaire d'un mapping « Action AgenticOS -> skill » (prose) ; `scripts/couverture.py:4` lit les runs d'AgenticOS (prose, voir le code pour le chemin).

### 2. Invoke-Routine.ps1

Pas de fichier. Voir 1. Aucune tâche ne le lance : toutes les tâches `\AgentPO\` et `\AgenticOS\` appellent `node ... src\cli.ts run <action>` ou `Start-Server.ps1`.

### 3. Tâches planifiées

Toutes : compte `Arnaud`, LogonType `Interactive`, RunLevel `Limited`. Exécutable `C:\WINDOWS\System32\conhost.exe`, arguments `--headless "C:\Program Files\nodejs\node.exe" "C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Projets\AgenticOS\src\cli.ts" run <action>`. Dossier de travail : racine du dépôt AgenticOS pour `\AgenticOS\*`, vide pour `\AgentPO\*`.

Dossier `\AgenticOS\` (11 tâches) :

| Tâche | Action | État | Déclencheur | Dernier lancement / résultat | Prochain |
|---|---|---|---|---|---|
| audit-hygiene | `run audit-hygiene` | Ready | hebdo, 12:45 | 12-08 14:59 / 0 | 12-15 12:45 |
| boite-questions | `run boite-questions` | Ready | quotidien 07:30 | 12-09 08:34 / 0 | 12-10 07:30 |
| cloud-paquet | `run cloud-paquet` | Ready | quotidien 16:00 | 12-09 16:00 / 0 | 12-10 16:00 |
| cloud-rapatrier | `run cloud-rapatrier` | Ready | hebdo 07:45 + ouverture de session | 12-09 08:34 / 0 | 12-10 07:45 |
| datadog-releve | `run datadog-releve` | Ready | hebdo 13:30 (lundi, 1er du mois) | 12-07 13:30 / 0 | 2027-01-04 13:30 |
| prune | `run prune-runs` | Ready | quotidien 03:00 | 12-09 08:34 / 0 | 12-10 03:00 |
| rituel-sync-po | `run rituel-sync-po` | Ready | hebdo, début 12-15 14:30 | jamais (267011) | 12-15 14:30 |
| sante-connecteurs | `run sante-connecteurs` | Ready | quotidien 07:30 | 12-09 08:34 / 0 | 12-10 07:30 |
| serveur | `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ...\AgenticOS\scripts\Start-Server.ps1 -Node "C:\Program Files\nodejs\node.exe"` (via conhost `--headless`) | Running | ouverture de session | 12-09 16:29 / 267009 (en cours) | - |
| sonde-agenda | `run sonde-agenda` | Ready | hebdo 08:00, répétition PT3H | 12-09 20:03 / 0 | 12-10 08:00 |
| suivi-livraison | `run suivi-livraison` | Ready | hebdo, début 12-10 10:00 | jamais (267011) | 12-10 10:00 |

Dossier `\AgentPO\` (4 tâches, même forme d'arguments, sans dossier de travail) :

| Tâche | Action | État | Déclencheur | Dernier / résultat | Prochain |
|---|---|---|---|---|---|
| audit-hygiene | `run audit-hygiene` | Disabled (doublon désactivé de `\AgenticOS\audit-hygiene`) | hebdo 12:45 | 12-01 12:45 / 0 | 12-15 12:45 (affiché) |
| fin-de-sprint | `run fin-de-sprint` | Ready | hebdo 12:45 | 11-30 12:45 / 0 | 12-14 12:45 |
| rafraichissement-graphe | `run rafraichissement-graphe` | Ready | hebdo 12:45 | 12-03 12:45 / 0 | 12-10 12:45 |
| veille | `run veille` | Ready | hebdo 12:45 | 12-04 12:45 / 0 | 12-11 12:45 |

Aucune tâche dans un dossier `izy`. Aucune tâche ne cite `Invoke-Routine`. Les 15 tâches pointent le chemin du dépôt OneDrive directement par `src\cli.ts` : elles n'utilisent ni le shim npm ni `dist\`.

### 4. Variables d'environnement et CLI

- `AGENTICOS_*` ou valeur contenant `agenticos` : aucune en portée User, Machine, `HKCU:\Environment` ni dans le process courant. Seul `AGENTICOS_PARENT_PID` est posé à l'intérieur du processus serveur par `Start-Server.ps1:77`.
- PATH utilisateur : aucun dossier AgenticOS. Contient `C:\Users\Arnaud\AppData\Roaming\npm` (prefix global npm).
- `Get-Command agenticos -All` : `C:\Users\Arnaud\AppData\Roaming\npm\agenticos.ps1`, `agenticos.cmd` et `agenticos` (shim sh). Le `.cmd` lance `node "%dp0%\node_modules\agenticos\bin\agenticos.js" %*`.
- `npm ls -g --depth=0` : `@anthropic-ai/claude-code@2.1.318`, `agenticos@1.0.0 -> .\..\..\..\OneDrive - iSYBUY\Documents\Claude\Projets\AgenticOS`, `npm@12.2.1`. `Roaming\npm\node_modules\agenticos` est une jonction vers le dépôt OneDrive (donc le CLI global pointe le dépôt de développement). Le nom de paquet `agenticos` vient de `package.json` (bin `agenticos`).

### 5. `%USERPROFILE%\.agenticos\`

Fichiers : `config.yaml` (2762 o), `config.yaml.avant-11` (1211 o), dossier `fournisseurs\brief-matinal\` (`actions.yaml` 1382 o + dossier `consignes\`).

Clés de `config.yaml` : `operatorName`, `taskFolders`, `claudeDebugLog`, `jiraBrowseUrl`, `autoRunsPerDay`, `cloudDropPage`, `cloudConnectors` (Notion, Microsoft_365), `cloudEnvironmentId`, `providers`, `poste` (sous `AgentPO` : `python`, `codeIsybuy`, `codeIsybuyTestci`, `codeIsybuyHisto`, `grapheProd`, `grapheTestci`, `specs`, `agenticos`, `tempClaude`, `skillRefinement`, `suiviReleases`, `espaceClients`, `agentqa`).
Pas de `runsDir`, `stateDir`, `registry` : défauts déduits de la racine du code.
- `taskFolders` : `['\AgentPO\', '\AgenticOS\']`
- `providers` : `...\AgentPO\.agenticos\actions.yaml`, `...\AgentQA\.agenticos\actions.yaml`, `C:\Users\Arnaud\.agenticos\fournisseurs\brief-matinal\actions.yaml`
- `poste.AgentPO.agenticos` : `C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Projets\AgenticOS`
- Autres `poste` : python `...\Python312\python.exe`, `codeIsybuy C:\dev\isybuy\ibatsolution` (+ `-testci`, `-histo`), graphes `C:\dev\code-prod-graphify`, `C:\dev\code-testci-graphify`, `specs ...\Projets\Specs`, `tempClaude ...\AppData\Local\Temp\claude`, `agentqa ...\Projets\AgentQA`.

`%LOCALAPPDATA%\AgenticOS` : existe ; contient seulement `locks\` (15 sous-dossiers à nom hexadécimal, 0 fichier). Dossier `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc` (app MSIX) présent, non fouillé.

### 6. Données

Racine de la production : `C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Projets\AgenticOS` (dans OneDrive). `runs\`, `state\`, `sujets\` sont sous cette racine (dossiers réels, pas de jonction).
- `runs\` : 441 dossiers de run, 2748 fichiers, 131,7 Mo. Plus ancien `20261013-161741-rafraichissement-graphe-1681`, plus récent `20261209-200340-sonde-agenda-07b5`.
- `state\` : 10 fichiers, 0,1 Mo. `sujets\` : 13 fichiers, 0,5 Mo.
- `node_modules` : jonction vers `C:\dev\agenticos-prod\node_modules` (hors OneDrive). `C:\dev\agenticos-prod` ne contient que ce `node_modules` (pas de dépôt git).
- `dist\` existe.

### 7. Copies du code

- Copie OneDrive (production et développement) : branche `main`, remote `origin https://github.com/ouro84/agenticOS_isybuy.git`. Sert la production : tâches et serveur lancent `...\AgenticOS\src\cli.ts` (processus serveur PID 18964, démarré 16:29).
- `git worktree list` : 8 worktrees `C:/dev/agenticos-11` (`docs/11-livraison`), `-131` (`feat/131-epurer-ihm`), `-159` (`feat/159-param-non-cite`), `-217` (`feat/217-lu-d-office`), `-221` (`feat/221-valeurs-de-poste`), `-222` (`feat/222-suggestions-manifeste`), `-223` (`feat/223-diagnostic-poste`), `-224` (HEAD détaché). Tous avec le même remote.
- Autres dans `C:\dev` : `agentpo-11/-159/-224/-237/-48` (remote `ouro84/agentpo.git`), `agentqa-133/-30-11/-fix` (remote `ouro84/agentqa.git`), `agenticos-prod` (node_modules seul), `code-prod-graphify`, `code-testci-graphify`, `isybuy`, `maquettes-m7`, et beaucoup de fichiers journaux/messages (`ci-*.log`, `msg-*.txt`, `pr-*.md`).
- Remote AgentPO : `https://github.com/ouro84/agentpo.git`.

### 8. Réglages Claude Code

- `C:\Users\Arnaud\.claude\settings.json` : aucune occurrence de `agenticos`/`izy`. Contient des règles `Bash(powershell -NoProfile -File "C:/Users/Arnaud/OneDrive - iSYBUY/Documents/Claude/Projets/AgentPO/scripts/<script>.ps1"*)` et `Bash("<python>" ".../AgentPO/scripts/<script>.py"*)` (chemins AgentPO seuls). Aucune règle `Bash(agenticos …)` ni `PowerShell(agenticos …)`.
- `C:\Users\Arnaud\.claude\settings.local.json` : absent.
- `C:\Users\Arnaud\.claude\CLAUDE.md` : pas de `agenticos` ; section AgentPO (chemin du dépôt AgentPO) et section Vault.
- AgenticOS `.claude\settings.json` : absent ; `.claude\settings.local.json` présent, sans occurrence.
- AgentPO `.claude\settings.json` : sans occurrence (graphify hooks, permissions MCP Atlassian/Datadog) ; `settings.local.json` : une ligne `Read(//c/Users/Arnaud/OneDrive - iSYBUY/Documents/Claude/Projets/AgentQA/...)`, sans occurrence.
- Aucun autre `.json` à la racine de `~\.claude` ne contient `agenticos`.

### 9. Serveur et runs

- Port 4680 : écoute sur `127.0.0.1`, processus PID 18964 (`node.exe ... AgenticOS\src\cli.ts serve`, lancé par la tâche `\AgenticOS\serveur`).
- Aucun `node` de run en cours (`cli.ts run`). Les autres `node` actifs sont des serveurs MCP (`server-pdf`, `mcp-remote dodojo`), sans lien.

### Points d'attention pour le renommage

1. `.agenticos/` (convention fournisseur) est lu par `scripts/poste.py`, `commandes.py`, `Test-Agents.ps1`, tests, et cité dans `config.yaml` (`providers`) pour AgentPO, AgentQA et `fournisseurs\brief-matinal`.
2. `config.yaml` : `taskFolders` cite `\AgenticOS\` ; `poste.AgentPO.agenticos` et défaut du manifeste (`%USERPROFILE%\izy\AgenticOS`) portent le nom du dossier.
3. 15 tâches planifiées : chemin du dépôt `...\Projets\AgenticOS\src\cli.ts` en dur dans les arguments (renommer le dossier casse toutes les tâches, le shim npm global et `node_modules` jonction).
4. `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR`, `AGENTICOS_PARENT_PID` : aucune n'est posée sur le poste ; l'AgentPO les lit seulement.
5. Dossier frère `AgenticOS` codé en dur côté AgentPO dans 5 scripts Python (`refinement_runs.py`, `calibration_runs.py`, `boite_questions.py`, `mesure_boucles_testabilite.py`, `lire_document.py`) et dans `Get-DerniereVeille.ps1`.
6. `CLAUDE.md` d'AgentPO l.51 mentionne encore « Quatre tâches Windows (`\AgentPO\`) » alors qu'il en existe 11 sous `\AgenticOS\` et 4 sous `\AgentPO\` (dont 1 désactivée, doublon).
