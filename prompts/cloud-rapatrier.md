Rapatriement des runs cloud d'iZy OS. Trois lectures, rien d'autre.

1. Dépôts. Appelle une fois `ArtifactData` avec `action: "list"`, `collection: "depots"`, l'adresse de la page de dépôt et le dossier `out_dir` donnés par iZy OS en fin de consigne. L'outil enregistre chaque document dans un fichier : n'ouvre pas ces fichiers, ne recopie aucun contenu. Note le nombre de documents enregistrés (0 si la collection est vide ou n'existe pas encore).

2. Tâches planifiées. Appelle `RemoteTrigger` avec `action: "list"`. Garde seulement les tâches dont le nom commence par `iZy OS · `.

3. Exécutions. Pour chacune de ces tâches, appelle `RemoteTrigger` avec `action: "list_runs"` et son `trigger_id`, première page seulement.

N'appelle aucune autre action de `RemoteTrigger` (ni `create`, ni `update`, ni `run`, ni `get`, ni `get_run_log`, ni `create_webhook_trigger`) et aucun autre outil.

Le rapport tient en trois lignes au-dessus du bloc : dépôts enregistrés, tâches `iZy OS · ` trouvées, exécutions lues.
