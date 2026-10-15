---
description: "agenticOS_isybuy — current position and accumulated context"
type: ProjectState
about: "agenticOS_isybuy"
---

# Project State

## Project Reference

See: .paul/PROJECT.md (updated 2026-10-13)

**Core value:** Arnaud voit chaque échec d'agent dans la minute et retrouve n'importe quel CR en moins de 10 secondes, sans ouvrir PowerShell.
**Current focus:** V1 — Phase 2 (M1 Voir) terminée ; Phase 3 (M2 Lancer) à planifier

## Current Position

Milestone: V1 (v1.0.0)
Phase: 3 of 6 (M2 — Lancer) — Planning
Plan: 03-01 créé et audité, en attente d'APPLY
Status: PLAN created + audited, ready for APPLY
Last activity: 2026-10-15 10:50 — 02-03 et 02-04 unifiés, critère de sortie M1 atteint, 335 tests

Progress:
- Milestone: [███░░░░░░░] 33%
- Phase 2: [██████████] 100%

## Loop Position

Current loop state:
```
PLAN ──▶ APPLY ──▶ UNIFY
  ✓        ○        ○     [03-01 planifié et audité ; APPLY non commencé]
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
| Un seul flux SSE par onglet ; lecteur démarré après le dernier `\n` ; `steps` seulement avec étapes ; masquage des secrets borné (ReDoS) | 02-03 | M2 : 3 runs parallèles sans nouvelle connexion |
| Tâche `\AgenticOS\serveur` : powershell caché → node ; `serve` s'arrête quand son parent (`AGENTICOS_PARENT_PID`) disparaît ; survie des workers détachés prouvée | 02-04 | M2 peut lancer le CLI par spawn non détaché ; redémarrer la tâche après chaque livraison |
| ADR-0005 précisée : verdict = état observé pour une action qui rapporte un état (`brief-etat`) | 02-04 | Un brief failed donne PANNE « brief : … » |
| Audits enterprise 02-03 (13 / 12 / 7) et 02-04 (11 / 13 / 9), verdicts conditionnellement acceptables | Phase 2 | Plans renforcés |
| 2026-10-15 : audit enterprise de 03-01 (9 must-have, 14 strongly recommended, 9 différés), verdict conditionnellement acceptable ; 409 doublon côté serveur = pré-contrôle temporaire, R7/R8 dans le CLI en 03-02 (ADR-0009 à préciser : codes doublon / file) | Phase 3 | APPLY 03-01 possible |

### Deferred Issues

| Issue | Origin | Effort | Revisit |
|-------|--------|--------|---------|
| Capture PowerShell 5.1 : accents corrects seulement avec OutputEncoding UTF-8 | 01-01 | S | Ligne de commande des tâches planifiées (01-02 / M5) |
| Arg de script commençant par `-` lié comme paramètre PowerShell — probablement périmé : l'amorce actuelle passe `-s`, `-a`, `-a:` en valeurs (test de l'audit 03-01) ; à fermer par un test à l'APPLY 03-01 | 01-02 | S | 03-01 |
| Pid réutilisé, CR non plafonné, enfant survivant à un crash du worker | Audit 01-02 | M | M2 (Stop, file) |
| PRD §1 : « graphe en erreur depuis le 2 octobre » démenti par le journal | 01-02 | S | Prochaine retouche du PRD |
| Hooks utilisateur (caveman) actifs dans les runs `-p` : style du CR | 01-03 | S | Décision d'Arnaud, hors AgenticOS |
| Consigne audit-hygiene demande d'écrire dans journal/routines/ : PARTIEL sous AgenticOS | Phase 1 | S | M5, ou avant si les audits passent par AgenticOS |
| Bash/PowerShell de l'agent refusés (analyse de résultats Jira) : candidats allowedTools | Phase 1 | S | M3 |
| `writeJsonAtomic`/`writeTextAtomic` bloquent la boucle d'événements (`Atomics.wait`, jusqu'à 10 s) quand le serveur marque un orphelin sous verrou OneDrive | 02-01 revue | S | 02-02 ou 02-03 : variante asynchrone côté serveur |
| Fenêtre worker entre `isFinal(readMeta())` et `updateMeta` (ms) ; `JournalCache` : DEBUT ouvert reste EN_COURS > 24 h si journal figé ; tick 2 s relit les dossiers en échec permanent | 02-01 revue | S | M2 (Stop) / 02-02 |
| `isInside`, `messageOf`, `FileStat` dupliqués (app.ts, index.ts, outputs.ts, agentpo-journal.ts) | 02-01 revue | S | Prochain plan qui touche ces fichiers |
| Démarrage rapide Windows : si `os.uptime()` ne repart pas de zéro après un arrêt, la règle du boot d'ADR-0010 ne couvre que les redémarrages (vérifié OK le 15 octobre) | 02-01 audit | S | ADR si un run reste EN_COURS après un arrêt |
| `node_modules` : 101 Mo dans OneDrive (React, Vite), épinglé par `attrib +P` le 15 octobre | 02-01 | S | Réglé en 02-04 ; une politique OneDrive peut le défaire |
| Lecture seule structurelle de `ArtifactData` (`--allowedTools` autorise aussi set/update/delete) | 02-04 audit | M | Avant que M5 planifie `brief-etat` |
| Branches PARTIEL / PANNE / running de la consigne `brief-etat` non exercées ; horaire du brief en trois copies | 02-04 | S | Premier brief en échec, ou M5 |
| RestartCount de la tâche n'a pas relancé le serveur après un kill (LastTaskResult 0xFFFFFFFF) | 02-04 | S | M5 (supervision) |
| Conflit de port 4680 entre `.claude/launch.json` et la tâche : Stop/Start-ScheduledTask pour développer | 02-04 | S | Doc dans Install-StartupTask.ps1 |
| `watch` SSE ignore un run suivi dans les ~150 ms de son lancement ; rescan 60 s recharge toutes les listes ; `Grep` résumé par son dossier | 02-03 | S | M2 (lancement depuis le dashboard) |
| Tests fragiles sous charge : `run-cli` AC-3 (timeout) et `index` « 20 appends espacés » | 02-02, 02-03 | S | Si récidive, assouplir les délais |
| `isInside`, `messageOf`, `readAt` dupliqués ; `endOfLastLine` duplique `tail.readAt` ; `InboxProvider` recopie `useLiveQuery` | 02-01 à 02-03 revues | S | Prochain plan qui touche ces fichiers |
| Déclencheur d'ouverture de session de `\AgenticOS\serveur` : preuve réelle à la prochaine ouverture de session (UAT Arnaud) | 02-04 | S | Prochaine session |
| Serveur de la tâche arrêté une fois entre 10:53 et 10:58 le 15 octobre avec `LastTaskResult 0xC000013A` (événement console Ctrl+C / fermeture) alors qu'aucun Stop n'a été demandé ; relancé par `Start-ScheduledTask` ; cause non identifiée (console héritée du powershell caché ? test d'un agent qui tue un arbre de process ?) | 02-04 | M | Avant M5 : si récidive, lancer node sans console (`CREATE_NO_WINDOW`) ou par un relais, et journaliser le signal reçu |
| Test `run-cli` AC-3 (timeout) fragile sous charge : timeout de la fixture `long` porté de 2 s à 4 s | 02-02 | S | Surveiller ; si récidive, attendre les pids avant de mesurer |
| `GET /api/runs` et `/api/health` réconcilient l'index de recherche à chaque appel (stat par rapport) | 02-02 revue | S | Au-delà de quelques centaines de CR, mettre en cache par époque |
| Détail d'une entrée héritée masquée → 404 ; `setMarks` émet `updated` même sans changement ; rapports hérités absents → bruit `search:<id>` | 02-02 revue | S | 02-03 / M5 |

### Git State

Last commit: voir `git log` (M1 : f1a88f5, 9643c4d, 16da358, f39cd6b, puis le commit 02-04)
Branch: main
Feature branches merged: none

### Blockers/Concerns

None yet.

## Session Continuity

Last session: 2026-10-15 (session autonome, issue #14)
Stopped at: Phase 2 (M1 — Voir) fermée (critère de sortie atteint, tâche planifiée installée, serveur en marche) ; plan 03-01 (M2) rédigé et audité, APPLY non commencé
Next action: UAT d'Arnaud (ouverture de session → http://127.0.0.1:4680), relire .paul/phases/02-voir/ (grilling, proposition AgentPO) et 03-01-PLAN/AUDIT, puis /paul:apply .paul/phases/03-lancer/03-01-PLAN.md
Resume file: .paul/phases/03-lancer/03-01-PLAN.md
Session issue: #14 fermée (M1) ; #15 en Stand by (M2, plan prêt)

---
*STATE.md — Updated after every significant action*
