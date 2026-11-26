# #98 Route `outputs/:n` durcie et fichiers du run sans chemin — plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requis : superpowers:subagent-driven-development (ou superpowers:executing-plans). Cases `- [ ]` pour le suivi.

**But :** `GET /api/runs/:id/outputs/:n` revalide le fichier contre le registre comme les routes preview, open et reveal, sert des types sûrs, et le détail d'un run n'expose plus aucun chemin absolu ; la section « Fichiers produits » reprend les actions du panneau Documents.

**Architecture :** la route passe par `resolveOutput` (`resolveRunOutput`, `cwd` du registre). Un type servi se déduit d'une table par extension dans `src/server/open.ts`. Le détail d'un run renvoie `{ n, name, state }` ; `state` est calculé dans la route de détail avec un seul `realRootCache` par requête. Côté web, la ligne de `SubjectDocuments` est extraite pour servir aux deux écrans.

**Stack :** Node 24 + TypeScript, Hono, React + Vite. Tests `node --test`.

**Spec :** issue #98 (décisions D131 à D136, grilling du 26 novembre), `docs/adr/0015-propositions-et-autoriser-et-continuer.md` (rien de non fiable en ligne de commande ni en réponse), `docs/adr/0033-documents-d-un-sujet.md` (`resolveRunOutput`, motifs, preview, open, reveal). Maquette du lot IHM : `C:\dev\maquettes-m7\98\` (en cours, à valider par Arnaud avant le lot 3).

## Contraintes globales

