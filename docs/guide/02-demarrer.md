# Démarrer

Sur un poste neuf, le plus simple est la procédure guidée : coller le prompt du [README](../../README.md) dans Claude Code, qui suit [`INSTALL.md`](../../INSTALL.md) de bout en bout ([Installer et mettre à jour](21-installer-et-mettre-a-jour/00-installer-et-mettre-a-jour.md)). Ce qui suit décrit les mêmes gestes à la main.

Prérequis : Windows 11, PowerShell 5.1, Node 24 ou plus, Git, Claude Code installé par `npm install -g` ou par son installeur natif (le runner cherche `claude.exe` dans `%APPDATA%\npm`, puis dans `%USERPROFILE%\.local\bin`).

Installation, depuis le dossier du projet cloné :

```powershell
npm ci
```

```powershell
npm link
```

```powershell
scripts\Install-StartupTask.ps1
```

`npm ci` installe les dépendances exactes du dépôt (`package-lock.json`). `npm link` met le CLI `izy-os` sur le PATH. Le script contrôle Node, construit le dashboard (`npm run build`, dossier `dist\`), épingle le dossier dans OneDrive, enregistre la tâche planifiée `serveur` sous le dossier `scheduleFolder` de la [configuration](17-configuration-par-utilisateur.md) (`\izy-os\` par défaut) puis la vérifie. Il ne demande aucune élévation. Deux options : `-Verify` pour un contrôle seul, `-Uninstall` pour tout retirer.

La tâche se déclenche à l'ouverture de session et lance le serveur. Le dashboard est ensuite sur http://127.0.0.1:4680. Le serveur n'écoute que sur cette adresse locale.

Pour arrêter ou relancer le serveur (dossier par défaut ; sinon, celui de `scheduleFolder`) :

```powershell
Stop-ScheduledTask -TaskPath '\izy-os\' -TaskName serveur
Start-ScheduledTask -TaskPath '\izy-os\' -TaskName serveur
```

Arrêter le serveur ne tue pas les runs en cours (leurs workers sont détachés). À la main, `izy-os serve [--port N]` fait la même chose, mais un seul serveur peut tenir le port 4680 : arrête d'abord la tâche. Sans `npm link`, `node src\cli.ts` est équivalent au CLI `izy-os`.

Le serveur relit seul les manifestes et les consignes. Il ne relit pas son propre code : après une mise à jour d'iZy OS, redémarre la tâche.

---
[Sommaire](../guide-utilisateur.md)
