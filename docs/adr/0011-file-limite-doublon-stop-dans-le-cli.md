# ADR-0011 — File d'attente, limite de runs, anti-doublon et Stop portés par le CLI et le worker

Statut : Acceptée · 16 octobre 2026

Précise ADR-0002, ADR-0009 et ADR-0010 sans les remplacer. Séance de grilling : `.paul/phases/03-lancer/03-grilling-file-stop-doublon.md`.

## Contexte

R7 (au plus 3 runs simultanés, les suivants attendent dans une file visible), R8 (pas deux fois la même action avec les mêmes paramètres en même temps) et R10 (Stop) arrivent en M2. ADR-0002 veut que la limite et l'anti-doublon tiennent aussi pour les runs planifiés de M5, donc dans le CLI, à partir de `runs/`. ADR-0010 veut un seul écrivain pour `meta.json` (le worker) et prévoit `stop.request`. ADR-0005 fige la liste des états techniques, et tous les lecteurs actuels (`isFinal`, `markOrphan`, la boucle d'attente du CLI, les codes de sortie, l'index, le bandeau) traitent tout statut autre que `EN_COURS` comme final.

## Décision

- **Pas de nouvel état.** Un run en file est `EN_COURS` avec un `pid` de worker, `queuedAt` renseigné et `startedAt` à `null`. `startedAt` désigne désormais le démarrage du runner : le worker l'écrit quand il obtient sa place. Durée et fichiers produits partent de `startedAt`.
- **La file est portée par le worker.** Au démarrage, le worker lit `stop.request`, écrit son pid, puis prend une place sous le verrou si le nombre de runs actifs est sous la limite (3, `AGENTICOS_MAX_RUNS` pour les tests) et s'il est en tête de la file ; sinon il écrit `queuedAt` et réessaie chaque seconde. L'ordre est `createdAt` puis l'id. Au-delà de 2 h d'attente, il finit son run en `TIMEOUT` (« attente en file au-delà de 2 h »). Un worker n'écrit jamais le `meta.json` d'un autre run.
- **Un run actif** est un run local `EN_COURS` avec `startedAt` renseigné, un worker vivant, et démarré depuis moins que son `timeoutMs` plus 2 min. Au-delà de cette borne, `markOrphan` le passe en `ECHEC` quel que soit son pid (un worker vivant l'aurait déjà tué pour dépassement) : un pid réutilisé ne bloque plus une place.
- **Verrou** : `queue.lock`, créé en exclusif (`wx`) avec `{ pid, at }`, dans `%LOCALAPPDATA%\AgenticOS\locks\<empreinte>`, hors OneDrive. L'empreinte vient du dossier `runs/` résolu par `realpathSync.native` et mis en minuscules. Le verrou est périmé si son porteur est mort ou s'il a plus de 30 s ; on le casse en le renommant vers un nom unique, puis on retente. Le CLI abandonne au bout de 20 s (code 1, aucun run créé).
- **Anti-doublon dans le CLI**, sous le même verrou que `createRun` : même `actionId` et mêmes paramètres résolus (défauts appliqués, chemins absolus comparés sans casse sous Windows) qu'un run local non final. Refus : aucun run créé, `Doublon <id>` sur stdout, message sur stderr, **code de sortie 4**. Le serveur n'a plus de pré-contrôle : il traduit 4 en 409.
- **Codes de sortie d'ADR-0009 complétés** : `4` doublon. Un run mis en file avec `--detach` sort en `0` après `Run <id>` et la ligne `En file (position N)`. Sans `--detach`, la file est transparente.
- **Stop** : `stop.request` est un fichier d'intention à écriture unique, créé en `wx` par `requestStop(id, by)` (serveur et `agenticos stop <id>`), jamais réécrit. Le worker le lit avant tout, pendant l'attente et pendant l'exécution (toutes les 500 ms). Il tue l'arbre du runner (`taskkill /T /F`, borné à 10 s) seulement si le process n'est pas encore sorti, puis écrit `ARRETE`. Si le process est sorti de lui-même avant, son issue normale l'emporte.
- **`host`** : `createRun` écrit le nom de la machine. Les runs d'une autre machine (`runs/` synchronisé par OneDrive) ne comptent pas dans les places et `markOrphan` ne les juge pas. Un run sans `host` est réputé local.
- La marge de la règle du boot est de 30 s (décision de la revue de 02-01), pas 5 s comme l'écrit ADR-0010.

## Amendement du 16 octobre 2026 (revue de code de 03-02) : verrou par named pipe

La revue a mesuré une rupture d'exclusion du verrou par fichier sous charge (1 à 4 doubles possessions sur 8 passes sur 12, reproduction déterministe 5 fois sur 5) : un attendant juge « périmé » un porteur qui vient de libérer et de sortir, renomme le verrou vivant d'un nouveau porteur puis le restitue ; entre les deux, un troisième process le prend. La restitution crée aussi des verrous fantômes.

Le verrou devient un **named pipe Windows** `\\.\pipe\agenticos-queue-<empreinte>` ouvert en serveur par le porteur (libuv le crée en première instance exclusive : un second `listen` échoue en `EADDRINUSE`). Le système le libère à la mort du process : plus de fichier, de jeton, de péremption ni de cassage. L'empreinte reste celle du dossier `runs/` (ou de `AGENTICOS_LOCK_DIR` pour les tests). Un porteur vivant mais figé bloque la file jusqu'à sa mort ; le CLI abandonne toujours au bout de 20 s (code 1). Les paragraphes « Verrou » ci-dessus (fichier `queue.lock`, péremption de 30 s, cassage par renommage) sont remplacés par celui-ci.

## Conséquences

- La limite et l'anti-doublon valent pour tout appel de `agenticos run` : dashboard, terminal, Planificateur.
- Les lecteurs existants restent justes sans changement de statut ; l'affichage distingue « en file » par `isQueued(meta)`.
- Chaque run en file garde un process node vivant (environ 35 Mo) : accepté pour un utilisateur unique.
- Une routine planifiée refusée pour doublon sort en 4 sans créer de run : le run original porte l'issue, le badge et la notification.
- Les entrées du journal AgentPO ne comptent ni dans la limite ni dans l'anti-doublon, jusqu'à leur retrait en M5.
- Les process hors de l'arbre du runner (COM, navigateur relancé par un serveur MCP) peuvent survivre à un Stop.
- Un run lié de M3 passe par la file ; sa clé de doublon inclura la session reprise (03-03).
