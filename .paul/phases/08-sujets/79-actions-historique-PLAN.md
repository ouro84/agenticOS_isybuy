# #79 Revoir les écrans Actions et Historique — plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requis : superpowers:subagent-driven-development. Cases `- [ ]` pour le suivi.

**But :** Actions regroupée par étape de parcours (routines planifiées en cartes, « À regarder », description et dernier passage écrits, filtre `/`) et Historique à une barre d'outils, cinq tuiles de groupe, bandeaux repliés, vue par jour ou par action, 14 jours puis « jours de plus », ligne avec paramètre et sujet.

**Architecture :** des fonctions pures (`statusGroupOf`, `groupByAction`, `actionBlocks`, `paramPreviewOf`, `viewPrefs`) portent toute la logique et se testent sans DOM ; deux champs de plus dans `RunSummary` et `/api/actions` (`journeys`, `description`) viennent du serveur ; les écrans ne calculent rien. Les parties pures partent tout de suite ; ce qui touche `api.ts`, `app.ts`, `CommandPalette.tsx`, `palette.ts` attend la fusion de #82 puis de #40.

**Stack :** Node 24 + TypeScript (types retirés nativement), Hono, React + Vite + Motion. Tests `node --test`.

**Spec :** `docs/adr/0034-actions-et-historique-regroupements-et-filtres.md` (fait foi, complément du 26 novembre 2026 sur D118 à D122 compris : le corps de l'ADR est aligné et son « Contrat d'implémentation » donne les signatures), décisions D79 à D85, D98 à D101, D106, D107, D118 à D122 dans #79, critique `scratchpad\critique-79.md`. Maquettes validées (hors dépôt) : `C:\Users\Arnaud\AppData\Local\Temp\claude\e16094d5601e1997\7ebea2a1-f4a6-4880-87d0-7dc3cac705fe\scratchpad\maquettes-79\` : `actions-a.html` (lignes denses) et cartes de routines de `actions-b.html`, `historique-b.html` (barre B), `NOTES.md`, `src\maq.css`.

## Contraintes globales

- M5 en observation : `run`, `continue`, le worker, le runner, le launcher, les permissions, `POST /api/runs` ne changent pas ; `test/fixtures/m5/` inchangé ; `git diff main -- src/runs src/server/launcher.ts src/cli.ts test/fixtures/m5` vide à chaque lot. `maskSecrets` (`src/runs/secrets.ts`) est importé, jamais modifié : s'il faut le modifier, le lot s'arrête et le chef décide.
- Aucun identifiant ni clé d'URL renommé (`actionId`, `provider`, statuts, routes, `q`, `action`, `provider`, `status`, `period`, `from`, `to`, `unread`). `groupRuns`, `preflight`, `preflightReady`, `isLaunchable`, `lastResultOf`, `activityByAction`, `NextPassage`, `useMinuteClock`, `releveColumns`, `periodOf`, `periodPatch` et leurs tests : signatures et attentes intactes. `ActionsScreen({ selectedId, renderOrder })` garde sa signature ; son corps change.
- Rien en dur (ADR-0026) ; coquille neutre (ADR-0001) : AgenticOS ne livre aucune description. Le serveur n'écrit rien de plus.
- Toute valeur relue (`meta.json`, `params`) est non fiable (ADR-0015) : texte brut (nœud texte React), jamais Markdown, HTML, lien, ni renvoyé au serveur ou en ligne de commande, ni utilisé pour Rejouer.
- Textes en français, interface à l'infinitif et à l'impersonnel ; identifiants en anglais. Direction visuelle : `DESIGN.md`, `PRODUCT.md` ; aucun statut porté par la seule couleur ; aucune animation en boucle ; cibles de 44 px au tactile seulement, 34 px en bureau.
- **Un implémenteur ne commite pas et ne lance que les tests de ses fichiers** (`node --test test/<fichier>.test.ts`, jamais la suite entière ; `npm run typecheck` permis). Le chef commite par lot : `git add` fichier par fichier, message en français avec `#79` écrit dans un `.txt` puis `git commit -F`. Deux sous-agents n'écrivent jamais le même fichier : la propriété ci-dessous fait foi.
- Modèles : haiku (recherche, docs simples, re-revue), sonnet (implémentation avec ses tests, écrans, correctifs), opus (revue finale et revue de sécurité indépendante, lecture seule).

## Écarts avec le premier jet de l'ADR-0034 : déjà écrits dans son complément du 26 novembre 2026 (rappel, l'ADR fait foi)

