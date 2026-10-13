---
phase: 01-socle-execution
plan: 02
subsystem: infra
tags: [node24, child_process, powershell, windows, cli, runs]

requires:
  - phase: 01-socle-execution (01-01)
    provides: "loadRegistry, schéma Action, CLI agenticos actions"
provides:
  - "agenticos run <action> [--<param> valeur] [--detach], agenticos show <id>"
  - "runs/<id>/ : meta.json (instantané d'action, invocation, statut), transcript.jsonl, report.md"
  - "Worker détaché, runner script (.ps1, .exe), timeout avec arrêt de l'arbre de process"
  - "ADR-0009 : attente par défaut, codes 0/1/2/3, statut d'un script, args par l'environnement"
affects: [01-03 runner claude (se branche dans worker.ts), M1 serveur (lit runs/, markOrphan), M2 Stop (killTree), M5 bascule des tâches planifiées]

tech-stack:
  added: []
  patterns:
    - "Écriture de meta.json : fichier temporaire puis renommage, nouvelles tentatives sur verrou OneDrive"
    - "report.md écrit avant le statut final de meta.json"
    - "Binaires appelés par chemin absolu (process.execPath, powershell.exe, taskkill.exe)"
    - "Aucune donnée variable dans une ligne de commande : args en JSON dans l'environnement"

key-files:
  created: [docs/adr/0009-run-attend-le-worker-detache.md, src/runs/store.ts, src/runs/launch.ts, src/runs/worker.ts, src/runners/script.ts]
  modified: [src/cli.ts, CLAUDE.md, .gitignore]

key-decisions:
  - "Codes de sortie de run : 0 OK, 1 technique, 2 usage (aucun run créé), 3 verdict non OK"
  - "Le worker exécute l'instantané stocké dans meta.json, jamais le registre relu"
  - "Une action cloud-trigger lancée finit en ECHEC (lecture seule), pas en erreur d'usage"

patterns-established:
  - "Un run a toujours ses trois fichiers, même sans sortie"
  - "Tout lecteur d'un run EN_COURS applique markOrphan"

duration: ~75min
started: 2026-10-13T15:30:00+02:00
completed: 2026-10-13T16:45:00+02:00
description: "agenticos run : worker détaché qui écrit runs/<id>/, attente ou --detach, runner script sans injection, timeout qui tue l'arbre ; validé sur le vrai rafraichissement-graphe"
type: Summary
about: "agenticOS_isybuy"
---

# Phase 1 Plan 02 : `agenticos run` et runner script — Summary

**`agenticos run rafraichissement-graphe` a remplacé la tâche planifiée sur un vrai run : OK en 204 s, concordant avec le journal AgentPO (`graphe OK 202s`), avec un CR, un meta.json reconstructible et un code de sortie fiable pour le Planificateur.**

## Performance

| Metric | Value |
|--------|-------|
| Duration | ~75 min |
| Tasks | 3 sur 3 (2 auto, 1 checkpoint approuvé) |
| Files | 12 créés, 3 modifiés (hors fixtures et .paul) |
| Tests | 39 au total (13 unitaires runs, 10 intégration run), tous verts |

## Acceptance Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| AC-1 : Run réussi, CR complet | Pass | Trois fichiers, frontmatter complet, transcript horodaté par flux |
| AC-2 : STATUT et code de sortie | Pass | PARTIEL → code 3 ; exit 4 → ECHEC « code de sortie 4 », code 1 ; stderr dans « Erreurs » |
| AC-3 : Timeout | Pass | TIMEOUT à 2 s, script et petit-enfant PowerShell morts (vérifié par pid) |
| AC-4 : Détachement | Pass | Retour en 540 à 730 ms (node seul : 440 ms) ; CLI tué, run fini OK |
| AC-5 : Paramètres | Pass | path absolu, défaut appliqué ; inconnu, requis manquant, action inconnue → code 2 sans run créé |
| AC-6 : Échecs techniques tracés | Pass | cwd absent, extension non gérée, cloud-trigger : ECHEC avec CR ; worker mort → ECHEC |
| AC-7 : Écritures sûres | Pass | Atomique, aucun fichier temporaire résiduel |
| AC-8 : Indépendant du PATH | Pass | Depuis `C:\` avec PATH = System32 : OK, accents intacts |
| AC-9 : Sans injection | Pass | `it’s ‘a’ ; $(calc) `n "q" 'x'` reçu tel quel en un seul argument |
| AC-10 : Lancement interrompu ou concurrent | Pass | EN_COURS sans pid depuis 2 min → « worker jamais démarré » ; 2 runs parallèles distincts |
| AC-11 : Reconstructible | Pass | Registre modifié après `--detach` : l'instantané tourne ; invocation enregistrée |

## Verification Results

