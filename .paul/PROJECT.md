---
description: "Lancer, suivre en direct, relire le CR, valider ou relancer ses agents Claude depuis un seul cockpit local"
type: Project
about: "agenticOS_isybuy"
---

# AgenticOS (agenticOS_isybuy)

## What This Is

Cockpit local d'Arnaud, sur son PC Windows 11, pour lancer, suivre et relire ses agents Claude (AgentPO et ses routines, specsReader, refinement-council, product-spec, brief matinal). Un CLI `agenticos run` exécute chaque action en process détaché et écrit un dossier `runs/<id>/` ; un serveur Hono local et un dashboard React relisent ces fichiers. Le produit tient en une boucle : lancer, suivre en direct, relire le CR, valider ou relancer.

Source détaillée : `docs/PRD.md` (exigences R1 à R31), `docs/roadmap.md`, `docs/adr/`.

## Core Value

Arnaud voit chaque échec d'agent dans la minute et retrouve n'importe quel CR en moins de 10 secondes, sans ouvrir PowerShell.

## Current State

| Attribute | Value |
|-----------|-------|
| Type | Application |
| Version | 0.1.0 |
| Status | M1 livré : serveur Hono + dashboard (boîte CR, historique, recherche, run en direct, brief), tâche planifiée de démarrage ; M2 à planifier |
| Last Updated | 2026-10-15 (après M1) |

## Requirements

### Core Features

- Registre des actions `actions.yaml` avec `include:` des manifestes fournisseurs, rechargement à chaud, détection de dérive (R1-R4)
- Exécution par `agenticos run` détaché : runners `claude` et `script`, timeout, Stop, file de 3 runs, anti-doublon (R5-R11)
- CR au contrat ADR-0005 : `report.md`, `meta.json`, `transcript.jsonl`, statut lu sur `STATUT:` (R12-R17)
- Boîte CR, historique, recherche, run en direct par SSE, palette `Ctrl+K` (R26-R28, R31)
- Validation des propositions par « Autoriser et continuer » (`--resume` + `--allowedTools` élargi), Rejouer, Continuer (R18-R22)
- Expérience : direction visuelle impeccable, fin de run marquée, iZy (R29-R30)

### Validated (Shipped)

- ✓ R1, R4 : registre `actions.yaml` avec `include:`, erreurs `fichier:ligne`, actions valides conservées — Phase 1
- ✓ R5, R6, R9 : `agenticos run` détaché (attente ou `--detach`), runners `script` et `claude`, consigne par stdin, timeout qui tue l'arbre — Phase 1
- ✓ R12, R13, R14 : `report.md`, `meta.json`, `transcript.jsonl`, statut sur la ligne `STATUT:`, fichiers produits en liens — Phase 1
- ✓ Manifeste `AgentPO/.agenticos/actions.yaml` (4 routines) ; critère de sortie M0 atteint sur un vrai `audit-hygiene` — Phase 1
- ✓ R11, R15, R17 : serveur Hono sur 127.0.0.1:4680, index reconstruit depuis `runs/` (orphelins au boot, ADR-0010), journal AgentPO lu en transition, transcript replié, état du brief par `brief-etat` (ArtifactData) — Phase 2
- ✓ R26, R31 : boîte CR triée par groupes avec inbox zero, marques de lecture hors `meta.json`, recherche plein texte et filtres dans l'URL — Phase 2
- ✓ R28 : run en direct par un flux SSE unique par onglet, étapes projetées depuis `transcript.jsonl` — Phase 2
- ✓ Démarrage du serveur à l'ouverture de session : tâche `\AgenticOS\serveur` (scripts/Install-StartupTask.ps1) ; critère de sortie M1 atteint (20 lignes dont 17 héritées depuis le 30 septembre, brief en un clic) — Phase 2

### Active (In Progress)

None yet.

### Planned (Next)

