# État des lieux — M7 « Sujets », première session, 24 novembre 2026 (soir)

La session a ouvert le jalon M7 par un grilling, puis livré l'issue #36, socle des sujets. Trace : issue de session #64.

## 1. Le cadre

- M5 reste en observation jusqu'au 30 novembre : tout le travail s'est fait dans le worktree `C:\dev\agenticos-m7`, la copie OneDrive n'a bougé que par `git pull` après fusion. Aucun identifiant technique renommé (#51 en M10).
- Sous-agents : opus pour la conception (ADR-0029, plan découpé en lots), les maquettes et les deux revues ; sonnet pour l'implémentation, les écrans, les docs et les correctifs de revue.
- Aucun run `claude` réel : tests par le faux claude, vérification visuelle sur un serveur de démo isolé (configuration, runs et sujets temporaires, port 4791).

## 2. Décisions (questions interactives)

| Réf. | Décision |
|---|---|
| D1 | Session : #36 seul. Ordre de M7 : #36, #37, #39, #30, #40, #38 |
| D2 | Budget : au plus 2 runs Haiku réels (aucun consommé) |
| D3 | Écritures dans AgentPO libres, bilan après |
| D4 | Circuit de M6 reconduit ; #66 fusionnée avec l'accord d'Arnaud (elle touche `agenticos run`) |
| D5 à D13 | Modèle du sujet, `subjectsDir`, rattachement explicite et déduit, parcours en graphe à cycles permis, étapes et jalons, `params` de préremplissage, CLI `sujet`, affichage minimal, parcours « produit » d'AgentPO |
| D14 à D17 | Maquettes HTML jetables validées avant le codage : page du sujet en variante B, `lastRun` dans la liste, lancement et palette, avertissement d'étape sans action |
| D18 | Étape faite si son dernier run est OK, A_VALIDER ou PARTIEL ; EN_COURS sans relance |

Détail dans #36 (trois commentaires de décisions) et #64.

## 3. Ce qui a été livré

| Issue | PR | Contenu | ADR |
|---|---|---|---|
| #36 | #66 | Sujets (`sujet.yaml`, CLI `sujet new` et `sujet list`), parcours au registre, `run --sujet` et héritage, rattachement déduit par clé Jira, `/api/subjects`, page du sujet, liste, badge, champ Sujet, palette ; PRD R32 à R35, guide | 0029 |

Hors PR : bloc `parcours` « produit » écrit dans `AgentPO/.agenticos/actions.yaml` après la fusion (discovery, spec, testabilité, refinement, ready, recette, release, livré, post-mortem).

## 4. Preuves

- CI locale verte à chaque étape ; dernière passe : 1 642 tests, 1 640 OK, 0 échec, 2 ignorés (231 s), typecheck et build.
- Deux revues indépendantes (opus) : backend (0 bloquant, 1 important, 6 mineurs) et écrans (0 bloquant, 2 importants, 9 mineurs), toutes corrigées avec tests.
- Un run sans sujet écrit exactement les 31 clés de `meta.json` d'avant #36 (test).
- Écrans vérifiés dans le navigateur intégré : clair, sombre, 375 px sans défilement horizontal, lancement prérempli qui rattache le run.

## 5. Ce qui reste

- `subjectsDir` absent de la configuration d'Arnaud : défaut `<racine>\sujets`, donc la copie OneDrive et un worktree ont chacun leur dossier. Le fixer dans `%USERPROFILE%\.agenticos\config.yaml` si un worktree doit voir les sujets de production.
- Aucun sujet réel créé : le premier `agenticos sujet new` est un geste d'Arnaud (ou de #37 pour les sujets Notion).
- Marquage des jalons à la main, frise : #39. Actions discovery et post-mortem pour AgentPO : issue à ouvrir.
- Maquettes de #36 non versionnées (jetables), supprimées du worktree.
- Suite de M7 : #37 (to-do Notion, 2 runs Haiku réels prévus), #39, #30, #40, #38.
- M5 : observation des tâches `\AgentPO\` jusqu'au 30 novembre.
