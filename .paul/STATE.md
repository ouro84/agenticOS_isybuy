---
description: "agenticOS_isybuy — current position and accumulated context"
type: ProjectState
about: "agenticOS_isybuy"
---

# Project State

## Project Reference

See: .paul/PROJECT.md (updated 2026-10-13)

**Core value:** Arnaud voit chaque échec d'agent dans la minute et retrouve n'importe quel CR en moins de 10 secondes, sans ouvrir PowerShell.
**Current focus:** V1 — Phase 2 (M1 Voir), plan 02-01 en audit

## Current Position

Milestone: V1 (v1.0.0)
Phase: 2 of 6 (M1 — Voir)
Plan: 02-01 créé, en attente d'audit
Status: PLAN created, ready for AUDIT then APPLY
Last activity: 2026-10-15 08:50 — grilling architecture M1, ADR-0010, plan 02-01 créé

Progress:
- Milestone: [██░░░░░░░░] 17%
- Phase 2: [░░░░░░░░░░] 0%

## Loop Position

Current loop state:
```
PLAN ──▶ APPLY ──▶ UNIFY
  ✓        ○        ○     [Plan 02-01 créé, audit à faire]
```

## Accumulated Context

### Decisions

Journal complet dans PROJECT.md (Key Decisions). Récentes :

| Decision | Phase | Impact |
|----------|-------|--------|
| ADR-0009 : attente du worker, `--detach`, codes 0/1/2/3 | Phase 1 | Contrat du CLI pour serveur et tâches planifiées |
| Instantané d'action dans meta.json, exécuté tel quel | Phase 1 | Le serveur M1 lit l'action depuis le run, pas depuis le registre |
| Transcript claude = événements stream-json horodatés | Phase 1 | Base du suivi en direct SSE (M1, R28) |
| Enterprise plan audit à chaque plan | Init | `/paul:audit` entre PLAN et APPLY |
| ADR-0010 : un seul écrivain par fichier (`meta.json` au worker, `marks.json` au serveur), orphelins au boot, schemaVersion | Phase 2 grilling | Serveur sans écriture sur meta.json ; M2 Stop par `stop.request` ; M5 `notifiedAt` |
| Brief : action `brief-etat` (claude -p + ArtifactData, spike OK 0,15 $) ; carte depuis l'action cloud-trigger (`url`, `schedule`) | Phase 2 grilling | Aucune constante brief dans le code ; 02-04 |
| Journal AgentPO : adaptateur de transition, config `legacy_journal` en données (actions.yaml racine faute d'écrire AgentPO), dédoublonnage par chevauchement | Phase 2 grilling | Proposition à appliquer côté AgentPO ; retrait en M5 |
| Markdown par react-markdown + remark-gfm, jamais de HTML brut ; garde Host/Origin dès M1 | Phase 2 grilling | Protège « Autoriser et continuer » (M3) contre un CR piégé |

### Deferred Issues

| Issue | Origin | Effort | Revisit |
|-------|--------|--------|---------|
| Capture PowerShell 5.1 : accents corrects seulement avec OutputEncoding UTF-8 | 01-01 | S | Ligne de commande des tâches planifiées (01-02 / M5) |
| Arg de script commençant par `-` lié comme paramètre PowerShell | 01-02 | S | M2, paramètres libres depuis le dashboard |
| Pid réutilisé, CR non plafonné, enfant survivant à un crash du worker | Audit 01-02 | M | M2 (Stop, file) |
| PRD §1 : « graphe en erreur depuis le 2 octobre » démenti par le journal | 01-02 | S | Prochaine retouche du PRD |
| Hooks utilisateur (caveman) actifs dans les runs `-p` : style du CR | 01-03 | S | Décision d'Arnaud, hors AgenticOS |
| Consigne audit-hygiene demande d'écrire dans journal/routines/ : PARTIEL sous AgenticOS | Phase 1 | S | M5, ou avant si les audits passent par AgenticOS |
| Bash/PowerShell de l'agent refusés (analyse de résultats Jira) : candidats allowedTools | Phase 1 | S | M3 |

### Git State

Last commit: 753d2ae (poussé)
Branch: main
Feature branches merged: none

### Blockers/Concerns

None yet.

## Session Continuity

Last session: 2026-10-15 (session autonome, issue #14)
Stopped at: Plan 02-01 créé
Next action: /paul:audit .paul/phases/02-voir/02-01-PLAN.md puis /paul:apply
Resume file: .paul/phases/02-voir/02-01-PLAN.md
Session issue: #14 (In progress)

---
*STATE.md — Updated after every significant action*
