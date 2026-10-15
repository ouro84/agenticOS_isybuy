# Grilling — architecture de M1 « Voir »

Séance du 15 octobre 2026, menée en autonomie. Interrogateur : subagent Opus en effort élevé (rapport complet conservé ci-dessous en résumé). Répondant : la session elle-même. Cinq sujets : état du brief (A), index et OneDrive (B), dépendances (C), journal AgentPO (D), découpage en plans (E).

## Faits relevés par l'interrogateur sur disque

1. Les fichiers de `runs/` sont des fichiers cloud OneDrive non épinglés : ils peuvent être déshydratés.
2. `Update-Graph.ps1` écrit lui-même dans `_execution.log`, même lancé par AgenticOS : le run du 13 octobre y figure deux fois (`DEBUT` puis `OK`).
3. Les noms du journal (`hygiene`, `reporting`, `sprint`, `graphe`) ne sont pas les ids des actions.
4. Le journal commence par un BOM, mêle des lignes avec étape à la place de la durée, des `DEBUT` sans fin, des heures locales sans fuseau.
5. Le run du 13 octobre n'a ni `transcript.jsonl` ni `permissionDenials` ni `outputs` : le schéma de `meta.json` a dérivé sans version.
6. La « synchro Dodojo » est un déclencheur claude.ai, pas une tâche locale : aucun pont fichier n'existe pour le brief.

## Sujet A — État du brief matinal (R17)

**Questions dures.** Réinterpréter le critère de sortie sans amender le PRD ? Une carte « prochain brief lun 6h52 » rassure à tort si le brief du matin a échoué. D'où viennent l'URL et les horaires (savoir métier dans le front, ADR-0001) ? Pourquoi repousser un spike de 15 minutes qui tranche l'hypothèse (`claude -p` a-t-il `ArtifactData` ?). L'option « pont par run » importe le schéma `meta/state` dans l'OS et `--allowedTools ArtifactData` ouvre aussi l'écriture.

**Réponse et décision.**
- Spike lancé pendant la séance : `claude -p --model haiku --allowedTools ArtifactData` avec une consigne de lecture seule de `meta/state`. Résultat consigné dans `02-01-SUMMARY.md` (section « Spike brief »).
- Quel que soit le résultat, la carte du brief se construit uniquement depuis l'action `cloud-trigger` du manifeste : nouveaux champs optionnels `url` et `schedule` (texte libre affiché tel quel) sur toute action. Aucune constante dans le code. Le libellé dit « non surveillé par AgenticOS » tant que l'état n'est pas lu.
- Si le spike réussit : action `brief-etat` (runner `claude`, modèle haiku) déclarée dans un manifeste fournisseur `providers/brief-matinal/actions.yaml` côté AgenticOS, dont la consigne traduit `meta/state` en ligne `STATUT:` standard. L'état du brief devient un run ordinaire. Mise en place prévue en 02-04, lancement par le Planificateur à 7h15 lun/mer/ven (M5).
- Si le spike échoue : option carte seule, et R17 / critère M1 / ADR-0003 amendés noir sur blanc (ADR-0010, section brief).
- Le critère de sortie M1 se lit : « le dernier brief est accessible en un clic depuis le dashboard, et son état est affiché si l'OS sait le lire ».

## Sujet B — Index mémoire, OneDrive, concurrence, SSE

**Questions dures.** Après un redémarrage du PC, un pid réattribué fait répondre `isAlive` vrai et un run reste `EN_COURS` à vie. Lire-modifier-écrire sans version sur `meta.json` : course déjà présente entre `launch.ts` (écrit `pid`) et `worker.ts` (écrit `pid` et `startedAt`) ; `readAt` écrit par le serveur ajoute un deuxième écrivain, et M2 (ARRETE), M3, M5 (notifié) en ajouteront d'autres. OneDrive ou Defender qui tient `meta.json` plus de 500 ms transforme un run OK en `ECHEC — worker disparu`. `fs.watch` déborde (`filename === null`), plante si le dossier se déshydrate. Rescan complet toutes les 60 s = réhydratations. SSE : offsets d'octets, lignes coupées, `EventSource` qui se reconnecte, limite de 6 connexions par origine, volume des `tool_result`.

