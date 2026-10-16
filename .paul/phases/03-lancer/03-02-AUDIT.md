# Enterprise Plan Audit Report

**Plan :** .paul/phases/03-lancer/03-02-PLAN.md
**Audité le :** 2026-10-16
**Verdict :** conditionnellement acceptable ; prêt pour APPLY une fois les upgrades appliqués

---

## 1. Verdict exécutif

Conditionnellement acceptable. ADR-0011 est la bonne décision : pas de nouvel état, une file portée par le worker, un verrou hors OneDrive, le doublon et la limite dans le CLI, donc valables pour les routines de M5. Le grilling a déjà retiré les erreurs les plus graves de l'ébauche (un `EN_ATTENTE` qui aurait fait sortir toutes les boucles, le minuteur qui tue après `exit`). Le plan, lui, décrivait la mécanique de concurrence à grands traits, et c'est précisément là qu'un défaut ne se voit pas en test et se paie en production. Je ne l'aurais pas signé en l'état, pour six raisons :

1. **Le cassage du verrou pouvait donner deux porteurs.** Le plan casse un verrou périmé en le renommant, puis retente `wx`. Entre le jugement « périmé » d'un casseur B et son renommage, un casseur A peut avoir déjà cassé et recréé le verrou : B renomme alors le verrou neuf de A, crée le sien, et deux process sont dans la section critique. C'est exactement le cas « deux casseurs simultanés » que l'AC-4 affirme couvert. S'y ajoute un second chemin vers le même résultat : le contenu `{ pid, at }` s'écrit après la création `wx`, donc un concurrent peut lire un fichier vide, échouer à le parser et le juger périmé. Le plan ne disait pas non plus comment tester « simultané » dans un seul thread synchrone.
2. **Le balayage ignorait les erreurs de lecture, donc sous-comptait.** « normalizeMeta, erreurs ignorées » : un meta.json d'un run actif tenu un instant par OneDrive ou un antivirus (EBUSY, EPERM) disparaît du décompte, et un worker en attente prend une 4e place ; le même trou laisse passer un doublon. Sur un dossier OneDrive, ce n'est pas théorique, c'est la raison d'être des 20 tentatives de `writeTextAtomic`.
3. **`normalizeMeta` efface `host` et `queuedAt`.** `fillMeta` ne reprend aucun champ inconnu (`store.ts:159-193`). Sans ajout explicite, le balayage et l'index ne voient jamais `host` : un run synchronisé depuis un autre PC paraît local, son pid étranger est testé ici, et s'il correspond par hasard à un process vivant, il occupe une place. La règle « autre machine ni comptée ni jugée » d'ADR-0011 ne tenait que dans `markOrphan`, qui lit le JSON brut.
4. **La règle du délai fait de `markOrphan` un écrivain concurrent d'un worker vivant.** ADR-0010 ne permettait à `markOrphan` d'écrire que worker mort. ADR-0011 l'autorise worker vivant au-delà de `timeoutMs + 2 min`. Rien dans le plan n'empêchait alors le worker, s'il revient (PC sorti de veille, `collectOutputs` lent, kill qui traîne), d'écraser l'ECHEC par son issue : statut qui bascule, CR réécrit, et en M5 une notification envoyée sur le mauvais statut. Pire, la place libérée par la règle peut être prise par un 4e run alors que le claude du run « clos » tourne encore. La règle ne vérifiait pas non plus `timeoutMs` : un meta sans instantané (`fillMeta` met 0) serait clos au bout de 2 min.
5. **Une tête de file fantôme bloquait la file jusqu'au redémarrage.** `isQueued(meta)` était défini sans vivacité, en contradiction avec l'AC-4 et avec le grilling (« une tête de file au worker mort est ignorée »). Et même avec la vivacité, un worker en file mort dont le pid est réattribué (Windows recycle vite) reste « vivant » : la règle de délai d'ADR-0011 ne vise que les runs démarrés, l'attente de 2 h n'est appliquée que par le worker lui-même, mort. Tous les runs derrière lui attendent sans fin, puis expirent en TIMEOUT.
6. **Le Stop avait trois trous de course.** Un Stop lu entre la prise de place et le spawn arrivait sur un `AbortController` déjà abandonné avant que `runProcess` n'écoute : le runner démarrait et n'était jamais tué. Le cas « sans `exit` 10 s après le kill » rendait `stopped: true` y compris pour un kill de timeout, donc un timeout devenait ARRETE. Et `stop.request`, créé en `wx` puis écrit, pouvait être lu vide : une exception de parse dans la boucle de surveillance finissait le run en ECHEC au lieu d'ARRETE. Côté CLI, `agenticos stop <id>` ne validait pas l'id : `..\..\x` créait un fichier hors de `runs/`.

