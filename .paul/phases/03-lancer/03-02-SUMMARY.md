---
phase: 03-lancer
plan: 02
subsystem: cli, worker, api, ui
tags: [queue, named-pipe, stop, taskkill, dedup]

requires:
  - phase: 03-lancer
    provides: POST /api/runs par le CLI, translateCliExit (03-01)
provides:
  - file d'attente portée par le worker, limite de 3 runs (AGENTICOS_MAX_RUNS), verrou par named pipe
  - anti-doublon dans le CLI (code de sortie 4, « Doublon <id> »), traduit en 409 par le serveur
  - Stop par stop.request (écriture unique), agenticos stop, POST /api/runs/:id/stop, kill seulement avant exit
  - vue d'un run : queued, queuePosition, stopRequestedAt ; dashboard « En file · n° N », Arrêter à confirmation
affects: [03-03 (clé de doublon d'une suite, file), M3 (runs liés), M5 (routines planifiées : file et doublon valent pour elles)]

key-files:
  created: [src/runs/queue.ts, src/runs/lock.ts, test/queue.test.ts, test/lock.test.ts, test/stop.test.ts, test/fixtures/lock-contender.mjs, web/src/components/Queue.tsx, web/src/components/StopButton.tsx]
  modified: [src/runs/store.ts, src/runs/launch.ts, src/runs/worker.ts, src/runners/process.ts, src/runners/kill.ts, src/runners/script.ts, src/runners/claude.ts, src/cli.ts, src/server/app.ts, src/server/launcher.ts, src/server/index.ts, src/server/view.ts, package.json]

key-decisions:
  - "ADR-0011 : pas de nouvel état ; run en file = EN_COURS + queuedAt ; startedAt = démarrage du runner"
  - "ADR-0011 amendée : verrou par named pipe Windows (la revue a prouvé une double possession avec le verrou par fichier)"
  - "npm test en --test-concurrency=4 ; fixture long à 10 s"

completed: 2026-10-16
description: "File d'attente et limite de 3 runs portées par le worker, anti-doublon dans le CLI (code 4), Stop par stop.request, visibles dans le dashboard"
type: Summary
about: "agenticOS_isybuy"
---

# Phase 3 Plan 02 : Stop, file, limite de 3 runs, anti-doublon — Summary

**Un 4e run attend « En file » et démarre dès qu'une place se libère ; un doublon est refusé par le CLI (code 4, 409 au dashboard) ; « Arrêter » tue l'arbre du run et le passe en ARRETE. Les trois règles valent pour tout appel de `agenticos run`.**

## Déroulé

| Étape | Qui | Résultat |
|---|---|---|
| Grilling | interrogateur Opus (47 questions) | ADR-0011, 6 erreurs de l'ébauche corrigées |
| Audit enterprise | Opus | 11 must-have, 13 fortement recommandés, 10 différés ; tâches redécoupées 1a, 1b, 2a, 2b, 3 |
| 1a + 1b (file, verrou, doublon) | Opus | 453 tests verts |
| 2a + 2b (Stop, routes, vue) | Opus | 479 tests |
| 3 (web) | Sonnet + impeccable | vu au navigateur (MAX=2 : 2 actifs, n° 1 et n° 2 en file ; Stop à deux appuis ; console vide) |
| Revue CLI/serveur | Opus distinct | **1 bloquant** (verrou), 2 importants, 5 mineurs |
| Correctifs | Opus | verrou par named pipe ; voir ci-dessous |
| Revue web | Opus distinct | voir ci-dessous |

## Acceptance Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| AC-1 : Limite et file | Pass | run-cli « AC-1 : 3 actifs, le 4e en file (position 1)… » ; durée sans attente de file |
| AC-2 : Pas de dépassement sous contention | Pass après correctif | run-cli « AC-2 : MAX=1, 5 CLI simultanés… » ; garantie réelle seulement avec le verrou par named pipe (voir Deviations) |
| AC-3 : Anti-doublon dans le CLI | Pass | code 4, `Doublon <id>`, deux CLI simultanés → un run ; 409 venu du CLI ; défaut `path` normalisé (correctif de revue) |
| AC-4 : Vivacité | Pass | tables pures de queue.ts, règles de délai de markOrphan, tête de file morte ignorée, autre machine ni comptée ni jugée |
| AC-5 : Stop | Pass | stop.test « run actif » (ARRETE en 0,7 à 2,9 s, arbre et worker morts), « run en file », « second stop », « id hors motif / worker mort », « minuteur et abandon désarmés dès exit », « sorti de lui-même → arrêt demandé trop tard » |
| AC-6 : Interface | Pass | navigateur : « En file · n° N », Arrêter → Confirmer l'arrêt (4 s), ARRETE, file qui avance en direct ; états « arrêt demandé » et « worker ne répond pas » vus par réponse simulée |

## Deviations from Plan

### Bloquant trouvé par la revue : double possession du verrou

Le verrou par fichier (`queue.lock`, jeton, péremption 30 s, cassage par renommage puis restitution) laissait deux porteurs sous charge : un attendant jugeait périmé un porteur qui venait de libérer et de sortir, renommait le verrou vivant d'un nouveau porteur puis le restituait ; entre les deux, un troisième le prenait (1 à 4 chevauchements sur 8 passes sur 12 sous charge, reproduction déterministe 5 fois sur 5 ; mesure par horloge QPC commune). L'audit avait accepté ce risque en le croyant de l'ordre de la microseconde. Correction : **named pipe Windows** `\\.\pipe\agenticos-queue-<empreinte>` (libuv le crée en première instance exclusive, l'OS le libère à la mort du porteur). ADR-0011 amendée le jour même.

### Autres correctifs de revue

- Un `meta.json` récent illisible en permanence ne fige plus la file (compté comme place occupée après 10 tours, signalé au transcript).
- Clé de doublon : valeurs `path` normalisées (défaut relatif résolu, casse ignorée sous Windows).
- Le worker relit le statut avant chaque écriture intermédiaire ; Stop avant le lancement du runner → durée nulle et CR exact ; Stop d'un run d'une autre machine → 409.
- Suite de tests : `--test-concurrency=4` (11 fichiers en parallèle lançant chacun PowerShell faisaient échouer les tests de délai) ; fixture `long` à 10 s.

### Hors périmètre, consigné

- Tests passés avant le correctif : 6 dossiers vides créés dans `%LOCALAPPDATA%\AgenticOS\locks` (puis 14) ; suppression bloquée par le contrôle de sécurité de l'agent, laissée à Arnaud. Avec le named pipe, plus aucun fichier de verrou.

## Verification Results

- `npm test` (`--test-concurrency=4`) : **485 tests, 485 réussis** (164 s), machine au calme, après tous les correctifs. Une passe de l'agent correcteur a donné 484/485 sur le test fragile connu `index` « 20 appends » (premier signal à 306 ms pour une borne de 300 ms), vert rejoué seul.
- `npm run typecheck`, `npm run build` : verts.
- Named pipe (sonde) : second `listen` en `EADDRINUSE` dans le même process et entre process ; nom libre 19 ms après `SIGKILL`, 1 ms après `taskkill /F`. `lock.test` : 13/13 sur 5 passes, dont 2 sous 8 process de charge CPU ; 8 process × 50 prises sans aucun chevauchement d'intervalles `hrtime`.
- Navigateur (serveur de test, MAX=2) : 2 actifs, « En file · n° 1 » et « n° 2 » ; Arrêter → Confirmer → ARRETE, la file avance sans rechargement ; double-clic sans effet (garde de 400 ms) ; focus conservé au passage file → actif.
- AC-4 : la partie « verrou périmé cassé, deux casseurs » du plan est remplacée par l'amendement d'ADR-0011 (named pipe) : tests « porteur tué → repris en moins de 1 s », « waitMs dépassé → LockTimeoutError ».
- Revue web (Opus distincte) : 0 bloquant, 2 importants et 5 mineurs corrigés.

## Next Phase Readiness

**Ready :** `duplicateKey` extensible (clé `continue:<parent>` de 03-03), file et Stop prêts pour les suites.

**Concerns :** un porteur du verrou vivant mais figé bloque la file jusqu'à sa mort (le CLI sort en 1 après 20 s).

---
*Phase: 03-lancer, Plan: 02 — Completed: 2026-10-16*
