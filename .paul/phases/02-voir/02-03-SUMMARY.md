---
phase: 02-voir
plan: 03
subsystem: server+web
tags: [sse, tail, steps, events, live, motion]

requires:
  - phase: 02-voir (02-01, 02-02)
    provides: "RunIndex et ses événements, liste fusionnée, MarksStore, dashboard"
provides:
  - "tail.ts : lecture incrémentale par offset d'octets (fenêtre 256 Ko prolongée, UTF-8 sûr, reset, EBUSY)"
  - "steps.ts : projection des transcripts en étapes (liste blanche, résumés neutres masqués, ≤ 1 Ko)"
  - "events.ts : EventHub SSE unique par onglet (hello/run/removed/rescan/steps/end), file par client, lecteurs par run"
  - "GET /api/events?watch=…, GET /api/runs/:id/steps?from=…, événement transcript de l'index (throttle)"
  - "Web : EventSource singleton, panneau « En direct », bandeau « En cours », fin des interrogations 5 s"
  - "serve.ts : arrêt du serveur quand le process parent disparaît (AGENTICOS_PARENT_PID, tâche planifiée)"
affects: [02-04 (cartes rechargées par le bus), M2 (3 runs parallèles, Stop), M4 (panneau à restyler), M5 (toasts sur `end`)]

tech-stack:
  added: []
  patterns:
    - "Un seul flux SSE par onglet ; les listes rechargent leur requête courante, jamais de fusion locale"
    - "Identité des étapes = offset d'octet + rang dans la ligne ; reprise par steps?from=lastTo"
    - "Projection côté serveur : jamais de contenu de tool_result ni de Write dans le navigateur"

key-files:
  created: [src/server/tail.ts, src/server/steps.ts, src/server/events.ts, test/tail.test.ts, test/steps.test.ts, test/events.test.ts, test/fixtures/transcripts/audit-60.jsonl, test/fixtures/transcripts/script.jsonl, test/fixtures/claude/audit.jsonl, test/fixtures/scripts/egrene.ps1, web/src/events.ts, web/src/liveSteps.ts, web/src/live.css, web/src/components/LivePanel.tsx, web/src/components/RunningBand.tsx, web/src/components/Activity.tsx, web/src/components/StepIcon.tsx]
  modified: [src/server/app.ts, src/server/index.ts, src/server/serve.ts, web/src/api.ts, web/src/hooks.ts, web/src/inbox.tsx, web/src/format.ts, web/src/main.tsx, web/src/tokens.css, web/src/components/InboxView.tsx, web/src/components/HistoryView.tsx, web/src/components/RunDetailView.tsx, test/index.test.ts, test/fixtures/scripts/actions.yaml, test/fixtures/fake-claude.mjs]

key-decisions:
  - "Le lecteur d'un run démarre après le dernier \\n du fichier, l'historique passe par steps?from="
  - "Un steps ne part que s'il contient des étapes ou un reset ; son from = to du message précédent (pas de faux trou)"
  - "Limite de 1 Mo par client jugée au balayage de 5 s, pas à chaque écriture (rafale de fin de run)"
  - "Masquage des secrets appliqué aussi aux textes d'assistant et aux lignes de script (partage d'écran)"
  - "Arrêt sur disparition du parent : Stop-ScheduledTask ne tue pas les enfants du powershell de la tâche"

patterns-established:
  - "Fixtures de transcript anonymisées (remplissage de même longueur), générateur hors dépôt"

duration: ~35 min (10:00 → 10:35, trois implémenteurs, revue comprise)
started: 2026-10-15T09:50:00+02:00
completed: 2026-10-15T10:40:00+02:00
description: "Run en direct : flux SSE unique par onglet, étapes projetées depuis transcript.jsonl par offset, panneau « En direct » qui défile puis bascule sur le CR"
type: Summary
about: "agenticOS_isybuy"
---

# Phase 2 Plan 03 : Run en direct — Summary

**Pendant qu'un run tourne, le détail montre ses étapes au fil de l'eau (latence mesurée 65 ms avec le watcher, 1,3 s sans), la boîte et l'historique se mettent à jour par le même flux SSE, et le CR remplace le panneau à la fin ; vérifié dans le navigateur sur un run script (`egrene`) et un transcript claude rejoué (60 événements, 20 étapes).**

## Performance

| Metric | Value |
|--------|-------|
| Duration | ~35 min de travail parallèle ; revue ~10 min |
| Tasks | 3 sur 3 (auto) |
| Tests | 322 au total (222 avant le plan : 16 tail, 43 steps, 28 events, 3 index, et les tests déplacés), tous verts |

