# ADR-0068 — Mise à jour gardée, journal des versions et commit servi

Statut : Acceptée · 10 décembre 2026

Issue #50 (M10). Décisions D505 à D511 du grilling du 10 décembre 2026 (`.paul/phases/11-partage/50-grilling.md`), qui appliquent D413, D420, D421 et D432 (`49-50-grilling.md`) et précisent D501 (`49-grilling.md`). Complète ADR-0063 (procédure versionnée à deux portes) et ADR-0067 (procédure d'installation guidée). Respecte ADR-0002 (un seul chemin d'exécution), ADR-0003 (fichiers = vérité), ADR-0015 (rien de non fiable en ligne de commande) et ADR-0026 (rien en dur).

## Contexte

ADR-0063 dit ce que fait la mise à jour : tirer les dépôts, s'arrêter sur des modifications locales, réinstaller, reconstruire, enchaîner les fournisseurs, redémarrer le serveur quand aucun run ne tourne, et ne jamais toucher aux données hors d'une migration annoncée. Elle prévoit aussi un journal des versions par dépôt. Au 10 décembre 2026, il manquait de quoi le faire sans s'en remettre au jugement du modèle :

- rien ne comparait le clone au dépôt distant, et iZy OS n'avait pas de journal des versions ;
- rien ne refusait d'arrêter le serveur pendant un run. Les routines lancent `node <racine>\src\cli.ts run …` sans passer par le serveur : un `npm ci` qui vide `node_modules` au moment où l'une d'elles part la fait tomber, même serveur arrêté ;
- `/api/health` ne disait pas quel commit le serveur sert. Une mise à jour interrompue entre le pull et le redémarrage ne se voyait pas ;
- sur le poste d'Arnaud, `node_modules` est une jonction hors OneDrive. Un `npm ci` dans la copie la remplace par un vrai dossier, et la synchro OneDrive bloque.

## Décision

### `izy-os mise-a-jour` (D505, D506, D511)

