# Retouches de l'interface (#101) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Huit retouches de l'interface (jetons, cibles tactiles, menu d'iZy, annonciateur, relevé, Historique, cartes de routines, guide), sans changer ce que fait l'outil.

**Architecture:** CSS et composants web seulement. Deux jetons nouveaux d'abord (lot 1), puis six lots sur des fichiers disjoints, en parallèle, puis polish et docs. Les tests suivent le style du dépôt : fonctions pures et lecture de source CSS avec `node:fs` (voir `test/skeleton-css.test.ts`, `test/history-row.test.ts`) ; le dépôt ne rend pas de composants.

**Tech Stack:** React, CSS (`light-dark()`), `node --test`.

**Spec:** issue #101, décisions D175 à D182, D202 à D206 ; maquette `scratchpad/maquettes/101/index.html` ; `DESIGN.md` ; propriété des fichiers entre #101, #41, #42 (`scratchpad/proprietes.md`).

## Global Constraints

- #101 n'écrit que dans ses fichiers (liste de la propriété). Rien dans `src/runs`, `src/runners`, le worker, `continue`, les permissions, `src/` en général. Empreintes `test/fixtures/m5/` inchangées.
- Jetons : `--control-height-seg: 2.125rem` (34 px) et `--z-menu: 20` dans `web/src/tokens.css` (D177). Aucun changement visible du lot 1.
- Cibles tactiles : `var(--touch)` (44 px) sous 820 px ou `@media (pointer: coarse)` seulement (D180).
- Jetons de thème seulement, aucune couleur en dur ; clair, sombre, 375 px sans défilement horizontal. Mouvement réduit respecté.
- Aucune boucle `infinite` nouvelle (test `skeleton-css.test.ts`).
- Docs et commentaires en français, identifiants en anglais. Messages de commit accentués : fichier `.txt` + `git commit -F`. Un agent ne commit que ses propres fichiers (`git add <chemins>`, jamais `-A`).
- Tests lancés seuls par lot (`node --test test/<fichier>.test.ts`) puis `npm run typecheck` ; la suite complète une seule fois, en fin de plan.

## Review Focus

