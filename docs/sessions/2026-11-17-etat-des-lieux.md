# État des lieux — session autonome du 17 novembre 2026

Session menée de 8 h 15 à 17 h, avec une coupure de 13 h à 13 h 50 (limite d'usage du compte). Ce document dit ce qui est fait, ce qui est prouvé, et ce qui ne l'est pas.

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
| M4 Donner envie | livré sur une branche | `m4-donner-envie`, pull request ouro84/agenticOS_isybuy#19 | ta relecture, puis la fusion |
| M5 Basculer | un constat préparatoire traité (issue #20) | `main` | la bascule des routines, les toasts Windows, le prochain passage des tâches |

Le serveur de production tourne sur `main` (M3 compris).

Tests : `main` 794 sur 794, branche M4 962 sur 962, suites lancées seules sur la machine.

## 3. Ce qui a été fait

**M2 (issue #15, fermée).** Mode skill du runner (ADR-0014) : `skill`, `skill_file`, `skill_args`, `add_dirs`, `pattern`. Quatre actions de plus, dix au registre. Revue indépendante : 5 constats corrigés. Trois runs de fumée réels :

| Run | Statut | Cause | Correctif (non rejoué) |
|---|---|---|---|
| specs-reader-ticket | PANNE | règle `node` sur le mauvais dossier du plugin | les deux emplacements couverts |
| refinement-council | INCONNU | pas de ligne `STATUT:` en mode `skill_file` | préambule remis en tête de la consigne, rappel final |
| product-spec | PARTIEL | écriture dans `specs/` refusée malgré `Edit(specs/**)` | deux autres écritures de la même portée ajoutées, cause inconnue |

Le mécanisme est prouvé : skill chargé, `--add-dir` passé, aucune question posée, « Points à trancher » dans les trois CR, aucune écriture Jira.

**M3 (issue #17, Stand by).** Propositions et « Autoriser et continuer » (ADR-0015), de l'agent au runner. Revue de sécurité : 2 constats moyens et 5 faibles, tous corrigés, dont une empreinte qui lie l'accord à ce qui était affiché. Parcours vérifié à l'écran sur le faux claude : une proposition cochée sur trois, claude reçoit `--allowedTools` avec le seul outil coché en plus de ceux du parent.

**M4 (issue #18, Stand by).** Direction « la loge du concierge » (`DESIGN.md`), tous les écrans, tableau des casiers, iZy animé avec `persona.yaml` (158 répliques), toasts, son, palette avec réglages, ADR-0016 (statut « Proposée »). Revue de design indépendante sur 43 captures (3 tailles, 2 thèmes) : 10 corrections, toutes appliquées et mesurées. Captures dans `docs/captures/m4/` sur la branche.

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
| M4 sur une branche, en pull request non fusionnée | Son critère de sortie est ton goût ; la direction a été tirée sans entretien (tu étais absent). |
| Un worktree par lot d'écran | Les agents ne se marchent pas dessus ; huit fusions sans conflit. |
| Pas de quatrième run réel | Budget de trois runs. Les trois correctifs restent à rejouer par toi. |
| Après M4, un chantier sans interface plutôt qu'un nouvel écran | Un écran fait maintenant serait dans l'ancien style sur `main`, ou empilé sur une branche M4 non validée. |

## 5. Ce qui n'est pas fait ou pas prouvé

1. **Les trois skills n'ont pas été rejoués** après correctif.
2. **Aucune écriture Jira réelle** n'a été validée depuis le dashboard.
3. **M4 n'est pas fusionné**, et certaines choses n'ont jamais été vérifiées : le son à l'oreille, le verrou de son entre onglets réels, les contrastes du thème sombre mesurés au pixel, les bulles d'iZy avec les libellés réels de tes actions (au-delà de trois lignes, la phrase est coupée dans la bulle et reste entière dans le menu).
4. **Le lien « CR suivant non lu »** (décision D17, facultative) n'est pas fait.
5. **`brief-etat`** n'a pas été rejoué : l'outil `ArtifactData` est de nouveau visible en `claude -p`, sans preuve que le run repasse.

## 6. Incidents de la session

- **Process oubliés par des sous-agents.** Tu as signalé une boucle `until grep` qui tournait depuis près de 4 h : un sous-agent attendait un motif dans une sortie de tests et ne l'a jamais arrêtée. J'ai aussi trouvé quatre navigateurs Edge sans interface et deux serveurs de vérification laissés allumés. Tout est arrêté. Les briefs suivants ont interdit les boucles sans borne, et je vérifie désormais les process au retour de chaque agent (noté en mémoire).
- **Faux échec de tests à midi** sur la branche M4 (956 sur 960 en 24 minutes). Deux relances donnent 960 puis 962 sur 962 en moins de 3 minutes : la machine était en veille ou chargée.
- **Règles d'AgentPO oubliées.** Mon premier commit dans AgentPO n'avait ni issue ni mise à jour du README, ce que son `CLAUDE.md` exige. Régularisé (ouro84/agentpo#67).
- **Un relecteur mal choisi.** L'agent de revue de design juge sur captures et n'en produit pas : il a fallu un agent de captures avant lui.

## 7. Prochaines étapes, dans l'ordre

1. Rejouer `specs-reader-ticket`, `refinement-council` et `product-spec` depuis le dashboard ; lire « Permissions refusées » dans chaque CR.
2. Relire la pull request #19 de M4. Bac à sable de relecture (registre de test, faux claude, copie des runs) : la commande est dans la description de la pull request. Décisions D1 à D17 dans `.paul/phases/05-donner-envie/05-plan-m4.md`. Après fusion : `npm run build` et redémarrage de la tâche `\AgenticOS\serveur`.
3. Recette de M3 : dans AgentPO, déclarer un outil dans `proposable_tools` (candidat : le commentaire de synthèse de `refinement-council`) et le retirer de `ask` dans `.claude/settings.json`. Détail dans `.paul/phases/04-decider/04-SUMMARY.md`.
4. Décider si le council reçoit `graphify query` (une ligne dans le manifeste d'AgentPO).
5. Rejouer `brief-etat`.
6. M5 : bascule des routines vers `agenticos run`, prochain passage des tâches planifiées, toasts Windows. Et l'issue #16 (vue de synthèse des rapports de routine), à faire dans le style de M4 une fois la branche fusionnée.

## 8. Compte des runs réels

Trois runs, Haiku, 0,46 $ : `20261117-094836-specs-reader-ticket-6bb4` (0,13 $), `20261117-094837-refinement-council-c84b` (0,23 $), `20261117-094839-product-spec-f08d` (0,10 $).

## 9. Ménage

Le worktree `C:\dev\agenticos-m4` reste en place pour ta relecture. Son `node_modules` est une jonction vers celui du projet : la retirer (le lien seul) avant de supprimer le dossier. Les autres worktrees et leurs branches sont supprimés. Aucun serveur de vérification, aucun navigateur sans interface, aucune boucle ne tourne.
