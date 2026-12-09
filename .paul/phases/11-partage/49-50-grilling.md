# Grilling du 9 décembre 2026 — installer et mettre à jour iZy OS chez un autre PO (#49, #50)

Questions interactives, réponses d'Arnaud. Numéros réservés : D404 à D435, ADR-0063 à ADR-0065, R223 et suivants (numérotés au plan).

## Point de départ

Le but, dit par Arnaud : pouvoir dire à Laurent « voici le prompt pour installer iZy OS ». Laurent le colle dans Claude Code sur un poste Windows vierge, il est guidé de bout en bout, et à la fin tout fonctionne sans aide d'Arnaud. Un second geste met à jour une installation existante sans la casser.

Les décisions du 24 novembre 2026 écrites dans #49 et #50 étaient des hypothèses. L'inventaire du 9 décembre (`49-50-inventaire.md`) en a fait tomber trois :

- Claude Cowork ne peut pas installer iZy OS. Il exécute dans le cloud ou dans une VM, et ne voit que les dossiers connectés.
- AgentPO suppose Arnaud partout : chemins, Python, clones de code, discussions Teams, compte Jira, voix. Cloner et lancer `Install-Global.ps1` ne suffit pas.
- Deux prompts séparés (installation, mise à jour) feraient le même diagnostic deux fois.

Modèle étudié : le dépôt public `Gathin23/cleanyourtv`. Il repose sur un prompt court collé, une procédure versionnée dans le dépôt, des garde-fous dans des scripts, et une reprise qui relit l'état réel.

## Décisions

### Le but

- **D404** — **Fini = tout comme chez Arnaud, sauf le brief matinal.** À la fin, le serveur démarre à l'ouverture de session. Les actions AgentPO se lancent depuis le dashboard avec les comptes de l'utilisateur. Les routines planifiées, les sondes, les déclencheurs et l'autonomie fonctionnent. Les runs cloud sont une option (D406).
- **D405** — **Public : tout PO iSYBUY.** Même organisation claude.ai, mêmes Jira, Notion, Datadog et Microsoft 365. Laurent est le premier. Le savoir métier iSYBUY reste dans AgentPO ; rien de propre à une personne ne reste ni dans le code ni dans la procédure (ADR-0026).
- **D406** — **Runs cloud : étape optionnelle, en fin de wizard.** Le wizard propose le cloud et guide les gestes : page de dépôt claude.ai, `cloudEnvironmentId`, uuids des connecteurs, dossier d'état dans le OneDrive de l'utilisateur (ou `cloudDrivePath`), routine créée et approuvée en session interactive, tâches `cloud-paquet` et `cloud-rapatrier`. Aujourd'hui, seule `collecte-contexte` est concernée ; sans cloud, elle tourne poste allumé.
- **D407** — **Claude Code seul.** Le prompt se colle dans l'onglet Code de l'app desktop ou dans le CLI. Cowork disparaît de la promesse et du README : il n'atteint ni PowerShell sur l'hôte, ni `%USERPROFILE%`, ni le Planificateur, ni `~\.claude`.
- **D408** — **Aide d'Arnaud : en amont seulement.** Arnaud invite l'utilisateur sur les dépôts privés et lui envoie le prompt. Pendant et après l'installation, aucune étape ne renvoie vers Arnaud.

### Le périmètre

- **D409** — **Fournisseur installé : AgentPO seul.** AgentQA reste chez Arnaud (compte testci SUPERADMIN, groupes de test, `.env`). brief-matinal est exclu (D404).
- **D410** — **AgentPO devient configurable par poste.** C'est un chantier dans le dépôt AgentPO. Les chemins deviennent relatifs ou sont lus dans une configuration par poste non versionnée, que l'installation écrit. Le prompt ne fait que remplir cette configuration. Une mise à jour par `git pull` ne crée aucun conflit. Les éléments concernés : `scripts/commandes.json`, environ 100 chemins absolus du manifeste, le Python, les clones de code, le dossier `Specs`, le chemin synchronisé de `product-refinement-council`, le hook graphify, les ids Teams et Jira, et les règles « accord d'Arnaud ».
- **D411** — **Voix réglable.** AgentPO lit le nom de la skill de voix dans la configuration du poste. Par défaut, `humanizer`. Arnaud garde `ecrire-comme-arnaud`, qui n'est jamais installée chez un autre.
- **D427** — **`notion-sujets` passe dans AgentPO.** L'action et sa consigne (id de la base « Roadmap Produit ») quittent `providers/` d'AgenticOS. AgenticOS ne livre plus que sa plomberie (ADR-0001).
- **D431** — **Dossier des specs réglable.** Clé de la configuration AgentPO. Par défaut, un dossier local. Le wizard propose aussi un dossier partagé (SharePoint ou OneDrive) si l'équipe en a un.

