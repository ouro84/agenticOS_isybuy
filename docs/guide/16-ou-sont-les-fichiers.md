# Où sont les fichiers

```
izy-os/
  actions.yaml              registre racine : la plomberie de l'OS seule (les fournisseurs vivent dans leur dépôt)
  config.example.yaml       modèle de configuration par utilisateur (à copier dans %USERPROFILE%\.izy-os\)
  prompts/_statut.md        préambule injecté dans chaque consigne
  prompts/_skill.md         consigne commune des skills (aucune question, points à trancher)
  persona.yaml              répliques d'iZy, rechargées à chaud
  sujets/<id>/
    sujet.yaml              le sujet : titre, parcours, liens, statut (créé par `izy-os sujet new`, puis modifié à la main)
    etapes.json             les marques d'étape (écrit par `izy-os sujet marquer` seul, jamais à la main)
  runs/<id>/
    meta.json               état du run (écrit par le worker seul)
    report.md               le CR
    transcript.jsonl        flux brut horodaté (transcript.jsonl.gz après 7 jours, supprimé après 90)
    system-prompt.md        prompt système envoyé (action `skill` seulement)
    claude-debug.log        journal de débogage de claude (seulement avec `claudeDebugLog: true` ; hors rétention)
    prepare/                données écrites par le script de préparation (action avec `prepare`) ; .gz après 7 jours
    retention.json          ce que la rétention a compressé ou purgé (écrit par izy-os prune seul)
    marks.json              lecture, refus et mesure de qualité `qualite` (écrit par le serveur seul)
    reponses.json           brouillon et envoi des réponses aux questions (écrit par le serveur seul)
    stop.request            demande d'arrêt
  state/
    serveur.out.log, serveur.err.log, serveur.pid
    autonomie.json          niveaux d'autonomie, accords d'outils et pause (écrit par `izy-os autonomie` seul)
    cloud/<action>.json     paquet d'un run cloud, lu par la routine claude.ai (écrit par `izy-os cloud paquet` seul)
    cloud/<action>.routine.json  corps de la routine à créer sur claude.ai (écrit par `izy-os cloud preparer`)
    claude-auth-debug.log   journal de débogage de la sonde du login (seulement avec `claudeDebugLog: true` ; .old au-delà de 1 Mo)
```

Un run s'appelle `AAAAMMJJ-HHmmss-<action>-<4 hex>`, à l'heure locale. `runs/`, `sujets/` et `state/` sont hors Git. `state/` et `sujets/` restent synchronisés par OneDrive (sauvegarde). **`runs/` est propre à chaque poste** (#51, ADR-0066) : sur un poste neuf, le défaut `<racine>\runs` est déjà hors OneDrive ; sur celui d'Arnaud, `runsDir` vaut `%USERPROFILE%\izy\runs`. Les runs d'un PC ne se retrouvent donc pas sur un autre, et un fournisseur qui les lit cite `{{os.runs}}` ([valeurs de l'OS](14-declarer-une-action/06-declarer-des-valeurs-de-poste.md#les-dossiers-de-los--osruns-et-ossujets)). Un run venu d'un autre PC (ancien dossier synchronisé) s'affiche ici, mais ne s'arrête pas et ne se continue pas : les sessions Claude restent sur la machine qui les a créées.

## Rétention des runs

Les transcripts et les extraits Jira pèsent l'essentiel de `runs/` (mesure du 24 novembre 2026 : 50 Mo sur 53 pour 66 runs ; environ 200 Mo par mois attendus avec les routines de M9). La rétention les allège sans perdre l'historique (ADR-0028) :

| âge du run | transcript | dossier `prepare/` | `report.md`, `meta.json`, `marks.json` |
|---|---|---|---|
| moins de 7 jours | tel quel | tel quel | gardés |
| 7 jours et plus | compressé en `transcript.jsonl.gz` | chaque fichier compressé en `.gz` | gardés |
| 90 jours et plus | supprimé | supprimé | gardés à vie |

- L'âge se compte depuis la fin du run (`endedAt`), à défaut depuis sa création (et jamais avant l'heure qui figure dans son identifiant). Un run en cours, un run au `meta.json` illisible, un run d'un autre PC, un run daté dans le futur (horloge), un run dont `prepare/` est un lien ou une jonction et le run d'origine d'une suite qui tourne ne sont jamais touchés ; le CR dit combien et pourquoi.
- Rien ne change à l'écran pour un run compressé : le journal du run, ses étapes et le transcript brut s'affichent comme avant. Après 90 jours, le run reste dans l'historique avec son CR ; à la place du journal, une ligne dit « Journal détaillé purgé le … ».
- **Continuer un run de plus de 7 jours** : `izy-os continue` (ou le bouton) décompresse d'abord le dossier préparé du run d'origine, puis lance la suite avec les mêmes droits. Si un fichier ne peut pas être décompressé (illisible, plus de 64 Mo une fois décompressé, ou absent de la liste tenue par la rétention), la suite est refusée avec la raison, sans run créé. Au-delà de 30 jours, la session Claude n'existe plus : la suite est refusée de toute façon.
- **Commande** : `node src/cli.ts prune --dry-run` montre ce qui serait fait (runs, fichiers, octets en jeu) sans rien écrire ; `node src/cli.ts prune` le fait et résume les octets gagnés. Code 0 si tout est fait, 1 sinon, avec `STATUT: PARTIEL` et la raison : un fichier n'a pas pu l'être (verrouillé par OneDrive par exemple : il reste intact et la passe suivante le reprend), une autre passe tourne déjà (une seule à la fois), ou plus de 200 runs seraient purgés d'un coup (rien n'est supprimé : vérifier l'horloge et les seuils, puis `prune --max-deletes <N>` si c'est voulu). Une passe ne bloque jamais un lancement : la file reste libre entre deux fichiers.
- **Chaque nuit** : l'action `prune-runs` du registre racine lance la même commande par `izy-os run`, donc avec un CR dans l'historique (« Rétention des runs »). La tâche planifiée se crée une fois, sans élévation :

  ```powershell
  scripts\Install-RoutineTask.ps1 -TaskName prune -Action prune-runs -At 03:00
  ```

  Un PC éteint à 3 h lance la passe au démarrage suivant. `-WhatIf` montre la tâche sans l'enregistrer, `-Uninstall` la retire.