- `npm test` : 39 tests, 0 échec ; `tsc --noEmit` : aucune erreur
- Relecture de `runners/script.ts` : `-Command` reçoit la constante `BOOTSTRAP`, aucune valeur de paramètre
- Run réel (checkpoint) : `20261013-161741-rafraichissement-graphe-1681`, OK, 204 s, invocation `cwd: C:\`, `detached: false` ; journal AgentPO `16:17:44 DEBUT` / `16:21:06 OK 202s`

## Files Created/Modified

| File | Change | Purpose |
|------|--------|---------|
| `docs/adr/0009-run-attend-le-worker-detache.md` | Created | Décision d'attente, codes, statut script, args par l'environnement |
| `CLAUDE.md` | Modified | Invariant « Un seul chemin d'exécution » cite ADR-0009 |
| `.gitignore` | Modified | `runs/` → `/runs/` (voir écarts) |
| `src/cli.ts` | Modified | `run`, `show`, `__worker`, main asynchrone |
| `src/runs/status.ts` | Created | Statuts, codes de sortie, lecture de la ligne STATUT |
| `src/runs/params.ts` | Created | Validation, substitution, instantané d'action |
| `src/runs/store.ts` | Created | runs/<id>/, écriture atomique, finishRun, markOrphan |
| `src/runs/report.ts` | Created | Rendu de report.md |
| `src/runs/launch.ts` | Created | Création, démarrage du worker, attente |
| `src/runs/worker.ts` | Created | Exécution de l'instantané, état final garanti |
| `src/runners/script.ts` | Created | .ps1 par amorce constante, .exe direct, lecture ligne à ligne, timeout |
| `src/runners/kill.ts` | Created | `taskkill /T /F` par chemin absolu |
| `test/runs.test.ts`, `test/run-cli.test.ts`, `test/fixtures/scripts/**` | Created | 23 tests |

## Decisions Made

| Decision | Rationale | Impact |
|----------|-----------|--------|
| Amorce PowerShell `[object[]](ConvertFrom-Json …)` + garde `$null` | Testé à la main : `@(… \| ConvertFrom-Json)` imbriquait le tableau (PS 5.1), `[]` donnait `$null` | Args passés un par un, y compris liste vide et élément unique |
| Le worker écrit lui-même son pid en démarrant | Évite qu'une écriture du lanceur et du worker s'écrasent | meta.json cohérent sans verrou |
| Délai de grâce de 3 s sur les flux après la fin du process | Un petit-enfant peut garder stdout ouvert et bloquer `close` | Le worker ne reste jamais suspendu sur un tube |
| Cause de STATUT nettoyée des `*` et `_` finaux | Les agents mettent parfois la ligne en gras | Cause lisible |

## Deviations from Plan

### Summary

| Type | Count | Impact |
|------|-------|--------|
| Auto-fixed | 3 | Dont un bloquant pour le commit |
| Scope additions | 0 | — |
| Deferred | 3 | Notés ci-dessous et dans STATE.md |

### Auto-fixed Issues

**1. `src/runs/` ignoré par git**
- **Found during:** UNIFY (git status)
- **Issue :** la règle `runs/` du `.gitignore` existant ignorait aussi `src/runs/` : le cœur du run n'aurait jamais été commité.
- **Fix :** `/runs/`, ancré à la racine. Seul changement du fichier, commentaire conservé.
- **Verification :** `git check-ignore` ignore `runs/x`, plus `src/runs/store.ts`.

**2. `transcript.jsonl` absent quand le script n'écrit rien**
- **Found during:** checkpoint réel (Update-Graph.ps1 écrit dans son propre fichier)
- **Fix :** fichier créé vide par `createRun` ; test ajouté.

**3. Cause de STATUT avec `**` final**
- **Found during:** Task 1 (tests)
- **Fix :** regex qui retire `*`, `_` et espaces en fin de ligne.

### Deferred Items

- Un arg de script qui commence par `-` est lié comme nom de paramètre PowerShell (splatting). Pas d'exécution de code ; à trancher quand un paramètre libre alimentera un script (M2).
- CR vide pour un script qui journalise ailleurs : lien vers le fichier produit par `outputs` (R14, 01-03).
- PRD section 1 : « rafraichissement-graphe en erreur depuis le 2 octobre » est démenti par le journal (OK le 9 et le 13). À corriger dans le PRD.

## Issues Encountered

| Issue | Resolution |
|-------|------------|
| Remplacement Python de `\n` qui a cassé deux littéraux de `cli.ts` | Corrigé à la main, typecheck vert |

## Next Phase Readiness

**Ready :**
- `worker.ts` a un `case 'claude'` prêt à recevoir le runner de 01-03 ; meta.json a déjà `costUsd`, `sessionId`, `parentRunId`, `childPid`.
- `markOrphan` et le format de runs/ sont ceux que le serveur M1 relira.

**Concerns :**
- Réutilisation de pid par Windows, CR non plafonné, enfant survivant à un crash du worker : différés par l'audit, à reprendre avec Stop (M2).

**Blockers :** aucun.

Skill audit : aucun skill requis (pas d'interface).

---
*Phase: 01-socle-execution, Plan: 02*
*Completed: 2026-10-13*
