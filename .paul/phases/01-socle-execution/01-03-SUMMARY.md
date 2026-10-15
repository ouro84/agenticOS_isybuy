---
phase: 01-socle-execution
plan: 03
subsystem: infra
tags: [claude-code, stream-json, permissions, outputs, runner]

requires:
  - phase: 01-socle-execution (01-02)
    provides: "worker détaché, runs/<id>/, finishRun, runner script"
provides:
  - "Runner claude : claude.exe sans shell, préambule + consigne par stdin, flux stream-json au transcript"
  - "CR avec coût, session_id, permissions refusées, fichiers produits"
  - "prompts/_statut.md : préambule de l'OS (ADR-0005)"
  - "outputs (R14) pour les deux runners, globs validés au chargement"
affects: [M1 serveur (transcript claude pour le suivi en direct), M3 (permission_denials, --resume sur sessionId), M5 bascule (consigne et chemin du CR)]

tech-stack:
  added: []
  patterns:
    - "runProcess commun : spawn sans shell, readline UTF-8, timeout + killTree, écouteur d'erreur sur stdin"
    - "Le result de claude fait foi ; le code de sortie n'est lu qu'en son absence"
    - "Faux claude rejouant des scénarios stream-json réels pour tester sans tokens"

key-files:
  created: [prompts/_statut.md, src/runners/claude.ts, src/runners/process.ts, src/runners/outputs.ts]
  modified: [src/runs/worker.ts, src/runs/store.ts, src/runs/report.ts, src/runs/params.ts, src/runs/status.ts, src/runs/launch.ts, src/registry/load.ts, src/runners/script.ts, ../AgentPO/.agenticos/actions.yaml]

key-decisions:
  - "La consigne prompt_file est lue au lancement et stockée dans l'instantané"
  - "Statut d'un agent lu sur la seule première ligne non vide (R13), celui d'un script sur les 5 premières (ADR-0009)"
  - "Préambule de l'OS = texte d'AgentPO pour OK / PARTIEL / PANNE ; A_VALIDER attendra M3"

patterns-established:
  - "Tout chemin d'échec d'un runner finit en ECHEC avec sa cause, jamais en « worker disparu »"
  - "Les écritures refusées sont des preuves : copiées dans meta.json et listées dans le CR"

duration: ~70min (hors run réel de 7 min)
started: 2026-10-13T17:00:00+02:00
completed: 2026-10-15T07:50:00+02:00
description: "Runner claude en stream-json avec coût, session et permissions refusées tracés ; outputs en liens ; vrai audit-hygiene en 423 s, critère de sortie de M0 atteint"
type: Summary
about: "agenticOS_isybuy"
---

# Phase 1 Plan 03 : Runner claude — Summary

