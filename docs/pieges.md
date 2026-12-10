# Pièges connus de l'environnement

Constats vérifiés sur le poste d'Arnaud, sortis de `CLAUDE.md` le 4 décembre 2026 (#167) pour alléger le contexte de démarrage. `CLAUDE.md` garde un index d'une ligne par piège : lire ici la section concernée avant de toucher au sujet, pas le fichier entier.

## Consigne de `claude -p` par l'entrée standard

La consigne passe à `claude -p` par l'entrée standard. En argument, PowerShell 5.1 la coupe au premier saut de ligne (incident AgentPO du 5 au 7 octobre 2026).

## Recherche de `claude.exe`

Le runner cherche `claude.exe` dans l'ordre : `IZY_OS_CLAUDE` (tests), `claudePath` de la configuration (ADR-0026), dossier npm global (`%APPDATA%\npm\node_modules\@anthropic-ai\claude-code\bin`), installateur natif (`%USERPROFILE%\.local\bin`), puis chaque dossier de `PATH` (hors `WindowsApps`). Jamais `claude.cmd` (un batch demande un shell) ; les tâches planifiées n'ont pas le `PATH` d'une session interactive. `/api/health` signale l'absence de `claude` (champ `claude`, erreur `claude` avec `fix`, cache de 5 s) ; le dashboard l'affiche sous le bandeau, avec toutes les erreurs de santé (sondage de 20 s).

## PowerShell 5.1 et `ConvertFrom-Json`

PowerShell 5.1 : `$x | ConvertFrom-Json` passe un tableau JSON comme un seul objet ; `[string]$element` le joint alors par des espaces. Écrire `ConvertFrom-Json $texte` puis `foreach`. La lecture du Planificateur (ADR-0018) s'y est prise : tâches lues vides sans erreur.

## Règles de permission de Claude Code

Règles de permission de Claude Code (vérifiées le 17 novembre 2026) : une écriture limitée s'écrit `Edit(dossier/**)`, `Write(...)` avec chemin est ignorée ; une règle `Bash(...)` ne couvre pas l'outil `PowerShell` ; `ask` l'emporte sur tout `--allowedTools`, y compris un `ask` de `~\.claude\settings.json` (suite autorisée refusée le 23 novembre 2026). Une règle de manifeste se prouve par un run réel : lire `permission_denials` dans le CR.

## Durée et délais de la suite de tests

La suite complète dure 2 min 30 à 6 minutes et ses tests de délai échouent quand la machine est chargée ou passe en veille moderne (tests figés 290 secondes, événements 506 et 507 de Kernel-Power dans le journal Système) : la lancer seule, veille bloquée, avant de conclure à une régression.

