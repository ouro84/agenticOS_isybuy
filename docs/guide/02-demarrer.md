# Démarrer

Prérequis : Windows 11, PowerShell 5.1, Node 24 ou plus, Claude Code installé par `npm install -g` (le runner cherche `claude` dans `%APPDATA%\npm`).

Installation, depuis le dossier du projet :

```powershell
scripts\Install-StartupTask.ps1
```

Le script contrôle Node, construit le dashboard (`npm run build`, dossier `dist\`), épingle le dossier dans OneDrive, enregistre la tâche planifiée `\AgenticOS\serveur` puis la vérifie. Il ne demande aucune élévation. Deux options : `-Verify` pour un contrôle seul, `-Uninstall` pour tout retirer.

La tâche se déclenche à l'ouverture de session et lance le serveur. Le dashboard est ensuite sur http://127.0.0.1:4680. Le serveur n'écoute que sur cette adresse locale.

Pour arrêter ou relancer le serveur :

```powershell
Stop-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur
Start-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur
```

Arrêter le serveur ne tue pas les runs en cours (leurs workers sont détachés). À la main, `agenticos serve [--port N]` fait la même chose, mais un seul serveur peut tenir le port 4680 : arrête d'abord la tâche. Le CLI `agenticos` est sur le PATH grâce à `npm link` ; `node src\cli.ts` est équivalent.

Le serveur relit seul les manifestes et les consignes. Il ne relit pas son propre code : après une mise à jour d'iZy OS, redémarre la tâche.

---
[Sommaire](../guide-utilisateur.md)
