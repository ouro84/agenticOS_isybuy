# Inventaire du 9 décembre 2026 — ce dont iZy OS dépend sur le poste d'Arnaud (#49, #50)

Relevé en lecture seule par quatre sous-agents (code AgenticOS, fournisseurs, environnement Claude du poste, dépôt modèle et Claude Cowork). Aucune valeur secrète ni identifiant propre n'est recopié ici : seuls les emplacements sont cités. Sert d'entrée au grilling `49-50-grilling.md`.

Légende de la colonne « À qui » : **A** = propre à Arnaud (ne doit pas aller chez Laurent), **U** = utile à tout utilisateur, **P** = utile à tout utilisateur mais à adapter par poste ou par compte.

## 1. Outils

| Dépendance | D'où, comment elle s'installe | À qui | Si elle manque |
|---|---|---|---|
| Node ≥ 24 | `package.json:7-9` (`engines`), pas de `.nvmrc`. Geste manuel. `Install-StartupTask.ps1` et `Install-RoutineTask.ps1` refusent Node < 24 et un shim. | U | rien ne tourne (le TypeScript s'exécute sans build, `bin/agenticos.js:3`) |
| `npm ci` | aucun script ne le lance ; `Install-StartupTask.ps1:209-218` lance seulement `npm run build` et échoue sans `node_modules` | U | pas de dashboard (`dist/` est ignoré par git) |
| `npm link` (CLI `agenticos` dans le PATH) | cité par le guide `02-demarrer.md:21`, fait par aucun script | U | `agenticos …` introuvable en terminal ; les tâches appellent `src\cli.ts` directement |
| `claude.exe` | runner `src/runners/claude.ts:107-147` : `AGENTICOS_CLAUDE`, `claudePath`, `%APPDATA%\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe`, `%USERPROFILE%\.local\bin\claude.exe`, puis PATH hors `WindowsApps`. Jamais `claude.cmd`. Poste d'Arnaud : npm global, 2.1.318. | U | tout run en ECHEC « claude introuvable », signalé par `/api/health` |
| Login Claude (`claude auth login`) | sonde `src/server/login.ts` ; à faire dans un terminal Windows normal, pas depuis l'app MSIX (piège AppData virtualisé) | U (geste humain) | runs `mcp: claudeai` sans connecteurs |
| git | à l'exécution, seulement `src/cloud/pack.ts:75-80` (runs cloud) ; sinon clonage et mise à jour | U | clonage et mise à jour impossibles |
| gh | jamais à l'exécution ; traçabilité des issues seulement | A (dev) | rien |
| Python 3.12 (+ `python-pptx`, `playwright==1.65.2`, `openpyxl`, `graphifyy`) | AgentPO : `scripts/commandes.json:3` (chemin absolu d'Arnaud, suivi par git), ~30 chemins dans le manifeste ; pas de `requirements.txt` global (seul `requirements-capture.txt`) | P | scripts de calcul, rituels (pptx), captures, graphe |
| graphify | pip ; hook `graphify.EXE hook-guard` dans `AgentPO/.claude/settings.json` avec le chemin Python d'Arnaud | P | `product-impact`, conseil de refinement ; le hook échoue |

## 2. Compte Claude, connecteurs, plugins, skills

| Dépendance | D'où, comment | À qui | Si elle manque |
|---|---|---|---|
| Connecteurs claude.ai Notion, Atlassian (Jira), Microsoft 365, Datadog | compte claude.ai, aucun MCP local (`~\.claude.json` : `mcpServers` vide) | P (geste humain par compte) | `sante-connecteurs` KO ; quasi toutes les skills AgentPO |
| Ids de serveur des connecteurs (`mcp__<uuid>__…`) | en dur dans `AgentPO/.claude/agents/*.md` (`tools`, `disallowedTools`) et `AgentPO/.claude/settings.json` | P — **non vérifié** : propres au compte ou à l'organisation ? | fiches d'agent qui pointent vers des outils absents |
| `CLAUDE_CODE_OAUTH_TOKEN` | variable utilisateur sur le poste d'Arnaud ; le runner la retire pour `mcp: claudeai` | A | à ne pas poser chez Laurent |
| Plugins publics : superpowers, impeccable, mattpocock-skills (grilling), humanizer, caveman | `~\.claude\plugins\installed_plugins.json`, marketplaces GitHub | U | replis et skills annexes (`product-discovery`, `specs-reader`) ; caveman n'est cité par aucune skill AgentPO |
| Plugin local `suivi-projet` (marketplace `claude-mods` sur OneDrive), `ecc` (désactivé) | poste | A | rien |
| Skills de l'organisation synchronisées par claude.ai : `helpdesk-isybuy`, `core-*`, `product-refinement-council`, `product-release-deck-pick`, `product-vinci-build`, `analytics-dashboard-datapack` | `~\.claude\skills\synced\<uuid>_<uuid>\…` ; l'action `refinement-council` cite ce chemin en dur (`actions.yaml:544`) | P (org) | `refinement-council` ; renvois de `product-anomalies`, `-postmortem`, `-reponse`, rituels |
| Plugin `product-management` (`competitive-brief`, `synthesize-research`, `stakeholder-update`, `metrics-review`, `sprint-planning`) | absent de `installed_plugins.json` ; source inconnue | U | renvois de `product-veille`, `-discovery`, `-communication`, `-usage`, `-rituels` |
| `ecrire-comme-arnaud` | dépôt privé, copie dans `~\.claude\skills` ; appelée par 8 skills AgentPO | A | repli `humanizer` prévu seulement dans `product-doc` et `product-reponse` |
| `perso-vault-arnaud`, `brief-matinal-arnaud`, `llm-council`, `dodojo` | compte ou poste | A | rien hors brief |
| Skills et agents AgentPO | jonctions `~\.claude\skills\<nom>` et `~\.claude\agents\agentpo` créées par `AgentPO/scripts/Install-Global.ps1` | U | skills invisibles hors du dossier AgentPO |
| Section « AgentPO » de `~\.claude\CLAUDE.md` | `Install-Global.ps1` depuis `scripts/global/claude-section.md` (`{{RACINE}}`, `{{PYTHON_POSIX}}`) | U | règles AgentPO ignorées hors dossier |
| Permissions globales AgentPO | `Install-Global.ps1 -Permissions` → `scripts/global/permissions.json` | U | demandes d'autorisation à chaque script |

## 3. Fournisseurs

| Fournisseur | Dépôt, branche | Installation | À qui |
|---|---|---|---|
| AgenticOS | `ouro84/agenticOS_isybuy`, privé, `main` | clone, `npm ci`, `npm run build`, `Install-StartupTask.ps1` | U |
| AgentPO | `ouro84/agentpo`, privé, `master` | clone manuel ; `Install-Global.ps1` | U, mais très adapté à Arnaud (voir §6) |
| AgentQA | `ouro84/agentqa`, privé, `master` | clone manuel, doit être frère d'AgentPO (`outils/Get-JiraCapture.ps1:29`) ; pas d'`Install-Global` ; `.env` à remplir (compte testci, maildev, groupes) | P |
| brief-matinal | `%USERPROFILE%\.agenticos\fournisseurs\brief-matinal`, pas un dépôt | à la main ; déclencheur cloud, artefact et horaire du compte d'Arnaud | A |
| notion-sujets | versionné dans AgenticOS (`providers/`) | avec le clone ; consigne qui cite la source de données Notion d'Arnaud (`proposer-sujet-notion.md:1-3`) | P |

Fédération (ADR-0062) : un poste neuf découvre les dossiers voisins de la racine du code (`<parent>/*/.agenticos/actions.yaml`), chacun à accepter dans l'encart « Fournisseurs à accepter » ou par `agenticos fournisseur accepter`. Placer AgentPO et AgentQA à côté d'AgenticOS suffit ; sinon `providers` ou `providerRoots` dans `config.yaml`. Code à la racine d'un volume : aucune découverte.

## 4. Configuration et données du poste

- `%USERPROFILE%\.agenticos\config.yaml` : **aucune clé obligatoire**, sans fichier tout prend un défaut neutre (`src/config.ts:176-203`). Utile chez Laurent : `operatorName` (sinon « l'utilisateur »), `jiraBrowseUrl`, éventuellement `providers`, `claudePath`. Le cloud (`cloudDropPage`, `cloudConnectors`, `cloudEnvironmentId`) est optionnel. Config d'Arnaud : A.
- `persona.yaml` versionné : « Bonjour Arnaud » dans six répliques affichées (`persona.yaml:383-441`). A dans un fichier U.
- `state/`, `runs/`, `sujets/` : créés au démarrage ou à la demande, rien à préparer. `runs/` par poste : #51.
- Guide `17-configuration-par-utilisateur.md:8-9` : exemple avec la config d'Arnaud.

## 5. Tâches planifiées

- `\AgenticOS\serveur` (ouverture de session, `Start-Server.ps1`) par `Install-StartupTask.ps1`.
- Routines par `Install-RoutineTask.ps1` ou `agenticos schedule` : poste d'Arnaud = 11 sous `\AgenticOS\` (sante-connecteurs, prune, cloud-paquet, cloud-rapatrier, boite-questions, sonde-agenda, suivi-livraison, rituel-sync-po, datadog-releve, audit-hygiene) et 4 sous `\AgentPO\` (fin-de-sprint, rafraichissement-graphe, veille, audit-hygiene désactivée). Toutes en session ouverte seulement, sans élévation.
- `\AgenticOS\` est en dur dans les deux scripts (non lié à `scheduleFolder`). Les cadences sont dans le Planificateur, pas dans les manifestes : rien ne dit à un poste neuf quelles routines poser.
- Toutes les tâches pointent vers le dépôt OneDrive d'Arnaud ; il n'y a pas de copie de production séparée, seulement `node_modules` en jonction vers `C:\dev\agenticos-prod\node_modules` (geste manuel, piège OneDrive).

## 6. AgentPO suppose Arnaud

- Manifeste `AgentPO/.agenticos/actions.yaml` (36 actions) : ~100 chemins absolus vers le dossier d'Arnaud, ~30 vers son Python, ~70 vers les clones de code iSYBUY sous `C:\dev\…`, le dossier frère `Specs`, le chemin synchronisé d'une skill d'organisation, le dossier temporaire de son profil.
- `scripts/commandes.json` (suivi) : racine et Python d'Arnaud.
- Secrets personnels en DPAPI (intransférables, geste humain dans un terminal) : `Set-JiraToken.ps1` (compte par défaut d'Arnaud en dur, l.20), `Set-TestciCompte.ps1`, `Set-MalibouUrl.ps1` ; jeton Bitbucket `~\.secrets\bitbucket_token.env`.
- Références en dur : ids des discussions Teams d'Arnaud (`product-rituels/references/sync-po.md:31-36`), son compte Jira (`product-digest/references/canaux.md:36`), le vault Obsidian (`CLAUDE.md:12`), règles « accord d'Arnaud » partout (`CLAUDE.md`, `claude-section.md`).
- Code iSYBUY : clones Bitbucket `ibatsolution`, `-testci`, `-histo` et graphes `code-prod-graphify`, `code-testci-graphify` à des chemins fixes.
- `connaissance/` (564 Ko) et `specs/` : partageables, sauf `decisions.md` en partie, `porteurs.md`, `corrections-izy-os.md`. `journal/` : personnel et non versionné.
- Pas de notion d'opérateur dans AgentPO : tout le dépôt suppose « Arnaud, PO unique ».

## 7. Pièges de `docs/pieges.md` qui touchent une installation

- Recherche de `claude.exe` : une tâche planifiée n'a pas le PATH interactif ; installer en npm global ou natif, sinon `claudePath`.
- App MSIX, AppData virtualisé : login et `claude.exe` vus depuis l'app desktop peuvent différer de ceux du Planificateur. Login à faire dans un terminal Windows.
- Verrou `~\.claude.json` : démarrage lent, avertissement `claude-lent` sans gravité.
- `CLAUDE_CODE_OAUTH_TOKEN` : à ne pas poser.
- OneDrive : un `npm install` dans un dossier synchronisé bloque la synchro ; installer hors OneDrive ou mettre `node_modules` en jonction. `Install-StartupTask.ps1` épingle l'arbre (`attrib +P`), utile seulement dans OneDrive.
- Écriture sur claude.ai impossible en `claude -p` : une routine cloud se crée en session interactive.

## 8. Claude Cowork contre Claude Code

- Cowork exécute ses commandes dans le cloud (page officielle « Get started with Cowork », à jour en décembre 2026) ou dans une VM Linux isolée (page de déploiement Windows). Accès aux seuls dossiers connectés. Aucune source ne dit qu'il peut lancer PowerShell sur l'hôte, installer Node, cloner dans `%USERPROFILE%` ou créer une tâche planifiée Windows. Ses skills et plugins viennent du compte claude.ai, pas de `~\.claude`. **Cowork ne peut pas installer iZy OS.**
- L'onglet Code de l'app desktop agit sur l'hôte, lit `~\.claude` (skills, `settings.json`, CLAUDE.md) et dispose d'AskUserQuestion (constaté dans cette session). Il ne lit pas les profils PowerShell : PATH à poser dans les variables d'environnement.
- Sources : support.claude.com articles 13345190 et 12622703 ; code.claude.com/docs/en/desktop.

## 9. Modèle `Gathin23/cleanyourtv`

- Un seul `PROMPT.md` collé par l'utilisateur après clonage (ou qui clone lui-même) ; `CLAUDE.md` → `AGENTS.md` renvoie au prompt quand le dépôt est ouvert.
- Pas de wizard codé : sections ordonnées, règles « si X, corriger ou s'arrêter, ne pas boucler », annonce du nombre de questions, choix groupés en cases à cocher.
- Garde-fous dans des scripts que l'agent appelle, pas seulement dans le prompt.
- Preuve à chaque étape (capture d'écran) ; sauvegarde avant changement et script de restauration.
- Reprise : pas de fichier d'état, la session relit l'état réel du système.
- Mise à jour : l'utilisateur refait un pull ; un `check.py --fix` compare l'état attendu à l'état réel et répare.

## 10. Lacunes

- Ids de serveur des connecteurs : propres au compte ou à l'organisation, à vérifier sur un second compte.
- Source du plugin `product-management`.
- Planification de `sonde-jira` : aucune tâche visible.
- AgentPO : dépendances tirées de recherches de texte, pas d'une lecture complète des `SKILL.md`.