## Acceptance Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| AC-1 : lecture incrémentale | Pass | « é » et « 😀 » coupés octet par octet, ligne de 300 Ko, arriéré de 3 Mo sans perte ni doublon, reset, ENOENT, EBUSY (verrou PowerShell exclusif), descripteur fermé |
| AC-2 : projection | Pass | Vrai transcript (291 lignes, lecture seule) : 163 étapes (1 init, 76 tool, 76 result, 6 text, 3 denied, 1 end), 28 782 octets sérialisés (< 60 Ko), plus grosse étape 600 octets, aucun `content` de `Write`, aucun secret |
| AC-3 : flux unique | Pass | `egrene` : 5 `steps` avant `end`, latence max 65 ms ; `watch: false` : 3 `steps`, 1,3 s ; journal hérité modifié → `rescan` en 4,75 s ; 50 connexions → `clients 0, readers 0` ; Origin étranger 403, 17e client 503, traversée dans `watch` → `watching: []` |
| AC-4 : reprise | Pass | `steps?from=` : 400 sur `from` invalide, reset au-delà de la taille, 404 hérité, fusion flux + reprise identique au fichier complet |
| AC-5 : écran | Pass | Capture `captures/02-03-en-direct.jpg` (panneau pendant le rejeu claude : outils, résumés, pastilles ok, tailles) ; bascule vers le CR à `end` ; bandeau « En cours » sur `/` ; un seul `GET /api/events?watch=<id>` par route dans l'onglet réseau ; console vide ; `grep "setInterval"` → seulement le repli 10 s et l'attente de reconnexion |

## Verification Results

- `npm test` : 322, 0 échec ; `npm run typecheck` et `npm run build` verts.
- Greps : `runPath(` dans `events.ts` seulement sur `entry.folder` ; `jira|atlassian|agentpo` dans `src/server/*.ts` → imports de l'adaptateur seulement ; `steps.ts` sans nom métier.
- Navigateur (serveur de démonstration sur 4681 avec `AGENTICOS_RUNS_DIR` et `AGENTICOS_STATE_DIR` temporaires, puis supprimés) : `egrene --detach` (OK en 8 s, 5 lignes) ; `simple` avec `FAKE_CLAUDE_SCENARIO=audit`, `FAKE_CLAUDE_DELAY_MS=400` (PARTIEL en 25 s) : étapes 11 → 20 pendant le run, CR final ensuite, `health.events { clients: 1, readers: 0 }` après la fin, inbox zero sur `/` après lecture.
- PowerShell 5.1 rend ses lignes au fil de l'eau sous redirection : aucun écart.

## Files Created/Modified

Voir le frontmatter. Fixtures : `audit-60.jsonl` anonymisé (contenus remplacés par du remplissage de même longueur, chemins `C:\Users\demo\…`, clés `DEMO-*`, faux jeton pour le masquage), générateur resté hors dépôt.

## Decisions Made

| Decision | Rationale | Impact |
|----------|-----------|--------|
| Lecteur démarré après le dernier `\n` | Jamais au milieu d'une ligne | Historique par `steps?from=0` |
| `steps` seulement avec étapes ou reset, `from` = `to` précédent | `thinking_tokens` ne créent pas de faux trou | Client sans reprise inutile |
| 1 Mo jugé au balayage de 5 s | Un contrôle par écriture fermait un client sain en rafale | Clients lents fermés sous 5 s de retard |
| `AGENTICOS_PARENT_PID` surveillé par `serve` | `Stop-ScheduledTask` tue le powershell de la tâche, pas ses enfants (test de survie 02-04) | Arrêt de la tâche = arrêt du serveur en ≤ 2 s ; workers détachés intacts |

## Deviations from Plan

| Type | Count | Impact |
|------|-------|--------|
| Auto-fixed | revue en cours (corrections consignées dans STATE.md) | — |
| Scope additions | 3 | `end` porte `ok` ; masquage étendu aux textes ; surveillance du parent dans `serve.ts` |
| Deferred | 4 | Voir ci-dessous |

### Deferred Items

- `watch` ne retient que les ids déjà dans l'index : un run suivi dans les ~150 ms de son lancement donne `watching: []` ; le client rouvre à l'événement `run` (M2 : lancement depuis le dashboard, à vérifier).
- Résumé d'un `Grep` par son dossier (`path` avant `pattern` dans l'ordre des clés) : moins parlant que le motif.
- Le rescan de 60 s fait recharger les listes de tous les onglets une fois par minute.
- Détail hérité EN_COURS sans panneau (pas de transcript côté AgentPO).

## Next Phase Readiness

**Ready :** bus web (`hello`/`run`/`rescan`) réutilisable par les cartes de 02-04 ; `end` prêt pour les toasts (M5) ; trois runs parallèles possibles avec un seul flux (M2).

**Concerns :** aucune mesure sur un vrai run claude de 7 min (transcript 1,9 Mo) en direct ; fait sur rejeu à 400 ms.

**Blockers :** aucun.

Skill audit : `/impeccable` chargé avant `web/src` (panneau, indicateur d'activité, bandeau) ✓

---
*Phase: 02-voir, Plan: 03*
*Completed: 2026-10-15*
