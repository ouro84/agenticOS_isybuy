# Pièces produites d'un run et icône du support dans l'agenda — plan d'implémentation

> **Pour les agents d'exécution :** SOUS-SKILL REQUISE : utiliser `superpowers:subagent-driven-development` (recommandé) ou `superpowers:executing-plans` pour exécuter ce plan tâche par tâche. Les étapes utilisent des cases `- [ ]`.

**Objectif :** un run qui produit un fichier le montre dans l'encart « Fichiers produits » (ouvrir dans l'application, afficher dans l'explorateur), y compris hors du dossier de travail et dans les suites du run ; le support d'une réunion préparée s'ouvre depuis une icône de l'agenda, même quand son item « À décider » est encore en brouillon.

**Architecture :** l'encart, les gestes et les routes existent (ADR-0033, #98 ; ADR-0055 pour le bouton de l'agenda). Ce qui manque : (1) la collecte, bornée au `cwd` (R14) ; (2) l'héritage des pièces par les suites ; (3) la présence de l'encart dans « À décider » ; (4) un lien réunion ↔ run plus fin que le jour ; (5) l'icône et la liste dépliable de l'agenda. Le fournisseur déclare un dossier hors `cwd` par une valeur de poste en tête d'un glob d'`outputs` ; le registre en fait une racine, jamais le meta.json ni un CR (ADR-0015). Deux PR : PR 1 (tâches 1 à 6) rétablit à elle seule l'ouverture du support depuis l'agenda ; PR 2 (tâches 7 à 10) affine l'agenda.

**Stack :** Node 24 + TypeScript (`node --test`, dossier `test/`), Hono, React + Vite (`web/src`), YAML du manifeste.