1. **Routines planifiées en cartes** (D118) : le bloc `planifiees` de `actionBlocks` garde ses entrées et son tri ; son rendu passe de lignes à cartes (compte à rebours en tête, date, libellé, statut, dernier passage ; pas de description sur la carte). `ActionBlock.route` (`ActionRouteStop`, bloc parcours) porte toutes les étapes dans l'ordre, jalons et actions non lançables compris, pour la route et le filigrane ; `entries` reste la liste à plat des entrées lançables.
2. **Défaut récent : 14 jours**, pas 7 (D122) : `RECENT_DEFECT_MS = 14 * 86_400_000`, y compris pour `planned.missed`.
3. **Bandeaux sous la barre de filtres, avant la liste** (D120) : `FoldBand` commun ; replié il tient une ligne, ouvert il pousse la liste.
4. **« À regarder » repliable et mémorisé** (D122) : quatrième clé `agenticos:actions:regarder:v1` (`"ouvert"` | `"replie"`, défaut `"ouvert"`) dans `ViewPrefKey`. Le bloc est absent tant qu'un filtre est posé (`ActionBlocksInput.filtering`).
5. **Vue par action sur tout le filtre** (D122) : `groupByAction` reçoit les runs après filtre, sans la fenêtre de 14 jours ; en vue par action, ni fenêtre ni « jours de plus ».
6. **Historique : Fournisseur et Action sous « Plus de filtres »** avec un badge qui compte `provider` et `action` seulement, pas `unread` (D119) ; clés d'URL inchangées.
7. **Paramètre texte long** (D122) : règle d'affichage du web (`paramText`), valeur entre « » quand elle contient une espace, telle quelle sinon ; aucun champ de plus dans `RunParamPreview` ; la valeur reste coupée à 80 points de code côté serveur.
8. **Nettoyage de `paramPreview`** : s'ajoutent aux contrôles C0, DEL, C1, U+2028, U+2029 les caractères de direction du texte (U+200E, U+200F, U+202A à U+202E, U+2066 à U+2069), remplacés par une espace (décision du chef, usurpation d'affichage).
9. **`paramPreviewOf`, `subjectFieldsOf`, `journeysView`, `subjectRefsOf` vivent dans `src/registry/view.ts`** (nouveau fichier, fonctions pures testées dans `test/run-summary.test.ts`), ni dans `app.ts` ni dans `src/server/view.ts` : `runSummary`, `actionSummary` et les routes ne font que les appeler, ce qui réduit le conflit avec #40. Les types (`RunParamPreview`, `RunsSubjectRef`, `ActionsJourney`…) restent déclarés dans `src/server/view.ts` (contrat de l'ADR) et `src/registry/view.ts` ne les importe qu'en `import type`, pour éviter un cycle.
10. **Descriptions d'AgentPO** : fichier de session dans `docs/sessions/` (remis à Arnaud, jamais lu par le code) ; le dépôt AgentPO n'est pas modifié.
11. **`hideSubject`** : la prop de `HistoryRow` (aussi utilisée par `SubjectView`) est posée au lot C1, après la fusion de #40, avec la puce sujet ; le lot B2 ne touche pas aux props de `HistoryRow`.

## Ordre de fusion et fichiers partagés avec #82 et #40

Ordre : **#82, puis #40, puis #79**.

- **#40 possède en premier** `web/src/api.ts`, `src/server/app.ts`, `web/src/routes.ts`, `web/src/components/SubjectView.tsx` (et touche `CommandPalette.tsx` après #82) ; **#82 possède en premier** `CommandPalette.tsx`, `palette.ts`, `prefs.ts`. #79 n'y touche qu'après les deux fusions sur `main` et après `git merge origin/main` dans sa branche : lots C1 et C2.
- Avant : lots A1, A2, B0, B1, B2, D, qui n'écrivent aucun de ces fichiers (B2 ne modifie pas les props de `HistoryRow.tsx`, que `SubjectView.tsx` de #40 utilise). Les types nouveaux vivent dans `web/src/viewTypes.ts` (copie du contrat de l'ADR, écrite par le chef avant A2) ; C1 les déplace en fin de section dans `api.ts`. Les écrans lisent `journeys`, `subjects`, `description`, `paramPreview` comme absents d'un ancien serveur (`?? []`, `?? null`), ce qui est aussi le comportement voulu en production.
- `docs/guide-utilisateur.md` et `docs/PRD.md` : sous-sections Actions et Historique seulement (plus une ligne `description` dans le format du manifeste). `view.ts`, `search.ts`, `ActionFormView.tsx`, `SubjectView.tsx`, `HistoryRow.tsx` : le chef lance `git fetch` et lit le diff de #40 avant chaque lot qui les possède ; une divergence est fusionnée avant de lancer l'agent.

## Points de revue (à épingler par un test du lot indiqué)

1. Valeur de paramètre hostile : HTML, Markdown, `javascript:`, 10 000 caractères, `U+202E`, saut de ligne, nom `__proto__` ou `constructor` → texte inerte, ≤ 80 points de code, pas de pollution de prototype → A1.
2. `meta.json` modifié : `params` en tableau, `null`, 10 000 clés ; `action.params` non tableau ou entrées sans `name` texte → `paramPreview` nul ou partiel, coût borné, jamais d'exception → A1.
3. Run sans date lisible ou à la bascule d'heure : jamais caché par la fenêtre de 14 jours ; `windowStart` juste le jour de la bascule → A2.
4. `localStorage` absent, qui lève, ou valeur hors liste (quatre clés) → défaut ; l'écriture qui échoue garde la valeur en mémoire → A2.
5. Registre rechargé : étape dont l'action disparaît (jalon), action dans deux parcours, `description` contenant `<script>` ou du Markdown → bloc vide omis, puce « aussi dans », texte brut affiché tel quel → A2 et C1.

