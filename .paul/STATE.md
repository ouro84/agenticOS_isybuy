---
description: "agenticOS_isybuy — current position and accumulated context"
type: ProjectState
about: "agenticOS_isybuy"
---

# Project State

## Project Reference

See: .paul/PROJECT.md (updated 2026-10-13)

**Core value:** Arnaud voit chaque échec d'agent dans la minute et retrouve n'importe quel CR en moins de 10 secondes, sans ouvrir PowerShell.
**Current focus:** V1 — Phase 2 (M1 Voir), plan 02-01 unifié, 02-02 audité à appliquer

## Current Position

Milestone: V1 (v1.0.0)
Phase: 2 of 6 (M1 — Voir)
Plan: 02-01 complete ; 02-02 créé et audité
Status: Ready for APPLY 02-02
Last activity: 2026-10-15 09:20 — 02-01 unifié (serveur, index, journal AgentPO, dashboard), 162 tests

Progress:
- Milestone: [███░░░░░░░] 25%
- Phase 2: [███░░░░░░░] 25%

## Loop Position

Current loop state:
```
PLAN ──▶ APPLY ──▶ UNIFY
  ✓        ✓        ✓     [02-01 fermé ; 02-02 planifié et audité]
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
| 2026-10-15 : audit enterprise de 02-01 (14 must-have, 13 strongly recommended, 9 différés) et de 02-02 (14 / 14 / 9), verdicts conditionnellement acceptables | Phase 2 | Plans renforcés avant APPLY |
| Entrée héritée sans rapport lisible : 200 + `reportError`, jamais 404 ; pré-filtre d'id minimal, sécurité par résolution dans l'index | 02-01 revue | Tout id listé se résout |
| Marge de la règle du boot : 30 s ; index démarré après `listening` | 02-01 revue | NTP, second serve inoffensif |
| `A_VALIDER` lu sort de la boîte en M1 ; M3 ajoutera l'état « décidé » comme critère de boîte (readAt reste une marque de lecture pure) | 02-02 audit | À implémenter en M3 |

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
| `writeJsonAtomic`/`writeTextAtomic` bloquent la boucle d'événements (`Atomics.wait`, jusqu'à 10 s) quand le serveur marque un orphelin sous verrou OneDrive | 02-01 revue | S | 02-02 ou 02-03 : variante asynchrone côté serveur |
| Fenêtre worker entre `isFinal(readMeta())` et `updateMeta` (ms) ; `JournalCache` : DEBUT ouvert reste EN_COURS > 24 h si journal figé ; tick 2 s relit les dossiers en échec permanent | 02-01 revue | S | M2 (Stop) / 02-02 |
| `isInside`, `messageOf`, `FileStat` dupliqués (app.ts, index.ts, outputs.ts, agentpo-journal.ts) | 02-01 revue | S | Prochain plan qui touche ces fichiers |
| Démarrage rapide Windows : si `os.uptime()` ne repart pas de zéro après un arrêt, la règle du boot d'ADR-0010 ne couvre que les redémarrages (vérifié OK le 15 octobre) | 02-01 audit | S | ADR si un run reste EN_COURS après un arrêt |
| `node_modules` : 101 Mo dans OneDrive (React, Vite) | 02-01 | S | 02-04 : épinglage `attrib +P` |

### Git State

Last commit: voir `git log` (02-01 commité en fin de plan)
Branch: main
Feature branches merged: none

### Blockers/Concerns

None yet.

## Session Continuity

Last session: 2026-10-15 (session autonome, issue #14)
Stopped at: 02-01 unifié ; 02-02 planifié et audité ; 02-03 et 02-04 rédigés (non audités)
Next action: /paul:apply .paul/phases/02-voir/02-02-PLAN.md
Resume file: .paul/phases/02-voir/02-01-SUMMARY.md
Session issue: #14 (In progress)

---
*STATE.md — Updated after every significant action*