**Réponse et décision.**
- Orphelins : `markOrphan` (dans `src/runs/store.ts`, partagé par CLI et serveur) considère mort tout run dont `startedAt` ou `createdAt` est antérieur au démarrage du système (`Date.now() - os.uptime() * 1000`, avec 5 s de marge).
- Course M0 : le lanceur n'écrit plus `pid` ; seul le worker écrit son pid et `startedAt`. Le délai de grâce de 60 s (ADR-0009) couvre un worker jamais démarré.
- **Un seul écrivain par fichier** (ADR-0010) : `meta.json` appartient au worker (et au marqueur d'orphelins quand le worker est mort). Le serveur écrit ses marques dans `runs/<id>/marks.json` (`{ readAt }`, puis `notifiedAt` en M5). M2 : `stop.request` lu par le worker, qui écrit lui-même `ARRETE`. ADR-0003 (« l'état lu est un champ de `meta.json` ») est précisée par ADR-0010.
- Écriture finale : `writeJsonAtomic` passe à 20 tentatives espacées de 250 ms sur `EPERM`/`EBUSY`/`EACCES` (5 s au total) ; une erreur de lecture passagère ne retire jamais un run de l'index (dernière valeur gardée).
- Détection des changements : `fs.watch(runs, { recursive: true })` comme accélérateur seulement, réarmé sur erreur, `filename` nul → rescan ; balayage toutes les 2 s des runs `EN_COURS` (stat de `meta.json` et `transcript.jsonl`) ; rescan complet toutes les 60 s par `stat` des dossiers et de `meta.json` (mtime, taille), relecture seulement de ce qui a changé. Les `meta.json.<pid>.tmp` et copies de conflit OneDrive sont ignorés. `schemaVersion: 1` ajouté à `meta.json` ; les champs absents sont tolérés.
- `report.md` relu seulement après `meta.json` final, invalidé sur mtime ou taille.
- Recherche : index des `report.md` chargé en tâche de fond après l'index des métadonnées, recherche `includes` sans casse ni accents, couvrant les rapports hérités.
- SSE : **un seul flux** `/api/events` par onglet, avec `epoch` serveur (le client refait un GET complet si l'époque change) ; il porte les événements d'index et les étapes des runs `EN_COURS`, projetées côté serveur (outil, entrée abrégée, texte) à partir du transcript lu par offset d'octets, sans dernière ligne incomplète ni caractère multioctet coupé. Un événement `end` ferme le suivi d'un run.

## Sujet C — Dépendances

**Questions dures.** `marked` ne nettoie pas le HTML : un CR nourri de Jira ou de mails peut injecter un `<img onerror>` qui, en M3, appellerait « Autoriser et continuer ». Liens `file://` bloqués depuis `http://`. Qui construit `dist/` sur la machine ? `node_modules` dans OneDrive (déshydratation de `hono`). DNS rebinding sur `/api/runs`.

**Réponse et décision.**
- Rendu markdown par `react-markdown` + `remark-gfm`, sans `rehype-raw` : HTML brut jamais rendu. Dépendances front justifiées par ADR-0007 (« une dizaine de dépendances front ») ; cette séance justifie l'ajout de `react-markdown` et `remark-gfm`.
- Serveur : `hono`, `@hono/node-server`, `yaml` seulement.
- Middleware Hono : refus de toute requête dont `Host` n'est pas `127.0.0.1:<port>` ou `localhost:<port>` (403) ; les requêtes non `GET` exigent l'en-tête `X-AgenticOS: 1` (préparation M2) et un `Origin` local ou absent.
- Fichiers produits : route `GET /api/runs/:id/outputs/:n` limitée aux chemins listés dans `meta.outputs` ; le CR reste avec ses liens `file://` (lisible hors dashboard).
- `agenticos serve` refuse de démarrer sans `dist/index.html` et signale un build plus ancien que `web/src` ; le script d'installation de la tâche planifiée construit le front et épingle le dossier AgenticOS (`attrib +P /S /D`).
- Proxy Vite vers `127.0.0.1`, jamais `localhost`.

## Sujet D — Journal AgentPO

**Questions dures.** Un « parseur générique » tiré d'un seul exemple est une fausse neutralité. Qui possède le mapping `hygiene → audit-hygiene` et la normalisation (`PANNE-MOTCLE`, `A-COMPLETER`, `DEBUT` orphelin) ? Doublons avec les runs AgenticOS tant qu'`Update-Graph.ps1` écrit. 22 entrées non lues au premier lancement. Chemins absolus lus depuis le journal.

**Réponse et décision.**
- Adaptateur explicitement AgentPO : `src/providers/agentpo-journal.ts`, marqué « transition, retiré en M5 ».
- Configuration en données, pas en code : bloc `legacy_journal` au niveau manifeste. Il devrait vivre dans le manifeste AgentPO, mais AgentPO est en lecture seule cette session : il vit dans `actions.yaml` racine d'AgenticOS, et une proposition prête à appliquer côté AgentPO est rangée dans `.paul/phases/02-voir/02-proposition-agentpo-legacy-journal.md`. Contenu : `file`, `format: agentpo-execution-log`, `actions: { hygiene: audit-hygiene, … }`, `statuses: { PANNE-MOTCLE: PANNE, A-COMPLETER: PARTIEL, ECHEC: ECHEC, INCONNU: INCONNU }`.
- Normalisation : `DEBUT` apparié à la fin suivante de la même routine ; un `DEBUT` sans fin et suivi d'un autre `DEBUT` ou plus vieux que 24 h → `ECHEC — pas de fin dans le journal` ; `DEBUT` récent sans fin → `EN_COURS` (lecture seule).
- Dédoublonnage : une entrée héritée dont l'intervalle `[DEBUT ou at − durée, at]` chevauche un run AgenticOS de l'action correspondante est masquée.
- Rapports : seuls les chemins sous `journal/routines/` du dossier du journal sont lus. Ligne sans `\n` final ignorée.
- Boîte CR : les entrées héritées antérieures au premier démarrage du serveur (`state/server.json`, `firstStartedAt`) sont considérées lues ; les suivantes sont non lues jusqu'à marquage. Clé stable `at|routine|statut` ; marques dans `state/legacy-marks.json` côté AgenticOS.

## Sujet E — Découpage

**Questions dures.** Le critère de sortie repose sur le journal hérité (16 entrées contre 2 runs) : pourquoi l'adaptateur en deuxième plan ? Un premier plan en couches ne livre rien d'utilisable. SSE est la partie la plus risquée. La tâche planifiée cache des pièges (PT72H, batterie, job object qui tue les workers détachés). M4 n'est possible que si M1 pose les jetons CSS, Radix non stylé, des URL profondes et un port fixe.

**Réponse et décision.** Tranches verticales :
1. **02-01** : `agenticos serve` (port fixe 4680, garde `Host`), index par `stat` + orphelins au boot + un seul écrivain, adaptateur journal AgentPO avec dédoublonnage, API, dashboard React sobre sur jetons CSS avec historique et détail de CR (URL profondes `/runs/:id`).
2. **02-02** : boîte CR, marques de lecture, recherche et filtres.
3. **02-03** : run en direct (flux SSE unique, offsets, projection en étapes).
4. **02-04** : brief (résultat du spike), tâche planifiée définitive (limite d'exécution infinie, batterie autorisée, déclencheur de garde) avec test de survie des workers détachés, essai d'endurance OneDrive, critère de sortie.

Le skill impeccable intervient en 02-01 pour les jetons et la grille, et à chaque écran ; la passe complète reste en M4.

## Risques résiduels acceptés

- Déshydratation OneDrive : épinglage `+P` par le script d'installation, qu'une politique peut défaire.
- Verrous OneDrive/Defender plus longs que 5 s sur l'écriture finale : à mesurer en 02-04.
- Job object du Planificateur qui tuerait les workers : testé en 02-04 ; si vrai, nouvelle ADR (lancement du serveur hors job, ou `CREATE_BREAKAWAY_FROM_JOB` via un relais).
- Heure locale sans fuseau dans le journal : sans gravité tant que les routines ne tournent pas entre 2 h et 3 h.
- Rétention des transcripts (R16) toujours sans propriétaire : M5.
