# #82 iZy en tenue de Noël — plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requis : superpowers:subagent-driven-development. Cases `- [ ]` pour le suivi.

**But :** en décembre, iZy porte un bonnet (variante B « Pointe ») dans tous ses dessins, la barre haute une guirlande « Ampoules », l'inbox zero une neige de 4 s, et 40 % des répliques joyeuses viennent d'une banque `noel` ; une seule case « Tenue de Noël » (menu d'iZy, palette) coupe le tout.

**Architecture :** un module pur `web/src/izy/season.ts` (fenêtre, date simulée, flocons) et la préférence `saison` de `prefs.ts` alimentent `useSeason()` ; chaque pièce (bonnet, guirlande, neige, tirage `noel`) lit cet état et rend `null` hors saison. Le serveur ne sait rien de la saison : il valide seulement la banque `noel` de `persona.yaml`.

**Stack :** Node 24 + TypeScript (types retirés nativement), Hono, React + Vite + Motion. Tests `node --test`.

**Spec :** `docs/adr/0035-izy-saison-de-noel.md` (fait foi : signatures du « Contrat d'implémentation », valeurs, règles, complément du 26 novembre 2026 compris : le corps de l'ADR est aligné sur D108 à D112 et D123), décisions D86 à D90, D102 à D105, D108 à D112, D123 dans #82. Maquettes jetables (hors dépôt, à titre de repère : l'ADR l'emporte sur elles) : `C:\Users\Arnaud\AppData\Local\Temp\claude\e16094d5601e1997\7ebea2a1-f4a6-4880-87d0-7dc3cac705fe\scratchpad\maquettes-82\` (`NOTES.md`, `bonnet.html`, `guirlande.html`, `neige.html`, `menu.html`).

## Contraintes globales

- M5 en observation : `run`, `continue`, le worker, le runner, le launcher, les permissions et `POST /api/runs` ne changent pas ; les empreintes de `test/fixtures/m5/` ne changent pas ; aucun test de non-régression de M5 n'est touché. Aucune route nouvelle (seul `GET /api/persona` gagne des champs, sans toucher à `src/server/app.ts`).
- Aucun identifiant renommé : clé `agenticos:prefs:v1`, `IzyState`, `IzyExpression`, `PersonaEvent`, classes `iz-*`, `persona.yaml` en `version: 1`. Rien en dur (ADR-0026) côté serveur ; le serveur n'écrit rien de plus.
- Aucune animation en boucle (pas de `infinite`, pas de clignotement d'opacité), mouvement réduit respecté, aucun statut porté par la seule couleur (`PRODUCT.md`, `DESIGN.md`). Pas de `setInterval` ni de `setTimeout` pour la date ; un seul `setTimeout` par chute, de `min(plus longue chute, SNOW_MS) + 50` ms, annulé au démontage ou à une nouvelle chute.
- Textes en français, interface à l'infinitif et à l'impersonnel ; identifiants en anglais, sauf `estSaisonNoel`. Règles d'écriture de `persona.yaml` valables pour `noel` : vouvoiement, 18 mots au plus, ni émoji, ni point d'exclamation, ni tiret cadratin, aucune ironie sur Arnaud.
- La clé `agenticos:izy:date` est notée dans l'ADR, jamais dans le guide utilisateur (D89).
- **Un implémenteur ne commite pas et ne lance que les tests de ses fichiers** (`node --test test/<fichier>.test.ts`, jamais la suite entière ; `npm run typecheck` permis). Le chef commite par lot : `git add` fichier par fichier, message en français avec `#82` écrit dans un fichier `.txt` puis `git commit -F` (accents). Deux sous-agents n'écrivent jamais le même fichier : la propriété ci-dessous fait foi.
- Modèles : haiku (recherche, docs simples), sonnet (implémentation avec ses tests, écrans, correctifs), opus (revue finale et revue de sécurité indépendante, lecture seule).

## Décisions D108 à D112 et D123 : déjà dans l'ADR-0035 (rappel, l'ADR fait foi)

Le complément du 26 novembre 2026 est écrit et le corps de l'ADR est aligné ; aucun commit docs n'est à faire avant le lot A. Rappel de ce que les lots appliquent : (1) bonnet variante B « Pointe » (D108, D123) : tracés du cône, du liseré et du pompon en repère propre, **ancres définitives de la table du §3 (six états, échelle 1, x 100, y 66 sauf `inquiet` 68, angle +4° sauf `hors_ligne` 0°), plus aucune ancre provisoire ni lecture de `NOTES.md` pour elles**, vivant dans `web/src/izy/hat.ts` avec `hatPompomPoint` ; jetons `--color-noel-red`, `--color-noel-red-off` (rouge éteint de `hors_ligne`, D112) et `--color-noel-fur` ; recouvrements de pastilles acceptés (`a_valider`, `inquiet`, `hors_ligne`) et filet clair autour du « ! » ; (2) guirlande « Ampoules » (D109) : 14 px **sous** le filet bas de la barre (`top: 100%`), `z-index: -1` dans le contexte d'empilement de `.topbar`, motif de 240×14 à cinq festons, jetons de statut existants sans rouge, statique, peinte par `Garland.tsx` et `season.css` ; `.topbar__inner` et `styles.css` ne changent pas ; (3) neige devant le contenu, sous toasts et palette (D110) : `--z-snow: 45`, `contain: strict`, `pointer-events: none`, `aria-hidden`, portail dans `document.body` ; (4) 20 flocons à 600 px ou moins, 30 au-delà (D112) : `snowflakeCount(largeur)`, `SNOW_FLAKES_NARROW`, `SNOW_NARROW_MAX` ; (5) aucun signe dans la bulle pour une réplique de saison ; (6) une seule case « Tenue de Noël » pour bonnet, guirlande, neige et répliques (D111), dont l'aide nomme la guirlande. Quand l'ADR et `NOTES.md` divergent, l'ADR l'emporte. Le chef signale à Arnaud les défauts de D112 « à contester dans la PR ».

## Ordre de fusion et fichiers partagés avec #40 et #79

Ordre : **#82, puis #40, puis #79**. Le plan est conçu pour que #82 soit fusionnée seule avant le 15 décembre 2026.

- **#82 possède en premier** : `web/src/components/CommandPalette.tsx`, `web/src/palette.ts`, `web/src/prefs.ts`, `persona.yaml`, `web/src/izy/persona.ts`, `src/server/persona.ts`, `web/src/tokens.css` (ajouts seulement), `web/src/izy/IzyFigure.tsx`, `figure.css`, `IzyMenu.tsx`, `Header.tsx`, `InboxView.tsx`.
- **#82 ne touche pas** `web/src/api.ts` ni `src/server/app.ts` : #40 et #79 les gardent sans conflit.
- **Partagés en lecture/écriture avec #40 et #79** : `docs/guide-utilisateur.md` (#82 : sous-section « iZy, le son et les toasts » seulement) et `docs/PRD.md` (#82 : une exigence et un concept). #40 et #79 rebasent sur `main` après la fusion de #82 et ajoutent leurs commandes de palette à `buildCommands` sans changer l'ordre des paramètres ajoutés ici (`actions.setSeason`, `inSeason`).
- Avant chaque lot, le chef lance `git fetch` ; une divergence de `main` sur un fichier possédé est fusionnée avant de lancer l'agent.

## Points de revue (1 à 4 épinglés par un test du lot indiqué ; le 5 par la vérification à l'écran du lot G)

1. Clé de date simulée invalide, absente ou `getItem` qui lève : date réelle, jamais d'exception → lot A.
2. Jamais de réplique `noel` sur panne, hors ligne, lot avec `PANNE` ou `PARTIEL` ; `noel` refusé par le schéma sur un autre événement → lot B.
3. Préférence coupée : ni bonnet, ni guirlande, ni neige, ni réplique `noel`, et la valeur stockée survit hors saison → lots A, B, D.
4. Mouvement réduit : `Snowfall` ne monte rien ; aucune règle `infinite` dans les feuilles ajoutées → lot D.
5. Le bonnet passe sous les pastilles (`iz-sweat`, `iz-alert`, `iz-ask`, `iz-plug`, `iz-spark`, `iz-mark`, dessinées après `iz-body`) et elles restent lisibles : les recouvrements de D123 sont acceptés (losange de `a_valider` sur la pointe et le pompon, « ! » sur le cône avec son filet clair, goutte sur le bout du liseré, cordon de prise sur le cône), aucun test d'évitement ; bas du liseré posé sur la tête sans jour dans les six états → lots C (ancres) et G (à l'écran).

---

## Lot A — Saison, préférence, jetons (sonnet) · aucune dépendance

**Fichiers possédés :** Créer `web/src/izy/season.ts`, `web/src/izy/useSeason.ts`, `test/season.test.ts` ; Modifier `web/src/prefs.ts`, `web/src/tokens.css` (ajouts, valeurs de l'ADR « Contrat d'implémentation » : `--color-noel-red`, `--color-noel-red-off`, `--color-noel-fur`, `--color-noel-snow`, `--color-noel-snow-dot` en `light-dark()`, `--z-snow: 45`, `--motion-snow: 4000ms`), `test/prefs.test.ts`.

**Consomme :** `StorageLike`, `subscribePrefs`, `getPrefs` existants de `prefs.ts`.
**Produit :** exactement le contrat de l'ADR : `SEASON_DATE_KEY`, `SNOW_FLAKES`, `SNOW_MS`, `estSaisonNoel`, `parseSeasonDate`, `seasonDate(options?)`, `readSeason`, `snowflakes(count?)`, `useSeason`, `seasonFestive` ; plus du complément : `SNOW_FLAKES_NARROW = 20`, `SNOW_NARROW_MAX = 600`, `snowflakeCount(width: number): number` (20 pour 600 px ou moins, 30 au-delà). `snowflakes(count?)` est déterministe (mulberry32, graine 82, aucun `Math.random`). `prefs.ts` : `saison` (défaut `true`, `parsePrefs`, `sameValue`, `set`, `setSeason`). `season.ts` n'importe ni DOM ni React ; `useSeason.ts` seul importe React.

**Tests à écrire avant le code**
- `test/season.test.ts` (nouveau) : `estSaisonNoel` (30 nov. 23:59 faux, 1er déc. 00:00 vrai, 31 déc. 23:59:59,999 vrai, 1er janv. faux, juin faux) ; `parseSeasonDate` (`2026-12-05` vaut le 5 décembre à 12:00 locales ; refusés : `null`, `''`, `2026-12-5`, `2026-13-01`, `2026-00-10`, `2026-02-30`, `' 2026-12-01'`, `'2026-12-01 '`, `'2026-12-01\n'`, `2026-12-01T10:00`, `05/12/2026`) ; `seasonDate` avec faux stockage (clé valide, invalide, `getItem` qui lève, stockage `null`, `now` injecté ; `console.info` une seule fois par chargement) ; `readSeason` (quatre combinaisons) ; `snowflakes(30)` (30 éléments, bornes de chaque champ de l'ADR : taille par forme, `delay` 0 à 1 100, `duration` 2 500 à 2 900, `x` 0 à 100, `drift` 14 à 40 en valeur absolue, `rotate` 60 à 150 ; `delay + duration ≤ 4000` ; étoiles et points mêlés ; deux appels identiques) ; `snowflakes(20)` rend 20 éléments ; `snowflakeCount` : 375 → 20, 600 → 20, 601 → 30, 1920 → 30.
- `test/prefs.test.ts` (existant, assertions mises à jour) : `DEFAULT_PREFS` vaut `{ son: { actif: false, volume: 0.25 }, bulles: 'toutes', saison: true }` ; JSON sans `saison` → `true` ; `saison` non booléen → `true` sans perdre `son` ni `bulles` ; `set({ saison: false })` écrit et prévient une fois, valeur identique sans effet ; événement `storage` qui ne change que `saison` prévient.

- [ ] Tests rouges → code → verts : `node --test test/season.test.ts test/prefs.test.ts`, puis `npm run typecheck` → chef commite `feat(web): fenêtre de saison, préférence saison et jetons de Noël (#82)`.

**Sortie :** tests verts, typecheck vert, aucun autre fichier touché.

## Lot B — Persona : schéma serveur, tirage, YAML, répliques (sonnet) · le serveur et le YAML en parallèle de A ; les quatre appelants après A

**Fichiers possédés :** Modifier `src/server/persona.ts`, `persona.yaml`, `web/src/izy/persona.ts`, `web/src/izy/Izy.tsx`, `web/src/components/HomeBubble.tsx`, `web/src/components/InboxZero.tsx`, `web/src/components/RunIzy.tsx` (passer `{ festive: seasonFestive }` et `festive: festiveAllowed(...)` seulement) ; tests Modifier `test/persona.test.ts`, `test/izy-persona.test.ts` ; Créer `.paul/phases/08-sujets/82-noel-repliques.md` (tableau des 50 répliques : événement, voix, texte, variables, nombre de mots).

**Consomme :** `seasonFestive` (`useSeason.ts`) et `readSeason` (`season.ts`) du lot A.
**Produit :** contrat de l'ADR § « src/server/persona.ts » et « web/src/izy/persona.ts » : `PERSONA_EVENTS[e].noel`, `EVENT_KEYS` ∪ `noel`, `SETTING_RANGES` et `DEFAULT_SETTINGS` avec `part_noel` (0 à 1, défaut 0,4), `PersonaNoelBanks`, `createPersonaPicker(random, initial, { festive })`, `PickOptions.festive`, `festiveAllowed(expression, statuses?)` ; bloc `noel` (jarvis + glados, 5 répliques chacun) sur exactement `run_ok`, `lot_termine`, `inbox_zero`, `debut_journee`, `debut_journee_vide` ; paragraphe d'en-tête de `persona.yaml` sur `noel` et `part_noel`. Sans banque `noel`, ou hors saison, aucun aléa consommé.

**Tests à écrire avant le code**
- `test/persona.test.ts` : `noel` valide chargé (jarvis et glados) ; `noel` sur `run_panne` → erreur `evenements.run_panne.noel`, événement gardé ; `noel` non objet, sans jarvis (glados ignorée aussi), clé inconnue (avertissement) ; variable hors événement → réplique écartée ; doublon dans `noel` ; moins de 5 répliques → avertissement ; `part_noel` 0,4 chargé, 1,5 refusé (défaut 0,4) ; `countLines` compte `noel`. Bloc « persona.yaml du dépôt » : `noel` exactement sur les cinq événements, 5 répliques au moins par voix, aucune `{cout}` ni `{cause}`, règles d'écriture et absence de doublon étendues à `noel`.
- `test/izy-persona.test.ts` : `festive` absent ou faux → jamais `noel` et suite de tirages existante identique ; `part_noel` 1 → toujours `noel`, 0 → jamais ; part observée proche de 0,4 sur 2 000 tirages à graine fixe ; glados de `noel` selon `part_glados`, repli sur jarvis de `noel` ; réplique `noel` à variable nulle écartée, repli sur la banque ordinaire ; `PickOptions.festive: false` → jamais `noel` ; pas de répétition immédiate (sacs `noel_jarvis`, `noel_glados`), sacs vidés au changement d'empreinte ; `festiveAllowed` (panne, hors ligne, lot avec `PANNE` ou `PARTIEL`, lot tout `OK`, calme) ; `festive: () => readSeason(true, new Date(2026, 11, 24)).active` vrai et `new Date(2026, 10, 30)` faux ; `countLines` compte `noel`.

- [ ] Tests rouges → code → verts : `node --test test/persona.test.ts test/izy-persona.test.ts`, puis `npm run typecheck` ; répliques écrites sans test de qualité (jugées par Arnaud sur le tableau) → chef relit le tableau et le règle avec les règles d'écriture, commite `feat(persona): banque noel, tirage de saison et schéma serveur (#82)`.

**Sortie :** tests verts, `GET /api/persona` sert `noel` et `part_noel`, le tableau des répliques existe et sera collé dans la PR.

## Lot C — IzyHat et ancres (sonnet) · après A

**Fichiers possédés :** Créer `web/src/izy/hat.ts` (pur : `HatAnchor`, `HAT_ANCHORS`, `hatPompomPoint(anchor)`), `web/src/izy/IzyHat.tsx` (ré-exporte `HAT_ANCHORS`, `HatAnchor` ; compose le `<g className="iz-hat">`), `test/izy-hat.test.ts` ; Modifier `web/src/izy/IzyFigure.tsx` (prop `hat?`, `data-hat`, `IzyHat` dernier enfant de `iz-body`, après la tablette), `web/src/izy/figure.css` (pose du bonnet par `--hat-x`, `--hat-y`, `--hat-a`, `--hat-s` avec transition `--motion-slow` et `transition: none` en mouvement réduit ; `--hat-red` ← `--color-noel-red`, `--color-noel-red-off` pour `hors_ligne` ; antenne et boule masquées par `.izy-figure[data-hat][data-izy]` ; filet de surface autour de `.iz-alert` quand `data-hat`).

**Consomme :** `useSeason` (A), jetons `--color-noel-red`, `--color-noel-red-off`, `--color-noel-fur` (A). **Ancres : la table du §3 de l'ADR (D123), définitive** : calme, travail, a_valider, content `{ x: 100, y: 66, angle: 4, scale: 1 }` ; inquiet `{ x: 100, y: 68, angle: 4, scale: 1 }` ; hors_ligne `{ x: 100, y: 66, angle: 0, scale: 1 }`. Tracés de l'ADR : cône, liseré, pompon, dans cet ordre, repère propre (origine au milieu du bas du liseré), contour `var(--iz-rim)` de 3.
**Produit :** `IzyHat(props: { anchor: HatAnchor }): JSX.Element`, `HAT_ANCHORS: Readonly<Record<IzyState, HatAnchor>>` et `hatPompomPoint(anchor)` (dans `hat.ts`, ré-exportés par `IzyHat.tsx`), prop `IzyFigureProps.hat?: boolean` (absente : `useSeason().active`). Le bonnet est décoratif (`aria-hidden`), sans mouvement propre, passe sous les pastilles ; les recouvrements de pastilles de D123 sont acceptés, l'ancre ne sert jamais à fuir une pastille.

**Tests à écrire avant le code**
- `test/izy-hat.test.ts` (sur `web/src/izy/hat.ts`, pur) : `HAT_ANCHORS` a exactement les six clés de `IzyState` ; table complète des six états aux valeurs de D123, `scale` égal à 1 dans les six ; `hors_ligne` a un angle nul, `inquiet` un `y` de 68, les quatre autres `y` 66 et angle 4 ; `hatPompomPoint` calculé par ancre appliquée à (-38, -55) : sans angle (`hors_ligne`) (62, 11), avec +4° (`calme`) environ (65,93 ; 8,48) et (`inquiet`) environ (65,93 ; 10,48), à 0,01 près ; chaque point reste dans la boîte 200×210. **Aucune assertion d'évitement des pastilles, ni de pompon hors des zones `iz-alert`, `iz-ask`, `iz-plug`, `iz-mark`, ni de liseré au-dessus de y = 66** : D123 accepte les recouvrements et pose le bas du liseré sur la tête à y = 66 (68 en `inquiet`).
- Le rendu (bonnet derrière les pastilles, antenne masquée, filet du « ! ») se vérifie à l'écran au lot G : pas de test de composant dans le dépôt.

- [ ] Tests rouges → code → verts : `node --test test/izy-hat.test.ts`, puis `npm run typecheck` → chef commite `feat(web): bonnet de Noël d'iZy, composant IzyHat et ancres (#82)`.

**Sortie :** tests verts ; aucun appelant existant d'`IzyFigure` modifié ; le chef regarde les six états à 40, 88 et 236 px (clair et sombre) avant de passer au lot D.

## Lot D — Guirlande, neige, menu, palette (sonnet, deux agents) · après A ; en parallèle de B et C

Deux sous-agents aux fichiers disjoints.

### D1 — Guirlande et neige

**Fichiers possédés :** Créer `web/src/izy/Garland.tsx`, `web/src/izy/Snowfall.tsx`, `web/src/izy/snowModel.ts`, `web/src/izy/season.css`, `test/snow-model.test.ts` ; Modifier `web/src/components/Header.tsx` (rendre `<SeasonGarland />` comme dernier enfant de `<header className="topbar">`, après `.topbar__inner`), `web/src/components/InboxView.tsx` (`snowKey`, `<Snowfall playKey={snowKey} />`). **`web/src/styles.css` n'est pas touché** : la guirlande est peinte dans `season.css` et `Header.tsx`, aucune règle de `.topbar__inner` ni de `styles.css` ne change.

**Consomme :** `useSeason`, `snowflakes`, `snowflakeCount`, `SNOW_MS` (A), jetons `--color-noel-snow`, `--color-noel-snow-dot`, `--z-snow`, `--motion-snow` (A).
**Produit :** `SeasonGarland(): JSX.Element | null` (`null` si `useSeason().active` est faux) : `position: absolute; left: 0; right: 0; top: 100%; height: 14px; z-index: -1; overflow: visible; pointer-events: none`, pendue 14 px **sous** le filet bas de la barre (le `z-index: -1` la range sous le contenu de la barre dans le contexte d'empilement de `.topbar`), `<svg width="100%" height="14" aria-hidden="true" focusable="false">` rempli par un `<pattern>` (id par `useId`, `userSpaceOnUse`) de 240×14 à cinq festons de 48 px (fil, culot, ampoule en losange aux jetons `--color-status-ok`, `--color-accent`, `--color-status-partiel`, `--color-status-en-cours`, `--color-status-a-valider`, aucun rouge), sans animation ni transition. `Snowfall(props: { playKey: number }): JSX.Element | null` : portail (`createPortal`) dans `document.body`, `<div className="snowfall" aria-hidden="true">` en `position: fixed; inset: 0; overflow: hidden; pointer-events: none; contain: strict; z-index: var(--z-snow)` (devant le contenu et la barre, sous toasts 50 et palette 60), `snowflakeCount(innerWidth)` flocons lus au déclenchement, `--fall` = `fall × innerHeight`. `snowKeyAfter(previousEmpty: boolean | null, empty: boolean | null, key: number): number` (+1 quand la boîte passe à l'affichage vide : première lecture vide, ou non vide → vide ; sinon inchangé ; `null` = pas encore lue). Neige : une itération (`izy-snow`, jamais `infinite` ; `izy-sway` en 2 itérations alternées), un seul `setTimeout` de `min(plus longue chute, SNOW_MS) + 50` ms annulé au démontage ou à une nouvelle chute (une nouvelle clé relance sans empiler), rien monté si `matchMedia('(prefers-reduced-motion: reduce)').matches` au déclenchement, garde-fou CSS `@media (prefers-reduced-motion: reduce) { .snowfall { display: none; } }`.

**Tests à écrire avant le code :** `test/snow-model.test.ts` : première lecture vide → +1 ; première lecture non vide → inchangé ; non vide → vide → +1 ; vide → vide → inchangé (relecture toutes les 5 s) ; vide → non vide → inchangé ; `null` → inchangé. Les « aucune règle `infinite` » et « aucun `setInterval` » sont vérifiés par la revue (lot H) et par `grep` du chef.

### D2 — Menu d'iZy et palette

**Fichiers possédés :** Modifier `web/src/izy/IzyMenu.tsx` (`fieldset` « Tenue de Noël » après « Son » et avant « Ce que j'ai dit », radios natifs `izy-seg` « Activée » / « Coupée », `name={`${name}-saison`}`, `onChange` → `setSeason`, visible seulement si `inSeason` ; aide sous le groupe : activée, « Bonnet, guirlande, neige à l'inbox zero et répliques de saison, jusqu'au 31 décembre. » (elle nomme la guirlande, comme la case qui commande aussi la guirlande, D111) ; coupée, « iZy reprend sa tenue habituelle. Rien d'autre ne change. » ; focus d'ouverture toujours sur « Bulles »), `web/src/izy/izy.css` (styles du fieldset, seulement si nécessaire), `web/src/palette.ts` (`buildCommands` : paramètres `actions.setSeason` et `inSeason?`, `cmd:saison` du groupe « Réglages » après `cmd:son`, seulement en saison), `web/src/components/CommandPalette.tsx` (les deux appels de `buildCommands`, liste et premier résultat sur Entrée, passent les mêmes arguments), `web/src/components/Icons.tsx` (`HatIcon`, icône de la commande) ; Créer `test/palette-commands.test.ts`.

**Consomme :** `setSeason`, `Prefs.saison` (A), `useSeason` (A).
**Produit :** contrat de l'ADR § « web/src/palette.ts » ; libellé « Ranger la tenue de Noël » (active) ou « Mettre la tenue de Noël » (rangée) ; méta « iZy porte sa tenue de Noël · jusqu'au 31 décembre » ou « La tenue de Noël est rangée » ; mots-clés `noel bonnet neige saison tenue fetes` ; `current: false`.

**Tests à écrire avant le code :** `test/palette-commands.test.ts` : hors saison (`inSeason` absent ou faux) aucune `cmd:saison` ; en saison, libellé « Ranger la tenue de Noël » si `prefs.saison` vrai, « Mettre la tenue de Noël » sinon, méta correspondante ; `run` appelle `setSeason` avec l'inverse ; `matchCommands(…, 'noel')` la retrouve ; l'ordre des commandes existantes est inchangé.

- [ ] Tests rouges → code → verts : `node --test test/season.test.ts test/snow-model.test.ts` (D1) et `node --test test/palette-commands.test.ts` (D2), puis `npm run typecheck` → chef commite D1 `feat(web): guirlande et neige de Noël (#82)` puis D2 `feat(web): interrupteur de la tenue de Noël, menu et palette (#82)`.

**Sortie :** tests verts ; pas de `setInterval` ni de `infinite` ajouté ; préférence coupée coupe guirlande et neige.

## Lot E — Homogénéisation impeccable des pages touchées (sonnet) · après B, C, D commités

**Fichiers possédés :** à la seule fin d'harmoniser, `web/src/components/Header.tsx`, `InboxView.tsx`, `HomeBubble.tsx`, `InboxZero.tsx`, `web/src/izy/IzyMenu.tsx`, `izy.css`, `season.css`, `web/src/home.css`, `web/src/inbox.css`, `web/src/styles.css`, `web/src/tokens.css` (jetons communs, sans renommage ; ni `.topbar__inner` ni les jetons `--color-noel-*`, `--z-snow` de l'ADR ne changent de valeur). Aucun écran non touché par #82 n'est refait.

**But :** que accueil, Inbox (« À relire », inbox zero), barre haute et menu d'iZy parlent la même langue visuelle : mêmes composants et mêmes jetons (espacements, rayons, ombres, `--z-*`, `--motion-*`) que le reste du produit, le bonnet, la guirlande et la neige sans valeur codée en dur, états de focus et cibles tactiles conformes à `DESIGN.md`. Méthode : skill `impeccable` (modes `polish` puis `harmonize`) lancé sur ces seules surfaces ; chaque changement relevé et justifié dans le rapport du lot.

**Tests :** aucun nouveau ; `node --test test/season.test.ts test/prefs.test.ts test/palette-commands.test.ts test/snow-model.test.ts test/izy-hat.test.ts` et `npm run typecheck` restent verts ; `npm run build` passe.

- [ ] Rapport des écarts corrigés → chef commite `style(web): homogénéisation des surfaces touchées par la tenue de Noël (#82)`.

**Sortie :** aucun identifiant ni classe `iz-*` renommé ; aucune valeur de couleur en dur ajoutée ; rapport listant fichier et raison par changement.

## Lot F — Docs (haiku) · après E ; commitées avec le commit de E (même commit que le visible, règle de CLAUDE.md)

**Fichiers possédés :** `docs/guide-utilisateur.md` (sous-section « iZy, le son et les toasts » : en décembre, bonnet, guirlande, neige à l'inbox zero, répliques de saison, case « Tenue de Noël » du menu d'iZy et commande de la palette ; ne cite pas `agenticos:izy:date`), `docs/PRD.md` (une exigence et le concept « tenue de saison »), `DESIGN.md` (ligne « neige » dans la table de « Motion », guirlande dans « Barre haute », jetons `--color-noel-red`, `--color-noel-red-off`, `--color-noel-fur`, `--color-noel-snow`, `--color-noel-snow-dot`, `--z-snow`, `--motion-snow`, bonnet dans la section d'iZy si la signature change), `docs/roadmap.md` (M7 : #82 livrée). L'ADR-0035 n'est pas dans ce lot : seul le chef la modifie (complément déjà écrit ; valeurs finales relevées dans le code en fin de E).

- [ ] Relu par le chef (valeurs contre le code : ancres, densité, jetons).

## Lot G — Vérification à l'écran (sonnet, outils du navigateur intégré) · après E

**Fichiers possédés :** hors dépôt seulement, `C:\Users\Arnaud\AppData\Local\Temp\claude\e16094d5601e1997\7ebea2a1-f4a6-4880-87d0-7dc3cac705fe\scratchpad\demo-82\` (script de démo, configuration temporaire, dossiers `runs` et `sujets`, captures).

**Produit :** un script qui démarre `agenticos serve` en **port 4797**, isolé (faux claude `AGENTICOS_CLAUDE`, `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR`, `AGENTICOS_SUBJECTS_DIR`, `AGENTICOS_PERSONA_FILE` vers le `persona.yaml` du worktree), avec des runs dans les états utiles (rien en cours pour l'inbox zero, un run en panne, un lot mêlé). Aucun run réel (D90). À l'écran, la clé `agenticos:izy:date` posée à `2026-12-10` puis retirée.

- [ ] Vérifications (spec § 8, « Vérification à l'écran ») : six états d'iZy aux tailles 40, 44, 88, 190 et 236 px, clair et sombre, pastilles lisibles sous le bonnet (recouvrements de D123 acceptés : losange de `a_valider` sur la pointe et le pompon, goutte et « ! » en `inquiet` avec son filet clair, cordon de prise en `hors_ligne`), bas du liseré posé sur la tête sans jour dans les six états ; guirlande à 375, 700 et 1920 px, pendue sous le filet de la barre, focus clavier sur chaque bouton de la barre (anneaux devant la guirlande) ; neige à l'inbox zero (accueil chargé vide, passage à zéro, retour sur l'accueil, devant le contenu et sous toasts et palette, clic sur la bulle d'iZy reçu pendant la chute, calque retiré du DOM après environ 4 s, 20 flocons à 375 px et 30 à 1440 px) ; mouvement réduit : aucun `.snowfall` dans le DOM ; préférence coupée : ni bonnet, ni guirlande, ni neige, ni réplique `noel` ; hors saison (clé retirée et date réelle) : ni bonnet, ni guirlande, ni case dans le menu, ni commande dans la palette ; aucune erreur dans la console ; aucune barre de défilement horizontale à 375 px.
- [ ] Liste des écarts remise au chef, qui lance un lot de correctifs (sonnet, fichiers du lot propriétaire, un agent par fichier) avant H ; le serveur de démo et le navigateur sont arrêtés au retour de l'agent.

## Lot H — Revue finale, CI locale, PR (opus puis chef)

- [ ] **Revue opus indépendante** de la branche (lecture seule, aucun test pendant la suite) : ADR-0035 et son complément contre le code ; M5 intact (`git diff main -- src/runs src/server/launcher.ts src/cli.ts test/fixtures/m5` vide) ; aucun `infinite`, `setInterval` ni `Math.random` ajouté dans `web/src/izy/` côté neige ; identifiants non renommés ; points de revue 1 à 4 couverts par un test, le 5 par la vérification à l'écran du lot G ; `styles.css` non modifié par D1 ; aucune assertion d'évitement des pastilles dans `test/izy-hat.test.ts`.
- [ ] **Revue de sécurité opus indépendante**, seconde instance, brief distinct : lecture défensive de `agenticos:izy:date` (aucune valeur passée à une requête, à `innerHTML` ni à une ligne de commande), validation stricte de la banque `noel` (injection de variables, tailles bornées, clés inconnues), répliques rendues en texte brut, aucune route ni écriture ajoutée côté serveur, `createPortal` de la neige sans capture de clic, mouvement réduit.
- [ ] Corrections en une vague (sonnet, un agent par fichier, aucun fichier partagé), re-revue haiku des seuls fichiers corrigés ; le chef commite `fix: corrections de la revue finale de #82`.
- [ ] `graphify update .` ; `git fetch`, fusion d'`origin/main` si besoin ; `npm run ci` **une seule passe**, lancée seule, veille bloquée (`request_keep_awake`), avant tout `git push` (règle d'Arnaud, #32).
- [ ] PR unique vers `main` : description avec le tableau des répliques (`82-noel-repliques.md`), les défauts D112 « à contester », les captures du lot G, et la mention des fichiers partagés pour #40 et #79. Arnaud relit et corrige les répliques avant la fusion (D104) ; les corrections de textes entrent dans le même push.
- [ ] Après fusion : pull du dépôt de production, `npm run build`, redémarrage de `\AgenticOS\serveur` hors créneaux et sans run en cours, `/api/health` et registre sans erreur, contrôle à l'écran en production avec la clé de date puis retrait de la clé. Aucun run réel (D90).
- [ ] Traçabilité (CLAUDE.md) : issue #82 « In progress » au démarrage, un commentaire de fin de session (fait, reste, décisions, blocages), statut « Done » et issue fermée à la fusion ; `docs/sessions/` mis à jour.