---

## Lot A1 — Serveur pur : `description`, `paramPreview`, aides de route (sonnet) · aucune dépendance

**Fichiers possédés :** Modifier `src/registry/schema.ts` (`MAX_DESCRIPTION_LENGTH`, `ActionBase.description`, `descriptionProblem`), `src/registry/load.ts` (clé `description` connue, diagnostic non bloquant dans `registry.errors`), `src/server/view.ts` (types `RunParamPreview`, `RunsSubjectRef`, `ActionsJourney`, `ActionsJourneyStep`, `RunSummary.paramPreview`, `subjectId?`, `subjectInferred?`, `ActionSummary.description` ; `runSummary` appelle `paramPreviewOf`, `actionSummary` pose `description`), `src/server/search.ts` (valeur de `paramPreview`) ; Créer `src/registry/view.ts` (fonctions pures `paramPreviewOf`, `journeysView`, `subjectFieldsOf`, `subjectRefsOf`, qui n'importent les types de `src/server/view.ts` qu'en `import type`) ; tests Modifier `test/registry.test.ts`, `test/search.test.ts`, Créer `test/run-summary.test.ts`.

**Garde M5 (première étape) :** vérifier que `snapshotAction` (`src/runs/params.ts`) recopie `description` sans modification de code (il fait `{ ...action }` : attendu). Si une liste blanche l'exclut, s'arrêter et rendre la main au chef.

