# #7 — Runs cloud rapatriés : plan court

**But :** une action marquée `cloud: true` par son fournisseur tourne sur claude.ai pendant que le poste est éteint (collecte du contexte à 07:30), puis revient dans iZy OS comme un run ordinaire : CR, statut, blocs, « À décider ».

**Spec :** ADR-0056 (D350 à D369, spike des 3 et 4 décembre 2026, `7-grilling.md`) ; PRD § 6.23 (R191 à R200) ; ADR-0002, 0003, 0005, 0009, 0015, 0018, 0026, 0050, 0053.

**Branches :** AgenticOS `feat/7-cloud` (worktree `C:\dev\agenticos-7`, tiré d'`origin/main`) ; AgentPO `feat/7-cloud` (worktree `C:\dev\agentpo-7`, tiré d'`origin/master`, PR sur `master`, fusionnée après la livraison de l'OS).

**Maquette :** `docs/design/cloud-7/maquette.html`, validée par Arnaud avant le lot 8.

## Lots (tests d'abord)

1. **Registre** — `src/registry/schema.ts`, `load.ts` : clé `cloud` (booléen) ; règles d'éligibilité de R191 avec raison au chargement (R4) ; `cloudDropPage` absente = clé ignorée. Tests : chaque règle refuse seule ; une action sans `cloud` reste identique.
2. **Configuration** — `src/config.ts`, `config.example.yaml` : `cloudDropPage` (URL `https://claude.ai/artifact/…`, défaut absent), `cloudPackTime` (`HH:MM`, 16:00), `cloudDrivePath` (chemin du dossier d'état vu depuis la racine du OneDrive ; défaut déduit de `stateDir` relatif à `%OneDriveCommercial%` ou `%OneDrive%`), `cloudModelIds` (alias vers id complet). Tests de validation et de défaut.
3. **Composition de la consigne, pure** — extraire de `runClaude` la composition de l'entrée standard et du prompt système (`composeClaudeInput`) ; `runClaude` l'appelle, octet pour octet (`test/fixtures/m5/` inchangé). Tests : même sortie qu'avant sur les actions de fixture.
4. **Paquet** — `src/cloud/pack.ts`, commande `agenticos cloud paquet [<action>]` : lecture de la consigne et des fichiers du skill sur `origin/HEAD` du fournisseur (`git fetch` non bloquant, `git show`) ; copie de travail avec avertissement hors git ; sha256 par fichier et du paquet ; refus d'un `{{now}}` ; écriture atomique `state/cloud/<action>.json`, seul écrivain ; verrou. Tests sur un dépôt git temporaire.
5. **Routine préparée** — `src/cloud/routine.ts`, `prompts/cloud-routine.md`, commande `agenticos cloud preparer <action> --horaire "<cron>"` : corps de `RemoteTrigger create` (nom, `CRON_TZ=Europe/Paris`, modèle, environnement, connecteurs et `permitted_tools` déduits d'`allowedTools`, prompt mince) dans `state/cloud/<action>.routine.json`. Horaire validé (5 champs, motif fermé). Tests.
6. **Import d'un dépôt** — `src/cloud/depot.ts`, `agenticos run <action> --depot <rid>:<docId>` et `--passage <rid>:<sessionId>` : ids validés par motif, fichier relu depuis le dossier du run de rapatriement (chemin déduit des ids), revalidé (forme, `cr` ≤ 256 Ko, action éligible, préfixe d'id) ; doublon sous le verrou de la file sur 90 jours (code 4) ; `createRun` avec `meta.cloud`, `depot.json` copié ; exclusions (`--replay-of`, `--questions-from`, `--declencheur`, paramètres). Worker : mode import sans agent, CR déposé = message final, même post-traitement que le cas `claude` (factoriser). `--passage` : PANNE « dépôt absent » avec le message final du journal. **Tests de garde :** id hors motif, chemin qui sort du dossier, dépôt d'une autre action, action non éligible, doublon, CR géant, bloc `questions` et `pieces` traités comme en local ; un run sans `--depot` identique à l'octet.
7. **Rapatriement** — action de l'OS `cloud-rapatrier` (`actions.yaml`, `prompts/cloud-rapatrier.md`, Haiku, `ArtifactData` + `RemoteTrigger`, écriture ouverte au seul dossier `depots/` du run, `fournit: depots`), silencieuse (R183) ; worker : relecture des dépôts, lancements `--depot` un par un, passages sans dépôt (72 h) en `--passage`, `cloud.json` (routines `iZy OS · *`). Santé : `cloud-rapatriement` (48 h) et `cloud-routine`. `Install-RoutineTask.ps1 -AtLogOn` (ouverture de session en plus de l'heure), tâches `cloud-paquet` (16:00) et `cloud-rapatrier` (ouverture + 07:45). Preuve de la règle d'écriture `out_dir` par un run réel (`permission_denials`).
8. **Interface** (maquette validée) — marque « Cloud » (historique, page du run : tourné le, paquet du) ; routine sur la fiche d'une action `cloud: true` (horaire, active, dernier passage, ou « pas de routine ») ; bouton « Rapatrier ». Vérification à 1440 et 375 px et en sombre, sur données factices (`AGENTICOS_CONFIG` temporaire).
9. **AgentPO** (`C:\dev\agentpo-7`) — `cloud: true` sur `collecte-contexte` ; consigne vérifiée sans PowerShell ni chemin Windows.
10. **Docs** — guide utilisateur (runs cloud, paquet, routine, rapatriement, mise en route en trois gestes), `config.example.yaml`, CLAUDE.md (invariant du paquet et de `--depot`).

## Fin

Revue opus du diff et de sécurité (import d'un texte venu du cloud, chemins, ligne de commande), corrections, `npm run ci` lancé seul, veille bloquée, une PR, Auto-fix, fusion par merge commit. Avec Arnaud en session : page de dépôt réelle, routine « iZy OS · collecte-contexte » approuvée, `cloudDropPage` posée. Livraison hors créneaux, puis preuve : passage réel de 07:30 poste éteint ou serveur arrêté, rapatrié au réveil.
