---
description: "agenticOS_isybuy — current position and accumulated context"
type: ProjectState
about: "agenticOS_isybuy"
---

# Project State

## Project Reference

See: .paul/PROJECT.md (updated 2026-10-13)

**Core value:** Arnaud voit chaque échec d'agent dans la minute et retrouve n'importe quel CR en moins de 10 secondes, sans ouvrir PowerShell.
**Current focus:** V2 — M7 Sujets : #36 livrée le 24 novembre (session #64), #37 to-do Notion livrée le 25 novembre (session #68), #30 suites entre actions livrée le 26 novembre (session #74), #39 timeline d'un sujet livrée le 26 novembre (session #88), #82 iZy en tenue de Noël, #40 vue par sujet et #79 écrans Actions et Historique livrées le 26 novembre (session #93), #98 garde de la route des fichiers produits, #78 squelettes de chargement et #38 sujet local poussé dans Notion livrées dans la nuit du 26 au 27 novembre (session #103), #101 retouches visuelles héritées livrée le 27 novembre (session #109) ; M8 « Décider et apprendre » commencé le 27 novembre (session #109) : #41 boîte « À décider », #42 mesure de qualité, #43 corrections réinjectées et #44 échelle d'autonomie livrées et prouvées (critère de sortie de M8 tenu le 2 décembre) ; #9 résumé d'un CR et ton d'iZy livrée et prouvée le 2 décembre (PR #145, ADR-0048) : M8 achevé ; M5 en observation (tâches `\AgentPO\` par `agenticos run`, passages du 25 au 30 novembre). M7 achevé le 1er décembre : #81 livrée le 30 novembre (#125), #76 pièces jointes et `contexte_sujet` livrée le 1er décembre (PR #128, ADR-0044), #133 choix des pièces au lancement livrée le même jour (PR #135, ADR-0045).

## Current Position

