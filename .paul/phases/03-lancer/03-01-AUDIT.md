# Enterprise Plan Audit Report

**Plan :** .paul/phases/03-lancer/03-01-PLAN.md
**Audité le :** 2026-10-15
**Verdict :** conditionnellement acceptable ; prêt pour APPLY une fois les upgrades appliqués

---

## 1. Verdict exécutif

Conditionnellement acceptable. Le choix d'architecture est le bon : le serveur lance le CLI, `--detach`, aucun shell, ADR-0002 respectée. Le plan, lui, ouvrait la première route d'écriture qui fait exécuter quelque chose, et il la décrivait trop vite. Je ne l'aurais pas signé en l'état, pour cinq raisons :

1. **Les flags du CLI étaient atteignables depuis le corps de la requête.** `PARAM_NAME_PATTERN` accepte `registry` et `detach`, et `parseRunArgs` consomme ces deux noms lui-même. Un corps `{"params":{"registry":"C:\\…\\autre.yaml"}}` devenait `--registry=…`. Seul l'ordre des arguments (le `--registry` du serveur placé en dernier) empêchait de charger un autre registre, et le plan ne disait pas que cet ordre était une exigence. La validation prévue (« noms conformes au motif ») laissait aussi passer `__proto__` et `constructor`, et un `actionId` comme `--registry=x` partait au CLI au lieu d'être refusé en 404.
2. **La traduction des codes ne couvrait pas les sorties réelles.** Avec `--detach`, le CLI sort aussi en 1 après avoir affiché un id (worker non démarré, run créé en ECHEC). Il sort en 1 sans id sur une exception non gérée, avec la pile sur stderr. Le plan ne prévoyait que 0, 2 et l'erreur de spawn. Son test « CLI absent → 503 » n'aurait pas exercé l'événement `error` : `node` démarre, ne trouve pas le script et sort en 1. Le 404 tiré du texte « Action inconnue » de stderr était fragile, et le message 400 « repris tel quel » embarquait tout le texte d'aide.
3. **Le run lancé pouvait être introuvable juste après le 202.** Le client navigue vers `/runs/<id>` dès la réponse, mais l'index ne voit le dossier qu'au watcher ou au tick de 2 s. `GET /api/runs/<id>` aurait répondu 404, et le hub ignore un `watch` sur un id inconnu (report de 02-03, « ~150 ms », à revoir précisément en M2).
4. **Le contrôle de doublon était contournable.** Deux POST rapprochés passent le contrôle avant que l'index ne voie le premier run, et une Entrée répétée dans la palette ou deux onglets suffisent à les produire. La comparaison « clé par clé » des paramètres bruts du corps avec `meta.params` (défauts appliqués, chemins rendus absolus) ratait un vrai doublon dès qu'un défaut était omis ou un chemin relatif. Le plan présentait aussi ce contrôle comme l'anti-doublon, alors qu'ADR-0002 le confie au CLI, « pas le serveur ».
5. **La palette ne tenait pas R27.** Elle filtrait les 50 runs les plus récents côté client, si bien qu'un CR plus ancien ne s'ouvrait plus, alors que R27 dit « n'importe quel CR ». Le filtre de cmdk ne gère pas les accents. Radix émet un `console.error` sans `DialogTitle`, ce qui contredit « console sans erreur ». Le plan disait les versions fixées par ADR-0007, qui n'en fixe aucune. Et `cmdk` 1.1.1 résout `@radix-ui/react-dialog ^1.1.6` vers une 1.3.x publiée il y a 3 jours, ce qui donne deux copies de Radix si une autre version est ajoutée en direct.

S'y ajoutent des défauts de plan sans subtilité. `serve.ts` et `index.ts` manquaient à `files_modified`, alors que le lanceur et `registryFile` doivent atteindre `createApp`, et `guard.ts` y figurait alors que les limites l'interdisent. Le JSON invalide tombait dans l'`onError` 500. Aucune borne de taille n'existait, ni sur le corps ni sur la ligne de commande Windows (32 767 caractères), ce qui compte pour un paramètre `text`. L'aide du type `path` (« relatif au serveur ») était fausse : la base est la racine d'AgenticOS, `cwd` du CLI.

## 2. Ce qui est solide

