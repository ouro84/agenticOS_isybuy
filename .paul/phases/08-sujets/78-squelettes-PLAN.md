# Squelettes de chargement (#78) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Tous les écrans qui attendent l'API affichent, au premier chargement lent seulement, un squelette aux vraies classes de mise en page, qui pulse doucement.

**Architecture:** `Skeleton.tsx` (primitives + gabarits), `skeletonGate.ts` (machine pure : délai 150 ms, 300 ms minimum), `useDelayedSkeleton` (hook mince au-dessus), `skeleton.css` (jetons de chargement dans `tokens.css`). Chaque écran remplace son `<p className="state">Chargement…</p>` par `<SkeletonZone>` (aria-busy, texte lecteur d'écran, squelette `aria-hidden`).

**Tech Stack:** React, CSS (`light-dark()`), `node:test` (fonctions pures + lecture de source CSS ; le repo ne rend pas de composants).

**Spec:** issue #78 (grilling du 26 novembre, D137 à D144) ; `DESIGN.md` § mouvement ; ADR-0016 ; `.paul/` du jalon M7.

## Global Constraints

- Boucle `infinite` autorisée uniquement sur la classe du squelette (`.skeleton`), fixe sous `prefers-reduced-motion` (D138).
- Squelette seulement si aucune donnée : `loading && !data && !error` ; visible après 150 ms, 300 ms minimum une fois visible (D139).
- Erreur : le message d'erreur de l'écran remplace le squelette (D140). `getLinkState()` hors ligne (`'offline'`) : pas de squelette (D141).
- Fondu croisé 200 ms (`--motion-base`) à l'arrivée ; sec en mouvement réduit (D143). iZy inchangé (D144).
- Jetons du thème seulement, aucune couleur en dur ; clair et sombre.
- Accessibilité : zone `aria-busy="true"`, texte `Chargement de …` en `visually-hidden`, squelette `aria-hidden="true"`.
- Docs et commentaires en français, identifiants en anglais. Messages de commit accentués : fichier `.txt` + `git commit -F`.
- À fixer après validation des maquettes (`C:\dev\maquettes-m7\78\`) : intensité et rythme de la pulsation (valeurs provisoires : opacité 1 à 0,55, 1600 ms ease-in-out), teinte des primitives (provisoire : `--color-surface-strong`).

## Inventaire (ce qui attend l'API)

| Écran / composant | Source | Aujourd'hui |
|---|---|---|
| ActionsView | `useActions` | `<p>Chargement des actions…` (l.383) |
| ActionFormView | `useActions`+`useSubjects` | `Chargement de l'action…` (l.724) |
| HistoryView | `useRuns` | `Chargement des runs…` (l.421) ; recherche `data-stale` (reste, pas un premier chargement) |
| InboxView | `useInbox` (`inbox.tsx`) | `items={null}` pendant le chargement (l.190) |
| HomeInbox | `useInbox` | `Chargement de la boîte…` (l.245) |
| SubjectsView | `useSubjects` | `Chargement des sujets…` (l.221) |
| SubjectView | `useSubject` | `Chargement du sujet…` (l.357) |
| RunDetailView | `useRun` | `Chargement du run…` (l.246) |
| RunRecorder | `liveSteps` status `loading` | `Chargement des étapes…` (l.277) |
| Transcript | fetch local | `Chargement…` (l.34) |
| DocumentPreview | fetch local `phase: 'loading'` | `Chargement de l'aperçu…` (l.157) |
| SubjectDocuments | liste via `useSubject` | pas de texte propre (hérite de SubjectView) |
| HomeTodo, TodoSection | `useTodo` | aucun état de chargement (rien tant que `data` est nul) |
| HomeSubjects, HomeMission, Header, RunningBand, RunSwitch, Queue, Casiers, TriggerCards, ServerIssues, RegistryIssues, CommandPalette | `useRuns`/`useSubjects`/`useRun`/props | silencieux ou props : pas de squelette, sauf HomeSubjects et HomeTodo (bandes de l'accueil, gabarit) ; la palette garde « Recherche en cours… » (D142 : liste cmdk déjà vivante, pas un écran) |

Le test qui interdit `infinite` n'existe pas : l'interdit est une règle de `PRODUCT.md`/ADR-0016 « vérifiable par recherche dans `web/src` ». Le lot 2 crée ce test avec l'exception.

## Review Focus

- Chargement qui finit avant 150 ms : aucun squelette, aucun clignotement.
- Données qui arrivent à 160 ms : le squelette reste 300 ms au total (pas d'éclair).
- Erreur pendant le délai de 150 ms : message d'erreur direct, minuteur annulé.
- Rechargement (`reload`, événement du flux) avec données déjà là : jamais de squelette.
- Écran démonté pendant le délai : aucun minuteur orphelin.

## Fichiers et propriété

- #78 : `web/src/components/Skeleton.tsx`, `web/src/skeletonGate.ts`, `web/src/skeleton.css`, `web/src/hooks.ts` (ajout du hook seulement, pas de changement de `useLiveQuery`), jetons dans `web/src/tokens.css`, tous les écrans ci-dessus dont `SubjectsView.tsx`, `HomeSubjects.tsx`, `SubjectView.tsx`, `CommandPalette.tsx` (inchangée sauf si le lot 7 le juge utile).
- Pas à #78 : `web/src/api.ts`, `src/` (serveur). `RunDetailView.tsx`, `SubjectDocuments.tsx`, `DocumentIcons.tsx` : à #98 d'abord (lot 6, après fusion et rebase).

Tests lancés seuls : `node --test test/skeleton-gate.test.ts test/skeleton-css.test.ts test/skeleton-templates.test.ts` puis `npm run typecheck`.

---

### Task 1: ADR-0036 et corrections de DESIGN.md / PRODUCT.md (agent opus)

**Files:**
- Create: `docs/adr/0036-squelettes-de-chargement.md`
- Modify: `docs/adr/0016-direction-visuelle-et-izy.md:28` (ajouter « Remplacée en partie par 0036 : exception des squelettes »), `DESIGN.md:336,699,757` et section mouvement (ligne « Squelette de chargement »), `PRODUCT.md:63`.

- [ ] **Step 1: Rédiger l'ADR** (contexte / décision / conséquences, D137 à D144, exception chiffrée : seule boucle autorisée, seulement pendant un premier chargement dépassant 150 ms, fixe en mouvement réduit). Statut « Acceptée » ; ADR-0016 reste en vigueur sauf cette exception.
- [ ] **Step 2: Corriger DESIGN.md et PRODUCT.md** : citer l'exception à chaque endroit qui dit « rien d'infini » / « rien qui clignote en continu » (« sauf le squelette de chargement, ADR-0036 »). Ajouter à la table de mouvement la ligne du squelette et les jetons `--skeleton-*` (valeurs à fixer après validation des maquettes).
- [ ] **Step 3: Relecture** : `grep -n "infini\|en continu" DESIGN.md PRODUCT.md` ne laisse aucune phrase absolue sans renvoi à l'ADR.
- [ ] **Step 4: Commit** `docs: ADR-0036 squelettes de chargement (#78)`.

### Task 2: Machine de délai, hook, primitives, CSS

**Files:**
- Create: `web/src/skeletonGate.ts`, `web/src/components/Skeleton.tsx`, `web/src/skeleton.css`
- Modify: `web/src/hooks.ts` (ajout `useDelayedSkeleton`), `web/src/tokens.css` (jetons `--skeleton-bg`, `--skeleton-pulse-ms`, `--skeleton-low`), `web/src/main.tsx` ou l'import CSS existant (importer `skeleton.css`)
- Test: `test/skeleton-gate.test.ts`, `test/skeleton-css.test.ts`

**Interfaces:**
- Produces:
  - `export const SKELETON_DELAY_MS = 150; export const SKELETON_MIN_MS = 300;`
  - `export interface GateTimers { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(id: unknown): void }`
  - `export function createSkeletonGate(onChange: (visible: boolean) => void, timers: GateTimers): { update(waiting: boolean): void; dispose(): void }` — `waiting` = `loading && !data && !error && link !== 'offline'`.
  - `export function useDelayedSkeleton(waiting: boolean): boolean` (hooks.ts).
  - `Skeleton.tsx` : `SkeletonLine({ width?: string })`, `SkeletonBlock({ height?: string })`, `SkeletonPill`, `SkeletonCircle({ size?: string })` (tous `className="skeleton ..."`, `aria-hidden`), `SkeletonZone({ waiting: boolean; label: string; className?: string; skeleton: ReactNode; children: ReactNode })` : rend `aria-busy`, texte `Chargement de {label}` en `visually-hidden`, squelette si `useDelayedSkeleton(waiting)`, sinon `children` ; fondu croisé `skeleton-fade` 200 ms à l'arrivée du contenu.
  - Helper `export const isWaiting = (loading: boolean, data: unknown, error: unknown, link: LinkState): boolean` dans `skeletonGate.ts`.

- [ ] **Step 1: Écrire les tests (échouent)**
  - `skeleton-gate.test.ts` avec un faux minuteur (`GateTimers` à horloge manuelle) :
    - `waiting` vrai puis faux à 100 ms : `onChange` jamais appelé avec `true`.
    - `waiting` vrai pendant 150 ms : `onChange(true)` à t=150 ; passage à faux à t=160 : `onChange(false)` seulement à t=450.
    - `waiting` faux à t=500 après affichage depuis 150 : `onChange(false)` immédiat.
    - `dispose()` pendant le délai : aucun appel ensuite.
    - `isWaiting(true, null, null, 'open')` vrai ; avec `data` vrai non nul, avec `error`, avec `'offline'` : faux.
  - `skeleton-css.test.ts` (lit les sources avec `node:fs`) :
    - toute occurrence de `infinite` dans `web/src/**/*.css` est dans `skeleton.css` et sur un sélecteur `.skeleton` seulement.
    - `skeleton.css` contient un bloc `@media (prefers-reduced-motion: reduce)` qui met `animation: none` sur `.skeleton` ; aucune couleur en dur (`#`, `rgb(`, `oklch(`) dans `skeleton.css`.
    - `web/src/**/*.tsx` ne contient pas `infinite` (règle d'ADR-0016, désormais testée).
- [ ] **Step 2: Lancer** `node --test test/skeleton-gate.test.ts test/skeleton-css.test.ts` ; attendu : FAIL (modules et fichier CSS absents).
- [ ] **Step 3: Implémenter** `skeletonGate.ts` (état : `shownAt`, minuteurs de délai et de maintien), puis le hook (un `useEffect` par `waiting` ; `createSkeletonGate` créé une fois par montage, `dispose` au démontage), `Skeleton.tsx`, `skeleton.css` (`@keyframes skeleton-pulse` opacité 1 à `--skeleton-low`, `infinite`, `ease-in-out`, durée `--skeleton-pulse-ms`), jetons.
- [ ] **Step 4: Relancer** les mêmes tests ; attendu : PASS. `npm run typecheck`.
- [ ] **Step 5: Commit** `feat: primitives de squelette, délai de 150 ms et minimum de 300 ms (#78)`.

### Task 3: Gabarits des écrans de liste (Actions, Historique, Sujets)

**Files:**
- Modify: `web/src/components/Skeleton.tsx` (ajout `ActionsSkeleton`, `HistorySkeleton`, `SubjectsSkeleton`) ; `ActionsView.tsx:383`, `HistoryView.tsx:421`, `SubjectsView.tsx:221`
- Test: `test/skeleton-templates.test.ts` (partagé, lots 3 à 5 y ajoutent leurs cas)

**Interfaces:**
- Consumes: `SkeletonZone`, `isWaiting`, primitives (Task 2).
- Produces: `export const SKELETON_TEMPLATES: Record<SkeletonTemplateId, { classes: string[] }>` dans `skeletonGate.ts`? Non : dans `web/src/skeletonTemplates.ts`, liste pour chaque gabarit les classes de mise en page qu'il réutilise (`actions-grid`, `history-table`, `subjects-list`…), pour que le test les compare au CSS.

- [ ] **Step 1: Test (échoue)** : pour chaque gabarit du lot, chaque classe de `SKELETON_TEMPLATES[id].classes` existe comme sélecteur dans `web/src/*.css` (le gabarit ne dérive pas de la vraie page) ; chaque gabarit est enregistré.
- [ ] **Step 2: Lancer** `node --test test/skeleton-templates.test.ts` ; FAIL.
- [ ] **Step 3: Implémenter** `web/src/skeletonTemplates.ts` et les trois gabarits ; remplacer le `<p className="state">` de chaque écran par `<SkeletonZone waiting={isWaiting(loading, data, error, link)} label="des actions" skeleton={<ActionsSkeleton />}>`. L'erreur garde son encart actuel (D140).
- [ ] **Step 4: Relancer** ; PASS. `npm run typecheck`.
- [ ] **Step 5: Commit** `feat: squelettes Actions, Historique, Sujets (#78)`.

### Task 4: Gabarits accueil et boîte (HomeInbox, HomeSubjects, HomeTodo, InboxView, TodoSection)

**Files:** `web/src/components/Skeleton.tsx` (+`InboxSkeleton`, `HomeBandSkeleton`, `TodoSkeleton`), `HomeInbox.tsx:245`, `HomeSubjects.tsx:79`, `HomeTodo.tsx:137`, `InboxView.tsx:190`, `TodoSection.tsx:453`, `web/src/skeletonTemplates.ts`, `test/skeleton-templates.test.ts`.

- [ ] **Step 1: Test (échoue)** : cas du lot 3 étendus à ces gabarits (classes d'accueil de `home.css`, `home-subjects.css`, `inbox.css`, `todo.css`).
- [ ] **Step 2: Lancer** ; FAIL.
- [ ] **Step 3: Implémenter.** `useInbox` expose `loading` ; `useTodo`/`useSubjects` : `data === null && !error`. Les bandes de l'accueil gardent leur hauteur (pas de saut de mise en page).
- [ ] **Step 4: Relancer** ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: squelettes accueil, boîte, to-do (#78)`.

### Task 5: Gabarits sujet, formulaire, aperçu, étapes, transcription

**Files:** `Skeleton.tsx` (+`SubjectSkeleton`, `FormSkeleton`, `PreviewSkeleton`, `StepsSkeleton`, `TextSkeleton`), `SubjectView.tsx:357`, `ActionFormView.tsx:724`, `DocumentPreview.tsx:157`, `RunRecorder.tsx:277`, `Transcript.tsx:34`, `skeletonTemplates.ts`, `test/skeleton-templates.test.ts`.

- [ ] **Step 1: Test (échoue)** : mêmes contrôles de classes ; plus un test pur que `DocumentPreview` et `Transcript` (états locaux `loading`) passent leur état à `isWaiting` avec `data` nul.
- [ ] **Step 2: Lancer** ; FAIL.
- [ ] **Step 3: Implémenter.** Pour les états locaux (`phase`, `kind`, `status`), passer `waiting = (état === 'loading')`.
- [ ] **Step 4: Relancer** ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: squelettes sujet, formulaire, aperçu, étapes (#78)`.

### Task 6: RunDetailView et SubjectDocuments (APRÈS FUSION DE #98 ET REBASE)

**Files:** `web/src/components/RunDetailView.tsx:246`, `web/src/components/SubjectDocuments.tsx` (liste de documents), `Skeleton.tsx` (+`RunSkeleton`, `DocumentsSkeleton`), `skeletonTemplates.ts`, `test/skeleton-templates.test.ts`. Ne pas toucher à `DocumentIcons.tsx`.

- [ ] **Step 1: Rebaser** sur `origin/main` une fois #98 fusionnée ; relire les deux fichiers (classes et structure ont changé).
- [ ] **Step 2: Test (échoue)** : classes des gabarits Run et Documents présentes dans le CSS de #98.
- [ ] **Step 3: Implémenter** les deux gabarits et brancher `SkeletonZone`.
- [ ] **Step 4: Relancer** les trois fichiers de test ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: squelettes run et documents (#78)`.

### Task 7: Passe impeccable polish, docs, vérification

**Files:** `docs/guide-utilisateur.md` (section « Le tour des écrans » : une phrase par écran concerné sur le squelette, « premier chargement lent seulement », « fixe en mouvement réduit »), `DESIGN.md` (jetons et gabarits finaux, valeurs validées), `docs/PRD.md` (exigence « Expérience » : états de chargement, renvoi à ADR-0036), `.paul/` (état).

- [ ] **Step 1: Appliquer la variante validée** des maquettes aux jetons (`--skeleton-low`, `--skeleton-pulse-ms`, teinte) ; mettre les valeurs dans `DESIGN.md`.
- [ ] **Step 2: Passe `impeccable` (polish)** sur `skeleton.css` et les gabarits : alignement avec les vraies mises en page, contraste du squelette en clair et en sombre, pas de saut de mise en page à l'arrivée.
- [ ] **Step 3: Mettre à jour les trois docs** ci-dessus dans le même commit que le polish.
- [ ] **Step 4: Vérification** (section suivante), puis `npm run ci` une seule fois, suite lancée seule, veille bloquée.
- [ ] **Step 5: Commit** `feat: polish des squelettes, guide, DESIGN, PRD (#78)` ; commentaire d'issue avant de rendre la main.

## Vérification

- Serveur de démo sur le port 4795 (jeu de données de démo) ; ouvrir chaque écran de l'inventaire.
- Réseau ralenti (Browser pane : limitation réseau, ou délai via `AGENTICOS_*` de démo si présent) : squelette après 150 ms, 300 ms minimum, fondu de 200 ms ; réseau rapide : aucun squelette.
- Clair, sombre, 375 px : aucun saut de mise en page, pas de défilement horizontal.
- Mouvement réduit : surcharger `window.matchMedia` (ou émuler `prefers-reduced-motion`) et recharger : squelette fixe, arrivée sèche.
- Erreur : arrêter l'API, recharger : l'encart d'erreur remplace le squelette. Hors ligne (flux coupé) : pas de squelette.
- Lecteur d'écran : `aria-busy="true"` sur la zone, texte « Chargement de … » présent, squelette `aria-hidden`.
- Une CI locale à la fin : `npm run ci`.