- Retour arrière vers une page dont les données arrivent tard : défilement rendu seulement une fois la page assez haute, sans rester coincé (abandon après 2 s ou si l'utilisateur a déjà défilé).
- `navigate()` vers une page neuve : toujours `scrollTo(0, 0)` ; seul `popstate` rend une position.
- Entrée d'historique sans état (premier chargement, lien externe) : aucun défilement, aucune erreur ; l'état existant de l'entrée n'est pas écrasé par le `replaceState`.
- Historique à 375 px avec filtres actifs : le compte « Filtres (n) » et les puces disent la même chose que l'URL ; panneau fermé au Échap, focus rendu au bouton.
- Relevé à 375 px : semaine dont le lundi tombe sur un autre mois ou une autre année ; libellé jour/mois jamais tronqué.
- Accueil sous 820 px sans prochain passage (aucune routine) : pas de bandeau vide ; zéro voyant allumé lisible.
- Cartes de routines : un run en cours sur une carte « Prochain » (le voyant « En cours » l'emporte, un seul mot).
- Barre haute à 375 px sans le bouton son : le son reste atteignable (menu d'iZy, palette) ; gouttière droite de 16 px.

## Fichiers et propriété

| Lot | Fichiers possédés |
|---|---|
| 1 | `web/src/tokens.css` et les seuls remplacements de `34px` / `z-index: 20` dans `styles.css`, `history.css`, `subjects.css`, `home.css`, `actions.css` |
| 2 | `web/src/izy/IzyMenu.tsx`, `web/src/izy/izy.css` |
| 3 | `web/src/components/HomeAnnunciator.tsx`, `web/src/home.css` |
| 4 | `web/src/components/Header.tsx`, `web/src/styles.css`, `web/src/components/SubjectView.tsx` (bandeau seulement), `web/src/subjects.css`, `web/src/registry.css` |
| 5 | `web/src/components/RoutineCard.tsx`, `web/src/actions.css` |
| 6 | `web/src/routes.ts`, `web/src/scrollRestore.ts` (neuf) |
| 7 | `web/src/components/HistoryRow.tsx`, `HistoryReleve.tsx`, `web/src/history.css` (relevé, puis barre d'outils : même agent, tâches 7a puis 7b) |
| 8 | `web/src/components/HistoryToolbar.tsx`, `HistoryView.tsx` (panneau de filtres ; `history.css` après 7a, même agent que 7) |
| 9 | `docs/guide-utilisateur.md`, `DESIGN.md`, `.impeccable/design.json` |

Chaque lot a son propre fichier de test (`test/<nom>.test.ts`, neuf) : aucun fichier de test partagé. Ordre : lot 1 seul et fusionné dans la branche ; lots 2, 3, 4, 5, 6 et 7+8 ensuite, en parallèle ; lot 9 et polish en dernier. Implémenteurs : sonnet.

---

### Task 1 — Lot 1 : jetons `--control-height-seg` et `--z-menu` (D177)

**Dépendances :** aucune. **Modèle :** sonnet.

**Files:** Modify `web/src/tokens.css` ; remplacements dans `styles.css:957`, `history.css:225,273,336,439,480-481,592,303`, `subjects.css:1140`, `home.css:879-880`, `actions.css:482,995` ; Test `test/tokens-controls.test.ts` (neuf).

- [ ] **Step 1: Test (échoue).** `tokens.css` déclare les deux jetons aux valeurs `2.125rem` et `20`. Aucune occurrence de `34px` dans `history.css` et `styles.css` ; aucun `z-index: 20` en dur dans `history.css` ni `subjects.css` (ils lisent `var(--z-menu)`). Liste blanche explicite de `34px` restants (`--crow-cols` de `actions.css`, colonnes de grille, `run.css:338`, `subjects.css:1573`), pour que tout nouveau 34 px en dur échoue.
- [ ] **Step 2: Lancer** `node --test test/tokens-controls.test.ts` ; FAIL.
- [ ] **Step 3: Implémenter.** Trier chaque `34px` : seuls ceux qui désignent la hauteur d'un segment, d'un sélecteur ou d'un item de menu passent à `var(--control-height-seg)` ; une colonne de grille de 34 px, une position `bottom`, un avatar ne changent pas (les mettre en liste blanche du test avec un commentaire). `history.css:303` et `subjects.css:1140` passent à `var(--z-menu)`. `calc(34px + …)` (`actions.css:995`) : à trier de même.
- [ ] **Step 4: Relancer** ; PASS ; `npm run typecheck`.
- [ ] **Step 5: Commit** `refactor: jetons de hauteur de segment et de couche des menus (#101)`.

### Task 2 — Lot 2 : menu d'iZy à coins coupés (D175, maquette)

**Dépendances :** lot 1. **Modèle :** sonnet.

**Files:** `web/src/izy/IzyMenu.tsx:76`, `web/src/izy/izy.css:212-233` ; Test `test/izy-menu-css.test.ts` (neuf).

- [ ] **Step 1: Test (échoue).** `izy.css` utilise `--cut` (aujourd'hui déclaré, inutilisé) sur le menu, avec une coupe de 12 px par `::before`/`::after` comme `web/src/finish/toast.css:27-45` ; le menu lit `var(--z-menu)` ; la structure a un en-tête fixe et une zone intérieure à `overflow-y: auto`. Aucune couleur en dur.
- [ ] **Step 2: Lancer** ; FAIL.
- [ ] **Step 3: Implémenter** en copiant le procédé des toasts (bordure portée par les pseudo-éléments, fond sur le conteneur) ; `IzyMenu.tsx` sépare l'en-tête et la zone qui défile. Le menu contient le bouton son (voir lot 4 : il doit y rester).
- [ ] **Step 4: Relancer** ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: menu d'iZy à coins coupés (#101)`.

### Task 3 — Lot 3 : annonciateur de l'accueil sous 820 px (D205)

**Dépendances :** lot 1. **Modèle :** sonnet.

**Files:** `web/src/components/HomeAnnunciator.tsx:159-170`, `web/src/home.css:23-34,112-118,1208-1249` ; Test `test/home-annunciator.test.ts` (neuf).

- [ ] **Step 1: Test (échoue).** Fonction pure extraite dans `HomeAnnunciator.tsx` (exportée) `nextPassLabel(next: {time: string; actionLabel: string; inMinutes: number} | null): {time; action; delay} | null` : rend `null` sans routine, le délai en « dans 20 min » / « dans 2 h ». Test CSS : sous `@media (max-width: 820px)` quatre voyants (le cinquième, « Prochain passage », devient `.annunciator__next` pleine largeur) ; libellés courts présents dans la source ; chiffre avant le libellé.
- [ ] **Step 2: Lancer** ; FAIL.
- [ ] **Step 3: Implémenter** : au-delà de 820 px rien ne change (rangée de cinq). Libellé réel « Prochain passage » conservé dans le DOM pour le lecteur d'écran (D175, point 4).
- [ ] **Step 4: Relancer** ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: annonciateur à quatre voyants et bandeau « Prochain passage » sous 820 px (#101)`.

### Task 4 — Lot 4 : barre haute, bandeau d'un sujet, encadré de santé (D180, D206)

**Dépendances :** lot 1. **Modèle :** sonnet.

**Files:** `web/src/components/Header.tsx:161-171`, `web/src/styles.css:371-375,~1541-1551`, `web/src/components/SubjectView.tsx:47,74` (classes du bandeau seulement), `web/src/subjects.css`, `web/src/registry.css:221-238` ; Test `test/touch-targets.test.ts` (neuf).

- [ ] **Step 1: Test (échoue).** Lecture CSS : sous `@media (max-width: 820px), (pointer: coarse)` les liens du bandeau d'un sujet et `.registry-issue__retry` (libellé réel « Relire ») ont `min-height: var(--touch)` ; sous 560 px la gouttière droite de `.header` vaut 16 px (valeur de la maquette) et le bouton son (`.header__sound`) est `display: none` ; `IzyMenu.tsx` et `palette.ts` contiennent encore le réglage du son. Rien d'autre que ces sélecteurs ne gagne 44 px (la ligne d'Historique garde sa hauteur).
- [ ] **Step 2: Lancer** ; FAIL.
- [ ] **Step 3: Implémenter.** Si le menu d'iZy ou la palette n'offrent pas le son, le dire dans le commentaire d'issue au lieu d'ajouter le bouton ailleurs (point de décision d'Arnaud).
- [ ] **Step 4: Relancer** ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: cibles tactiles de 44 px et gouttière de la barre haute (#101)`.

### Task 5 — Lot 5 : cartes de routines sans bande d'accent (D179)

**Dépendances :** lot 1. **Modèle :** sonnet.

**Files:** `web/src/components/RoutineCard.tsx:42`, `web/src/actions.css:563-568` ; Test `test/routine-card.test.ts` (neuf).

- [ ] **Step 1: Test (échoue).** Fonction pure `routineMarker(state: {soon: boolean; running: boolean}): {word: 'Prochain' | 'En cours'; tone: 'teal' | 'running'} | null` (en cours l'emporte). Test CSS : plus de `border-left`/`::before` de 3 px sur `.sched__card[data-soon]` ni `[data-live='running']` ; le voyant est un losange de 8 px ; « En cours » lit `--color-status-en-cours`.
- [ ] **Step 2: Lancer** ; FAIL.
- [ ] **Step 3: Implémenter** voyant et mot dans la carte (maquette).
- [ ] **Step 4: Relancer** ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: voyant et mot à la place de la bande d'accent des routines (#101)`.

### Task 6 — Lot 6 : défilement rendu au retour arrière (D178)

**Dépendances :** lot 1 (aucun fichier commun, ordre de commit seulement). **Modèle :** sonnet.

**Files:** Create `web/src/scrollRestore.ts` ; Modify `web/src/routes.ts:67,95` ; Test `test/scroll-restore.test.ts` (neuf).

Aucun écran n'est câblé (`App.tsx` et les vues ne sont pas à #101) : la restauration attend que la page soit assez haute, ce qui revient à « après le squelette ».

**Interfaces :**
- `export function withScrollY(state: unknown, y: number): Record<string, unknown>` : fusionne `{ scrollY: y }` sans perdre l'état existant (objet ; sinon `{ scrollY }`).
- `export function readScrollY(state: unknown): number | null` : entier ≥ 0 fini, sinon `null`.
- `export function planRestore(target: number, doc: { scrollHeight: number; viewport: number }, elapsedMs: number, userMoved: boolean): 'apply' | 'wait' | 'giveup'` : `apply` si `scrollHeight - viewport >= target` ; `giveup` si `elapsedMs > 2000` (on applique alors le maximum possible) ou `userMoved` ; sinon `wait`.

- [ ] **Step 1: Tests (échouent)** sur les trois fonctions : état vide, état avec clés étrangères conservées, valeurs négatives ou `NaN` refusées, page trop courte puis assez haute, abandon à 2 s, abandon si l'utilisateur a défilé.
- [ ] **Step 2: Lancer** `node --test test/scroll-restore.test.ts` ; FAIL.
- [ ] **Step 3: Implémenter** les fonctions pures, puis dans `routes.ts` : un écouteur `scroll` (debounce ~150 ms) qui fait `history.replaceState(withScrollY(history.state, scrollY), '')` ; un `popstate` qui lit `readScrollY(history.state)` et relance `planRestore` à chaque `requestAnimationFrame` jusqu'à `apply` ou `giveup` ; `navigate()` garde `scrollTo(0, 0)` et écrit la position courante avant `pushState`. Les écouteurs sont posés une fois à l'import côté navigateur (garde `typeof window`), jamais pendant les tests.
- [ ] **Step 4: Relancer** ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: défilement rendu au retour arrière (#101)`.

### Task 7 — Lot 7 : Historique, relevé et `HistoryRow` (D176, D203) — tâche 7a

**Dépendances :** lot 1. **Modèle :** sonnet. Même agent que le lot 8 (`history.css` partagé), 7a avant 8.

**Files:** `web/src/components/HistoryRow.tsx:23-27,45,53,70,98`, `web/src/components/HistoryReleve.tsx:115-118`, `web/src/history.css:17,479-481,542-556,1185-1188` ; Tests : `test/history-row.test.ts` (existant, à adapter), `test/history-releve-weeks.test.ts` (neuf).

- [ ] **Step 1: Tests (échouent).** `HistoryRow` n'a plus de prop `hideSubject` (ni `data-subject="hidden"`, ni `--history-cols-bare` : recherche de la chaîne dans `HistoryRow.tsx`, `history.css`). Fonction pure `weekAxisLabel(mondayIso: string): { day: string; month: string }` exportée de `HistoryReleve.tsx` : `'2026-11-23'` donne `{day:'23', month:'nov.'}` ; `'2026-12-28'` donne `{day:'28', month:'déc.'}` ; fuseau fixé en UTC. Test CSS : à 375 px les colonnes du relevé affichent jour puis mois l'un sous l'autre ; la légende contient « chaque semaine est datée de son lundi ».
- [ ] **Step 2: Lancer** ; FAIL.
- [ ] **Step 3: Implémenter** : retirer `hideSubject` et le CSS associé (`RunLine` reste la ligne de la page d'un sujet) ; relevé forme R2 de la maquette.
- [ ] **Step 4: Relancer** ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: relevé daté par semaine, HistoryRow sans hideSubject (#101)`.

### Task 8 — Lot 8 : barre d'outils de l'Historique sous 820 px (D204) — tâche 7b

**Dépendances :** 7a. **Modèle :** sonnet (même agent).

**Files:** `web/src/components/HistoryToolbar.tsx:69`, `web/src/components/HistoryView.tsx` (état d'ouverture du panneau seulement), `web/src/history.css:39-55,1061-1177` ; Test `test/history-toolbar-mobile.test.ts` (neuf).

- [ ] **Step 1: Tests (échouent).** Fonction pure `activeFilterCount(filters: HistoryFilters): number` (Période, Sujet, Fournisseur, Action, Non lus ; texte de recherche et tuiles de statut exclus : à confirmer en lisant `history-filters.test.ts`, la fonction réutilise le type existant sans le modifier). Test CSS : sous 820 px la recherche reste visible, la rangée de filtres est masquée derrière `.history-filters-toggle` ; au-delà de 820 px la barre est inchangée ; puces des filtres actifs visibles ; `aria-expanded` et `aria-controls` dans le TSX ; panneau sur `var(--z-menu)`.
- [ ] **Step 2: Lancer** ; FAIL.
- [ ] **Step 3: Implémenter** « Filtres (n) » + panneau comme l'écran Sujets (lire `SubjectsView` pour le motif, sans y toucher) ; Échap ferme et rend le focus.
- [ ] **Step 4: Relancer** ; PASS ; typecheck.
- [ ] **Step 5: Commit** `feat: panneau « Filtres (n) » de l'Historique sous 820 px (#101)`.

### Task 9 — Lot 9 : polish, documentation, vérification, revue

**Dépendances :** lots 1 à 8 fusionnés dans la branche. Les étapes 1 à 4 sont à Claude (session principale) ou à un agent par page, jamais deux sur un même fichier.

- [ ] **Step 1: Polish `impeccable`** sur les pages touchées : accueil, Historique (barre, relevé, ligne), page d'un sujet (bandeau), Actions (cartes), barre haute, menu d'iZy. Pas de nouvelle décision visuelle : seulement alignements, contraste clair et sombre, états de focus.
- [ ] **Step 2: Guide** `docs/guide-utilisateur.md` (l.414-422, « Retrouver un compte rendu ») : filtres sous 820 px (« Filtres (n) »), relevé daté par lundi, défilement rendu au retour ; et ce qui change à l'écran : accueil à quatre voyants sous 820 px, voyant et mot sur les routines, menu d'iZy, bouton son déplacé sous 560 px.
- [ ] **Step 3: `DESIGN.md`** : D205 (« une rangée de cinq » ne vaut qu'au-delà de 820 px ; quatre voyants dessous) ; D179 (plus de bande d'accent, voyant losange 8 px + mot) ; jetons `--control-height-seg` et `--z-menu` ; menu d'iZy coupé de 12 px.
- [ ] **Step 4: `/impeccable document`** (D182), dans la même PR : régénère `.impeccable/design.json` depuis l'interface livrée.
- [ ] **Step 5: Vérification à l'écran.** Serveur sur le port 4795 avec `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR`, `AGENTICOS_SUBJECTS_DIR` pointant vers des dossiers temporaires (jeu de démo), aucun `claude` réel (`AGENTICOS_CLAUDE` absent ou factice). Parcourir chaque page touchée en clair, en sombre et à 375 px : pas de défilement horizontal ; cibles de 44 px ; retour arrière rend la position sur l'Historique ; menu d'iZy ; panneau de filtres ; relevé ; accueil sans routine. Arrêter le serveur et les navigateurs à la fin.
- [ ] **Step 6: Revue finale opus** (code et sécurité : aucune surface serveur touchée, `git diff --stat origin/main` ne montre aucun fichier de `src/`). Corriger dans le même lot.
- [ ] **Step 7: CI locale** `npm run ci` une seule fois (typecheck, suite complète seule, veille bloquée, build), après la revue et ses corrections, avant tout push.
- [ ] **Step 8: Traçabilité.** Commentaire d'issue #101 (fait, reste, décisions, blocages) ; statut du projet ; PR unique ; fusion sur CI verte.
- [ ] **Step 9: Commit** `docs: guide, DESIGN et design.json après les retouches (#101)`.
