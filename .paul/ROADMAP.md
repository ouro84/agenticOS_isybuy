---
description: "agenticOS_isybuy — milestone and phase structure"
type: Roadmap
about: "agenticOS_isybuy"
---

# Roadmap: agenticOS_isybuy

## Overview

Du socle d'exécution sans interface (M0) jusqu'à la bascule complète des routines AgentPO (M5), puis la V2 « Industrialiser » (M6 à M10), planifiée le 24 novembre 2026. Le socle passe avant l'interface, l'interface avant le soin visuel, mais le soin visuel fait partie de la V1. Chaque phase correspond à un jalon de `docs/roadmap.md` et à un milestone GitHub ; les exigences R1 à R31 renvoient au PRD.

## Current Milestone

**V2** « Industrialiser » (V1 v1.0.0 publiée le 24 novembre, M5 en observation)
Status: In progress
Phases: M6 livré le 24 novembre ; M7 livré le 1er décembre (#76 puis #133 en dernier ; #81 en Stand by pour deux vérifications d'usage) ; M8 en cours (#41, #42 livrées) ; M9 et M10 à venir

## Phases

| Phase | Name | Plans | Status | Completed |
|-------|------|-------|--------|-----------|
| 1 | M0 — Socle d'exécution | 3/3 | ✅ Complete | 2026-10-15 |
| 2 | M1 — Voir | 4/4 | ✅ Complete | 2026-10-15 |
| 3 | M2 — Lancer | 5/5 | ✅ Complete | 2026-11-17 |
| 4 | M3 — Décider | 1/1 | ✅ Complete | 2026-11-17 |
| 5 | M4 — Donner envie | 1/1 | ✅ Complete | 2026-11-17 |
| 6 | M5 — Basculer | 4/4 | In progress (critère de deux semaines d'usage, vers le 8 décembre) | - |
| 7 | M6 — Robustesse (V2) | 5/5 | ✅ Complete | 2026-11-24 |
| 8 | M7 — Sujets (V2) | 14/14 | ✅ Complete | 2026-12-01 |
| 9 | M8 — Décider et apprendre (V2) | 2/5 | In progress | - |
| 10 | M9 — Autonomie (V2) | - | Not started | - |
| 11 | M10 — Partage (V2) | - | Not started | - |

« Complete » veut dire : code livré sur `main`, testé, relu. Les recettes des phases 3 et 4 ont été validées par Arnaud le 23 novembre ; milestones et issues #3 et #4 fermés le 24 novembre. La phase 5 a été relue et fusionnée par Arnaud (pull request #19). Les phases 7 à 11 forment le jalon V2, qui démarre quand M5 est fini ; leurs issues (#31 à #51, plus #7, #8, #10, #30) sont dans le projet GitHub.

Livré hors jalon depuis le 18 novembre : suites qui prennent les droits du registre (#25, ADR-0022), suite autorisée sans fiche puis avec l'agent neutre (#27, ADR-0023 et 0024), bascule entre runs parallèles (#28), fournisseur AgentQA et action `qa-testabilite` (#26), écran de réponse aux questions et statut `A_REPONDRE` (#29, ADR-0025, plan `phases/hors-jalon/29-reponses-questions-PLAN.md`).

## Phase Details

### Phase 1: M0 — Socle d'exécution

**Goal:** Le CLI lance une action AgentPO et produit un CR au bon format, sans interface.
**Depends on:** Nothing (first phase)
**Research:** Likely (format `stream-json` de `claude -p`, détachement de process sous Windows)

**Scope:**
- Lecture du registre `actions.yaml` avec `include:` (R1, R4)
- `agenticos run` en process détaché, runners `claude` et `script` (R5, R6, R9)
- Préambule `_statut.md`, `runs/<id>/` avec `report.md`, `meta.json`, `transcript.jsonl` (R12, R13, R14)
- Manifeste `AgentPO/.agenticos/actions.yaml` avec les 4 routines

**Exit:** `agenticos run audit-hygiene` produit un CR avec statut, durée, coût et `session_id`, identique sur le fond à ce que produit `Invoke-Routine.ps1`.

**Plans:**
- [x] 01-01: Registre des actions (`actions.yaml` + include, validation, `agenticos actions`, manifeste AgentPO)
- [x] 01-02: `agenticos run` détaché (attente + `--detach`), runner `script`, `runs/<id>/`, timeout, ADR-0009
- [x] 01-03: Runner `claude` stream-json, préambule `_statut.md` de l'OS, checkpoint réel `audit-hygiene`

### Phase 2: M1 — Voir

**Goal:** Serveur et première interface pour relire et suivre.
**Depends on:** Phase 1 (format `runs/<id>/`)
**Research:** Unlikely

**Scope:**
- Serveur Hono sur `127.0.0.1`, index en mémoire reconstruit depuis `runs/` (R11)
- Boîte CR, historique, recherche et filtres (R26, R31)
- Lecture seule de `_execution.log` d'AgentPO et de l'état du brief (R17)
- Run en direct par SSE (R28)
- Démarrage du serveur à l'ouverture de session

**Exit:** tous les runs AgentPO depuis le 30 septembre 2026 et le dernier brief sont consultables dans le dashboard (le brief : accessible en un clic, état affiché si l'OS sait le lire — grilling du 15 octobre).

**Plans** (tranches verticales, grilling `02-grilling-architecture-m1.md`) :
- [x] 02-01: `agenticos serve`, index par `stat` + orphelins au boot + ADR-0010, adaptateur journal AgentPO dédoublonné, dashboard historique + détail de CR sur jetons
- [x] 02-02: boîte CR, marques de lecture (`marks.json`, `state/legacy-marks.json`), recherche et filtres
- [x] 02-03: run en direct : flux SSE unique `/api/events`, offsets d'octets, projection en étapes
- [x] 02-04: brief (action `brief-etat` via ArtifactData), tâche planifiée de démarrage (install/uninstall idempotent, survie des workers), endurance OneDrive, critère de sortie

### Phase 3: M2 — Lancer

**Goal:** Lancer toutes les actions V1 depuis le dashboard.
**Depends on:** Phase 2

**Scope:**
- Formulaires de paramètres générés depuis le manifeste ; 7 actions V1 déclarées (PRD 6.2)
- Palette `Ctrl+K` (R27)
- Stop, file d'attente, limite de 3 runs, anti-doublon (R7, R8, R10)
- Rejouer et Continuer (R20, R21, R22)
- Rechargement à chaud et détection de dérive (R2, R3)

**Exit:** une journée de travail sans fenêtre PowerShell pour lancer un agent.

**Plans** (esquisse du 15 octobre 2026) :
- [x] 03-01: lancer depuis le dashboard : POST /api/runs → `agenticos run --detach`, formulaire généré depuis `params`, palette Ctrl+K (cmdk)
- [x] 03-02: Stop (`stop.request` lu par le worker, ADR-0010), file d'attente et limite de 3 runs, anti-doublon dans le CLI (R7, R8, R10)
- [x] 03-03: Rejouer et Continuer (`--resume`), chaîne de runs liés (R20, R21, R22)
- [x] 03-04: rechargement à chaud (relecture à la demande, ADR-0013), erreurs du registre visibles (R4), détection de dérive (R2, R3, R4)
- [x] 03-05: actions-skills specs-reader, refinement-council, product-spec (mode « skill » du runner, ADR-0014) — livré le 17 novembre hors cérémonie PAUL (commit 44ef7b3, `03-05-SUMMARY.md`) ; trois runs de fumée réels, correctifs non rejoués : recette d'Arnaud

### Phase 4: M3 — Décider

**Goal:** Valider depuis le dashboard une écriture proposée par un agent.
**Depends on:** Phase 3 (Continuer / `--resume`)

**Scope:**
- Bloc `propositions` dans `_statut.md`, statut `A_VALIDER` (R18)
- « Autoriser et continuer » avec `--resume` et `--allowedTools` élargi aux outils cochés (R19)
- Règle de déclaration des actions et format des propositions dans le CLAUDE.md d'AgentPO

**Exit:** une écriture Jira proposée par une routine est validée et exécutée depuis le dashboard.

**Plans** (session autonome du 17 novembre, hors cérémonie PAUL) :
- [x] 04-01: propositions et « Autoriser et continuer », de l'agent au runner (ADR-0015) — `04-plan-m3.md`, `04-SUMMARY.md`, commits 5a36e2d et a7029f1 ; critère de sortie non prouvé : aucune écriture Jira réelle validée, recette d'Arnaud

### Phase 5: M4 — Donner envie

**Goal:** Un outil qu'Arnaud trouve beau et a envie d'ouvrir.
**Depends on:** Phases 2-4 (écrans existants)
**Research:** Likely (forme visuelle d'iZy, direction impeccable)

**Scope:**
- Direction visuelle fixée avec impeccable, appliquée à tous les écrans
- Fin de run marquée (R29)
- iZy : états visuels, bulle, `persona.yaml` (R30)

**Exit:** Arnaud trouve l'outil beau et ouvre le dashboard sans raison fonctionnelle.

**Plans** (session autonome du 17 novembre, hors cérémonie PAUL) :
- [x] 05-01: direction « la loge du concierge », tous les écrans, casiers, iZy, fin de run marquée (ADR-0016) — `05-plan-m4.md`, pull request #19 relue par Arnaud et fusionnée le 17 novembre (commit 5286cc9)

### Phase 6: M5 — Basculer

**Goal:** AgenticOS devient le seul chemin d'exécution des routines.
**Depends on:** Phase 4

**Scope:**
- Routines AgentPO basculées une par une vers `agenticos run` (R23) ; `Invoke-Routine.ps1` retiré
- Prochain passage et dernier résultat des tâches planifiées (R24)
- Toasts Windows cliquables (R25)

**Exit:** deux semaines d'usage qui valident les critères de succès du PRD (section 3).

**Plans** (lancés le 17 novembre, issue #22, hors cérémonie PAUL) :
- [x] 06-01: toasts Windows cliquables, émis par le worker en fin de run hors `OK` et hors `ARRETE` (R25, ADR-0017) — sur `main` le 17 novembre ; toast jamais vu à l'écran, clic non essayé
- [x] 06-02: prochain passage et dernier résultat des tâches planifiées (R24, ADR-0018), erreurs de `/api/health` dans le dashboard (issue #21) — sur `main` et en production le 17 novembre
- [x] 06-03: étape de préparation avant claude (`prepare`, `mcp`, `setting_sources`, ADR-0019), prérequis de la bascule — sur `main` le 17 novembre ; jamais lancée contre le vrai `Get-JiraExtract.ps1`
- [x] 06-04: bascule des routines une par une (R23), retrait d'`Invoke-Routine.ps1` — geste d'Arnaud, runs réels ; procédure dans `docs/bascule-routines.md` (basculées le 24 novembre, dernière preuve du Planificateur et retrait du journal hérité le 30 novembre, ADR-0043 ; reste le critère de deux semaines)

Fait avant ces plans : recherche de `claude` élargie et contrôle dans `/api/health` (issue #20, commit 8a79122).

## Next Milestone

**V2 — Industrialiser** (planifiée le 24 novembre 2026, détail et critères de sortie dans `docs/roadmap.md`)
Status: In progress (M6 et M7 livrés ; M8 en cours)

But : iZy OS fait l'essentiel du métier de PO, l'humain valide ou réfléchit. Ordre : la robustesse d'abord, l'autonomie après la mesure, le partage en dernier.

- Phase 7 : M6 — Robustesse : renommage iZy OS, CI et tests déterministes, rétention des `runs/`, santé et reprise, configuration par utilisateur (#31 à #35).
- Phase 8 : M7 — Sujets : notion de sujet, to-do Notion, timeline et vue par sujet (#36 à #40), suites entre actions (#30), pièces jointes (#76) et leur choix au lancement (#133) ; livré le 1er décembre.
- Phase 9 : M8 — Décider et apprendre : boîte « À décider » unique, mesure de qualité, réinjection des corrections, échelle d'autonomie (#41 à #44, #8).
- Phase 10 : M9 — Autonomie : sonde Jira, garde-fous, rituels depuis l'agenda, écran « Aujourd'hui » (#45 à #48, #7, #10).
- Phase 11 : M10 — Partage : prompts d'installation et de mise à jour, `runs/` par poste et renommage des identifiants (#49 à #51).

---
*Roadmap created: 2026-10-13 (depuis docs/roadmap.md v1.0) ; V2 ajoutée le 2026-11-24*
