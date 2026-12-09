# ADR-0063 — Installation et mise à jour par procédure versionnée

Statut : Acceptée · 9 décembre 2026

Noms techniques renommés par ADR-0066 (#51) : `agenticos` → `izy-os`.

Issue #223 (M10), avec #49 (installation) et #50 (mise à jour) qui s'y appuient. Décisions D412, D413, D414, D415, D416, D420, D421 et D432 du grilling du 9 décembre 2026 (`.paul/phases/11-partage/49-50-grilling.md`), précisées par D460 à D472 (`.paul/phases/11-partage/223-grilling.md`). Applique ADR-0001 (le savoir métier reste chez le fournisseur) et ADR-0062 (un fournisseur découvert ne s'exécute qu'accepté). ADR-0020 (app desktop en paquet MSIX) et ADR-0065 (valeurs de poste) en sont des entrées.

## Contexte

iZy OS doit s'installer chez tout PO iSYBUY, Laurent le premier, sans aide d'Arnaud pendant ni après l'installation (D404, D408). L'utilisateur colle un prompt dans Claude Code, sur un poste Windows qui n'a peut-être ni Node, ni Git, ni Claude Code en ligne de commande. Une installation existante doit se mettre à jour sans perdre de données.

Une consigne seule ne suffit pas : le modèle peut sauter une étape, improviser une commande ou croire un contrôle passé. Le poste a en outre des pièges que l'on ne voit pas depuis la session : l'onglet Code de l'app desktop est un paquet MSIX, et ses écritures sous AppData vont dans un dossier virtuel que le serveur de la tâche planifiée ne voit pas (le 9 décembre 2026, `claude.exe` 2.1.318 et Python 3.12 du poste d'Arnaud n'existaient que là). Enfin, AgentPO a ses propres prérequis (Python, clones Bitbucket, jetons, graphes) qu'AgenticOS ne doit pas connaître (ADR-0001).

Modèle étudié : le dépôt public `Gathin23/cleanyourtv`, qui repose sur un prompt court, une procédure versionnée, des garde-fous dans des scripts et une reprise qui relit l'état réel.

## Décision

### Une procédure versionnée, deux portes (D412, D413, D465)

- Le README donne un prompt de quelques lignes. Il ne porte que l'amorce : `git --version`, puis `winget install --id Git.Git -e` après accord si Git manque, puis le clone dans le dossier choisi, puis « suivre `INSTALL.md` ». Le reste vit dans `INSTALL.md`, versionné avec le code et donc jamais en retard sur lui.
- La même procédure sert à installer et à mettre à jour. Elle relit l'état réel du poste par le diagnostic : rien d'installé, elle installe ; une installation existe, elle met à jour, résume les changements et répare les écarts. Le README garde une phrase d'appel par porte.
- Une reprise relance la procédure : aucun fichier d'état de session.

### Emplacement (D415)

- AgenticOS et ses fournisseurs s'installent côte à côte, dans un dossier hors OneDrive proposé par défaut (`%USERPROFILE%\izy`) et modifiable. La découverte des fournisseurs (ADR-0062) voit alors AgentPO sans configuration. Si les runs cloud sont choisis, seul le dossier d'état va dans OneDrive.

### Le diagnostic du poste (D414, D460 à D463, D466 à D470)

- **Deux étages.** `scripts/Test-Station.ps1` (PowerShell 5.1, ASCII, aucun module) fait les contrôles qui n'exigent pas Node. Dès que Node 24 et `node_modules` existent, il appelle `node src/cli.ts diagnostic --json`, sous-commande en lecture seule qui réutilise le code TypeScript (configuration, registre fédéré, valeurs de poste, Planificateur, recherche de `claude.exe`, sonde du login), puis il fusionne les deux résultats. Aucune règle n'est écrite deux fois.
- **Lecture seule.** Le diagnostic ne modifie rien : ni fichier, ni tâche, ni configuration. Chaque écart porte un code de correction et, s'il y a lieu, la commande exacte, écrite dans le script et jamais improvisée par le modèle. La session pose la question (AskUserQuestion), lance la commande après accord, puis relance le diagnostic. Une correction à plusieurs étapes passe par un script existant (`Install-StartupTask.ps1`).
- **Format.** Un objet JSON sur la sortie standard, version de format 1 : `contexte` (racine, commit installé, app desktop, port), `controles` (un par entrée : `id`, `etat` parmi `ok`, `ecart`, `avertissement`, `ignore`, `gravite` parmi `bloquant` et `facultatif`, `constat`, et pour un écart `correction` : `code`, `mode`, `commande` et `dossier` éventuels), `resume`. Code de sortie 0 sans écart bloquant, 1 avec au moins un écart bloquant, 2 si le diagnostic n'a pas pu se faire. Les codes de correction sont stables, en français, en minuscules avec tirets ; leur table est dans le guide.
- **Modes de correction.** `commande` : la session la lance après accord. `terminal` : geste humain, dans un terminal Windows ouvert depuis le menu Démarrer, hors de l'app ; la session attend « fait ». `info` : rien à lancer, la session explique.
- **App desktop.** Le diagnostic se sait lancé depuis l'app quand un de ses parents est sous `\WindowsApps\Claude_` (la fonction `GetCurrentPackageFullName` y rend « pas de paquet » : elle ne sert pas). Dans ce contexte, toute correction qui écrit sous AppData (Claude Code en npm global, `npm link`, `claude auth login`) passe en mode `terminal`, et Claude Code s'installe de préférence par l'installeur natif (`%USERPROFILE%\.local\bin`, hors AppData). Un `claude.exe` présent dans le dossier virtuel du paquet est signalé : vu depuis l'app, il masque le vrai, et sans serveur qui réponde le diagnostic demande de vérifier dans un terminal.
- **Le monde du serveur.** `claude.exe` et le login se lisent dans `/api/health` quand le serveur répond : il tourne hors de l'app, comme les runs. Sans serveur, le diagnostic refait la recherche de `claude.exe` du runner, mais ne lance jamais `claude` : toute instance réécrit `~\.claude.json` (D471). Le login est alors « à vérifier » par `claude auth status`, lancé par la session hors de l'app, tapé dans un terminal depuis l'app. Un serveur démarré depuis moins de deux minutes, sans alerte de login, donne un avertissement.
- **Aucun secret.** Le diagnostic ne lit ni n'écrit aucun secret. Du login, il ne garde que le verdict de `/api/health` ; des processus parents, que l'exécutable ; de `CLAUDE_CODE_OAUTH_TOKEN`, que la présence du nom parmi les variables utilisateur (D472).
- **Robustesse.** Une erreur imprévue rend le JSON partiel et le code 2, jamais 1. Un programme lancé par le diagnostic (étage Node, diagnostic d'un fournisseur, `Install-StartupTask.ps1 -Verify`) est tué avec ses descendants au-delà de son délai. `git status` passe sans verrou (`--no-optional-locks`).

### Les fournisseurs (D432, D464, D469)

- AgenticOS installe la coquille. Pour chaque fournisseur choisi, la procédure suit ensuite celle du fournisseur, à un emplacement fixe : `<fournisseur>/.agenticos/INSTALL.md` (procédure) et `<fournisseur>/.agenticos/Test-Station.ps1` (diagnostic, même format JSON, avec les paramètres `-AgenticOS <racine>` et `-AppDesktop`). La mise à jour suit le même enchaînement.
- Le diagnostic d'AgenticOS appelle celui de chaque fournisseur chargé (liste explicite, ou découvert accepté), jamais celui d'un fournisseur en attente, refusé, écarté ou invalide (ADR-0062). Il préfixe les ids par le nom du fournisseur (`AgentPO:python`), garde ses codes et ses commandes tels quels, et compte ses écarts bloquants. Un diagnostic de fournisseur absent est un avertissement ; une sortie illisible ou trop longue (5 minutes) est un écart.
- Les prérequis propres à un fournisseur (Python, clones, jetons, graphes, configuration PO) sont dans sa procédure, jamais dans celle d'AgenticOS.

### Outils manquants (D416)

- Node et Git s'installent par `winget` (paquets MSI en portée machine, hors AppData), Claude Code par son installeur natif, toujours après accord. Après une installation, la session peut devoir être relancée pour voir le nouveau `PATH` : le diagnostic le dit quand il trouve l'outil à son emplacement par défaut sans le voir dans le `PATH`.

### La mise à jour (D420, D421)

- La mise à jour fait le `git pull` des dépôts et s'arrête pour poser la question s'il y a des modifications locales (le diagnostic les signale). Elle lance `npm ci`, le build et la procédure des fournisseurs. Elle ajoute les clés de configuration nouvelles sans changer les existantes, propose les routines nouvelles, répare les tâches cassées et redémarre le serveur quand aucun run ne tourne. Elle ne touche jamais `runs/`, `sujets/` ni `state/`, sauf pour une migration annoncée et acceptée.
- Chaque dépôt tient un CHANGELOG lisible, une entrée par livraison, avec une rubrique « Migration » quand un geste est nécessaire. Le diagnostic rend le commit installé ; la session lit les entrées publiées depuis.

## Conséquences

- `scripts/Test-Station.ps1` et `agenticos diagnostic --json` sont livrés par #223, avec la table des codes dans le guide. `INSTALL.md`, le README et son prompt sont livrés par #49 ; la porte « mise à jour » et le CHANGELOG par #50.
- AgentPO écrit `.agenticos/INSTALL.md` et `.agenticos/Test-Station.ps1` (ouro84/agentpo#239) ; son contrôle de Python y va (D469).
- Le diagnostic est la seule source des commandes de correction : une commande nouvelle s'ajoute au script et à la table du guide, jamais à la seule consigne.
- Un diagnostic lancé depuis l'app ne prouve pas ce que voit le serveur pour les fichiers sous AppData : il le dit, et renvoie au terminal ou à `/api/health`. Reste à prouver dans Windows Sandbox (#227) qu'un `winget` lancé depuis l'app installe Node et Git hors du dossier virtuel.
- Le poste d'Arnaud, installé dans OneDrive avec `node_modules` en jonction, reçoit un avertissement « dossier dans OneDrive », pas un écart bloquant.
