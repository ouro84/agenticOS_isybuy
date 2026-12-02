# AgenticOS (agenticOS_isybuy)

Cockpit local d'Arnaud pour lancer, suivre et relire ses agents Claude (AgentPO, specsReader, refinement, brief…). Un seul utilisateur, sur son PC Windows. Le produit tient en une boucle : **lancer → suivre en direct → relire le CR → valider ou relancer**.

## Où lire quoi

- `docs/PRD.md` : besoin, concepts (action, runner, run, CR, statut, fournisseur, iZy), exigences, format du manifeste. Lire avant toute fonctionnalité nouvelle.
- `docs/roadmap.md` : jalons M0 à M5 et critères de sortie. Lire pour savoir ce qui est dans le périmètre du jalon en cours.
- `docs/adr/` : décisions d'architecture, une par fichier. Lire l'ADR concernée avant de toucher à l'exécution des runs, au stockage, aux statuts, aux permissions ou à la stack. Toute décision structurante nouvelle donne une nouvelle ADR (numéro suivant, format contexte / décision / conséquences) ; une ADR remplacée passe au statut « Remplacée par NNNN ».
- `docs/guide-utilisateur.md` : ce que l'outil fait et comment s'en servir, écran par écran, avec le format du manifeste. À tenir à jour dans le même commit que tout changement visible.
- `docs/sessions/` : état des lieux de fin de session (ce qui a été fait, où en est le projet, ce qui reste).
- `docs/bascule-routines.md` : procédure pour passer une routine AgentPO d'`Invoke-Routine.ps1` à `agenticos run` (M5, R23). Geste d'Arnaud : runs réels et tâches planifiées.
- `.paul/` : état du jalon et du plan en cours (méthode PAUL, comme AgentPO).
- GitHub : repo privé `ouro84/agenticOS_isybuy`, projet [« AgenticOS — Roadmap »](https://github.com/users/ouro84/projects/9) (vues Kanban et Roadmap). Un jalon de la roadmap = un milestone GitHub.

## Traçabilité des sessions

Chaque session de travail est tracée dans une issue du repo :

1. En début de session, retrouver l'issue du travail en cours (`gh issue list`) ou en créer une, rattachée au milestone du jalon et ajoutée au projet. La passer en « In progress ».
2. En fin de session, mettre l'issue à jour avant de rendre la main : un commentaire qui dit ce qui a été fait, ce qui reste, les décisions prises et les blocages ; le statut dans le projet (« In progress », « Stand by » avec la raison, ou « Done » et issue fermée).

Statuts du kanban : Backlog, In progress, Stand by, Done.

Ajouter une issue au projet par `gh project item-add 9 --owner ouro84 --url <issue>` puis régler le statut par `gh project item-edit` : l'option `--project` de `gh issue create` a échoué sans erreur visible le 8 octobre 2026.

## Invariants

Ces règles viennent des ADR ; elles tiennent tant que l'ADR source n'est pas remplacée.

- **Coquille neutre** (ADR-0001) : l'OS contient de la plomberie, jamais de savoir métier. Les consignes et les skills restent chez leur fournisseur (AgentPO en premier) ; le manifeste pointe vers elles.
- **Un seul chemin d'exécution** (ADR-0002, précisé par ADR-0009) : tout run, manuel ou planifié, passe par le CLI `agenticos run`, qui tourne en process détaché et écrit dans `runs/<id>/`. Le serveur lance le CLI et observe les fichiers ; il ne garde aucun état qu'il ne puisse relire au démarrage.
- **Fichiers = vérité** (ADR-0003) : pas de base de données. Le dossier est synchronisé par OneDrive ; un index se reconstruit en mémoire.
- **Le serveur n'écrit rien dans `sujets/`** (ADR-0029, ADR-0032, ADR-0037, ADR-0044) : `sujet.yaml` vient de `sujet new` puis d'Arnaud, sauf la seule ligne `notion`, écrite par `agenticos sujet lier`, et les ajouts à `documents` ainsi que le dossier `pj/` (fichiers déposés), écrits par `agenticos sujet attach` ; le dépôt transite par un dossier temporaire hors de `sujets/` ; `etapes.json` (marques d'étape) a pour seul écrivain `agenticos sujet marquer`, que le serveur lance par le launcher.
- **Autonomie** (ADR-0047) : `state/autonomie.json` a pour seul écrivain `agenticos autonomie`, que le serveur lance par le launcher. Un geste automatique part du worker en fin de run, par `agenticos continue --auto`, qui revérifie tout sous le verrou et fait foi. Aucun outil proposable n'est accordé sans l'accord enregistré pour cette action et cet outil ; un geste automatique ne laisse aucune marque `qualite`.
- **Contrat de CR** (ADR-0005, complétée par ADR-0025 pour `A_REPONDRE` et le bloc `questions`) : chaque run finit sur un statut parmi ceux de l'ADR. Le préambule `_statut.md` injecté par l'OS est la seule définition du format attendu des agents.
- **Permissions** (ADR-0006, précisée par ADR-0014 et ADR-0015) : un run hérite du `.claude/settings.json` de son `cwd`, des `allowedTools` et des `add_dirs` de son action ; l'élargissement passe uniquement par « Autoriser et continuer », borné aux `proposable_tools` du manifeste. `bypassPermissions` et `--dangerously-skip-permissions` restent hors du code.
- **Rien de non fiable dans une ligne de commande** (ADR-0015) : le compte rendu d'un agent, un `meta.json` ou un `marks.json` relus sont des données modifiables. Une règle d'outil, un dossier, un modèle passés à `claude` viennent du registre ; un instantané relu est revalidé avant usage. Exceptions du modèle (ADR-0042) : `modelChoice` relu, revérifié contre la liste fermée, et, pour une suite autorisée sous fiche, le modèle relevé sur le parent, revérifié au motif. Le dossier préparé (ADR-0019) se déduit de l'identifiant du run, jamais d'un `meta.json`.
- **Réseau** : le serveur écoute sur `127.0.0.1` seulement.
- **Rien en dur** (ADR-0026) : aucun chemin, port, nom de personne, dossier de fournisseur ni emplacement d'outil dans le code ; tout passe par `src/config.ts` (`%USERPROFILE%\.agenticos\config.yaml`, `AGENTICOS_CONFIG`), avec un défaut neutre ou déduit de la racine du code, et `config.example.yaml` à jour.

## Pièges connus de l'environnement

- La consigne passe à `claude -p` par l'entrée standard. En argument, PowerShell 5.1 la coupe au premier saut de ligne (incident AgentPO du 5 au 7 octobre 2026).
- Le runner cherche `claude.exe` dans l'ordre : `AGENTICOS_CLAUDE` (tests), `claudePath` de la configuration (ADR-0026), dossier npm global (`%APPDATA%\npm\node_modules\@anthropic-ai\claude-code\bin`), installateur natif (`%USERPROFILE%\.local\bin`), puis chaque dossier de `PATH` (hors `WindowsApps`). Jamais `claude.cmd` (un batch demande un shell) ; les tâches planifiées n'ont pas le `PATH` d'une session interactive. `/api/health` signale l'absence de `claude` (champ `claude`, erreur `claude` avec `fix`, cache de 5 s) ; le dashboard l'affiche sous le bandeau, avec toutes les erreurs de santé (sondage de 20 s).
- PowerShell 5.1 : `$x | ConvertFrom-Json` passe un tableau JSON comme un seul objet ; `[string]$element` le joint alors par des espaces. Écrire `ConvertFrom-Json $texte` puis `foreach`. La lecture du Planificateur (ADR-0018) s'y est prise : tâches lues vides sans erreur.
- Règles de permission de Claude Code (vérifiées le 17 novembre 2026) : une écriture limitée s'écrit `Edit(dossier/**)`, `Write(...)` avec chemin est ignorée ; une règle `Bash(...)` ne couvre pas l'outil `PowerShell` ; `ask` l'emporte sur tout `--allowedTools`, y compris un `ask` de `~\.claude\settings.json` (suite autorisée refusée le 23 novembre 2026). Une règle de manifeste se prouve par un run réel : lire `permission_denials` dans le CR.
- La suite complète dure 2 min 30 à 6 minutes et ses tests de délai échouent quand la machine est chargée ou passe en veille moderne (tests figés 290 secondes, événements 506 et 507 de Kernel-Power dans le journal Système) : la lancer seule, veille bloquée, avant de conclure à une régression.
- Configuration (ADR-0026) : un test lancé hors `node --test` (`node test/x.test.ts`, `--test-isolation=none`) lit la vraie configuration du poste (`NODE_TEST_CONTEXT` absent) ; les tests qui lancent un run posent `AGENTICOS_CONFIG` vers un fichier temporaire.
- Scripts lancés par le serveur ou un worker (ouvrir, afficher dans l'explorateur, toast ; vérifié le 27 novembre 2026, ADR-0033 D130, ADR-0017) : jamais `detached: true` sur un `powershell.exe`. Sans `detached`, Node range l'enfant dans un objet job fermé avec le parent : un worker qui sort aussitôt (`cli.ts` fait `process.exit(0)`) tue son toast, d'où `awaitToasts`, et l'attente doit garder la boucle vivante (pas d'`unref`, sinon Node sort sur une promesse en suspens). Sous la tâche planifiée (`conhost --headless`), il sort avec 0 sans exécuter le script, et la route répond quand même 202. Un lancement depuis une session interactive ne le montre pas : se prouver par une tâche planifiée ponctuelle (`conhost.exe --headless powershell.exe -File …`, `LogonType Interactive`) et un fichier-témoin écrit par le script.
- Toast Windows (ADR-0017) : émis par le worker (`src/runs/toast.ts`), qui lance `scripts/Show-Toast.ps1` détaché ; les données passent par l'environnement, jamais en argument. Il est coupé quand `AGENTICOS_CLAUDE` ou `AGENTICOS_RUNS_DIR` est défini (donc dans tous les tests) : pour en voir un, `AGENTICOS_TOAST_FORCE=1`. Un `.ps1` sans BOM est lu en ANSI : ce script reste en ASCII. Dans une regex PowerShell, `$` accepte un saut de ligne final ; valider une entrée avec `\z`.
- Modèle d'un run `claude` (ADR-0042) : choix au lancement (`--modele`, liste fermée haiku, sonnet, opus), sinon `model:` du manifeste, sinon fiche d'agent (pas de `--model`), sinon `defaultModel` de la configuration (Sonnet) ; `defaultModel: inherit` revient au modèle de `~\.claude\settings.json`, qui reste en Opus pour les sessions interactives. Rejouer et les suites gardent le choix (`meta.modelChoice`) ; un test qui fige les arguments de `claude` voit `--model sonnet`. Le modèle réel se lit dans `meta.model` (`system/init`), le coût par modèle dans `meta.costByModel` (`result.modelUsage`, sous-agents compris).
- `claude -p --agent <nom>` (vérifié le 18 novembre 2026) : le nom est le `name:` d'une fiche de `.claude/agents/` du cwd, pas un chemin. La fiche plafonne les outils, `--allowedTools` ne fait qu'autoriser dedans. Un sous-agent (`Agent`, `Task`) retrouve tous les outils. `system/init` ne nomme pas l'agent. Une reprise (`--resume`) garde la fiche de la session même sans `--agent` ; `--agent general-purpose` la remplace (vérifié le 23 novembre 2026, ADR-0024).
- Commandes en `claude -p` (vérifié le 18 novembre 2026, issue #23) : l'outil `PowerShell` refuse toujours `powershell -File …` (processus imbriqué), quelle que soit la règle ; une commande composée est découpée et chaque morceau doit être couvert. La forme qui passe : `cd "<cwd>" && powershell -NoProfile -File scripts/X.ps1 …` dans `Bash`, avec la règle `Bash(powershell -NoProfile -File scripts/X.ps1 *)`.
- App desktop Claude = paquet MSIX (vérifié le 20 novembre 2026, ADR-0020) : un shell ou un serveur lancé depuis cette session voit un `AppData` virtualisé (autre `claude.exe` au même chemin, autre authentification). Ce que vit le serveur de la tâche `\AgenticOS\serveur` ne se reproduit que depuis une tâche planifiée (tâche ponctuelle `-AllowStartIfOnBatteries`, sinon elle reste « Queued » sur batterie). `claude --debug-file <f>` dit pourquoi les connecteurs sont coupés (`[claudeai-mcp]`).
- Démarrage de `claude` lent et variable (mesuré le 26 novembre 2026, #85) : de 2 s à 431 s entre `startedAt` et `system/init` d'un run, sans aucun événement avant les hooks SessionStart ; `claude auth status` dépasse 15 s depuis le serveur et répond en 1,3 s depuis une session. Mesurer par `claudeDebugLog: true` (`claude-debug.log` du run, `state\claude-auth-debug.log`). `--debug-file` s'ajoute au fichier, et se place avant `auth` : `claude auth status --debug-file` est refusé (« unknown option »). Cause lue dans le journal de la sonde : chaque instance de `claude`, `auth status` compris, réécrit `~\.claude.json` (206 Ko) sous un verrou partagé (« Lock acquisition took longer than expected - another Claude instance may be running ») ; tuée en pleine écriture, elle laisse un `.claude.json.tmp.*`. D'où une sonde à 60 s, et l'avertissement `claude-lent` plutôt qu'une erreur de login. Les runs partent sans hooks (`--settings {"disableAllHooks":true}`, ADR-0033) : 3,7 s au lieu de 6 à 8 s jusqu'à `init` sur poste calme. `--bare` est inutilisable (il ne lit pas le login OAuth), `--safe-mode` aussi (il coupe les skills du projet), et les plugins restent : les skills d'AgentPO en appellent.
- `CLAUDE_CODE_OAUTH_TOKEN` (variable utilisateur, `setup-token`) : portée `user:inference`, donc ni connecteurs claude.ai ni plugins du compte. Le runner la retire pour `mcp: claudeai`, qui dépend alors d'un `claude auth login` valide fait hors de l'app desktop.
- Outils `Artifact`, `ArtifactData`, `ArtifactComments` (vérifié le 20 novembre 2026, claude 2.1.318) : coupés par défaut en `claude -p` (« sdk_default_off »), `--allowedTools` ne les allume pas. Le runner pose `CLAUDE_CODE_ARTIFACT=1` quand l'action en déclare un ; ils demandent aussi le login du poste (`mcp: claudeai`).
- Les `args` d'un `.ps1` (runner `script` ou `prepare`) arrivent par position : `-Profil x` dans la liste lie `-Profil` comme une valeur, pas comme un paramètre nommé (vérifié le 17 novembre 2026, `test/prepare.test.ts`).

## Conventions

- Docs, commentaires de haut niveau et messages de commit en français ; identifiants de code en anglais.
- Stack : Node 24 + TypeScript (types retirés nativement côté serveur), Hono, React + Vite + Motion + cmdk + Radix (ADR-0007). La direction visuelle passe par le skill `/impeccable:impeccable` (plugin `impeccable`), jamais par l'ancienne copie `/anthropic-skills:impeccable`.
- Le style compte autant que la fonction : une interface terne est un défaut produit, pas un détail (voir PRD, section « Expérience »).
- CI locale avant tout push (règle d'Arnaud du 24 novembre 2026, #32) : `npm run ci` (typecheck, suite complète lancée seule et veille bloquée, build) doit être vert avant chaque `git push`. Les minutes GitHub Actions Windows du repo privé sont comptées double ; une passe rouge évitable les gaspille. Une PR de docs seules (`docs/`, `.paul/`, `*.md`) ne lance pas de CI (`paths-ignore` du workflow). La CI ne tourne que sur les PR, jamais sur un push dans `main` : une PR n'est donc fusionnée qu'à jour de `main` et avec sa CI verte. Regrouper : une PR par lot de travail, corrections de revue comprises dans le même push, jamais une PR par petit correctif (18 passes en 5 h le 24 novembre : trop).

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