Commande vérifiée le 9 décembre 2026 (#231), à lancer par l'outil PowerShell depuis le dossier du clone, en arrière-plan :

```powershell
$t = Add-Type -Name Veille -Namespace IzyOs -PassThru -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
# ES_CONTINUOUS | ES_SYSTEM_REQUIRED : 0x80000001 écrit en décimal, le littéral hexadécimal est un Int32 négatif sous PowerShell 5.1.
if ($t::SetThreadExecutionState([uint32]2147483649) -eq 0) { throw 'veille non bloquée' }
try { cmd /c "npm run ci > C:\dev\ci-<n>.log 2>&1"; $code = $LASTEXITCODE } finally { [void]$t::SetThreadExecutionState([uint32]2147483648) }
exit $code
```

Deux erreurs à ne pas refaire. `SetThreadExecutionState(0x80000001)` échoue à la conversion en `UInt32` : la veille n'est pas bloquée, et sans contrôle du retour, rien ne s'arrête. `npm run ci *> fichier` sous PowerShell 5.1 écrit le journal en UTF-16, que `grep` ne lit pas ; la redirection par `cmd /c` le garde en UTF-8. Bilan : `grep -aE "(tests|pass|fail|cancelled) [0-9]+$"` dans le journal.

## Configuration lue par un test hors `node --test`

Configuration (ADR-0026) : un test lancé hors `node --test` (`node test/x.test.ts`, `--test-isolation=none`) lit la vraie configuration du poste (`NODE_TEST_CONTEXT` absent) ; les tests qui lancent un run posent `IZY_OS_CONFIG` vers un fichier temporaire.

## Serveur isolé pour vérifier un affichage

Un second serveur lancé par `IZY_OS_CONFIG` (port, `runsDir`, `stateDir` et `subjectsDir` temporaires) ne touche pas la production. Mais avec un `runsDir` vide et les vrais fournisseurs, il lance de lui-même les rôles qu'il ne trouve pas à jour : constaté le 9 décembre 2026 (#231), trois runs réels de lecture (`notion-todo`, `agenda-du-jour`, `attentes-jira`) dans la minute qui a suivi le démarrage du serveur et l'ouverture du dashboard. Ils lisent Notion, Outlook et Jira et consomment des jetons. Pour une vérification d'affichage, garder dans la configuration isolée un fournisseur sans rôle `fournit` (fixture de test), ou arrêter les runs nés par `izy-os stop <id>` avec la même `IZY_OS_CONFIG`, puis le serveur.

Depuis #225, ce serveur lance aussi, 30 secondes après son démarrage, un `git fetch` sur le clone qui le sert et sur chaque fournisseur chargé (avis de mise à jour, ADR-0069). Le fetch ne touche pas la copie de travail, mais il interroge GitHub et met à jour les refs distantes des vrais dépôts. Le couper sur un serveur isolé : `updateCheckHours: 0` dans sa configuration, ou `IZY_OS_NO_UPDATE_CHECK=1` dans son environnement.

## Scripts lancés par le serveur ou un worker

Scripts lancés par le serveur ou un worker (ouvrir, afficher dans l'explorateur, toast ; vérifié le 27 novembre 2026, ADR-0033 D130, ADR-0017) : jamais `detached: true` sur un `powershell.exe`. Sans `detached`, Node range l'enfant dans un objet job fermé avec le parent : un worker qui sort aussitôt (`cli.ts` fait `process.exit(0)`) tue son toast, d'où `awaitToasts`, et l'attente doit garder la boucle vivante (pas d'`unref`, sinon Node sort sur une promesse en suspens). Sous la tâche planifiée (`conhost --headless`), il sort avec 0 sans exécuter le script, et la route répond quand même 202. Un lancement depuis une session interactive ne le montre pas : se prouver par une tâche planifiée ponctuelle (`conhost.exe --headless powershell.exe -File …`, `LogonType Interactive`) et un fichier-témoin écrit par le script.

## Toast Windows

Toast Windows (ADR-0017) : émis par le worker (`src/runs/toast.ts`), qui lance `scripts/Show-Toast.ps1` détaché ; les données passent par l'environnement, jamais en argument. Il est coupé quand `IZY_OS_CLAUDE` ou `IZY_OS_RUNS_DIR` est défini (donc dans tous les tests) : pour en voir un, `IZY_OS_TOAST_FORCE=1`. Un `.ps1` sans BOM est lu en ANSI : ce script reste en ASCII. Dans une regex PowerShell, `$` accepte un saut de ligne final ; valider une entrée avec `\z`.

## Modèle d'un run `claude`

Modèle d'un run `claude` (ADR-0042) : choix au lancement (`--modele`, liste fermée haiku, sonnet, opus), sinon `model:` du manifeste, sinon fiche d'agent (pas de `--model`), sinon `defaultModel` de la configuration (Sonnet) ; `defaultModel: inherit` revient au modèle de `~\.claude\settings.json`, qui reste en Opus pour les sessions interactives. Rejouer et les suites gardent le choix (`meta.modelChoice`) ; un test qui fige les arguments de `claude` voit `--model sonnet`. Le modèle réel se lit dans `meta.model` (`system/init`), le coût par modèle dans `meta.costByModel` (`result.modelUsage`, sous-agents compris).

## `claude -p --agent <nom>`

`claude -p --agent <nom>` (vérifié le 18 novembre 2026) : le nom est le `name:` d'une fiche de `.claude/agents/` du cwd, pas un chemin. La fiche plafonne les outils, `--allowedTools` ne fait qu'autoriser dedans. Un sous-agent (`Agent`, `Task`) retrouve tous les outils. `system/init` ne nomme pas l'agent. Une reprise (`--resume`) garde la fiche de la session même sans `--agent` ; `--agent general-purpose` la remplace (vérifié le 23 novembre 2026, ADR-0024).

## Commandes en `claude -p`

Commandes en `claude -p` (vérifié le 18 novembre 2026, issue #23) : l'outil `PowerShell` refuse toujours `powershell -File …` (processus imbriqué), quelle que soit la règle ; une commande composée est découpée et chaque morceau doit être couvert. La forme qui passe : `cd "<cwd>" && powershell -NoProfile -File scripts/X.ps1 …` dans `Bash`, avec la règle `Bash(powershell -NoProfile -File scripts/X.ps1 *)`.

## App desktop Claude en paquet MSIX

App desktop Claude = paquet MSIX (vérifié le 20 novembre 2026, ADR-0020) : un shell ou un serveur lancé depuis cette session voit un `AppData` virtualisé (autre `claude.exe` au même chemin, autre authentification). Ce que vit le serveur de la tâche `izy-osserveur` ne se reproduit que depuis une tâche planifiée (tâche ponctuelle `-AllowStartIfOnBatteries`, sinon elle reste « Queued » sur batterie). `claude --debug-file <f>` dit pourquoi les connecteurs sont coupés (`[claudeai-mcp]`).

Vérifié le 9 décembre 2026 (#223) : les copies écrites depuis l'app vivent dans `%LOCALAPPDATA%\Packages\Claude_<éditeur>\LocalCache\Roaming\` (on y trouvait `npm\…\claude.exe` 2.1.318 et `Python\Python312`), et elles masquent les vrais fichiers pour les processus de l'app. `GetCurrentPackageFullName` y rend 15700 (« pas de paquet ») : seule la chaîne des parents (`Win32_Process`, un exécutable sous `\WindowsApps\Claude_`) dit qu'un shell descend de l'app. `scripts/Test-Station.ps1` s'en sert, et propose dans un terminal hors de l'app tout geste qui écrit sous AppData (ADR-0063).

## Démarrage de `claude` lent et variable

Démarrage de `claude` lent et variable (mesuré le 26 novembre 2026, #85) : de 2 s à 431 s entre `startedAt` et `system/init` d'un run, sans aucun événement avant les hooks SessionStart ; `claude auth status` dépasse 15 s depuis le serveur et répond en 1,3 s depuis une session. Mesurer par `claudeDebugLog: true` (`claude-debug.log` du run, `state\claude-auth-debug.log`). `--debug-file` s'ajoute au fichier, et se place avant `auth` : `claude auth status --debug-file` est refusé (« unknown option »). Cause lue dans le journal de la sonde : chaque instance de `claude`, `auth status` compris, réécrit `~\.claude.json` (206 Ko) sous un verrou partagé (« Lock acquisition took longer than expected - another Claude instance may be running ») ; tuée en pleine écriture, elle laisse un `.claude.json.tmp.*`. D'où une sonde à 60 s, et l'avertissement `claude-lent` plutôt qu'une erreur de login. Les runs partent sans hooks (`--settings {"disableAllHooks":true}`, ADR-0058) : 3,7 s au lieu de 6 à 8 s jusqu'à `init` sur poste calme. `--bare` est inutilisable (il ne lit pas le login OAuth), `--safe-mode` aussi (il coupe les skills du projet), et les plugins restent : les skills d'AgentPO en appellent.

## `CLAUDE_CODE_OAUTH_TOKEN`

`CLAUDE_CODE_OAUTH_TOKEN` (variable utilisateur, `setup-token`) : portée `user:inference`, donc ni connecteurs claude.ai ni plugins du compte. Le runner la retire pour `mcp: claudeai`, qui dépend alors d'un `claude auth login` valide fait hors de l'app desktop.

## Outils `Artifact`, `ArtifactData`, `ArtifactComments`

Outils `Artifact`, `ArtifactData`, `ArtifactComments` (vérifié le 20 novembre 2026, claude 2.1.318) : coupés par défaut en `claude -p` (« sdk_default_off »), `--allowedTools` ne les allume pas. Le runner pose `CLAUDE_CODE_ARTIFACT=1` quand l'action en déclare un ; ils demandent aussi le login du poste (`mcp: claudeai`).

## Écriture sur claude.ai en `claude -p`

claude.ai en `claude -p` (vérifié le 3 décembre 2026, ADR-0056) : `ArtifactData set`, `RemoteTrigger create` et `update` demandent une approbation que ni `--allowedTools`, ni `--permission-mode acceptEdits`, ni un `--permission-prompt-tool` ne donnent. Le poste ne fait que lire claude.ai ; une routine se crée depuis une session Claude, devant Arnaud. Une routine cloud lit le OneDrive par le connecteur Microsoft 365 (`read_resource`, `?as=file` pour l'octet), pas un `.yaml`.

## OneDrive et copies de production

Constaté le 4 décembre 2026 (#7) : un `npm install` dans la copie OneDrive d'AgenticOS a réécrit environ 4 800 fichiers de `node_modules`, et la synchro est restée bloquée plus d'une heure, sans erreur affichée. Tout fichier écrit ensuite (paquet cloud, runs) attend son tour. Depuis, `node_modules` de la production est une jonction vers `C:\dev\agenticos-prod\node_modules` : OneDrive ne la suit pas. Après un `npm ci` dans la copie OneDrive, vérifier que `(Get-Item node_modules).LinkType` vaut encore `Junction`. L'état d'un fichier dans l'Explorateur (`System.StorageProviderState`) peut rester « en cours d'envoi » alors que le fichier est déjà en ligne : seul un passage cloud le prouve.

## Arguments d'un `.ps1` par position

Les `args` d'un `.ps1` (runner `script` ou `prepare`) arrivent par position : `-Profil x` dans la liste lie `-Profil` comme une valeur, pas comme un paramètre nommé (vérifié le 17 novembre 2026, `test/prepare.test.ts`).
