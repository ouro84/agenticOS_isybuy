# État des lieux — session autonome du 17 novembre 2026

Arrêtée vers 13 h, avant l'heure prévue (17 h) : la limite d'usage du compte a été atteinte. Ce qui suit dit ce qui est fait, ce qui est prouvé, et ce qui ne l'est pas.

## 1. Le cadre que tu m'as donné

- Carte blanche, sans la cérémonie PAUL ; chaque décision justifiée (section 4).
- Périmètre : fermer M2 par 03-05, puis M3 et M4 enchaînés.
- Budget de runs claude réels : trois runs de fumée, rien d'autre. Tenu : 3 runs, 0,46 $.
- Écriture dans AgentPO autorisée, commit et push compris.
- Sous-agents : modèle choisi selon la tâche (Haiku et Sonnet pour l'exécution cadrée, Opus pour la conception, la revue et le design).

## 2. Où en est le projet

| Jalon | État | Où | Ce qui manque |
|---|---|---|---|
| M0, M1 | faits | `main` | — |
| M2 Lancer | code livré | `main` (`44ef7b3`, `677474c`, `5a36e2d`) | ta recette : rejouer les trois skills |
| M3 Décider | code livré | `main` (`5a36e2d`, `a7029f1`) | ta recette : une écriture Jira validée depuis le dashboard |
| M4 Donner envie | écrans livrés, non fusionné | branche `m4-donner-envie` (`be1797c`), pull request ouverte | revue de design finale non faite ; 4 tests en échec sur la branche, non expliqués ; ta relecture |
| M5 Basculer | non commencé | — | tout |

Le serveur de production tourne sur `main` (M3 compris), redémarré à 11 h 40.

## 3. Ce qui a été fait

**M2 (issue #15, fermée).** Mode skill du runner (ADR-0014) : `skill`, `skill_file`, `skill_args`, `add_dirs`, `pattern`. Quatre actions de plus (dix au registre). Revue indépendante : 5 constats corrigés. Trois runs de fumée réels :

| Run | Statut | Cause | Correctif (non rejoué) |
|---|---|---|---|
| specs-reader-ticket | PANNE | règle `node` sur le mauvais dossier du plugin | les deux emplacements couverts |
| refinement-council | INCONNU | pas de ligne `STATUT:` en mode `skill_file` | préambule remis en tête de la consigne, rappel final |
| product-spec | PARTIEL | écriture dans `specs/` refusée malgré `Edit(specs/**)` | deux autres écritures de la même portée ajoutées, cause inconnue |

Le mécanisme est prouvé (skill chargé, `--add-dir` passé, aucune question posée, « Points à trancher » dans les trois CR, aucune écriture Jira).

**M3 (issue #17, Stand by).** Propositions et « Autoriser et continuer » (ADR-0015), de l'agent au runner. 794 tests verts sur `main`, suite lancée seule. Revue de sécurité : 2 constats moyens et 5 faibles, tous corrigés (dont une empreinte qui lie l'accord à ce qui était affiché). Parcours vérifié à l'écran sur le faux claude : une proposition cochée sur trois, claude reçoit `--allowedTools` avec le seul outil coché en plus de ceux du parent.

**M4 (issue #18, In progress).** Direction « la loge du concierge » (`DESIGN.md`), tous les écrans restylés, tableau des casiers, iZy animé avec `persona.yaml` (158 répliques), toasts, son, palette avec réglages, ADR-0016 (statut « Proposée »). J'ai regardé les captures de la Boîte CR et de l'écran des propositions : elles tiennent la direction. Captures dans `docs/captures/m4/` sur la branche.

**AgentPO.** Manifeste (`073f6b7`), puis README et règle « AgenticOS » dans son `CLAUDE.md` (`cf7e715`, ouro84/agentpo#67, en Parking).

**Documentation.** Guide utilisateur : `docs/guide-utilisateur.md` (version `main` ; la version de la branche M4 ajoute les casiers, iZy, le son et les toasts). ADR-0014, 0015, 0016. `CLAUDE.md` et `.paul/STATE.md` à jour, SUMMARY de 03-05 et de M3.

## 4. Décisions prises, et pourquoi

| Décision | Pourquoi |
|---|---|
| Pas de `/paul:plan` ni d'audit ; une ADR et une revue indépendante par sous-agent avant chaque commit | Tu l'as permis. Le second regard est gardé (12 constats trouvés et corrigés sur la journée), la paperasse non. |
| `skill_file` pour le council | Le skill synchronisé depuis claude.ai n'est pas toujours visible de `claude -p` (absent le 9 novembre, présent le 17). Le fichier marche dans les deux cas. |
| Préambule en prompt système pour `skill`, en tête de consigne pour `skill_file` | Une commande `/skill` doit être seule en tête ; ailleurs, le run de fumée a montré que le prompt système ne pèse pas assez. |
| Une suite ne reprend que les dossiers écrits en dur dans le manifeste | Un dossier venu d'un paramètre n'a pour source que le `meta.json` du parent, modifiable. |
| Outils proposables déclarés dans le manifeste, accord par numéro, empreinte | Le CR d'un agent est une donnée non fiable : aucun texte de l'agent n'arrive dans une ligne de commande. |
| Je n'ai pas touché à la liste `ask` d'AgentPO | Tu ne m'avais ouvert que le manifeste, `additionalDirectories` et le CLAUDE.md. |
| M4 sur une branche, en pull request non fusionnée | Son critère de sortie est ton goût ; la direction a été tirée sans entretien (tu étais absent). |
| Un worktree par lot d'écran | Les agents ne se marchent pas dessus ; fusions sans conflit. |
| Pas de quatrième run réel | Budget de trois runs. Les trois correctifs restent à rejouer par toi. |

## 5. Ce qui n'est pas fait ou pas prouvé

1. **Les trois skills n'ont pas été rejoués** après correctif.
2. **Aucune écriture Jira réelle** n'a été validée depuis le dashboard.
3. **Sur la branche M4, la suite complète donne 956 tests sur 960** et a duré 24 minutes au lieu de 4 à 5. Les suites en échec sont celles du CLI (`continue --allow`, runner script, mode skill). M4 ne touche pas ce code, et `main` est à 794 sur 794 : je soupçonne l'environnement du worktree, sans l'avoir vérifié. À rejouer avant toute fusion.
4. **La revue de design finale de M4** (agent `impeccable-finish-reviewer`) et ma passe visuelle complète après fusion des deux derniers lots n'ont pas été faites. Défaut signalé et non revérifié : la bulle d'iZy pouvait recouvrir la plaque de statut du détail d'un run.
5. **Jamais vérifiés à l'écran** : le mouvement réduit, le son à l'oreille, le verrou de son entre onglets réels.
6. **`PRODUCT.md`** dit encore que le son n'est pas décidé ; `DESIGN.md` n'a pas reçu les jetons ajoutés par les lots (`--lamp-ring-scale`, `--zero-perch`, `--proposals-bar-clearance`, `--izy-blink`).

## 6. Prochaines étapes, dans l'ordre

1. Rejouer `specs-reader-ticket`, `refinement-council` et `product-spec` depuis le dashboard ; lire « Permissions refusées » dans chaque CR.
2. Relire la pull request de M4 : `cd C:\dev\agenticos-m4`, `npm run build`, `node src/cli.ts serve --port 4691`, puis http://127.0.0.1:4691 (arrêter d'abord tout serveur sur ce port). Décisions D1 à D17 dans `.paul/phases/05-donner-envie/05-plan-m4.md`.
3. Avant de fusionner M4 : rejouer `npm test` sur la branche, faire la revue de design finale.
4. Recette de M3 : dans AgentPO, déclarer un outil dans `proposable_tools` (candidat : le commentaire de synthèse de `refinement-council`) et le retirer de `ask` dans `.claude/settings.json`. Détail dans `.paul/phases/04-decider/04-SUMMARY.md`.
5. Décider si le council reçoit `graphify query` (une ligne dans le manifeste d'AgentPO).
6. Rejouer `brief-etat` : l'outil `ArtifactData` est de nouveau visible en `claude -p`.
7. M5 : bascule des routines, toasts Windows.

## 7. Compte des runs réels

Trois runs, Haiku, 0,46 $ : `20261117-094836-specs-reader-ticket-6bb4` (0,13 $), `20261117-094837-refinement-council-c84b` (0,23 $), `20261117-094839-product-spec-f08d` (0,10 $).

## 8. Ménage

Le worktree `C:\dev\agenticos-m4` reste en place pour ta relecture (son `node_modules` est une jonction vers celui du projet : la retirer avant de supprimer le dossier). Les autres worktrees et leurs branches sont supprimés. Aucun serveur de vérification ne tourne.