**Produit :** signatures de l'ADR « Contrat d'implémentation » : `descriptionProblem(value: unknown): string | null` (`src/registry/schema.ts`), `paramPreviewOf(meta: Pick<RunMeta, 'params' | 'action'>): RunParamPreview | null` (`src/registry/view.ts`, règles de l'ADR §1 et écart 8), `runSummary` (`src/server/view.ts`) l'appelle et pose `paramPreview` (`null` pour l'entrée héritée), `actionSummary` pose `description: string | null`. Nouveaux, purs, dans `src/registry/view.ts` : `journeysView(journeys: readonly Journey[]): ActionsJourney[]` (id, libellé, fournisseur, étapes `{ id, label, actionId | null }` ; `actionId` nul pour un jalon ; ordre du registre), `subjectFieldsOf(meta: Pick<RunMeta, 'params' | 'subjectId'>, snapshot: SubjectSnapshot | null): { subjectId: string | null; subjectInferred: boolean }` (par `attachmentOf`), `subjectRefsOf(snapshot: SubjectSnapshot | null): RunsSubjectRef[]` (actifs puis par titre `localeCompare('fr')`, `[]` sans index).

**Tests à écrire avant le code**
- `test/registry.test.ts` : description valide chargée ; 241 caractères, saut de ligne, nombre, liste, chaîne vide → erreur `field: 'description'` avec fichier et ligne, action chargée sans description ; 240 caractères exacts accepté ; absente → `undefined`.
- `test/run-summary.test.ts` (fonctions pures de `src/registry/view.ts` et `runSummary`/`actionSummary`) : `paramPreviewOf` (premier `required` ; à défaut premier différent du défaut ; sinon premier ; `questions` ignoré ; nom absent de l'instantané ignoré ; multi-ligne aplati ; caractères de direction U+202E, U+2066 et U+200F remplacés par une espace ; coupure à 80 points de code avec un emoji à la frontière et `truncated: true` ; nom sensible masqué (`token`, `api_key`, `Credential`) ; jeton long de 32 caractères lettres et chiffres masqué ; identifiant dans une URL masqué ; valeur non textuelle ignorée ; nom hors motif ignoré ; `action.params` absent → ordre des clés ; `params` absent → `null` ; entrée héritée → `null` ; `others` juste) et les points de revue 1 et 2 ; `actionSummary` `description` ; `journeysView` (ordre, jalon, rien d'autre que id, libellé, fournisseur, étapes) ; `subjectFieldsOf` (explicite, déduit `subjectInferred: true`, ambigu → `null`, snapshot `null` → `null`, sujet supprimé → l'id brut) ; `subjectRefsOf` (tri, `[]`).
- `test/search.test.ts` : `q` trouve un run en cours par la valeur de son paramètre principal ; un run sans `paramPreview` se cherche comme avant.

- [ ] Tests rouges → code → verts : `node --test test/registry.test.ts test/run-summary.test.ts test/search.test.ts`, puis `npm run typecheck` ; `test/registry-live.test.ts` et `test/server.test.ts` lancés une fois pour voir qu'ils passent encore → chef commite `feat(serveur): description des actions, paramètre principal d'un run, aides de résumé (#79)`.

**Sortie :** tests verts ; diff M5 vide ; aucun fichier hors liste touché ; `src/registry/view.ts` ne contient que des fonctions pures (aucune lecture de fichier, aucun import de `app.ts`).

## Pré-lot — Types partagés (chef, avant A2, B0, B1, B2)

- [ ] L'ADR-0034 et son complément sont déjà écrits : rien à y ajouter avant les lots. `web/src/viewTypes.ts` (copie des interfaces du contrat : `RunParamPreview`, `RunsSubjectRef`, `ActionsJourney`, `ActionsJourneyStep`, `RunView = RunSummary & { paramPreview?; subjectId?; subjectInferred? }`, `ActionView = ActionSummary & { description?: string | null }`, `ActionsResponseView`, `RunsResponseView`). Commit `docs: types de vue partagés (#79)`. Le chef est propriétaire de `viewTypes.ts` jusqu'à C1.

## Lot A2 — Web pur : filtres, groupes, blocs, préférences (sonnet, deux agents) · après le pré-lot ; en parallèle de A1

### A2a — Historique et préférences

**Fichiers possédés :** Modifier `web/src/filters.ts`, Créer `web/src/viewPrefs.ts`, `web/src/historyRow.ts` ; tests Modifier `test/history-filters.test.ts`, Créer `test/view-prefs.test.ts`, `test/history-row.test.ts`.

**Produit :** contrat de l'ADR : `StatusGroup`, `STATUS_GROUPS` (5, ordre du tableau §4), `FAILURE_STATUSES`, `statusGroupOf`, `FilterState.subject` et `groups` (`EMPTY_FILTERS` en reçoit), `parseFilters`/`toSearch` (`subject` et `group` écrits après `unread`, valeurs inconnues ignorées, ordre canonique), `isActive`, `matchesFilters` (union groupe ou statut ; `ignoreStatus` ignore statut et groupe), `groupCounts`, `HISTORY_WINDOW_DAYS = 14`, `windowStart(now, extra)`, `windowApplies`, `inWindow`, `ActionRunGroup`, `groupByAction`. `viewPrefs.ts` : `ViewPrefKey` (les quatre clés, écart 4), `readViewPref`, `writeViewPref`, `useViewPref`. `historyRow.ts` (pur) : `paramText(preview: RunParamPreview): { text: string; more: string | null }` (guillemets « » si la valeur contient une espace, « +n » si `others > 0`), `subjectChip(run: RunView, subjects: readonly RunsSubjectRef[]): { id: string; label: string; inferred: boolean } | null` (titre, sinon id brut), `releveSummary(runs: readonly RunView[], now: number): string` (« Relevé · n runs sur 30 jours, x pannes »).

**Tests à écrire avant le code :** ADR §7 pour `history-filters` : `statusGroupOf` sur les 10 statuts, `A_VALIDER` décidé, non décidé et hérité (sans décision possible : « À traiter »), `A_REPONDRE` classé ; aller-retour avec `subject` et `group` ; anciennes URL à 8 clés lues à l'identique ; `group=a,zz,pannes` → `[a-traiter, pannes]` ; `subject=../x` ignoré ; union ; `groupCounts` insensible à groupe, statut et fenêtre ; `windowStart` (jour de bascule d'heure compris, `extra = 1`) ; `windowApplies` faux avec période, dates ou `q` ; run sans date lisible toujours dans la fenêtre (point de revue 3) ; `groupByAction` (ordre par run le plus récent, `n` total, dernier fini hors suites, suites sous leur racine). `view-prefs` : défauts, valeur hors liste, `getItem` et `setItem` qui lèvent, stockage `null`, écriture échouée gardée en mémoire (point de revue 4). `history-row` : citation, ticket seul, `others`, sujet explicite, déduit, id brut.

- [ ] Tests rouges → code → verts : `node --test test/history-filters.test.ts test/view-prefs.test.ts test/history-row.test.ts`, puis `npm run typecheck` → chef commite `feat(web): groupes de statut, fenêtre de 14 jours, vue par action, préférences d'affichage (#79)`.

### A2b — Actions

**Fichiers possédés :** Modifier `web/src/actionsModel.ts` ; test Modifier `test/actions-model.test.ts`.

**Produit :** contrat de l'ADR avec l'écart 2 : `RECENT_DEFECT_MS`, `Defect`, `recentDefect`, `ActionFilters`, `EMPTY_ACTION_FILTERS`, `parseActionFilters` (`q`, `provider`, `planned=1`), `toActionSearch`, `matchesActionFilters` (libellé, id, fournisseur, libellé du fournisseur, description ; chaque mot, sans accents ni casse), `ActionBlockKind`, `ActionBlockEntry`, `ActionRouteStop` (`kind` : `action`, `jalon`, `hors-lancement`), `ActionBlock` (avec `route?`, toutes les étapes dans l'ordre, jalons compris, `[]` quand `filtering` ; `entries` reste la liste à plat des entrées lançables), `ActionBlocksInput` (avec `filtering: boolean` : `q`, `provider` ou `planned` posé retire « À regarder » et les jalons de `route`), `actionBlocks`. Plus, purs : `lastPassageText(result: LastResult | null, now: number): string` (« Échec · il y a 3 j », « Jamais lancée ») et `passMapSummary(actions: readonly ActionView[], now: number): string` (« Carte des passages · n planifiées, prochain passage dans … »).

**Tests à écrire avant le code :** ADR §7 pour `actions-model` avec 14 jours : ordre des blocs ; « À regarder » absent sans défaut ; défaut de plus de 14 jours ignoré, de 13 jours retenu ; défaut effacé par un OK plus récent ; `A_VALIDER`, `A_REPONDRE`, `PARTIEL` non défauts ; passage manqué ; tri des planifiées (`nextRunAt`, sans date en dernier, libellé) ; action dans deux étapes avec `alsoIn` ; action planifiée et portée par un parcours dans les deux blocs sans puce pour « Planifiées » ; jalon, action non lançable et `questionsOnly` exclus des entrées mais présents dans `route` (`kind` `jalon` ou `hors-lancement`, `entries` vide) ; étape dont l'action n'est plus au registre (point de revue 5) : `jalon` dans `route` ; `filtering: true` : pas de « À regarder » et `route` vide ; hors `filtering`, `entries` égale à la liste à plat des entrées de `route` ; bloc vide omis ; parcours sans entrée sans bloc ; `matchesActionFilters` sur la description et le libellé du fournisseur ; aller-retour `parseActionFilters`/`toActionSearch` ; `lastPassageText` ; `passMapSummary`.

- [ ] Tests rouges → code → verts : `node --test test/actions-model.test.ts`, puis `npm run typecheck` ; les tests existants du fichier passent sans modification d'attente → chef commite `feat(web): blocs d'actions par étape de parcours et filtres (#79)`.

## Lot B — Écrans (sonnet, trois agents) · B0 en parallèle de A2 ; B1 après A2b et B0 ; B2 après A2a et B0

Aucun test de composant dans le dépôt : la logique est dans A2 ; le rendu se vérifie au lot G. Chaque agent lance `npm run typecheck` et `npm run build`.

### B0 — Bandeau replié commun

**Fichiers possédés :** Créer `web/src/components/FoldBand.tsx`, `web/src/foldband.css`.
**Produit :** `FoldBand(props: { id: string; summary: ReactNode; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }): JSX.Element` : une ligne, bouton `aria-expanded` / `aria-controls`, corps rendu seulement ouvert, cible de 44 px au tactile, focus visible, jetons existants seulement.

### B1 — Écran Actions (variante A, routines en cartes)

**Fichiers possédés :** Modifier `web/src/components/ActionsView.tsx` (corps de `ActionsScreen`, `Bay` et `CommandRow` remplacés), `web/src/components/ActionsPassMap.tsx` (seulement si le bandeau l'exige), `web/src/components/ActionFormView.tsx` (description en tête de `/actions/:id` et panneau Lancement réduit à droite sans action choisie, rien d'autre), `web/src/actions.css` ; Créer `web/src/components/ActionRow.tsx`, `RoutineCard.tsx`, `ActionsFilters.tsx`.
**Produit :** `/actions` selon `actions-a.html` : champ « Filtrer les actions », `/` hors champ de saisie, puces fournisseur et « Planifiées », état dans l'URL par `history.replaceState` comme `HistoryView` (liens vers une action : `actionPath(id)` + query string conservée, sans toucher `routes.ts`) ; `ActionBlocksInput.filtering` calculé de `q`, `provider` et `planned` ; blocs « À regarder » (repliable, mémorisé, absent sous filtre), « Planifiées » en cartes (compte à rebours en tête, date du prochain passage, libellé, statut, dernier passage écrit ; pas de description sur la carte ; la plus proche à gauche et mise en avant), un bloc par parcours rendu depuis `ActionBlock.route` (route verticale entre étapes, jalons en filigrane « étape marquée sur le sujet, sans action », « se lance depuis un CR » pour une action non lançable ; jalons absents sous filtre), « À la demande » ; panneau Lancement réduit à droite sans action choisie ; ligne = statut (glyphe et mot), libellé, description sur deux lignes au plus (texte entier dans `title`), puce fournisseur, `lastPassageText`, prochain passage, puces « aussi dans … » ; carte des passages en `FoldBand` sous les filtres ; « Aucun résultat » + « Réinitialiser » ; note de pied des actions cloud et `questionsOnly` inchangée. Données lues par `useActions()` avec `journeys ?? []`.

### B2 — Écran Historique (barre B)

**Fichiers possédés :** Modifier `web/src/components/HistoryView.tsx`, `HistoryToolbar.tsx`, `HistoryRow.tsx` (corps seulement : paramètre principal par `paramText`, ni « lu » ni coût, marque « non lu » ; **aucune prop ajoutée ni modifiée** : la puce sujet, `subjects` et `hideSubject` arrivent au lot C1, `SubjectView` de #40 utilisant la même ligne), `HistoryReleve.tsx` (corps inchangé, replié par `FoldBand`), `web/src/history.css` ; Créer `web/src/components/HistoryTiles.tsx` (cinq tuiles + menu « Détail » par statut), `HistoryMoreFilters.tsx` (fournisseur, action, badge du nombre), `SubjectFilter.tsx` (liste avec saisie, actifs puis clos sous un séparateur, « Tous les sujets », id brut pour un sujet inconnu), `HistoryByAction.tsx`.
**Produit :** `/historique` selon `historique-b.html` : une ligne d'outils (recherche, période, sujet, non lus, « Plus de filtres » dont le badge compte `provider` et `action` seulement), cinq tuiles (puces défilantes à 375 px, sans troncature de libellé), bandeau Relevé replié sous la barre et avant la liste, bascule « Par jour / Par action » persistée (`viewPrefs`), vue par jour sur `byDay(groupRuns(...))` avec fenêtre de 14 jours et « Afficher 14 jours de plus (n plus anciens) », vue par action sur tout le filtre (`groupByAction`, en-tête « n runs, dernier <statut> il y a <durée> »), ligne : libellé, `paramText` (nom du paramètre dans `title` et en texte masqué), marque « non lu » seule (la puce sujet en lien, « déduit » écrit et en `title`, vient avec C1) ; compteurs par `groupCounts` ; « Réinitialiser » couvre `subject` et `group`. Lit `subjects ?? []` de `useRuns`.

- [ ] Typecheck et build verts pour chaque agent → chef commite B0 `feat(web): bandeau replié commun (#79)`, B1 `feat(web): écran Actions regroupé par étape, routines en cartes (#79)`, B2 `feat(web): écran Historique, barre d'outils, tuiles de groupe, vue par action (#79)`.

**Sortie :** aucun fichier hors liste touché ; aucune valeur de couleur en dur ; les props de `HistoryRow` inchangées (`hideSubject`, `subjects` et la puce sujet : C1).

## Lot C — Serveur partagé et palette (sonnet, deux agents) · après la fusion de #82 puis de #40 sur `main`, et `git merge origin/main`

### C1 — Routes et types d'API

**Fichiers possédés :** Modifier `src/server/app.ts` (`GET /api/actions` : `journeys: journeysView(...)` et `description` ; `GET /api/runs` : `subjectId` et `subjectInferred` sur les items rendus par `subjectFieldsOf`, `subjects: subjectRefsOf(...)`), `web/src/api.ts` (champs de `RunSummary`, `ActionSummary`, `ActionsResponse`, `RunsResponse`, types déplacés de `viewTypes.ts`, fin de section), `web/src/viewTypes.ts` (réduit à des ré-exports ou supprimé), `web/src/components/SubjectView.tsx` (`hideSubject` sur ses `HistoryRow`), `web/src/components/HistoryRow.tsx` (props `subjects?: readonly RunsSubjectRef[]` et `hideSubject?: boolean`, défaut faux ; puce sujet par `subjectChip`, titre sinon id brut, « déduit » en texte masqué et en `title`, lien vers la page du sujet), `web/src/components/HistoryView.tsx` et `HistoryByAction.tsx` (une ligne chacun : passer `subjects` de `useRuns` à `HistoryRow`) ; tests Modifier `test/server.test.ts`, `test/registry-server.test.ts`.
**Consomme :** `journeysView`, `subjectFieldsOf`, `subjectRefsOf` (A1) ; si #40 a déjà posé un résumé de sujet sur les runs, `subjectId` s'aligne sur sa règle (ADR-0029), pas de second calcul.
**Tests à écrire avant le code :** `/api/actions` expose `description` (ou `null`) et `journeys` (ordre, `actionId` nul pour un jalon) ; description invalide dans `registryErrors` de `/api/actions` et de `/api/health`, action chargée ; `/api/runs` : `subjectId` explicite, déduit (`subjectInferred: true`), `null` pour ambigu et sans sujet, `subjects` trié et `[]` sans index, champs existants inchangés ; les autres routes qui servent des résumés (`/api/runs/:id`, sujets) ne posent pas `subjectId`.
- [ ] Verts : `node --test test/server.test.ts test/registry-server.test.ts test/subjects-server.test.ts`, puis `npm run typecheck` → chef commite `feat(serveur): parcours et description dans /api/actions, sujet dans /api/runs (#79)`.

### C2 — Palette

**Fichiers possédés :** Modifier `web/src/palette.ts` (`matchActions` exporté, cherche aussi la description ; `historyShortcuts`), `web/src/components/CommandPalette.tsx` (appel de `matchActions` déplacé, seconde ligne de « Lancer » = description à la place de « fournisseur · id », groupe « Historique » placé juste après « Lancer ») ; Créer `test/palette.test.ts`.
**Consomme :** `toSearch`, `periodPatch`, `parseFilters` (A2a) ; `buildCommands` de #82 sans en changer l'ordre des paramètres.
**Produit :** `historyShortcuts(now: Date): HistoryShortcut[]` : « À traiter » (`group=a-traiter`), « Pannes des 7 derniers jours » (`group=pannes` + `periodPatch('7d')` calculé à l'ouverture), « CR non lus » (`unread=1`), « En cours » (`group=en-cours`), `HistoryShortcut { id, label, meta, keywords, search }` avec `search` sans « ? » ; les libellés restent ceux de l'ADR, sans préfixe : c'est le groupe « Historique » de la palette qui les rassemble.
**Tests à écrire avant le code :** `historyShortcuts` produit des query strings que `parseFilters` relit à l'identique ; `matchActions` trouve par la description et par le libellé, sans accents ; sans description la seconde ligne reste « fournisseur · id » (fonction pure d'aide) ; `test/palette-commands.test.ts` de #82 passe sans changement.
- [ ] Verts : `node --test test/palette.test.ts test/palette-commands.test.ts`, puis `npm run typecheck` → chef commite `feat(web): raccourcis Historique et descriptions dans la palette (#79)`.

## Lot D — Descriptions des actions d'AgentPO (sonnet) · aucune dépendance, en parallèle de tout

**Fichiers possédés :** Créer `C:\dev\agenticos-m7-79\docs\sessions\2026-11-26-descriptions-actions-agentpo.md`. Lecture seule du manifeste d'AgentPO (`C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Projets\AgentPO\.agenticos\` : manifestes et consignes) ; **le dépôt AgentPO n'est pas modifié.**
**Produit :** pour chacune des 14 actions : id, libellé, une phrase de description (deux au plus) d'après le libellé et la consigne, 240 caractères au plus, une ligne, texte brut, sans émoji ni tiret cadratin, dite avec les règles du skill `ecrire-comme-arnaud` ; un tableau (id, libellé, description, nombre de caractères) puis le bloc YAML `description: "..."` à coller par action. Une phrase de tête dit qu'Arnaud applique les lignes dans le manifeste d'AgentPO.
- [ ] Le chef vérifie chaque longueur (`node -e` sur le YAML), relit le ton, remet le fichier à Arnaud. Pas de commit avant sa relecture ; il part avec le lot F.

## Lot E — Homogénéisation impeccable des pages touchées (sonnet) · après B0, B1, B2, C1, C2 commités

**Fichiers possédés :** `web/src/actions.css`, `history.css`, `palette.css`, `foldband.css`, `web/src/components/ActionsView.tsx`, `ActionRow.tsx`, `RoutineCard.tsx`, `ActionsFilters.tsx`, `HistoryView.tsx`, `HistoryToolbar.tsx`, `HistoryTiles.tsx`, `HistoryMoreFilters.tsx`, `SubjectFilter.tsx`, `HistoryByAction.tsx`, `HistoryRow.tsx`, `HistoryReleve.tsx`, `FoldBand.tsx`, `CommandPalette.tsx` (rendu seulement), `web/src/styles.css`, `web/src/tokens.css` (jetons communs, sans renommage). Aucun écran non touché par #79 n'est refait ; #78 reprend le reste.
**But :** Actions, Historique et palette parlent la même langue visuelle que le reste du produit : mêmes composants et jetons (espacements, rayons, ombres, `--z-*`, `--motion-*`), mêmes puces, segments et états de focus, cibles tactiles de 44 px au tactile seulement, aucune couleur en dur. Méthode : skill `impeccable` (`polish` puis `harmonize`) sur ces seules surfaces ; chaque changement relevé et justifié (fichier, raison).
**Tests :** aucun nouveau ; `node --test test/history-filters.test.ts test/actions-model.test.ts test/view-prefs.test.ts test/history-row.test.ts test/palette.test.ts` et `npm run typecheck` restent verts ; `npm run build` passe.
- [ ] Rapport des écarts corrigés → chef commite `style(web): homogénéisation des écrans Actions et Historique (#79)`.

## Lot F — Docs (haiku) · après E ; commitées avec le commit de E (même commit que le visible)

**Fichiers possédés :** `docs/guide-utilisateur.md` (sous-sections Actions et Historique : blocs, filtre `/`, URL, groupes de statut, 14 jours, par jour / par action, bandeaux repliés, sujet et paramètre sur la ligne ; une ligne `description` dans le format du manifeste), `docs/PRD.md` (exigences et concept « description d'action », sous-sections Actions et Historique seulement), `DESIGN.md` (carte des passages et relevé repliés en bandeau, carte de routine, tuiles de groupe, ligne d'historique : signatures changées), `docs/roadmap.md` (M7 : #79 livrée) ; le fichier du lot D est ajouté au même commit. **ADR-0034 : chef seul**, valeurs finales relevées dans le code en fin de E.
- [ ] Relu par le chef (valeurs contre le code : clés d'URL, clés `localStorage`, 14 jours, 240 caractères).

## Lot G — Vérification à l'écran (sonnet, navigateur intégré) · après E

**Fichiers possédés :** hors dépôt seulement, `C:\Users\Arnaud\AppData\Local\Temp\claude\e16094d5601e1997\7ebea2a1-f4a6-4880-87d0-7dc3cac705fe\scratchpad\demo-79\` (démarrage, jeu étoffé de 21 actions et 236 runs, descriptions, captures). Aucun run réel (D90).
**Produit :** `agenticos serve` en **port 4796**, isolé (faux claude `AGENTICOS_CLAUDE`, `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR`, `AGENTICOS_SUBJECTS_DIR`, registre de démo) ; serveur et navigateur arrêtés au retour.
- [ ] Clair, sombre, 375 px : première ligne d'Historique sous 600 px en bureau, aucune barre de défilement horizontale, aucune erreur de console, focus clavier sur chaque commande neuve.
- [ ] Gestes réels : `/` sur Actions, filtre fournisseur et « Planifiées » (URL relue au rechargement), « À regarder » replié et rappelé au rechargement, action dans deux étapes (puces), clic sur une carte de routine ; Historique : cinq tuiles et menu « Détail », union groupe et statut, filtre Sujet (URL `subject=` d'un id inconnu), bascule jour / action rappelée, « Afficher 14 jours de plus », bandeaux Relevé et Carte, lien vers le sujet, « non lu » ; palette : « Pannes des 7 derniers jours » du groupe « Historique » ouvre `/historique` filtré, seconde ligne de « Lancer » ; une valeur de paramètre hostile (HTML, `U+202E`, 5 000 caractères) rendue en texte inerte ; Rejouer et boîte CR inchangés ; page d'un sujet (`HistoryRow` sans puce sujet).
- [ ] Liste des écarts remise au chef, qui lance un lot de correctifs (sonnet, un agent par fichier propriétaire) avant H.

## Lot H — Revue finale, CI locale, PR, livraison (opus puis chef)

- [ ] **Revue opus indépendante** de la branche (lecture seule, aucun test pendant la suite) : ADR-0034 et son complément contre le code ; diff M5 vide ; identifiants et clés d'URL inchangés ; `groupRuns`, `preflight`, `ActionsScreen` et leurs tests intacts ; points de revue 1 à 5 couverts par un test.
- [ ] **Revue de sécurité opus indépendante**, seconde instance, brief distinct : `paramPreviewOf` et `maskSecrets` (secrets, direction du texte, bornes de coût, prototype), valeur affichée en nœud texte React (aucun `dangerouslySetInnerHTML`, Markdown ni lien), `description` jamais interprétée ni passée à `claude` (`grep` de `description` dans `src/runs`), `subjectId` d'URL et `q` validés, aucune route ni écriture ajoutée, `localStorage` lu défensivement.
- [ ] Corrections en une vague (sonnet, un agent par fichier, aucun fichier partagé), re-revue haiku des seuls fichiers corrigés ; le chef commite `fix: corrections de la revue finale de #79`.
- [ ] `graphify update .` ; `git fetch`, `git merge origin/main` ; `npm run ci` **une seule passe**, suite lancée seule, veille bloquée (`request_keep_awake`), avant tout `git push`.
- [ ] PR unique vers `main` (description : écarts D118 à D122 « à contester », captures du lot G, textes du lot D en lien) ; fusion par Claude après CI verte et branche à jour de `main`.
- [ ] Livraison : worktree de production hors OneDrive, `git pull`, `npm run build`, redémarrage de `\AgenticOS\serveur` hors créneaux `\AgentPO\` et sans run en cours, `/api/health` et registre sans erreur, contrôle des deux écrans en production. Aucun run réel (D90).
- [ ] Traçabilité (CLAUDE.md) : issue #79 « In progress » au démarrage ; fin de session : commentaire (fait, reste, décisions, blocages), statut « Done » et issue fermée à la fusion ; état des lieux dans `docs/sessions/`.

## Auto-revue

- Couverture de l'ADR : §1 A1 et C1 ; §2 A1, B1, C1, C2, D ; §3 A2b, B1 ; §4 A2a, B2 ; §5 A2a, C2 ; §6 contraintes globales et gardes ; §7 tests répartis par lot ; §8 « Ordre de fusion » et lots C.
- Fonctions nommées de façon constante entre lots : `actionBlocks`, `groupByAction`, `statusGroupOf`, `paramPreviewOf`, `journeysView`, `subjectFieldsOf`, `subjectRefsOf`, `historyShortcuts`, `matchActions`, `FoldBand`, `useViewPref`.
- Tranché par l'ADR (plus rien d'ouvert avant le lancement) : caractères de direction du texte (écart 8), guillemets côté web (écart 7), `lastPassageText` et `passMapSummary` dans `actionsModel.ts`, fonctions pures de vue dans `src/registry/view.ts`, `hideSubject` au lot C1.
