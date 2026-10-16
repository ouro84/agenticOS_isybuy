---
phase: 03-lancer
plan: 01
subsystem: api, ui
tags: [hono, spawn, cmdk, radix, react]

requires:
  - phase: 02-voir
    provides: index des runs, bus SSE, GET /api/actions avec params, survie des workers (02-04)
provides:
  - POST /api/runs qui lance `agenticos run --detach` par le CLI (spawn sans shell)
  - translateCliExit (fonction pure, point d'extension de 03-02 pour le code doublon)
  - RunIndex.ingest(id) : run visible avant la réponse 202
  - écran /actions, formulaire généré depuis params (/actions/:id), palette Ctrl+K
affects: [03-02 (code 4 → 409, retrait du pré-contrôle), 03-03 (Rejouer/Continuer passent par POST /api/runs), M3, M5]

tech-stack:
  added: [cmdk 1.1.1, "@radix-ui/react-dialog 1.1.23 (overrides : une seule copie)"]
  patterns: ["serveur → CLI par spawn(process.execPath, [cli, run, …params, --detach, --registry]) ; flags du serveur après les paramètres", "validation stricte du corps avant tout spawn", "focus posé sur le titre de l'écran atteint après navigation"]

key-files:
  created: [src/server/launcher.ts, test/launcher.test.ts, web/src/components/ActionsView.tsx, web/src/components/ActionFormView.tsx, web/src/components/CommandPalette.tsx, web/src/palette.ts, web/src/launch.ts, web/src/text.ts]
  modified: [src/server/app.ts, src/server/index.ts, src/server/serve.ts, src/runs/params.ts, web/src/api.ts, web/src/routes.ts, web/src/tokens.css]

key-decisions:
  - "Champ de premier niveau autre que actionId/params → 400 (plus strict que le plan)"
  - "Les actions restent chargées dans la palette (une lecture à l'ouverture avalait l'Entrée)"
  - "Pas de bouton Lancer sur les cartes de 02-04 : elles ne portent que des cloud-trigger"

duration: ~40min (APPLY en parallèle) + revue et corrections
started: 2026-10-16T06:24:00Z
completed: 2026-10-16T07:10:00Z
description: "Lancer une action depuis le dashboard : POST /api/runs → agenticos run --detach par le CLI, formulaire généré, palette Ctrl+K"
type: Summary
about: "agenticOS_isybuy"
---

# Phase 3 Plan 01 : Lancer depuis le dashboard — Summary

**Arnaud lance une action depuis le formulaire généré ou la palette Ctrl+K ; le serveur passe par `agenticos run --detach` (jamais un runner), le run apparaît aussitôt et se suit en direct.**

## Performance

| Metric | Value |
|--------|-------|
| Tâches | 3 réalisées (tâche 1 serveur par un agent Opus, tâches 2 et 3 web par un agent Sonnet, en parallèle) |
| Revue | 1 revue Opus indépendante : 0 bloquant, 3 importants, 11 mineurs ; importants et 7 mineurs corrigés |
| Tests | 335 → 384 (`npm test` vert), typecheck et build verts |

## Acceptance Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| AC-1 : Lancement par le CLI | Pass | spawn sans shell, `--detach --registry` après les paramètres, 202 après `ingest`, GET /api/runs/<id> → 200 en 3 ms après le 202 (curl, port 4681) |
| AC-1b : Rendu immédiat | Pass | 202 en 294 ms sur `cinq` (5 s), run EN_COURS puis OK |
| AC-2 : Erreurs traduites | Pass | 44 tests dans `test/launcher.test.ts` ; valeur piégée identique dans meta.json et dans le transcript d'`echo-args.ps1` ; 415/413/400/404/422/429/500/503 ; aucune pile dans un corps |
| AC-3 : Doublon (pré-contrôle) | Pass | deux POST simultanés → 202 + 409 ; 429 au-delà de 4 en vol ; 422 cloud-trigger sans spawn. Pré-contrôle temporaire, retiré en 03-02 (ADR-0011) |
| AC-4 : Formulaire | Pass | vu au navigateur : requis vide → erreur et focus, lancement → /runs/<id> avec focus sur le titre, 409 → `role="alert"` et lien vers le run |
| AC-5 : Palette | Pass | Ctrl+K, recherche sans accents (« egr » → « Égrène »), recherche serveur des CR, un seul POST par Entrée répétée, Échap rend le focus, console sans erreur Radix |

## Verification Results

- `npm test` : 384 tests, 384 réussis (après corrections de revue).
- `npm run typecheck`, `npm run build` : verts (avertissement habituel de taille de chunk).
- `npm ls @radix-ui/react-dialog` : une seule version, 1.1.23.
- Grep d'exécution : `grep -rnE "shell:\s*true|execSync|spawnSync|[^.]exec\(" src/server` vide. Le motif du plan (`exec\(`) attrape aussi trois `RegExp.exec` préexistants (`events.ts:152`, `search.ts:84`, `search.ts:95`) : ce ne sont pas des appels de `child_process`. Le passage de `FRONTMATTER.exec` à `text.match` dans `index.ts` n'a aucun effet sur le comportement.
- Chaîne réelle (vérification « Stop-ScheduledTask pendant un run ») : tâche temporaire `\AgenticOS\test-survie` sous `conhost --headless`, serveur sur 4683 avec dossiers temporaires, POST `cinq` → 202, `Stop-ScheduledTask` 0,8 s après → serveur arrêté ; le run finit **OK en 6,5 s**. Tâche retirée.
- Recherche sur 1 000 runs synthétiques : médianes de 32 à 110 ms selon la charge, maximum 193 ms sur un appel ; sous 150 ms en médiane, donc pas de cache par époque. Mesure faite dans `%TEMP%`, pas sous OneDrive (report).
- Navigateur (serveur de test 4681, registre de fixtures) : formulaire `echo` avec chemin relatif → OK ; palette « cinq » → lancement et navigation ; console sans erreur.

## Deviations from Plan

| Type | Count | Impact |
|------|-------|--------|
| Corrections de revue | 10 | Échap pendant un envoi bloqué ; plus de navigation d'un formulaire démonté ; `wantForm` remis à faux ; `useId` pour les titres ; jeton `--shadow-accent` ; longueur de ligne de commande +3 par argument ; type MIME comparé exactement ; `registryFile` résolu ; tests d'environnement du CLI et de relâchement du verrou en vol |
| Régression trouvée au navigateur | 2 | Palette qui ne lisait les actions qu'à l'ouverture : Entrée tapée aussitôt avalée (corrigé, actions toujours chargées) ; Entrée qui ouvrait un ancien CR au lieu de lancer (corrigé par l'agent web, voir ci-dessous) |
| Écarts assumés | 3 | 400 pour un champ inconnu ; `cmdk` et Radix en `devDependencies` (convention du dépôt : le serveur sert `dist/`) ; raccourcis en plus (Maj+Entrée → formulaire, Ctrl+Entrée lance depuis le formulaire) |

### Hors plan, même session

- Tâche `\AgenticOS\serveur` : cause du `0xC000013A` trouvée (fenêtre Windows Terminal ouverte à l'ouverture de session, sa fermeture tue le serveur). Correctif `conhost.exe --headless` dans `Install-StartupTask.ps1` et surveillance du pid de conhost dans `Start-Server.ps1` ; commit séparé.

### Deferred Items

- Erreurs `launch:<id>` sans plafond ni expiration (revue, mineur 4) ; doublon possible après un échec d'ingestion (mineur 5) ; chemins comparés avec la casse (mineur 8) : sans objet après 03-02, qui retire le pré-contrôle du serveur.
- Recherche sur 1 000 runs à remesurer sous OneDrive.
- Issue reportée « arg de script commençant par `-` » : **fermée**, `--valeur=-Force` et `--mode=--detach` ressortent tels quels dans meta.json et dans le transcript du script (`test/launcher.test.ts`).

## Next Phase Readiness

**Ready :** `translateCliExit` accueille le code 4 de 03-02 ; `POST /api/runs` servira Rejouer (03-03).

**Concerns :** jusqu'à 03-02, rien ne limite le nombre de runs simultanés lancés depuis le dashboard.

**Blockers :** aucun.

---
*Phase: 03-lancer, Plan: 01 — Completed: 2026-10-16*
