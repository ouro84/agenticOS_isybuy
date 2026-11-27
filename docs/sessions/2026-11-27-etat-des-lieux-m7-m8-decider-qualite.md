# État des lieux : M7 et M8, issues #101, #41 et #42, 27 novembre 2026

La session a mené trois issues en parallèle, du grilling à la livraison en production. Trace : issue de session #109.

## 1. Le cadre

- Un worktree hors OneDrive par issue (`C:\dev\agenticos-101`, `-m8-41`, `-m8-42`), une branche et une PR par issue. Ordre de fusion : #101, #41, #42, chaque branche rebasée sur `origin/main` avant sa CI.
- Propriété des fichiers écrite avant l'exécution (`proprietes.md`) et tenue. Exception décidée en autonomie : les lots serveur de #42 (7 à 9) sont partis sur la branche de #41 avant sa fusion, puis rebasés sur `main` sans conflit.
- M5 reste en observation jusqu'au 30 novembre : `src/runs`, `src/runners`, `src/cli.ts`, `prompts/`, le worker, `continue` et les permissions n'ont pas changé ; empreintes `test/fixtures/m5/` intactes. Le code d'« Autoriser » n'a pas changé (D220, middleware après la route).
- Méthode : grilling en questions interactives (D175 à D225), maquettes HTML validées dans le navigateur intégré, plans `superpowers:writing-plans`, exécution `subagent-driven-development` avec une revue par lot (sonnet) et des revues finales opus (code et sécurité séparés pour #41 et #42), une CI locale par issue, lancée seule.
- Autonomie accordée par Arnaud pour la dernière heure : push, fusion sur CI verte, rebase, build, redémarrage du serveur.

## 2. Décisions

| Réf. | Issue | Décision |
|---|---|---|
| D175 à D182, D203 à D206 | #101 | Huit retouches dans l'ordre, `hideSubject` retiré, jetons `--control-height-seg` et `--z-menu`, défilement rendu par `history.state`, bande d'accent remplacée par un voyant, cibles de 44 px sous 820 px, relevé R2, barre « Filtres (n) », accueil à quatre voyants, bouton son hors barre sous 560 px |
| D183 à D194, D207 à D209, D216 à D219, D224, D225 | #41 | Recettes par `fournit: recette`, écran `/decider`, lot libre avec récapitulatif, diff par lecture du texte, groupes par type, compteur « à décider », marque `recette`, `GET /api/decide`, deux volets, « Run en direct » caché sous 560 px |
| D195 à D201, D210 à D215, D220 à D223 | #42 | Définitions tel quel / retouché / rejeté, motif en liste fermée, marque `qualite` dans `marks.json`, agrégats à la lecture, temps machine et temps de décision au lieu de `gain_minutes`, écran `/qualite`, tendance contre les 4 semaines d'avant, middleware après la route |
| D202 | toutes | Circuit reconduit ; un run réel haiku prévu pour #41 |

ADR : 0038 (boîte « À décider »), 0039 (mesure de qualité), toutes deux acceptées.

## 3. Ce qui a été livré

| PR | Issue | Contenu |
|---|---|---|
| #112 | #101 | Jetons, défilement rendu, menu d'iZy coupé, accueil sous 820 px, barre haute, cartes de routines, Historique (relevé, filtres) |
| #113 | #41 | Écran `/decider`, lot, marque `recette`, `GET /api/decide`, onglet et compteurs, barre haute mesurée de 375 à 1 940 px ; `fournit: recette` chez AgentPO (`6357ad6`) |
| #114 | #42 | Marque `qualite` par middleware, `GET /api/quality`, écran `/qualite`, bloc de la fiche, motif au refus |

## 4. Preuves

- Maquettes validées par Arnaud pour les trois issues (variantes tranchées à l'écran).
- Revues : une par lot, plus revues finales opus ; aucun critique sur les trois branches. Importants trouvés et corrigés : #101 (relevé du bureau, double mot d'une routine), #41 (six côté web, dont la trace d'un classement et le volet sous la barre), #42 (écriture de la mesure bloquante avant la réponse, ordre des écritures concurrentes).
- Vérifications à l'écran par les agents, puis par moi (gestes réels, clair, sombre, 375 px à 1 940 px). Une fausse alerte : le volet masqué du navigateur intégré gèle `requestAnimationFrame` ; une mesure animée doit se faire volet visible ou après une capture.
- CI locales : #101 3 255 tests (0 échec) ; #41 3 426 tests (0 échec) ; #42 3 634 tests (0 échec). CI GitHub verte pour les trois PR.
- Production : redémarrages sans run en cours, hors créneaux `\AgentPO\` ; `/api/health` et registre sans erreur après chaque livraison.

## 5. Ce qui reste

- **Run réel de #41 (D202)** : le sujet de preuve n'existe plus en production ; à faire par Arnaud (proposition Notion d'un sujet, puis décision depuis `/decider`).
- **Décision prise en autonomie à revoir** : barre haute en pictogrammes de 561 à 700 px et de 881 à 1 429 px, compteurs visibles comme avant au-dessus de 1 121 px.
- **Export de la marque `qualite` par `agenticos marks`** : issue à ouvrir après le 30 novembre (D223, `src/runs/` interdit jusque-là).
- Mineurs acceptés, listés dans les bilans de #101, #41 et #42.
- Hors lot, après le 30 novembre et l'accord d'Arnaud : #43, #44, #9, #76, #81.
- Worktrees de la session à retirer en début de prochaine session.