### La forme

- **D412** — **Prompt court, procédure versionnée.** Le README donne un prompt de quelques lignes : cloner AgenticOS, puis suivre `INSTALL.md`. La procédure vit dans le dépôt, versionnée avec le code, et n'est donc jamais en retard sur lui.
- **D413** — **Une procédure, deux portes.** La même procédure relit l'état réel du poste. Rien n'est installé : elle installe. Une installation existe : elle met à jour, résume les changements et répare les écarts. Le README garde deux phrases d'appel, une par porte. Cette décision remplace l'hypothèse de #50 (deux prompts).
- **D414** — **Script de diagnostic.** Un script PowerShell 5.1 contrôle chaque point (Node peut manquer au départ). Il rend un résultat lisible par machine, avec un code de correction par écart. La session lit ce résultat, pose la question par AskUserQuestion, applique la correction et relance le diagnostic. Les garde-fous sont dans le script, pas seulement dans la consigne. Une reprise relance simplement la procédure : aucun fichier d'état de session.
- **D432** — **Coquille neutre, procédures enchaînées.** AgenticOS installe la coquille. Pour chaque fournisseur choisi, il suit ensuite la procédure du fournisseur, à un emplacement fixe (par exemple `.agenticos/INSTALL.md` et son diagnostic). AgentPO porte ses propres étapes, questions et vérifications : Python et ses paquets, clones Bitbucket, graphes, jetons, configuration PO. La mise à jour suit le même enchaînement.
- **D415** — **Hors OneDrive, côte à côte.** AgenticOS et AgentPO s'installent dans un même dossier hors OneDrive, proposé par défaut (par exemple `%USERPROFILE%\izy`) et modifiable. La découverte des fournisseurs (ADR-0062) voit AgentPO sans configuration. Si le cloud est choisi, seul le dossier d'état va dans OneDrive.

### Vérifier, réparer, gestes humains

