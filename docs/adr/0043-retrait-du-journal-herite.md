# ADR-0043 — Retrait du journal hérité d'AgentPO

Statut : Acceptée · 30 novembre 2026

Issue #6 (M5, R23), décision d'Arnaud du 30 novembre 2026. Retire l'adaptateur de transition prévu par ADR-0001 et R17, et ce qu'en tiraient ADR-0010 (marques `state/legacy-marks.json`), ADR-0013 (`legacy_journal` non rechargé), ADR-0018 (dernier résultat « journal hérité compris »), ADR-0034 (`legacySummary`) et ADR-0039 (entrées héritées hors jauges). Ces ADR restent valables pour tout le reste.

## Contexte

Pendant la transition, le dashboard lisait en lecture seule `AgentPO\journal\routines\_execution.log`, écrit par l'ancien lanceur `Invoke-Routine.ps1`, pour montrer les routines qui ne passaient pas encore par `agenticos run`. La configuration vivait dans le bloc `legacy_journal` du `actions.yaml` racine ; les entrées portaient un id `legacy:…`, leurs marques de lecture vivaient dans `state/legacy-marks.json`, et un dédoublonnage par chevauchement les cachait quand un run AgenticOS couvrait la même exécution.

Les cinq tâches `\AgentPO\` lancent `agenticos run` depuis le 24 novembre 2026. Chacune a eu son passage réussi par le Planificateur, le dernier le 30 novembre (`fin-de-sprint`, `20261130-124502-fin-de-sprint-9817`). `Invoke-Routine.ps1` est supprimé côté AgentPO depuis le 27 novembre (ouro84/agentpo#94). Plus rien n'écrit d'entrée que l'adaptateur doive montrer : seul `Update-Graph.ps1` écrit encore dans `_execution.log`, et sa routine passe déjà par `agenticos run`.

Le code de transition touchait une quarantaine de fichiers (registre, serveur, marques, recherche, interface, tests) : chaque route qui prend un id devait écarter `legacy:`, chaque vue porter un champ `legacy`.

## Décision

- **Tout retirer** : le bloc `legacy_journal` du `actions.yaml` racine, l'adaptateur `src/providers/agentpo-journal.ts`, la clé `legacy_journal` du registre (`MANIFEST_KEYS`, `Registry.legacyJournals`, avertissement « redémarrage nécessaire »), la sonde `events:journal`, les marques héritées (`markLegacy`, `legacyMarks`), la source héritée de la recherche, le champ `legacy` des réponses de l'API et de l'interface, les ids `legacy:` du CLI (`--replay-of`, `continue`), les tests et fixtures du journal.
- **Un manifeste qui déclare encore `legacy_journal`** reçoit le traitement de toute clé inconnue : aucun cas particulier.
- **Un id `legacy:…`** est un id invalide comme un autre : 404 ou refus d'usage, selon la route.
- **Ce qui ne servait qu'aux entrées héritées part avec elles** : `state/server.json` et sa date `firstStartedAt` (lecture implicite des entrées anciennes), l'erreur de santé `state:server`, les champs `legacy`, `skipped` et `warnings` de `/api/health`, le champ `reportError` d'un détail de run. Le serveur crée lui-même le dossier `state/` au démarrage, que `MarksStore` créait.
- **Les fichiers restent** : `_execution.log` et les rapports d'AgentPO ne sont pas touchés (ils appartiennent au fournisseur) ; `state/legacy-marks.json` et `state/server.json` ne sont plus lus ni écrits, et ne sont pas supprimés par le code.

## Conséquences

- L'historique du dashboard ne montre plus les exécutions des routines d'avant le 24 novembre 2026. Leurs comptes rendus restent dans `AgentPO\journal\routines\` et leurs sorties.
- « Dernier résultat » d'une action planifiée (ADR-0018) ne vient plus que des runs AgenticOS ; « Rejouer » ne s'offre plus sur une entrée héritée.
- Le format `agentpo-execution-log`, qu'ADR-0026 rangeait parmi les noms à revoir en M10, disparaît avec l'adaptateur.
- ADR-0001 n'a plus d'exception : aucun code n'est propre à AgentPO.
- Un dossier `state/` que le serveur ne peut pas créer n'est signalé que dans la console, plus dans `/api/health` (l'erreur `state:server` venait de `server.json`). Son seul écrivain restant est le journal de débogage de la sonde du login (`claudeDebugLog`), qui se perd alors sans signal au dashboard : risque accepté, l'option ne sert qu'au diagnostic.
