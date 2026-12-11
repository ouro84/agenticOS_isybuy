# Preuve sur poste vierge : Windows Sandbox, puis Laurent (#227)

Session du 10 décembre 2026. Grilling du 9 décembre : `49-50-grilling.md` (D404, D408, D423, D426).

## Prérequis vérifiés sur le poste d'Arnaud (10 décembre)

- Windows 11 Professionnel 26H2 (build 26300), 16 Go de RAM, 10 cœurs, 134 Go libres sur `C:`, hyperviseur présent (`vmcompute` actif, VBS en marche).
- Windows Sandbox **non activée** : ni `WindowsSandbox.exe`, ni service `CmService`. La lecture de la fonctionnalité demande l'élévation. Activation : `Enable-WindowsOptionalFeature -FeatureName "Containers-DisposableClientVM" -All -Online` en administrateur, puis redémarrage (geste d'Arnaud).
- Dans la Sandbox (Microsoft Learn, lu le 10 décembre) : réseau actif par défaut ; compte `WDAGUtilityAccount`, administrateur ; mémoire plafonnée à 4 Go sans `MemoryInMB` ; dossiers mappés avant le `LogonCommand`, en écriture par défaut ; **winget absent**, avec un amorçage officiel par PSGallery (`Microsoft.WinGet.Client`, `Repair-WinGetPackageManager -AllUsers`) ; sous 24H2, plus d'applications du Store intégrées.

## Décisions