Défauts de moindre portée mais réels : `realpathSync.native` lève ENOENT si `runs/` n'existe pas encore (premier run, chaque test neuf), alors que `createRun`, seul à créer le dossier, vient après le verrou ; `LaunchResult` n'admet pas 409 ; la position affichée ne bouge pas quand le run de tête démarre, parce que le meta.json du run en file ne change pas ; la ligne « En file » avait deux définitions au choix ; les variables d'environnement n'étaient pas validées (`AGENTICOS_MAX_RUNS=0` gèle tout pendant 2 h) ; la tâche 1 réunissait deux fichiers neufs, cinq fichiers modifiés, une fixture et quatre critères, trop pour un implémenteur unique.

## 2. Ce qui est solide

- **Aucun nouvel état.** Un run en file reste `EN_COURS` : `isFinal`, la boucle d'attente du CLI, `exitCodeFor`, `markOrphan`, l'index et le bandeau restent justes sans modification. J'ai vérifié les lecteurs : `startedAt ?? createdAt` partout côté web (`RunRow`, `RunningBand`, `RunDetailView`, palette), `formatDuration(null)` rend « — », `report.ts` accepte une durée nulle. Le choix est réversible (un champ se retire, un statut non).
- **La file vit dans le worker.** Il existe déjà pour chaque run, il est le seul écrivain de son meta.json, et son pid rend un run en file détectable comme orphelin par les mécanismes existants. Une file sans process gèlerait au premier crash. Le coût (un node par run en file) est mesuré et accepté pour un utilisateur unique.
- **Le verrou est au bon endroit.** `%LOCALAPPDATA%` est hors OneDrive, commun au serveur, au terminal et au Planificateur du même compte. `wx` correspond à `CREATE_NEW` sous Windows, atomique. La section critique est courte (balayage, puis une ou deux écritures atomiques), donc 30 s de péremption laissent de la marge même sous un OneDrive qui retient les fichiers 5 s.
- **Kill seulement avant `exit`.** C'est la bonne règle et elle est correcte sous Windows : tant que libuv n'a pas reçu `exit`, il tient le handle du process et le pid ne peut pas être réattribué ; après, il le peut. Le drapeau `exited` ferme aussi le bug latent du minuteur pendant la grâce des flux.
- **Le contrat du doublon.** Code 4, aucun run créé, l'original porte l'issue : une routine planifiée qui chevauche la précédente ne remplit pas la boîte de bruit. Le serveur traduit et ne décide plus, ce qui supprime les deux messages 409 divergents de 03-01.
- **`stop.request` à création unique.** Le premier écrivain gagne par `wx`, il n'y a rien à fusionner, et ADR-0010 reste vraie pour `meta.json`.
- **Testabilité pensée en amont.** Constantes par l'environnement, fonctions pures avec `isAlive`, `now`, `host` injectés, fichiers « go » plutôt que délais : c'est ce qui rend des tests de course stables sous charge, point faible relevé en 02-02 et 02-03.

## 3. Failles et risques latents

