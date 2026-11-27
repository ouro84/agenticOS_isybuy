# ADR-0017 — Toast Windows de fin de run, émis par le worker, données par l'environnement

Statut : Acceptée · 17 novembre 2026 · amendée par ADR-0027 (toast d’un run orphelin, émis par le serveur)

Précise ADR-0002 et ADR-0015 sans les remplacer. Réalise l'exigence R25 du PRD.

## Contexte

R25 demande qu'un run hors `OK` produise une notification Windows cliquable vers son CR. Le dashboard a déjà ses toasts (ADR-0016), mais ils vivent dans la page : un run planifié de nuit, ou lancé puis oublié, n'a aucun témoin si l'onglet est fermé. Le chemin d'exécution est unique (ADR-0002) : manuel ou planifié, tout run est porté par un worker détaché, y compris quand le serveur est éteint.

Le libellé d'une action, la cause d'un run et son identifiant viennent de fichiers modifiables (manifeste, `meta.json`, compte rendu d'un agent). ADR-0015 interdit qu'un tel texte entre dans une ligne de commande.

## Décision

- **L'émetteur est le worker** (`runWorker`, `src/runs/toast.ts`), une fois le run final écrit, quel que soit le chemin de sortie. `agenticos run`, `agenticos continue` et le lancement par le serveur passent tous par lui. Le serveur n'émet rien. Un run déjà final au démarrage du worker (orphelin marqué par un lecteur) n'est pas notifié : le worker ne l'a pas terminé.
- **Quand** : statut final différent de `OK` et de `ARRETE`. Un arrêt est toujours demandé par Arnaud (bouton « Arrêter » ou `agenticos stop`) : la notification ne lui apprendrait rien. C'est un écart assumé avec la lettre de R25 (« tout run hors `OK` »). Aucun autre filtre sur l'origine.
- **Comment** : `scripts/Show-Toast.ps1` (Windows PowerShell 5.1, `Windows.UI.Notifications`, aucun module ni dépendance npm), lancé détaché par un `-File` en chemin absolu calculé depuis le dépôt. Activation par protocole : le clic ouvre `http://127.0.0.1:<port>/runs/<id>`, la route de détail du dashboard. Le port est celui du serveur par défaut (4680, constante partagée dans `src/paths.ts`).
- **Rien de non fiable dans une ligne de commande** : la ligne de commande est constante. Identifiant, statut, libellé, cause et port passent par des variables `AGENTICOS_TOAST_*`. Le côté TypeScript borne le texte (80 et 200 caractères), retire les caractères de contrôle et masque les secrets reconnaissables. Le script revalide tout : identifiant par motif strict (`\z` en fin de motif), statut dans la liste connue, texte tronqué à nouveau, XML échappé. Il reste en ASCII (un `.ps1` sans BOM est lu en ANSI).
- **Un toast ne casse jamais un run** : process détaché, aucune attente, erreur de lancement avalée. Le lancement est tracé dans le transcript (« toast Windows lancé » ou « en échec ») ; la sortie d'erreur du script va dans `runs/<id>/toast.log`. Le statut du run n'est jamais modifié.
- **Aucun toast réel pendant les tests** : `AGENTICOS_NO_TOAST=1` coupe toujours ; `AGENTICOS_CLAUDE` (faux claude) ou `AGENTICOS_RUNS_DIR` (dossier de test) coupent automatiquement ; `AGENTICOS_TOAST_FORCE=1` lève la coupure automatique, pour la vérification manuelle. La décision (`planToast`) est une fonction pure, le lanceur est injectable.

## Conséquences

- Le toast s'affiche sous l'identité « Windows PowerShell » (AUMID de PowerShell) : AgenticOS n'a pas de raccourci enregistré. Une identité propre demanderait un raccourci dans le menu Démarrer, donc une installation ; écarté pour l'instant.
- Si le serveur écoute sur un autre port que 4680, le lien du toast pointe encore sur 4680. Le port ne vit que dans l'option `serve --port` ; le rendre durable serait une autre décision.
- Un run dont le worker meurt sans état final (orphelin) n'a pas de toast : personne n'est là pour l'émettre. Le dashboard le montre à la relecture.
- Un test automatique ne peut pas prouver l'affichage ni le clic. Le script se teste en `-DryRun` (XML et validation) ; l'affichage réel et le clic restent une vérification d'Arnaud.
- Le Mode concentration de Windows ou des notifications coupées pour « Windows PowerShell » masquent le toast ; `toast.log` ne le voit pas, `Show()` réussit quand même.
- **Correction du 27 novembre 2026** : le lancement « détaché » ne tournait jamais en production. Sous la tâche planifiée (`conhost.exe --headless`), un `powershell.exe` lancé avec `detached: true` sort avec le code 0 sans exécuter le script, alors que le transcript annonçait « toast Windows lancé » (`toast.log` reste vide dans les deux cas). `launchToast` (`src/runs/toast.ts`) le lance désormais sans `detached`. Node range alors l'enfant dans un objet job que Windows ferme avec le worker, et `cli.ts` sort aussitôt après `runWorker` : le worker attend donc la fin du toast par `awaitToasts` (15 s au plus, boucle d'événements gardée vivante : ni l'enfant ni le minuteur en `unref`). Le toast n'allonge un run que d'environ une seconde, après son état final. Preuve par une tâche planifiée ponctuelle qui rejoue serveur, worker détaché et toast, avec un script-témoin. Voir aussi ADR-0033 D130.
