---
phase: 02-voir
plan: 02
subsystem: server+web
tags: [inbox, marks, search, filters, state, react, motion]

requires:
  - phase: 02-voir (02-01)
    provides: "RunIndex, liste fusionnée runs + hérités, readMarks/writeMarks, garde, jetons CSS"
provides:
  - "MarksStore : marks.json (runs) et state/legacy-marks.json (hérités), state/server.json (firstStartedAt), écritures synchrones, un seul écrivain"
  - "GET /api/inbox trié par groupes (INBOX_ORDER), POST/DELETE /api/runs/:id/read"
  - "SearchIndex : corps des CR chargés en fond (fs.promises, 512 Ko), filtres q/action/status/from/to/limit validés (parseRunQuery)"
  - "Écrans : boîte CR à trois états + inbox zero, historique avec recherche et filtres dans l'URL, marquage auto après 1,5 s, Marquer non lu"
affects: [02-03 (événements marks/updated, retrait du polling), M3 (readAt = lecture pure ; état « décidé » à ajouter), M5 (notifiedAt dans marks.json)]

tech-stack:
  added: []
  patterns:
    - "Séquence lire → décider → écrire → mémoriser synchrone, mémoire modifiée seulement après écriture réussie, idempotence sans écriture"
    - "Marque explicite (y compris null) > règle implicite firstStartedAt > non lu"
    - "Haystack = corps seul avec version ; label/actionId/cause normalisés à la requête ; réconciliation à chaque requête"
    - "Front : trois états distincts (chargement / erreur / contenu), inbox zero seulement sur réponse réussie total = 0"

key-files:
  created: [src/server/marks.ts, src/server/search.ts, test/marks.test.ts, test/search.test.ts, web/src/inbox.tsx, web/src/filters.ts, web/src/screens.css, web/src/components/Header.tsx, web/src/components/InboxView.tsx, web/src/components/InboxZero.tsx, web/src/components/HistoryView.tsx, web/src/components/HistoryToolbar.tsx]
  modified: [src/server/app.ts, src/server/view.ts, src/server/index.ts, src/server/serve.ts, src/runs/store.ts, src/providers/agentpo-journal.ts, web/src/api.ts, web/src/App.tsx, web/src/routes.ts, web/src/hooks.ts, web/src/components/RunDetailView.tsx, web/vite.config.ts, test/server.test.ts, test/index.test.ts, test/agentpo-journal.test.ts, .gitignore]

key-decisions:
  - "Champ actions de /api/runs = union registre + historique, trié par libellé"
  - "marks.json illisible → 503 sans écraser, erreur marks:<id> ; legacy-marks.json relu avant chaque écriture"
  - "Corps lus par FileHandle.read borné à 512 Ko (jamais le fichier entier)"
  - "Bouton « Marquer lu » ajouté au détail (inverse de « Marquer non lu »)"

patterns-established:
  - "AGENTICOS_STATE_DIR posé par tout test qui démarre un serveur ou un MarksStore ; state/ racine jamais touché par les tests"

duration: ~25 min (09:17 → 09:45, deux implémenteurs en parallèle, revue comprise)
started: 2026-10-15T09:17:00+02:00
completed: 2026-10-15T09:50:00+02:00
description: "Boîte CR triée par groupes avec inbox zero, marques de lecture sans toucher meta.json, recherche plein texte et filtres servis depuis l'index mémoire"
type: Summary
about: "agenticOS_isybuy"
---

# Phase 2 Plan 02 : Boîte CR, marques, recherche et filtres — Summary

**Le dashboard s'ouvre sur la boîte CR (2 à relire au premier démarrage : les 2 runs AgenticOS ; les 17 entrées héritées antérieures sont lues implicitement), ouvre un CR et le marque lu après 1,5 s, remet une entrée non lue à la demande, affiche un inbox zero animé quand tout est lu, et retrouve « checklist » + PARTIEL dans l'historique par une URL filtrée.**

## Performance

| Metric | Value |
|--------|-------|
| Duration | ~25 min de travail parallèle ; revue ~10 min |
| Tasks | 3 sur 3 (auto) |
| Tests | 222 au total (162 avant le plan), tous verts ; test de charge : médiane 8,6 ms pour 200 CR de 100 Ko ; `run-cli` AC-3 fragile sous charge (timeout de la fixture porté à 4 s) |

## Acceptance Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| AC-1 : marques d'un run | Pass | `marks.json` écrit atomiquement, `meta.json` intact (hash vérifié sur le run graphe du 13 octobre), 409 EN_COURS, 403 sans en-tête ou Origin étranger, idempotence, champs inconnus conservés, 503 sur écriture impossible |
| AC-2 : marques héritées | Pass | `state/legacy-marks.json` `{ "<clé>": { "readAt": null } }` après « Marquer non lu » sur l'audit du 13 octobre ; `server.json` créé une fois (`firstStartedAt 2026-10-15T07:41:40.612Z`) ; DEBUT orphelin comparé sur startedAt ; illisible → 503 sans écrire |
| AC-3 : boîte | Pass | `/api/inbox` : groupes `a-valider` / `echecs` / `partiels` / `ok`, `total`, `byStatus` ; même liste dédoublonnée que `/api/runs` |
| AC-4 : recherche et filtres | Pass | `q=checklist&status=PARTIEL` → 2 résultats (audit du 15 octobre + sprint du 8 octobre) ; `from=2026-02-30`, `limit=0`, `q` de 201 caractères → 400 ; `total` = 19, `indexed { reports: 15, pending: 0 }` ; `actions` = 4 |
| AC-5 : écrans | Pass | Captures `captures/02-02-boite.jpg`, `02-02-inbox-zero.jpg`, `02-02-historique-filtres.jpg` ; marquage auto vérifié (détail ouvert 3 s → retiré de la boîte), « Marquer non lu » → retour dans « En échec », console vide |

