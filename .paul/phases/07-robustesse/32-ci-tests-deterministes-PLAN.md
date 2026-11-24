# #32 — CI GitHub Actions et tests déterministes : plan

**But :** une CI sur chaque pull request (typecheck, tests, build) et une suite qui ne dépend plus de la charge de la machine.

**Spec :** issue [ouro84/agenticOS_isybuy#32](https://github.com/ouro84/agenticOS_isybuy/issues/32), décisions D4 et D10 du grilling du 24 novembre 2026 (session #53). Inventaire : 49 fichiers de tests, ~60 tests touchent au temps (~25 en process, ~45 entrées multi-process).

**Branche :** `feat/32-ci-tests-deterministes`, worktree `C:\dev\agenticos-m6` (la copie OneDrive reste sur `main` : les tâches `\AgentPO\` exécutent son `src/cli.ts`). Pull request #54.

## Contraintes

- Comportement de production inchangé : toute horloge, tout délai rendu injectable garde sa valeur par défaut actuelle. Aucune variable d'environnement nouvelle n'est lue hors des tests si elle change un défaut.
- Un seul écrivain par fichier entre sous-agents (lots ci-dessous).
- Règle d'attente (D10) : en process, horloge injectée ; en multi-process, attente d'un fait (fichier, statut, événement) par `test/helpers/wait.ts`, plafond 30 s anti-blocage, aucune borne haute sur un temps écoulé. Les bornes de performance (`< 50 ms`, `< 200 ms`) sortent de la suite ou deviennent relatives.
- CI locale avant push (règle d'Arnaud) : `npm run ci` vert, lancé seul, veille bloquée.
- Fusion : la PR touche le worker et le CLI `run` → accord d'Arnaud avant fusion (D2).

## Lots

| Lot | Modèle | Fichiers possédés | Contenu |
|---|---|---|---|
| 0 | — (fait) | `.github/workflows/ci.yml`, `test/helpers/wait.ts`, `package.json` (`ci`), `CLAUDE.md` | Workflow, helper d'attente, script `npm run ci`, règle de push |
| A | opus | `src/server/index.ts`, `src/server/events.ts`, `src/server/app.ts`, `src/server/serve.ts`, `test/index.test.ts`, `test/events.test.ts`, `test/server.test.ts`, `test/steps.test.ts`, `test/search.test.ts`, `test/questions.test.ts`, `test/proposals.test.ts`, `test/open.test.ts`, `test/answers-server.test.ts`, `test/authorize-server.test.ts` | Horloge injectée côté serveur (tick, debounce, rearm, throttle transcript, epoch), tests en process sans sommeil, bornes de performance retirées |
| B | opus | `src/runs/*.ts`, `src/runners/*.ts`, `src/server/launcher.ts`, `src/cli.ts`, `test/fixtures/**`, `test/run-cli.test.ts`, `test/launcher.test.ts`, `test/stop.test.ts`, `test/lock.test.ts`, `test/prepare.test.ts`, `test/runs.test.ts`, `test/queue.test.ts`, `test/authorize.test.ts`, `test/chain.test.ts`, `test/continue.test.ts`, `test/proposals-run.test.ts`, `test/skill.test.ts` | Horloge injectée dans store, worker, file, verrou ; fixtures pilotées par marqueur fichier ; tests multi-process sur `waitUntil` / `waitRunFinal` |

## Vérification

1. Mesure avant (`main`, worktree) et après, même machine, suite seule.
2. `npm run ci` vert, puis CI GitHub verte sur #54.
3. Revue de code indépendante (opus) du diff complet.
4. Accord d'Arnaud (worker, CLI) puis fusion, `graphify update .`, bilan sur #32.
