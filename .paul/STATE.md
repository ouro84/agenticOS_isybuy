---
description: "izy-os — current position and accumulated context"
type: ProjectState
about: "izy-os"
---

# Project State

## Project Reference

See: .paul/PROJECT.md (updated 2026-10-13)

**Core value:** Arnaud voit chaque échec d'agent dans la minute et retrouve n'importe quel CR en moins de 10 secondes, sans ouvrir PowerShell.
**Current focus:** V2 — M7 Sujets : #36 livrée le 24 novembre (session #64), #37 to-do Notion livrée le 25 novembre (session #68), #30 suites entre actions livrée le 26 novembre (session #74), #39 timeline d'un sujet livrée le 26 novembre (session #88), #82 iZy en tenue de Noël, #40 vue par sujet et #79 écrans Actions et Historique livrées le 26 novembre (session #93), #98 garde de la route des fichiers produits, #78 squelettes de chargement et #38 sujet local poussé dans Notion livrées dans la nuit du 26 au 27 novembre (session #103), #101 retouches visuelles héritées livrée le 27 novembre (session #109) ; M8 « Décider et apprendre » commencé le 27 novembre (session #109) : #41 boîte « À décider », #42 mesure de qualité, #43 corrections réinjectées et #44 échelle d'autonomie livrées et prouvées (critère de sortie de M8 tenu le 2 décembre) ; #9 résumé d'un CR et ton d'iZy livrée et prouvée le 2 décembre (PR #145, ADR-0048) : M8 achevé ; M10 « Partage » commencé : #83 avatars d'iZy au choix livrée et prouvée le 2 décembre (PR #147, ADR-0049), #11 fédération des manifestes fournisseurs livrée et prouvée le 9 décembre (PR #219, ADR-0062), #51 renommage technique en `izy-os` et `runs/` par poste livrée et prouvée le 9 décembre (PR #236, ADR-0066) ; restent #49 et #50 ; M5 achevé le 7 décembre (critère de deux semaines d'usage tenu, milestone fermé, #6). M7 achevé le 1er décembre : #81 livrée le 30 novembre (#125), #76 pièces jointes et `contexte_sujet` livrée le 1er décembre (PR #128, ADR-0044), #133 choix des pièces au lancement livrée le même jour (PR #135, ADR-0045).

## Current Position