- **Un seul chemin d'exécution.** Le serveur lance `node src/cli.ts run … --detach` et n'importe ni runner ni worker. Le run porte le même `meta.json` et le même CR qu'un run planifié. La survie d'un worker de CLI à l'arrêt de la tâche est prouvée (02-04).
- **Aucun shell.** `spawn` avec un tableau d'arguments, `process.execPath` en absolu (pas de PATH), `windowsHide`. J'ai vérifié que libuv cite correctement chaque argument et que `parseRunArgs` découpe `--nom=valeur` au premier `=` avec le drapeau `s`. Une valeur qui contient `=`, des sauts de ligne ou qui commence par `-` arrive donc intacte.
- **La garde CSRF suffit.** L'en-tête `X-AgenticOS: 1` impose un preflight cross-origin, et le serveur n'envoie aucun CORS, donc ce preflight n'est jamais accordé. `Host` et `Origin` sont contrôlés (DNS rebinding, `Origin: null` refusé), l'écoute est limitée à `127.0.0.1`. Un process local du même utilisateur peut déjà lancer le CLI lui-même : la garde ne protège pas contre lui, et elle n'a pas à le faire. L'exigence d'un `Content-Type: application/json`, ajoutée par l'audit, complète la défense sans la remplacer.
- **Le côté PowerShell est plus sain que l'issue reportée ne le dit.** J'ai testé l'amorce du runner script sous PowerShell 5.1 : un tableau désérialisé de `AGENTICOS_SCRIPT_ARGS` puis splatté par `@agenticosArgs` passe `-s`, `-a` et `-a:` comme valeurs positionnelles, jamais comme noms de paramètres. L'issue de 01-02 semble décrire une forme antérieure. Le plan la ferme maintenant avec un test.
- **`GET /api/actions` se limite à une liste blanche.** Le formulaire n'a besoin que de `params` (nom, type, requis, défaut), et aucun chemin ni aucune consigne ne part au client.
- **Les limites du plan sont nettes.** Stop, la file et Rejouer restent hors périmètre, `src/runners/**` et `worker.ts` aussi.

## 3. Failles et risques latents

