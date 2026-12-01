# #76 Pièces jointes d'un sujet et vue 360° — plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requis : superpowers:subagent-driven-development (recommandé) ou superpowers:executing-plans. Cases `- [ ]` pour le suivi.

**But :** Arnaud dépose des fichiers et ajoute des liens depuis la fiche d'un sujet ; une action qui déclare `contexte_sujet` les reçoit (dossier `--add-dir` et bloc de texte) quand le run est rattaché au sujet.

**Architecture :** un module pur `src/subjects/attachments.ts` (noms, liste noire, doublons, lecture de `pj/`, bloc de contexte) ; un seul écrivain, `agenticos sujet attach` (`src/subjects/attach.ts`), lancé par le serveur via le launcher ; le serveur reçoit le dépôt en flux vers `<stateDir>\depots\`, jamais dans `sujets/`. Le contexte se calcule à chaque run dans le worker (même chemin que `preparedDir`, ADR-0019) à partir d'un drapeau d'instantané `subjectContext` pris au registre.

**Stack :** Node 24 + TypeScript (types retirés), Hono, React + Vite. Tests `node --test`.

**Spec :** `docs/adr/0044-pieces-jointes-d-un-sujet.md` (fait foi : règles, formes de données, routes, codes, bloc de contexte). Issue #76. Maquette validée : `C:\dev\maquettes-m7\76\index.html` (classes `pj-*`, `docs-group`, `doc`).

## Global Constraints

- Une action sans `contexte_sujet` : consigne, `system-prompt.md`, `meta.json`, instantané et arguments `claude` identiques à l'octet ; `test/fixtures/m5/` inchangé et vert (`node --test test/<fichier>` des tests d'empreinte à chaque lot touchant `src/runs` ou `src/runners`).
- Le serveur, le worker et l'agent n'écrivent rien dans `sujets/` ; le dépôt temporaire est sous `<stateDir>\depots\`. Écrivains : `sujet attach` (documents et `pj/`), `sujet lier` (ligne `notion`), `sujet marquer` (`etapes.json`), `sujet new`.
- Rien de non fiable en ligne de commande (ADR-0015) : chemin de `--fichier` toujours généré par le serveur ; `--add-dir` déduit de l'id validé et de `subjectsDir()` ; `subjectContext` jamais repris d'un `meta.json` ; sujet **jamais déduit** pour le contexte.
- Rien en dur (ADR-0026) : aucune clé de configuration nouvelle (constantes `MAX_ATTACHMENT_BYTES` = 25 Mo, `MAX_PJ_LISTED` = 200, `BLOCKED_ATTACHMENT_EXTENSIONS`). Écriture atomique (`writeTextAtomic`), verrou `subjects` (5 s), sujet `actif` requis.
- Un `.ps1` reste en ASCII, fins de motif en `\z`. Aucun message ne cite un chemin absolu côté API.
- Textes en français ; identifiants en anglais ; DESIGN.md et PRODUCT.md (aucune animation en boucle, statut jamais porté par la seule couleur, cibles 44 px au tactile).
- **Un implémenteur ne commite pas et ne lance que les tests de ses fichiers** (`node --test test/<fichier>.test.ts` ; `npm run typecheck` permis). Le chef commite par lot, message en français avec `#76` dans un `.txt` puis `git commit -F`. Deux agents n'écrivent jamais le même fichier.
- Un test `node --test` ne charge pas de `.tsx` : la logique d'écran testable vit dans un `.ts` pur de `web/src/` (`attachmentModel.ts`).
- Modèles à fixer à chaque délégation : sonnet pour l'implémentation avec ses tests, haiku pour les docs et la recherche, opus pour la revue finale et la revue de sécurité (lecture seule).

## Review Focus

- Nom déposé hostile (`..\..\x.pdf`, `con.txt`, `a:b.md`, 300 caractères, emoji seul, `rapport.PDF` contre `rapport.pdf`) : nom nettoyé, jamais hors de `pj/`, doublon sans casse → `-2`.
- Fichier de 25 Mo + 1 octet, ou `Content-Length` mensonger (flux plus long que déclaré) : 413 et dépôt temporaire supprimé.
- Deux `sujet attach` simultanés sur le même nom : deux noms distincts, aucun écrasement (verrou).
- `pj/` devenu lien ou jonction, sous-dossier, fichier `.part` orphelin : ignoré à l'affichage, refusé à l'écriture, jamais listé dans le bloc de contexte.
- Sujet supprimé ou illisible au moment du run : le run part sans contexte, aucun échec. Sujet clos : le contexte s'hérite (ADR-0044, aligné après la revue de code).
- `contexte_sujet` sur un run au sujet déduit (jamais explicite) : aucun contexte.
- Titre de lien ou nom de fichier contenant un saut de ligne ou des instructions : une seule ligne dans le bloc, texte nettoyé.

