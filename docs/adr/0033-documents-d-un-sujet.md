# ADR-0033 — Documents d'un sujet : sources, lecture sans copie, garde d'ouverture et filtres de la liste

Statut : Acceptée · 26 novembre 2026 · complétée le 11 décembre 2026 par ADR-0070 (racines déclarées hors `cwd`, pièces héritées par les suites)

Issue #40 (M7), décisions D75 à D78 et D90 à D97 du grilling du 26 novembre 2026, complétées par D113 à D117 après les maquettes (section finale). Précise ADR-0001, ADR-0003, ADR-0010, ADR-0015, ADR-0025, ADR-0029 et ADR-0032 sans les remplacer. Étend la garde d'ouverture de fichier de #29 (`src/server/open.ts`, `scripts/Open-File.ps1`). Prépare #76 (pièces jointes) sans la faire.

## Contexte

La page d'un sujet montre sa frise, son étape suivante et ses runs (ADR-0032). Les fichiers que ces runs ont produits n'y sont pas : il faut ouvrir chaque run, un par un, pour retrouver la spec, la mesure ou la grille écrite par l'agent. Les liens de `sujet.yaml` (`documents`, ADR-0029) s'affichent à part, sans lien avec les fichiers. La liste des sujets n'a pas de filtre : avec quelques dizaines de sujets, Arnaud ne voit plus lesquels l'attendent.

Ce qui est déjà là :

- un run fini porte `meta.outputs` : les chemins absolus des fichiers qui correspondent aux globs `outputs` de son action et ont été modifiés pendant le run (`collectOutputs`, 50 au plus, sous le `cwd` de l'action) ;
- `GET /api/runs/:id/outputs/:n` sert l'un de ces fichiers par flux, borné au `cwd` relu dans le `meta.json` du run ;
- `POST /api/runs/:id/questions/:qid/open` ouvre le fichier source d'une question avec l'application Windows par défaut : `resolveOpenable` borne le chemin aux dossiers de l'action **du registre**, refuse UNC, appareil, flux alterné et extensions hors liste blanche, puis `scripts/Open-File.ps1` revalide et ouvre ;
- `web/src/components/Markdown.tsx` rend un CR sans HTML brut (`skipHtml`, pas de `rehype-raw`).

Les contraintes restent : coquille neutre (ADR-0001), fichiers = vérité (ADR-0003), un seul écrivain par fichier et aucune écriture du serveur dans `sujets/` (ADR-0010, ADR-0029), rien de non fiable dans une ligne de commande et tout `meta.json` revalidé (ADR-0015), rien en dur (ADR-0026), serveur sur 127.0.0.1. Pendant l'observation de M5 (jusqu'au 30 novembre), `run`, `continue`, le worker, le runner et les permissions ne changent pas.

## Décision

### Ce qu'est un document (D75, D78, D91)

- **Deux sources en #40** : `lien` (une entrée `documents` de `sujet.yaml`) et `run` (un chemin de `meta.outputs` d'un run rattaché). #76 ajoutera `pj` ; aucune autre source n'est prévue.
- **Le CR n'est pas un document** : `report.md` reste dans la page du run (D91). Le panneau ne montre que les fichiers déclarés par l'action.
- **Lecture sans copie** : un document `run` est lu à l'endroit où l'agent l'a écrit, adressé par son run et sa position dans `meta.outputs`. Rien n'est copié, ni dans `runs/`, ni dans `sujets/`.
- **Jalons et prochaines étapes** : rien de nouveau. Les jalons sont les étapes sans action de la frise d'ADR-0032, avec leur état et la date de leur marque ; les prochaines étapes sont le bloc `next`. Le panneau « Documents » est le seul ajout à la page du sujet (D75).

### Le calcul : `src/subjects/documents.ts`, fonction pure

`subjectDocuments(input)` reçoit les liens du sujet, les étapes de la frise, les runs rattachés et une sonde d'accès ; elle rend la liste groupée. Le serveur prépare les entrées depuis son index et le registre, sans rien écrire. Elle ne touche pas au disque : la sonde est passée en entrée (en test, une fonction factice).

**Runs lus.** Les runs rattachés au sujet, explicites et déduits (ADR-0029) ; les ambigus non, comme la frise. Triés du plus récent au plus ancien par `createdAt`, l'ordre de l'index départageant une égalité (même tri que `timelineOf`). Seuls les **200 plus récents** sont lus (`MAX_DOCUMENT_RUNS`, même valeur que `MAX_SUBJECT_RUNS`). Au-delà, `partial: true`, `runsScanned: 200`, `runsTotal: N` : le panneau l'écrit (« documents des 200 runs les plus récents sur N ») ; une version plus ancienne n'est pas comptée, et un fichier écrit seulement par un run plus ancien n'apparaît pas. Il reste accessible depuis la page de son run.

**Chemins relus.** `meta.outputs` vient d'un `meta.json`, donnée modifiable (ADR-0015). Une entrée est gardée si c'est un texte, absolu au sens Windows (`path.win32.isAbsolute`), de 1 000 caractères au plus, sans caractère de contrôle. Les autres sont ignorées et comptées dans un avertissement (« N chemins de fichiers produits ignorés »), sans citer le chemin. Un même chemin cité deux fois par un run ne compte qu'une fois (la première position).

**Versions (D92).** Clé d'un fichier : `path.win32.normalize(chemin).toLowerCase()` (même nom, même dossier, sans casse comme Windows). Pour chaque clé, la **tête** est la version du run le plus récent qui l'a écrite ; les autres sont `older`, de la plus récente à la plus ancienne. Une seule ligne par fichier. L'interface replie les anciennes (« 3 versions ») et avertit que le disque ne garde que la dernière : les anciennes renvoient à leur run, jamais à un fichier.