- **`verifier`** : l'avis commun, en lecture seule. Le seul `git fetch` écrit dans `.git`, sans invite (`GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`) et dans un délai de 60 s. Pour iZy OS et pour chaque fournisseur chargé qui est un clone, il rend : commit installé (`HEAD`), commit distant (amont de la branche courante), retard et avance, modifications locales, entrées du `CHANGELOG.md` publiées depuis le commit installé et, à part, leurs rubriques « Migration ». Pour iZy OS, il ajoute le commit servi, `redemarrageEnAttente` et `miseAJourEnCours` (voir plus bas). Il rend enfin la fenêtre. Format 1 en `--json`. Codes : 0 tout à jour ; 1 mise à jour disponible ou en cours ; 3 mise à jour bloquée (avance locale alors que l'amont a avancé, branche sans amont : `appliquer` la refuserait) ; 2 iZy OS illisible (pas un clone, commande git en échec, fetch impossible). Une commande git en échec (`rev-parse`, `rev-list`, `status`) rend le dépôt illisible : un `status` vide n'est jamais lu comme « sans modification ».
- **`appliquer`** : tire iZy OS seul. Elle refuse (code 3, rien touché) des modifications locales, une branche en avance sur l'amont, ou une branche sans amont ; un dépôt illisible rend 2, rien touché. Si ni iZy OS ni aucun fournisseur n'a de mise à jour, qu'aucune n'est en cours, que les dépendances sont à jour et le dashboard construit, elle ne fait rien (code 0) et laisse le serveur tel quel. Sinon, y compris quand seul un fournisseur a une mise à jour, elle attend une fenêtre libre et arrête la tâche `serveur`. Si iZy OS est en retard, elle fait l'avance rapide (`git merge --ff-only @{u}`, sans délai : tuer git pendant l'écriture de l'arbre laisserait un clone à moitié mis à jour) et note la mise à jour en cours. Elle lance `npm ci` si `node_modules` est plus ancien que `package-lock.json`, puis le build après tout pull, toute installation, à la reprise d'une mise à jour en cours ou si le dashboard est plus ancien que `web/` : le dashboard importe aussi du code de `src/`, et le lock peut changer react ou vite. Le serveur reste arrêté : les migrations et les procédures des fournisseurs passent ensuite. Codes : 0 fait ou rien à faire (dit), 1 fenêtre occupée, 3 refus, 2 étape en échec (nommée). Un pull en échec renvoie à `git status` et ne se relance pas avant décision de l'utilisateur ; un échec des dépendances ou du build se reprend par une relance.
- **`redemarrer`** : elle arrête toujours la tâche `serveur` de `scheduleFolder` (un `/api/health` muet peut être un serveur lent ou en démarrage, et `Start-ScheduledTask` ne fait rien sur une tâche qui tourne), la démarre, puis attend au plus 2 minutes un `/api/health` qui serve `HEAD` ; elle efface alors la mise à jour en cours. La fenêtre n'est gardée que si le serveur répond : démarrer un serveur arrêté ne gêne aucun run (ADR-0002). Si le serveur qui répond sert un autre clone, elle ne touche à rien (code 2). Codes : 0, 1 fenêtre occupée, 2 échec. Elle sert aussi l'étape 7 de l'installation. `appliquer` arrête la tâche de la même façon.
- **La mise à jour en cours** : après le pull, `appliquer` écrit `izy-os-mise-a-jour.json` (`avant`, `apres`, deux commits) dans le dossier git du clone (un par worktree, jamais suivi) ; elle en est le seul écrivain, et garde l'`avant` d'une mise à jour déjà en cours. `redemarrer` l'efface quand le serveur sert `HEAD`. Tant qu'il est là, `verifier` rend 1 et les entrées et migrations publiées depuis `avant` : une reprise après une coupure, serveur arrêté, ne perd pas les migrations déjà tirées. Le fichier est une donnée relue : deux sha complets, sinon ignoré ; le journal d'`avant` se lit par `git show <sha>:CHANGELOG.md`.
- **La fenêtre** est libre si trois conditions tiennent. Aucun run local ne tourne : actif, en file, ou créé depuis moins que la grâce de démarrage du worker, d'après les règles d'`isActive` et d'`isQueued`, sans marquer d'orphelin. Aucune tâche des dossiers lus ne tourne ou n'attend, hors `serveur`. Aucune ne part dans les 30 minutes. Un Planificateur illisible, ou un `scheduleFolder` hors des dossiers lus, rend la fenêtre occupée. `--attendre <minutes>` (120 au plus) relit toutes les 15 s.
- **Fournisseurs** : `verifier` les lit seulement. Leur pull, leurs migrations et leurs gestes restent dans leur propre procédure (D432).

### Le commit servi (D507)