- **D416** — **Outils manquants : winget après accord.** Node 24, Git et Python 3.12 s'installent par winget, Claude Code par son installeur (npm global ou natif, tous deux trouvés par le runner). La session propose la commande, l'utilisateur accepte, puis le diagnostic revérifie. Un redémarrage de la session peut être demandé pour le PATH.
- **D417** — **Gestes humains guidés, puis vérifiés.** Claude ne voit jamais un secret. Pour un jeton (Jira, Bitbucket, compte testci, flux Malibou), le wizard donne la commande à lancer dans un terminal à part, attend « fait », puis vérifie. Le login `claude` se fait dans un terminal Windows, pas depuis l'app MSIX (AppData virtualisé). Les connecteurs se branchent sur claude.ai et se vérifient par un run `sante-connecteurs`. Un secret non saisi désactive seulement les actions qui en dépendent, et le diagnostic le dit.
- **D419** — **Code iSYBUY et graphes : obligatoires.** L'installation d'AgentPO clone le code iSYBUY depuis Bitbucket (`ibatsolution`, `-testci`, `-histo`) et construit les graphes graphify. Le jeton Bitbucket est un geste humain (D417).
- **D424** — **Configuration PO découverte, puis cochée.** Le wizard lit ce qu'il peut par les connecteurs : compte Jira (`atlassianUserInfo`), discussions Teams récentes, projets Jira visibles. Il les propose en cases à cocher. Il ne demande en texte libre que ce qu'il ne peut pas trouver.
- **D425** — **Accords proposés en cases à cocher.** Le wizard demande l'accord pour AgentPO, puis lance `agenticos fournisseur accepter` (ADR-0062). Il propose aussi les accords d'autonomie en liste à cocher (D428). Chaque case cochée passe par `agenticos autonomie` (ADR-0047).
- **D428** — **Autonomie suggérée par le manifeste.** Le fournisseur déclare, par action et par outil, les accords d'autonomie qu'il suggère. Le wizard les montre décochés par défaut, avec ce que chacun permet. La liste d'Arnaud, rangée dans son `state/autonomie.json`, n'est pas lue.
- **D418** — **Routines suggérées par le manifeste.** Une nouvelle clé de manifeste porte la cadence suggérée par action, dans AgenticOS (plomberie) comme chez le fournisseur. Le wizard présente une liste à cocher avec les cadences par défaut, puis pose les tâches avec `agenticos schedule`. La mise à jour propose les routines nouvelles de la même façon.
- **D429** — **Plugins installés : ceux qu'AgentPO appelle.** humanizer (voix par défaut), impeccable, mattpocock-skills (grilling) et superpowers. Les skills de l'organisation (`helpdesk-isybuy`, `core-*`, `product-refinement-council`…) viennent du compte claude.ai : le wizard vérifie seulement qu'elles sont visibles, et dit quelles actions perdent quoi si l'une manque.
- **D426** — **Fin du wizard : diagnostic vert et vrais runs.** Le diagnostic passe au vert. `sante-connecteurs` finit OK. Une action AgentPO légère, lancée depuis le dashboard, finit OK. Chaque routine posée est lancée une fois. Puis le wizard ouvre le dashboard.
- **D433** — **Tour guidé dans l'interface, issue à part.** Le premier tour du poste se fait dans l'IHM d'iZy OS, pas dans la session qui installe. C'est une autre issue. Le wizard s'arrête en ouvrant le dashboard, qui lance le tour s'il existe.
- **D434** — **Valeurs de poste dans le manifeste.** C'est un chantier AgenticOS. Un fournisseur déclare des valeurs nommées et typées (par exemple `codeIsybuy`, de type dossier). Elles se règlent dans `config.yaml` du poste, sont validées au chargement (lettre de lecteur, existence), puis substituées dans `allowedTools`, `add_dirs` et les autres champs permis. ADR-0015 tient : la valeur vient de la configuration de l'utilisateur, jamais d'un run ni d'un fichier relu. Le wizard les remplit. Fait vérifié le 9 décembre : un manifeste ne connaît aujourd'hui que `cwd` relatif et les gabarits `{{param}}` d'`add_dirs`, alimentés par les paramètres d'un run.
- **D435** — **Les issues AgentPO vivent dans AgentPO.** Elles sont créées dans `ouro84/agentpo`, sous un nouveau jalon « J4 — Partage », et ajoutées au projet 9 en Backlog. Chaque issue AgenticOS qui en dépend la cite.

### La mise à jour

- **D420** — **La mise à jour touche tout sauf les données.** Elle fait le `git pull` des dépôts, et s'arrête pour poser la question s'il y a des modifications locales. Elle lance `npm ci`, le build et le rejeu d'`Install-Global`. Elle ajoute les nouvelles clés de configuration sans changer les existantes. Elle propose les nouvelles routines, répare les tâches cassées et redémarre le serveur quand aucun run ne tourne. Elle ne touche jamais `runs/`, `sujets/` ni `state/`, sauf pour une migration annoncée et acceptée.
- **D421** — **Journal des versions.** Chaque dépôt (AgenticOS, AgentPO) tient un CHANGELOG lisible, avec une entrée par livraison et une rubrique « Migration » quand un geste est nécessaire. Le poste note le dernier commit installé ; la session lit les entrées publiées depuis ce commit.
- **D430** — **iZy OS signale la mise à jour.** Le serveur compare de temps en temps le commit installé à la branche distante (`git fetch`, lecture seule). Il affiche « mise à jour disponible », avec le résumé du journal des versions et la phrase à coller dans Claude Code.
- **D422** — **Le renommage de #51 passe avant Laurent.** Le CLI, le dossier `\AgenticOS\` du Planificateur, les variables `AGENTICOS_*` et le nom du dépôt sont renommés avant la première installation de Laurent. La migration ne se fait que sur le poste d'Arnaud.

### La preuve

- **D423** — **Windows Sandbox, puis Laurent.** On itère dans Windows Sandbox sur le poste d'Arnaud : Windows 11 Pro, vierge à chaque ouverture. La Sandbox ne garde rien et sa session ne se rouvre pas, donc une routine planifiée s'y prouve par un lancement à la main. La preuve finale est l'installation réelle de Laurent, faite sans aide d'Arnaud (D408).

