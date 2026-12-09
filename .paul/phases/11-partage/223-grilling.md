# Grilling du 9 décembre 2026 — diagnostic du poste et enchaînement des procédures des fournisseurs (#223)

Deux rounds de questions interactives, réponses d'Arnaud. Numéros réservés : D460 à D474, R240 à R249, ADR-0063. Prolonge D414, D416 et D432 du grilling 49-50 (`49-50-grilling.md`).

## Faits relevés avant les questions

- **App desktop en paquet MSIX.** Un shell lancé depuis l'onglet Code descend de `C:\Program Files\WindowsApps\Claude_<version>_x64__<éditeur>\app\Claude.exe` (chaîne des parents lue par `Win32_Process`, le 9 décembre 2026). `GetCurrentPackageFullName` y rend pourtant 15700 (pas d'identité de paquet) : la seule détection fiable est la chaîne des parents. Les écritures sous `%APPDATA%` et `%LOCALAPPDATA%` de ce shell vont dans `%LOCALAPPDATA%\Packages\Claude_<éditeur>\LocalCache\` : on y trouve `Roaming\npm\…\claude.exe` (2.1.318) et `Roaming\Python\Python312`. Le serveur de la tâche planifiée ne voit pas ces copies (ADR-0020, amendement du 20 novembre 2026).
- **Recherche de `claude.exe`** (`src/runners/claude.ts`, `findClaude`) : `AGENTICOS_CLAUDE`, `claudePath`, npm global (`%APPDATA%\npm\…`, donc sous AppData), installateur natif (`%USERPROFILE%\.local\bin`, hors AppData), puis `PATH` hors `WindowsApps`. Jamais `claude.cmd`.
- **Login** (`src/server/login.ts`) : `claude auth status --json`, sans inférence ; la sonde ne garde que `loggedIn`, `authMethod` et `loginExpiresAt`. Elle peut prendre jusqu'à 60 s (verrou de `~\.claude.json`).
- **Tâche serveur** : `scripts/Install-StartupTask.ps1 -Verify` relit la tâche et sort en 1 au premier écart ; le dossier du Planificateur vient de `scheduleFolder` (`Get-ScheduleFolder.ps1`, qui demande Node).
- **Ce qui exige le code TypeScript** : lecture de `config.yaml` (`currentConfig`), registre fédéré (`loadPosteRegistry`, fournisseurs et leur état `charge`, `en-attente`…), valeurs de poste (ADR-0065, erreurs de registre `poste.<fournisseur>.<nom>`), tâches qui lancent une action inconnue (`unknownActionTasks`).
- **Dépôt privé** : rien ne se télécharge sans compte GitHub connecté ; Git for Windows apporte le gestionnaire d'identifiants (connexion par le navigateur, geste humain).
- **`npm link`** crée `%APPDATA%\npm\agenticos.cmd` : sous AppData, donc virtualisé depuis l'app. Les tâches planifiées appellent `src\cli.ts` directement ; la procédure peut faire de même.

## Décisions

### Round 1

- **D460** — **Deux étages.** `scripts/Test-Station.ps1` (PowerShell 5.1, ASCII) fait les contrôles qui n'exigent pas Node : outils, dossier, clone, `node_modules`, build, `npm link`, tâche serveur, serveur qui répond, contexte de l'app. Dès que Node 24 et `node_modules` existent, il appelle `node src/cli.ts diagnostic --json`, sous-commande en lecture seule qui réutilise le code TypeScript : configuration, fournisseurs, valeurs de poste, registre, tâches cassées, `claude.exe` et login. Il fusionne les deux en un seul résultat. Aucune règle n'est écrite deux fois.
- **D461** — **JSON versionné.** Un objet JSON sur la sortie standard : `format` (version du format, 1), `contexte` (racine, commit installé, app desktop ou non), puis `controles`, un par entrée : `id`, `etat` (`ok`, `ecart`, `avertissement`, `ignore`), `gravite`, `constat`, et pour un écart sa `correction` (`code`, `mode`, `commande` éventuelle). Code de sortie 0 sans écart bloquant, 1 avec au moins un écart bloquant, 2 pour une erreur d'usage ou un diagnostic impossible. Le script reste en ASCII ; la table des codes, en français, est dans la documentation.
- **D462** — **Diagnostic en lecture seule.** Le diagnostic ne modifie jamais rien. Chaque écart porte son code et la commande exacte de correction, écrite dans le script et jamais improvisée par le modèle. La session pose la question, lance la commande après accord, puis relance le diagnostic. Une correction à plusieurs étapes passe par un script existant (`Install-StartupTask.ps1`).
- **D463** — **Contexte de l'app desktop.** Le diagnostic détecte qu'il tourne sous l'app (un parent sous `\WindowsApps\Claude_`). Dans ce contexte, toute correction qui écrit sous AppData (Claude Code en npm global, `npm link`, `claude auth login`) passe en geste humain : la session donne la commande à lancer dans un terminal ouvert depuis le menu Démarrer, attend « fait », puis revérifie. Claude Code s'installe de préférence par l'installeur natif (`.local\bin`, hors AppData). Un `claude.exe` qui n'existe que dans le dossier virtuel du paquet est un écart.

### Round 2

- **D464** — **Procédure d'un fournisseur : emplacement fixe, résultat agrégé.** Un fournisseur porte `.agenticos/INSTALL.md` (sa procédure) et `.agenticos/Test-Station.ps1` (son diagnostic), qui rend le même JSON. Le diagnostic d'AgenticOS appelle celui de chaque fournisseur chargé (accepté ou explicite), jamais celui d'un fournisseur en attente, refusé ou écarté ; il préfixe ses ids par le nom du fournisseur et fusionne. La session suit l'`INSTALL.md` du fournisseur jusqu'à ce que ses contrôles soient verts. Même enchaînement pour la mise à jour.
- **D465** — **Amorce dans le prompt.** Le prompt du README ne porte que l'amorce : `git --version` ; s'il manque, proposer `winget install --id Git.Git -e` après accord ; cloner dans le dossier hors OneDrive choisi (`%USERPROFILE%\izy` par défaut, D415) ; puis suivre `INSTALL.md`. Le diagnostic gère tout le reste, Node compris, par son étage PowerShell.
- **D466** — **`claude.exe` et login dans le monde du serveur.** `diagnostic --json` réutilise la recherche du runner et la sonde `claude auth status --json`, dont il ne garde que « connecté » et l'expiration. Lancé depuis l'app, si le serveur répond, il lit plutôt `/api/health`, qui vit hors de l'app ; sinon il marque le contrôle « à vérifier hors de l'app », avec la commande à taper dans un terminal.
- **D467** — **Codes et gravité.** Codes stables en français, minuscules avec tirets (`installer-node`, `lancer-npm-ci`, `login-claude`), comme les commandes du CLI. Trois modes : `commande` (la session lance après accord), `terminal` (geste humain hors de l'app), `info` (rien à lancer). Gravité `bloquant` ou `facultatif` : le cloud, `npm link` et les routines non posées restent facultatifs.

### Tirées des réponses, à confirmer à la relecture de la PR

- **D468** — **Liste des contrôles** (celle de l'issue, rangée par étage) : étage PowerShell : `app-desktop` (contexte), `node`, `npm`, `git`, `dossier` (hors OneDrive), `clone`, `node-modules`, `build`, `npm-link`, `tache-serveur`, `serveur` ; étage Node : `config`, `fournisseurs`, `valeurs-poste`, `registre`, `taches`, `claude`, `login` ; puis les contrôles de chaque fournisseur chargé. Une installation existante dans OneDrive avec `node_modules` en jonction (poste d'Arnaud) donne un avertissement, pas un écart bloquant.
- **D469** — **Python passe au diagnostic d'AgentPO.** AgenticOS n'exécute aucun Python ; D416 le citait parce qu'AgentPO en dépend. Par D432 et D464, son contrôle et sa correction (`winget`) vont dans `.agenticos/Test-Station.ps1` d'AgentPO (ouro84/agentpo#239).
- **D470** — **Aucun secret lu.** Le diagnostic ne lit ni n'écrit aucun secret : il ne lit ni `.credentials.json`, ni les jetons DPAPI, ni les variables qui en portent ; de la sonde de login, il ne garde que « connecté » et l'expiration (ni email, ni organisation). Il signale `CLAUDE_CODE_OAUTH_TOKEN` posée par sa seule présence, sans lire sa valeur.

## Conséquences pour la suite

- ADR-0063 « Installation et mise à jour par procédure versionnée » porte D412, D413, D415, D420, D421, D432 et D460 à D470.
- PRD : section #223 de `docs/prd/06-27-installation-et-mise-a-jour-m10.md`, exigences R240 à R249.
- #49 écrit `INSTALL.md` sur ce diagnostic ; ouro84/agentpo#239 écrit `.agenticos/INSTALL.md` et `.agenticos/Test-Station.ps1` d'AgentPO selon D464.
- À prouver dans Windows Sandbox (#227) : un `winget` lancé depuis l'app installe-t-il hors du dossier virtuel (MSI de Node et de Git en portée machine) ?