- D501 tient : le commit installé est `HEAD`, sans fichier d'installation. Le serveur lit en plus `HEAD` à son démarrage et le rend dans `/api/health` (`commit`, null hors d'un clone). Il le lit dans les fichiers de `.git` (`HEAD`, ref libre, `packed-refs`, fichier `.git` d'un worktree), sans lancer git : une tâche planifiée n'a pas forcément git dans son PATH.
- `/api/health` rend aussi `empreinte`, 16 hex du sha256 du chemin de la racine (résolu, en minuscules) : jamais le chemin lui-même, que `/api/health` ne publie pas. Le diagnostic et `mise-a-jour` ne comparent le commit servi qu'au clone dont l'empreinte est celle du serveur. Un serveur d'avant #50, sans empreinte, est pris pour celui de la racine.
- Le contrôle `serveur` du diagnostic compare le commit servi au `HEAD` du clone. S'ils diffèrent, ou si le commit servi est inconnu (serveur d'avant #50), c'est l'écart bloquant `redemarrer-serveur`, avec la commande `mise-a-jour redemarrer --attendre 30`. Une mise à jour interrompue se voit ainsi dans l'état réel. Un serveur d'un autre clone (diagnostic lancé d'un dossier de développement) n'est pas comparé : le constat le dit.
- L'avis de mise à jour dans l'interface (#225) comparera ce commit servi à la branche distante.

### Les dépendances derrière une jonction (D508)

- `scripts/Install-Dependencies.ps1` lance `npm ci` dans la racine. Si `node_modules` est une jonction dont la cible s'appelle `node_modules`, il copie `package.json` et `package-lock.json` à côté de la cible et lance `npm ci` là. La jonction reste intacte. Toute autre cible est refusée (code 2). La correction `lancer-npm-ci` du diagnostic et `appliquer` passent par lui.

### Le journal des versions (D509, D510)

- `CHANGELOG.md` à la racine, au format d'AgentPO : `## AAAA-MM-JJ (#n)`, la plus récente en haut, rubriques « Ajouts », « Changements », « Migration ». Une entrée par PR livrée qui change le comportement (règle de `CLAUDE.md`). Un test vérifie le format, l'ordre et les titres uniques. Il vérifie aussi que chaque sous-commande citée dans une migration existe dans le CLI.
- Une entrée est nouvelle si son titre apparaît plus souvent dans le CHANGELOG de l'amont que dans celui de `HEAD`. Son texte est une donnée relue : rendu borné, sans caractère de contrôle, jamais passé à une commande (ADR-0015).
- Une migration est une suite de gestes numérotés qui ne citent que des commandes existantes : `izy-os config ajouter`, ou une sous-commande ou un script livré avec la PR. La session annonce chaque geste et ne le fait qu'après accord. Un état se réécrit par son seul écrivain. `runs\`, `sujets\`, `state\` et `config.yaml` ne se touchent que par une migration annoncée et acceptée (D420).

### La porte « mise à jour » d'`INSTALL.md`

Elle enchaîne onze étapes :

1. l'avis (`verifier`) ;
2. l'arrêt sur des modifications locales ;
3. un seul accord ;
4. `appliquer` ;
5. la relecture d'`INSTALL.md`, que le pull a pu changer ;
6. les migrations d'iZy OS ;
7. la procédure « mise à jour » de chaque fournisseur ;
8. `redemarrer` ;
9. le diagnostic sans écart bloquant ;
10. les routines nouvelles (`suggestions`) ;
11. le résumé de fin.

Une installation d'avant #50 ne connaît pas `mise-a-jour`. Elle se met à jour une fois par `git pull --ff-only`, puis relit la procédure.

## Conséquences

- Nouveaux fichiers : `src/station/update.ts` (jugement et enchaînement), `update-git.ts`, `update-window.ts`, `update-system.ts` (pièces réelles), `changelog.ts`, `scripts/Install-Dependencies.ps1` et leurs tests. `/api/health` gagne `commit` et `empreinte`, `HealthReading` aussi. `serverControl` reçoit `HEAD`, le CLI et la racine. Le dossier git du clone gagne `izy-os-mise-a-jour.json` le temps d'une mise à jour.
- `INSTALL.md` n'arrête plus le serveur par `Stop-ScheduledTask` : un test le vérifie.
- Arrêter le serveur ne coupe pas un run : les workers sont détachés (ADR-0002). La garde protège surtout le pull et le `npm ci`, sous les pieds des routines.
- La marge de 30 minutes ne couvre pas une procédure de fournisseur très longue (clones, graphes). Une routine qui part pendant cette procédure tourne sur le code d'iZy OS déjà tiré, avec ses dépendances : seul le dashboard est indisponible.
- AgentPO ne change pas : sa porte « mise à jour » et son `CHANGELOG.md` servent tels quels.
- La preuve sur poste vierge relève de #227 ; l'avis dans l'interface, de #225.