**`agenticos run audit-hygiene`, lancé depuis `C:\`, a produit en 423 s un CR identique sur le fond à celui d'`Invoke-Routine.ps1`, avec en plus statut, coût (3,99 $), `session_id`, transcript de 291 événements et trois écritures refusées rendues visibles.**

## Performance

| Metric | Value |
|--------|-------|
| Duration | ~70 min de travail, 7 min de run réel |
| Tasks | 3 sur 3 (2 auto, 1 checkpoint approuvé) |
| Tests | 54 au total (11 runner claude, 4 outputs), tous verts |

## Acceptance Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| AC-1 : Run claude complet | Pass | OK, sessionId, costUsd, childPid, transcript ordonné et horodaté, frontmatter renseigné |
| AC-2 : Consigne par stdin | Pass | stdin = préambule + ligne vide + consigne substituée ; aucune valeur dans les arguments ; instantané dans meta.json |
| AC-3 : Arguments et permissions | Pass | Arguments exacts ; aucun contournement ni `shell: true` dans `src/` (grep vide) |
| AC-4 : Verdicts et échecs | Pass | INCONNU (code 3), is_error → ECHEC « error_max_turns », sans result → ECHEC + stderr, introuvable, TIMEOUT |
| AC-5 : Fichiers produits | Pass | Récent listé, ancien exclu, lien encodé, glob absolu ou `..` refusé (ligne exacte) ; vérifié sur les journaux réels du graphe |
| AC-6 : Critère de sortie M0 | Pass | Statut, durée, coût, session_id ; mêmes sections que hygiene-2026-10-13-1419.md |
| AC-7 : Pas de mort silencieuse | Pass | EPIPE (consigne de 2 Mo), préambule absent, APPDATA absent : vraie cause dans le CR |
| AC-8 : Refus tracés | Pass | Faux claude et run réel : 3 refus (Bash, PowerShell, Write) dans meta.json et le CR |

## Verification Results

- `npm test` : 54 tests, 0 échec ; `tsc --noEmit` : aucune erreur
- `grep -rn "bypassPermissions\|dangerously\|permission-mode\|shell: true" src/` : vide
- Run réel `20261015-073636-audit-hygiene-b130` : PARTIEL, 423 s, 3,99 $, invocation `cwd: C:\`

## Files Created/Modified

| File | Change | Purpose |
|------|--------|---------|
| `prompts/_statut.md` | Created | Préambule de l'OS |
| `src/runners/claude.ts` | Created | Exécutable, arguments, lecture du flux, result |
| `src/runners/process.ts` | Created | Mécanique commune des runners (hors liste du plan, voir écarts) |
| `src/runners/outputs.ts` | Created | Collecte des fichiers produits |
| `src/runners/script.ts` | Modified | Passe par runProcess |
| `src/runs/worker.ts` | Modified | Case claude, outputs, issue de run par runner |
| `src/runs/store.ts` | Modified | TranscriptEvent en union, permissionDenials, outputs, finishRun avec annexes |
| `src/runs/report.ts` | Modified | Sections « Permissions refusées » et « Fichiers produits » |
| `src/runs/params.ts` | Modified | Lecture de prompt_file au lancement |
| `src/runs/status.ts` | Modified | Nombre de lignes examinées en paramètre |
| `src/runs/launch.ts` | Modified | Consigne illisible au lancement : code 2, aucun run |
| `src/registry/load.ts` | Modified | Validation des globs outputs |
| `test/claude-runner.test.ts`, `test/outputs.test.ts`, `test/fixtures/fake-claude.mjs`, `test/fixtures/claude/**`, `test/fixtures/scripts/produit.ps1` | Created | 15 tests |
| `../AgentPO/.agenticos/actions.yaml` | Modified | outputs du graphe (agentpo#54, commit 4015233) |

## Decisions Made

| Decision | Rationale | Impact |
|----------|-----------|--------|
| Factoriser la mécanique de process dans `process.ts` | Demandé par le plan ; l'écouteur EPIPE et le délai de grâce servent aux deux runners | Un seul endroit à corriger pour Stop (M2) |
| HTML-comment d'en-tête gardé dans le préambule | Renvoie à ADR-0005 pour qui lit le fichier ; sans effet observé sur l'agent | À retirer si un agent le recopie |

## Deviations from Plan

### Summary

| Type | Count | Impact |
|------|-------|--------|
| Auto-fixed | 1 | Typage du test claudeArgs |
| Scope additions | 1 | `src/runners/process.ts` hors liste |
| Deferred | 2 | Consigne AgentPO et chemin du CR ; HTML-comment du préambule |

### Auto-fixed Issues

**1. Test `claudeArgs` refusé par le typecheck** (`as const` donnait des tableaux readonly) : objet typé `ClaudeAction` directement.

### Deferred Items

- **Consigne audit-hygiene et chemin du CR.** Lancée par AgenticOS, la routine finit en PARTIEL : l'agent veut écrire son rapport dans `journal/routines/hygiene-*.md`, ce que faisait le lanceur PowerShell. Écriture refusée, agent honnête. À régler dans la consigne AgentPO (ne plus demander d'écrire, ou pointer vers le CR AgenticOS) à la bascule M5, ou avant si Arnaud lance déjà ses audits par AgenticOS.
- **Refus Bash et PowerShell de l'agent.** L'agent a voulu analyser des résultats Jira volumineux enregistrés dans `~/.claude/projects/.../tool-results/`. Refusés en `-p` comme sous `Invoke-Routine.ps1`. Candidats naturels à `allowedTools` de l'action, à décider avec M3.

## Next Phase Readiness

**Ready :**
- Le transcript contient chaque événement claude horodaté : base directe du suivi en direct par SSE (M1, R28).
- `sessionId` et `permissionDenials` sont dans meta.json : base de « Autoriser et continuer » (M3).

**Concerns :**
- Coût réel d'un audit : 3,99 $. Les jauges V1.x (#8) en auront besoin.

**Blockers :** aucun.

Skill audit : aucun skill requis (pas d'interface).

---
*Phase: 01-socle-execution, Plan: 03*
*Completed: 2026-10-15*