- M1 Voir, M2 Lancer, M3 Décider, M4 Donner envie, M5 Basculer (voir ROADMAP.md)
- [ ] Consigne `audit-hygiene` : ne plus demander l'écriture dans `journal/routines/` (finit en PARTIEL sous AgenticOS) — avant ou pendant M5
- [ ] Refus de permission tracés (`permissionDenials`) à exploiter dans « Autoriser et continuer » — M3

### Out of Scope

- Multi-utilisateur, authentification, hébergement distant
- Conversation interactive avec un agent dans le dashboard
- Exécution cloud (les déclencheurs claude.ai sont lus, pas lancés ; spike V1.x)
- Ordonnanceur propre (le Planificateur Windows reste le moteur, ADR-0004)
- Historique des sessions interactives Claude Code
- Séries (streaks) et toute mécanique qui culpabilise une interruption

## Target Users

**Primary:** Arnaud Solente, PO S2P chez iSYBUY, seul utilisateur.
- Profil TDAH : un outil qui ne donne pas envie d'y revenir est abandonné
- Partage d'un CR vers l'équipe par export (Teams, Jira, Notion), pas par accès partagé

## Context

**Business Context:**
Les agents se lancent et rangent leurs sorties chacun à sa façon. Entre le 5 et le 8 octobre 2026, le journal AgentPO aligne PANNE, PANNE-MOTCLE, INCONNU et PARTIEL sans alerte ; `rafraichissement-graphe` est en erreur depuis le 2 octobre.

**Technical Context:**
AgentPO est le premier fournisseur ; ses routines tournent aujourd'hui par `Invoke-Routine.ps1` et le Planificateur de tâches Windows. Le projet vit dans OneDrive. Repo privé `ouro84/agenticOS_isybuy`, projet GitHub n°9 « AgenticOS — Roadmap ».

## Constraints

### Technical Constraints

- Windows 11, PowerShell 5.1 pour les tâches planifiées, Node 24, Claude Code ≥ 2.1
- Fichiers texte seulement, aucune base de données (dossier OneDrive, ADR-0003)
- Serveur sur `127.0.0.1` uniquement, lancé à l'ouverture de session
- Consigne passée à `claude -p` par l'entrée standard (PowerShell 5.1 coupe l'argument au premier saut de ligne)
- `claude` se trouve dans `%APPDATA%\npm\claude.cmd` ; les tâches planifiées n'ont pas le `PATH` interactif
- `bypassPermissions` et `--dangerously-skip-permissions` restent hors du code (ADR-0006)

### Business Constraints

- Un seul développeur-utilisateur ; chaque jalon se termine sur quelque chose d'utilisé vraiment
- Coquille neutre : aucun savoir métier dans l'OS, consignes et skills restent chez le fournisseur (ADR-0001)

## Key Decisions