- `run`, `continue`, worker, runner, permissions, `POST /api/runs` inchangés. Empreintes `test/fixtures/m5/` intactes ; aucun test de non-régression de M5 touché.
- Fichiers de #98 seulement : `src/server/open.ts`, route `outputs/:n` de `src/server/app.ts` (plus l'appel de `runDetail` de la route de détail), `src/server/view.ts` (liste des fichiers du run), `web/src/api.ts` (`RunOutput`), `RunDetailView.tsx` (section des fichiers seulement), `SubjectDocuments.tsx`, `DocumentIcons.tsx`, un fichier neuf `web/src/components/OutputRow.tsx`, `web/src/documents.css` et `web/src/run.css` (règles des fichiers seulement), leurs tests.
- **INTERDIT** (propriété de #78, menée en parallèle) : `DocumentPreview.tsx`, les autres écrans, `tokens.css`. Si un lot en a besoin, il s'arrête et le signale.
- Aucune réponse ne cite un chemin absolu ni un chemin du client. Rien en dur (ADR-0026).
- Textes en français, infinitif et impersonnel. Pas de statut porté par la seule couleur. Cibles de 44 px au tactile.
- Un implémenteur ne commite pas et lance seulement les tests de ses fichiers (`node --test test/<fichier>.test.ts`, jamais la suite complète ; `npm run typecheck` permis). Le chef commite par lot, message en français avec `#98` dans un `.txt` puis `git commit -F`.

## Revue ciblée

Cas non couverts par la spec mais qui mordent, chacun testé dans le lot qui possède le code :

1. `meta.json` forgé avec `action.cwd` étranger : le `cwd` du registre seul compte (lot 1).
2. Chemin UNC, `\\?\`, flux alterné `x.md:s`, `..` : refus avant tout accès disque (lot 1).
3. Jonction ou lien sortant du `cwd` : 403 `outside` (lot 1).
4. Fichier `.log` ou `.svg` produit : servi avant, désormais 403 `extension` ; le CR peut en contenir (lot 1, noter dans le guide).
5. Nom de fichier avec guillemet, saut de ligne ou `..` dans `Content-Disposition` (lot 1).

## Lot 1 : route `outputs/:n` (serveur)

**Fichiers possédés :** `src/server/open.ts`, `src/server/app.ts` (route `outputs/:n` uniquement, et suppression de `contentTypeOf` et `TEXT_EXTENSIONS` s'ils ne servent plus ailleurs : vérifier par grep, ligne 2067 les utilise), `test/outputs-route.test.ts` (neuf), `test/server.test.ts` (adapter les deux tests de la route, lignes 312 à 328).

**Interfaces — produit :** dans `open.ts`, `export function servedHeaders(file: string, displayName: string): Record<string, string>` : `Content-Type`, `Content-Disposition`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`. Types : `.md .txt .json .yaml .yml .csv` en `text/plain; charset=utf-8` (inline) ; `.pdf` `application/pdf`, `.png` `image/png`, `.jpg .jpeg` `image/jpeg` (inline) ; `.html .docx .xlsx .pptx` en `application/octet-stream` avec `attachment`. Nom : base nettoyée comme la route preview (`path.win32.basename`, `\p{Cc}\p{Cf}\p{Zl}\p{Zp}` remplacés par `?`, 200 caractères), encodée en `filename*=UTF-8''…`. Extension hors `OPENABLE_EXTENSIONS` : jamais atteinte (403 avant).

- [ ] **Étape 1 : écrire les tests (échouent).** `test/outputs-route.test.ts`, sur le modèle de `test/subject-documents-route.test.ts` (même `makeApp`, `documentsFs` injectable). Cas, chacun avec ses assertions de statut et de `code`/`reason` :
  - fichier `.md` sous le `cwd` du registre : 200, `text/plain; charset=utf-8`, `nosniff`, `no-store`, `inline; filename*=UTF-8''sortie.md` ;
  - `.pdf`, `.png`, `.jpg` : types ci-dessus ; `.csv`, `.yaml` : `text/plain` ;
  - `.html`, `.docx`, `.xlsx`, `.pptx` : `application/octet-stream`, `Content-Disposition` commence par `attachment` ;
  - `meta.json` forgé : `action.cwd` pointe un dossier étranger contenant le fichier, le registre déclare un autre `cwd` : 403 `outside` ;
  - action retirée du registre : 404 `{ code: 'action-absente' }` ; `cwd` vide : même réponse ;
  - chemins `\\\\hote\\partage\\a.md`, `//hote/a.md`, `\\\\?\\C:\\a.md` : 403 `outside`, et `fs.realpath` jamais appelé sur eux (compteur, comme les tests UNC existants de `test/open.test.ts`) ;
  - `..\\autre\\a.md` sortant : 403 `outside` ; `a.md:flux` : 403 `extension` ;
  - jonction (via `documentsFs` retournant un realpath hors racine) : 403 `outside` ;
  - `.log` et `.svg` : 403 `extension` ;
  - `n` invalide (`01a`, `1000`, `-1`) ou hors liste, id inconnu ou legacy : 404 `unknown` ;
  - fichier absent ou répertoire : 404 `absent` ;
  - nom contenant `"`, `\n`, `..` : entête sans saut de ligne, nom nettoyé, aucun chemin ;
  - aucune réponse d'erreur ne contient le chemin absolu (assertion sur le corps).
- [ ] **Étape 2 :** lancer `node --test test/outputs-route.test.ts`. Attendu : échecs (route actuelle : 404 partout, pas de `nosniff`).
- [ ] **Étape 3 :** implémenter `servedHeaders` dans `open.ts`, et refaire la route `GET /api/runs/:id/outputs/:n` de `app.ts` : `const resolved = resolveOutput(c)` puis `streamFile(c, resolved.file, servedHeaders(resolved.file, <nom du meta.outputs[n]>))`. Le `n` à `OUTPUT_INDEX` hors forme est déjà couvert par `resolveRunOutput` (404 `unknown`) : supprimer `OUTPUT_INDEX` s'il ne sert plus.
- [ ] **Étape 4 :** adapter `test/server.test.ts` : l'en-tête inline `sortie.md` et `rapport final é.txt` restent valides ; le test « refuse un fichier hors du dossier » passe de 404 à 403 `outside` pour l'entrée hors `cwd`, 404 pour les `n` invalides. Lancer `node --test test/outputs-route.test.ts test/open.test.ts` puis `node --test test/server.test.ts` (long : seul, une fois). Attendu : verts.

## Lot 2 : `state` par entrée, sans `path` (serveur)

**Fichiers possédés :** `src/server/view.ts`, `src/server/app.ts` (appel de `runDetail` dans la route `GET /api/runs/:id` seulement ; grep `runDetail(` pour tout autre appelant), `web/src/api.ts` (`RunOutput`), `test/run-detail-outputs.test.ts` (neuf).

**Interfaces — produit :** `export type OutputState = 'ok' | 'absent' | 'outside' | 'extension' | 'action-absente' | 'unknown'` dans `view.ts` ; `DetailExtras.outputStates?: readonly OutputState[]` ; `runDetail` renvoie `outputs: { n: number; name: string; state: OutputState }[]` (`name` = `path.basename`, comme aujourd'hui, nettoyé comme preview ; défaut `'unknown'` si `outputStates` absent). Dans `app.ts` : une fonction locale `outputStatesOf(entry, view)` appelle `resolveRunOutput(entry.meta, String(n), registryActionOf(view, entry.meta), options.documentsFs, realRootOf)` pour chaque position (un seul `realRootCache(options.documentsFs)` par requête), `ok` si `resolved.ok`, sinon `resolved.reason` avec `not-file` ramené à `absent`. Même plafond que `MAX_RUN_OUTPUTS` pour les entrées sondées.

- [ ] **Étape 1 : écrire les tests (échouent).** `test/run-detail-outputs.test.ts` : `GET /api/runs/<id>` ;
  - le JSON sérialisé ne contient ni `path` dans `outputs[i]` ni le chemin absolu d'un fichier produit (`assert.doesNotMatch(texte, /<cwd échappé>/)` sur `outputs` seulement : `meta.outputs` brut reste dans `meta`, voir note) ;
  - un fichier présent : `{ n: 0, name: 'a.md', state: 'ok' }` ; absent : `absent` ; hors `cwd` (meta forgé) : `outside` ; `.log` : `extension` ; action retirée : `action-absente` ; entrée mal formée : `unknown` ;
  - `fs.realpath` du `cwd` appelé une seule fois pour 50 entrées (compteur sur `documentsFs`).
  Note : `runDetail` renvoie aussi `meta: entry.meta`, qui contient `outputs` en chemins absolus. Décider avec Arnaud avant le lot : soit retirer `outputs` du `meta` renvoyé (vérifier d'abord que `web/` ne le lit pas : `grep -rn "meta.outputs" web/src`), soit accepter que l'absence de `path` vise la liste `outputs` seulement. Le plan applique la première option si le grep est vide ; sinon il le signale comme bloquant.
- [ ] **Étape 2 :** `node --test test/run-detail-outputs.test.ts`. Attendu : échecs.
- [ ] **Étape 3 :** implémenter `OutputState`, `DetailExtras.outputStates`, `outputStatesOf` et le branchement ; mettre à jour `RunOutput` dans `web/src/api.ts` (`{ n; name; state: OutputState }`, type copié à l'identique avec commentaire de renvoi à `view.ts`, comme les types de documents).
- [ ] **Étape 4 :** `node --test test/run-detail-outputs.test.ts test/server.test.ts` ; `npm run typecheck` (le web casse tant que `RunDetailView` lit `output.path` : il ne le lit pas, il n'utilise que `n` et `name`). Attendu : verts.

## Lot 3 : section « Fichiers produits » (IHM) — attend la validation de la maquette

**Bloquant :** ne commencer qu'une fois la maquette `C:\dev\maquettes-m7\98\` validée par Arnaud ; reprendre son balisage et ses classes. **Bloquant aussi** : si l'aperçu en panneau (`DocumentPreview.tsx`) exige une modification pour s'ouvrir depuis le détail d'un run, l'écrire au plan de #78 et livrer cette section sans aperçu en attendant.

**Fichiers possédés :** `web/src/components/OutputRow.tsx` (neuf), `web/src/components/SubjectDocuments.tsx` (retirer `RunRow`, importer le composant), `web/src/components/DocumentIcons.tsx` (si une icône manque), `web/src/components/RunDetailView.tsx` (section `run-files` de `RunExtras` seulement), `web/src/documents.css`, `web/src/run.css` (bloc `.run-files`), tests : `test/document-model.test.ts` (étendre) et un nouveau `test/output-row-model.test.ts`.

**Interfaces :** `OutputRow` reçoit des props minimales, pas un `RunDocument` : `{ runId: string; n: number; name: string; extension: string; access: DocumentAccess; folder: string | null; busy: DocumentGesture | null; previewing: boolean; onPreview; onGesture; extra?: ReactNode }`. `RunRow` de `SubjectDocuments` devient un adaptateur : il passe `doc.head.runId`, `doc.head.n`, etc., et `extra` pour `RunLink` et `Versions` ; rendu DOM inchangé (test de rendu existant ou instantané à conserver). Pour le détail d'un run, une fonction pure `accessOfState(state: OutputState, extension: string): DocumentAccess` dans `web/src/documentModel.ts` (hors liste interdite) : `ok` donne `preview` pour `.md .txt .json`, `open` sauf `.html`, `reveal` vrai ; sinon tout faux et `reason` = l'état (`unknown` inclus). `refusalText` existant dit le motif en clair.

- [ ] **Étape 1 : écrire les tests (échouent).** `accessOfState` : `('ok','.md')` → preview/open/reveal vrais ; `('ok','.html')` → `open` faux, `reveal` vrai, `reason` nul ; `('ok','.pdf')` → preview faux, open vrai ; chacun des cinq états non `ok` → trois booléens faux et `reason` égal à l'état ; extension en majuscules traitée. Le texte de motif de chaque état non `ok` est non vide (`refusalText`).
- [ ] **Étape 2 :** `node --test test/output-row-model.test.ts`. Attendu : échec (fonction absente).
- [ ] **Étape 3 :** implémenter `accessOfState` ; extraire `OutputRow` (corps de `RunRow`, mêmes classes `doc`, `doc__*`, mêmes attributs `aria-*`) ; `RunRow` l'enveloppe. Dans `RunExtras`, remplacer le lien brut par `OutputRow` et brancher les gestes sur `openOutput`, `revealOutput`, `getOutputPreview` (les mêmes appels que `SubjectDocuments`, avec la même gestion d'erreur : extraire le hook de gestes si le code est long, dans `OutputRow.tsx`). Le lien `outputUrl` n'apparaît plus dans l'IHM ; supprimer l'import s'il est mort.
- [ ] **Étape 4 :** `node --test test/output-row-model.test.ts test/document-model.test.ts` ; `npm run typecheck` ; `npm run build`. Attendu : verts.

## Lot 4 : documentation

**Fichiers :** `docs/guide-utilisateur.md` (ligne 151 et section Documents : actions Aperçu, Ouvrir, Dans l'explorateur sur les fichiers produits d'un run ; entrées grisées avec motif ; extensions refusées, dont `.log` et `.svg`, lien brut retiré de l'IHM), `docs/PRD.md` (R14 : les fichiers produits ne sont plus des liens bruts, renvoyer à R82 ; ajouter une exigence si la numérotation en demande une), `docs/adr/0033-documents-d-un-sujet.md` (ajout bref : route `outputs/:n` revalidée, codes 403 `extension` et `outside`, 404 `action-absente`) ; pas de nouvelle ADR sauf si Arnaud tranche que le retrait de `meta.outputs` du JSON du run est structurant.

- [ ] Mettre les trois documents à jour dans le même commit que le lot 3, relire pour qu'aucun chemin d'exemple ne soit absolu.

## Vérification

- [ ] Tests de #98 : `node --test test/outputs-route.test.ts test/run-detail-outputs.test.ts test/output-row-model.test.ts test/open.test.ts test/subject-documents-route.test.ts`.
- [ ] `npm run ci` une fois, seul, veille bloquée, avant le push (règle du 24 novembre).
- [ ] Serveur de démo sur le port 4797 (`AGENTICOS_CONFIG` vers une configuration temporaire, jamais la vraie) : ouvrir un run avec des fichiers `.md`, `.pdf`, `.html` et un fichier supprimé. Vérifier en clair, en sombre et à 375 px : section « Fichiers produits » avec Aperçu, Ouvrir, Dans l'explorateur ; `.html` sans Ouvrir ; entrée grisée avec son motif ; focus clavier visible ; cibles de 44 px au tactile ; comparer à la maquette validée.
- [ ] `curl -i` sur `/api/runs/<id>/outputs/0` : `nosniff`, `no-store`, type attendu ; `.html` en `attachment` ; `curl /api/runs/<id>` : aucun chemin absolu dans `outputs`.
- [ ] Arrêter le serveur de démo et fermer le navigateur à la fin.