## Hypothèses du 24 novembre remplacées

| Hypothèse de #49 et #50 | Devenue |
|---|---|
| Claude Code ou Claude Cowork | Claude Code seul (D407) |
| Prompt complet dans le README | Prompt court et procédure versionnée (D412) |
| Le prompt clone AgentPO et ses skills | Procédure du fournisseur enchaînée (D432) ; AgentPO d'abord rendu configurable (D410) |
| « Laurent a-t-il le même métier ? » (question ouverte) | Tout PO iSYBUY (D405) |
| Deux prompts, la mise à jour ne touche pas la config | Une procédure à deux portes (D413) ; la mise à jour ajoute les clés manquantes sans changer les existantes (D420) |
| `runs/` par poste | Acquis par l'installation hors OneDrive (D415) |

## Faits à vérifier pendant le travail

- Ids de serveur des connecteurs (`mcp__<uuid>__…`) dans les fiches d'agent AgentPO : propres au compte ou à l'organisation ? À vérifier sur le compte de Laurent ou un second compte. S'ils sont propres au compte, l'installation les relève.
- Skills de l'organisation : visibles automatiquement sur un autre compte de l'organisation iSYBUY ?
- Source du plugin `product-management` (`competitive-brief`, `synthesize-research`…), cité par cinq skills AgentPO mais absent du poste d'Arnaud.
- Coût et durée de la construction initiale des graphes (la partie code, en AST, est gratuite ; documents et publication restent à mesurer).
- Activation de Windows Sandbox sur le poste d'Arnaud : fonctionnalité Windows à activer en administrateur, geste d'Arnaud.

## Travail à faire dans AgentPO

Liste tirée de l'inventaire, à tenir à jour pendant le chantier. Chaque ligne dit sa décision source.

**Configuration par poste et chemins (D410, D431, D434)**
- Configuration par poste non versionnée : emplacement, format, lecture par les scripts PowerShell, Python et Node, défauts neutres.
- Déclarer dans le manifeste les valeurs de poste : clones `ibatsolution`, `-testci`, `-histo`, graphes prod et testci, Python, dossier `Specs`, dossier de la skill d'organisation `product-refinement-council`.
- `.agenticos/actions.yaml` : remplacer les ~100 chemins absolus vers le dossier d'Arnaud par des chemins relatifs, et les ~100 autres (Python, `C:\dev\…`, `Specs`, temp du profil) par des valeurs de poste.
- `scripts/commandes.json` : ne plus versionner la racine ni le Python d'Arnaud.
- `.claude/settings.json` d'AgentPO : hook graphify sans chemin d'Arnaud, règles `Read(//c/Users/Arnaud/…)` retirées.
- `scripts/Update-Graph.ps1` : chemins des clones et des graphes lus dans la configuration.
- `scripts/Set-JiraToken.ps1` : plus de compte par défaut en dur (l.20).
- Références à AgentQA (`add_dirs` vers `campagnes`, fiches d'agent, `deny` de `settings.json`) : facultatives quand AgentQA est absent (D409).

**Opérateur, voix et références personnelles (D405, D411, D424)**
- `CLAUDE.md` et `scripts/global/claude-section.md` : « Arnaud » devient l'opérateur du poste. La règle du vault Obsidian sort du dépôt (préférence personnelle d'Arnaud).
- Skill de voix lue dans la configuration, par défaut `humanizer`, dans les 8 skills qui appellent `ecrire-comme-arnaud` : `product-communication`, `-doc`, `-recette`, `-release`, `-reponse`, `-rituels`, `-spec`, `specs-reader`.
- `product-rituels/references/sync-po.md:31-36` : ids des discussions Teams dans la configuration.
- `product-digest/references/canaux.md:36` : compte Jira dans la configuration ; la référence à `brief-matinal-arnaud` devient facultative.
- Fiches d'agent `product-agent-*` et `settings.json` : ids de serveur des connecteurs (`mcp__<uuid>__…`), à vérifier sur un second compte. S'ils sont propres au compte, l'installation les relève.
- `connaissance/` : trier `decisions.md`, `porteurs.md` et `corrections-izy-os.md` (personnel ou équipe).