Milestone: V2 « Industrialiser » (V1 v1.0.0 publiée le 24 novembre)
Phase: 8 (M7 — Sujets) : #36 (PR #66, ADR-0029) livrée le 24 novembre, #37 (PR #71 et #72, ADR-0030) livrée le 25 novembre, #30 (PR #84, ADR-0031), #39 (PR #91, ADR-0032), #82 (PR #96, ADR-0035), #40 (PR #97, ADR-0033) et #79 (PR #99, ADR-0034) livrées le 26 novembre, #98 (PR #104), #78 (PR #105, ADR-0036) et #38 (PR #106, ADR-0037) livrées dans la nuit du 26 au 27 novembre, #101 (PR #112, aucune ADR) livrée le 27 novembre, #81 (PR #125, ADR-0042) le 30 novembre, #76 (PR #128, ADR-0044) et #133 (PR #135, ADR-0045) le 1er décembre : M7 achevé
Phase: 9 (M8 — Décider et apprendre) commencée : #41 (PR #113, ADR-0038) et #42 (PR #114, ADR-0039) livrées le 27 novembre, #43 (PR #139, ADR-0046) le 1er décembre, #44 (PR #141, ADR-0047) dans la nuit du 1er au 2 décembre, #9 (PR #145, ADR-0048) le 2 décembre : M8 achevé, plans dans `.paul/phases/09-decider/` ; phase 7 (M6) livrée ; phase 6 (M5) en observation
Plan: plans courts par issue dans `.paul/phases/08-sujets/` (36, 37, 30, 39, 40, 79, 82, 98, 78, 38, 101, 76 ; les cinq derniers au format superpowers:writing-plans) et `.paul/phases/09-decider/` (41, 42, 43, 44)
Status: M5 basculé (cinq routines par `agenticos run`, preuves du Planificateur faites, journal hérité retiré le 30 novembre, ADR-0043) : reste le critère de deux semaines d'usage (vers le 8 décembre) ; M7 achevé (#76 et #133 livrées le 1er décembre ; preuve réelle d'un run `contexte_sujet` faite le soir même ; #134 livrée le soir même) ; M8 en cours (#41, #42, #43 livrées ; preuve réelle de #43 faite le 1er décembre) ; #81 livrée le 30 novembre par une autre session (#125, ADR-0042)
Last activity: 2026-12-02 15 h — #9 livrée (PR #145, ouro84/agentpo#152, serveur relancé à 14 h 35) et prouvée : run `20261202-143845-rituel-sync-po-eb99` `A_VALIDER`, phrase dans la carte iZy, « À décider » et l'historique, deux tirages du sous-bloc prudent ; toasts Windows et web vus par Arnaud ; bulle de l'accueil captée sur `20261202-145246-sante-connecteurs-b576` ; M8 fermé ; restes dans docs/sessions/2026-12-02-etat-des-lieux-resume-izy.md. Avant : 2026-12-02 après-midi — #9 résumé d'un CR et ton d'iZy codée (ADR-0048, PRD R136 à R140) : ligne `RESUME:` sous `STATUT:` (garde `src/runs/resume.ts`, 160 caractères, lecture bornée), phrase dans la bulle, la carte du run, les listes et le toast Windows ; ton confiant, neutre ou prudent calculé sur l'historique (`src/izy/tone.ts`, `GET /api/izy/ton`, `?avant=<id>` pour le ton d'avant un run) ; 166 répliques passées par ecrire-comme-arnaud et validées par Arnaud ; côté AgentPO, `_statut.md`, `Update-Graph.ps1` et fiches de rituels (branche `feat/9-resume-ligne`) ; revue opus sans faille de garde, dix constats corrigés (regex bornées, ton d'avant, relecture coalescée, `{resume}` retirée de run_inconnu, coupe d'émoji du toast) ; restent CI locale, PR, preuve réelle par Arnaud et livraison. Avant : 2026-12-02 7 h 50 — preuve de #44 : product-spec en automatique (accords `editJiraIssue`, `createIssueLink`), run `20261202-073708-product-spec-813d` `A_VALIDER`, suite automatique `20261202-074308-product-spec-ae10` `OK` sans geste d'Arnaud (IDT-19681 et IDT-19682 réécrits dans Jira, aucun refus de permission) ; seconde moitié (écriture sans accord reste à demander) prouvée par les tests de garde, sur décision d'Arnaud ; #44 fermée. Avant : 2026-12-02 00 h 30 — #44 échelle d'autonomie livrée (PR #141, ADR-0047, D238 à D246) : trois niveaux par action dans `state/autonomie.json` (seul écrivain `agenticos autonomie`), promotion validée par Arnaud, suspension calculée à deux écarts d'affilée, geste automatique lancé par le worker par `continue --auto` qui fait foi (réponses sur la recommandation ; autorisation tout ou rien des seuls outils accordés), au plus 2 gestes par chaîne, pause globale, échec fermé de `runs/` ; maquette validée ; fork pour les lots 1 à 4, revues opus de code et de sécurité (une faille moyenne et tous les constats corrigés) ; CI 4 003 tests ; livrée à 0 h 25 ; preuve réelle sur product-spec à faire par Arnaud ; restes dans docs/sessions/2026-12-02-etat-des-lieux-autonomie.md. Avant : 2026-12-01 22 h 45 — #43 corrections réinjectées livrée (PR #139, ADR-0046, ouro84/agentpo#151) : clé `corrections`, fichier `corrections.json` écrit par `agenticos run`, ligne fixe et `--add-dir` par le worker, aucun texte de correction dans la consigne ni les arguments (garde de bout en bout) ; clé sur 12 actions d'AgentPO et `proposer-sujet-notion` ; revue opus sans bloquant ; CI 3 931 tests ; livrée à 22 h 33 ; preuve réelle rituel-sprint-planning : `A_REPONDRE` en 31 min avant, `OK` en 3 min 28 après, la note d'Arnaud appliquée ; restes dans docs/sessions/2026-12-01-etat-des-lieux-corrections.md. Avant : 21 h 30 — #134 livrée (PR #137) : `providers/specs-reader/` et son include retirés, AgentPO déclare seul `specs-reader-dossier` et `specs-reader-ticket` (ouro84/agentpo#144) ; seules pertes, les règles du plugin désinstallé et les variantes `PowerShell` (`node`, `curl.exe`), inutilisées par les 18 runs ; guide, PRD et précision datée d'ADR-0040 ; CI 3 898 tests ; serveur redémarré, `/api/actions` sans `registryErrors`. Avant : #133 pièces jointes choisies au lancement livrée (PR #135, ADR-0045) : cases à cocher repliées dans le formulaire, `--piece`, `meta.subjectPieces` repris par Rejouer et les suites, `contexte_sujet` permis avec `skill` (bloc dans le prompt système) ; ouro84/agentpo#147 (16 actions, `lire_document.py` lit `pj/`), ouro84/agentqa#26 et #27 ; revue opus sans bloquant ; CI 3 891 tests ; livrée à 17 h 31 ; preuve réelle product-spec sur le sujet Vinci (PDF lu, aucun refus de permission) ; restes dans docs/sessions/2026-12-01-etat-des-lieux-pj-au-lancement.md
Earlier: 2026-12-01 — #76 pièces jointes d'un sujet livrée (PR #128, ADR-0044) : grilling en questions interactives, maquette validée dans le navigateur, sous-agents sonnet par lot (registre et runner, écrivain `sujet attach`, serveur, web), revues opus de code et de sécurité (aucun bloquant, tous les constats corrigés, dont la marque « venu d'Internet » des dépôts) ; premier changement du runner après M5, empreintes `test/fixtures/m5/` inchangées ; CI 3 843 tests ; build et serveur redémarré le 1er décembre à 9 h 11 ; restes dans docs/sessions/2026-12-01-etat-des-lieux-pieces-jointes.md
Previous: 2026-11-30 — fin de l'observation de M5 (session #123) : `ref` documenté dans `_statut.md` et `qualite` exportée par `agenticos marks` (#124) ; statut `STATUT:` du graphe et sources Sénat et AN de la veille côté AgentPO (ouro84/agentpo#124) ; `fin-de-sprint` en OK par le Planificateur, dernière preuve de la bascule ; journal hérité retiré de bout en bout (#126, ADR-0043, sous-agent opus et revue indépendante) ; build et serveur redémarré à 17 h 40 ; restes dans docs/sessions/2026-11-30-etat-des-lieux-fin-observation-m5.md
Before: 2026-11-27 jour — #101, #41 et #42 livrées en parallèle (session #109, trois worktrees hors OneDrive, fusion dans l'ordre #101, #41, #42, autonomie accordée par Arnaud pour la dernière heure) : grilling D175 à D225, maquettes validées dans le navigateur, ADR-0038 et 0039 ; #101 huit retouches visuelles héritées (3 255 tests) ; #41 écran `/decider`, lot, marque `recette`, `GET /api/decide`, `fournit: recette` chez AgentPO (`6357ad6`, 3 426 tests) ; #42 écran `/qualite`, marque `qualite` par middleware, `GET /api/quality` (3 634 tests) ; revues opus de code et de sécurité, aucun critique, importants corrigés ; M5 intact (`src/runs`, runner, CLI, permissions inchangés) ; restes dans docs/sessions/2026-11-27-etat-des-lieux-m7-m8-decider-qualite.md
Progress:
- V1 : [█████████░] 95% (M5 basculé, critère de deux semaines d'usage jusque vers le 8 décembre) ; V2 : M6 livré (1 jalon sur 5)
- Phase 3: [██████████] 100% (5 plans sur 5) ; recette validée le 23 novembre
- Phase 4: [██████████] 100% (1 plan sur 1, revue de sécurité) ; recette validée le 23 novembre
- Phase 5: [██████████] 100% (1 plan sur 1) ; relue et fusionnée par Arnaud (pull request #19)
- Phase 6: [█████████░] 95% (4 plans sur 4 ; 06-04 bascule faite le 24 novembre, preuves du Planificateur le 30 novembre, journal hérité retiré, reste le critère de deux semaines) ; 06-01 toasts, 06-02 tâches planifiées et santé, 06-03 étape de préparation livrés sur `main` (1 033 tests, revue de sécurité : 7 constats corrigés) ; 06-04 bascule : geste d'Arnaud, procédure dans `docs/bascule-routines.md`
- Phase 7 (M6) : [██████████] 100% (5 issues sur 5)
- Phase 8 (M7) : [██████████] 100% du périmètre initial (6 issues sur 6 : #36, #37, #30, #39, #40, #38) ; ajouts livrés #79, #82, #98, #78, #101 ; #81 livrée le 30 novembre (#125) ; #76 livrée le 1er décembre (#128) : jalon achevé
- Phase 9 (M8) : [██████████] 100% (5 issues sur 5 : #41, #42, #43, #44, #9 livrées ; critère de sortie tenu le 2 décembre) : jalon achevé ; phases 10 et 11 (M9, M10) : non commencées
- Hors jalon : #25, #26, #27, #28, #29 livrées sur `main` (1 302 tests au 24 novembre)

## Loop Position

Current loop state:
```
PLAN ──▶ APPLY ──▶ UNIFY
  ✓        ✓        ✓     [M6 bouclé (plans 07-robustesse/32, 35, 34, 33) ; aucun plan ouvert]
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
| 2026-10-16 : 03-01 livré ; champ inconnu dans le corps → 400 ; actions toujours chargées dans la palette ; sélection de la palette protégée contre le `pointermove` rejoué | 03-01 | Voir 03-01-SUMMARY |
| 2026-10-16 : tâche serveur lancée par `conhost.exe --headless` (Windows Terminal ignorait `-WindowStyle Hidden`) ; `Start-Server.ps1` surveille le pid de conhost | Hors plan | Plus de fenêtre à l'ouverture de session ; Stop-ScheduledTask arrête toujours le serveur |
| 2026-10-16 : grilling file/Stop/doublon → ADR-0011 : pas de nouvel état (EN_COURS + `queuedAt`, `startedAt` = démarrage du runner), file portée par le worker sous verrou `%LOCALAPPDATA%`, code 4 doublon sans run créé, `stop.request` à écriture unique, orphelin par délai dépassé, `host` | 03-02 | `.paul/phases/03-lancer/03-grilling-file-stop-doublon.md` |
| 2026-10-16 : audit enterprise de 03-02 (11 must-have, 13 strongly recommended, 10 différés), verdict conditionnellement acceptable ; tâches redécoupées en 1a, 1b, 2a, 2b, 3 (séquentielles) | 03-02 | APPLY 03-02 possible |
| 2026-10-16 : grilling Rejouer/Continuer → ADR-0012 : `agenticos continue`, `--resume --fork-session`, consigne par stdin ou `--prompt-file`, préconditions dans le CLI, suite = instantané du parent ∩ registre sans droit en plus, Rejouer par le registre actuel, `rootRunId`, clé `continue:<parent>` | 03-03 | `.paul/phases/03-lancer/03-grilling-rejouer-continuer.md` |
| 2026-10-16 : audit enterprise de 03-03 (9 must-have, 15 strongly recommended, 9 différés), conditionnellement acceptable ; run claude supplémentaire proposé par l'audit (resume sur UUID inexistant) refusé : limite de deux runs réels | 03-03 | APPLY après 03-02 |
| 2026-10-16 : grilling registre → ADR-0013 : registre relu à la demande par signatures stat, aucune version conservée, erreurs R4 visibles, dérive en données ; 03-04 réduit à R2/R3/R4 ; les 3 actions-skills (specs-reader, refinement-council, product-spec) ne tournent pas en `-p` dans l'état → proposition pour Arnaud, plan 03-05 après sa décision | 03-04 | `03-proposition-actions-skills.md` |
| 2026-10-16 : audit enterprise de 03-04 (10 must-have, 13 strongly recommended, 9 différés), conditionnellement acceptable ; APPLY après 03-03 | 03-04 | Plan prêt |
| 2026-10-16 : revue de 03-02 → double possession du verrou par fichier mesurée sous charge ; ADR-0011 amendée : verrou par named pipe `\\.\pipe\agenticos-queue-<empreinte>` (libéré par l'OS à la mort du porteur) | 03-02 | Plus de péremption ni de cassage ; un porteur figé bloque jusqu'à sa mort |
| 2026-10-16 : `npm test` en `--test-concurrency=4` ; fixture `long` à 10 s | 03-02 | Suite de 485 tests en ~165 s, stable au calme |
| 2026-11-09 : preuve réelle de 03-03 : fork confirmé (session_id nouveau, session du parent inchangée), coût rapporté d'une reprise cumulé → `costUsd` différentiel gardé ; reprise impossible = `result` `error_during_execution` avec `errors` (pas de sortie sans result) | 03-03 | ADR-0012 tenue sans révision |
| 2026-11-09 : décision d'Arnaud sur 03-05 : specs-reader, refinement-council et product-spec lançables depuis le dashboard ; mode « skill » du runner (+ précision d'ADR-0005), un run de fumée réel par skill ; specs-reader `Bash(node *)` limité ; product-spec `Write` limité à `AgentPO/specs/` et `journal/mesures.md` ; council cwd AgentPO + ibatsolution en dossier autorisé ; aucune écriture Jira | 03-05 | Fin de `03-proposition-actions-skills.md` |
| 2026-11-09 : 03-04 → chemins de `/api/actions` et `/api/health` rendus relatifs au registre (liste blanche de 02-04 maintenue, chemin complet non transmis) ; `rootBroken` structurel ; dossiers de dérive soumis à la règle des 2 s | 03-04 | Aucun chemin absolu ne sort par l'API des actions |
| 2026-11-09 : revue de 03-03 → identité de l'action d'une suite prise au registre, refus `cwd-changed` (le cwd porte les permissions, ADR-0006), `--` avant l'id de `continue`, corps de `/continue` en UTF-8 strict | 03-03 | Une suite ne gagne aucun droit par un meta.json modifié |

| 2026-11-17 : ADR-0014, mode skill du runner (`skill`, `skill_file`, `skill_args`, `add_dirs`, `pattern`) ; préambule en prompt système pour `skill`, en tête de consigne pour `skill_file` ; une suite ne reconduit que les dossiers littéraux du registre | 03-05 | Les droits d'une action se lisent en entier dans son manifeste |
| 2026-11-17 : droits des trois skills validés par Arnaud en séance (liste dans l'issue #15), plus trois ajouts : cartographe du council, `product-impact` et `graphify query` pour product-spec, `curl` vers Atlassian pour specs-reader ; écriture dans AgentPO autorisée (commit et push) | 03-05 | `providers/specs-reader/actions.yaml`, `AgentPO/.agenticos/actions.yaml` |
| 2026-11-17 : trois runs de fumée réels (0,46 $) : PANNE, INCONNU, PARTIEL ; trois correctifs non rejoués, budget consommé | 03-05 | Recette d'Arnaud : rejouer les trois actions |
| 2026-11-17 : ADR-0015, propositions bornées par `proposable_tools` du manifeste, accord par numéro (`continue --allow`), décision portée par la suite ; `ask` l'emporte sur `--allowedTools` dans Claude Code | M3 | Les écritures Jira en `ask` chez AgentPO restent refusées tant qu'Arnaud ne les retire pas de `ask` |
| 2026-11-17 : M4 sur la branche `m4-donner-envie` (worktree `C:\dev\agenticos-m4`), livré en pull request #19 ; direction « la loge du concierge » tirée par impeccable sans entretien ; relue et fusionnée par décision d'Arnaud le 17 novembre | M4 | M4 est sur `main` |
| 2026-11-18 à 23 : une suite prend les droits du registre (ADR-0022) ; suite autorisée sans fiche puis avec l'agent neutre `general-purpose` (ADR-0023, 0024) | Hors jalon (#25, #27) | Une suite ne gagne aucun droit par la fiche de la session |
| 2026-11-23 : AgentQA branché comme fournisseur (une ligne `include`), `qa-testabilite` prouvée par deux runs réels OK sans refus de permission | Hors jalon (#26) | Décisions AOS-1 à AOS-19 chez AgentQA ; suite dans ouro84/agentqa#19 |
| 2026-11-23/24 : statut `A_REPONDRE`, bloc `questions` dans `_statut.md`, écran de réponse, envoi par une suite (ADR-0025) | Hors jalon (#29) | Socle de #30 et de la boîte « À décider » (#41) |
| 2026-11-24 : V2 « Industrialiser » en cinq jalons M6 à M10 ; #30 « suites entre actions » (la cible déclare un paramètre `questions`, champ `ref`, révision de spec chez AgentPO) rangée en M7 | V2 | `docs/roadmap.md`, milestones GitHub 8 à 12 |
| 2026-11-24 soir : grilling de M7 (D1 à D18) ; ADR-0029 sujets et parcours (graphe à cycles permis, rattachement explicite écrit par createRun et déduit par clé Jira à la lecture) ; maquettes HTML jetables validées avant tout écran neuf (variante B) | M7 | #36, PR #66 ; `docs/sessions/2026-11-24-etat-des-lieux-m7.md` |
| 2026-11-25 : #37 to-do Notion (D19 à D40) ; ADR-0030 : action trouvée par `fournit: todo`, format du bloc dans le préambule de l'OS, cache = `todo.json` du dernier run réussi écrit par le worker, lecture au démarrage hors créneaux, « Suivre » par `sujet new` ; une lecture réussie sort de la boîte CR et des toasts | M7 | #37, PR #71 et #72 ; `docs/sessions/2026-11-25-etat-des-lieux-m7-todo.md` |
| 2026-11-25/26 : #30 suites entre actions (D41 à D60) ; ADR-0031 : paramètre `type: questions`, composition par le CLI (`--questions-from`, rien de non fiable en ligne de commande), lien `questionsFrom`, bloc `traitees` rangé par le worker, marque `accepted` posée par le serveur, verrou de l'origine calculé à la lecture ; `ref` analysé, documenté dans `_statut.md` après le 30 novembre | M7 | #30, PR #84 ; `docs/sessions/2026-11-26-etat-des-lieux-m7-suites.md` |
| 2026-11-26 soir : #82, #40, #79 (D75 à D130) ; ADR-0035 saison de Noël (fenêtre du 1er au 31 décembre, bonnet `IzyHat` à ancres, banque `noel` à 40 % hors panne, neige coupée en mouvement réduit), ADR-0033 documents d'un sujet (fichiers produits désignés par run et position, revalidés sous la racine du registre, `.html` non ouvrable), ADR-0034 Actions et Historique (champ `description` du manifeste, `paramPreview` masqué et borné, groupes de statut, fenêtre de 14 jours) | M7 | Un manifeste fournisseur gagne un champ de texte brut sans que l'OS porte de savoir métier ; le serveur n'écrit toujours rien dans `sujets/` |
| 2026-11-26 : #39 timeline d'un sujet (D61 à D74) ; ADR-0032 : état d'étape calculé par le serveur (`subjectTimeline`), marques dans `sujets/<id>/etapes.json` écrites seulement par `agenticos sujet marquer` (verrou `subjects`), à date égale le run l'emporte sur la marque, repère chronologique et étape suivante par le graphe, lancement direct par `POST /api/runs`, variante B (stations horizontales) | M7 | #39, PR #91 ; `docs/sessions/2026-11-26-etat-des-lieux-m7-timeline.md` |
| 2026-11-27 : #101, #41, #42 (D175 à D225) ; ADR-0038 boîte « À décider » (recettes par `fournit: recette`, écran `/decider`, lot libre avec récapitulatif, marque `recette`, `GET /api/decide`), ADR-0039 mesure de qualité (tel quel / retouché / rejeté, motif en liste fermée, marque `qualite` dans `marks.json` posée par un middleware après la route, agrégats à la lecture, `GET /api/quality`, écran `/qualite`) | M7, M8 | Le code d'« Autoriser » et `src/runs` n'ont pas changé (M5 intact) ; export de `qualite` par `agenticos marks` : issue après le 30 novembre ; `docs/sessions/2026-11-27-etat-des-lieux-m7-m8-decider-qualite.md` |
| 2026-11-24 : grilling de M6 (D1 à D13) ; CI GitHub Actions `windows-latest` et CI locale avant tout push ; configuration par utilisateur (ADR-0026) ; santé étendue (ADR-0027) ; rétention des runs (ADR-0028) ; interface iZy OS | M6 | issues #31 à #35, #53 ; `docs/sessions/2026-11-24-etat-des-lieux.md` |

### Deferred Issues

| Issue | Origin | Effort | Revisit |
|-------|--------|--------|---------|
| Capture PowerShell 5.1 : accents corrects seulement avec OutputEncoding UTF-8 | 01-01 | S | Ligne de commande des tâches planifiées (01-02 / M5) |
| Pid réutilisé : traité en 03-02 (kill seulement par le parent avant `exit`, orphelin par délai dépassé) ; restent le CR non plafonné et les petits-enfants survivant à un crash du worker ou à un Stop (process hors arbre) | Audit 01-02, 03-02 | M | M3/M5 |
| 14 dossiers vides de tests dans `%LOCALAPPDATA%\AgenticOS\locks` (avant le named pipe) ; suppression bloquée pour l'agent : à supprimer par Arnaud | 03-02 | S | UAT |
| `test/index.test.ts` « 20 appends » toujours fragile sous `--test-concurrency=4` (borne de 300 ms) | 03-02 | S | Si récidive, élargir la borne |
| Suite de tests passée de ~165 s à ~310-390 s ; échecs de délai sous charge récurrents (`run-cli` AC-4 « --detach » 2,5 s, `launcher` MAX=1, `server` ECONNRESET), verts seuls | 03-03 | S | Avant 03-04 : élargir les bornes ou isoler ces tests |
| claude installé depuis l'application Claude (MSIX) invisible des tâches planifiées (4–9 nov., AgentPO `reporting` en échec) ; réparé par `npm install -g` hors application. Piste : installateur natif + recherche de claude à plusieurs endroits + contrôle dans `/api/health` | 03-03 | S | Avant M5 |
| `brief-etat` en PANNE : ArtifactData introuvable en `-p` (ToolSearch sans schéma) depuis une date inconnue après le 15 octobre | 03-03 | S | Avant M5 (brief planifié) |
| `model`/`timeoutMs` d'une suite repris de meta.json sans borne par le registre ; corps de `POST /api/runs` sans contrôle UTF-8 | 03-03 revue | S | M3 |
| Dérive : `readdirSync` lit un dossier entier avant la borne de 2 000 entrées (`opendirSync`) ; refus de racine de volume sur `path.resolve`, pas sur `realpath` (jonction ou `subst` vers `C:\`) ; avertissements du registre non affichés au dashboard | 03-04 revue | S | Si un dossier de consignes grossit |
| Chemin Stop « !launched » (entre prise de place et surveillance) couvert seulement en unitaire ; repli Unix du verrou avec une course acceptée (Windows seul en V1) | 03-02 revue | S | Si portage |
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
| Serveur de la tâche arrêté sans ordre avec `LastTaskResult 0xC000013A` (15 octobre, puis 16 octobre 33 s après l'ouverture de session). **Cause trouvée le 16 octobre** : sans `DelegationConsole`, Windows 11 ouvre la console de la tâche dans Windows Terminal (fenêtre « powershell.exe » visible, `-WindowStyle Hidden` ignoré) ; la fermer tue le serveur. Correctif : action `conhost.exe --headless powershell.exe …`, et `Start-Server.ps1` surveille le pid de conhost (sinon Stop-ScheduledTask ne tue que conhost) ; sonde validée par une tâche temporaire `\AgenticOS\test-conhost` (retirée) | 02-04 | S | Installation à la livraison de 03-01, preuve à la prochaine ouverture de session (UAT Arnaud) |
| Test `run-cli` AC-3 (timeout) fragile sous charge : timeout de la fixture `long` porté de 2 s à 4 s | 02-02 | S | Surveiller ; si récidive, attendre les pids avant de mesurer |
| `GET /api/runs` et `/api/health` réconcilient l'index de recherche à chaque appel (stat par rapport) | 02-02 revue | S | Au-delà de quelques centaines de CR, mettre en cache par époque |
| Détail d'une entrée héritée masquée → 404 ; `setMarks` émet `updated` même sans changement ; rapports hérités absents → bruit `search:<id>` | 02-02 revue | S | 02-03 / M5 |

### Git State

Last commit: voir `git log` (au 24 novembre : fusion de #31 après `a00c0fd`, merge de #33)
Branch: main
Feature branches merged: feat/32-ci-tests-deterministes, feat/35-config-utilisateur, feat/34-sante-reprise, feat/33-retention-runs, feat/31-izy-os, feat/36-sujets (24 novembre) ; feat/37-todo-notion, fix/37-creneau-serveur (25 novembre) ; feat/30-suites-entre-actions, feat/39-timeline (26 novembre)

### Blockers/Concerns

None yet.

## Session Continuity

Last session: 2026-12-01 soir (#43 corrections réinjectées, issue #43)
Stopped at: #139 et ouro84/agentpo#151 fusionnées et en production (1er décembre, 22 h 33) ; preuve réelle faite (run `20261201-223632-rituel-sprint-planning-a61d`) ; #43 fermée et en Done. Avant : #137 fusionnée et en production (1er décembre, 21 h 25), `registryErrors` vide ; #134 fermée et en Done. Session précédente : #135 fusionnée et en production (1er décembre, 17 h 31) ; ouro84/agentpo#147, ouro84/agentqa#26 et #27 fusionnées ; preuve réelle faite (run `20261201-181821-product-spec-8e5d`) ; #133 fermée et en Done ; restes dans docs/sessions/2026-12-01-etat-des-lieux-pj-au-lancement.md
Next action: #81 en Stand by, dernière issue ouverte de M7 (run réel de refinement-council, coût par action le 7 décembre) ; vérifier `rafraichissement-graphe` le 3/12 et `veille` le 4/12 ; vers le 8 décembre, fermer #6 (fin de M5) ; risque S3 d'ADR-0037 à trancher ; #44, #9 avec l'accord d'Arnaud ; run réel de #41 par Arnaud
Resume file: docs/sessions/2026-12-01-etat-des-lieux-corrections.md
Session issue: #43 (M8)

---
*STATE.md — Updated after every significant action*
