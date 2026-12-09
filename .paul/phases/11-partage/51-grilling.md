# Grilling #51 — Renommage technique en izy-os et `runs/` par poste

9 décembre 2026. Issue #51 (jalon M10). Décision source : D422 (`49-50-grilling.md`), qui place le renommage avant la première installation de Laurent et limite la migration au poste d'Arnaud. Quatre rounds de questions interactives à Arnaud. Numéros réservés : D481 à D494, ADR-0066, R254 et R255.

Inventaire du 9 décembre (trois sous-agents, lecture seule) : `51-inventaire.md`.

## Faits vérifiés

- Le nom affiché est déjà « iZy OS » (#31, PR #58 et #59). Reste l'identité technique : CLI `agenticos`, 40 variables `AGENTICOS_*`, `%USERPROFILE%\.agenticos\`, convention fournisseur `.agenticos/`, dossier `\AgenticOS\` du Planificateur, en-tête `X-AgenticOS`, tubes nommés `agenticos-*`, `%LOCALAPPDATA%\AgenticOS\locks`, fournisseur stocké `AgenticOS` dans `meta.json`, 8 clés de navigateur `agenticos:*`, dépôt `ouro84/agenticOS_isybuy`.
- Aucun code ne lance le binaire `agenticos` : tâches, serveur et worker passent par `node src\cli.ts`. Le shim npm ne sert qu'au terminal.
- 15 tâches planifiées : 11 sous `\AgenticOS\` (dont `serveur`), 4 sous `\AgentPO\` (dont `audit-hygiene`, désactivée, doublon). Aucune ne passe par `Invoke-Routine.ps1`, retiré d'AgentPO le 27 novembre 2026.
- Aucune variable `AGENTICOS_*` posée au niveau utilisateur ou machine. Aucune règle Claude Code ne cite `agenticos`.
- Production : copie OneDrive `Projets\AgenticOS`, avec `runs\` (441 runs, 132 Mo), `state\` et `sujets\` dedans. `config.yaml` n'a ni `runsDir` ni `stateDir`.
- AgentPO cite `{{poste.agenticos}}/runs` (2 actions) et `{{poste.agenticos}}/sujets` (1 action) en `add_dirs`, et suppose `..\AgenticOS\runs` dans 5 scripts Python. Il lit `AGENTICOS_CONFIG` et `AGENTICOS_RUNS_DIR`.
- AgentQA et `brief-matinal` sont aussi des fournisseurs (`AgentQA\.agenticos\actions.yaml`, `%USERPROFILE%\.agenticos\fournisseurs\brief-matinal\`).

## Décisions

### Noms

- **D481** — **Racine `izy-os`.** CLI `izy-os` (`name` et `bin` de `package.json`, `bin/izy-os.js`). Configuration `%USERPROFILE%\.izy-os\config.yaml`, remplacée par `IZY_OS_CONFIG`. Variables `IZY_OS_*` (les 40 noms, même suffixe). Convention fournisseur `<fournisseur>/.izy-os/` (`actions.yaml`, `INSTALL.md`, `Test-Station.ps1`). Suivent mécaniquement : en-tête `X-Izy-Os`, tubes nommés `izy-os-*`, `%LOCALAPPDATA%\izy-os\locks`, paramètre `-IzyOs` du diagnostic d'un fournisseur, `izy-os-no-git-hooks`, événement et verrous web `izy-os:*`.
- **D482** — **Dépôt `ouro84/izy-os`.** GitHub redirige l'ancienne URL. Un `git clone` crée `izy-os`, à côté d'`agentpo` dans `%USERPROFILE%\izy\` (D415). Le renommage sur GitHub se fait à la livraison, après accord d'Arnaud.
- **D483** — **Coupure nette.** Le code ne lit aucun ancien nom : ni variable, ni dossier de configuration, ni convention fournisseur, ni CLI. Laurent n'a jamais vu les anciens noms ; le poste d'Arnaud est migré en une fois (D489, D492). Seules exceptions, des données : D485 et D486.
- **D484** — **Planificateur : `\izy-os\` seul.** Les 11 tâches de `\AgenticOS\` et les 3 tâches actives de `\AgentPO\` y passent ; le doublon désactivé `\AgentPO\audit-hygiene` est supprimé. Défauts : `taskFolders: ['\izy-os\']`, `scheduleFolder: '\izy-os\'`.

### Données

- **D485** — **Fournisseur stocké `izy-os`.** Les nouveaux runs écrivent `izy-os` ; la relecture reconnaît aussi `AgenticOS`. Les anciens `meta.json` ne sont jamais réécrits (ADR-0003).
- **D486** — **Préférences du navigateur : reprise unique.** Au premier chargement, chaque clé `agenticos:*` est copiée vers `izy-os:*` si la nouvelle n'existe pas, puis effacée.
- **D487** — **`runs/` hors OneDrive sur le poste d'Arnaud.** Le code reste dans OneDrive ; `runsDir` vaut `%USERPROFILE%\izy\runs`. `state/` et `sujets/` restent synchronisés (sauvegarde). Les 441 runs sont déplacés, serveur arrêté. Chez Laurent, le défaut `<racine>\runs` est déjà hors OneDrive (D415).
- **D488** — **Dossier local gardé.** `Projets\AgenticOS` garde son nom : sessions de l'app, mémoire projet, worktrees y sont liés. Le code ne suppose plus ce nom nulle part (AgentPO compris).

### AgentPO et autres fournisseurs

- **D491** — **Valeurs de l'OS `{{os.runs}}` et `{{os.sujets}}`.** iZy OS les tire de sa propre configuration (`runsDir`, dossier des sujets) au chargement du registre, et les substitue dans les mêmes champs que les valeurs de poste (ADR-0065), jamais depuis un run (ADR-0015). AgentPO remplace `{{poste.agenticos}}/runs` et `/sujets` par elles ; sa valeur de poste `agenticos` disparaît. Ses scripts Python suivent l'ordre d'iZy OS (ADR-0026) : `IZY_OS_RUNS_DIR`, sinon `runsDir` de `%USERPROFILE%\.izy-os\config.yaml` (ou `IZY_OS_CONFIG`), sinon le dossier frère `izy-os\runs`. Ordre corrigé après la validation, où la variable passait après la configuration. Ce dernier repli vise un poste neuf, dont le clone porte le nom du dépôt (`izy-os`) ; il ne contredit pas D488 : sur le poste d'Arnaud, le script de migration écrit `runsDir` et `subjectsDir` en clair, et aucun repli ne sert. Revue : un dossier de l'OS pas encore créé fait tomber son entrée d'`add_dirs` ou d'`allowedTools` (comme une facultative, D476) au lieu de refuser l'action ; les noms `izy-os` et `AgenticOS` sont réservés à l'OS. PR liée dans ouro84/agentpo, depuis `C:\dev\agentpo-51`.
- **D490** — **AgentQA et brief-matinal par le script.** `brief-matinal` suit le dossier de configuration. Pour AgentQA, le script fait `git mv .agenticos .izy-os` ; le commit dans son dépôt se fait après accord d'Arnaud.

### Migration du poste d'Arnaud

- **D489** — **Script de migration.** `scripts/Migrate-Poste-51.ps1`, PowerShell 5.1, idempotent, avec `-WhatIf`. Il refuse de tourner si un run est EN_COURS. Lancé une fois, sur le poste d'Arnaud seul (D422), puis retiré du dépôt avec #49.
- **D492** — **Bascule en un créneau**, après fusion des deux PR, hors créneaux et sans run EN_COURS : désactiver les routines, arrêter le serveur, `git pull` des deux copies et build, déplacer configuration, runs et fournisseurs, réécrire les clés de `config.yaml` (`taskFolders`, `scheduleFolder`, `providers`, `runsDir`, et `subjectsDir` écrit en clair pour AgentPO), recréer les tâches dans `\izy-os\`, supprimer les anciens dossiers, relancer le serveur. Puis régénérer `CLAUDE.local.md` d'AgentPO (`scripts/poste.py ecrire`). Preuve : un run réel et une tâche planifiée.
- **D493** — **Shim `izy-os` recréé** par le script, sans `npm install` dans la copie OneDrive (piège de la synchro) ; l'ancien shim `agenticos` est retiré.

### Docs

- **D494** — **Docs vivantes mises à jour, prose datée gardée.** Guide, `pieges.md`, `bascule-routines.md`, `CLAUDE.md`, `config.example.yaml`, PRD des exigences en cours, `PRODUCT.md` : nouveaux noms, dans le même commit que le code. ADR acceptées, sessions, grillings et archives ne sont pas réécrits. ADR-0066 décrit le renommage et la migration ; elle précise ADR-0018, ADR-0026, ADR-0062, ADR-0063 et ADR-0065, dont l'en-tête la cite.

## Exigences

- **R254** — Valeurs de l'OS `{{os.runs}}` et `{{os.sujets}}` dans le manifeste d'un fournisseur (D491).
- **R255** — `runs/` propre à chaque poste, hors synchronisation (D487).

## Hors périmètre

- `scripts/Start-Server.ps1` écrit encore ses journaux dans `<racine>\state` même si `stateDir` est configuré (ADR-0026) : non traité ici.
