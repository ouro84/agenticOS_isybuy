---
phase: 02-voir
plan: 04
subsystem: infra+server+web
tags: [brief, cloud-trigger, artifactdata, scheduled-task, powershell, onedrive]

requires:
  - phase: 02-voir (02-01 à 02-03)
    provides: "serveur, index, boîte CR, bus SSE web"
provides:
  - "Champs de manifeste url, schedule, state_of ; variable réservée {{now}} (snapshotAction)"
  - "Fournisseur brief-matinal : action cloud-trigger brief-matinal (url, schedule) et action claude brief-etat (ArtifactData, haiku, state_of)"
  - "GET /api/actions (liste blanche) avec stateRun ; cartes « Déclencheurs cloud » sur /"
  - "scripts/Install-StartupTask.ps1 (-Uninstall, -Verify, -TaskName, -Script) et scripts/Start-Server.ps1 : tâche \\AgenticOS\\serveur à l'ouverture de session"
  - "serve : arrêt sur disparition du process parent (AGENTICOS_PARENT_PID)"
affects: [M2 (survie des workers confirmée pour un spawn non détaché ; tâche du serveur à redémarrer après modification), M5 (planification de brief-etat lun/mer/ven 7h15 ; toasts), V1.x (#7 fire_trigger)]

tech-stack:
  added: []
  patterns:
    - "Le savoir fournisseur (URL, horaire, mapping d'état) vit dans le manifeste et la consigne, jamais dans src/ ni web/src"
    - "Une action qui rapporte l'état d'un autre système porte en verdict l'état observé (ADR-0005 précisée)"
    - "Tâche planifiée : powershell caché → node ; le serveur surveille le pid du powershell pour que Stop-ScheduledTask l'arrête"

key-files:
  created: [providers/brief-matinal/actions.yaml, providers/brief-matinal/consignes/brief-etat.md, scripts/Install-StartupTask.ps1, scripts/Start-Server.ps1, web/src/components/TriggerCards.tsx, web/src/triggers.css, test/fixtures/registry/champs/**]
  modified: [src/registry/schema.ts, src/registry/load.ts, src/runs/params.ts, src/server/app.ts, src/server/view.ts, src/server/serve.ts, actions.yaml, docs/adr/0005-contrat-cr-et-statuts.md, web/src/api.ts, web/src/hooks.ts, web/src/format.ts, web/src/components/InboxView.tsx, web/src/tokens.css, test/registry.test.ts, test/runs.test.ts, test/server.test.ts, test/fixtures/registry/serve/actions.yaml]

key-decisions:
  - "Le principal d'une tâche est rendu sans domaine par le Planificateur (« Arnaud ») : -Verify accepte les deux formes"
  - "Stop-ScheduledTask ne tue pas les enfants du powershell : Start-Server.ps1 passe son pid, serve s'arrête quand il disparaît ; les workers restent détachés"
  - "RestartCount 3 / PT1M n'a pas relancé le serveur après un Stop-Process (LastTaskResult 0xFFFFFFFF) : aucune supervision promise"
  - "GET /api/actions porte 9 clés (liste blanche + stateRun, null hors cloud-trigger)"

patterns-established:
  - "Preuve d'absence d'écriture d'un run = liste des tool_use du transcript"

duration: ~50 min (09:55 → 10:50 : registre et scripts en parallèle de 02-03, run réel, test de survie, séquence d'installation)
started: 2026-10-15T09:55:00+02:00
completed: 2026-10-15T10:50:00+02:00
description: "Brief matinal visible dans le dashboard par un run brief-etat (ArtifactData, lecture seule prouvée), cartes cloud-trigger, serveur démarré à l'ouverture de session par \\AgenticOS\\serveur : critère de sortie M1 atteint"
type: Summary
about: "agenticOS_isybuy"
---

# Phase 2 Plan 04 : Brief, tâche planifiée, critère de sortie — Summary

**Le dashboard servi par la tâche planifiée `\AgenticOS\serveur` montre 20 lignes (17 entrées AgentPO depuis le 30 septembre, dédoublonnées, + 3 runs AgenticOS), toutes ouvrables, et la carte « Brief matinal d'Arnaud » avec son lien et l'état lu par `brief-etat` (OK) : le critère de sortie M1 est atteint.**

## Performance

| Metric | Value |
|--------|-------|
| Tasks | 3 sur 3 (auto) |
| Tests | 324 (322 après 02-03), tous verts |
| Run réel | 1 (`brief-etat`, 35 s, 0,17 $) |

## Acceptance Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| AC-1 : url / schedule / state_of, /api/actions | Pass | Validation `new URL()`, schedule une ligne ≤ 120, `state_of` contrôlé après chargement (absent, non cloud-trigger, auto-référence, lecteurs multiples) ; `/api/actions` : clés exactes `id, label, params, provider, runner, schedule, stateOf, stateRun, url`, aucun chemin `X:\` ; greps `brief`, `8s67`, `6h52`, `trig_` vides dans `src/` et `web/src/` |
| AC-2 : run brief-etat | Pass | `20261015-101422-brief-etat-3ba6` : OK en 35 s, 0,165 $, `permissionMode default`, `permissionDenials: []` ; transcript : `ToolSearch select:ArtifactData` puis **un seul** `ArtifactData get meta/state` sur l'URL déclarée, rien d'autre ; `{{now}}` figé `2026-10-15T10:14:22+02:00 (jeudi)` ; valeurs brutes `runStatus ok`, `lastRunAt 2026-10-14T04:52:38Z` ≥ passage attendu (mercredi 6h52) → OK cohérent. Seule la branche OK est exercée. |
| AC-3 : cartes | Pass | Capture `captures/02-04-boite-carte-brief.jpg` : label, fournisseur, horaire, « Ouvrir » (`href` = url du manifeste, `noopener noreferrer`), « OK · état lu le jeu. 15 oct. 10:14 (il y a 27 min) », « Lire le CR » |
| AC-4 : tâche planifiée | Pass | Deux installations : exports XML identiques hors `RegistrationInfo`, `-Verify` 18 contrôles conformes ; `Start-ScheduledTask` → `/api/health` en 3,7 s ; pid écoutant 20892 ← `powershell.exe` ← `svchost.exe` (Planificateur) ; `state\serveur.out.log` avec en-tête (node v24.19.0) ; `state\serveur.pid` ; `-Uninstall` → 0 tâche, port libéré ; réinstallation → Running, health OK ; tâches `\AgentPO\*` : empreintes identiques avant/après |
| AC-5 : survie des workers | Pass (ADR-0002 tenue) | Tâche `\AgenticOS\test-survie` : `Stop-ScheduledTask` → tâche Ready, worker (pid 3904) et son script vivants, `meta.json` final OK à 08:17:45Z, 60 s après l'arrêt. Constat en plus : le node parent (enfant du powershell de la tâche) survit aussi → surveillance du parent ajoutée dans `serve.ts`, vérifiée à l'étape 7 (port libéré après `-Uninstall`). Pas d'ADR-0011 nécessaire. |
| AC-6 : critère de sortie M1 | Pass | Journal du 15 octobre : 22 lignes, 16 fins, 6 DEBUT (2 orphelins), 1 doublon masqué → 17 héritées ; `/api/runs` : `total 20` (17 + 3), `health.legacy 18`, `skipped 0`, les 20 ids répondent 200 ; serveur = celui de la tâche |
| AC-7 : {{now}} | Pass | `snapshotAction(action, values, now)` ; `checkPlaceholders` accepte `now` ; paramètre `now` → « nom réservé » |

## Verification Results

- `npm test` 324 ; `npm run typecheck` ; `npm run build` : verts.
- `HiberbootEnabled = 0` (relevé par l'audit) : démarrage rapide désactivé, règle du boot d'ADR-0010 valable.
- RestartCount : après `Stop-Process` du node, pas de relance en 130 s (`LastTaskResult 4294967295`, état Ready) : le Planificateur ne relance pas une action sortie en erreur « normalement ». Consigné, sans promesse (le plan le prévoyait).
- Endurance OneDrive : serveur de la tâche démarré à 10:40, `health.errors []` à 10:42 ; relevé final en fin de session dans STATE.md.
- Déclencheur d'ouverture de session : prouvé par la définition (XML) et `Start-ScheduledTask` ; la preuve réelle à la prochaine ouverture de session est une UAT d'Arnaud.

## Decisions Made

Voir `key-decisions`. ADR-0005 précisée (verdict d'une action qui rapporte un état).

## Deviations from Plan

| Type | Count | Impact |
|------|-------|--------|
| Auto-fixed | 2 | `-Verify` : principal sans domaine ; surveillance du parent (le test de survie a montré que `Stop-ScheduledTask` laisse les enfants vivre) |
| Scope additions | 2 | `state\serveur.pid` ; en-tête des logs imprimé par `node --import` (Start-Process tronque les fichiers de redirection) |
| Deferred | 5 | Voir ci-dessous |

### Deferred Items

- Lecture seule structurelle de `ArtifactData` (règle de permission fine ou hook) : à trancher avant que M5 planifie `brief-etat`.
- Branches PARTIEL / PANNE / running de la consigne non exercées (un seul run).
- Horaire du brief en trois copies (skill, déclencheur, manifeste + consigne) : dérive possible.
- Priorité 7 par défaut héritée par les workers (M2).
- Conflit de port entre `.claude/launch.json` (pane) et le serveur de la tâche : pour développer, `Stop-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur` puis `Start-ScheduledTask`.

## Next Phase Readiness

**Ready :** M1 fermé ; M2 peut lancer le CLI par `spawn` non détaché depuis le serveur (survie prouvée) ; `GET /api/actions` avec `params` prêt pour les formulaires.

**Concerns :** la tâche ne charge le code qu'une fois : chaque livraison demande un redémarrage de la tâche.

**Blockers :** aucun.

Skill audit : `/impeccable` chargé avant les cartes ✓

---
*Phase: 02-voir, Plan: 04*
*Completed: 2026-10-15*
