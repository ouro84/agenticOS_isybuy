# Configuration par utilisateur

Ce qui dépend du poste ou de la personne se règle dans un fichier à soi, `%USERPROFILE%\.izy-os\config.yaml` (ADR-0026), jamais dans le code. Sans ce fichier, tout reste à sa place : runs dans `runs/`, état dans `state/`, registre `actions.yaml`, répliques `persona.yaml`, port 4680, recherche habituelle de claude. Trois réglages ont un défaut neutre : le Planificateur ne lit que `\izy-os\`, les consignes envoyées à claude parlent de « l'utilisateur », et une action claude sans modèle déclaré ni fiche d'agent part en Sonnet (`defaultModel`).

La procédure d'installation l'écrit par `izy-os config ajouter <clé> <valeur>`, qui ajoute une clé absente sans jamais changer une clé réglée ni les commentaires ([Les commandes de la procédure](21-installer-et-mettre-a-jour/03-les-commandes-de-la-procedure.md)). À la main, copier `config.example.yaml` du dépôt à cet emplacement et décommenter les seules clés à changer. Par exemple, pour Camille, dont un fournisseur range aussi des tâches sous `\Fournisseur\` :

```yaml
operatorName: Camille
jiraBrowseUrl: 'https://exemple.atlassian.net/browse/'
taskFolders: ['\Fournisseur\', '\izy-os\']
```

| clé | rôle | défaut |
|---|---|---|
| `runsDir`, `stateDir` | dossiers des runs et de l'état du serveur. `runs/` est propre à chaque poste, hors synchronisation (#51) : chez Arnaud, `runsDir: '%USERPROFILE%\izy\runs'` | `runs/`, `state/` de la racine |
| `registry`, `personaFile` | registre racine, répliques d'iZy | `actions.yaml`, `persona.yaml` de la racine |
| `port` | port du dashboard (et du lien des toasts), de 1024 à 65535 | 4680 |
| `subjectsDir` | dossier des [sujets](13-suivre-un-sujet/00-suivre-un-sujet.md#suivre-un-sujet) : un sous-dossier par sujet, avec son `sujet.yaml` (chemin absolu ; variable prioritaire `IZY_OS_SUBJECTS_DIR`). Sans cette clé, chaque copie du code a son propre `sujets\` : un sujet créé depuis une copie n'est pas vu par le serveur d'une autre | `sujets/` de la racine |
| `jiraBrowseUrl` | préfixe d'adresse d'un ticket Jira, `http` ou `https` (`https://exemple.atlassian.net/browse/`) : la clé `IDT-1234` devient un lien vers ce préfixe suivi de la clé | aucun : les clés s'affichent en texte |
| `claudePath` | `claude.exe` à essayer avant la recherche habituelle : lettre de lecteur (`C:\…`), fichier nommé `claude.exe`, ni `.cmd`, ni partage réseau ; absent du disque, l'encadré des problèmes le signale | aucun |
| `providers` | manifestes de fournisseurs (`.yaml`) ajoutés au registre : chemins absolus, 32 au plus (#11) | `[]` |
| `providerRoots` | dossiers dont chaque sous-dossier peut porter `.izy-os/actions.yaml` : chemins absolus, 32 au plus, hors racine de volume (#11) | le dossier qui contient la racine du code |
| `poste` | [valeurs de poste](14-declarer-une-action/06-declarer-des-valeurs-de-poste.md#déclarer-des-valeurs-de-poste) des fournisseurs : nom du fournisseur, puis nom de la valeur, vers un chemin absolu à lettre de lecteur (`poste: { AgentPO: { codeIsybuy: 'D:\dev\isybuy\ibatsolution' } }`), 32 fournisseurs et 32 valeurs par fournisseur au plus (#221). Le type et l'existence se vérifient au chargement du registre : une action qui cite une valeur absente ou invalide est retirée, avec une erreur qui nomme la clé ; une valeur qu'aucun fournisseur chargé ne déclare est signalée | aucune |
| `taskFolders` | dossiers du Planificateur lus pour « Prochain passage » | `['\izy-os\']` |
| `scheduleFolder` | dossier du Planificateur où [`izy-os schedule`](03-le-tour-des-ecrans/06-planifier-une-action.md#planifier-une-action) écrit les tâches, et où `scripts\Install-StartupTask.ps1` et `scripts\Install-RoutineTask.ps1` posent les leurs ; doit figurer dans `taskFolders` (au moins un niveau, jamais la racine) | `\izy-os\` |
| `retentionCompressAfterDays`, `retentionDeleteAfterDays` | [rétention des runs](16-ou-sont-les-fichiers.md#rétention-des-runs) : jours après la fin d'un run avant la compression, puis la suppression, du transcript et du dossier préparé (1 à 3650) | 7, 90 |
| `defaultModel` | Modèle d'une action claude qui ne déclare ni `model:` ni fiche d'agent : `haiku`, `sonnet` ou `opus` ; `inherit` ne passe aucun `--model`, le modèle de `%USERPROFILE%\.claude\settings.json` s'applique (ADR-0042). Pris par le run suivant tout de suite, par le sélecteur du lanceur au redémarrage du serveur | `sonnet` |
| `autoRunsPerDay` | plafond des runs de déclencheur par jour local, de 0 à 100 ; 0 coupe tout départ de déclencheur. Une valeur écrite mais invalide (négative, au-delà de 100, non entière, texte) vaut 0, avec un avertissement : le garde-fou reste fermé | 10 |
| `claudeDebugLog` | `true` : `claude` écrit son journal de débogage, horodaté à la milliseconde, dans `claude-debug.log` du dossier de chaque run et dans `claude-auth-debug.log` du dossier d'état pour la sonde du login (voir [Quand ça ne marche pas](18-quand-ca-ne-marche-pas.md#quand-ça-ne-marche-pas)). Pris par le run suivant tout de suite, par la sonde au redémarrage du serveur. Plusieurs Mo par run, hors rétention : à couper après la mesure | `false` |
| `operatorName` | nom cité dans les consignes envoyées à claude : « Réponses de… », « un texte de… » et « Note de… » (réponses aux questions), « Autorisation d’iZy OS : X a examiné » et « Précision de… » (autorisation). C'est aussi le nom par lequel iZy salue le matin (« Bonjour Camille. ») ; sans nom réglé, iZy dit seulement « Bonjour. » ; lettres, apostrophe, espace, point et trait d'union, 60 caractères au plus | `l'utilisateur` |
| `cloudDropPage` | adresse `https://claude.ai/artifact/<id>` de la page privée où les routines déposent leurs comptes rendus ([runs cloud](03-le-tour-des-ecrans/07-faire-tourner-une-action-sur-claude-ai.md)). Absente : déport coupé, ni paquet ni rapatriement | aucune |
| `cloudDrivePath` | chemin du dossier d'état vu depuis la racine du OneDrive, tel que la routine le lit (`Documents/AgenticOS/state`) | déduit de `stateDir` sous `%OneDriveCommercial%`, sinon `%OneDrive%` |
| `cloudConnectors` | connecteurs claude.ai attachés aux routines, par nom d'outil (`Notion: { uuid, url }`) | aucun |
| `cloudEnvironmentId` | environnement cloud des routines (`env_…`), exigé par claude.ai : sans lui, `izy-os cloud preparer` refuse | aucun |
| `cloudModelIds` | identifiant complet du modèle par alias, pour le corps d'une routine (le cloud refuse l'alias) | `claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5` |

- Les chemins sont absolus et complets (`'C:\Donnees\runs'`, entre apostrophes). Un chemin écrit ici vaut pour toutes les copies du code du poste ; laissé absent, chaque copie garde sa racine.
- Une variable `IZY_OS_*` ou une option du CLI (`--registry`, `--port`) passe avant le fichier.
- Une clé invalide ou inconnue est ignorée, avec un avertissement ; un fichier illisible donne tous les défauts, avec une erreur. Rien ne bloque un run. Les deux s'affichent dans l'encadré des problèmes du serveur, source « Configuration », avec la commande qui ouvre le fichier, et sur la console du serveur (`izy-os serve`) ; les autres commandes du CLI n'en écrivent pas.
- Le serveur lit le fichier à son démarrage : après une modification, l'encadré le rappelle, il faut redémarrer la tâche. Un run, lui, prend toujours le fichier du moment. Un fichier enregistré en UTF-16 ou autrement qu'en UTF-8 est refusé : tous les défauts s'appliquent et l'encadré demande de le réenregistrer en UTF-8. Limite : les journaux de `scripts/Start-Server.ps1` restent dans `state\` de la racine, même si `stateDir` est réglé.

---
[Sommaire](../guide-utilisateur.md)