- **D540** — **Activation par Arnaud, tout de suite.** Il lance la commande en administrateur et redémarre.
- **D541** — **winget amorcé à l'ouverture.** Le `.wsb` lance le bloc officiel de Microsoft. Un Windows 11 normal, comme celui de Laurent, a winget : l'amorçage rapproche la Sandbox du vrai poste et ne fausse pas la preuve.
- **D542** — **App desktop, onglet Code.** Le prompt se colle dans l'app desktop installée dans la Sandbox : c'est le parcours probable de Laurent, avec le piège MSIX (`AppData` virtualisé, gestes en terminal).
- **D543** — **Comptes d'Arnaud.** claude.ai, GitHub, Bitbucket, Microsoft 365 : les connexions et les secrets sont des gestes d'Arnaud dans la Sandbox. Les runs consomment son quota. Les faits propres à un second compte (ids de connecteurs, skills de l'organisation) restent à prouver chez Laurent.
- **D544** — **Graphes comme Laurent.** Arnaud se connecte à OneDrive dans la Sandbox et synchronise la bibliothèque SharePoint des graphes quand la procédure le demande.
- **D545** — **Action légère : `synchro-graphes`.** Secrets posés : jeton Jira (`read:jira-work`) et flux Malibou ; pas de compte testci.
- **D546** — **Routines cochées par défaut**, chacune lancée une fois à la main par `installation verifier` (la Sandbox ne se rouvre pas, D423). Aucun accord d'autonomie.
- **D547** — **Mise à jour : installation d'une version antérieure.** Dans la passe finale, juste après le clone, izy-os et AgentPO reculent d'une livraison sur `main` (`git reset`, amont gardé). On installe cette version, puis la phrase de reprise du README tire `main`, lit le journal des versions et redémarre le serveur.
- **D548** — **Preuves par dossier partagé.** Le `.wsb` mappe `C:\dev\sandbox-227\preuves` en écriture sur le bureau de la Sandbox. Le script de relevé y copie diagnostics, dépôts, tâches, `config.yaml`, runs et conversations Claude Code, jamais un secret. Les outils (`outils\`) sont mappés en lecture seule.
- **D549** — **Pas de cloud en Sandbox.** Réponse « non » à l'étape 1 ; le cloud reste hors de la preuve de #227.
- **D550** — **Pour Laurent, préparés sans rien envoyer :** le brouillon du message d'envoi (à la voix d'Arnaud) et la liste des invitations à faire en amont (D408). Aucun message ne part sans l'accord explicite d'Arnaud.

- **D551** — **Une valeur de poste pas encore en place est un écart facultatif de `valeurs-poste`, comptée une fois.** Le chargeur marque ses erreurs `kind: 'poste'` ; le contrôle `registre` ne les compte plus et n'accuse plus le manifeste. Facultatif, parce que le diagnostic du fournisseur, enchaîné (D432), juge lui-même ce qui bloque : un dossier SharePoint que l'utilisateur n'a pas ne doit pas empêcher le diagnostic d'iZy OS de passer au vert. Une erreur du bloc `poste:` (déclaration, `config.yaml`) reste bloquante.
- **D552** — **Dépôts publics.** `ouro84/izy-os` et `ouro84/agentpo` sont publics, choix d'Arnaud confirmé le 11 décembre. Le README ne demande plus d'invitation GitHub ; les invitations d'amont (D408) se réduisent à Bitbucket `ibatsolution` et à la bibliothèque SharePoint des graphes. L'étape 4 garde le geste `terminal` si un dépôt redevient privé.

## Banc d'essai

Hors dépôt, sur le poste d'Arnaud : `C:\dev\sandbox-227\` — `izy-227.wsb`, `outils\Amorcer.ps1` (winget), `outils\Relever-Preuves.ps1` (relevé), `outils\LISEZMOI.md` (gestes d'Arnaud), `preuves\` (sorties).

## Journal de preuve

Une ligne par écart : passe, étape, attendu, observé, suite (correction et PR).

| Passe | Étape | Attendu | Observé | Suite |
|---|---|---|---|---|
| 1 | Banc : amorçage winget | `winget --version` dans `amorcage.log` | « winget is not recognized » dans le même process (alias `WindowsApps` pas encore dans le `PATH` du process) ; winget répond ensuite dans la session | Banc à corriger à la fermeture de la Sandbox (fichier verrouillé tant qu'elle le mappe) : contrôle par le chemin de l'alias. La Sandbox tourne en build 26100 (24H2), pas 26300 comme l'hôte |
| 1 | Install. 4, AgentPO accepté | Les valeurs de poste d'AgentPO pas encore en place sont annoncées comme relevant de sa procédure (étape 6) | `valeurs-poste` bloquant aussitôt l'accord ; la session l'a lu comme « 138 erreurs de registre » et a annoncé, à tort, qu'elles se régleraient après Python (elles se règlent au fil des étapes 1 à 6 d'AgentPO : Python, specs, clones, graphes) | E1 : `INSTALL.md`, étape 4, à préciser |
| 1 | Install. 4, diagnostic | Une valeur de poste pas encore en place tombe dans `valeurs-poste` (« Valeurs de poste réglées et valides », guide 21) | Relevé de fin : `valeurs-poste` vert, et `registre` en écart avec « 38 erreur(s) : args : {{poste.grapheProd}} … introuvable » et la correction `corriger-manifeste`, qui accuse le manifeste. Une erreur par champ et par action : la valeur `grapheProd` revient pour chaque action qui la cite (138 au plus fort). Cause : les erreurs de substitution portent le champ substitué (`args`, `add_dirs`), et `isStationIssue` ne voit que `poste.*` | E2 corrigé (D551) : erreurs marquées `kind: 'poste'`, rangées dans `valeurs-poste`, une ligne par valeur, écart facultatif (le diagnostic du fournisseur dit ce qui bloque) ; une erreur du bloc `poste:` reste bloquante. Tests `station-diagnose` |
| 1 | Install. 2, `installer-node` | La commande du diagnostic passe telle quelle | `winget install --id OpenJS.NodeJS.LTS -e …` : code 59, source msstore en erreur ; relancée avec `--source winget` après un second accord. Même défaut pour `installer-python` d'AgentPO | E3 corrigé : `--source winget` dans `Test-Station.ps1` (iZy OS : node, git) et `.izy-os/Test-Station.ps1` (AgentPO : Python). Tests du script |
| 1 | Install. 2, `login` | `login` en écart tant que `claude auth login` n'est pas fait, puis ok peu après le geste | `login` ok à 09:21 sans aucun geste, puis écart à 09:33 ; après le login, le diagnostic dit « non connecté » alors que `claude auth status` dit connecté, pendant plusieurs minutes. Cause : sonde du serveur partie avant l'installation de `claude` (résultat « introuvable » gardé 5 min, sans erreur), lu comme un login valide ; résultat « non connecté » gardé 5 min | E4 corrigé : `/api/health` rend `claude.loginCheckedAt` ; `login` ok seulement sur un verdict daté ; « introuvable » et « non connecté » relus après 30 s (`LOGIN_RETRY_MS`). Tests `login`, `station-diagnose` |
| 1 | Install. 4, clone d'AgentPO | Git Credential Manager ouvre le navigateur | Clone lancé par la session : code 128, « terminal prompts disabled » ; la session a improvisé le geste terminal | E5 corrigé : `INSTALL.md` étape 4, le clone devient un geste `terminal` quand GitHub demande une connexion. Les deux dépôts sont publics depuis (D552) : le README ne les dit plus privés |
| 1 | Gestes `terminal` | Terminal ouvert depuis le menu Démarrer | L'opérateur travaille dans l'onglet Terminal de l'app ; consignes contradictoires de la session (« terminal de l'app », puis « menu Démarrer ») | E6 corrigé : la règle du mode `terminal` exclut l'onglet Terminal de l'app |
| 1 | AgentPO 2, graphify | Après `ajouter-scripts-au-path`, la session fait rouvrir la session | Écart `graphify` bloquant jusqu'à la fin, même correction proposée ; la session n'a jamais demandé la réouverture | E7 corrigé (AgentPO) : code `relancer-session` quand le dossier est déjà dans le `PATH` de l'utilisateur ; `.izy-os/INSTALL.md` étape 2 le demande tout de suite |
| 1 | AgentPO 8, plugins | `claude plugin …` du diagnostic passe tel quel | `claude` absent du `PATH` de la session après l'installeur natif ; la session a réécrit les commandes avec `~\.local\bin\claude.exe` | E8 corrigé (AgentPO) : `installer-plugin` appelle `claude` par son chemin quand il n'est pas dans le `PATH` |
| 1 | Étapes 6 à 9 | Pas d'étape 7 tant qu'un écart bloquant reste | SharePoint remis à plus tard par l'opérateur ; la session propose « sauter graphes et clones », redémarre le serveur, pose 7 routines et 2 accords, ouvre le dashboard avec 3 écarts bloquants | E9 corrigé : règle « un écart bloquant arrête la procédure » ; étape 7 conditionnée |
| 1 | Étape 12, résumé | Résumé fidèle | Résumé fondé sur un diagnostic périmé : jetons, Chromium et plugins dits « non faits » alors que posés ; l'opérateur proteste | E10 corrigé : règle « relire avant de résumer » |
| 1 | Étape 7, serveur | — | Au redémarrage, le serveur lance seul `agenda-du-jour`, `attentes-jira`, `notion-todo` (OK, connecteurs prouvés), sans que l'utilisateur soit prévenu | E11 corrigé : `INSTALL.md` étape 7 le dit |
| 1 | Divers | — | Questions finales en texte libre ; `npm link` jamais proposé ; connecteurs vus à la fin seulement ; un appel AskUserQuestion à une option refusé. Aucun secret vu dans la conversation | Discipline de session, sans correction ; à revoir à la passe 2 |
| 1 | Fin de passe | Diagnostic vert, vrais runs | Arrêt volontaire : SharePoint non synchronisé (`partage-graphes`, `graphe-prod` bloquants), opérateur et équipes non réglés, étape 10 non faite | Passe 2 |
