# État des lieux — 2 décembre 2026, nuit : échelle d'autonomie (#44)

## Ce qui a été fait

- Grilling en questions interactives (D238 à D246, 1er décembre au soir), ADR-0047 et plan court `.paul/phases/09-decider/44-autonomie-PLAN.md`. Trois choix d'Arnaud contre la recommandation : promotion validée par un clic (pas de bascule automatique à 5), suspension à deux écarts d'affilée (pas au premier), accord d'écriture externe outil par outil livré dès #44.
- Maquette validée dans le navigateur avant le code : `docs/design/autonomie-44/maquette.html` (classes et jetons de l'application).
- AgenticOS, PR #141 :
  - `state/autonomie.json`, seul écrivain `agenticos autonomie` (`--niveau`, `--accorder`, `--retirer`, `--pause`), lancé par le serveur ; illisible = rien d'automatique, jamais écrasé ; entrée mal formée = avertissement dans la santé, écriture refusée.
  - Geste automatique : le worker, en fin de run, lance `agenticos continue <id> --auto --expect <empreinte> --detach` ; le CLI recalcule tout sous le verrou et fait foi. Réponses sur la recommandation (« plus tard » pour une non bloquante sans recommandation) ; autorisation tout ou rien des seuls outils accordés, proposables au registre et dans l'instantané ; révisions et recettes jamais.
  - Suspension calculée (deux décisions retouchées ou rejetées d'affilée après le passage en automatique), au plus 2 gestes par chaîne, pause globale, échec fermé sur toute lecture incomplète de `runs/`.
  - Trace : `auto` sur la suite, `autoFollowUp` sur le run d'origine, toast « Décidé par iZy OS » ; aucune marque `qualite`.
  - `GET /api/autonomy`, `POST /api/autonomy/:action` et `/pause` ; interface : bloc Autonomie de la fiche (dialogue d'accord à deux clics), colonne D'affilée de Qualité, bandeau et pause sur l'accueil et « À décider », trace sur la page d'un run.
  - Garde du chargeur : avertissement quand le `cwd` ou un `add_dirs` d'une action contient `state/` ou `runs/` avec une écriture sans borne.
  - Sous-agents : lots 1 à 4 par un fork (TDD), revue du diff et revue de sécurité par opus : aucun critique ni haut ; une faille moyenne (lecture partielle de `runs/` qui ouvrait au lieu de fermer) et tous les autres constats corrigés dans le second commit.
  - CI locale 4 003 tests (0 échec), CI GitHub verte en 12 min 44 s, fusionnée (ace799d) et livrée le 2 décembre à 0 h 25 : build, `\AgenticOS\serveur` redémarré sans run en cours ; santé et registre sans erreur, `/api/autonomy` lisible, product-spec candidate (5 d'affilée).
- AgentPO : aucun changement (le niveau est un choix d'Arnaud, ADR-0001).

## Preuve (critère de M8), faite le 2 décembre

- `product-spec` passée en automatique à 7 h 34, accords `editJiraIssue` et `createIssueLink`. Run `20261202-073708-product-spec-813d` : `A_VALIDER`, deux propositions `editJiraIssue` (IDT-19681, IDT-19682), deux questions non bloquantes. Geste automatique à 7 h 43 : suite `20261202-074308-product-spec-ae10`, `OK` en 2 min 20, deux appels `editJiraIssue`, aucun refus de permission.
- Seconde moitié (une écriture sans accord reste à demander) : prouvée par les tests de garde (`test/autonomy-run.test.ts`, `test/autonomy-rules.test.ts`), sur décision d'Arnaud. #44 fermée.
- Restes vus pendant la preuve : italique mal fermé sur RG-4 et RG-48 d'IDT-19682 ; les deux questions non bloquantes du run 813d (`ordre-mise-en-service`, qui bloque le Ready de l'US-1 et de l'US-3, et `suite-passage-v2`) sont sans réponse, l'automatique ne répondant qu'à un `A_REPONDRE` ; connecteur Atlassian sur le point d'accès V1 (retiré le 1er mars 2027).

## Preuve réelle (critère de M8) : mode opératoire

1. Écran Qualité ou fiche de `product-spec` : « Passer en automatique » (aucun accord Jira).
2. Lancer un run de `product-spec`. Attendu : il finit `A_REPONDRE`, sa page dit « Suite automatique partie », la suite porte « Décidé par iZy OS » ; si la suite finit `A_VALIDER` avec une création Jira, elle reste dans « À décider » (aucun accord).
3. Pour revenir en arrière : « Demander » sur la fiche, ou « Pause autonome » sur l'accueil.

## Ce qui reste

- La preuve réelle ci-dessus, puis #44 en Done.
- #9 (résumé d'un CR par iZy), dernière issue de M8.
- M9 reprend la pause comme interrupteur et ajoute le plafond de 10 runs automatiques par jour.
- Coût : chaque geste lit tous les `meta.json` de `runs/` (deux fois sous le verrou de la file) ; filtre par date de l'id à ajouter avant 5 000 runs.
- Worktree `C:\dev\agenticos-44` et copie de vérification `C:\dev\verif-44` à retirer.

## À savoir

- La copie OneDrive portait, avant la livraison, trois fichiers modifiés hors de cette session (1er décembre, 23 h 43 à 23 h 46 : `CLAUDE.md`, `.paul/SPECIAL-FLOWS.md`, `.impeccable/design.json`, renvoi de `/impeccable` vers `/impeccable:impeccable`, sans doute `/impeccable doctor`). Mis de côté le temps du `pull --ff-only` (stash), remis ensuite sans conflit : ils restent à commiter par qui les a faits.
- Le dépôt n'autorise pas la fusion automatique des PR ; la PR #141 a été fusionnée à la main après la CI verte.