**Étape d'un document.** L'étape de son run de tête : la première étape de la frise dont l'action résolue est l'action du run (règle D63 d'ADR-0032). Une action absente du parcours, ou un sujet sans frise (parcours inconnu), donne le groupe « Hors parcours ».

**Groupes, dans cet ordre** (un groupe vide n'est pas rendu) :

1. `liens` : les liens de `sujet.yaml`, dans l'ordre du fichier ;
2. `etape` : un groupe par étape de la frise qui a au moins un document, dans l'ordre de la frise ;
3. `hors-parcours`.

Cet ordre est celui de `groups` côté serveur (contrat testé). L'interface rend le groupe `liens` **en dernier**, en fin de panneau (D113) : l'ordre d'affichage est `etape`, `hors-parcours`, puis `liens`, porté par `documentModel.ts`.

Dans un groupe `etape` ou `hors-parcours`, les documents vont du plus récent au plus ancien par `createdAt` de leur tête, puis par nom.

**Plafond.** 300 documents `run` au plus (`MAX_SUBJECT_DOCUMENTS`), les têtes les plus récentes gardées ; au-delà, `truncated: true`. La sonde n'est appelée que pour les têtes gardées.

**Actions muettes (D95).** `undeclared` liste les étapes à action dont l'action du registre ne déclare aucun glob `outputs`. Le panneau l'écrit en bas (« Refinement, Recette : ces actions ne déclarent aucun fichier produit ») : c'est la liste qu'Arnaud complète chez AgentPO.

**Fichier absent ou refusé.** La sonde ne lève jamais. Un fichier absent du disque, hors des dossiers de l'action ou d'extension refusée reste une ligne du panneau, grisée, avec sa raison ; ses boutons sont désactivés, le lien vers son run reste.

### Garde d'accès à un fichier produit

Un fichier produit n'est jamais désigné par un chemin envoyé par le client : la requête donne un id de run et une position `n` dans `meta.outputs`. Le chemin lu dans le `meta.json` est revalidé contre le registre.

**`resolveRunOutput(meta, n, action, fs?)`** dans `src/server/open.ts`, utilisée par la sonde et les trois routes nouvelles :

1. `n` au motif `^\d{1,3}$` et inférieur au nombre d'entrées de `meta.outputs` ; l'entrée passe la forme ci-dessus. Sinon `unknown`.
2. `action` : l'action du **registre** dont l'id est `meta.actionId`. Absente, ou `cwd` vide : `action-absente`. Racines : `[action.cwd]` seulement. `collectOutputs` ne cherche que sous le `cwd`, les `addDirs` n'entrent pas en jeu. Jamais le `cwd` ni les dossiers du `meta.json`.
3. `resolveUnderRoots(chemin, racines, fs)` (voir plus bas) : refus lexical d'UNC et d'appareil avant tout appel au système de fichiers, sortie des racines, flux alterné, puis `realpath` du fichier et des racines, fichier ordinaire, inclusion après résolution des liens symboliques et jonctions, extension de la liste blanche.

Motifs rendus : `unknown | action-absente | absent | not-file | outside | extension` (`DocumentRefusal`). `resolveUnderRoots` garde le type existant `OpenRefusal` (`'outside' | 'extension' | 'missing' | 'not-file'`, inchangé) ; `resolveRunOutput` traduit `'missing'` en `'absent'`. La sonde rend aussi `folder` : le dossier du fichier relatif au `cwd` réel de l'action (`journal\sorties\product-spec`), `null` hors racine. Le chemin absolu ne quitte pas le serveur dans les réponses des documents.

**`resolveOpenable` ne change pas de comportement.** Son cœur devient `resolveUnderRoots(raw, roots, fs, maxLength)`, exporté : même suite de contrôles, sans le retrait de l'ancre `#`. Un nom de fichier produit peut contenir `#`, alors que le `source` d'une question porte une ancre. `resolveOpenable` retire l'ancre, borne à 500 caractères et appelle `resolveUnderRoots`. `resolveRunOutput` borne à 1 000 (la limite d'`Open-File.ps1`).

**Liste blanche élargie.** `OPENABLE_EXTENSIONS` devient `.md .txt .json .yaml .yml .csv .html .pdf .docx .xlsx .pptx .png .jpg .jpeg`. Les formats à macros (`.docm`, `.xlsm`, `.pptm`), `.svg`, `.htm`, `.hta`, `.lnk`, `.url`, `.js`, `.ps1`, `.bat`, `.cmd`, `.exe` et tout le reste restent refusés. La liste sert aussi à l'ouverture des sources de questions (#29) : une seule garde. L'expression d'`Open-File.ps1` suit, dans le même commit ; un test vérifie que les deux listes concordent. Une extension refusée laisse la ligne visible : le bilan de #40 donne à Arnaud les extensions réellement produites, à ajouter si besoin par une nouvelle décision.

**Extensions d'aperçu.** `.md`, `.txt` et `.json` seulement (`PREVIEW_EXTENSIONS`, sous-ensemble de la liste blanche).

### API

**`GET /api/subjects/:id`** gagne le champ `documents: SubjectDocuments` (contrat plus bas). Les autres champs ne changent pas. Une sonde qui échoue ne fait jamais échouer la route.

**`GET /api/subjects`** : chaque item gagne `currentStep: CurrentStep | null` et `toResume: ResumeItem[]` (filtres, plus bas). Rien d'autre ne change.

**Trois routes nouvelles**, adressées par run et position, valables pour tout run de l'index (rattaché ou non) :

| Route | Rôle | Réponses |
|---|---|---|
| `GET /api/runs/:id/outputs/:n/preview` | Texte d'un `.md`, `.txt`, `.json` pour l'aperçu | 200 `OutputPreview` ; 404 `{ error, code: 'unknown' \| 'absent' \| 'action-absente' }` ; 403 `{ error, reason: 'outside' \| 'extension' }` ; 413 `{ error, code: 'too-large', size, max }` ; 415 `{ error, code: 'no-preview' \| 'not-text' }` |
| `POST /api/runs/:id/outputs/:n/open` | Ouvrir avec l'application Windows par défaut | 202 `{ opened: true }` ; 403, 404 comme ci-dessus ; 503 ouvreur absent ; 500 lancement impossible |
| `POST /api/runs/:id/outputs/:n/reveal` | Afficher dans l'explorateur, fichier sélectionné | 202 `{ revealed: true }` ; 403, 404, 503, 500 comme `open` |

- **Contrôles communs, dans l'ordre** : id accepté (`acceptableId`, `isRunIdShape`, jamais `legacy:`) sinon 404 `unknown` ; run dans l'index sinon 404 `unknown` ; ouvreur ou révélateur configuré (routes POST) sinon 503 ; `resolveRunOutput` ; motif `not-file` rendu en 404 `absent`.
- **Aperçu** : extension hors `PREVIEW_EXTENSIONS` → 415 `no-preview` ; taille lue par `stat` après résolution, au-delà de **1 Mo** (1 048 576 octets) → 413 sans lecture ; lecture bornée à 1 Mo + 1 octet (un fichier qui grossit entre `stat` et lecture donne 413) ; décodage UTF-8 strict (`TextDecoder` `fatal`), BOM retiré ; échec de décodage ou caractère NUL → 415 `not-text`. Le serveur ne réindente pas le JSON et ne l'interprète pas. En-têtes `Cache-Control: no-store` et `X-Content-Type-Options: nosniff`.
- **Ouvrir** : `options.openFile(file)`, l'ouvreur existant (`openWithDefaultApp`, `Open-File.ps1` détaché, chemin dans `AGENTICOS_OPEN_PATH`). Pas de changement d'`openWithDefaultApp`.
- **Afficher dans l'explorateur** : nouvel ouvreur `revealInExplorer: FileOpener` dans `src/server/open.ts`, option `revealFile?: FileOpener` d'`AppOptions` et de `serve.ts` (défaut `revealInExplorer` en production, absent en test sauf fausse fonction). Il lance, comme `openWithDefaultApp`, `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File <racine>\scripts\Show-InExplorer.ps1` détaché, sans fenêtre, le chemin dans `AGENTICOS_REVEAL_PATH`, jamais en argument (ADR-0015). Le script, en ASCII, revalide comme `Open-File.ps1` (absolu local `\A[A-Za-z]:\\[^\x00-\x1f<>"|?*]+\z`, pas de `:` après le lecteur, extension de la même liste en `\z`, fichier ordinaire), puis `Start-Process -FilePath "$env:SystemRoot\explorer.exe" -ArgumentList "/select,`"$path`""`. Codes : 0, 2 refusé, 3 introuvable, 4 échec. Le « launcher » de D93 désigne ce lancement de script détaché, pas `src/server/launcher.ts` : aucune commande CLI nouvelle.
- **Route existante** : `GET /api/runs/:id/outputs/:n` (téléchargement depuis la page du run) ne change pas en #40. Elle borne encore au `cwd` du `meta.json` ; l'aligner sur `resolveRunOutput` fait l'objet d'une issue à ouvrir, hors #40.

### Sécurité

- **Pas de chemin client** : seules des positions numériques (`n` de 1 à 3 chiffres) et des ids au motif traversent l'API. Le chemin vient du `meta.json`, revalidé sous le `cwd` de l'action du registre.
- **Traversée, liens, jonctions** : inclusion lexicale avant tout accès disque, puis inclusion après `realpath` du fichier et des racines. Un lien symbolique ou une jonction qui sort du `cwd` réel est refusé (`outside`).
- **UNC et appareils** : `\\hôte\…`, `//hôte/…`, `\\?\…`, `\\.\…` refusés avant tout `stat` (un accès réseau enverrait un jeton NTLM), sauf racine UNC déclarée au registre (règle actuelle de `resolveOpenable`, inchangée). Flux alterné (`x.exe:s.md`) refusé.
- **Extensions** : liste blanche côté serveur et revalidée par chaque script ; rien d'exécutable ne s'ouvre ni ne se sélectionne.
- **Taille** : aperçu à 1 Mo ; liste à 300 documents et 200 runs ; nom affiché borné à 200 caractères.
- **Rendu** : le Markdown passe par `Markdown.tsx` avec une nouvelle prop `variant: 'document'`. Le comportement par défaut (`'report'`) ne change pas pour les CR. Dans la variante document : un H1 plus grand que le H2 (aperçu seulement, D117) ; toujours `skipHtml`, jamais `rehype-raw`, `urlTransform` par défaut (neutralise `javascript:`) ; une image n'est jamais chargée, son texte alternatif s'affiche entre crochets (pas de requête vers un hôte tiers ni vers le serveur) ; un lien non externe est rendu en texte (un `./autre.md` ne doit pas naviguer dans l'app) ; un lien externe garde `target="_blank" rel="noopener noreferrer"`. Le `.txt` et le `.json` s'affichent en nœud texte React dans un `<pre>` ; le JSON est réindenté par le navigateur si `JSON.parse` réussit, jamais évalué.
- **Données non fiables affichées** : le nom d'un fichier (base du chemin du `meta.json`, caractères de contrôle remplacés par `?`), son dossier relatif, le titre et l'URL d'un lien de `sujet.yaml` (déjà validés http ou https sans identifiants par ADR-0029, ouverts dans un nouvel onglet avec `noopener noreferrer`). Aucun message d'erreur ne cite un chemin absolu.
- **Requêtes forgées** : le serveur n'écoute que sur 127.0.0.1 ; la garde Host refuse le DNS rebinding sur toutes les routes ; les deux routes POST exigent `X-AgenticOS: 1` et une `Origin` locale si présente (garde existante). L'aperçu est un GET sans effet, sans en-tête CORS : une page tierce ne peut pas lire sa réponse.

### Filtres de la liste des sujets (D76, D94)

Le serveur calcule deux champs par sujet ; le navigateur filtre la liste (500 sujets au plus) et garde l'état dans l'URL.

**Étape courante** (`currentStepOf(timeline)`, pure) : là où en est le sujet, d'après le bloc `next` d'ADR-0032.

1. Pas de frise (parcours inconnu) : `null`.
2. Sinon, `next.principal` s'il existe (`via: 'principal'`) ; il couvre une étape `a-faire`, `a-reprendre` ou `en-cours` proposée, et l'entrée d'un sujet sans run ni marque.
3. Sinon, la première étape de `next.running` dans l'ordre de la frise (`via: 'en-cours'`).
4. Sinon, l'étape du repère `next.anchor` (`via: 'repere'`). C'est le cas d'un sujet complet, en fin de chemin, ou clos.
5. Sinon `null`.

Un sujet clos garde donc son étape courante (son repère) : le filtre `statut` le sépare.

**À reprendre** (`subjectResume(input)`, pure), D94. Une liste de `ResumeItem` ; le sujet est « à reprendre » si elle n'est pas vide. Chaque élément porte de quoi écrire sa raison sur la ligne de la liste sans second appel (D114) : `count`, `stepLabel`, `actionLabel` et le statut du run. Sur les runs rattachés (explicites et déduits, tous, sans le plafond de 200), avec les drapeaux d'envoi déjà calculés une fois par requête (`inboxFlagsOf`) :

- `questions` : run `A_REPONDRE`, non décidé (`decision` nul), sans suite (`childrenCount` 0), origine non verrouillée par un envoi, avec au moins une question ouverte (`openQuestions` du drapeau, sinon `questionsCount`). C'est la règle `awaitsAnswer` de la boîte CR (ADR-0025).
- `propositions` : run `A_VALIDER` avec au moins une proposition, non décidé, sans suite. C'est la règle `awaitsDecision`.
- `revision` : dernier run d'une chaîne cible finie dont la racine attend « Valider » ou « Classer » (`targetPending`, ADR-0031). Cette révision est une proposition à valider au sens de D94.
- `echec` : pour chaque action, le run le plus récent par `createdAt` (premier de l'ordre à égalité) est `ECHEC`, `PANNE` ou `TIMEOUT`, sans suite. Il est exclu si l'étape qui reçoit cette action a pour ruling une marque (`ruling.kind === 'marque'`). « Sans rejeu » en découle : un rejeu ou une suite porte la même action et une `createdAt` plus récente, il devient le plus récent, même en cours.
- **N'entrent pas** : CR non lus, étape principale prête à lancer (D94), `ARRETE`, `INCONNU`, `A_VALIDER` refusé, `A_REPONDRE` classé. D94 fait foi sur D76, qui citait aussi les CR non lus et l'étape principale en attente.
- **Cas limites** : sujet `clos` → liste vide (figé, ADR-0032) ; sujet sans run → vide ; parcours inconnu → `questions`, `propositions`, `revision`, `echec` calculés sans exclusion par marque, `stepId` nul. Une entrée par run et par motif, 20 au plus, les plus récentes d'abord.

**URL** : `/sujets?statut=&parcours=&etape=&q=&reprendre=1`, paramètres dans cet ordre, absents quand ils sont vides.

| Paramètre | Valeurs acceptées | Effet |
|---|---|---|
| `statut` | `actif`, `clos` | sujets de ce statut ; absent : tous, affichés comme aujourd'hui (actifs puis clos repliés) |
| `parcours` | motif `SUBJECT_ID_PATTERN` | `journeyId` égal |
| `etape` | motif `SUBJECT_ID_PATTERN` | `currentStep.stepId` égal ; permis sans `parcours`, l'interface ne propose la liste des étapes qu'après le choix d'un parcours |
| `q` | texte, espaces retirés, 100 caractères au plus | sous-chaîne, sans casse ni accents (NFD, diacritiques retirés), dans le titre, l'id ou une clé Jira |
| `reprendre` | `1` | `toResume` non vide |

Une valeur hors forme est ignorée à la lecture et retirée de l'URL à la prochaine écriture ; un paramètre inconnu est ignoré. Une valeur bien formée mais inconnue (parcours absent du registre) est gardée : la liste est vide et la puce se retire. Chaque changement réécrit l'URL par `history.replaceState`, sans entrée d'historique par frappe. La palette `Ctrl+K` ne change pas (D77).

### Articulation avec #76 et le manifeste

- **#76 (source `pj`)** ajoutera un troisième membre à l'union `SubjectDocumentEntry` (`source: 'pj'`, fichier de `sujets/<id>/pj/` adressé par son nom validé sous ce dossier, jamais par un chemin client) et un groupe `pieces-jointes`, écrits par `agenticos sujet attach`. Le web de #40 ignore sans erreur une entrée de source inconnue (branche par défaut qui ne rend rien) : #76 n'aura pas à corriger le panneau.
- **Interdit à #40** : créer un dossier `pj`, une route d'écriture ou de dépôt, un champ `contexte_sujet`, une commande `sujet attach`, ou écrire dans `sujets/` de quelque façon que ce soit.
- **Manifeste (D95)** : le panneau montre ce que les actions déclarent. AgenticOS ne modifie pas les manifestes d'AgentPO (ADR-0001) ; `undeclared` et le bilan de #40 donnent à Arnaud les globs `outputs` à ajouter chez lui (`product-spec` ne déclare que `journal/mesures.md`, `revision-spec` rien).

## Conséquences

- **Non-régression de M5** : `run`, `continue`, le worker, le runner (`claude.ts`, `script.ts`, `prepare.ts`, `outputs.ts` et `collectOutputs`), les permissions, `POST /api/runs`, le launcher et ses commandes, le format de `meta.json`, de `sujet.yaml` et d'`etapes.json` ne changent pas. Les empreintes de `test/fixtures/m5/` ne bougent pas. Aucun identifiant existant n'est renommé (`resolveOpenable`, `OPENABLE_EXTENSIONS`, `openWithDefaultApp`, `MAX_SUBJECT_RUNS`, types d'ADR-0032 compris). `GET /api/runs/:id/outputs/:n` ne change pas.
- **Ce qui change** : `src/subjects/documents.ts` et `src/subjects/resume.ts` (nouveaux) ; `src/server/open.ts` gagne `resolveUnderRoots`, `resolveRunOutput`, `PREVIEW_EXTENSIONS`, `revealInExplorer` et six extensions ; `scripts/Open-File.ps1` suit la liste ; `scripts/Show-InExplorer.ps1` est nouveau ; `app.ts` gagne trois routes, le champ `documents` du détail, `currentStep` et `toResume` de la liste ; `serve.ts` passe `revealFile`. Côté web : panneau « Documents » et aperçu sur la page du sujet, bandeau du sujet sans les plaques de documents (D115), recherche, panneau Filtres et puces de la liste, prop `variant` de `Markdown.tsx`, types d'`api.ts`, homogénéisation des pages touchées (D97). Guide utilisateur, PRD et roadmap relèvent d'un lot docs distinct du lot B, commité avec le changement visible.
- **Coût** : le détail d'un sujet fait un `realpath` et un `stat` par document de tête (300 au plus) et par racine. La liste ajoute un passage sur les runs rattachés par sujet, sans accès disque.
- **Le serveur n'écrit toujours rien dans `sujets/`**, ni ailleurs pour les documents : lecture seule, ouverture et sélection par scripts détachés.
- **Limites acceptées** :
  - le disque ne garde que la dernière version d'un fichier ; les anciennes ne s'ouvrent pas ;
  - un fichier écrit par une session interactive hors d'iZy OS n'apparaît pas ; seul ce que `collectOutputs` a vu pendant un run compte ;
  - un `cwd` d'action changé au registre rend les fichiers des anciens runs `outside` ; une action retirée les rend `action-absente`. Les lignes restent, grisées ;
  - une extension hors liste blanche reste visible mais ne s'ouvre, ni ne s'affiche, ni ne se sélectionne ;
  - au-delà de 200 runs rattachés, les documents des plus anciens manquent (`partial`) ;
  - un fichier OneDrive « en ligne seulement » s'ouvre par l'application, qui le télécharge ; l'aperçu le lit et le fait donc télécharger ;
  - l'ouverture et la sélection ne sont pas plafonnées : un clic répété ouvre plusieurs fenêtres.
- **Budget (D90)** : un seul run réel Sonnet, pour voir un document produit dans le panneau en production.

### Tests attendus

- `test/subject-documents.test.ts` (nouveau, pur) :
  - groupes `liens`, `etape` dans l'ordre de la frise et `hors-parcours` ; groupe vide omis ;
  - versions repliées sur un chemin de casse différente ; tête au `createdAt` le plus récent, ordre d'entrée à égalité ;
  - un chemin cité deux fois par un run ne compte qu'une fois ;
  - entrées de `meta.outputs` invalides ignorées avec un avertissement sans chemin (relatif, contrôle, plus de 1 000 caractères, non texte) ;
  - action portée par deux étapes : documents à la première ; sujet sans frise : tout en `hors-parcours` ;
  - 201 runs : `partial`, `runsScanned` 200 ; 301 têtes : `truncated`, sonde appelée 300 fois ;
  - sonde `absent` gardée dans la liste ; `undeclared` ; nom à caractères de contrôle nettoyé.
- `test/subject-resume.test.ts` (nouveau, pur) :
  - chaque motif de `subjectResume` ; origine verrouillée exclue ; `A_VALIDER` refusé et `A_REPONDRE` classé exclus ; `ARRETE` et `INCONNU` exclus ;
  - rejeu plus récent, même en cours, qui efface l'échec ; marque plus récente qui l'efface ; sujet clos vide ; plafond de 20 ;
  - `currentStepOf` dans ses cinq cas.
- `test/open.test.ts` (étendu) :
  - `resolveUnderRoots` avec `#` dans le nom et avec un chemin absolu ;
  - `resolveOpenable` inchangé (cas existants verts) ;
  - UNC et appareil refusés sans appel à `fs` ; nouvelles extensions admises ; `.docm`, `.svg`, `.lnk` refusées ;
  - `resolveRunOutput` : `unknown`, `action-absente`, `cwd` lu au registre et non au `meta.json`, jonction qui sort du `cwd` ;
  - listes d'`Open-File.ps1` et de `Show-InExplorer.ps1` identiques à `OPENABLE_EXTENSIONS` (lecture des scripts).
- `test/subject-documents-route.test.ts` (nouveau) :
  - aperçu 200 (`.md` avec BOM, `.json`) ; 413 à 1 Mo + 1 octet ; 415 `no-preview` et `not-text` (UTF-8 invalide, NUL) ;
  - 404 `n` hors bornes, run inconnu, id `legacy:`, fichier supprimé ; 403 `meta.outputs` hors du `cwd` du registre ;
  - `open` et `reveal` 202 avec de fausses fonctions qui reçoivent le chemin réel ; 403 sans `X-AgenticOS` ; 503 sans fonction ;
  - `GET /api/runs/:id/outputs/:n` inchangé.
- `test/subjects-server.test.ts` (étendu) : `documents` dans le détail, `currentStep` et `toResume` dans la liste, détail d'un sujet sans run et d'un sujet à parcours inconnu.
- `test/subject-filters.test.ts` (nouveau, pur, `web/src/subjectFilters.ts`) : lecture, écriture et ordre des paramètres ; valeurs hors forme ignorées ; recherche sans accents ni casse sur titre, id et clé Jira ; combinaison des filtres ; `activeFilterCount` (hors `q`) ; `clearFilter` (retirer `parcours` retire `etape`) ; `resumeText` (libellés de D114).
- `test/document-model.test.ts` (nouveau, pur, `web/src/documentModel.ts`) : phrases `partial` et `undeclared`, libellés de refus, ordre d'affichage `etape`, `hors-parcours`, `liens`, `formatJsonPreview` (réindenté si valide, tel quel sinon, jamais évalué).
- `test/document-markdown.test.ts` (nouveau, pur, `web/src/documentMarkdown.ts`) : `documentUrlTransform` neutralise `javascript:`, `isExternalHref`, `documentImageText` (« [alt] »). Un `.tsx` ne se charge pas sous `node --test` : le rendu de `Markdown` se vérifie à l'écran.
- `test/show-in-explorer.test.ts` (nouveau, Windows seulement) : codes 2 et 3 du script sur entrées refusées (variable absente, chemin relatif, UNC, extension, flux alterné, fichier absent). Le cas qui ouvre l'explorateur n'est pas lancé en test.
- Suites existantes vertes sans modification de leurs attentes : `timeline.test.ts`, `home-subjects.test.ts`, `subject-mark-route.test.ts`, `outputs.test.ts`, `run-subject.test.ts`.

## Contrat d'implémentation

Lot A (serveur) : `src/subjects/documents.ts`, `src/subjects/resume.ts`, `src/server/open.ts`, `src/server/app.ts`, `src/server/serve.ts`, `scripts/Open-File.ps1`, `scripts/Show-InExplorer.ps1`, tests serveur. Lot B (web) : `web/src/**` (dont `api.ts`, `subjectFilters.ts`, `documentModel.ts`, `documentMarkdown.ts`, `Markdown.tsx`, `SubjectView.tsx`, `SubjectsView.tsx`, composants nouveaux `SubjectDocuments.tsx` et `DocumentPreview.tsx`), `test/subject-filters.test.ts`, `test/document-model.test.ts`, `test/document-markdown.test.ts`. Guide utilisateur, PRD et roadmap : lot docs à part, hors du lot B. Aucun fichier n'est commun aux deux lots ; `api.ts` recopie les types d'API ci-dessous à l'identique.

### Types d'API (serveur, recopiés dans `web/src/api.ts`)

```ts
// --- Documents d'un sujet (src/subjects/documents.ts) ---
export type DocumentSource = 'lien' | 'run';          // #76 ajoutera 'pj'
export type DocumentRefusal = 'unknown' | 'action-absente' | 'absent' | 'not-file' | 'outside' | 'extension';

export interface DocumentAccess {
  preview: boolean;        // reason === null et extension .md, .txt ou .json
  open: boolean;           // reason === null
  reveal: boolean;         // reason === null
  reason: DocumentRefusal | null;
}

export interface DocumentVersion {
  runId: string;
  n: number;               // position dans meta.outputs de ce run
  actionId: string;
  status: RunStatus;
  createdAt: string;
  stepId: string | null;   // étape qui reçoit l'action du run, null hors parcours
}

export interface LinkDocument {
  source: 'lien';
  id: string;              // `lien:<position dans sujet.yaml>`
  name: string;            // titre, sinon l'URL
  url: string;             // http ou https, validée par ADR-0029
}

export interface RunDocument {
  source: 'run';
  id: string;              // `run:<runId de la tête>:<n>`
  name: string;            // base du chemin, contrôles remplacés par '?', 200 caractères au plus
  extension: string;       // en minuscules avec le point, '' sans extension
  folder: string | null;   // dossier relatif au cwd réel de l'action, null hors racine
  stepId: string | null;   // étape de la tête
  head: DocumentVersion;   // version du run le plus récent
  older: DocumentVersion[];// plus récente d'abord ; ne s'ouvrent pas
  access: DocumentAccess;  // calculé pour la tête seulement
}

export type SubjectDocumentEntry = LinkDocument | RunDocument;

export interface DocumentGroup {
  key: string;             // 'liens' | `etape:<stepId>` | 'hors-parcours'
  kind: 'liens' | 'etape' | 'hors-parcours';
  stepId: string | null;
  label: string;           // « Liens du sujet », libellé de l'étape, « Hors parcours »
  documents: SubjectDocumentEntry[];
}

export interface SubjectDocuments {
  groups: DocumentGroup[];
  total: number;           // documents rendus, liens compris
  runsScanned: number;     // min(runsTotal, 200)
  runsTotal: number;       // runs rattachés (explicites et déduits)
  partial: boolean;        // runsTotal > 200
  truncated: boolean;      // plus de 300 documents run
  undeclared: { stepId: string; label: string; actionId: string }[];
  warnings: string[];
}

// SubjectDetail (GET /api/subjects/:id) gagne :
//   documents: SubjectDocuments;

// --- Aperçu (GET /api/runs/:id/outputs/:n/preview) ---
export interface OutputPreview {
  runId: string;
  n: number;
  name: string;
  kind: 'markdown' | 'text' | 'json';   // .md, .txt, .json
  size: number;                         // octets sur le disque
  content: string;                      // UTF-8 décodé, BOM retiré
}
export type OutputRefusal =
  | { error: string; code: 'unknown' | 'absent' | 'action-absente' }     // 404
  | { error: string; reason: 'outside' | 'extension' }                   // 403
  | { error: string; code: 'too-large'; size: number; max: number }      // 413
  | { error: string; code: 'no-preview' | 'not-text' };                  // 415
// POST /api/runs/:id/outputs/:n/open   → 202 { opened: true }
// POST /api/runs/:id/outputs/:n/reveal → 202 { revealed: true }

// --- Filtres de la liste (src/subjects/resume.ts) ---
export interface CurrentStep {
  stepId: string;
  label: string;
  state: StepState;                              // type d'ADR-0032
  via: 'principal' | 'en-cours' | 'repere';
}
export type ResumeReason = 'questions' | 'propositions' | 'revision' | 'echec';
export interface ResumeItem {
  reason: ResumeReason;
  runId: string;
  stepId: string | null;
  stepLabel: string | null;                      // libellé de l'étape de la frise, null hors parcours
  actionLabel: string;                           // libellé de l'action du run (repli quand stepLabel est null)
  status: RunStatus;                             // statut du run (distingue ECHEC, PANNE, TIMEOUT)
  count: number;                                 // questions ouvertes, propositions ; 1 pour revision et echec
}
// SubjectItem (GET /api/subjects) gagne :
//   currentStep: CurrentStep | null;
//   toResume: ResumeItem[];        // 20 au plus, plus récent d'abord ; vide si clos
```

### Fonctions pures et serveur

```ts
// src/subjects/documents.ts
export const MAX_DOCUMENT_RUNS = 200;
export const MAX_SUBJECT_DOCUMENTS = 300;
export const MAX_OUTPUT_PATH = 1000;
export const MAX_DOCUMENT_NAME = 200;

export interface DocumentStep {
  id: string;
  label: string;
  actionId: string | null;      // action résolue (TimelineStep.action?.id), null pour un jalon
  declaresOutputs: boolean;     // l'action du registre a au moins un glob outputs
}
export interface DocumentRun {
  id: string;
  actionId: string;
  status: RunStatus;
  createdAt: string;
  outputs: readonly unknown[] | null;   // meta.outputs tel que relu, revalidé ici
}
export interface DocumentProbeResult { access: DocumentAccess; folder: string | null }
export interface DocumentsInput {
  links: readonly SubjectDocument[];    // Subject.documents (store.ts)
  steps: readonly DocumentStep[];       // [] sans frise
  runs: readonly DocumentRun[];         // tous les rattachés, plus récent d'abord (createdAt, ordre de l'index)
  probe: (head: { runId: string; actionId: string; n: number; file: string }) => DocumentProbeResult;
}
export function subjectDocuments(input: DocumentsInput): SubjectDocuments;

// src/subjects/resume.ts
export interface ResumeRun {
  id: string;
  actionId: string;
  actionLabel: string;                   // libellé de l'action du registre
  status: RunStatus;
  createdAt: string;
  childrenCount: number;
  questionsCount: number;
  proposalsCount: number;
  decided: boolean;                      // RunSummary.decision non nul
}
export interface ResumeFlags { locked?: boolean; openQuestions?: number; targetPending?: boolean } // = InboxFlags
export interface ResumeInput {
  status: SubjectStatus;
  runs: readonly ResumeRun[];            // tous les rattachés, plus récent d'abord
  flags: ReadonlyMap<string, ResumeFlags>;
  timeline: Timeline | null;             // pour stepId et l'exclusion par marque
}
export const MAX_RESUME_ITEMS = 20;
export function subjectResume(input: ResumeInput): ResumeItem[];
export function currentStepOf(timeline: Timeline | null): CurrentStep | null;

// src/server/open.ts (ajouts ; l'existant garde sa signature et son comportement)
export const PREVIEW_EXTENSIONS: readonly ['.md', '.txt', '.json'];
export const MAX_PREVIEW_BYTES = 1_048_576;
export function resolveUnderRoots(
  raw: string, roots: readonly string[], fs?: OpenFs, maxLength?: number,
): { ok: true; file: string } | { ok: false; reason: OpenRefusal };
export function resolveRunOutput(
  meta: Pick<RunMeta, 'actionId' | 'outputs'>, n: string, action: Action | undefined, fs?: OpenFs,
): { ok: true; file: string; folder: string | null } | { ok: false; reason: DocumentRefusal };
export const revealInExplorer: FileOpener;   // scripts/Show-InExplorer.ps1, AGENTICOS_REVEAL_PATH

// src/server/app.ts : AppOptions gagne
//   revealFile?: FileOpener;   // sans elle, POST …/reveal répond 503

// web/src/subjectFilters.ts (lot B)
export interface SubjectFilters {
  statut: 'actif' | 'clos' | null;
  parcours: string | null;
  etape: string | null;
  q: string;
  reprendre: boolean;
}
export const EMPTY_SUBJECT_FILTERS: SubjectFilters;
export function parseSubjectFilters(search: string): SubjectFilters;
export function serializeSubjectFilters(filters: SubjectFilters): string;   // '' ou '?statut=…&parcours=…&etape=…&q=…&reprendre=1'
export function applySubjectFilters(items: readonly SubjectItem[], filters: SubjectFilters): SubjectItem[];
export function searchKey(text: string): string;                            // NFD, diacritiques retirés, minuscules
export function activeFilterCount(filters: SubjectFilters): number;         // statut, parcours, etape, reprendre ; jamais q (compteur du bouton Filtres)
export function clearFilter(filters: SubjectFilters, key: 'statut' | 'parcours' | 'etape' | 'reprendre'): SubjectFilters;  // retirer parcours retire aussi etape
export function resumeText(item: ResumeItem): string;                       // libellé de la raison (voir « Compléments »)

// web/src/documentModel.ts (lot B, pur)
export function orderGroupsForDisplay(groups: readonly DocumentGroup[]): DocumentGroup[];   // etape, hors-parcours, puis liens
export function formatJsonPreview(text: string): string;                    // réindenté si JSON.parse réussit, sinon tel quel

// web/src/documentMarkdown.ts (lot B, pur)
export function documentUrlTransform(url: string): string;                  // neutralise javascript: comme l'urlTransform par défaut
export function isExternalHref(href: string): boolean;
export function documentImageText(alt: string): string;                     // « [alt] »

// web/src/api.ts (lot B)
export const fetchOutputPreview: (runId: string, n: number, signal?: AbortSignal) => Promise<OutputPreview>;
export const openOutput: (runId: string, n: number) => Promise<void>;
export const revealOutput: (runId: string, n: number) => Promise<void>;

// web/src/components/Markdown.tsx (lot B) : prop ajoutée, défaut inchangé
//   export function Markdown({ source, variant = 'report' }: { source: string; variant?: 'report' | 'document' })
```

## Compléments du 26 novembre 2026 (après maquettes)

Décisions D113 à D117 de l'issue #40, prises après les maquettes. Le corps de l'ADR est aligné : rien ci-dessous ne le contredit.

| Réf. | Décision | Effet sur le contrat d'implémentation |
|---|---|---|
| D113 | Page du sujet, variante A : panneau « Documents » sous la frise, fichiers rangés par étape dans l'ordre de la frise, versions repliées, liens de `sujet.yaml` **en fin de panneau**. Les jalons ne sont pas dupliqués : la frise les montre avec la date de leur marque. | Le serveur garde `liens` en premier dans `groups` (contrat testé). `SubjectDocuments.tsx` rend les groupes dans l'ordre `etape`, `hors-parcours`, `liens` (`orderGroupsForDisplay`). Les étapes sans fichier ne sont pas listées. |
| D114 | Liste des sujets, variante B : champ de recherche et bouton « Filtres » (avec compteur) qui déplie un panneau sans voile ni fenêtre modale (statut, parcours, étape courante, « à reprendre ») ; filtres actifs en puces retirables ; l'étape courante et la raison « à reprendre » s'écrivent sur chaque ligne. | URL et paramètres inchangés. Le compteur du bouton vaut `activeFilterCount` (jamais `q`). Une puce se retire par `clearFilter` ; retirer le parcours retire aussi l'étape. La liste d'étapes du panneau n'apparaît qu'après le choix d'un parcours. `ResumeItem` gagne `stepLabel`, `actionLabel`, `status` et `count` ; `ResumeRun` gagne `actionLabel`. La ligne montre la raison du premier élément de `toResume` (le plus récent), précédée du texte masqué « À reprendre : ». |
| D115 | Les liens Notion et Jira restent dans les plaques du bandeau du sujet ; le panneau Documents ne garde que les `documents` de `sujet.yaml`. | Le panneau n'affiche jamais `notion` ni `jira` (déjà vrai du calcul). `SubjectView.tsx` : `Chips` ne rend plus les `documents` du sujet, que le seul panneau montre, pour supprimer le doublon relevé par la maquette. Le bandeau garde Notion, les clés Jira et « sujet local, sans lien ». |
| D116 | Sur chaque ligne de fichier, deux pictogrammes avec infobulle (« Ouvrir dans l'application », « Afficher dans l'explorateur ») ; nom accessible complet ; cibles de 44 px au tactile. | Web seulement : `aria-label` et `title` complets, aucun libellé visible à aucune largeur. Les routes `open` et `reveal` ne changent pas. |
| D117 | Défauts retenus sans question, à contester dans la PR : aperçu en panneau latéral non modal de 680 px, plein écran sous 820 px (Échap ferme, focus rendu au nom) ; « souligné » de D93 écarté (absent de GFM, `skipHtml` retire `<u>`) ; H1 plus grand que H2 dans l'aperçu seulement (la hiérarchie générale relève de #78) ; clés Jira dans la sous-ligne de la liste, l'étape courante prenant leur colonne ; segments à 44 px au tactile et sous 560 px seulement ; une « révision à valider » compte comme proposition pour « à reprendre » ; liste blanche élargie à `.docx .xlsx .pptx .png .jpg .jpeg`. | `Markdown.tsx`, `variant: 'document'` : H1 plus grand que H2, aucune règle de souligné. `DocumentPreview.tsx` est un panneau non modal. Liste blanche et raison `revision` : déjà dans l'ADR. |

**Libellés de la raison « à reprendre » (D114)**, produits par `resumeText(item)` en texte brut :

| `reason` | Libellé |
|---|---|
| `questions` | « 3 questions à répondre » (« 1 question à répondre » au singulier) |
| `propositions` | « N propositions à valider » (« 1 proposition à valider ») ; gabarit absent des maquettes, à relire |
| `revision` | « révision à valider » |
| `echec` | « <étape> en échec, sans rejeu » (`stepLabel`, sinon `actionLabel`) ; « en panne » pour `PANNE` et « hors délai » pour `TIMEOUT` à la place de « en échec » (même réserve) |

Les libellés d'étape et d'action viennent du registre, jamais d'un `meta.json`.

**Contrat mis à jour** : `ResumeItem` et `ResumeRun` (champs ajoutés), `activeFilterCount`, `clearFilter`, `resumeText`, `orderGroupsForDisplay`, `formatJsonPreview`, `documentUrlTransform`, `isExternalHref`, `documentImageText`. `SubjectDocuments` et les routes ne changent pas.

**Écarts du plan d'implémentation mis en accord ici** : ordre des groupes (serveur inchangé, web `liens` en dernier) ; `resolveRunOutput` traduit `'missing'` en `'absent'` ; D94 fait foi sur D76 ; guide, PRD et roadmap en lot docs ; tests `document-model.test.ts` et `document-markdown.test.ts` ajoutés.

## Compléments du 26 novembre 2026 (revue finale et vérification à l'écran)

| Réf. | Décision |
|---|---|
| D124 | **`.html` non ouvrable** pour un fichier produit par un run (décision d'Arnaud, revue de sécurité) : un agent qui a lu un ticket piégé peut y mettre une ressource distante, que le navigateur chargerait en `file://` à l'ouverture. La liste `access` d'une entrée `.html` vaut `preview: false`, `open: false`, `reveal: true`, `reason: null` ; la route `POST /api/runs/:id/outputs/:n/open` répond `403 { error: 'open-blocked', reason: 'html' }`, sans chemin. « Afficher dans l'explorateur » reste actif : Arnaud ouvre le fichier sciemment. L'ouverture des sources de questions (#29) ne change pas. |
| D125 | **Risque accepté** : `.docx`, `.xlsx` et `.pptx` produits restent ouvrables (un fichier local n'a pas de Mark-of-the-Web ; une relation externe ou un chemin UNC peut déclencher une requête réseau ou l'envoi d'un hash NTLM à l'ouverture). Protection : la décision d'Arnaud de cliquer, et le fait qu'aucun agent sans accès réseau en écriture ne peut faire sortir autre chose que ce qu'il a lui-même lu. À revoir si une action produit des fichiers Office à partir de données externes non fiables. |
| D126 | **Forme d'une entrée de `meta.outputs`** : un seul prédicat, `isOutputPathShape` (exporté de `src/subjects/documents.ts`, utilisé aussi par `resolveRunOutput`) : chaîne non vide de 1 000 caractères au plus, absolue au sens Windows, **lettre de lecteur obligatoire** (`^[A-Za-z]:[\/]`), sans caractère de contrôle (C0 et C1). Un UNC, un chemin d'appareil, `\foo`, `/foo`, `C:foo` sont ignorés par la liste (comptés dans « N chemins … ignorés ») et donnent `404 unknown` à la route, avant tout accès disque. Limite : un `cwd` d'action qui serait lui-même une racine UNC ne peut plus servir de racine à un fichier produit. |
| D127 | **Performance** : `realpath(action.cwd)` est calculé une fois par requête et par `cwd` distinct (`realRootCache`), pas deux fois par document. Mesure de la revue : environ 2 s par requête pour 300 têtes avant correction. Le coût résiduel reste proportionnel au nombre de têtes (un `realpath` et un `stat` par fichier) : le plafond de 300 documents le borne. |
| D128 | **Ancien serveur, nouveau front** : entre `npm run build` et le redémarrage du serveur, l'ancien processus sert déjà le nouveau `dist`. Le front lit donc `toResume`, `currentStep` et `documents` de façon défensive (absents d'un ancien serveur : liste vide, pas de panneau) ; aucun écran blanc. |
| D129 | **URL de la liste** : une valeur hors forme est retirée dès le montage (plus strict que « à la prochaine écriture », sans effet gênant). |
| D130 | **Limites relevées, non corrigées** : l'ouverture et « Afficher dans l'explorateur » sont lancées par un processus détaché ; depuis le serveur lancé dans la session du bureau de Claude, aucune fenêtre n'a été vue au contrôle à l'écran (le script, lui, ouvre bien l'explorateur à la main). À contrôler en production. **Résolu le 27 novembre 2026** : c'était bien l'option `detached: true`. Sous la tâche planifiée du serveur (`conhost.exe --headless`), un powershell détaché sort avec le code 0 sans exécuter le script, et la route répondait 202. `launchScript` (`src/server/open.ts`) lance désormais le script sans `detached` (`unref()` suffit) ; `test/launch-script.test.ts` en fige les options. Un lien dur NTFS vers un fichier extérieur placé dans le `cwd` passe `realpath` (il faut un shell pour le créer). |

## Compléments du 26 novembre 2026 (#98 : fichiers produits d'un run)

La page d'un run reprend les actions du panneau Documents (décisions D164 à D166 de #98).

- **Route `GET /api/runs/:id/outputs/:n`** : revalidée comme `preview`, `open` et `reveal` par `resolveRunOutput`, contre le `cwd` du registre (jamais celui de `meta.json`). Refus : `403 { reason: 'outside' }` (hors du dossier de l'action, jonction ou lien sortant, lien vers un partage réseau), `403 { reason: 'extension' }` (hors liste blanche : `.log` et `.svg` produits, servis avant, ne le sont plus), `404 { code: 'action-absente' }` (action retirée du registre), `404 { code: 'absent' }` et `404 { code: 'unknown' }`. Une entrée qui n'a pas la forme d'un chemin de fichier (UNC, chemin d'appareil, relatif : D126), un `n` hors liste ou à partir de 50 (le plafond de la liste) donnent `404 unknown`, jamais `403`, avant tout accès disque. Les types servis ont un `Content-Type` fixe, `nosniff` et `no-store` ; `.html`, `.docx`, `.xlsx` et `.pptx` sont servis en `attachment`.
- **Détail d'un run** : `outputs` vaut `{ n, name, state }` avec `state` parmi `ok`, `absent`, `outside`, `extension`, `action-absente`, `unknown`. Aucun chemin absolu ; `meta.outputs` est retiré du JSON du run.
- **IHM** : une ligne commune, `OutputRow`, sert la page d'un run et le panneau d'un sujet. Le nom d'un `.md`, `.txt` ou `.json` ouvre l'aperçu (`DocumentPreview`, inchangé) ; deux pictogrammes Ouvrir et Afficher dans l'explorateur ; pas de colonne « run du … » sur la page d'un run ; la sous-ligne dit le type en mots (D164). Une ligne non disponible n'a plus de boutons : nom grisé (barré si absent ou action retirée), motif court, phrase d'explication (D165). Un `.html` disponible n'a pas de bouton Ouvrir, ni sur la page d'un run ni dans le panneau d'un sujet, et le dit (D166 ; prolonge D124). Le lien brut vers `outputs/:n` n'existe plus dans l'IHM.
- **Revue finale de #98 (durcissements)** :
  - **Garde `Sec-Fetch-Site`** (décision d'Arnaud) : sur `/api/*`, `src/server/guard.ts` refuse en `403` une requête dont `Sec-Fetch-Site` n'est ni `same-origin` ni `none` (donc `cross-site` et `same-site`), en lecture comme en écriture. L'absence d'en-tête passe (scripts, tests, outils sans navigateur). Hors `/api`, rien ne change : une navigation depuis un autre site vers le dashboard reste permise. Cela complète Host, Origin et `X-AgenticOS`.
  - **Chemins absolus par le CR** : l'affichage du CR (`runDetail`) retire la dernière section « Fichiers produits » quand elle suit le format que `appendixSections` écrit (un titre, puis des lignes `- [nom](file:///…)` seulement) ; `report.md` sur disque reste intact. Le `meta` renvoyé porte encore d'autres chemins (le `cwd` de l'action) : hors du périmètre de #98.
  - **Ouverture paresseuse** : `streamFile` n'ouvre aucun flux pour un `HEAD` (le corps serait jeté et le descripteur resterait ouvert) ; vaut aussi pour la route du transcript.
  - **Vérification à l'ouverture** : la route du fichier ouvre d'abord un descripteur, refait `realpath` du fichier, exige qu'il reste sous le `cwd` réel de l'action et compare l'identité (`fstat` du descripteur, `stat` du chemin : volume et numéro). Une différence donne `404 absent` et ferme le descripteur ; le contenu est lu dans ce descripteur. Le chemin revalidé doit aussi être égal au fichier validé (sans casse sous Windows) : un dernier composant devenu lien vers un autre fichier sous la racine donne `404 absent`. L'aperçu ouvre par la même fonction (`openVerified`) et lit dans ce descripteur seul (taille par `fstat`, lecture par `readSync`), puis le ferme.
  - **Liens vers un partage réseau** : avant tout `realpath`, `resolveUnderRoots` parcourt les composants sous la racine par `lstat` et lit les liens symboliques et jonctions par `readlink` ; toute cible UNC ou d'appareil (`\\`, `\\?\`, `\\.\`, `\??\`) est refusée en `outside` sans être suivie (un `realpath` ou un `stat` contacterait l'hôte, d'où un hash NTLM envoyé). Un lien local est suivi à son tour, 16 liens au plus. Vaut aussi pour le `source` d'une question (#29).
  - **Nom et en-têtes servis** : `filename*` vient du fichier réel validé (`.docx` réel derrière une entrée listée `.exe`), nettoyé des contrôles, caractères de format et substituts isolés (`\p{Cs}`, sinon `encodeURIComponent` lève une erreur 500). `Cross-Origin-Resource-Policy: same-origin` et `X-Frame-Options: DENY` sur tout fichier servi ; `Content-Security-Policy: default-src 'none'; sandbox` pour le texte et les images, pas pour le PDF (le lecteur du navigateur l'exige).
  - **Revue finale de #98 (dernière vague)** : `streamFile` détruit le flux quand la requête est annulée ; `stripOutputsAppendix` ne retire la section que si `meta.outputs` est non vide et accepte aussi `file://serveur/…` (UNC) ; l'aperçu qui se ferme seul ne déplace le focus que s'il était dans l'aperçu ou sur `body`.
  - **Limites connues, acceptées** : un lecteur réseau mappé ou un `subst` n'est pas détecté comme partage (la lettre de lecteur paraît locale) ; un `lstat` en `EACCES` arrête le parcours des composants (refus en `outside`) ; une course résiduelle subsiste entre le parcours par `lstat` et `realpath` (la garde à l'ouverture la réduit sans l'annuler) ; le parcours coûte un `lstat` par composant du chemin. À vérifier : la CSP `sandbox` sur les images servies seules, sous Firefox (contrôlée sous Chrome seulement).

Complétée par ADR-0044 (pièces jointes, 30 novembre 2026).