1. **Verrou.** Vol d'un verrou neuf au cassage (fenêtre jugement → renommage), fichier vide jugé sur un parse raté, libération sur le seul pid (un même pid peut, après cassage et reprise, se croire encore porteur), attente par `sleepSync` qui bloquerait la boucle d'événements du worker 20 s (surveillance du Stop, lecture des tubes), et `fn` asynchrone possible dans la section critique, ce qui la rendrait non bornée. Le test « deux casseurs simultanés » n'était pas réalisable de façon déterministe dans un seul thread.
2. **Empreinte du verrou.** `realpathSync.native` sur un `runs/` absent lève ENOENT. Sur un dossier OneDrive existant, il rend bien le chemin final (jonctions résolues, `\\?\` retiré par Node), et la mise en minuscules couvre les graphies : à prouver par un test, pas à supposer.
3. **Décompte des places.** Sous-comptage sur erreur de lecture ; `host` effacé par `normalizeMeta` ; `isQueued` sans vivacité ; `canStart` non défini quand plusieurs places se libèrent (un démarrage par seconde au lieu de tous au même tour) ; trois appelants (worker, CLI, serveur) qui risquaient chacun leur définition de la position.
4. **Écrivains de meta.json.** La règle du délai fait écrire `markOrphan` worker vivant ; sans garde, le worker écrase. Le worker en file ne relisait pas son propre statut et pouvait réécrire un run clos (fenêtre déjà notée en 02-01, élargie ici à toute l'attente).
5. **pid réutilisé.** Couvert pour un run actif par la borne de délai, pas pour un run en file. Résiduel après l'audit : jusqu'à `QUEUE_MAX_WAIT + 2 min` de file bloquée derrière un fantôme, en cas de crash d'un worker en file suivi d'une réattribution de son pid. Rare et borné ; le battement de cœur qui le réduirait est différé.
6. **Sémantique de `startedAt`.** Bonne pour `collectOutputs` (l'attente n'entre pas dans les fichiers produits) et pour la règle du boot, qui garde `startedAt ?? createdAt`. Mauvaise pour `finishRun`, qui retombe sur `createdAt` : un Stop en file aurait pour durée l'attente. Le bandeau aurait écrit « démarré » pour un run qui attend, et la carte du brief « en cours » au lieu de « en file » promis par le grilling.
7. **Stop.** Stop entre la prise de place et le spawn ; timeout sans réponse classé ARRETE ; contenu de `stop.request` illisible qui fait planter la surveillance ; id non validé au CLI ; Stop sur une entrée héritée ; Stop qui arrive après la fin du run (fichier sans effet, mais l'interface ne doit pas afficher « arrêt demandé » sur un run final) ; worker qui reste vivant si l'enfant ne meurt jamais, parce que `__worker` rend la main par `exitCode`.
8. **Veille du PC.** Les bornes sont en heure murale. Un PC mis en veille pendant un run de 30 min peut voir, au réveil, le run clos par la règle du délai alors que le worker vit. Avec la garde ajoutée, le worker le constate, tue son runner et n'écrit rien : l'état reste cohérent, le travail est coupé. Accepté, consigné.
9. **Lecteurs de l'index.** La position d'un run en file change sans que son meta.json change : sans recalcul déclenché par les autres runs, le bandeau reste sur « n° 2 ». Le tick lit déjà les runs `EN_COURS` toutes les 2 s, ce qui borne le délai d'application des nouvelles règles de `markOrphan` serveur en marche.
10. **Tests.** Verrou de chaque test créé dans le vrai `%LOCALAPPDATA%` (pollution du profil, un dossier par test) ; fake-claude ne connaît pas les paramètres (la clé « go » doit passer par la consigne) et pouvait attendre sans fin si un test échoue ; test du minuteur sans moyen d'observer qu'aucun kill n'est parti ; AC-2 qui ne vérifiait l'absence de chevauchement qu'après coup.
11. **Compatibilité M3 et M5.** Bonne sur le fond : un run lié passe par la file, `duplicateKey` reçoit un troisième argument en 03-03 sans toucher au verrou ; une routine sans `--detach` attend en file et sort en 1 si elle expire. Restent pour M5 : le code 4 à traiter comme non-échec dans le script d'installation des routines, et un compte Windows différent (tâche en SYSTEM) qui aurait un autre `%LOCALAPPDATA%`, donc un autre verrou.
12. **Taille du plan.** Tâche 1 et tâche 2 trop larges pour un implémenteur unique chacune, et fichiers partagés (store.ts, worker.ts, cli.ts) qui interdisent le parallélisme.

## 4. Upgrades appliqués au plan

### Must-Have (bloquants)

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Cassage du verrou qui peut voler un verrou neuf ; fichier vide jugé périmé sur un parse raté ; libération sur le pid ; test « simultané » irréalisable | AC-4, tâche 1a (verrou, tests), `files_modified` | Jeton aléatoire dans le contenu, écrit en un `writeSync` ; fichier vide jugé sur son mtime seul ; après renommage, vérification du jeton jugé, sinon recréation du verrou volé en `wx` ; libération sur le jeton ; test déterministe par crochet `beforeBreak` et exclusion mutuelle de 8 process × 50 prises (`lock-contender.mjs`) |
| 2 | `realpathSync.native` sur un `runs/` absent → ENOENT au premier run | Faits, AC-4, tâche 1a (dossier du verrou) | `mkdirSync(runsDir())` avant l'empreinte ; `lockFingerprint` exposée et testée sur deux graphies et sur un dossier absent |
| 3 | Balayage qui ignore les erreurs de lecture : place prise ou doublon accepté sur un meta momentanément illisible | AC-2, tâche 1a (balayage), tâche 1b (boucle du worker), critères de succès | `scanRecentRuns` rend `{ metas, unreadable }` ; EBUSY/EPERM/EACCES retentés puis comptés ; aucun démarrage tant qu'une lecture est en échec ; avertissement CLI pour le doublon ; lecture injectable testée |
| 4 | `fillMeta` efface `host` et `queuedAt` : un run d'une autre machine paraît local | Faits, AC-4, tâche 1b (`fillMeta`) | `host` et `queuedAt` repris par `fillMeta` et les projections ; `host` comparé sans casse |
| 5 | Tête de file fantôme (worker en file mort, pid réutilisé) qui bloque la file jusqu'au redémarrage | AC-4, tâche 1a (`isQueued`), tâche 1b (`markOrphan`), critères de succès | Borne `createdAt + QUEUE_MAX_WAIT + 2 min` pour un run en file : ni en file ni actif, et ECHEC « worker sans nouvelles en file au-delà du délai » par `markOrphan` |
| 6 | Règle du délai : `markOrphan` écrit worker vivant, le worker peut écraser ; place libérée alors que le runner tourne ; `timeoutMs` absent → clôture à 2 min | AC-4, tâches 1b et 2a, limites, critères de succès | Ordre des règles explicite ; règle limitée à `startedAt` non nul et `timeoutMs` fini > 0 ; garde `finishOwn` (premier final gagne, aucune réécriture) ; le worker relit son meta toutes les ≈ 5 s, tue son runner s'il est clos et sort sans écrire ; liste des écrivains dans les limites |
| 7 | `isQueued(meta)` sans vivacité, contraire à l'AC-4 ; `canStart` indéfini avec plusieurs places libres | AC-1, tâche 1a (`isQueued`, `canStart`, `queuePosition`) | `isQueued(meta, ctx)` avec vivacité et borne ; `looksQueued` pour l'affichage seul ; `canStart` = rang < places libres ; un seul trio de fonctions pour worker, CLI et serveur |
| 8 | `stop.request` lu vide ou tronqué : exception dans la surveillance, run fini en ECHEC | AC-5, tâche 2a (`requestStop`, `readStopRequest`) | Décision sur la présence du fichier ; contenu facultatif (by « inconnu », mtime) ; `readStopRequest` ne lève jamais ; test d'un fichier vide |
| 9 | `agenticos stop <id>` sans validation d'id (fichier créé hors de `runs/`) ; Stop d'une entrée héritée | AC-5, tâche 2a (CLI), tâche 2b (route) | Même motif d'id que le serveur, partagé ; hors motif → code 2 sans écriture ; entrée héritée → 404 sans fichier |
| 10 | Stop lu entre la prise de place et le spawn : runner lancé et jamais tué | AC-5, tâche 2a (`process.ts`, points de lecture) | `signal.aborted` à l'entrée de `runProcess` → aucun spawn ; écouteur posé avant le spawn ; lecture du Stop juste après la prise de place ; test dédié |
| 11 | Kill de timeout sans réponse rendu `stopped: true` → TIMEOUT classé ARRETE | AC-5, tâche 2a (issue unique) | Un seul kill, `killedBy` ; `stopped` et `timedOut` exclusifs ; `unresponsive` indépendant ; test d'un timeout sans réponse → TIMEOUT |

### Fortement recommandés

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Durée d'un run jamais démarré calculée sur `createdAt` (attente comptée) | Faits, AC-1, tâche 1b (`finishRun`) | `durationMs` null sans `startedAt` ; lecteurs déjà tolérants, vérifiés |
| 2 | Position affichée figée : le meta du run en file ne change pas quand la tête démarre | AC-6, tâche 2b (vue) | Recalcul des positions à chaque changement de statut ou de `startedAt`, `updated` pour les runs dont la position change ; test |
| 3 | Bandeau « démarré » pour un run qui attend ; carte du brief « en cours » au lieu de « en file » ; panneau en direct vide | AC-6, tâche 2b (`StateRunRef.queued`), tâche 3 | « en file depuis », « En attente d'une place (n° N) », carte « En file » ; compteur de 30 s parti du 202 ; « arrêt demandé » seulement non final |
| 4 | Ligne « En file » à deux définitions au choix | Tâche 1b (ligne « En file ») | Calculée sous le verrou à la création, nouveau run traité comme vivant ; prévision assumée, jamais affichée pour un run qui a une place |
| 5 | Variables d'environnement non validées (`MAX_RUNS=0` gèle la file) | AC-1, tâche 1a (constantes) | `readPositiveInt` : tout ce qui n'est pas un entier ≥ 1 prend le défaut ; test |
| 6 | Attente du verrou par `sleepSync`, section critique asynchrone possible, politique du worker non dite | Tâche 1a (verrou), tâche 1b (boucle) | Attente asynchrone avec gigue, `fn` synchrone ; worker : `waitMs` 5 s, verrou indisponible = tour suivant, jamais un échec du run |
| 7 | Tests non hermétiques ou fragiles sous charge | Tâches 1a, 1b, 2a (tests), vérification | `AGENTICOS_LOCK_DIR` temporaire ; clé « go » par la consigne `GO={{cle}}` ; fake-claude borné à 30 s et pid écrit ; AC-2 par observation ; kill injectable ; sondes à 50 ms ; deux passes de `npm test` dont une sous charge ; aucun process ni dossier de verrou laissé |
| 8 | Égalité de doublon incomplète (absent ≠ vide) et casse appliquée à tout ; deux définitions de l'égalité | AC-3, tâche 1a (`duplicateKey`), tâche 2b | Absent ≡ `""` ; minuscules pour les seuls `path` de l'instantané ; `sameParams` et `launchKey` retirés de `app.ts`, grep de contrôle |
| 9 | Stop après la fin du run, rafraîchissement de l'index après un Stop | AC-5, tâche 2b (route, vue) | Stop tardif sans effet ; `stopRequestedAt` exposé pour un run non final seulement ; rafraîchissement immédiat après `requestStop` ; tick limité aux non finaux |
| 10 | `LaunchResult` sans 409 ; code 1 sans id (verrou) traduit en 503 muet | AC-3, tâche 2b (`launcher.ts`) | 409 dans le type, `Doublon <id>` lu par motif ancré ; 503 « file d'attente occupée… » sans stderr ; table complétée (4 avec et sans id, 1 sans id, ligne « En file » en code 0) |
| 11 | Worker gardé vivant par un enfant qui ne meurt pas | Faits, AC-5, tâche 1b (`__worker`) | `process.exit(0)` après `runWorker` ; test |
| 12 | Tâches 1 et 2 trop larges pour un implémenteur unique | Tâches (découpage), `files_modified` | 1 → 1a (pur et verrou) + 1b (intégration) ; 2 → 2a (worker, process, CLI) + 2b (serveur) ; ordre 1a → 1b → 2a → 2b → 3, sans parallélisme |
| 13 | Écrivains de fichiers non listés ; aucune preuve de leur respect | Limites, vérification | Liste des écrivains par fichier dans DO NOT CHANGE ; relecture du grep des écritures contre cette liste, au SUMMARY ; preuve sur le serveur de la tâche avec une action script sans effet de bord |

### Différés (sans risque)

| # | Constat | Raison du report |
|---|---------|------------------|
| 1 | Battement de cœur des workers pour détecter vite un pid réutilisé | Après l'audit, le pire cas est borné (`QUEUE_MAX_WAIT + 2 min`) et demande un crash de worker en file suivi d'une réattribution de son pid ; un battement ajoute des écritures et un nouveau fichier par run |
| 2 | Action dont le `timeout` dépasse ~46 h : ses runs sortent de la fenêtre de balayage de 48 h et ne sont plus comptés | Aucune action déclarée au-delà d'1 h ; un plafond de `timeout` dans `load.ts` (hors fichiers du plan) ferme le cas, à faire au prochain plan qui touche le registre |
| 3 | Verrou propre à un compte Windows : une tâche planifiée qui tournerait sous un autre compte (SYSTEM) aurait un autre verrou | Les tâches de M5 tournent sous le compte d'Arnaud (`\AgenticOS\serveur` déjà) ; à vérifier à l'installation des routines |
| 4 | Tri de l'historique et de la boîte sur `startedAt ?? createdAt` : un run en file remonte quand il démarre | Visible seulement pendant l'attente, l'historique trie bien « par début » ; changer la clé toucherait `search.ts`, hors fichiers |
| 5 | Code 4 d'une routine planifiée (affichage 0x4, script d'installation des routines) | Aucune routine ne passe par `agenticos run` avant M5 ; ADR-0011 fixe déjà le contrat |
| 6 | Écritures atomiques synchrones (`sleepSync`) qui retardent le Stop de quelques secondes sous OneDrive | Accepté au grilling ; issue de 02-01 déjà ouverte (variante asynchrone) |
| 7 | Process hors de l'arbre du runner qui survivent au Stop | Accepté et consigné par ADR-0011 |
| 8 | Entrées du journal AgentPO hors limite et hors doublon | ADR-0011, jusqu'au retrait du journal en M5 |
| 9 | Bornes en heure murale : une nuit de veille fait expirer les runs en file et peut couper un run actif | Le résultat est visible (TIMEOUT, ECHEC) et cohérent grâce à la garde du must-have 6 ; usage d'un poste de bureau |
| 10 | Priorité ou limite par runner (une lecture `brief-etat` derrière trois agents) | Différé au grilling ; la carte affiche « En file », jamais une valeur fausse |

## 5. Préparation audit et conformité

- **Preuves.** La limite se prouve en cours de route et pas seulement après coup : AC-2 relève toutes les 50 ms qu'un seul run est actif, et l'exclusion mutuelle du verrou est prouvée par huit process réels. Le cassage du verrou, le Stop avant spawn et le minuteur après `exit` passent par des crochets injectés, donc ils sont exercés à chaque passe plutôt qu'au hasard d'un ordonnancement.
- **Échecs silencieux.** Une lecture ratée de `runs/` n'est plus un « run absent ». Un verrou volé est recréé et consigné. Un timeout reste un timeout. Un Stop dont le fichier est illisible reste un Stop. Le CLI qui n'obtient pas le verrou le dit sur stderr, et le serveur rend un 503 explicite.
- **Reconstruction après incident.** `meta.json` porte `host`, `queuedAt`, `startedAt` et la durée réelle du runner ; `stop.request` dit qui et quand ; le transcript note un kill raté (code de taskkill), un arrêt trop tard et la clôture d'un run par un lecteur. Le temps en file se lit `startedAt − queuedAt`.
- **Responsabilité des écritures.** Chaque fichier de `runs/` et le verrou ont un écrivain nommé dans les limites, vérifié par grep à l'APPLY. La seule extension d'ADR-0010 (règle du délai) est désormais à sens unique : le premier statut final gagne.
- **Ce qui échouerait encore à un audit réel.** La fenêtre de libération du verrou (relecture du jeton puis suppression, non atomique) et la recréation d'un verrou volé quand un troisième concurrent l'a précédé : microsecondes, trois process requis, consigné sur stderr. Je l'accepte pour un utilisateur unique ; je ne l'accepterais pas pour un verrou multi-utilisateur.

## 6. Barre de release finale

- **Avant de livrer :** AC-1 à AC-6 vertes, y compris les ajouts. Exclusion mutuelle du verrou prouvée à 8 × 50. AC-2 verte par observation, deux passes de `npm test` dont une sous charge. Aucun process de test ni dossier de verrou laissé. Grep des écrivains relu et consigné. Stop vérifié par pid mort. Tâche serveur redémarrée, `/api/health` sans erreur, preuve du 409 et du Stop sur le serveur de la tâche.
- **Risques restants :** les différés ci-dessus et la fenêtre résiduelle du verrou. Le plus sensible est le n° 1 : un worker en file qui meurt et dont le pid est réattribué bloque la file jusqu'à 2 h 02.
- **Signature :** oui, avec les upgrades appliqués.

---

**Résumé :** 11 must-have et 13 fortement recommandés appliqués ; 10 points différés.
**Statut du plan :** mis à jour et prêt pour APPLY

---
*Audit réalisé par le workflow PAUL Enterprise Audit*
*Version du gabarit d'audit : 1.0*