Milestone: V2 « Industrialiser » (V1 v1.0.0 publiée le 24 novembre)
Phase: 11 (M10 — Partage) en cours : #83 (PR #147, ADR-0049), #11 (PR #219, ADR-0062) et #51 (PR #236, ADR-0066) livrées ; #49 (PR #238, ADR-0067) et #226 (PR #239) fusionnées ; #50 livrée et prouvée le 10 décembre (PR #240, ADR-0068) ; décisions dans `.paul/phases/11-partage/` (D422, D481 à D494, D495 à D511). Phases 6 à 9 (M5, M6, M7, M8) achevées ; phase 10 (M9) : #46 et #47 en Stand by
Plan: plans courts par issue dans `.paul/phases/08-sujets/` (36, 37, 30, 39, 40, 79, 82, 98, 78, 38, 101, 76 ; les cinq derniers au format superpowers:writing-plans) et `.paul/phases/09-decider/` (41, 42, 43, 44)
Status: M10 en cours (#51 livrée le 9 décembre : identité technique `izy-os`, dépôt `ouro84/izy-os`, runs du poste dans `%USERPROFILE%\izy\runs`) ; M5, M6, M7 et M8 achevés ; M9 : #46 (aucun tour de `sonde-jira`) et #47 (preuve le 14 décembre) en Stand by
Last activity: 2026-12-10 16 h 30 — #50 mise à jour par la même procédure livrée et prouvée (PR #240, ADR-0068, PRD R275 à R283, D505 à D511) : `izy-os mise-a-jour verifier|appliquer|redemarrer` (avis commun avec les fournisseurs et leurs `CHANGELOG.md`, fenêtre libre de 30 min sans run ni tâche, avance rapide seulement, `npm ci` derrière la jonction par `scripts/Install-Dependencies.ps1`, mise à jour en cours notée dans `.git/izy-os-mise-a-jour.json`), `/api/health` rend `commit` et `empreinte`, écart `redemarrer-serveur` du diagnostic, `CHANGELOG.md` d'iZy OS ; revue avant PR : neuf constats corrigés ; CI 6 058 tests ; CI GitHub rouge une fois sur le dossier temporaire 8.3 du runner, corrigée ; preuve sur la production : amorce par `git pull --ff-only`, `verifier` (code 0, redémarrage en attente), `appliquer` (rien à faire), `redemarrer` (serveur sur `4e27b79`), diagnostic sans écart bloquant, jonction `node_modules` intacte, `config.yaml`, `sujets` et `connaissance/ecrans.md` d'AgentPO identiques ; exclusions locales posées sur la production (`.impeccable/` dans `.git/info/exclude`, `skip-worktree` sur `.claude/launch.json`). Avant : 2026-12-09 22 h 40 — #51 renommage technique en iZy OS et `runs/` par poste livrée et prouvée (PR #236, ouro84/agentpo#244, AgentQA `0f1a0e0`, ADR-0066, PRD R254 et R255, D481 à D494) : CLI `izy-os`, `%USERPROFILE%\.izy-os\`, `IZY_OS_*`, `<fournisseur>/.izy-os/`, `\izy-os\` du Planificateur, en-tête `X-Izy-Os`, coupure nette sans alias (seuls le fournisseur `AgenticOS` des anciens `meta.json` et les clés `agenticos:*` du navigateur restent lus) ; valeurs de l'OS `{{os.runs}}` et `{{os.sujets}}` pour les fournisseurs ; noms `izy-os` et `AgenticOS` réservés ; CI 5 897 tests ; deux échecs de la CI GitHub sur le test du script de migration (dossier temporaire du runner en 8.3) corrigés ; bascule du poste à 22 h 35 par `scripts/Migrate-Poste-51.ps1` (14 tâches dans `\izy-os\`, doublon `\AgentPO\audit-hygiene` supprimé, 441 runs vers `%USERPROFILE%\izy\runs`, configuration déplacée, shim `izy-os`) ; dépôt renommé `ouro84/izy-os` ; preuves : 45 actions et 0 erreur de registre, tâche `\izy-os\sante-connecteurs` (run `20261209-223734-sante-connecteurs-7644` `OK`), `izy-os run cloud-paquet` `OK` ; restes dans le commentaire de clôture de #51. Avant : 2026-12-09 — #11 fédération des manifestes fournisseurs livrée (PR #219) ; activités antérieures dans `.paul/archive/STATE-historique.md`.
Historique (activités antérieures, phase 8) : `.paul/archive/STATE-historique.md`.
Progress:
- V1 : [██████████] 100% (M5 achevé le 7 décembre) ; V2 : M6 livré (1 jalon sur 5)
- Phase 3: [██████████] 100% (5 plans sur 5) ; recette validée le 23 novembre
- Phase 4: [██████████] 100% (1 plan sur 1, revue de sécurité) ; recette validée le 23 novembre
- Phase 5: [██████████] 100% (1 plan sur 1) ; relue et fusionnée par Arnaud (pull request #19)
- Phase 6: [██████████] 100% (4 plans sur 4 ; 06-04 bascule faite le 24 novembre, preuves du Planificateur le 30 novembre, journal hérité retiré, critère de deux semaines tenu le 7 décembre) ; 06-01 toasts, 06-02 tâches planifiées et santé, 06-03 étape de préparation livrés sur `main` (1 033 tests, revue de sécurité : 7 constats corrigés) ; 06-04 bascule : geste d'Arnaud, procédure dans `docs/bascule-routines.md`
- Phase 7 (M6) : [██████████] 100% (5 issues sur 5)
- Phase 8 (M7) : [██████████] 100% du périmètre initial (6 issues sur 6 : #36, #37, #30, #39, #40, #38) ; ajouts livrés #79, #82, #98, #78, #101 ; #81 livrée le 30 novembre (#125) ; #76 livrée le 1er décembre (#128) : jalon achevé
- Phase 9 (M8) : [██████████] 100% (5 issues sur 5 : #41, #42, #43, #44, #9 livrées ; critère de sortie tenu le 2 décembre) : jalon achevé ; phase 10 (M9) : commencée, #45 et #75 livrées et prouvées le 3 décembre (plans `.paul/phases/10-autonomie/`), #46 et #77 livrées le 3 décembre (preuves réelles à faire), #47 livrée le 3 décembre (preuve de bout en bout le 14 décembre), #48 livrée et prouvée le 3 décembre, #7 livrée et prouvée le 4 décembre, #159 livrée et prouvée le 4 décembre : toutes les issues livrées, critère de sortie attendu le 14 décembre (#47) ; phase 11 (M10) : commencée, #83 livrée (plan `.paul/phases/11-partage/83-avatars-PLAN.md`), #11 livrée et prouvée le 9 décembre (plan `.paul/phases/11-partage/11-federation-PLAN.md`) ; restent #49 et #50
- Hors jalon : #25, #26, #27, #28, #29 livrées sur `main` (1 302 tests au 24 novembre)

## Loop Position

Current loop state:
```
PLAN ──▶ APPLY ──▶ UNIFY
  ✓        ✓        ✓     [M6 bouclé (plans 07-robustesse/32, 35, 34, 33) ; aucun plan ouvert]
```

## Accumulated Context

### Decisions

Journal complet dans PROJECT.md (Key Decisions) ; décisions de V1 dans `.paul/archive/STATE-historique.md`. Décisions de V2 :

| Decision | Phase | Impact |
|----------|-------|--------|
| 2026-12-09 : #51 renommage technique (D481 à D494) ; ADR-0066 : racine `izy-os` partout, coupure nette, fournisseur `AgenticOS` relu sous `izy-os`, `runs/` propre au poste (`runsDir` hors OneDrive), valeurs de l'OS `{{os.runs}}` et `{{os.sujets}}`, migration du seul poste d'Arnaud par script ; dépôt `ouro84/izy-os` | M10 | #51, PR #236, ouro84/agentpo#244 |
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
| `scripts/Migrate-Poste-51.ps1` : migration du seul poste d'Arnaud, faite le 9 décembre ; à retirer du dépôt | #51 | S | Avec #49 |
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

Last commit: `4e27b79` (fusion de #240, 10 décembre)
Branch: main
Feature branches merged: feat/32-ci-tests-deterministes, feat/35-config-utilisateur, feat/34-sante-reprise, feat/33-retention-runs, feat/31-izy-os, feat/36-sujets (24 novembre) ; feat/37-todo-notion, fix/37-creneau-serveur (25 novembre) ; feat/30-suites-entre-actions, feat/39-timeline (26 novembre)

### Blockers/Concerns

None yet.

## Session Continuity

Last session: 2026-12-10 (#50 mise à jour par la même procédure, issue #50)
Stopped at: #240 fusionnée et livrée sur la production ; passe complète d'`appliquer` (pull par la commande) prouvée avec la PR de ce STATE.md ; #50 fermée et en Done
Next action: M10 : preuve sur poste vierge (#227), avis de mise à jour dans l'interface (#225) ; retirer `scripts/Migrate-Poste-51.ps1` ; session AgentPO en cours sur trois défauts relevés pendant #51 (`specs-reader` M11, `lire_document.py`, paragraphe en double du `CLAUDE.md` d'AgentPO) ; preuve de #47 le 14 décembre
Resume file: commentaire de clôture de #50 (https://github.com/ouro84/izy-os/issues/50)
Session issue: #50 (M10)

---
*STATE.md — Updated after every significant action*