| Decision | Rationale | Date | Status |
|----------|-----------|------|--------|
| ADR-0001 Coquille neutre, AgentPO fournisseur | Pas de savoir métier dupliqué dans l'OS | 2026-10-08 | Active |
| ADR-0002 Le CLI détaché porte le run, serveur sans état | Un seul chemin d'exécution, redémarrage serveur sans perte | 2026-10-08 | Active |
| ADR-0003 Fichiers = source de vérité | OneDrive, pas de base embarquée | 2026-10-08 | Active |
| ADR-0004 Planificateur Windows = ordonnanceur | Déjà en place, pas d'ordonnanceur maison | 2026-10-08 | Active |
| ADR-0005 Contrat de CR et statuts | Statut fiable lu sur `STATUT:` | 2026-10-08 | Active |
| ADR-0006 Validation par `--resume` + `--allowedTools` | Élargissement des droits explicite et ciblé | 2026-10-08 | Active |
| ADR-0007 Stack Hono + React/Vite/Motion/cmdk/Radix | Node 24 natif, UI soignée | 2026-10-08 | Active |
| ADR-0008 iZy à répliques scriptées | Un seul appel LLM par CR | 2026-10-08 | Active |
| PAUL : milestone V1, phases = jalons M0..M5 | Une phase PAUL = un milestone GitHub | 2026-10-13 | Active |
| ADR-0009 : `run` attend son worker, `--detach`, codes 0/1/2/3 | Code de sortie fiable pour le Planificateur | 2026-10-13 | Active |
| Le worker exécute un instantané d'action stocké dans meta.json | Ce qui tourne est ce qui a été validé ; run reconstructible | 2026-10-13 | Active |
| Args de script et consigne d'agent jamais dans une ligne de commande | Pas d'injection, pas de coupure au saut de ligne | 2026-10-13 | Active |
| `claude.exe` appelé directement, sans shell ni `claude.cmd` | PATH absent des tâches planifiées, pas de shell | 2026-10-13 | Active |
| ADR-0010 : un seul écrivain par fichier (`meta.json` au worker, `marks.json` au serveur), orphelins au boot | Pas de perte de mise à jour, redémarrage fiable | 2026-10-15 | Active |
| Brief = run ordinaire `brief-etat` (claude -p + ArtifactData), carte depuis l'action cloud-trigger (`url`, `schedule`, `state_of`) | Aucun savoir brief dans le code ; état visible dans la boîte | 2026-10-15 | Active |
| Journal AgentPO : adaptateur de transition, config `legacy_journal` en données, dédoublonnage | ADR-0001 ; proposition à appliquer côté AgentPO | 2026-10-15 | Active (retrait en M5) |
| Un seul flux SSE par onglet, étapes projetées côté serveur | 6 connexions par origine, pas de contenu client dans le navigateur | 2026-10-15 | Active |
| ADR-0005 précisée : une action qui rapporte un état porte l'état observé en verdict | Un brief en échec doit se voir | 2026-10-15 | Active |

## Success Metrics

| Metric | Target | Current | Status |
|--------|--------|---------|--------|
| Lancement manuel d'agent | 2 semaines sans PowerShell pour lancer un agent | - | Not started |
| Retrouver un CR | Tout CR des 30 derniers jours en < 10 s | Recherche + filtres livrés (M1) | À mesurer à l'usage |
| Voir les échecs | Tout run hors OK signalé (badge + toast) dans la minute | Badge + boîte CR (M1) ; toast en M5 | En cours |
| Décider vite | Une proposition validée et exécutée sans session Claude Code | - | Not started |
| Envie de revenir | Dashboard ouvert spontanément chaque jour ouvré | - | Not started |

## Tech Stack / Tools

| Layer | Technology | Notes |
|-------|------------|-------|
| Runtime | Node 24 + TypeScript | Types retirés nativement côté serveur |
| Serveur | Hono | `127.0.0.1`, index en mémoire reconstruit depuis `runs/` |
| Frontend | React + Vite + Motion + cmdk + Radix | Direction visuelle par impeccable |
| Exécution | `claude -p --output-format stream-json`, PowerShell, Python | Runners `claude`, `script`, `cloud-trigger` (lecture) |
| Stockage | Fichiers texte (`runs/<id>/`) | OneDrive |
| Planification | Planificateur de tâches Windows | ADR-0004 |

## Specialized Flows

See: .paul/SPECIAL-FLOWS.md

Quick Reference:
- /impeccable → Toute interface (écrans, composants, iZy, motion)

## Links

| Resource | URL |
|----------|-----|
| Repository | https://github.com/ouro84/agenticOS_isybuy |
| Kanban | Projet GitHub n°9 « AgenticOS — Roadmap » |
| Documentation | docs/PRD.md, docs/roadmap.md, docs/adr/ |

---
*Created: 2026-10-13 (importé de docs/PRD.md v1.0 et docs/roadmap.md v1.0)*
*Last updated: 2026-10-15 after Phase 1*
