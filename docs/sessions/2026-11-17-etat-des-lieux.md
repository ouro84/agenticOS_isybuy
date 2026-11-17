# État des lieux — session autonome du 17 novembre 2026

Session menée de 8 h 15 à 17 h, avec une coupure de 13 h à 13 h 50 (limite d'usage du compte), puis prolongée en soirée sur M5 à ta demande, entre deux mises en veille du PC. Ce document dit ce qui est fait, ce qui est prouvé, et ce qui ne l'est pas.

## 1. Le cadre que tu m'as donné

- Carte blanche, sans la cérémonie PAUL ; chaque décision justifiée (section 4).
- Périmètre : fermer M2 par 03-05, puis M3 et M4 enchaînés, aussi loin que possible dans la roadmap.
- Budget de runs claude réels : trois runs de fumée, rien d'autre. Tenu : 3 runs, 0,46 $.
- Écriture dans AgentPO autorisée, commit et push compris.
- Sous-agents : modèle choisi selon la tâche (Sonnet pour l'exécution cadrée et les captures, Opus pour la conception, la revue, la sécurité et le design).

## 2. Où en est le projet

| Jalon | État | Où | Ce qui manque |
|---|---|---|---|
| M0, M1 | faits | `main` | — |
| M2 Lancer | code livré | `main` | ta recette : rejouer les trois skills |
| M3 Décider | code livré | `main` | ta recette : une écriture Jira validée depuis le dashboard |
| M4 Donner envie | fait, fusionné après ta relecture | `main` (pull request #19, commit `5286cc9`) | à l'usage : le son à l'oreille, les bulles d'iZy avec tes vrais libellés |
| M5 Basculer | trois plans sur quatre codés : toasts Windows, tâches planifiées et erreurs de santé, étape de préparation (issue #22) | `main`, poussé et en production | la bascule des routines, qui est ton geste : `docs/bascule-routines.md` |

Le serveur de production tourne sur `main`, M4 et les trois plans codés de M5 compris : dashboard reconstruit et tâche `\AgenticOS\serveur` redémarrée à 19 h 38. L'écran Actions y montre tes vraies tâches planifiées.

Tests : 1 033 sur 1 033 sur `main` après M5 et les correctifs de la revue (970 après la fusion de M4).

## 3. Ce qui a été fait

**M2 (issue #15, fermée).** Mode skill du runner (ADR-0014) : `skill`, `skill_file`, `skill_args`, `add_dirs`, `pattern`. Quatre actions de plus, dix au registre. Revue indépendante : 5 constats corrigés. Trois runs de fumée réels :

| Run | Statut | Cause | Correctif (non rejoué) |
|---|---|---|---|
| specs-reader-ticket | PANNE | règle `node` sur le mauvais dossier du plugin | les deux emplacements couverts |
| refinement-council | INCONNU | pas de ligne `STATUT:` en mode `skill_file` | préambule remis en tête de la consigne, rappel final |
| product-spec | PARTIEL | écriture dans `specs/` refusée malgré `Edit(specs/**)` | deux autres écritures de la même portée ajoutées, cause inconnue |

Le mécanisme est prouvé : skill chargé, `--add-dir` passé, aucune question posée, « Points à trancher » dans les trois CR, aucune écriture Jira.

**M3 (issue #17, Stand by).** Propositions et « Autoriser et continuer » (ADR-0015), de l'agent au runner. Revue de sécurité : 2 constats moyens et 5 faibles, tous corrigés, dont une empreinte qui lie l'accord à ce qui était affiché. Parcours vérifié à l'écran sur le faux claude : une proposition cochée sur trois, claude reçoit `--allowedTools` avec le seul outil coché en plus de ceux du parent.

**M4 (issue #18, fermée).** Direction « la loge du concierge » (`DESIGN.md`), tous les écrans, tableau des casiers, iZy animé avec `persona.yaml` (158 répliques), toasts, son, palette avec réglages, ADR-0016 (« Acceptée » depuis ta relecture). Revue de design indépendante sur 43 captures (3 tailles, 2 thèmes) : 10 corrections, toutes appliquées et mesurées. Captures dans `docs/captures/m4/`. Tu as relu à 15 h 14, la pull request #19 est fusionnée.

**Issue #20 (M5).** Le runner ne cherchait `claude.exe` que dans le dossier npm global. Il essaie maintenant, dans l'ordre : `AGENTICOS_CLAUDE`, le dossier npm global, l'installateur natif (`.local\bin`), puis chaque dossier de `PATH` hors `WindowsApps`. `/api/health` dit si `claude` est trouvé et par quelle voie (champ `claude`, erreur `claude` sinon). Le dashboard n'affiche pas encore cette erreur.

**AgentPO.** Manifeste (`073f6b7`), puis README et règle « AgenticOS » dans son `CLAUDE.md` (`cf7e715`, ouro84/agentpo#67, en Parking).

**Documentation.** Guide utilisateur : `docs/guide-utilisateur.md` (la version de la branche M4 ajoute les casiers, iZy, le son et les toasts). ADR-0014, 0015, 0016. `CLAUDE.md` et `.paul/STATE.md` à jour, SUMMARY de 03-05 et de M3.

## 4. Décisions prises, et pourquoi

| Décision | Pourquoi |
|---|---|
| Pas de `/paul:plan` ni d'audit ; une ADR et une revue indépendante par sous-agent avant chaque commit | Tu l'as permis. Le second regard est gardé (22 constats trouvés et corrigés sur la journée), la paperasse non. |
| `skill_file` pour le council | Le skill synchronisé depuis claude.ai n'est pas toujours visible de `claude -p` (absent le 9 novembre, présent le 17). Le fichier marche dans les deux cas. |
| Préambule en prompt système pour `skill`, en tête de consigne pour `skill_file` | Une commande `/skill` doit être seule en tête ; ailleurs, le run de fumée a montré que le prompt système ne pèse pas assez. |
| Une suite ne reprend que les dossiers écrits en dur dans le manifeste | Un dossier venu d'un paramètre n'a pour source que le `meta.json` du parent, modifiable. |
| Outils proposables déclarés dans le manifeste, accord par numéro, empreinte | Le CR d'un agent est une donnée non fiable : aucun texte de l'agent n'arrive dans une ligne de commande. |
| Je n'ai pas touché à la liste `ask` d'AgentPO | Tu ne m'avais ouvert que le manifeste, `additionalDirectories` et le CLAUDE.md. |
| M4 sur une branche, en pull request, fusionnée seulement sur ton ordre | Son critère de sortie est ton goût ; la direction a été tirée sans entretien (tu étais absent). |
| Le guide dit que `/api/health` signale l'absence de `claude`, pas le dashboard | Le sous-agent avait écrit que le dashboard l'affichait. J'ai vérifié : aucun écran ne lit les erreurs de `/api/health`. J'ai corrigé la phrase plutôt que d'ajouter un bandeau non relu en fin de session. |
| Un worktree par lot d'écran | Les agents ne se marchent pas dessus ; huit fusions sans conflit. |
| Pas de quatrième run réel | Budget de trois runs. Les trois correctifs restent à rejouer par toi. |
| Après M4, un chantier sans interface plutôt qu'un nouvel écran | Un écran fait maintenant serait dans l'ancien style sur `main`, ou empilé sur une branche M4 non validée. |

## 5. Ce qui n'est pas fait ou pas prouvé

1. **Les trois skills n'ont pas été rejoués** après correctif.
2. **Aucune écriture Jira réelle** n'a été validée depuis le dashboard.
3. **M4 est fusionné, mais certaines choses n'ont jamais été vérifiées** : le son à l'oreille, le verrou de son entre onglets réels, les contrastes du thème sombre mesurés au pixel, les bulles d'iZy avec les libellés réels de tes actions (au-delà de trois lignes, la phrase est coupée dans la bulle et reste entière dans le menu).
4. **Le lien « CR suivant non lu »** (décision D17, facultative) n'est pas fait.
5. **`brief-etat`** n'a pas été rejoué : l'outil `ArtifactData` est de nouveau visible en `claude -p`, sans preuve que le run repasse.
6. **L'absence de `claude` ne se voit pas dans le dashboard** : elle est dans `/api/health` seulement.

## 6. Incidents de la session

- **Process oubliés par des sous-agents.** Tu as signalé une boucle `until grep` qui tournait depuis près de 4 h : un sous-agent attendait un motif dans une sortie de tests et ne l'a jamais arrêtée. J'ai aussi trouvé quatre navigateurs Edge sans interface et deux serveurs de vérification laissés allumés. Tout est arrêté. Les briefs suivants ont interdit les boucles sans borne, et je vérifie désormais les process au retour de chaque agent (noté en mémoire).
- **Faux échecs de tests, cause trouvée : la veille du PC.** À midi sur la branche M4 (956 sur 960 en 24 minutes), puis deux fois après la fusion (un échec en 15 minutes, puis deux en 18 minutes, jamais les mêmes tests). Le journal Windows montre une entrée en veille moderne toutes les 5 minutes environ pendant ces passages (événements 506 et 507 de Kernel-Power) ; les tests figés durent 290 secondes, la durée d'une veille. Veille bloquée par l'application : 970 sur 970 en 2 min 27. Le sous-agent de l'issue #20 s'est figé au même moment (10 minutes sans progrès) ; j'ai repris son lot à la main.
- **Règles d'AgentPO oubliées.** Mon premier commit dans AgentPO n'avait ni issue ni mise à jour du README, ce que son `CLAUDE.md` exige. Régularisé (ouro84/agentpo#67).
- **Un relecteur mal choisi.** L'agent de revue de design juge sur captures et n'en produit pas : il a fallu un agent de captures avant lui.

## 7. Prochaines étapes, dans l'ordre

1. Rejouer `specs-reader-ticket`, `refinement-council` et `product-spec` depuis le dashboard ; lire « Permissions refusées » dans chaque CR.
2. Vivre avec M4 quelques jours et noter ce qui gêne : le son, les bulles d'iZy, la dose de GLaDOS (décisions D8 et D10 dans `.paul/phases/05-donner-envie/05-plan-m4.md`). Tout se règle dans la palette ou dans `persona.yaml`.
3. Recette de M3 : dans AgentPO, déclarer un outil dans `proposable_tools` (candidat : le commentaire de synthèse de `refinement-council`) et le retirer de `ask` dans `.claude/settings.json`. Détail dans `.paul/phases/04-decider/04-SUMMARY.md`.
4. Décider si le council reçoit `graphify query` (une ligne dans le manifeste d'AgentPO).
5. Rejouer `brief-etat`.
6. M5 : bascule des routines vers `agenticos run`, en suivant `docs/bascule-routines.md`, une routine à la fois. À faire tôt : `collecte-reporting` et `fin-de-sprint` ne partent plus (section 10), et `audit-hygiene` a fini en ECHEC ce midi. Regarder aussi un toast Windows à l'écran et cliquer dessus. Et l'issue #16 (vue de synthèse des rapports de routine), à faire dans le style de M4.

## 8. Compte des runs réels

Trois runs, Haiku, 0,46 $ : `20261117-094836-specs-reader-ticket-6bb4` (0,13 $), `20261117-094837-refinement-council-c84b` (0,23 $), `20261117-094839-product-spec-f08d` (0,10 $).

## 9. Ménage

Le worktree `C:\dev\agenticos-m4` et la branche locale `m4-donner-envie` sont supprimés (la jonction `node_modules` retirée d'abord, le lien seul). La branche distante est gardée : les captures de la pull request #19 pointent dessus. Il reste neuf dossiers de métadonnées dans `.git\worktrees`, que git n'a pas pu retirer (« Permission denied », dossier sous OneDrive) : git ne les liste plus, `git worktree prune` les retirera. Aucun serveur de vérification, aucun navigateur sans interface, aucune boucle ne tourne.

## 10. Prolongation du soir : M5

Tu m'as demandé d'enchaîner sur M5 après la fusion de M4. Trois sous-agents ont travaillé en parallèle, chacun dans son worktree, sans aucun run claude réel. Suivi dans l'issue #22.

**Ce qui est codé**

| Plan | Contenu | Décision d'architecture |
|---|---|---|
| 06-01 Toasts Windows (R25) | Un run qui finit hors `OK` envoie une notification Windows ; le clic ouvre le CR. Émise par le worker, donc aussi serveur éteint. | ADR-0017 |
| 06-02 Tâches planifiées (R24) et issue #21 | Chaque carte de l'écran Actions montre le prochain passage, le dernier résultat et un « lancement raté » quand la tâche a tourné sans produire de run. Un bandeau montre les erreurs de `/api/health`, avec la commande de réparation. | ADR-0018 |
| 06-03 Étape de préparation | Champs `prepare`, `mcp`, `setting_sources` du manifeste : un script du fournisseur tourne avant claude ; s'il échoue, le run finit PANNE sans lancer claude. | ADR-0019 |

**Ce que la lecture du Planificateur a révélé.** `collecte-reporting` (jeudi 12 novembre) et `fin-de-sprint` (lundi 16 novembre) ne sont pas parties : code `0xC000013A`, aucun run derrière. C'est la panne de console vue sur le serveur en octobre (`powershell.exe` lancé sans `conhost.exe --headless`). La procédure de bascule la corrige au passage.

**Ce que la préparation de la bascule a révélé.** `Invoke-Routine.ps1` extrait Jira avant claude, compose la consigne avec le dossier d'extraction, et coupe MCP et plugins. AgenticOS ne savait rien faire de cela : une routine basculée aurait tourné sans ses données. D'où le plan 06-03, qui n'était pas dans la roadmap.

**Revue de sécurité indépendante** sur les trois lots : 7 constats, tous corrigés (commits `56123d1` et `0d4d015`).

| Gravité | Constat | Correctif |
|---|---|---|
| critique | Le délai de surveillance d'un run ignorait la durée de la préparation : une extraction lente faisait clore le run en ECHEC pendant que claude tournait, CR perdu | La durée de préparation entre dans le budget |
| moyenne | Une suite pouvait rejouer la préparation si son `meta.json` était modifié | Le worker refuse toute préparation dans une suite |
| faible | Dossier préparé d'une suite dérivé d'un identifiant relu | Identifiant validé, même action, chaîne vérifiée |
| faible | Sortie du script d'extraction non masquée dans le CR | Secrets masqués ligne par ligne |
| faible | Désactivation du toast non tracée | Ligne « toast Windows ignoré » dans le transcript |
| faible | Panne du Planificateur sans diagnostic | Lecture tâche par tâche, erreur journalisée côté serveur |
| faible | Une justification fausse dans l'ADR-0019 | Texte corrigé |

**Décisions, et pourquoi**

| Décision | Pourquoi |
|---|---|
| Je n'ai pas basculé les routines | La bascule modifie tes tâches planifiées et lance des runs réels. Le budget de runs est consommé, et c'est une recette. La procédure est dans `docs/bascule-routines.md`. |
| Je n'ai pas modifié le manifeste d'AgentPO | Le bloc `prepare` n'a jamais tourné contre le vrai `Get-JiraExtract.ps1`. Le poser sans preuve changerait le comportement des routines lancées depuis le dashboard. Le bloc est dans la procédure. |
| Pas de toast pour un run arrêté | Un arrêt vient toujours de toi. Écart assumé avec la lettre de R25, noté dans l'ADR-0017. |
| Le worker exécute l'instantané du run, pas le registre relu | Principe existant (test AC-11). Le risque résiduel est écrit dans l'ADR-0019 : un `meta.json` modifié pendant l'attente en file peut changer la préparation, comme il peut déjà changer la consigne. |
| Un bandeau pour les erreurs de santé, pas la mine d'iZy | Il se voit sans clic et ressemble au bandeau des erreurs du registre. |

**Ce qui n'est pas prouvé**

1. Le toast à l'écran et le clic : deux toasts ont été déclenchés, personne ne les a regardés.
2. L'étape de préparation contre le vrai `Get-JiraExtract.ps1`, et l'effet de `--strict-mcp-config` et `--setting-sources` sur un vrai claude.
3. Une tâche réellement basculée : le rapprochement « après bascule » n'est couvert que par des tests.
4. Le bouton « Copier » du bandeau et la ligne « Préparation » du détail d'un run dans un vrai navigateur.

**Incidents du soir**

- Le PC s'est remis en veille de 18 h 52 à 19 h 24 et a figé le sous-agent des correctifs avant qu'il n'écrive. Relancé, avec un commit par petit lot.
- L'application a accepté une fois de bloquer la veille (16 h 20), puis l'a refusé (17 h 10). Je n'ai pas insisté.
