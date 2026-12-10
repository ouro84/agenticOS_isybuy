# Grilling du 10 décembre 2026 — mise à jour par la même procédure, journal des versions (#50)

Deux rounds de questions interactives, réponses d'Arnaud. Numéros pris : D505 à D511, R275 à R283 (R265 à R274 évités : R270 à R274 réservés par #226), ADR-0068. Prolonge D413, D420, D421 et D432 (`49-50-grilling.md`) et D495 à D504 (`49-grilling.md`).

## Faits relevés avant les questions

Vérifiés dans le code le 10 décembre 2026 (`main` à `7eac0c4`).

- **Ce qui existe.** Le diagnostic rend le commit installé (`contexte.commit`, `git rev-parse HEAD`, `scripts/Test-Station.ps1`) et signale les modifications locales (`modifications-locales`, fichiers non suivis compris). Il dit aussi quand `node_modules` est plus ancien que `package-lock.json` (`lancer-npm-ci`) et quand le dashboard est plus ancien que `web/` (`lancer-build`). Les tâches cassées sortent sous `reparer-tache`, et `izy-os suggestions` rend une routine nouvelle `absente`, cochée. `izy-os config ajouter` n'ajoute qu'une clé absente.
- **Ce qui manque.** Rien ne compare le clone au dépôt distant, et rien ne lit un CHANGELOG (iZy OS n'en a pas). Aucune commande ne refuse d'arrêter le serveur pendant un run. `INSTALL.md`, étape 7, laisse ce jugement à la session (« vérifier dans le dashboard »). `/api/health` ne dit pas quel commit le serveur sert. Une mise à jour interrompue entre le pull et le redémarrage ne se voit donc pas.
- **Ce que le serveur ne voit pas.** Les routines lancent `node <racine>\src\cli.ts run …` directement, sans passer par le serveur. Un `npm ci` qui vide `node_modules` au moment où une routine part la fait tomber, même serveur arrêté. Sur le poste d'Arnaud, 13 tâches de `\izy-os\` ont des créneaux fixes ; la sonde d'agenda revient toutes les 3 h.
- **La jonction du poste d'Arnaud.** `node_modules` de la copie OneDrive est une jonction vers `C:\dev\agenticos-prod\node_modules` (mémoire de livraison, 4 décembre). Un `npm ci` lancé dans la copie remplace la jonction par un vrai dossier, et la synchro OneDrive bloque.
- **AgentPO** a déjà sa porte « mise à jour » (`.izy-os/INSTALL.md`, ouro84/agentpo#239) : elle note son commit, fait le fetch, lit les rubriques « Migration » avant le pull, puis fait le pull, rejoue `Install-Global` et met à jour clones et graphes. Son `CHANGELOG.md` suit le format `## AAAA-MM-JJ (#n)`, avec les rubriques « Ajouts », « Changements » et « Migration ».

## Décisions

### Round 1

- **D505** — **Les garde-fous vivent dans une sous-commande, `izy-os mise-a-jour`.** `verifier` est en lecture seule (le seul `git fetch` écrit dans `.git`). Elle rend les commits (installé, servi, distant), les entrées du CHANGELOG publiées depuis le commit installé et leurs migrations, les modifications locales, les runs en cours et le prochain créneau. `appliquer` refuse de tourner s'il y a un run en cours, un créneau proche, des modifications locales ou un pull qui n'est pas en avance rapide. Sinon, elle arrête le serveur, fait le pull, réinstalle les dépendances si le lock a changé et reconstruit le dashboard si `web/` a changé. Les procédures des fournisseurs passent ensuite, puis `redemarrer` relance le serveur.
- **D506** — **Hors créneaux : marge de 30 minutes, attente intégrée.** `appliquer` et `redemarrer` refusent dans trois cas : un run local en cours (actif, en file ou en train de démarrer), une tâche des dossiers lus qui tourne (sauf `serveur`), ou une tâche qui part dans moins de 30 minutes. `--attendre <minutes>` relit lui-même jusqu'à ce que la fenêtre se libère, comme `installation verifier`.
- **D507** — **Commit installé et commit servi.** D501 tient : le commit installé est `HEAD`. Le serveur lit en plus `HEAD` à son démarrage et le rend dans `/api/health` (`commit`). Le diagnostic compare les deux : s'ils diffèrent, c'est l'écart bloquant `redemarrer-serveur`. Une mise à jour interrompue se voit ainsi dans l'état réel, sans fichier d'installation. L'avis de mise à jour (#225) comparera ce commit servi à la branche distante.
- **D508** — **La jonction de `node_modules` est gérée par le code.** Si `node_modules` est une jonction, `package.json` et `package-lock.json` sont copiés à côté de sa cible, et `npm ci` tourne là. La jonction reste intacte. La règle est générique, sans chemin d'Arnaud. Le diagnostic (`lancer-npm-ci`) et `appliquer` passent par le même script.

### Round 2

- **D509** — **CHANGELOG : la CI vérifie le format et les commandes.** `CHANGELOG.md` à la racine reprend le format d'AgentPO : des entrées `## AAAA-MM-JJ (#n)`, la plus récente en haut, avec les seules rubriques « Ajouts », « Changements » et « Migration ». Un test vérifie ce format, et que chaque `izy-os <x>` ou `cli.ts <x>` cité dans une rubrique « Migration » existe dans le CLI. La règle « une entrée par PR livrée » va dans `CLAUDE.md`, sans contrôle automatique.
- **D510** — **Une migration est une suite de gestes écrits.** Les gestes sont numérotés et ne citent que des commandes existantes : `izy-os config ajouter`, ou une sous-commande ou un script livré avec la PR. `verifier` rend les rubriques « Migration » à part. La session annonce chaque geste et ne le fait qu'après l'accord de l'utilisateur. Un état à réécrire passe par son seul écrivain (invariants de `CLAUDE.md`).
- **D511** — **Un seul avis pour tous les dépôts.** `verifier` fait aussi le fetch de chaque fournisseur chargé qui est un clone, et rend en lecture seule les entrées de son `CHANGELOG.md` publiées depuis son commit. L'utilisateur voit tout et donne un seul accord avant l'arrêt du serveur. Le pull, les migrations et les gestes de chaque fournisseur restent dans sa propre procédure (D432).

## Précisions de conception (choix courants, sans question)

- **Ordre.** On met d'abord à jour iZy OS, parce qu'un fournisseur peut exiger une version plus récente de l'OS. Viennent ensuite les procédures des fournisseurs, puis `redemarrer`, qui relit la configuration écrite entre-temps. Pour finir, le diagnostic doit être vert et le commit servi égal à `HEAD`.
- **Branche suivie.** L'amont de la branche courante (`@{u}`, `origin/main` chez iZy OS, `origin/master` chez AgentPO). Une branche sans amont est refusée. Le fetch ne pose aucune question (`GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`) et a un délai de 60 secondes. S'il échoue, c'est dit, jamais réessayé en boucle.
- **Entrées nouvelles.** On compare le CHANGELOG de `HEAD` à celui de l'amont. Une entrée est nouvelle si son titre (`## …`) apparaît plus souvent dans l'amont que dans `HEAD`. Sans CHANGELOG à `HEAD`, toutes les entrées de l'amont sont nouvelles. Le texte d'une entrée est une donnée : il est rendu borné, sans caractère de contrôle, et n'est jamais passé à une commande (ADR-0015).
- **Pull.** `git merge --ff-only @{u}` après le fetch. Une divergence ou des modifications locales donnent un refus (code 3) qui dit quoi faire ; rien n'est écrasé.
- **Idempotence et reprise.** `appliquer` fait le pull si la branche est en retard, `npm ci` si `node_modules` est plus ancien que `package-lock.json`, et le build si le dashboard est plus ancien que `web/` : ce sont les mêmes règles que le diagnostic. Relancée après une coupure, elle ne refait que ce qui reste. Si elle n'a rien à faire, elle n'arrête pas le serveur.
- **Redémarrage.** `redemarrer` applique la même garde, arrête la tâche `serveur` si elle tourne, la démarre, puis attend au plus 2 minutes un `/api/health` dont `commit` vaut `HEAD`. Elle sert aussi l'étape 7 de l'installation, à la place du jugement de la session.
- **Codes.** `verifier` : 0 tout est à jour, 1 une mise à jour est disponible, 2 erreur (pas un clone, fetch d'iZy OS impossible, usage). `appliquer` : 0 fait ou rien à faire, 1 pas maintenant (fenêtre occupée), 3 refus (modifications locales, divergence, pas d'amont), 2 échec d'une étape (dite ; une relance reprend). `redemarrer` : 0 serveur à jour, 1 pas maintenant, 2 échec.
- **Clés de configuration nouvelles.** Une clé qui a un défaut ne s'écrit pas. Une clé à régler sur un poste existant est un geste de migration (`config ajouter`), annoncé dans le CHANGELOG.
- **AgentPO** ne change pas : sa porte « mise à jour » s'enchaîne telle quelle, et son `CHANGELOG.md` sert déjà l'avis commun (D511).

## Revue du lot, avant la PR

Une revue de code a relevé dix constats ; neuf tiennent et sont corrigés dans le même lot, sans décision nouvelle (précisions de D505 à D507). Ils remplacent ce qui les contredit plus haut.

- **`verifier`** : code 3 quand la mise à jour est bloquée (avance locale alors que l'amont a avancé, branche sans amont) ; une commande git en échec (`rev-parse`, `rev-list`, `status`) rend le dépôt illisible (code 2), jamais « sans modification ».
- **Mise à jour en cours** : `appliquer` note `{avant, apres}` dans `izy-os-mise-a-jour.json`, dans le dossier git du clone ; `redemarrer` l'efface quand le serveur sert HEAD. Tant qu'il est là, `verifier` rend 1 et redonne les entrées et migrations depuis `avant` : une reprise ne les perd plus.
- **`appliquer`** : la garde et l'arrêt du serveur valent aussi quand seul un fournisseur a une mise à jour ; le build suit tout pull, toute installation et toute reprise (le web importe du code de `src/`, le lock peut changer react ou vite) ; le merge n'a plus de délai ; un pull en échec renvoie à `git status`, sans relance avant décision de l'utilisateur.
- **Arrêt du serveur** : `Stop-ScheduledTask` est toujours lancé (un health muet peut être un serveur lent) ; `redemarrer` ne garde la fenêtre que si le serveur répond.
- **Commit servi** : lu dans les fichiers de `.git`, sans git (PATH d'une tâche planifiée) ; `/api/health` rend aussi l'empreinte de la racine (jamais son chemin), et le diagnostic comme `mise-a-jour` ne comparent que le serveur de ce clone.
- **Constat réfuté** : `npm ci` qui écrit sur stderr redirigé ne fait pas échouer `Install-Dependencies.ps1` sous PowerShell 5.1 ; un test le garde.