**Installation et mise à jour d'AgentPO (D416 à D419, D421, D424, D427 à D429, D432)**
- `.agenticos/INSTALL.md` et son diagnostic, appelés par la procédure d'AgenticOS.
- Un `requirements.txt` complet : `python-pptx`, `playwright`, `openpyxl`, `graphifyy`…
- Clones Bitbucket et construction des graphes ; jeton Bitbucket en geste humain.
- Jetons Jira, testci et Malibou en gestes humains guidés, puis vérifiés.
- Configuration PO découverte par les connecteurs, puis cochée.
- `Install-Global.ps1`, avec `-Permissions`, rejoué à chaque installation et mise à jour.
- Plugins humanizer, impeccable, mattpocock-skills et superpowers ; skills de l'organisation vérifiées visibles.
- Cadences et accords d'autonomie suggérés, déclarés dans le manifeste.
- Reprise de l'action `proposer-sujet-notion` et de sa consigne, venues d'AgenticOS.
- CHANGELOG, avec une rubrique « Migration ».
- Routines documentées dans `CLAUDE.md` : dossier du Planificateur renommé (D422).

## Découpage proposé

| # | Dépôt | Titre | Décisions | Dépend de |
|---|---|---|---|---|
| #51 (existante) | AgenticOS | Renommage complet avant le partage | D422 | — |
| N1 | AgenticOS | Valeurs de poste dans le manifeste d'un fournisseur | D434 | — |
| N2 | AgenticOS | Cadences et accords d'autonomie suggérés par le manifeste | D418, D428 | — |
| N3 | AgenticOS | Diagnostic du poste et enchaînement des procédures des fournisseurs | D414, D416, D432 | — |
| N4 | AgenticOS (+ PR AgentPO) | Coquille sans trace d'Arnaud | D405, D427 | — |
| #49 (réécrite) | AgenticOS | Procédure d'installation guidée : prompt court et `INSTALL.md` | D404 à D409, D412, D413, D415 à D417, D425, D426, D429 | #51, N1 à N4, A1 à A3 |
| #50 (réécrite) | AgenticOS | Mise à jour par la même procédure, journal des versions | D413, D420, D421 | #49 |
| N5 | AgenticOS | Avis de mise à jour dans iZy OS | D430 | #50 |
| N6 | AgenticOS | Tour guidé du premier lancement dans l'interface | D433 | — |
| N7 | AgenticOS | Preuve sur poste vierge : Windows Sandbox, puis Laurent | D423 | #49, #50, A3 |
| A1 | AgentPO | Configuration par poste, plus aucun chemin d'Arnaud | D410, D431, D434 | N1 |
| A2 | AgentPO | Opérateur et voix réglables, références personnelles retirées | D405, D411, D424 | A1 |
| A3 | AgentPO | Procédure d'installation et de mise à jour d'AgentPO | D416 à D419, D421, D424, D427 à D429, D432 | A1, A2, N2, N3 |

Validé par Arnaud et créé le 9 décembre 2026, au projet 9 en Backlog : N1 = #221, N2 = #222, N3 = #223, N4 = #224, N5 = #225, N6 = #226, N7 = #227 (jalon M10) ; A1 = ouro84/agentpo#237, A2 = ouro84/agentpo#238, A3 = ouro84/agentpo#239 (jalon AgentPO « J4 — Partage »). #49 et #50 réécrites.

## Documentation attendue

- ADR-0065 « Valeurs de poste dans le manifeste d'un fournisseur » (D434), en lien avec ADR-0015 et ADR-0026.
- ADR-0063 « Installation et mise à jour par procédure versionnée » : prompt court, une procédure à deux portes, diagnostic, enchaînement des procédures des fournisseurs (D412 à D415, D420, D421, D432).
- ADR-0064 « Suggestions du manifeste : cadence et autonomie » (D418, D428), en lien avec ADR-0047.
- PRD : nouveau fichier `docs/prd/06-27-installation-et-mise-a-jour-m10.md`, exigences à partir de R223.
- README à la racine (aucun aujourd'hui) ; chapitre du guide « Installer et mettre à jour » ; `config.example.yaml` et guide 17 sans exemple d'Arnaud.
- Côté AgentPO : `.agenticos/INSTALL.md`, CHANGELOG, configuration par poste documentée.
