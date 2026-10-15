---
phase: 02-voir
plan: 01
subsystem: server+web
tags: [hono, index, onedrive, agentpo-journal, react, vite, csp, adr-0010]

requires:
  - phase: 01-socle-execution
    provides: "runs/<id>/ (meta.json, report.md, transcript.jsonl), markOrphan, registre avec include"
provides:
  - "agenticos serve : Hono sur 127.0.0.1:4680, garde Host/Origin/X-AgenticOS, CSP, repli SPA"
  - "RunIndex : index mémoire reconstruit par stat, watcher réarmé + tick 2 s + rescan 60 s, orphelins au boot"
  - "ADR-0010 appliquée : un seul écrivain de meta.json (worker), marks.json pour le serveur, schemaVersion, writeTextAtomic"
  - "Adaptateur de transition du journal AgentPO (legacy_journal en données), dédoublonnage par chevauchement"
  - "Dashboard React sur jetons CSS : historique, détail de CR (react-markdown + GFM, sans HTML), URL profondes /runs/:id"
affects: [02-02 (marques, boîte, recherche), 02-03 (SSE sur l'index), 02-04 (cartes cloud-trigger, tâche planifiée), M2 (routes POST derrière la garde), M4 (jetons)]

tech-stack:
  added: [hono 4.13.13, @hono/node-server 2.1.5, react 19.3.1, react-dom 19.3.1, vite 8.3.4, @vitejs/plugin-react 6.1.2, react-markdown 10.1.0, remark-gfm 4.0.1, motion 14.2.0]
  patterns:
    - "Le serveur ne garde rien qu'il ne relise depuis runs/ ; la seule écriture serveur sur meta.json passe par markOrphan"
    - "Ids résolus uniquement par l'index ou la table héritée ; fichiers servis après realpath + path.relative"
    - "Configuration de transition en données (legacy_journal) : aucun nom AgentPO dans src/"
    - "Front : jetons CSS seuls, markdown sans HTML, CSP stricte"

key-files:
  created: [src/server/app.ts, src/server/guard.ts, src/server/index.ts, src/server/serve.ts, src/server/view.ts, src/providers/agentpo-journal.ts, web/**, test/index.test.ts, test/server.test.ts, test/agentpo-journal.test.ts, test/fixtures/runs/**, test/fixtures/journal/**, .gitattributes, .claude/launch.json]
  modified: [src/runs/store.ts, src/runs/launch.ts, src/runs/worker.ts, src/cli.ts, src/registry/schema.ts, src/registry/load.ts, actions.yaml, package.json, .gitignore, docs/adr/0010-un-seul-ecrivain-par-fichier.md]

key-decisions:
  - "Détail d'une entrée héritée sans rapport lisible : 200 avec report: null et reportError, jamais 404 (tout id listé se résout)"
  - "Pré-filtre des ids réduit à longueur / caractères de contrôle / .. ; la résolution par l'index fait la sécurité"
  - "Marge de la règle du boot portée à 30 s (recalage NTP après démarrage)"
  - "Le serveur démarre son index après `listening` : un second serve sur un port pris n'écrit rien"

patterns-established:
  - "Tests serveur : port 0, AGENTICOS_RUNS_DIR et AGENTICOS_DIST_DIR sur des mkdtemp, registre fixture généré avec chemins réécrits"
  - "Fixtures binaires protégées par .gitattributes (-text)"

duration: ~75 min (grilling et audit compris : 08:20 → 09:35)
started: 2026-10-15T08:20:00+02:00
completed: 2026-10-15T09:35:00+02:00
description: "Serveur Hono local, index des runs reconstruit depuis runs/, journal AgentPO lu en transition, dashboard historique + CR : 19 lignes consultables sans PowerShell"
type: Summary
about: "agenticOS_isybuy"
---

# Phase 2 Plan 01 : Serveur, index, journal AgentPO, dashboard — Summary

**`agenticos serve` écoute sur 127.0.0.1:4680 et le dashboard liste 19 lignes (17 entrées héritées du journal AgentPO depuis le 30 septembre, 2 runs AgenticOS), chacune ouvrable à l'URL `/runs/<id>` avec son CR rendu en markdown.**

## Performance

| Metric | Value |
|--------|-------|
| Duration | ~75 min dont grilling (7 min), audit (13 min), trois implémenteurs en parallèle (15 min), revue et corrections (25 min) |
| Tasks | 3 sur 3 (auto) |
| Tests | 162 au total (54 avant le plan), tous verts |

## Acceptance Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| AC-1 : 127.0.0.1 seulement, garde | Pass | `netstat` : une seule écoute `127.0.0.1:4680` ; Host forgé, Host absent, POST sans en-tête → 403 ; second serve → « port 4680 déjà utilisé… », code 1 |
| AC-2 : index tolérant | Pass | run M0 sans transcript indexé ; `.tmp`, dossier vide, meta invalide, id ≠ dossier ignorés et signalés ; run d'avant le boot → ECHEC « worker disparu avant le redémarrage » |
| AC-3 : index tenu à jour | Pass | run `ok.ps1 --detach` vu EN_COURS puis OK sans redémarrage ; même chose avec `watch: false` |
| AC-4 : détail, outputs, ids | Pass | 19 ids de la liste résolus en 200 ; outputs confinés sous `action.cwd` ; `/..%5c..%5cpackage.json` rend index.html, jamais package.json |
| AC-5 : journal hérité | Pass | 18 entrées parsées (16 fins + 2 DEBUT orphelins), 17 après dédoublonnage du graphe du 13 octobre ; 22 lignes réelles testées une à une, variante LF identique |
| AC-6 : un seul écrivain | Pass | `launch.ts` sans `updateMeta` ; worker sort si run final ; `schemaVersion: 1` ; 20 × 250 ms |
| AC-7 : dashboard | Pass | Captures `captures/02-01-historique.jpg`, `captures/02-01-detail-herite.jpg` ; détail de l'audit du 15 octobre : 6 tableaux GFM rendus, console vide, rechargement direct OK |
| AC-8 : serve et build | Pass | dist absent → code 2 « dashboard non construit : npm run build » ; build périmé → avertissement stderr ; serve depuis `C:\` sert le même dist |
| AC-9 : en-têtes | Pass | CSP exacte sur `/`, `nosniff`, `no-referrer`, `no-store` sur `/api/*`, aucun CORS |

## Verification Results

- `npm test` : 162 tests, 0 échec ; `npm run typecheck` (serveur + web) : aucun ; `npm run build` : 291 ms.
- Greps d'invariants vides : écriture de meta.json dans `src/server/` hors `markOrphan`, `updateMeta` dans `launch.ts`, `AGENTICOS_RUNS_DIR|runsDir:` dans `src/server/`, noms AgentPO dans `src/`.
- Vrai serveur sur le vrai `runs/` : `GET /api/runs` = 19 lignes, run graphe du 13 octobre une seule fois, `health.legacy` = 18, `skipped` = 0.
- Navigateur (pane intégré) : `/`, `/runs/20261015-073636-audit-hygiene-b130`, `/runs/legacy:2026-10-13T12:45:39|hygiene|PANNE`, `/runs/legacy:2026-10-14T16:50:59|graphe|A-COMPLETER` : contenu rendu, console sans message. La capture d'écran du détail de l'audit (page de 23 500 px) expire dans le pane ; vérifié par le DOM (`main` opacité 1, 6 `<table>`, 1 `<details>`).
- Démarrage rapide Windows : `os.uptime()` donne un boot à 07:30:54 le 15 octobre, cohérent avec l'événement 6005 de 07:31:11 après l'arrêt (6006) de 21:57 la veille : la règle du boot d'ADR-0010 tient sur ce poste. `HiberbootEnabled` non lisible par `reg query` sous Git Bash ; à relever une fois en PowerShell si un run reste EN_COURS après un arrêt.

## Spike brief (sujet A du grilling)

`claude -p --model haiku --allowedTools ArtifactData` lancé depuis `%TEMP%` avec une consigne de lecture seule a rendu `meta/state` de l'artifact du brief en 10 s pour 0,15 $ : `runStatus: ok`, `lastRunAt: 2026-10-14T04:52:38Z`, `runSource: planifié`, `runErrors: []`. L'option « brief = run ordinaire via une action `brief-etat` » est confirmée pour 02-04. Le coût vient du contexte (hooks et skills de l'utilisateur chargés en `-p`), pas de la tâche.

## Files Created/Modified

| File | Change | Purpose |
|------|--------|---------|
| `src/server/serve.ts`, `app.ts`, `guard.ts`, `index.ts`, `view.ts` | Created | Serveur, routes, garde, index mémoire, projections |
| `src/providers/agentpo-journal.ts` | Created | Adaptateur de transition (parseur, appariement DEBUT, dédoublonnage, rapport confiné) |
| `src/runs/store.ts`, `launch.ts`, `worker.ts` | Modified | ADR-0010 : normalizeMeta, bootTime, writeTextAtomic, marks, lanceur sans pid, worker qui sort si final |
| `src/registry/schema.ts`, `load.ts`, `actions.yaml` | Modified | `legacy_journal` en données |
| `src/cli.ts` | Modified | `serve [--port N] [--registry F]` |
| `web/**` | Created | Vite + React, jetons, historique, détail, markdown sûr |
| `test/*.test.ts`, `test/fixtures/**` | Created/Modified | 162 tests |
| `.gitattributes`, `.gitignore`, `.claude/launch.json` | Created/Modified | Fixtures protégées, `!test/fixtures/journal/*.log`, lancement du serveur dans le pane |

## Decisions Made

| Decision | Rationale | Impact |
|----------|-----------|--------|
| `requireHostHeader: false` sur le serveur Node | Sans lui Node répond 400 à une requête sans Host ; l'AC-1 veut 403 par la garde | Garde seule juge |
| En-têtes de sécurité posés avant la garde | Les 403 doivent aussi porter nosniff et no-referrer | AC-9 sur toute réponse |
| Entrée héritée sans rapport : 200 + `reportError` | Un id listé doit se résoudre ; une ligne `ECHEC git pull` n'a pas de rapport | Dashboard sans « run introuvable » |
| Pré-filtre d'id minimal | Le parseur accepte `\S+` comme routine ; la sécurité vient de la résolution par l'index | Aucune entrée inaccessible |
| Index démarré après `listening` | Un second serve ne doit pas marquer des orphelins avant de sortir en code 1 | ADR-0010 |

## Deviations from Plan

### Summary

| Type | Count | Impact |
|------|-------|--------|
| Auto-fixed | 4 | Revue : `.gitattributes` sur toutes les fixtures, tests HTTP hérités, `reportError`, `ID_FILTER` |
| Scope additions | 1 | `.claude/launch.json` pour le pane du navigateur |
| Deferred | 6 | Voir ci-dessous |

### Deferred Items

- `writeJsonAtomic` bloque la boucle d'événements (`Atomics.wait`) quand le serveur marque un orphelin et qu'OneDrive tient le fichier : jusqu'à 10 s. Rare ; variante asynchrone en 02-02 ou 02-03.
- Fenêtre worker entre `isFinal(readMeta())` et `updateMeta` (milliseconde après 60 s de grâce) : retester `isFinal` sur le meta relu, à faire avec Stop (M2).
- Tick de 2 s qui relit les dossiers en échec permanent (meta invalide, id ≠ dossier) : mémoriser leur stat.
- `JournalCache` : un DEBUT ouvert reste EN_COURS au-delà de 24 h si le journal ne bouge plus (recalcul à la lecture).
- `isInside`, `messageOf`, `FileStat` dupliqués entre `app.ts`, `index.ts`, `outputs.ts`, `agentpo-journal.ts` : module utilitaire.
- Entrée héritée : colonne « Runner » vide ; le runner pourrait venir de l'action du registre.

## Next Phase Readiness

**Ready :** index émet `created/updated/removed/rescan` (02-02, 02-03) ; `readMarks`/`writeMarks` existent sans route (02-02) ; garde prête pour les POST ; jetons CSS en place.

**Concerns :** OneDrive non éprouvé en endurance (02-04) ; `node_modules` passé de 35 Mo à 101 Mo dans OneDrive (épinglage prévu en 02-04).

**Blockers :** aucun.

Skill audit : `/impeccable` chargé par l'implémenteur du dashboard avant `web/src` (mode Operate, jetons, direction cockpit) ; `impeccable detect` non lancé en passe finale (M4).

---
*Phase: 02-voir, Plan: 01*
*Completed: 2026-10-15*
