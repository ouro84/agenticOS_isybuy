# #40 Vue par sujet : documents produits, prochaines étapes, jalons — plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requis : superpowers:subagent-driven-development. Cases `- [ ]` pour le suivi.

**But :** la page d'un sujet gagne un panneau « Documents » (liens de `sujet.yaml` et fichiers produits par les runs, rangés par étape, aperçu Markdown en panneau latéral, ouverture et sélection dans l'explorateur) et la liste des sujets gagne recherche, panneau « Filtres » et filtre « à reprendre », état dans l'URL.

**Architecture :** deux fonctions pures côté serveur (`src/subjects/documents.ts`, `src/subjects/resume.ts`) calculent liste groupée, étape courante et « à reprendre » ; un fichier produit n'est jamais désigné par un chemin client mais par un id de run et une position dans `meta.outputs`, revalidé contre le registre par `resolveRunOutput` (`src/server/open.ts`). Le web ne calcule que l'affichage et le filtrage de la liste ; l'aperçu rend le Markdown sans HTML brut, sans image, sans lien relatif.

**Stack :** Node 24 + TypeScript (types retirés nativement), Hono, React + Vite + Motion. Tests `node --test`.

**Spec :** `docs/adr/0033-documents-d-un-sujet.md` (fait foi : règles, formes de données, routes, codes ; § « Contrat d'implémentation » = signatures), décisions D75 à D78, D90 à D97, D113 à D117 dans #40. Maquettes validées (variante A du sujet, variante B de la liste), hors dépôt : `C:\Users\Arnaud\AppData\Local\Temp\claude\e16094d5601e1997\7ebea2a1-f4a6-4880-87d0-7dc3cac705fe\scratchpad\maquettes-40\` (`sujet-a.html`, `liste-b.html`, `NOTES.md`, `src\maquette.css`, `src\maquette.js`). Les lots d'écran reprennent leur balisage et leurs classes (`docs`, `docs-group`, `doc`, `doc__*`, `preview`, `zone-head`, `history-search`, `seg`, `btn--toggle`, `history-count`, `state`).

## Contraintes globales

- M5 en observation jusqu'au 30 novembre : `run`, `continue`, le worker, le runner (`claude.ts`, `script.ts`, `prepare.ts`, `outputs.ts`, `collectOutputs`), les permissions, `POST /api/runs`, le launcher et ses commandes, le format de `meta.json`, de `sujet.yaml` et d'`etapes.json` ne changent pas. Empreintes `test/fixtures/m5/` inchangées ; aucun test de non-régression de M5 touché. `GET /api/runs/:id/outputs/:n` ne change pas.
- Aucun identifiant renommé (`resolveOpenable`, `OPENABLE_EXTENSIONS`, `openWithDefaultApp`, `MAX_SUBJECT_RUNS`, types d'ADR-0032 compris). Rien en dur (ADR-0026). Serveur sur 127.0.0.1.
- Le serveur n'écrit rien dans `sujets/` ni ailleurs pour les documents (lecture seule ; ouverture et sélection par scripts détachés). Interdit : dossier `pj`, route d'écriture ou de dépôt, champ `contexte_sujet`, commande `sujet attach` (#76).
- Rien de non fiable en ligne de commande ni en réponse (ADR-0015) : le chemin vient d'un `meta.json` relu, revalidé sous le `cwd` de l'action du **registre** ; aucune réponse n'expose un chemin absolu ni ne cite un chemin dans un message d'erreur ; chemins dans `AGENTICOS_OPEN_PATH` et `AGENTICOS_REVEAL_PATH`, jamais en argument. Scripts `.ps1` en ASCII, fins de motif en `\z`.
- Textes en français, interface à l'infinitif et à l'impersonnel ; identifiants en anglais. Direction visuelle : `DESIGN.md`, interdits de `PRODUCT.md` (aucune animation d'opacité en boucle, aucun statut porté par la seule couleur). Cibles de 44 px au tactile.
- **Un implémenteur ne commite pas et ne lance que les tests de ses fichiers** (`node --test test/<fichier>.test.ts`, jamais la suite entière ; `npm run typecheck` permis). Le chef commite par lot : `git add` fichier par fichier, message en français avec `#40` écrit dans un fichier `.txt` puis `git commit -F` (accents). Deux sous-agents n'écrivent jamais le même fichier : la propriété ci-dessous fait foi.
- Un test de nœud ne charge pas de `.tsx` : toute logique d'écran testable vit dans un `.ts` pur de `web/src/` (`subjectFilters.ts`, `documentModel.ts`, `documentMarkdown.ts`).
- Modèles : haiku (recherche, docs simples, re-revue), sonnet (implémentation avec ses tests, écrans, correctifs), opus (revue finale et revue de sécurité indépendante, lecture seule).

## Écarts avec l'ADR-0033 et l'issue (signalés, l'ADR l'emporte sauf mention)

1. **Place des liens (D113 contre ordre des groupes).** L'ADR range `liens` en premier dans `groups` ; D113 et la maquette A les montrent **en fin de panneau**. Retenu : le serveur garde l'ordre de l'ADR (contrat testé) ; `SubjectDocuments.tsx` rend le groupe `kind: 'liens'` en dernier. Le chef ajoute cette phrase à l'ADR (lot D).
2. **Propriété des docs.** Le contrat d'implémentation de l'ADR range guide et PRD dans le lot B ; ce plan les sort en lot D (haiku, après B) pour qu'un seul agent écrive chaque fichier.
3. **Tests ajoutés.** `test/document-model.test.ts` et `test/document-markdown.test.ts` s'ajoutent aux tests attendus de l'ADR (un `.tsx` ne se charge pas sous `node --test`) ; additif, aucun test de l'ADR retiré.
4. **Motifs de refus.** `OpenRefusal` garde `'missing'` ; `resolveRunOutput` le traduit en `'absent'` (`DocumentRefusal`). Le type existant ne change pas.
5. **D76 contre D94.** D76 cite « CR non lus » et « étape principale en attente » ; D94 puis l'ADR les excluent de « à reprendre ». L'ADR fait foi.
6. **Roadmap.** `docs/roadmap.md` (M7 : #40 livrée) est ajoutée au lot D : une ligne, à rebaser sur `main` après #82.

## Ordre de fusion et fichiers partagés avec #82 et #79

Ordre : **#82, puis #40, puis #79**.

- **#40 possède en premier** : `web/src/api.ts`, `src/server/app.ts`, `web/src/routes.ts`. #79 ne touche `api.ts`, `app.ts` ni `CommandPalette.tsx` qu'après la fusion de #40 sur `main`.
- **#82 possède** `CommandPalette.tsx`, `palette.ts`, `prefs.ts`, `persona.yaml`, `Header.tsx`, `InboxView.tsx`, `IzyFigure.tsx`, `tokens.css` (ajouts), `styles.css` (`.topbar__inner`). #40 n'y touche pas : la palette ne change pas (D77), les surcharges tactiles de `.seg` et `btn--toggle` vont dans les feuilles de #40 (`documents.css`, `subject-filters.css`), jamais dans `styles.css` ni `history.css`.
- **Docs partagées** : `docs/guide-utilisateur.md` et `docs/PRD.md` : #40 n'écrit que dans la sous-section Sujets (guide) et la section Sujets du PRD (exigences suivantes, concept « document d'un sujet »).
- Avant chaque lot, le chef lance `git fetch`. Si #82 est déjà sur `main`, il fusionne `origin/main` avant le lot B1 (`api.ts`, `routes.ts`) ; sinon la fusion se fait en fin de lot G.
- Aucun fichier n'est commun aux lots A et B ; B1 est le seul écrivain de `api.ts` et A3 le seul de `app.ts`.

## Points de revue (à épingler par un test du lot indiqué)

1. Traversée, jonction ou lien symbolique qui sort du `cwd` réel, UNC, appareil (`\\?\`, `\\.\`), flux alterné, `meta.outputs` modifié à la main : refusé avant tout accès disque, sans chemin dans la réponse → lots A1, A3.
2. `cwd` lu au registre, jamais au `meta.json` ; action retirée → `action-absente`, `cwd` changé → `outside` ; la ligne reste, grisée → lots A1, A2.
3. Entrées de `meta.outputs` invalides (relatif, contrôle, plus de 1 000 caractères, non texte) ignorées avec un avertissement sans chemin ; nom d'affichage nettoyé et borné à 200 → lot A2.
4. Aperçu : 1 Mo + 1 octet, fichier qui grossit entre `stat` et lecture, UTF-8 invalide, NUL, BOM → lot A3 ; Markdown sans HTML brut, image jamais chargée, lien relatif en texte, `javascript:` neutralisé → lots B1, F.
5. « À reprendre » : rejeu plus récent même en cours, marque plus récente, sujet clos, origine verrouillée, `A_VALIDER` refusé, plafond de 20, sans le plafond de 200 runs → lot A2 ; valeurs d'URL hors forme ignorées, recherche sans accents → lot B1.
6. Sonde qui échoue, sujet sans run, parcours inconnu, 201 runs et 301 têtes : `GET /api/subjects/:id` répond 200, `partial` et `truncated` posés → lots A2, A3.

---

## Lot A1 — Garde d'accès et ouvreurs (sonnet) · aucune dépendance

**Fichiers possédés :** Modifier `src/server/open.ts`, `scripts/Open-File.ps1` (expression d'extensions seulement), Créer `scripts/Show-InExplorer.ps1` ; tests Modifier `test/open.test.ts`, Créer `test/show-in-explorer.test.ts`.

**Consomme :** `resolveOpenable`, `OpenFs`, `OpenRefusal`, `FileOpener`, `openWithDefaultApp` existants ; type `Action` du registre.
**Produit** (signatures de l'ADR § « Fonctions pures et serveur », à l'identique) : `resolveUnderRoots(raw, roots, fs?, maxLength?)` (cœur extrait de `resolveOpenable`, sans retrait de l'ancre `#`) ; `resolveOpenable` inchangé de comportement (retire l'ancre, 500 caractères, appelle `resolveUnderRoots`) ; `resolveRunOutput(meta, n, action, fs?)` (`n` au motif `^\d{1,3}$`, racines `[action.cwd]` seulement, 1 000 caractères, `'missing'` traduit en `'absent'`, `folder` relatif au `cwd` réel ou `null`) ; `PREVIEW_EXTENSIONS`, `MAX_PREVIEW_BYTES = 1_048_576` ; `revealInExplorer: FileOpener` (détaché, sans fenêtre, `AGENTICOS_REVEAL_PATH`) ; `OPENABLE_EXTENSIONS` gagne `.docx .xlsx .pptx .png .jpg .jpeg`. `Show-InExplorer.ps1` : ASCII, revalidation comme `Open-File.ps1`, `explorer.exe /select,"<chemin>"`, codes 0, 2, 3, 4.

**Tests à écrire avant le code**
- `test/open.test.ts` (étendu) : `resolveUnderRoots` avec `#` dans le nom et avec un chemin absolu ; cas existants de `resolveOpenable` verts sans modification ; UNC et appareil refusés **sans appel à `fs`** ; `.docx .xlsx .pptx .png .jpg .jpeg` admises, `.docm .xlsm .pptm .svg .htm .hta .lnk .url .js .ps1 .bat .cmd .exe` refusées ; `resolveRunOutput` : `n` hors forme ou hors bornes → `unknown`, action absente ou `cwd` vide → `action-absente`, `cwd` du registre et non celui du `meta.json`, jonction qui sort du `cwd` → `outside`, fichier absent → `absent`, répertoire → `not-file` ; les extensions de `Open-File.ps1` et de `Show-InExplorer.ps1` (lues dans les scripts) sont identiques à `OPENABLE_EXTENSIONS`.
- `test/show-in-explorer.test.ts` (Windows seulement) : codes 2 et 3 sur variable absente, chemin relatif, UNC, extension refusée, flux alterné, fichier absent. Le cas qui ouvre l'explorateur n'est pas lancé.

- [ ] Tests rouges → code → verts : `node --test test/open.test.ts test/show-in-explorer.test.ts`, puis `npm run typecheck` → chef commite `feat(serveur): garde des fichiers produits, extensions élargies, Show-InExplorer (#40)`.

**Sortie :** tests verts, `test/open.test.ts` d'avant intact, scripts en ASCII sans BOM, aucun autre fichier touché.

## Lot A2 — Calcul pur des documents et de « à reprendre » (sonnet) · aucune dépendance ; en parallèle de A1

**Fichiers possédés :** Créer `src/subjects/documents.ts`, `src/subjects/resume.ts` ; tests Créer `test/subject-documents.test.ts`, `test/subject-resume.test.ts`.

**Consomme :** types `Timeline`, `StepState`, `SubjectStatus`, `RunStatus`, `SubjectDocument` (store), `InboxFlags` existants.
**Produit :** exactement l'ADR § « Types d'API » et § « Fonctions pures et serveur » : `subjectDocuments(input: DocumentsInput): SubjectDocuments` (et les types `DocumentSource`, `DocumentRefusal`, `DocumentAccess`, `DocumentVersion`, `LinkDocument`, `RunDocument`, `SubjectDocumentEntry`, `DocumentGroup`, `SubjectDocuments`, constantes `MAX_DOCUMENT_RUNS`, `MAX_SUBJECT_DOCUMENTS`, `MAX_OUTPUT_PATH`, `MAX_DOCUMENT_NAME`) ; `subjectResume(input: ResumeInput): ResumeItem[]`, `currentStepOf(timeline: Timeline | null): CurrentStep | null`, `MAX_RESUME_ITEMS = 20`, types `CurrentStep`, `ResumeReason`, `ResumeItem`, `ResumeRun`, `ResumeFlags`, `ResumeInput`. Aucun accès disque : la sonde est une entrée.

**Tests à écrire avant le code** (cas de l'ADR § « Tests attendus », un `it` par ligne)
- `test/subject-documents.test.ts` : groupes `liens`, `etape` (ordre de la frise) et `hors-parcours`, groupe vide omis ; versions repliées sur chemins de casse différente, tête au `createdAt` le plus récent (ordre d'entrée à égalité) ; chemin cité deux fois par un run compté une fois ; entrées invalides ignorées avec avertissement **sans le chemin** ; action portée par deux étapes → première étape ; sujet sans frise → tout en `hors-parcours` ; 201 runs → `partial`, `runsScanned` 200 ; 301 têtes → `truncated`, sonde appelée 300 fois exactement ; sonde `absent` gardée ; `undeclared` ; nom à caractères de contrôle nettoyé et borné à 200 ; `liens` dans l'ordre du fichier (id `lien:<position>`).
- `test/subject-resume.test.ts` : chaque motif (`questions`, `propositions`, `revision`, `echec`) ; origine verrouillée exclue ; `A_VALIDER` refusé, `A_REPONDRE` classé, `ARRETE`, `INCONNU` exclus ; rejeu plus récent même en cours efface l'échec ; marque plus récente efface l'échec ; sujet clos → vide ; sujet sans run → vide ; parcours inconnu sans exclusion par marque, `stepId` nul ; plafond de 20, plus récents d'abord, tous les runs rattachés lus (pas de plafond de 200) ; `currentStepOf` dans ses cinq cas (`principal`, `en-cours`, `repere`, pas de frise, rien).

- [ ] Tests rouges → code → verts : `node --test test/subject-documents.test.ts test/subject-resume.test.ts`, puis `npm run typecheck` → chef commite `feat(sujets): calcul des documents d'un sujet et de « à reprendre » (#40)`.

**Sortie :** tests verts, fichiers purs (aucun import de `node:fs`), aucune écriture ailleurs.

## Lot A3 — Routes et branchement du serveur (sonnet) · après A1 et A2

**Fichiers possédés :** Modifier `src/server/app.ts` (routes `/api/subjects*` et trois routes nouvelles ; **seul écrivain de `app.ts` dans #40, premier avant #79**), `src/server/serve.ts` (option `revealFile`, défaut `revealInExplorer`), `src/server/subjects.ts` (seulement si l'instantané doit exposer les runs rattachés, lecture seule) ; tests Créer `test/subject-documents-route.test.ts`, Modifier `test/subjects-server.test.ts`.

**Consomme :** `resolveRunOutput`, `PREVIEW_EXTENSIONS`, `MAX_PREVIEW_BYTES`, `revealInExplorer` (A1) ; `subjectDocuments`, `subjectResume`, `currentStepOf` (A2) ; `inboxFlagsOf` une fois par requête.
**Produit :** `GET /api/subjects/:id` gagne `documents` ; `GET /api/subjects` gagne `currentStep` et `toResume` par item ; `GET /api/runs/:id/outputs/:n/preview`, `POST /api/runs/:id/outputs/:n/open`, `POST /api/runs/:id/outputs/:n/reveal` avec les contrôles communs dans l'ordre et les codes de l'ADR § « API » ; `AppOptions.revealFile?: FileOpener` (sans elle, `reveal` répond 503). Aperçu : `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, décodage UTF-8 strict, BOM retiré, NUL → 415 `not-text`. Une sonde qui échoue ne fait jamais échouer la route.

**Tests à écrire avant le code**
- `test/subject-documents-route.test.ts` : aperçu 200 (`.md` avec BOM, `.json`) ; 413 à 1 Mo + 1 octet, y compris un fichier qui grossit entre `stat` et lecture ; 415 `no-preview`, 415 `not-text` (UTF-8 invalide, NUL) ; 404 `n` hors bornes, run inconnu, id `legacy:`, fichier supprimé ; 403 `meta.outputs` hors du `cwd` du registre, sans chemin dans le corps ; `open` et `reveal` 202 avec de fausses fonctions qui reçoivent le chemin réel ; 403 sans `X-AgenticOS` ; 503 sans fonction ; `GET /api/runs/:id/outputs/:n` inchangé.
- `test/subjects-server.test.ts` (étendu) : `documents` dans le détail ; `currentStep` et `toResume` dans la liste ; détail d'un sujet sans run ; détail d'un sujet à parcours inconnu ; sonde qui lève → 200. Suites existantes vertes sans modification de leurs attentes : `timeline.test.ts`, `home-subjects.test.ts`, `subject-mark-route.test.ts`, `outputs.test.ts`, `run-subject.test.ts`.

- [ ] Tests rouges → code → verts : `node --test test/subject-documents-route.test.ts test/subjects-server.test.ts test/outputs.test.ts test/run-subject.test.ts`, puis `npm run typecheck` → chef commite `feat(serveur): documents d'un sujet, aperçu, ouverture et explorateur, filtres de la liste (#40)`.

**Sortie :** tests verts ; `git diff main -- src/runs src/server/launcher.ts src/cli.ts test/fixtures/m5` vide.

## Lot B1 — Types web, filtres, rendu Markdown, modèle d'affichage (sonnet) · aucune dépendance (types figés par l'ADR) ; en parallèle de A

**Fichiers possédés :** `web/src/api.ts` (types de l'ADR recopiés à l'identique + `fetchOutputPreview`, `openOutput`, `revealOutput` ; **premier écrivain avant #79**), `web/src/routes.ts` (helper de chemin avec recherche pour `/sujets`, seulement si utile), Créer `web/src/subjectFilters.ts`, `web/src/documentModel.ts`, `web/src/documentMarkdown.ts`, Modifier `web/src/components/Markdown.tsx` (prop `variant`, défaut `'report'` inchangé) ; tests Créer `test/subject-filters.test.ts`, `test/document-model.test.ts`, `test/document-markdown.test.ts`.

**Consomme :** types de l'ADR (A) ; `SubjectItem`, `SubjectDetail`, `Markdown.tsx` existants.
**Produit :** `SubjectFilters`, `EMPTY_SUBJECT_FILTERS`, `parseSubjectFilters`, `serializeSubjectFilters`, `applySubjectFilters`, `searchKey` (ADR) ; `documentModel.ts` : libellés purs (version repliée « n versions » + avertissement « le disque ne garde que la dernière », phrase `partial`, phrase `undeclared`, libellé de chaque `DocumentRefusal`, ordre d'affichage avec `liens` en dernier, `formatJsonPreview(text): string` qui réindente si `JSON.parse` réussit sinon rend le texte tel quel) ; `documentMarkdown.ts` : `documentUrlTransform(url)` (neutralise `javascript:` comme l'`urlTransform` par défaut), `isExternalHref(href): boolean`, `documentImageText(alt): string` (« [alt] ») ; `Markdown` : `variant: 'document'` = `skipHtml`, jamais `rehype-raw`, image rendue en texte alternatif entre crochets, lien non externe rendu en texte, lien externe `target="_blank" rel="noopener noreferrer"`.

**Tests à écrire avant le code**
- `test/subject-filters.test.ts` : ordre `statut`, `parcours`, `etape`, `q`, `reprendre`, paramètres vides absents ; valeurs hors forme ignorées et retirées à la réécriture, paramètre inconnu ignoré ; `q` rogné à 100 caractères ; recherche sans accents ni casse sur titre, id et clé Jira ; valeur bien formée mais inconnue gardée (liste vide) ; `statut`, `parcours`, `etape`, `reprendre` combinés ; `etape` permis sans `parcours`.
- `test/document-model.test.ts` : phrases `partial` (« documents des 200 runs les plus récents sur N ») et `undeclared` (« Refinement, Recette : ces actions ne déclarent aucun fichier produit ») ; libellés de refus ; ordre d'affichage `etape` puis `hors-parcours` puis `liens` ; `formatJsonPreview` (JSON valide réindenté, invalide inchangé, jamais évalué).
- `test/document-markdown.test.ts` : `documentUrlTransform('javascript:alert(1)')` vide ; `https://…` gardé ; `./autre.md` et `#ancre` non externes ; `documentImageText('schéma')` vaut `[schéma]` ; HTML brut non rendu (cas de `Markdown` couvert à l'écran au lot G).

- [ ] Tests rouges → code → verts : `node --test test/subject-filters.test.ts test/document-model.test.ts test/document-markdown.test.ts`, puis `npm run typecheck` → chef commite `feat(web): types d'API des documents, filtres des sujets et rendu Markdown de document (#40)`.

**Sortie :** tests verts ; `Markdown` sans `variant` rend exactement comme avant ; types d'`api.ts` identiques à l'ADR.

## Lot B2 — Panneau Documents et aperçu (sonnet) · après B1 ; en parallèle de B3 ; vérifié à l'écran après A3

**Fichiers possédés :** Créer `web/src/components/SubjectDocuments.tsx`, `web/src/components/DocumentPreview.tsx`, `web/src/documents.css` ; Modifier `web/src/components/SubjectView.tsx` (monter le panneau sous la frise, rien d'autre ; les plaques Notion et Jira du bandeau restent, D115).

**Consomme :** `SubjectDocuments`, `fetchOutputPreview`, `openOutput`, `revealOutput` (B1) ; `documentModel.ts`, `Markdown variant="document"` (B1).
**Produit :** panneau « Documents » **variante A** (D113) : un groupe par étape dans l'ordre de la frise, « Hors parcours », puis les liens de `sujet.yaml` en fin de panneau ; versions repliées (« 3 versions » + avertissement) ; liens externes ouverts en nouvel onglet ; ligne grisée avec sa raison pour un fichier absent ou refusé (boutons `aria-disabled`, raison liée, lien vers le run gardé) ; deux pictogrammes **à infobulle et nom accessible complet** « Ouvrir dans l'application » et « Afficher dans l'explorateur » (D116), 44 px au tactile ; nom cliquable = aperçu pour `.md .txt .json`, ouverture sinon ; ligne `partial`, `truncated`, `undeclared`, avertissements en pied ; état vide `p.state`. Aperçu **panneau latéral non modal** 680 px, plein écran sous 820 px, Échap ferme, focus rendu au nom ; `.md` rendu par `Markdown variant="document"`, `.txt` et `.json` en `<pre>` (nœud texte) ; erreurs 403, 404, 413, 415 écrites en phrase sans chemin. Source inconnue (`pj` de #76) : branche par défaut qui ne rend rien, sans erreur.

**Tests :** aucun composant ne se teste sous `node --test` ; la logique est couverte en B1. Vérification à l'écran au lot G.

- [ ] Code → `npm run typecheck` vert, `npm run build` passe → chef commite `feat(web): panneau Documents de la page d'un sujet et aperçu latéral (#40)`.

**Sortie :** aucun aperçu ne charge d'image ; aucune valeur de couleur en dur ; classes de la maquette reprises ; aucune règle `infinite`.

## Lot B3 — Liste des sujets : recherche, panneau Filtres, puces (sonnet) · après B1 ; en parallèle de B2

**Fichiers possédés :** Modifier `web/src/components/SubjectsView.tsx` ; Créer `web/src/components/SubjectFilters.tsx`, `web/src/subject-filters.css`.

**Consomme :** `SubjectFilters`, `parseSubjectFilters`, `serializeSubjectFilters`, `applySubjectFilters`, `searchKey` (B1) ; `currentStep` et `toResume` de `SubjectItem` (B1).
**Produit :** liste **variante B** (D114) : champ de recherche (`history-search`) et bouton « Filtres » avec compteur qui ouvre un panneau sans voile (statut en `.seg`, parcours, étape courante proposée seulement après le choix d'un parcours, « à reprendre » en `btn--toggle`) ; filtres actifs en puces retirables ; ligne de compte `history-count` ; « aucun résultat » `history-noresult` ; sur chaque ligne l'étape courante et la raison « à reprendre » (clés Jira dans la sous-ligne, D117) ; état lu dans `location.search` au montage, réécrit par `history.replaceState` à chaque changement (aucune entrée d'historique par frappe) ; valeurs hors forme retirées de l'URL à la prochaine écriture ; sans filtre, liste affichée comme aujourd'hui (actifs puis clos repliés). Segments à 44 px seulement sous 560 px et au tactile (surcharge locale à `subject-filters.css`).

**Tests :** couverts en B1 (`test/subject-filters.test.ts`) ; écran au lot G.

- [ ] Code → `npm run typecheck` vert, `npm run build` passe → chef commite `feat(web): recherche et filtres de la liste des sujets, étape courante et « à reprendre » (#40)`.

**Sortie :** URL `/sujets?statut=&parcours=&etape=&q=&reprendre=1` rejouable au rechargement ; aucun fichier de #82 touché (`CommandPalette.tsx`, `palette.ts`, `Header.tsx`, `InboxView.tsx`, `styles.css`, `history.css`).

## Lot C — Homogénéisation impeccable des pages touchées (sonnet) · après B2 et B3 commités

**Fichiers possédés :** à la seule fin d'harmoniser, `web/src/components/SubjectView.tsx`, `SubjectsView.tsx`, `SubjectDocuments.tsx`, `DocumentPreview.tsx`, `SubjectFilters.tsx`, `web/src/subjects.css`, `documents.css`, `subject-filters.css`. Ni `styles.css`, ni `history.css`, ni `tokens.css` (ajouts éventuels de jetons : seulement après la fusion de #82, ajouts sans toucher aux `--color-noel-*`). Aucun écran non touché par #40 n'est refait (#78 reprend le reste).

**But (D97) :** que la liste des sujets et la page d'un sujet parlent la langue du reste du produit : mêmes composants et jetons (en-têtes de zone `zone-head`, états vides, puces de filtre, segments, bascule, espacements, rayons, ombres, `--z-*`, `--motion-*`), focus visibles, cibles de 44 px au tactile, titres cohérents avec l'Historique. Méthode : skill `impeccable` (modes `polish` puis `harmonize`) sur ces surfaces seulement ; chaque changement relevé et justifié dans le rapport.

**Tests :** aucun nouveau ; `node --test test/subject-filters.test.ts test/document-model.test.ts test/document-markdown.test.ts test/subject-model.test.ts test/home-subjects.test.ts`, `npm run typecheck` et `npm run build` restent verts.

- [ ] Rapport des écarts corrigés → chef commite `style(web): homogénéisation des pages Sujets et Sujet (#40)` **avec les docs du lot D**.

**Sortie :** aucun identifiant ni classe existante renommé, aucune valeur de couleur en dur ajoutée, rapport fichier par fichier.

## Lot D — Docs et bilan (haiku, puis chef) · après B2 et B3 ; en parallèle de C

**Fichiers possédés (haiku) :** `docs/guide-utilisateur.md` (sous-section Sujets seulement : panneau Documents, versions, aperçu, deux boutons, fichier grisé, liste, filtres, URL, « à reprendre » ; le « souligné » de D93 n'existe pas), `docs/PRD.md` (section Sujets : exigences suivantes, concept « document d'un sujet »), `docs/roadmap.md` (M7 : #40 livrée). **Fichier du chef seul :** `docs/adr/0033-documents-d-un-sujet.md` (phrase sur la place des liens ; valeurs finales relevées en fin de lot C ; statut inchangé).

**Tâche de recherche (haiku, lecture seule, sortie dans le message de retour, aucun fichier) :** relever, dans les actions du registre d'AgentPO et dans `runs/*/meta.json` récents, les globs `outputs` déclarés par action et les extensions réellement produites. Alimente le bilan.

- [ ] Relu par le chef (valeurs contre le code : plafonds 200, 300, 20, 1 Mo ; ordre de l'URL) → commité avec le lot C (règle de CLAUDE.md : même commit que le visible).
- [ ] **Bilan pour Arnaud (dans la PR et le commentaire d'issue) :** (a) la liste des globs `outputs` à ajouter chez AgentPO, action par action (`product-spec` ne déclare que `journal/mesures.md`, `revision-spec` rien, D95) ; (b) les extensions réellement produites et refusées par la liste blanche ; (c) les défauts de D117 « à contester dans la PR ».

## Lot E — Jeu de démo isolé (sonnet) · après A3 et B1 ; en parallèle de B2, B3

**Fichiers possédés :** hors dépôt, `C:\Users\Arnaud\AppData\Local\Temp\claude\e16094d5601e1997\7ebea2a1-f4a6-4880-87d0-7dc3cac705fe\scratchpad\demo-40b\` (script, configuration temporaire, dossiers `runs` et `sujets`, registre et fichiers de démo).
**Produit :** un script qui crée un registre avec un parcours et des actions déclarant des `outputs`, un sujet actif riche (liens, runs de plusieurs étapes, un fichier écrit par deux runs avec casse différente, un fichier supprimé, un `.docx`, un `.svg` refusé, un `meta.outputs` forgé avec UNC et `..`, une jonction qui sort du `cwd`), un sujet clos, un sujet sans run, un sujet à parcours inconnu, des sujets « à reprendre » pour chaque motif ; des `.md` d'aperçu avec image, lien relatif, lien `javascript:` et HTML brut ; démarre `agenticos serve` sur le **port 4795** avec le faux claude (`AGENTICOS_CLAUDE`, `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR`, `AGENTICOS_SUBJECTS_DIR`). Aucun fichier du dépôt modifié.

- [ ] Script lancé, `GET /api/subjects/<id>` rend `documents` avec ses groupes, `GET /api/subjects` rend `currentStep` et `toResume` → livré au chef (pas de commit).

## Lot F — Vérification à l'écran (sonnet, navigateur intégré) · après C et E

**Fichiers possédés :** hors dépôt seulement (`demo-40b\`, captures).

- [ ] Sur `http://127.0.0.1:4795`, clair, sombre et **375 px** (aucun défilement horizontal hors frise) : panneau Documents (groupes, versions repliées, liens en fin, ligne grisée avec raison, `undeclared`, `partial`) ; **gestes réels** : aperçu Markdown (aucune image chargée dans le réseau, lien relatif en texte, `javascript:` inerte, HTML brut absent, Échap, focus rendu), aperçu `.txt` et `.json` réindenté, ouverture dans l'application (fichier de démo), « Afficher dans l'explorateur » (fichier sélectionné), fichier forgé refusé sans chemin affiché ; liste : recherche sans accents, panneau Filtres, puces retirables, étape courante, « à reprendre » pour chaque motif, URL rejouée au rechargement, valeur hors forme retirée ; aucune erreur de console ; cibles de 44 px au tactile.
- [ ] Liste des écarts remise au chef, qui lance un lot de correctifs (sonnet, un agent par fichier propriétaire) avant G ; fenêtres ouvertes par les gestes réels, serveur de démo et navigateur arrêtés au retour de l'agent.

## Lot G — Revue finale, CI locale, PR, livraison (opus, haiku, puis chef)

- [ ] **Revue opus indépendante** de la branche (lecture seule, aucun test) : ADR-0033 contre le code ; M5 intact (`git diff main -- src/runs src/server/launcher.ts src/cli.ts test/fixtures/m5` vide) ; identifiants non renommés ; `resolveOpenable` inchangé de comportement ; liste blanche identique dans les trois endroits ; points de revue 1 à 6 couverts par un test.
- [ ] **Revue de sécurité opus indépendante**, seconde instance, brief distinct, sans le rapport de la première : traversée, jonctions, UNC et appareils, flux alterné, extensions, lecture d'aperçu bornée et décodage, aucun chemin absolu en réponse ni en message, aucune valeur client dans une ligne de commande, rendu Markdown (HTML brut, images, liens, `javascript:`), nom de fichier non fiable affiché, requêtes forgées (`X-AgenticOS`, Origin, Host), aucune écriture dans `sujets/`.
- [ ] Corrections en une vague (sonnet, un agent par fichier propriétaire, aucun fichier partagé) ; re-revue **haiku** des seuls fichiers corrigés ; chef commite `fix: corrections de la revue finale de #40`.
- [ ] `graphify update .` ; `git fetch` ; fusion d'`origin/main` (#82 déjà dessus ou non : conflits possibles sur guide, PRD, roadmap ; résolus en gardant les deux) ; `npm run ci` **une seule passe**, suite lancée seule, veille bloquée (`request_keep_awake`), avant tout `git push` (règle d'Arnaud, #32).
- [ ] PR unique vers `main` : description avec le bilan du lot D (globs à ajouter chez AgentPO, extensions refusées, défauts D117), captures du lot F, écarts de ce plan, et la mention des fichiers partagés pour #79 (`api.ts`, `app.ts`). Fusion par Claude (ni `run`, ni `continue`, ni worker, ni permissions).
- [ ] Livraison : pull du dépôt de production, `npm run build`, redémarrage de `\AgenticOS\serveur` **hors des créneaux `\AgentPO\` et sans run en cours**, `/api/health` et registre sans erreur.
- [ ] **Un run réel Sonnet** (D90, environ 1 $) : action déclarant des `outputs`, **à choisir avec Arnaud au lancement** (`product-spec` n'en déclare qu'un, `journal/mesures.md`), rattaché à un vrai sujet ; contrôle en production que le document apparaît dans le panneau, s'ouvre en aperçu, s'ouvre dans l'application et se sélectionne dans l'explorateur. Aucun autre run réel.
- [ ] **Issue de suivi** (hors #40) : aligner `GET /api/runs/:id/outputs/:n` sur `resolveRunOutput` (borne au `cwd` du registre, ADR-0015), rattachée au milestone M7 et au projet.
- [ ] Traçabilité (CLAUDE.md) : issue #40 « In progress » au démarrage, commentaire de fin de session (fait, reste, décisions, blocages), statut « Done » et issue fermée à la fusion ; `docs/sessions/` mis à jour. Avant le lot A1 : le chef commite l'ADR-0033 (aujourd'hui non suivie) et ce plan (`docs: ADR-0033 et plan de #40`).