1. **Injection par les noms.** Les noms réservés du CLI (`registry`, `detach`) et les clés de prototype passaient le motif. L'ordre des flags n'était pas une exigence écrite. L'`actionId` n'était pas résolu côté serveur avant le spawn. Un nom déclaré `registry` ou `detach` dans un manifeste ne peut pas non plus être transmis par le CLI : c'est une limite du CLI, que le serveur refuse désormais explicitement.
2. **Validation du corps.** Les points manquants : `Content-Type`, taille du corps, JSON invalide (500), valeurs non chaînes, NUL (spawn lève `ERR_INVALID_ARG_VALUE` de façon synchrone), chaînes UTF-16 mal formées (une valeur qui ne ferait pas l'aller-retour à l'identique), et ligne de commande au-delà de 32 767 caractères (l'erreur `E2BIG`/`ENAMETOOLONG` serait sortie en 503 trompeur).
3. **Process CLI.** La décision devait-elle se prendre sur `exit` ou sur `close` ? `exit` peut arriver avant la fin de stdout. `close` attend tous les détenteurs du tube : Node retire l'héritage de ses stdio au démarrage, et le worker est lancé avec `stdio: 'ignore'`, donc `close` doit arriver vite, mais rien ne le mesurait. Le cas « délai dépassé après l'id lu » n'était pas traité, et les sorties n'étaient pas bornées.
4. **Codes de sortie.** Le 1 avec id (run en ECHEC à montrer, pas un 503 muet), le 1 sans id (pile à ne jamais renvoyer) et le 0 sans id n'avaient pas de réponse. Le 3 n'arrive pas avec `--detach`.
5. **Index et SSE.** Le délai du watcher crée un 404 à la navigation et un `watch` ignoré, d'où une méthode publique d'ingestion avant le 202. Si les dossiers de runs divergent (`AGENTICOS_RUNS_DIR` du serveur différent de celui du CLI), le run n'apparaît jamais : l'environnement doit être hérité exprès, et le défaut d'ingestion doit apparaître dans `health`.
6. **Doublon et course.** Pas de verrou en vol, et la comparaison se faisait sur des paramètres non résolus. Un run EN_COURS dont le worker est mort reste bloquant jusqu'au constat d'orphelin (60 s, ADR-0010) : c'est accepté, la réponse 409 porte le `runId`.
7. **Limite de débit.** Le bouton désactivé ne protège ni la palette, à cause de la répétition de touche, ni deux onglets. Un plafond de lancements en vol (429) borne une boucle cliente sans anticiper la limite de 3 runs de 03-02.
8. **Cloud-trigger.** Le plan répondait 405, mais 405 porte sur la méthode de la ressource (`/api/runs` accepte POST) et exige un en-tête `Allow`. 422 dit la vérité : la requête est bien formée, l'action ne se lance pas. Le CLI, lui, accepte une action cloud-trigger, crée un run et le passe en ECHEC (`worker.ts`) : le refus du serveur est le seul garde-fou du dashboard.
9. **Environnement hérité.** Le worker hérite de l'environnement du serveur à travers le CLI. `AGENTICOS_PARENT_PID` n'en est retiré que si `untilSignal` est déjà passé, ce qui est vrai en production mais reste une dépendance d'ordre. `AGENTICOS_RUNS_DIR` et `AGENTICOS_STATE_DIR` doivent au contraire être hérités. Le plan ne disait rien de ces trois variables.
10. **Testabilité.** Une variable `AGENTICOS_CLI` aurait donné au serveur un exécutable choisi par l'environnement, et elle ne testait pas le bon chemin d'erreur. Le registre fixture `serve` contient des actions `claude` : un test de lancement dessus appellerait le vrai `claude`, avec un coût. Les workers détachés des tests vivent encore pendant le `rmSync` du dossier temporaire.
11. **Palette.** Plusieurs manques : la recherche des CR limitée aux 50 plus récents, l'absence de recherche insensible aux accents, le `console.error` de Radix, l'absence de `preventDefault` sur Ctrl+K (le navigateur prend le raccourci), un focus perdu après navigation, aucun retour d'erreur après un lancement immédiat. Il y a aussi deux copies possibles de Radix, et une version de moins de 14 jours.
12. **Performances sur 1 000 runs.** Charger 50 runs coûte peu. En revanche, `/api/runs` réconcilie l'index de recherche à chaque appel (report de 02-02, un `stat` par rapport). Une recherche à chaque frappe sur 1 000 CR dans OneDrive reste à mesurer, et un anti-rebond s'impose.
13. **Ce que 03-02 exigera.** R8 dans le CLI (runs planifiés compris), et un moyen pour le CLI de dire « doublon » ou « en file » sans passer par le texte de stderr : un code ou une ligne structurée, ce qui demande de préciser ADR-0009. Le contrat 202 `{ id }` doit tenir pour un run mis en file. Le pré-contrôle et le verrou du serveur deviennent alors un raccourci, et la traduction est centralisée dans `translateCliExit`, de sorte que 03-02 ne touche pas au spawn. Le Stop passera par `stop.request` (ADR-0010).

## 4. Upgrades appliqués au plan

### Must-Have (bloquants)

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Flags du CLI atteignables par les noms de paramètres ; `actionId` non résolu ; clés de prototype | Faits, AC-2, tâche 1 (validation points 3 et 4, arguments) | `actionId` résolu dans le registre du serveur (404 sans spawn, jamais déduit de stderr) ; seuls les noms déclarés, par `Map`/`Object.hasOwn` ; `registry`/`detach` refusés ; `--detach --registry` toujours après les paramètres |
| 2 | Corps non borné ni typé ; JSON invalide en 500 ; limite Windows ignorée | Output, AC-2, tâche 1 (validation points 1, 2, 5) | 415, `bodyLimit` 64 Ko (413), JSON invalide → 400, valeurs chaînes strictes, NUL et `isWellFormed`, ligne de commande ≤ 30 000 caractères (413) |
| 3 | Codes de sortie incomplets, 404 par texte, aide complète en 400, pile exposable | Faits, Output, AC-2, tâche 1 (table `translateCliExit`) | Table complète 0/0 sans id/1 avec id (500 + runId)/1 sans id/2/erreur de spawn/délai ; premier paragraphe de stderr, 1 Ko ; décision sur `close` bornée ; sorties bornées à 64 Ko |
| 4 | Rendu rapide de `--detach` jamais mesuré | Nouvelle AC-1b, tâche 1 (tests), vérification | POST sur `cinq` → 202 en < 3 s, run encore EN_COURS, puis OK |
| 5 | Run introuvable juste après le 202 ; `watch` SSE ignoré | AC-1, tâche 1 (visibilité), `files_modified` (`index.ts`) | `RunIndex.ingest(id)` avant le 202, attente bornée à 2 s, défaut signalé dans `health` ; `GET /api/runs/<id>` → 200 aussitôt |
| 6 | Doublon contournable par concurrence ; comparaison sur paramètres bruts | AC-3, tâche 1 (doublon) | Paramètres résolus par `resolveParams` (racine d'AgenticOS) ; verrou en vol par clé canonique jusqu'à l'ingestion ; test de deux POST simultanés |
| 7 | `files_modified` faux (`serve.ts`, `index.ts` absents, `guard.ts` présent) ; injection du lanceur non définie | Frontmatter, tâche 1 (`<files>`, arguments) | Liste corrigée ; `AppOptions.launch` avec `cliPath`/`nodePath` fournis par `serve.ts` ; `guard.ts` retiré (DO NOT CHANGE) |
| 8 | Palette limitée aux 50 derniers CR (R27) ; accents non gérés par cmdk | AC-5, tâche 3 (filtrage) | Recherche serveur `/api/runs?q=&limit=20` dès 2 caractères, anti-rebond et `AbortController` ; `shouldFilter={false}`, filtre des actions équivalent à `normalizeText` |
| 9 | Radix sans titre (`console.error`), versions attribuées à tort à ADR-0007, deux copies possibles, versions trop récentes | Faits, AC-5, tâche 3 (dépendances, dialogue), vérification | `cmdk@1.1.1` et `@radix-ui/react-dialog@1.1.23` exacts, `overrides` vers une seule copie, `npm ls` ; `Dialog.Title` masqué et description |

### Fortement recommandés

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Issue « arg commençant par `-` » présentée comme résolue par `--nom=valeur` | Faits, tâche 1 (tests), vérification | Fait corrigé avec la preuve PowerShell 5.1 de l'audit ; test `-Force` et `--detach` en valeur, issue fermée au SUMMARY |
| 2 | Valeur piégée trop étroite et placée potentiellement dans un `path` | AC-2, tâche 1 (tests) | Ajout de `"`, `\"`, `\` final, `%PATH%`, `^&|<>`, emoji, CRLF, tabulation ; placée dans `valeur` (text) ; vérifiée dans `meta.json` et dans le transcript |
| 3 | Paramètre requis vide accepté par le CLI ; défaut écrasé par une chaîne vide | AC-2, AC-4, tâche 1 (`params.ts`), tâche 2, `files_modified` | `resolveParams` refuse un requis vide (code 2) ; le formulaire omet les facultatifs vides |
| 4 | Cloud-trigger en 405 | Output, AC-3, tâche 1 (validation point 3) | 422, sans spawn |
| 5 | Pas de borne sur les lancements simultanés | Output, AC-3, tâche 1 (doublon) | Plafond de 4 lancements en vol → 429 |
| 6 | Environnement hérité implicite | Tâche 1 (arguments) | `AGENTICOS_PARENT_PID` retiré explicitement ; `AGENTICOS_RUNS_DIR`/`STATE_DIR` hérités exprès |
| 7 | `AGENTICOS_CLI` par l'environnement ; test 503 qui n'exerce pas `error` | Tâche 1 (arguments, tests) | Injection par options ; deux tests 503 distincts, aucune pile dans le corps |
| 8 | Traduction mêlée au spawn | Tâche 1 (traduction), limites | Fonction pure `translateCliExit` testée par table ; point d'extension de 03-02 |
| 9 | Pré-contrôle serveur présenté comme l'anti-doublon d'ADR-0002 | Faits, limites | Reformulé en pré-contrôle temporaire ; 03-02 porte R8 dans le CLI |
| 10 | Aide du type `path` fausse | Faits, AC-4, tâche 2 | « chemin absolu, ou relatif au dossier d'AgenticOS » |
| 11 | Formulaire et palette peu accessibles ; Ctrl+K capté par le navigateur ; focus perdu ; erreur de lancement immédiat invisible | AC-4, AC-5, tâches 2 et 3 | Labels, `aria-*`, `role="alert"`, focus sur l'erreur et sur le titre de l'écran atteint ; `preventDefault`, `isComposing`, `repeat` ; état « envoi » et erreur dans la palette |
| 12 | Tests non hermétiques (actions claude réelles possibles, workers vivants au nettoyage, curl sur le vrai `runs/`) | Tâche 1 (tests, `<verify>`), tâche 2 (`<verify>`) | Registre `test/fixtures/scripts/actions.yaml` seul, `AGENTICOS_RUNS_DIR` temporaire, attente du statut final avant `rmSync` |
| 13 | Survie prouvée pour un worker de CLI, pas pour un worker lancé par le serveur de la tâche ; coût de la recherche sur 1 000 runs inconnu | Vérification | Test de bout en bout avec `Stop-ScheduledTask` pendant un run ; mesure de `/api/runs?q=` sur 1 000 runs, cache par époque au-delà de 150 ms |
| 14 | Grep `shell: true` trop étroit | AC-2, `<verify>` T1, vérification | `shell:\s*true|execSync|spawnSync|exec\(` sur `src/server` |

### Différés (sans risque)

| # | Constat | Raison du report |
|---|---------|------------------|
| 1 | Limite de 3 runs (R7) absente entre 03-01 et 03-02 | Hors périmètre explicite, et c'est le plan suivant ; le plafond de 429 borne déjà les boucles ; utilisateur unique, coût visible dans chaque CR |
| 2 | Anti-doublon dans le CLI, valable aussi pour les runs planifiés ; code de sortie « doublon/file » à ajouter à ADR-0009 | ADR-0002 le place dans le CLI, et 03-02 le porte ; aucune régression : M1 n'avait aucun anti-doublon |
| 3 | Paramètres `text` de plus de ~30 000 caractères (passage par fichier ou stdin) | Demande un changement du contrat du CLI ; refusés proprement en 413 d'ici là ; `product-spec` (03-04) le rencontrera |
| 4 | Registre du serveur figé au démarrage, alors que le CLI relit le fichier : formulaire possiblement périmé | Rechargement à chaud en 03-04 ; le CLI fait foi et répond 400 |
| 5 | Run EN_COURS au worker mort, bloquant en 409 jusqu'au constat d'orphelin (60 s) | Conséquence d'ADR-0010 ; le 409 porte le `runId` |
| 6 | Le CLI accepte une action cloud-trigger et crée un run ECHEC | Seules les tâches planifiées l'atteignent, et aucune n'est configurée ainsi ; correction dans `cli.ts`, hors fichiers du plan |
| 7 | `meta.invocation` ne dit pas l'origine du run (dashboard, planifié, terminal) | `argv` et `cwd` suffisent à reconstruire ; utile pour R22 et M5 |
| 8 | Entrées héritées EN_COURS (journal AgentPO) ignorées par le pré-contrôle | Routines AgentPO hors AgenticOS, retrait du journal en M5 |
| 9 | Variables de session Claude Code (`CLAUDECODE`…) héritées quand le serveur de développement tourne dans une session Claude | Le serveur de la tâche n'en a pas ; à vérifier au premier run `claude` lancé depuis le serveur du volet de prévisualisation |

## 5. Préparation audit et conformité

- **Preuves.** Le plan prouve maintenant ce qu'il affirme. La valeur piégée est comparée à l'octet près dans `meta.json` et dans la sortie du script. Le rendu immédiat de `--detach` est chronométré. La survie d'un worker lancé par le serveur de la tâche est observée avec `Stop-ScheduledTask`. Une issue reportée est fermée sur une mesure, plus sur une hypothèse.
- **Échecs silencieux.** Chaque sortie du CLI a une réponse HTTP définie. Un run créé dont le worker n'a pas démarré se montre (500 + `runId`), et un run lancé mais absent de l'index s'inscrit dans `health`. Les piles et le stderr hors usage restent dans le journal du serveur.
- **Frontières.** Aucune donnée de la requête ne choisit le registre, le dossier des runs, un flag du CLI ni un exécutable. L'`actionId` et les noms passent par le registre du serveur, les valeurs ne traversent aucun shell, et la garde reste inchangée.
- **Reproductibilité.** Les tests ne lancent que des scripts fixtures dans un dossier temporaire, attendent la fin de leurs workers et n'appellent jamais `claude`.
- **Chaîne de dépendances.** Les versions sont exactes, Radix n'a qu'une copie, aucune version n'a moins de 14 jours et le lockfile est commité.

## 6. Barre de release finale

- **Avant de livrer :** AC-1 à AC-5 et AC-1b vertes. Valeur piégée intacte à deux endroits. Deux POST simultanés donnent 202 et 409. Les deux 503 sont testés sans pile dans le corps. Grep d'exécution vide. `npm ls` avec une seule version de Radix. Console vide sur le formulaire et la palette. Survie avec `Stop-ScheduledTask` et mesure de la recherche consignées au SUMMARY. Tâche serveur redémarrée.
- **Risques restants :** les différés ci-dessus. Le plus sensible est le n° 1 : jusqu'à 03-02, rien ne limite le nombre de runs `claude` simultanés lancés depuis le dashboard.
- **Signature :** oui, avec les upgrades appliqués.

---

**Résumé :** 9 must-have et 14 fortement recommandés appliqués ; 9 points différés.
**Statut du plan :** mis à jour et prêt pour APPLY

---
*Audit réalisé par le workflow PAUL Enterprise Audit*
*Version du gabarit d'audit : 1.0*
