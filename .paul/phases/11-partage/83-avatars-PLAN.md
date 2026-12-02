# #83 — Avatars d'iZy au choix : plan court

**But :** Arnaud choisit l'apparence d'iZy parmi cinq avatars (le robot, le renard, l'ours, Claude et l'axolotl ; D265), dans le menu d'iZy ou la palette ; chaque avatar exprime les six mines, porte le bonnet en décembre et garde l'onde et les confettis.

**Spec :** ADR-0049 (D259 à D264, grilling du 2 décembre 2026 ; D265 à D270, maquettes du même jour) ; ADR-0016 (iZy, préférences du navigateur) ; ADR-0035 § 3 et § 9 (bonnet, ancres par avatar).

**Branche :** AgenticOS `feat/83-avatars` (worktree `C:\dev\agenticos-83`, tiré d'`origin/main`). #9 tourne en parallèle (`C:\dev\agenticos-9`) : ne pas toucher `persona.ts`, `persona.yaml`, `HomeBubble`, `RunIzy`, la bulle.

## Étapes

1. **Planche des six candidats** (skill `/impeccable:impeccable`, maquette jetable dans `docs/design/avatars-83/`) : renard low poly, ourson polaire, pieuvre orange, chouette, axolotl, manchot, en calme et inquiet, à 88 et 236 px, deux thèmes. Arnaud en garde trois.
2. **Maquettes complètes** des cinq avatars : six états, deux thèmes, bonnet, 44, 88, 190 et 236 px. Arnaud choisit ; les noms et libellés lui sont soumis à part. ADR-0049, section « Avatars retenus », complétée (D265 et suivantes).
3. **Préférence, tests d'abord** — `web/src/izy/avatar.ts`, `web/src/prefs.ts` (`avatar`, `setAvatar`) ; `test/prefs.test.ts`.
4. **Coquille et robot, tests d'abord** — `web/src/izy/figureView.ts`, `web/src/izy/avatars/robot.ts`, `IzyFigure.tsx` réduit aux crochets ; `test/izy-avatar.test.ts` (six états, onde, confettis, bonnet). Le robot doit rester identique à l'écran (contrôle dans le navigateur).
5. **Quatre avatars, tests d'abord** — `web/src/izy/avatarKit.ts` (yeux, bras, tablette), `web/src/izy/avatars/<id>.ts`, `web/src/izy/hatView.ts` (bonnet pur), `avatars.css`, jetons dans `tokens.css` ; tables d'ancres du bonnet.
6. **Choix, tests d'abord** — `palette.ts` et `CommandPalette.tsx` (`cmd:avatar:<id>`), `IzyMenu.tsx` et `izy.css` (groupe « Avatar » en tête) ; `test/palette-commands.test.ts`, test de câblage du menu.
7. **Docs** — guide utilisateur (menu d'iZy, palette), PRD (exigence nouvelle), DESIGN.md (section iZy), `graphify update .`.

## Fin

Revue indépendante du diff (opus), corrections dans le même lot, un seul `npm run ci` lancé seul, veille bloquée, puis push et une PR ; fusion à jour de `main` et CI verte. Preuve en décembre (bonnet visible) : captures des cinq avatars dans le navigateur intégré, sur l'accueil, la carte du run, la fin de run et les toasts. Livraison après accord d'Arnaud.