- **Réglage** : `retentionCompressAfterDays` (7) et `retentionDeleteAfterDays` (90) dans la [configuration](17-configuration-par-utilisateur.md#configuration-par-utilisateur), en jours entiers de 1 à 3650.

## Le toast Windows

Quand un run finit autrement que par `OK`, Windows affiche une notification en bas à droite, même si le dashboard est fermé. Elle porte le nom de l'action, le statut et la cause, puis la phrase de résultat de l'agent quand il en a écrit une. Un run `OK` n'a de toast que s'il porte une phrase : « Terminé : » suivi de la phrase. Un clic ouvre le détail du run dans le navigateur, sur `http://127.0.0.1:4680/runs/<id>`. Il faut que le serveur tourne pour que la page s'affiche ; le toast, lui, n'en a pas besoin.

- Les statuts `PARTIEL`, `PANNE`, `A_VALIDER`, `A_REPONDRE`, `INCONNU`, `ECHEC` et `TIMEOUT` en produisent un, et `OK` quand le run porte une phrase. Pas `ARRETE` : un run que tu arrêtes toi-même ne te notifie pas. La lecture de la to-do reste muette quand elle réussit, même avec une phrase.
- Les runs planifiés comme les runs manuels : c'est le process qui porte le run qui l'émet, pas le serveur. Exception : un run orphelin (son process est mort sans statut) n'a plus personne pour l'émettre ; le serveur le fait quand il le voit passer en `ECHEC`, une seule fois, y compris pour un orphelin clos à son démarrage.
- Le toast s'affiche sous le nom « Windows PowerShell », parce qu'iZy OS n'a pas d'identité d'application propre. C'est normal.
- Un toast qui échoue ne change rien au run. La raison est dans `runs/<id>/toast.log` ou dans la ligne « toast Windows » du transcript.
- Un toast désactivé (`IZY_OS_NO_TOAST=1`, faux claude, dossier de test) laisse la ligne « toast Windows ignoré : <raison> » dans le transcript. Un run `ARRETE`, ou `OK` sans phrase, n'en laisse aucune.
- Le lien du toast suit `port` de la [configuration](17-configuration-par-utilisateur.md#configuration-par-utilisateur) (4680 par défaut). Un serveur lancé à la main avec `serve --port` sur un autre port n'y est pas : le lien garde le port configuré.
- Pour tout couper : variable d'environnement `IZY_OS_NO_TOAST=1`. Les tests et le faux claude n'affichent jamais de toast ; `IZY_OS_TOAST_FORCE=1` lève cette garde pour une vérification à la main.

---
[Sommaire](../guide-utilisateur.md)