**Spec :** cadrage du grilling du 11 décembre 2026 (issue [ouro84/izy-os#250](https://github.com/ouro84/izy-os/issues/250), suite de #248). ADR-0033 (garde d'ouverture), ADR-0054 (`echeance`), ADR-0055 (agenda et support), ADR-0065 (valeurs de poste), ADR-0015 (rien de non fiable dans une ligne de commande). Bilan de la session précédente : `docs/sessions/2026-12-11-reunions-organisees-brief-matinal.md`.

## Décisions du grilling

1. **Source hors cwd :** une valeur de poste admise en tête d'un glob d'`outputs` ; son dossier devient une racine déclarée au registre. Seules les sorties déclarées comptent (pas de détection des écritures du transcript).
2. **Attribution :** en direct, règle actuelle inchangée (fichiers modifiés depuis le début du run, relevés une fois en fin de run). Le rattrapage d'un run terminé utilise la fenêtre fermée `startedAt` → `endedAt` (marge d'horloge de 2 s). Deux runs vraiment simultanés sur un même dossier : limite connue, écrite dans le guide.
3. **Rattrapage :** commande `izy-os pieces rattraper` pour les runs terminés (le run « Présentation iZy OS » du 14 décembre en a besoin). Pas de rattrapage automatique.
4. **Encart :** page du run (existant), item « À décider », fiche de l'agenda. Une suite montre les pièces de ses **ancêtres** (pas des frères ni des descendants), **groupées par run d'origine**, ses propres pièces d'abord ; un fichier écrit par plusieurs runs de la lignée n'apparaît qu'une fois, sous le run le plus proche.
5. **Agenda :** échéance au jour + heure (`AAAA-MM-JJ_HHMM`) ; icône compacte du `.pptx` sur la ligne de la réunion, y compris en brouillon ; liste dépliable des pièces. Une suite sans fichier propre pointe vers la pièce du run le plus proche qui en a une.
6. **Défauts validés :** fichier déplacé ou supprimé → ligne grisée « introuvable » sans gestes (existant) ; ouverture toujours par `Open-File.ps1` et `Show-InExplorer.ps1`, chemin en variable d'environnement ; un dossier de sortie absent ne refuse pas l'action, il ne donne aucune pièce ; hors Windows inchangé (gestes absents, 503) ; le CR de `preparer-reunion` garde sa ligne « Support : <chemin> ».
7. **Découpage :** deux PR, chacune avec son ADR de complément (0070 puis 0071), le guide et le CHANGELOG.

## Contraintes globales

- Un manifeste sans `{{poste.…}}` dans `outputs`, un run sans pièce hors `cwd` et une échéance au jour seul restent **identiques à l'octet** (`test/fixtures/m5/`).
- Un chemin de fichier ne vient jamais du client ni d'un CR : l'API adresse `(runId, n)` ; le chemin vient de `meta.outputs`, revalidé contre les racines du **registre courant** de l'action du run (ADR-0015, ADR-0033). Aucun chemin absolu dans une réponse.
- Mêmes gardes sur toute racine déclarée que sur `cwd` : refus UNC et appareils avant tout accès disque, flux alterné, liens et jonctions, liste blanche d'extensions (`OPENABLE_EXTENSIONS`), `.html` jamais ouvert.
- Valeur de poste en tête de glob : mêmes règles que `add_dirs` (lettre de lecteur, sans `"*?<>|{}[](),`, pas de racine de volume, pas de UNC).
- `meta.outputs` a pour écrivains le worker et `izy-os pieces rattraper` seulement ; le serveur n'y écrit rien (CLAUDE.md, invariants).
- Plafonds existants conservés : 50 pièces par run (`MAX_RUN_OUTPUTS`), nom affiché 200 caractères, chemin 1 000.
- Docs, commentaires de haut niveau et commits en français. Chaque PR : `npm run ci` vert avant push, guide dans le même commit que le changement visible, entrée `CHANGELOG.md` (`## AAAA-MM-JJ (#n)`), pas de `graphify update .`, auto-fix sur la PR ouverte.
- Numéros d'ADR : 0070 (PR 1) et 0071 (PR 2), à revérifier au moment d'écrire (`ls docs/adr | tail -3`).

## Revue : cas que les tâches n'exercent pas d'office

Chacun a son test dans la tâche qui possède le code.

1. Valeur de poste réglée sur une racine de volume (`C:\`) ou un UNC : l'action est refusée au chargement avec la clé nommée (tâche 1).
2. Dossier de sortie absent ou OneDrive pas synchronisé : l'action charge, aucune pièce, aucune erreur (tâche 1).
3. Valeur de poste changée après le run : les pièces déjà stockées passent en `outside` (ligne grisée), jamais ouvertes (tâche 2).
4. Chaîne de suites cyclique ou de plus de 1 000 runs : la remontée des ancêtres s'arrête (`MAX_CHAIN_STEPS`) sans boucle (tâche 4).
5. Deux réunions le même jour avec la même action : chaque ligne montre son support, pas celui de l'autre (tâche 7).

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `src/registry/station-values.ts`, `src/registry/load.ts`, `src/registry/schema.ts` | Glob d'`outputs` à valeur de poste → `Action.outputRoots` |
| `src/runners/outputs.ts` | `collectOutputs` sur `cwd` + racines déclarées, borne haute facultative |
| `src/server/open.ts` | `resolveRunOutput` sur les racines de l'action ; `folder` relatif à la racine trouvée |
| `src/server/app.ts` | `outputStatesOf`, `resolveOutput` et la lecture du fichier prennent toutes les racines |
| `src/server/run-outputs.ts` (nouveau) | `ancestorsOf`, `inheritedOutputsOf` : pièces des ancêtres d'un run |
| `src/server/view.ts` | `RunDetail.ancestorOutputs` |
| `src/runs/rattraper.ts` (nouveau), `src/cli.ts` | `izy-os pieces rattraper` |
| `web/src/api.ts`, `web/src/components/OutputRow.tsx`, `RunDetailView.tsx`, `LivePanel.tsx`, `DecideItem.tsx` | Encart groupé par run d'origine, présent dans « À décider » |
| `src/server/decide.ts`, `src/server/agenda.ts` | Échéance jour + heure ; `Support.output` avec `runId`, héritage des ancêtres |
| `web/src/components/TodayView.tsx` | Icône compacte et liste dépliable |
| `docs/adr/0070-…`, `docs/adr/0071-…`, `docs/guide/…`, `CHANGELOG.md` | ADR, guide, journal |
| Fournisseur `brief-matinal` (hors dépôt) | `outputs`, `echeance: quand`, consigne (tâches 6 et 10) |

---

# PR 1 — pièces hors cwd, héritées, présentes partout

### Tâche 1 : un glob d'`outputs` peut citer une valeur de poste

**Fichiers :**
- Modifier : `src/registry/station-values.ts` (mode `outputs`), `src/registry/load.ts:924-930` (lecture de `outputs`), `src/registry/schema.ts` (type `Action`)
- Test : `test/registry-outputs-poste.test.ts` (nouveau)

**Interfaces :**
- Produit : `Action.outputRoots: { root: string; glob: string }[]` (toujours présent, `[]` sans référence ; `root` absolu à barres obliques normalisées par `path.resolve`, `glob` relatif sans `..` ni lettre de lecteur). `Action.outputs` ne contient que les globs relatifs au `cwd`, comme avant.

- [ ] **Étape 1 : écrire les tests qui échouent.** Dans `test/registry-outputs-poste.test.ts`, charger un manifeste de fixture avec `poste: { sorties: { description: …, kind: 'dossier' } }` (même forme que les tests d'ADR-0065 existants : `test/station-values*.test.ts`) :
  - `outputs: ['{{poste.sorties}}/*.pptx']` + `config.poste.<fournisseur>.sorties = <tmp>` → `action.outputRoots` égale `[{ root: <tmp résolu>, glob: '*.pptx' }]` et `action.outputs` égale `[]`.
  - `outputs: ['rapports/*.md', '{{poste.sorties}}/*.pptx']` → les deux voies coexistent.
  - `{{poste.sorties}}/../x/*.pptx` → erreur de registre sur le champ `outputs`.
  - valeur réglée sur `C:\` (racine de volume) et sur `\\hote\partage` → action refusée, message qui nomme `poste.<fournisseur>.sorties`.
  - dossier de la valeur absent du disque → action chargée, `outputRoots` rempli (cas Revue 2).
  - `{{poste.sorties}}` au milieu (`a/{{poste.sorties}}/*.md`) → refus.
  - manifeste sans référence : `outputRoots` vaut `[]` et le registre sérialisé est identique à celui d'avant (comparer à la fixture `test/fixtures/m5/`).
- [ ] **Étape 2 : lancer** `node --test test/registry-outputs-poste.test.ts`. Attendu : échec (`outputRoots` indéfini ; `{{poste.…}}` interdit dans `outputs`).
- [ ] **Étape 3 : implémenter.** Dans `station-values.ts`, un cinquième mode « glob de sortie » : le champ `outputs` est permis ; une entrée qui contient `{{poste.` doit commencer par la référence, suivie de `/` et d'un glob relatif ; la référence se résout comme celle de `add_dirs` (mêmes contrôles, même rendu du chemin). Étendre `STATION_FIELDS` et le message de `scanForbidden`. Dans `load.ts`, le test de la ligne 927 (chemin absolu refusé) s'applique aux entrées **sans** référence ; une entrée à référence alimente `outputRoots` au lieu de `outputs`. Dans `schema.ts`, ajouter le champ à `Action` ; les actions synthétiques de `store.ts:442` reçoivent `outputRoots: []`.
- [ ] **Étape 4 : lancer** le même test, puis `node --test test/station-values*.test.ts test/registry*.test.ts`. Attendu : tout passe.
- [ ] **Étape 5 : commit** `feat(#250): un glob d'outputs peut citer une valeur de poste`.

### Tâche 2 : collecte et garde d'ouverture sur les racines déclarées

**Fichiers :**
- Modifier : `src/runners/outputs.ts`, `src/server/open.ts:228-251` (`resolveRunOutput`), `src/server/app.ts` (`outputStatesOf` ~1230, `resolveOutput` ~2095, route de lecture `openVerified(… [resolved.root] …)` ~2135, routes `preview`, `open`, `reveal`), `src/subjects/documents.ts:87` (« l'action a au moins un glob `outputs` » compte aussi `outputRoots`)
- Test : `test/outputs-external.test.ts` (nouveau) ; compléter `test/open.test.ts` et les tests d'`outputs` existants

**Interfaces :**
- Consomme : `Action.outputRoots` (tâche 1).
- Produit : `collectOutputs(action: Action, startedAt: string, endedAt?: string): string[]` ; `rootsOf(action: Action): string[]` exporté de `src/server/open.ts` (`[action.cwd, ...action.outputRoots.map((entry) => entry.root)]`) ; `resolveRunOutput` inchangé de signature mais ses racines viennent de `rootsOf`, `folder` relatif à la racine qui contient le fichier.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `collectOutputs` : un `.pptx` écrit sous une racine déclarée après `startedAt` est rendu en chemin absolu ; un fichier plus ancien de plus de 2 s non ; au-delà de `endedAt + 2 s` non (borne haute) ; sans `endedAt`, comportement actuel ; 50 pièces au plus, tri stable, `cwd` d'abord puis racines ; un lien symbolique qui sort de la racine n'est pas suivi.
  - `resolveRunOutput` : pièce sous la racine déclarée → `ok`, `folder` relatif à cette racine ; même chemin avec la racine retirée du registre (cas Revue 3) → `outside` ; pièce `.exe` → `extension` ; UNC → `outside` sans accès disque (faux système de fichiers qui lève si on le touche).
  - Routes (suite `test/documents-routes*.test.ts` existante, ajouter un cas) : `POST /api/runs/:id/outputs/:n/open` et `reveal` sur une pièce hors `cwd` → 202 avec l'ouvreur factice, le chemin transmis est le fichier réel ; `GET …/outputs/:n` le sert avec `Content-Disposition: attachment` pour un `.pptx` ; `outputStatesOf` rend `ok` puis `absent` après suppression.
- [ ] **Étape 2 : lancer** `node --test test/outputs-external.test.ts test/open.test.ts`. Attendu : échec.
- [ ] **Étape 3 : implémenter** `collectOutputs` (globSync par racine avec `cwd: root`, même `isInside` par racine, même filtre `mtime ≥ startedAt − 2 s`, plus `mtime ≤ endedAt + 2 s` si `endedAt` est donné) et `rootsOf`. Remplacer **chaque** `[action.cwd]` / `root: …cwd` du chemin des fichiers produits par `rootsOf(action)` ; `openVerified(file, roots, …)` reçoit déjà une liste. Le worker (`worker.ts:356` et `:557`) n'appelle pas `endedAt` : rien à y changer.
- [ ] **Étape 4 : lancer** les tests ci-dessus, puis `node --test test/documents*.test.ts test/run-outputs*.test.ts`. Attendu : passent.
- [ ] **Étape 5 : commit** `feat(#250): collecte et ouverture des pièces sous les racines déclarées`.

### Tâche 3 : `izy-os pieces rattraper`

**Fichiers :**
- Créer : `src/runs/rattraper.ts`
- Modifier : `src/cli.ts` (sous-commande, aide, dispatch près de `case 'cloud'` ~1315)
- Test : `test/pieces-rattraper.test.ts` (nouveau)

**Interfaces :**
- Consomme : `collectOutputs(action, startedAt, endedAt)` (tâche 2), `readMeta`, `updateMeta` (`src/runs/store.ts:383, 619`).
- Produit : `rattraperPieces(id: string, registry: Registry): { ok: true; count: number } | { ok: false; reason: string }`. Sortie CLI « Pièces rattrapées : <n> » ; codes 0 réussi, 2 refus « Rattrapage impossible : <raison> ».

- [ ] **Étape 1 : écrire les tests qui échouent.** Refus (code 2, aucune écriture) : id de forme invalide ou `legacy:` ; run introuvable ; run non final ; action absente du registre ; `startedAt` ou `endedAt` manquant ; `meta.outputs` déjà non vide (le rattrapage n'écrase jamais). Succès : un run `OK` à `outputs: null` ou `[]` dont le fichier hors `cwd` est daté dans la fenêtre → `meta.outputs` contient son chemin absolu, le reste de `meta.json` est identique à l'octet ; un fichier daté hors fenêtre n'est pas retenu ; une seconde exécution refuse (`déjà des pièces`). Le CLI passe l'id par `--` possible, comme les autres sous-commandes.
- [ ] **Étape 2 : lancer** `node --test test/pieces-rattraper.test.ts`. Attendu : échec.
- [ ] **Étape 3 : implémenter** `rattraperPieces` (un seul `updateMeta(id, { outputs })`, sous le verrou que ce module utilise déjà) et la sous-commande `pieces rattraper [--] <id>` avec son texte d'aide.
- [ ] **Étape 4 : lancer** `node --test test/pieces-rattraper.test.ts test/cli.test.ts`. Attendu : passent.
- [ ] **Étape 5 : commit** `feat(#250): izy-os pieces rattraper`.

### Tâche 4 : les pièces des ancêtres, côté serveur

**Fichiers :**
- Créer : `src/server/run-outputs.ts`
- Modifier : `src/server/view.ts` (`runDetail`, type `RunDetail`, ~653-680), `src/server/app.ts` (calcul des états d'un run et de ses ancêtres), `web/src/api.ts` (types miroirs)
- Test : `test/run-outputs-inherited.test.ts` (nouveau)

**Interfaces :**
- Produit : `ancestorsOf(index: Pick<RunIndex, 'get'>, entry: IndexedRun): IndexedRun[]` (parent d'abord, puis grand-parent… jusqu'à la racine ; au plus `MAX_CHAIN_STEPS`, arrêt sur boucle ou run absent de l'index).
- Produit : `RunDetail.ancestorOutputs: AncestorOutputs[]` avec `AncestorOutputs = { runId: string; actionId: string; createdAt: string; outputs: RunOutput[] }` (`RunOutput` inchangé : `{ n, name, state }`, `n` = position **dans le run d'origine**). Seuls les ancêtres qui ont au moins une pièce apparaissent. Pièces dédoublonnées par chemin normalisé et minuscule : les propres pièces du run priment, puis l'ancêtre le plus proche. Plafond total 50 pièces, 10 ancêtres.
- Les gestes ouvrir / afficher / aperçu des pièces héritées adressent `(runId de l'ancêtre, n)` : aucune route nouvelle.

- [ ] **Étape 1 : écrire les tests qui échouent.** Lignée racine → A → B → C (index factice) : `C` sans pièce propre rend les groupes `B`, `A`, `racine` dans cet ordre, seuls ceux qui ont des pièces ; un fichier présent dans `racine` et `A` n'apparaît que sous `A` ; une pièce propre de `C` identique à celle de `A` n'apparaît que dans `outputs` ; états `ok`/`absent`/`outside` calculés pour **l'action de chaque ancêtre** (une racine retirée du registre pour l'ancêtre → `outside`, cas Revue 3) ; boucle `A.parentRunId = C` ne bloque pas (cas Revue 4) ; aucun chemin absolu dans le JSON (`JSON.stringify(detail)` ne contient pas la lettre de lecteur de la fixture) ; un run sans parent a `ancestorOutputs: []` et le reste du détail est identique à l'octet.
- [ ] **Étape 2 : lancer** `node --test test/run-outputs-inherited.test.ts`. Attendu : échec.
- [ ] **Étape 3 : implémenter** `ancestorsOf` et `inheritedOutputsOf(entry, ctx)` dans `run-outputs.ts`, appelés par la route du détail d'un run ; réutiliser `outputStatesOf` (extraire sa logique en fonction pure prenant `(entry, view, documentsFs)` si elle est enfermée dans la fermeture d'`app.ts`).
- [ ] **Étape 4 : lancer** `node --test test/run-outputs-inherited.test.ts test/run-detail*.test.ts`. Attendu : passent.
- [ ] **Étape 5 : commit** `feat(#250): les suites montrent les pièces de leurs ancêtres (serveur)`.

### Tâche 5 : l'encart groupé, sur la page du run et dans « À décider »

**Fichiers :**
- Modifier : `web/src/components/OutputRow.tsx` (`RunOutputs`), `web/src/components/RunDetailView.tsx:136`, `web/src/components/LivePanel.tsx:175`, `web/src/components/DecideItem.tsx` (zone de détail, ~337-395), `web/src/documentModel.ts` si un modèle pur aide au regroupement, `web/src/documents.css`
- Test : `test/run-outputs-model.test.ts` (nouveau, modèle pur) ; compléter `test/decide-view.test.ts` ou le test de rendu qui couvre `DecideItem`

**Interfaces :**
- Consomme : `RunDetail.outputs`, `RunDetail.ancestorOutputs` (tâche 4), `openOutput(runId, n)` et `revealOutput(runId, n)` de `web/src/api.ts`.
- Produit : `outputGroupsOf(run: RunDetail): { runId: string; label: string; own: boolean; outputs: RunOutput[] }[]` (le groupe du run d'abord, `own: true` ; puis un groupe par ancêtre, `label` = libellé de l'action et date, via les helpers de format existants). `RunOutputs` affiche la section dès qu'il y a au moins une pièce propre **ou héritée** ; les gestes d'une ligne héritée utilisent le `runId` de son groupe ; l'aperçu (`DocumentPreview`) idem ; chaque groupe hérité porte un lien vers son run.

- [ ] **Étape 1 : écrire les tests qui échouent.** `outputGroupsOf` : run avec pièces propres et un ancêtre → deux groupes dans l'ordre ; run sans pièce propre et un ancêtre avec pièces → un seul groupe, le run affiche tout de même la section (la condition `run.outputs.length > 0` des deux vues est remplacée par `outputGroupsOf(run).length > 0`) ; aucun groupe vide. Rendu : l'item « À décider » de kind `brouillon`, `revision` et `recette` rend la section « Fichiers produits » sous le CR quand le détail a des pièces, et rien sinon ; cliquer le geste « Ouvrir » d'une pièce héritée appelle `openOutput` avec le `runId` de l'ancêtre.
- [ ] **Étape 2 : lancer** les deux tests. Attendu : échec.
- [ ] **Étape 3 : implémenter** `outputGroupsOf` et adapter `RunOutputs` (état `busy`, aperçu et note par couple `(runId, n)` et non plus par `n` seul ; id de bouton `run-file-<runId>-<n>` pour le retour de focus). Réutiliser `OutputRow` sans changement. Dans `DecideItem`, rendre `RunOutputs` sous le CR avec les mêmes gestes ; sélecteurs CSS sous `.docs` déjà fournis par `documents.css`.
- [ ] **Étape 4 : lancer** les tests, puis `npm run typecheck`. Attendu : passent. Vérifier à l'écran (serveur isolé de vérification ; volet du navigateur visible, cf. mémoire sur rAF) : page d'un run avec suites, item « À décider », ligne grisée d'un fichier supprimé.
- [ ] **Étape 5 : commit** `feat(#250): encart des pièces groupé, présent dans « À décider »`.

### Tâche 6 : ADR-0070, guide, CHANGELOG, fournisseur, preuve (PR 1)

**Fichiers :**
- Créer : `docs/adr/0070-pieces-produites-hors-cwd-et-heritees.md`
- Modifier : `docs/guide/13-suivre-un-sujet/16-les-fichiers-produits-d-un-run.md`, `docs/guide/14-declarer-une-action/` (la page qui décrit `outputs` : y ajouter la forme `{{poste.nom}}/glob` et le « dossier absent = aucune pièce »), `docs/guide/16-ou-sont-les-fichiers.md` si elle cite `outputs`, `docs/guide/07-decider-tout-ce-qui-attend-mon-geste.md` (pièces dans l'item), `docs/adr/0033-…` et `docs/adr/0065-…` (ligne « complétée par ADR-0070 »), `CLAUDE.md` (invariant : écrivains de `meta.outputs`), `CHANGELOG.md`
- Fournisseur (hors dépôt) : `C:\Users\Arnaud\.izy-os\fournisseurs\brief-matinal\actions.yaml`

- [ ] **Étape 1 : écrire l'ADR-0070** (contexte, décision, conséquences) : la forme du glob, `outputRoots`, `rootsOf`, l'héritage par ancêtres et ses plafonds, le rattrapage et sa fenêtre, les limites acceptées (runs simultanés sur un dossier partagé ; valeur de poste changée → `outside`). Statut Acceptée, date du jour de la PR.
- [ ] **Étape 2 : guide et CHANGELOG.** Entrée `## AAAA-MM-JJ (#n)` : « Ajouts » (pièces hors `cwd`, pièces héritées par les suites, encart dans « À décider », `izy-os pieces rattraper`) ; « Migration » : 1. optionnelle, un fournisseur qui écrit hors de son `cwd` déclare `outputs: ['{{poste.nom}}/*.ext']` ; 2. pour rattraper un run ancien : `izy-os pieces rattraper <id>`. Le test `test/changelog.test.ts` valide le format.
- [ ] **Étape 3 : manifeste du fournisseur.** Dans `preparer-reunion`, remplacer `outputs: []` par `outputs: ['{{poste.sorties}}/*.pptx']` et corriger le commentaire (le `.pptx` est maintenant lié ; la ligne `Support :` du CR reste). Vérifier que le registre charge (`npm run` ou `izy-os` de diagnostic habituel) sans erreur de `poste.brief-matinal.sorties`.
- [ ] **Étape 4 : preuve réelle.** `izy-os pieces rattraper <id du run …155136>` ; ouvrir la page du run, l'item « À décider » et l'agenda du 14 décembre : l'encart liste le `.pptx`, « Ouvrir » lance PowerPoint, « Afficher dans l'explorateur » sélectionne le fichier. Relancer ensuite une vraie préparation et vérifier qu'une suite (révision) voit le `.pptx` de son parent.
- [ ] **Étape 5 : `npm run ci`** (suite complète lancée seule, veille bloquée). Attendu : vert. Puis commit `feat(#250): pièces produites hors cwd et héritées (ADR-0070)`, push, PR « PR 1 », `set_monitor auto_fix`.

---

# PR 2 — agenda : réunion ↔ run exact, icône, liste dépliable

### Tâche 7 : échéance au jour + heure

**Fichiers :**
- Modifier : `src/server/decide.ts:122-135` (`echeanceOf` et nouvel export), `src/registry/load.ts:971-978` (commentaire et contrôle), `src/server/agenda.ts` (`prepOf`, `MeetingPrep`), `web/src/components/TodayView.tsx` (valeur envoyée par « Préparer »)
- Test : `test/echeance-time.test.ts` (nouveau) ; compléter `test/agenda.test.ts` et `test/decide-echeance.test.ts`

**Interfaces :**
- Produit : `echeanceTimeOf(action, params): string | null` (`HHMM` quand la valeur du paramètre d'échéance est `AAAA-MM-JJ_HHMM` avec date et heure réelles, `null` sinon) ; `echeanceOf` accepte aussi la forme `AAAA-MM-JJ_HHMM` et rend **le jour seul** (les consommateurs de `decide.ts` — tri, bandes, `DecideItem.echeance` — restent inchangés).
- Produit : `MeetingPrep.value: string` : la valeur que « Préparer » envoie dans le paramètre d'échéance : `AAAA-MM-JJ_HHMM` du début local de la réunion si le motif (`pattern`) du paramètre l'accepte, sinon le jour. `prepOf` retient le run dont le jour vaut celui de la réunion **et** dont l'heure, quand l'échéance en porte une, vaut l'heure locale du début de la réunion ; une échéance au jour seul garde la règle actuelle.

- [ ] **Étape 1 : écrire les tests qui échouent.** `echeanceOf` : `2026-12-14_1000` → `2026-12-14` ; `2026-12-14_2561`, `2026-12-14_10`, `2026-02-30_1000` → `null` ; `2026-12-14` inchangé. `echeanceTimeOf` : `1000` / `null`. Agenda : deux réunions le 14 (10:00 et 15:00), deux runs (`quand` = `2026-12-14_1000`, `…_1500`) → chaque ligne a son support (cas Revue 5) ; une échéance au jour seul garde le comportement actuel ; `MeetingPrep.value` vaut `2026-12-14_1000` avec un `pattern` qui l'accepte, `2026-12-14` sinon ; « Préparer » envoie `value`.
- [ ] **Étape 2 : lancer** `node --test test/echeance-time.test.ts test/agenda.test.ts test/decide-echeance.test.ts`. Attendu : échec.
- [ ] **Étape 3 : implémenter** ; le commentaire de `load.ts` dit que la valeur est un jour ou un jour + heure.
- [ ] **Étape 4 : lancer** les mêmes tests plus `node --test test/decide*.test.ts`. Attendu : passent.
- [ ] **Étape 5 : commit** `feat(#250): échéance au jour et à l'heure pour relier réunion et run`.

### Tâche 8 : le support de l'agenda suit les ancêtres

**Fichiers :**
- Modifier : `src/server/agenda.ts` (`Support`, `supportOutput`, `supportOf`), `web/src/api.ts`
- Test : `test/agenda.test.ts`

**Interfaces :**
- Consomme : `ancestorsOf` (tâche 4).
- Produit : `Support` en état `ready` porte `output: { runId: string; n: number; name: string } | null` (le `runId` est celui du run qui **possède** le fichier : le dernier run de la réunion ou son plus proche ancêtre qui a une pièce ouvrable) ; premier `.pptx`, sinon première pièce ouvrable, jamais un `.html` (règle actuelle de `supportOutput`). Le champ `pending` ne change pas.

- [ ] **Étape 1 : écrire les tests qui échouent.** Le dernier run est une suite sans pièce propre, son parent a un `.pptx` → `output.runId` vaut le parent, `n` sa position ; le dernier run a une pièce propre → `output.runId` vaut ce run ; un brouillon en attente (`pending: true`) porte tout de même `output` ; aucune pièce dans la lignée → `output: null`.
- [ ] **Étape 2 : lancer** `node --test test/agenda.test.ts`. Attendu : échec.
- [ ] **Étape 3 : implémenter** ; `supportOutput(outputs)` devient `supportOutput(entry, index)` qui remonte la lignée.
- [ ] **Étape 4 : lancer** `node --test test/agenda.test.ts test/today*.test.ts`. Attendu : passent.
- [ ] **Étape 5 : commit** `feat(#250): le support d'une réunion suit la lignée du run`.

### Tâche 9 : icône compacte et liste dépliable dans l'agenda

**Fichiers :**
- Modifier : `web/src/components/TodayView.tsx` (ligne de réunion ~543 et ligne de support ~352-380), `web/src/today.css` (ou la feuille de l'écran), `web/src/documentModel.ts` si besoin
- Test : `test/today-view*.test.ts` (compléter le test de rendu existant de la route horaire)

**Interfaces :**
- Consomme : `Support.output` (tâche 8), `openOutput`, `RunOutputs` et `useRun` (le détail du run, chargé à l'ouverture du dépliant).
- Produit : sur la ligne d'une réunion dont `prep.support.state === 'ready'` et `output !== null` : un bouton-icône `PPT` (ou `DOC`, selon l'extension, comme `TdSlot` aujourd'hui) à côté du titre, `aria-label` « Ouvrir <nom> dans l'application associée » (le nom de l'application dépend du poste : pas de « PowerPoint » en dur), qui appelle `openOutput(output.runId, output.n)` ; même quand `support.pending` est vrai. Un dépliant « Pièces » charge le détail de `support.runId` **à son ouverture seulement** et rend `RunOutputs` (pièces du run et de ses ancêtres, deux gestes). La ligne de support actuelle garde l'état (en cours, prêt, échoué) et ses liens.

- [ ] **Étape 1 : écrire les tests qui échouent.** Réunion `ready` avec `output` : le bouton-icône est présent, cliquer appelle `openOutput` avec `output.runId` et `output.n` ; même cas avec `pending: true` ; `ready` sans `output` : pas d'icône ; `running`, `failed` et `waiting` : pas d'icône ; le dépliant n'appelle `GET /api/runs/:id` qu'au premier dépliage ; erreur d'ouverture (503, 404) : message sur l'écran, jamais de chemin.
- [ ] **Étape 2 : lancer** le test. Attendu : échec.
- [ ] **Étape 3 : implémenter**, en réutilisant `Slot`, `StatusGlyph` et le style de `td-support` ; direction visuelle via `/impeccable:impeccable` si la forme de l'icône est à reprendre.
- [ ] **Étape 4 : lancer** les tests et `npm run typecheck`. Vérifier à l'écran à trois largeurs, avec un support prêt en brouillon, un support en cours et un fichier supprimé.
- [ ] **Étape 5 : commit** `feat(#250): icône du support et liste des pièces dans l'agenda`.

### Tâche 10 : ADR-0071, guide, CHANGELOG, fournisseur, preuve (PR 2)

**Fichiers :**
- Créer : `docs/adr/0071-echeance-au-jour-et-a-l-heure-et-support-d-agenda.md`
- Modifier : `docs/guide/03-le-tour-des-ecrans/` (la page d'« Aujourd'hui »), `docs/guide/14-declarer-une-action/` (page de `echeance`), `docs/adr/0054-…` et `docs/adr/0055-…` (ligne « complétée par ADR-0071 »), `CHANGELOG.md`
- Fournisseur (hors dépôt) : `actions.yaml`, `consignes/preparer-reunion.md`, `consignes/sonde-reunions.md`, `README.md`

- [ ] **Étape 1 : écrire l'ADR-0071** : forme `AAAA-MM-JJ_HHMM` de l'échéance, `echeanceOf` rend le jour, `echeanceTimeOf`, `MeetingPrep.value`, `Support.output.runId`, héritage par la lignée, icône et dépliant.
- [ ] **Étape 2 : guide et CHANGELOG.** « Ajouts » : icône du support dans l'agenda, liste dépliable ; « Changements » : deux réunions le même jour ne partagent plus leur support quand l'action déclare une échéance jour + heure ; « Migration » : un fournisseur qui prépare des réunions déclare `echeance: <param>` sur un paramètre qui reçoit `AAAA-MM-JJ_HHMM`.
- [ ] **Étape 3 : fournisseur.** Dans `preparer-reunion` : `echeance: quand` ; le motif de `quand` accepte déjà `AAAA-MM-JJ_HHMM` ; `date` devient facultatif (la consigne en tire le jour des dix premiers caractères de `quand` quand il est vide) ; la sonde n'a plus à le passer. Les runs anciens dont les paramètres portent `quand` gardent leur échéance ; ceux qui n'ont que `date` la perdent (acceptable : ils ont déjà leur item).
- [ ] **Étape 4 : preuve réelle.** Deux réunions le même jour avec deux préparations : chaque ligne ouvre son `.pptx` ; « Préparer » sur une réunion sans support envoie la valeur jour + heure ; l'icône est visible alors que l'item est encore en brouillon.
- [ ] **Étape 5 : `npm run ci`**, commit `feat(#250): agenda, réunion reliée à son run, icône et pièces (ADR-0071)`, push, PR « PR 2 », `set_monitor auto_fix`, commentaire de bilan et statut « Done » sur #250.

---

## Auto-revue

- **Couverture :** encart des pièces et ouverture / explorateur (tâches 2, 5), hors `cwd` (1, 2), run avec suites (4, 5), « À décider » (5), fiche de l'agenda (9), icône même en brouillon (8, 9), lien réunion ↔ run (7), fichier disparu (2, 5), hors Windows (inchangé, noté dans l'ADR-0070), rattrapage (3), ADR / guide / CHANGELOG (6, 10).
- **Cohérence des noms :** `outputRoots`, `rootsOf`, `ancestorsOf`, `ancestorOutputs`, `outputGroupsOf`, `echeanceTimeOf`, `MeetingPrep.value`, `Support.output.runId` sont définis dans la tâche qui les produit et cités à l'identique ensuite.
- **Points que la tâche 1 doit trancher en lisant le code :** le mécanisme exact de substitution de `station-values.ts` (cinquième mode) ; si `Action.outputRoots` doit passer par `snapshot.ts` (instantané du registre dans `meta.json`, relu et revalidé : il ne doit pas fournir de racine, la garde lit le registre courant).