## Verification Results

- `npm test` : 219, 0 échec ; `npm run typecheck` : vert (serveur + web) ; `npm run build` : 317 ms.
- Greps : `writeMarks|writeJsonAtomic` dans `src/server/` → `marks.ts` seulement ; `await` dans `marks.ts` → vide ; `readFileSync|new RegExp` dans `search.ts` → vide.
- `git -C ../AgentPO status --short` inchangé ; `state/` racine absent après `npm test`.
- Vrai serveur : `health` sans erreur ni avertissement ; `state/server.json` créé au premier démarrage.
- `impeccable detect` sur `web/src` : aucun défaut détecté.

## Files Created/Modified

| File | Change | Purpose |
|------|--------|---------|
| `src/server/marks.ts` | Created | MarksStore (runs + hérités + server.json) |
| `src/server/search.ts` | Created | SearchIndex, `parseRunQuery` |
| `src/server/app.ts`, `view.ts`, `index.ts`, `serve.ts` | Modified | Routes inbox/read, `INBOX_ORDER`, `setMarks`, stat de marks.json, démarrage des stores |
| `src/runs/store.ts` | Modified | `stateDir()`, `RunMarks` ouvert, `loadMarks` |
| `src/providers/agentpo-journal.ts` | Modified | `resolveLegacyReport` partagé route/recherche |
| `web/src/**` | Created/Modified | Boîte, inbox zero, historique, filtres, marquage, en-tête |
| `web/vite.config.ts` | Modified | Réécriture d'Origin pour les deux origines de dev seulement |
| `test/marks.test.ts`, `test/search.test.ts`, `test/server.test.ts`, … | Created/Modified | 57 tests ajoutés |

## Decisions Made

| Decision | Rationale | Impact |
|----------|-----------|--------|
| `actions` = union registre + historique | Sert la liste déroulante « registre + présents » de la tâche 3 | Filtre action complet |
| `marks.json` illisible → 503, jamais écrasé | Même règle que `legacy-marks.json` : ne jamais détruire une marque restaurée par OneDrive | Run reste non lu jusqu'à correction |
| « Marquer lu » ajouté | Sans lui un CR remis non lu ne se relit qu'en quittant la page | Bouton symétrique |
| Périodes 7 j / 30 j stockées en `from=<date>` | URL rechargeable sans état caché | Après minuit la puce bascule sur « Dates » (mineur) |

## Deviations from Plan

| Type | Count | Impact |
|------|-------|--------|
| Auto-fixed | 3 (revue) : `server.json` jamais créé tant que des marques existantes sont illisibles ; relecture échouée de `legacy-marks.json` garde la Map valide (503) ; `CONTROL_CHARS` en échappements ; plus 8 mineurs (`overall` dans `/api/runs`, détail hérité masqué → 404, BOM, 7 j = 6 jours glissants, `zeroPlayed` dans le provider, tests `t.after`) | 222 tests |
| Scope additions | 2 | « Marquer lu », « Réinitialiser » les filtres |
| Deferred | 5 | Voir ci-dessous |

### Deferred Items

- « n résultats sur total » : requête supplémentaire `limit=1` toutes les 5 s pour le total non filtré ; un champ serveur dédié serait plus propre (02-03 retire les interrogations).
- `setMarks` émet `updated` même sans changement : rechargement de corps anticipé, sans effet visible.
- Rapports hérités absents : erreurs `search:<id>` dans health (bruit possible si AgentPO purge ses rapports).
- `run-cli` « AC-3 : timeout » a échoué une fois sous charge pendant l'implémentation (passe seul et en suite complète) : fragile sur poste chargé.
- Priorité « décidé » pour `A_VALIDER` (M3) : `readAt` reste une marque de lecture pure.

## Next Phase Readiness

**Ready :** `index.on('updated')` après marquage, rescan 60 s branché sur `index.on('rescan')`, liste fusionnée partagée ; le flux SSE (02-03) remplace les interrogations 5 s de `/` et `/historique`.

**Concerns :** `GET /api/runs` et `/api/health` font une réconciliation (stat par rapport) à chaque appel : 8,6 ms sur 200 CR, à surveiller au-delà.

**Blockers :** aucun.

Skill audit : `/impeccable` chargé avant `web/src` (inbox zero : anneau dégradé, « 0 » en display, cascade ; mouvement réduit = fondu seul) ✓

---
*Phase: 02-voir, Plan: 02*
*Completed: 2026-10-15*