---

## Propriété des fichiers et ordre

Lots : **R** (registre, runner, worker), **A** (pur + écrivain + CLI), **S** (serveur), **W** (web), **D** (docs). R et A en parallèle ; S après A et R ; W après S figé (contrat de l'ADR) ; D en dernier.

### Task 1 (lot R) : clé `contexte_sujet`, instantané, injection — sonnet

**Files:**
- Modify: `src/registry/schema.ts` (`ClaudeAction.subjectContext?: boolean`), `src/registry/load.ts` (clé `contexte_sujet`, liste des clés claude ligne 93, interdit avec `skill`, avertissement `Write`/`Edit`/`MultiEdit`/`NotebookEdit` sans chemin), `src/runs/params.ts` (`snapshotAction` garde `subjectContext` du registre), `src/runs/continue.ts` (`buildContinuation` : retirer `subjectContext` du parent, le reprendre du registre), `src/runs/worker.ts` (appel de `subjectContextFor`), `src/runners/claude.ts` (option `subjectContext?: { addDir: string | null; block: string }`, bloc en fin de consigne avant le rappel d'un `skill_file`, dossier ajouté aux `--add-dir`).
- Test: `test/registry-subject-context.test.ts`, `test/subject-context-runner.test.ts` ; vérifier `test/fixtures/m5/` inchangé.

**Interfaces:**
- Consumes: `subjectContextFor(subjectId: string, dir?: string): { addDir: string | null; block: string } | null` (tâche 2, `src/subjects/attachments.ts`) ; `readSubject`, `subjectPath` (`src/subjects/store.ts`).
- Produces: champ de manifeste `contexte_sujet: boolean` ; champ d'instantané `subjectContext?: true` ; option `runClaude({ subjectContext })`.

- [ ] **Step 1 : tests du registre** : `contexte_sujet: true` accepté sur une action claude ; refusé avec `skill` (erreur avec sa ligne) ; refusé hors claude (champ inconnu) ; valeur non booléenne refusée ; avertissement avec `allowedTools: [Write]`, aucun avec `Edit(dossier/**)`.
- [ ] **Step 2 : tests de l'instantané** : un instantané d'action déclarante porte `subjectContext: true` ; celui d'une action non déclarante n'a pas la clé (comparaison profonde avec l'ancienne sortie) ; `buildContinuation` reprend le drapeau du registre et ignore celui d'un `meta.json` de parent modifié.
- [ ] **Step 3 : tests du runner** : action déclarante + contexte non nul → consigne = consigne + `\n\n` + bloc, `--add-dir <addDir>` présent (après les `addDirs` de l'action) ; `addDir: null` → bloc sans `--add-dir` ; sans option → `stdin` et `args` identiques à l'octet (`test/fixtures/m5/ordinaire.stdin.txt`).
- [ ] **Step 4 : lancer, constater l'échec.**
- [ ] **Step 5 : implémenter.** Le worker appelle `subjectContextFor(meta.subjectId)` seulement si `action.subjectContext === true` et si `meta.subjectId` passe `SUBJECT_ID_PATTERN` ; `null` → rien. Même emplacement et même garde que `preparedDir` (suite : le sujet vient du `meta.subjectId` du run, hérité d'ADR-0029).
- [ ] **Step 6 : tests verts** + `node --test test/m5-*.test.ts` (empreintes, noms à repérer par `ls test | grep -i m5`) + `npm run typecheck`.

### Task 2 (lot A1) : module pur `attachments.ts` — sonnet

**Files:**
- Create: `src/subjects/attachments.ts`
- Test: `test/subject-attachments.test.ts`

**Interfaces:**
- Produces:
  - `MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024`, `MAX_PJ_LISTED = 200`, `PJ_DIR = 'pj'`, `BLOCKED_ATTACHMENT_EXTENSIONS: readonly string[]` (liste de l'ADR).
  - `cleanAttachmentName(raw: string): { ok: true; name: string } | { ok: false; reason: string }`.
  - `uniqueAttachmentName(name: string, taken: readonly string[]): string | null` (`-2` à `-99`, sans casse ; `null` au-delà).
  - `blockedExtension(name: string): boolean`.
  - `listAttachments(subjectId: string, dir?: string): { files: { name: string; size: number; addedAt: string | null; extension: string }[]; ignored: number; folderExists: boolean; truncated: boolean }` (lstat par entrée ; ignore sous-dossiers, liens, `.part`, noms invalides ; tri `mtime` décroissant puis nom ; jamais d'exception).
  - `subjectContextFor(subjectId: string, dir?: string): { addDir: string | null; block: string } | null` ; `buildContextBlock(subject: { title: string; documents: SubjectDocument[] }, files: { name: string; size: number }[], addDir: string | null): string | null` (null si aucun lien ni fichier ; 30 entrées au plus puis « … et N autres » ; une seule ligne par entrée, contrôles remplacés, 120 caractères ; tailles « 1,2 Mo », « 40 Ko »).

- [ ] **Step 1 : tests** (noms et assertions) : `cleanAttachmentName('..\\..\\x.pdf')` → `x.pdf` (base seule) ; `'con.txt'` → `_con.txt` ; `'a:b.md'` → `a-b.md` ; nom de 300 caractères → 120 en gardant `.pdf` ; `'  .  '` et `''` → refus ; `uniqueAttachmentName('rapport.pdf', ['Rapport.PDF'])` → `rapport-2.pdf` ; `blockedExtension('x.PS1')` vrai, `'x.exe.txt'` faux, `'LISEZMOI'` faux ; `listAttachments` sur un dossier temporaire avec fichier, sous-dossier, `.x.part` et lien symbolique (sautée sans droit de lien, `t.skip`) → seulement le fichier, `ignored` correct ; `buildContextBlock` reproduit exactement l'exemple de l'ADR (3 entrées), 31 entrées → 30 + « … et 1 autres » (« … et 1 autre » au singulier), titre avec `\n` sur une ligne, `null` sans pièce.
- [ ] **Step 2 : constater l'échec ; Step 3 : implémenter** (aucune dépendance au serveur ; `subjectContextFor` lit via `readSubject`, `pj/` via `listAttachments`, `addDir` = `null` si le dossier est absent, un lien ou refuse `addDirProblem`) ; **Step 4 : tests verts.**

### Task 3 (lot A2) : écrivain `sujet attach` — sonnet · après la tâche 2

**Files:**
- Create: `src/subjects/attach.ts`
- Modify: `src/cli.ts` (`sujet attach`, aide, `commandSujetAttach` sur le modèle de `commandSujetLier` ligne 372)
- Test: `test/subject-attach.test.ts`, `test/sujet-cli.test.ts` (cas d'usage)

**Interfaces:**
- Consumes: Task 2 ; verrou `subjects` et `writeTextAtomic` comme `src/subjects/link-notion.ts` (modèle : relecture octet à octet, `parseDocument`).
- Produces: `attachLink(id: string, link: { title: string | null; url: string }, options?): AttachResult` et `attachFile(id: string, source: string, originalName: string | null, options?): AttachResult` avec `AttachResult = { ok: true; name?: string } | { ok: false; code: 'usage' | 'precondition' | 'io'; error: string }` ; messages de refus « Ajout impossible : <raison> » ; sorties 0, 2, 1 (ADR).

- [ ] **Step 1 : tests du lien** : ajout à un sujet sans clé `documents` (clé ajoutée), à une liste existante (commentaires et ordre gardés), URL déjà présente → refus, 51e document → refus, sujet clos → refus, fichier modifié entre lecture et verrou → refus, URL `javascript:` → refus.
- [ ] **Step 2 : tests du fichier** : copie réussie (contenu identique, aucun `.part` restant) ; doublon → `-2` ; source UNC (`\\hote\x`), lien symbolique, dossier, relative → refus ; 25 Mo + 1 → refus ; `.exe` → refus ; `pj` lien ou jonction → refus ; deux appels simultanés sur le même nom (`Promise.all` de deux processus ou deux appels sous verrou) → deux noms distincts ; `--nom` prime sur la base de la source ; échec de rename → `.part` retiré.
- [ ] **Step 3 : tests CLI** : ni `--url` ni `--fichier`, ou les deux → code 2 ; id invalide → code 2 ; sortie `Pièce jointe ajoutée : <nom>` sur stdout.
- [ ] **Step 4 : implémenter ; Step 5 : tests verts + typecheck.**

### Task 4 (lot S) : serveur — launcher, routes, documents — sonnet · après les tâches 1 à 3

**Files:**
- Modify: `src/server/launcher.ts` (`SubjectAttachLaunchRequest` `{ command: 'subject-attach'; subjectId; url?; title?; file?; name? }`, arguments collés à leur option, `translateSubjectAttach` : 0 → 200, 2 → 422 avec le message, 1 → 503 ; libellé `l'ajout d'une pièce à <id>`), `src/server/launch-gate.ts` (traiter `subject-attach` comme `subject-link`, sans id de run), `src/server/app.ts` (routes), `src/subjects/documents.ts` (source `pj`, groupe `pj` à la place de `liens`, `attachments` dans `SubjectDocuments`, types `PjDocument`), `src/server/open.ts` (cas « dossier » de `reveal`, voir étape 5).
- Create: `src/server/attachments.ts` (dépôt en flux, résolution des pièces, aperçu), `scripts/Show-InExplorer.ps1` (étendu : paramètre dossier, ASCII).
- Test: `test/server-attachments.test.ts`, `test/subject-documents.test.ts` (groupe `pj`), `test/launcher.test.ts` (nouvelle commande), `test/guard.test.ts` (dépôt cross-site refusé).

**Interfaces:**
- Consumes: Tâches 2 et 3 (CLI). Produces (voir ADR) : `POST /api/subjects/:id/attachments?nom=`, `POST /api/subjects/:id/links`, `POST /api/subjects/:id/pj/open`, `…/pj/reveal`, `…/pj/folder/reveal`, `GET /api/subjects/:id/pj/preview?nom=`, et `documents.attachments { maxBytes, writable, folderExists }` ; `PjDocument { source: 'pj'; id; name; size; addedAt; extension; access: DocumentAccess }`.

- [ ] **Step 1 : tests du dépôt** (serveur de test, launcher factice) : 201 `{ name }` et dépôt temporaire supprimé ; 413 sur `Content-Length` > 25 Mo (aucune lecture) ; 413 sur flux plus long que déclaré, dépôt retiré ; 411 sans `Content-Length` ; 400 sans `nom` ; 404 sujet inconnu ; 422 avec le message du CLI (type refusé) ; le chemin passé au launcher est sous `<stateDir>\depots\` et jamais un chemin du client ; 429 au-delà de la porte ; requête `Sec-Fetch-Site: cross-site` → 403 ; sans `X-AgenticOS` → 403.
- [ ] **Step 2 : tests du lien** : 201 ; champ inconnu → 400 ; corps de plus de 8 Ko → 413.
- [ ] **Step 3 : tests des pièces** : `open` et `reveal` d'un nom absent du listing → 404 `unknown` ; nom avec séparateur → 404 ; extension `.mp4` → 403 `extension` ; `.html` : ouverture refusée, révélation permise (comme ADR-0033) ; `preview` d'un `.md` → 200 texte, > 1 Mo → 413 ; `folder/reveal` sans dossier `pj/` → 404.
- [ ] **Step 4 : tests de `documents`** : groupe `kind: 'pj'` en tête de `groups`, liens puis fichiers ; `attachments.writable` faux pour un sujet clos ; sans `pj/` : `folderExists: false`, liste vide ; `ignored` → avertissement.
- [ ] **Step 5 : implémenter.** Flux : `c.req.raw.body` lu par morceaux vers `<stateDir>\depots\<uuid>.part`, compteur coupant à 25 Mo ; nettoyage au démarrage (plus de 24 h) ; `finally` supprime le dépôt. Révéler le dossier : `Show-InExplorer.ps1` accepte un dossier (chemin dans `AGENTICOS_REVEAL_PATH`, revalidé : absolu local, existe, dossier ordinaire) ; un test lit le script et vérifie qu'il reste en ASCII.
- [ ] **Step 6 : tests verts, typecheck, `git diff origin/main -- src/runs src/runners` ne montre que les lots R.**

### Task 5 (lot W) : web — zone de dépôt, ajout de lien, lignes de pièces — sonnet · après la tâche 4

**Files:**
- Create: `web/src/attachmentModel.ts` (pur : texte des tailles, refus côté client, phrases d'erreur par code), `web/src/attachments.css` (classes `pj-*` de la maquette), `web/src/components/AttachmentsDrop.tsx`, `web/src/components/AttachmentLinkForm.tsx`, `web/src/components/PjRow.tsx`
- Modify: `web/src/api.ts` (types `PjDocument`, `attachments`, appels `uploadAttachment` par `XMLHttpRequest` pour la progression, `addLink`, `openPj`, `revealPj`, `revealPjFolder`, `previewPj`), `web/src/components/SubjectDocuments.tsx` (groupe `pj`, rendu en dernier, zone de dépôt en tête du groupe, pied), `web/src/documentModel.ts` (`orderGroupsForDisplay` : `pj` en dernier), `web/src/components/DocumentPreview.tsx` si l'aperçu doit accepter une pièce
- Test: `test/attachment-model.test.ts`, `test/document-model.test.ts`

**Interfaces:**
- Consumes: contrat de l'ADR (Tâche 4).

- [ ] **Step 1 : tests de `attachmentModel.ts`** : `formatSize(1234567)` → `1,2 Mo`, `40960` → `40 Ko` ; `clientRefusal(file, maxBytes)` refuse au-delà de `maxBytes` avec le texte « … dépasse 25 Mo » ; `uploadErrorText(status, body)` : 413, 422 (message du serveur gardé), 429, 503, réseau.
- [ ] **Step 2 : implémenter le modèle, puis les composants** d'après la maquette : zone en pointillés (`data-over` pendant le glisser, clavier : bouton « choisis-le » ouvre le sélecteur), barre de progression `role="progressbar"`, formulaire de lien (titre facultatif, adresse), erreur `role="alert"`, ligne grisée avec sa raison pour un type non ouvrable, état vide, « Afficher le dossier », cible 44 px au tactile, `prefers-reduced-motion`. Zone et ajout masqués si `attachments.writable` est faux.
- [ ] **Step 3 : vérifier à l'écran** (`preview_start`, `npm run dev` du worktree avec un `AGENTICOS_SUBJECTS_DIR` de test) : dépôt réel d'un fichier, ajout d'un lien, refus d'un `.exe`, 26 Mo refusé, thème sombre, 375 px. Capture comme preuve.
- [ ] **Step 4 : `npm run typecheck` et tests verts.**

### Task 6 (lot D) : docs — haiku · après la tâche 5

**Files:**
- Modify: `docs/guide-utilisateur.md` (page d'un sujet : pièces jointes, dépôt, lien, retrait à la main, `contexte_sujet`, avertissement Write/Edit), `docs/PRD.md` (format du manifeste : `contexte_sujet` ; exigence et concept « pièce jointe »), `CLAUDE.md` (invariant « Le serveur n'écrit rien dans `sujets/` » : ajouter `sujet attach` comme écrivain de `documents` et de `pj/`, citer ADR-0044), `docs/adr/0029-…`, `0033-documents-d-un-sujet.md`, `0037-…` (pointeur « complétée par ADR-0044 »), `docs/roadmap.md` (M7 : #76), `.paul/STATE.md`

- [ ] Vérifier chaque affirmation contre le code livré ; aucune clé de configuration à documenter (`config.example.yaml` inchangé).

### Task 7 : revue, CI, preuve réelle — session principale

- [ ] Revue indépendante (opus, lecture seule) du diff : code, puis sécurité (traversée, nom, liens, flux, `add_dirs` déduit de l'id, `subjectContext` jamais relu). Corrections dans le même lot.
- [ ] `git rebase origin/main`, une seule `npm run ci` complète (suite lancée seule, veille bloquée), push, une PR ; accord d'Arnaud pour fusionner (elle touche le runner).
- [ ] Preuve réelle (accord d'Arnaud) : un sujet de test avec une pièce, une action de test `contexte_sujet`, un run Haiku depuis une tâche planifiée ponctuelle (ADR-0020) qui cite le fichier ; lire `permission_denials` du CR.
- [ ] Livraison après fusion : `pull --ff-only` de la copie OneDrive, `npm run build`, redémarrage de `\AgenticOS\serveur` si aucun run `EN_COURS` et hors des créneaux `\AgentPO\` (12 h 45).

## Auto-revue

- Couverture de l'ADR : formes (T2, T3, T4), limites et liste noire (T2, T3), doublons (T2, T3), dépôt (T4), retrait à la main et dossier (T4, T5), fiche (T4, T5), `contexte_sujet` (T1), docs (T6). Garde Sec-Fetch-Site : testée T4, aucun code.
- Types : `AttachResult`, `PjDocument`, `subjectContextFor`, `buildContextBlock` portent les mêmes noms dans les tâches 1 à 5.
- Proportion : le plan donne signatures, valeurs et tests ; les corps restent aux implémenteurs.
