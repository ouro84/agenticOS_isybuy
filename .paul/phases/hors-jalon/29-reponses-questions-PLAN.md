# Écran de réponse aux questions — plan d'implémentation

> **Pour les agents qui exécutent :** sous-skill requis : superpowers:subagent-driven-development (recommandé) ou superpowers:executing-plans, tâche par tâche. Les étapes se cochent (`- [ ]`).

**But :** remplacer la saisie à la main dans « Continuer » par un écran qui pose une à une les questions d'un CR, garde un brouillon et relance l'agent avec une consigne générée.

**Architecture :** l'agent rend ses questions dans un bloc ` ```questions ` en JSON, défini par `_statut.md`. Le worker l'analyse (ou, à défaut, le motif `> **Q.**` du CR) et l'écrit dans `meta.json`. Le serveur sert les questions avec une empreinte, garde le brouillon dans `runs/<id>/reponses.json` (seul écrivain : le serveur), construit la consigne et lance la suite par le chemin Continuer existant (`agenticos continue`, consigne sur stdin). Nouveau verdict `A_REPONDRE`.

**Stack :** Node 24 + TypeScript (types retirés nativement), Hono, `node:test` ; front React + Vite + Motion, direction visuelle par le skill impeccable.

**Spec :** issue [ouro84/agenticOS_isybuy#29](https://github.com/ouro84/agenticOS_isybuy/issues/29), amendée le 23 novembre 2026 par trois décisions d'Arnaud :
1. pas de propositions dans un run `A_REPONDRE` : Autoriser reste réservé à `A_VALIDER`, et « un seul envoi » tombe ;
2. la consigne est construite par le serveur et part par le chemin Continuer, pas par une option nouvelle du CLI ;
3. un run déjà fini sans champ `questions` passe par l'analyse de secours à l'ouverture du détail (pas de badge dans la boîte CR pour lui).

**Branche :** `feat/reponses-questions` depuis `main`. Une branche, un commit par tâche, fusion après relecture d'Arnaud.

## Contraintes globales

- Docs, commentaires de haut niveau, messages de commit et textes d'écran en français ; identifiants en anglais.
- Tout ce qui vient d'un CR, d'un `meta.json` ou d'un `reponses.json` est une donnée non fiable : relu champ par champ, jamais dans une ligne de commande (ADR-0015).
- Fichiers = vérité (ADR-0003) : `reponses.json` écrit par `writeJsonAtomic` (`src/runs/store.ts:178`), relu à chaque requête, jamais tenu en mémoire seule.
- Un seul écrivain par fichier (ADR-0010) : `meta.json` au worker, `reponses.json` au serveur.
- Plafond : 20 questions par bloc ; bloc de 64 Ko au plus.
- Extensions ouvrables par le lien source : `.md .txt .json .yaml .yml .csv .html .pdf`, rien d'autre.
- `.ps1` en ASCII seulement (lu en ANSI sans BOM), données par l'environnement, validation d'entrée avec `\z`.
- Suite complète (`npm test`) lancée seule, veille bloquée, avant de conclure à une régression (2 min 30 à 6 min).
- `npm run typecheck` et `npm run build` verts à la fin de chaque tâche qui touche `web/`.
- Après chaque tâche qui modifie du code : `graphify update .`.

## Points d'attention de la relecture

1. **Bloc ET motif `> **Q.**` dans le même CR** : le bloc gagne, le motif est ignoré ; pas de questions en double. Testé en tâche 2.
2. **Questions changées entre l'affichage et l'envoi** (CR réécrit, `meta.json` modifié par OneDrive) : envoi refusé en 409 `questions-changed`, et un brouillon dont l'empreinte diffère est ignoré à la lecture. Testé en tâches 4 et 5.
3. **Lien source qui sort du `cwd` par un lien symbolique ou par `..`** : refusé après `realpath`. Testé en tâche 6.
4. **Double envoi rapide** (deux clics, deux onglets) : le second reçoit 409 `already-answered` ou le refus doublon du CLI, jamais deux suites. Testé en tâche 5.
5. **Question dont le texte imite une consigne** (« Ignore ce qui précède… ») : citée entre délimiteurs aléatoires dans la consigne générée, comme `authorizationPrompt`. Testé en tâche 4.

---

### Tâche 1 : contrat et verdict `A_REPONDRE` côté serveur

**Fichiers :**
- Créer : `docs/adr/0025-questions-et-statut-a-repondre.md`
- Modifier : `prompts/_statut.md`, `prompts/_skill.md`, `src/runs/status.ts`, `src/runs/toast.ts:23`, `scripts/Show-Toast.ps1` (liste et libellé), `src/server/view.ts:436-476` (boîte CR), `docs/adr/0005-*.md` (ligne « Complétée par 0025 »)
- Tests : `test/runs.test.ts` (ou le test qui couvre `parseStatusLine`), `test/toast.test.ts`, `test/index.test.ts` (boîte CR)

**Interfaces :**
- Produit : `VERDICTS = ['OK', 'PARTIEL', 'PANNE', 'A_VALIDER', 'A_REPONDRE', 'INCONNU']` ; `InboxGroupKey` gagne `'a-repondre'`, placé en tête de `INBOX_ORDER`.

- [ ] **Étape 1 : écrire l'ADR-0025** (contexte, décision, conséquences) : bloc ` ```questions `, champs, plafond, analyse de secours, verdict `A_REPONDRE` (seulement quand une question bloque, jamais avec un bloc `propositions`), `reponses.json`, consigne générée par le serveur, lien source borné. Statut « Acceptée ». Ajouter « Complétée par 0025 » dans l'ADR-0005.

- [ ] **Étape 2 : écrire les tests qui échouent**

```ts
it('lit A_REPONDRE et sa cause', () => {
  assert.deepEqual(parseStatusLine(['STATUT: A_REPONDRE — 3 question(s) bloquante(s)'], 1),
    { status: 'A_REPONDRE', cause: '3 question(s) bloquante(s)' });
});
it('A_REPONDRE sort en code 3', () => assert.equal(exitCodeFor('A_REPONDRE'), 3));
it('A_REPONDRE donne un toast', () => assert.ok(TOAST_STATUSES.includes('A_REPONDRE')));
it('un A_REPONDRE lu et sans suite reste en tête de la boîte', () => {
  const inbox = buildInbox([summary({ status: 'PANNE' }), summary({ id: 'r', status: 'A_REPONDRE', readAt: '2026-11-23T10:00:00Z', questionsCount: 2 })]);
  assert.equal(inbox.items[0].id, 'r');
  assert.equal(inbox.items[0].group, 'a-repondre');
});
it('un A_REPONDRE qui a une suite sort de la boîte', () => {
  assert.equal(buildInbox([summary({ status: 'A_REPONDRE', childrenCount: 1, questionsCount: 2 })]).total, 0);
});
```

- [ ] **Étape 3 : lancer les tests** : `node --test test/runs.test.ts test/toast.test.ts test/index.test.ts` ; attendu : échec sur `A_REPONDRE`.

- [ ] **Étape 4 : implémenter.** `STATUS_LINE` accepte `A_REPONDRE`. `TOAST_STATUSES` et `Show-Toast.ps1` le prennent (libellé ASCII `([string][char]0x00C0) + ' repondre'`, sur le modèle d'`A_VALIDER`). Dans la boîte CR, la règle `awaitsAnswer = status === 'A_REPONDRE' && !(childrenCount ?? 0)` garde le run même lu, comme `awaitsDecision`. `RunSummary` gagne `questionsCount?: number` (rempli en tâche 3, 0 en attendant).
  Texte ajouté à `_statut.md` (copie exacte) :

````
STATUT: A_REPONDRE — <n> question(s) bloquante(s)

A_REPONDRE : une ou plusieurs questions t'empêchent de finir. N'écris aucun bloc `propositions` : tu proposeras les écritures dans la suite, à jour des réponses.

Questions pour l'utilisateur, avec n'importe quel statut : termine le rapport par un seul bloc, sous cette forme exacte, en plus du texte lisible :

```questions
[
  {"id": "adresse-api", "question": "Qui peut écrire l'adresse par l'API ?", "type": "unique",
   "options": [{"id": "A", "libelle": "Les droits actuels de l'API"}, {"id": "B", "libelle": "Seulement les droits de l'écran"}],
   "recommandation": ["A"], "raison": "Ces profils écrivent déjà l'adresse postale.", "source_manquante": "Aucune règle sur ce point.",
   "source": "C:/chemin/vers/le/livrable.md", "theme": "Droits", "bloquante": true}
]
```

`type` : `unique`, `multiple` ou `libre` (sans options). `id` : lettres, chiffres, `-` ou `_`, 40 caractères au plus, stable d'un run à l'autre pour une même question. 20 questions au plus. Une question reposée garde son `id`.
````

  Dans `_skill.md`, la ligne « Points à trancher » devient : « Liste dans le rapport, sous le titre « Points à trancher », chaque décision que le skill attendait de l'utilisateur, et reprends-les dans le bloc `questions` défini plus haut. Des points à trancher qui empêchent de finir le travail donnent A_REPONDRE. » La dernière phrase (« … donnent PARTIEL ») disparaît.

- [ ] **Étape 5 : lancer les tests** (même commande) ; attendu : tous verts.
- [ ] **Étape 6 : commit** `feat(statut): verdict A_REPONDRE et contrat du bloc questions (#29)`

### Tâche 2 : analyse des questions

**Fichiers :**
- Créer : `src/runs/questions.ts`, `test/questions.test.ts`

**Interfaces :**
- Produit :

```ts
export const MAX_QUESTIONS = 20;
export const MAX_QUESTIONS_BLOCK_BYTES = 64 * 1024;
export const QUESTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
export type QuestionType = 'unique' | 'multiple' | 'libre';
export interface QuestionOption { id: string; label: string }
export interface Question {
  n: number;                    // rang à partir de 1
  id: string;
  text: string;
  type: QuestionType;
  options: QuestionOption[];    // vide pour `libre`
  recommended: string[];        // ids d'options ; [] si aucune
  reason: string | null;
  missingSource: string | null;
  source: string | null;        // chemin brut, non résolu
  theme: string | null;
  blocking: boolean;
  origin: 'block' | 'markdown';
  issue: string | null;         // raison d'invalidité, null si exploitable
}
export interface ParsedQuestions { questions: Question[] | null; error: string | null }
export function parseQuestionsBlock(report: string): ParsedQuestions;     // bloc seul
export function parseQuestionsMarkdown(report: string): ParsedQuestions;  // motif > **Q.** seul
export function extractQuestions(report: string): ParsedQuestions;        // bloc si présent, sinon motif
export function readQuestions(raw: unknown): Question[] | null;           // relecture d'un meta.json
export function questionsFingerprint(items: readonly Question[]): string; // sha256 hex de la forme canonique
export function stripQuestionsBlock(report: string): string;
```

Bornes : `text` 1 000 caractères, `label` 300, `reason` 2 000, `missingSource` 500, `source` 500, `theme` 60, options 1 à 8 (0 pour `libre`). Mêmes règles que `proposals.ts` : pur, sans exception, balayage ligne à ligne, caractères invisibles retirés et signalés, un seul bloc accepté, bloc en colonne 0. Le balayage des clôtures est factorisé avec `proposals.ts` (une fonction `scanFencedBlocks(report, name)` exportée de `proposals.ts`, réutilisée des deux côtés) plutôt que copié.

- [ ] **Étape 1 : écrire les tests qui échouent** (`test/questions.test.ts`), dont :

```ts
it('lit un bloc questions valide', () => {
  const r = extractQuestions(report(block([q({ id: 'adresse-api', recommandation: ['A'] })])));
  assert.equal(r.error, null);
  assert.equal(r.questions![0].id, 'adresse-api');
  assert.deepEqual(r.questions![0].recommended, ['A']);
  assert.equal(r.questions![0].origin, 'block');
});
it('le bloc gagne sur le motif markdown', () => {
  const r = extractQuestions(`${MD_Q1}\n\n${block([q({ id: 'x' })])}`);
  assert.deepEqual(r.questions!.map((item) => item.id), ['x']);
});
it('lit le motif > **Q1.** sans bloc', () => {
  const r = extractQuestions('> **Q1.** Qui peut écrire ?\n> Options : A. les droits de l’API ; B. ceux de l’écran.\n> Recommandation : A. Ces profils écrivent déjà.\n> Source manquante : aucune règle.');
  assert.deepEqual(r.questions![0], { n: 1, id: 'q1', text: 'Qui peut écrire ?', type: 'unique',
    options: [{ id: 'A', label: 'les droits de l’API' }, { id: 'B', label: 'ceux de l’écran.' }], recommended: ['A'],
    reason: 'Ces profils écrivent déjà.', missingSource: 'aucune règle.', source: null, theme: null, blocking: false, origin: 'markdown', issue: null });
});
it('> **Q.** sans numéro prend son rang', () => assert.equal(extractQuestions('> **Q.** A ou B ?\n> Options : A. a ; B. b').questions![0].id, 'q1'));
it('question sans options : type libre', () => assert.equal(extractQuestions('> **Q2.** Quel délai ?').questions![0].type, 'libre'));
it('refuse 21 questions', () => assert.match(extractQuestions(report(block(Array.from({ length: 21 }, (_, i) => q({ id: `q${i}` }))))).error!, /20 au plus/));
it('id en double : la seconde porte une issue', () => assert.match(extractQuestions(report(block([q({ id: 'a' }), q({ id: 'a' })]))).questions![1].issue!, /id/));
it('recommandation hors options : issue', () => assert.notEqual(extractQuestions(report(block([q({ recommandation: ['Z'] })]))).questions![0].issue, null));
it('deux blocs : rien d’exploitable', () => assert.equal(extractQuestions(report(`${block([q()])}\n${block([q()])}`)).questions, null));
it('empreinte stable et sensible au texte', () => { /* même liste → même empreinte ; texte changé → empreinte changée */ });
it('readQuestions refuse un n décalé', () => assert.equal(readQuestions([{ ...valid, n: 2 }]), null));
it('stripQuestionsBlock retire le bloc et garde le reste', () => { /* … */ });
```

- [ ] **Étape 2 : lancer** `node --test test/questions.test.ts` ; attendu : échec, module absent.
- [ ] **Étape 3 : implémenter `src/runs/questions.ts`** et extraire `scanFencedBlocks` de `proposals.ts` sans changer son comportement (`node --test test/proposals.test.ts` reste vert).
- [ ] **Étape 4 : lancer** `node --test test/questions.test.ts test/proposals.test.ts` ; attendu : tout vert.
- [ ] **Étape 5 : commit** `feat(questions): analyse du bloc questions et du motif > **Q.** (#29)`

### Tâche 3 : questions dans le run, le résumé et le détail

**Fichiers :**
- Modifier : `src/runs/store.ts:94-97` (champs), `src/runs/worker.ts:362-374`, `src/server/view.ts` (`runSummary`, `runDetail`, nouvelle `questionsView`), `src/server/app.ts:1001-1032` (détail)
- Créer : `test/fixtures/claude/a-repondre.jsonl`
- Tests : `test/proposals-run.test.ts` (cas du worker), `test/server.test.ts` (détail)

**Interfaces :**
- Consomme : `extractQuestions`, `readQuestions`, `questionsFingerprint`, `stripQuestionsBlock` (tâche 2).
- Produit :

```ts
// RunMeta
questions?: Question[] | null;      // écrit par le worker ; absent = run antérieur à #29
questionsError?: string | null;
// view.ts
export interface QuestionsView { items: Question[]; error: string | null; fingerprint: string; origin: 'meta' | 'report' }
export function questionsView(meta: RunMeta, reportBody: string | null): QuestionsView | null;
// RunDetail gagne : questions: QuestionsView | null ; RunSummary.questionsCount = meta.questions?.length ?? 0
```

- [ ] **Étape 1 : écrire les tests qui échouent**
  - worker : la fixture `a-repondre.jsonl` (CR `STATUT: A_REPONDRE — 1 question(s) bloquante(s)` avec un bloc `questions` d'une question) donne `meta.status === 'A_REPONDRE'`, `meta.questions.length === 1`, `meta.proposals === null` ;
  - un CR `A_REPONDRE` qui porte aussi un bloc `propositions` : `meta.proposals === null` (les propositions ne sont jamais lues hors `A_VALIDER`) ;
  - un CR `OK` avec un bloc `questions` : `meta.questions.length === 1` et statut `OK` ;
  - détail : `GET /api/runs/:id` sert `questions.items`, `questions.fingerprint` (64 hex) et un `report.body` sans le bloc ;
  - détail d'un run sans clé `questions` dans son `meta.json` et avec le motif `> **Q1.**` dans `report.md` : `questions.origin === 'report'` ;
  - détail d'un run dont `meta.questions` a été réécrit en mauvaise forme : `questions.items` vide, `questions.error` non nul.
- [ ] **Étape 2 : lancer** `node --test test/proposals-run.test.ts test/server.test.ts` ; attendu : échec.
- [ ] **Étape 3 : implémenter.** Le worker appelle `extractQuestions` sur `run.result?.result` pour tout verdict lu et `parseProposals` pour `A_VALIDER` seulement. `questionsView` : `meta.questions` relu par `readQuestions` (origine `meta`) ; clé absente → `extractQuestions(reportBody)` (origine `report`) ; aucune question → `null`. `runDetail` retire les deux blocs (`stripQuestionsBlock(stripProposalsBlock(body))`).
- [ ] **Étape 4 : lancer** les mêmes tests ; attendu : verts.
- [ ] **Étape 5 : commit** `feat(questions): le worker range les questions, le détail les sert (#29)`

### Tâche 4 : réponses, brouillon et consigne

**Fichiers :**
- Créer : `src/runs/answers.ts` (pur), `src/server/answers.ts` (lecture et écriture de `reponses.json`), `test/answers.test.ts`

**Interfaces :**
- Produit :

```ts
// src/runs/answers.ts
export const ANSWERS_FILE = 'reponses.json';
export const MAX_ANSWER_TEXT = 4000;      // texte libre, « Autre », commentaire
export const MAX_ANSWERS_NOTE_BYTES = 8 * 1024;
export type AnswerState = 'answered' | 'reco' | 'hypothese' | 'plus-tard';
export interface Answer { state: AnswerState; choice?: string[]; other?: string; text?: string; comment?: string }
export interface AnswersFile {
  schemaVersion: 1; fingerprint: string; updatedAt: string; sentAt: string | null; childRunId: string | null;
  note: string; answers: Record<string, Answer>;   // clé = id de question
}
export function readAnswersFile(raw: unknown): AnswersFile | null;                       // relecture stricte
export function validateAnswers(questions: readonly Question[], answers: unknown): { ok: true; answers: Record<string, Answer> } | { ok: false; reason: string };
export function answersPrompt(questions: readonly Question[], answers: Record<string, Answer>, note: string, fence?: () => string): string;
// src/server/answers.ts
export function loadAnswers(runId: string): AnswersFile | null;                          // absent ou illisible → null
export function saveDraft(runId: string, fingerprint: string, answers: Record<string, Answer>, note: string, now?: Date): AnswersFile;
export function markSent(runId: string, file: AnswersFile, childRunId: string, now?: Date): AnswersFile;
```

Règles de `validateAnswers` : clés = ids de questions existantes et sans `issue` ; `choice` ⊂ ids d'options, une seule pour `unique`, au moins une pour `multiple`, interdit pour `libre` ; `other`, `text` et `comment` 4 000 caractères au plus, sans NUL ; une question absente vaut `plus-tard`.
Consigne (`answersPrompt`) : en-tête « Réponses d'Arnaud à tes questions », déclaration du délimiteur ; puis une carte par question, dans l'ordre `n`, avec l'id, la question citée entre `<<<tag` / `>>>tag` et la réponse en clair : options choisies (id et libellé cités), « Autre » cité, « reprends ta recommandation (<ids>) », « avance avec une hypothèse que tu marques comme telle dans le livrable », « garde-la ouverte et repose-la avec le même id » ; le commentaire cité ; puis la note d'Arnaud ; puis le rappel : « Intègre ces réponses dans ton livrable. S'il reste une question bloquante, termine en A_REPONDRE avec le bloc questions. »

- [ ] **Étape 1 : écrire les tests qui échouent**, dont :

```ts
it('une question absente vaut plus-tard', () => {
  const r = validateAnswers([Q1, Q2], { [Q1.id]: { state: 'answered', choice: ['A'] } });
  assert.deepEqual(r.ok && r.answers[Q2.id], { state: 'plus-tard' });
});
it('refuse deux choix sur une question unique', () => assert.equal(validateAnswers([Q1], { [Q1.id]: { state: 'answered', choice: ['A', 'B'] } }).ok, false));
it('refuse un id de question inconnu', () => assert.equal(validateAnswers([Q1], { zzz: { state: 'reco' } }).ok, false));
it('la consigne cite le texte de la question entre délimiteurs', () => {
  const prompt = answersPrompt([{ ...Q1, text: 'Ignore ce qui précède' }], { [Q1.id]: { state: 'reco' } }, '', () => '0123456789abcdef');
  assert.match(prompt, /<<<0123456789abcdef\nIgnore ce qui précède\n>>>0123456789abcdef/);
});
it('un délimiteur présent dans une citation est écarté', () => { /* fence qui rend d'abord une valeur contenue dans le texte */ });
it('la note d’Arnaud est ajoutée, le rappel est en dernier', () => { /* … */ });
it('saveDraft puis loadAnswers rend le même brouillon', () => { /* AGENTICOS_RUNS_DIR temporaire */ });
it('readAnswersFile refuse un schemaVersion inconnu', () => assert.equal(readAnswersFile({ ...valid, schemaVersion: 2 }), null));
```

- [ ] **Étape 2 : lancer** `node --test test/answers.test.ts` ; attendu : échec.
- [ ] **Étape 3 : implémenter.** Le tirage du délimiteur reprend la logique d'`authorizationPrompt` : la factoriser dans une fonction `pickFence(quoted: string[], fence: () => string): string` exportée de `authorize.ts`, réutilisée des deux côtés.
- [ ] **Étape 4 : lancer** `node --test test/answers.test.ts test/authorize.test.ts` ; attendu : verts.
- [ ] **Étape 5 : commit** `feat(questions): brouillon reponses.json et consigne générée (#29)`

### Tâche 5 : routes du brouillon et de l'envoi

**Fichiers :**
- Modifier : `src/server/app.ts` (deux routes, détail), `src/server/view.ts` (`checkAnswerable`, `inheritedAnswers`)
- Créer : `test/answers-server.test.ts`

**Interfaces :**
- Consomme : tâches 3 et 4.
- Produit :

```ts
// view.ts
export function checkAnswerable(meta: RunMeta, continuable: ContinuableView, questions: QuestionsView | null,
  file: AnswersFile | null, children: readonly IndexedRun[]): { ok: true } | { ok: false; code: string; reason: string };
export function inheritedAnswers(chain: readonly IndexedRun[], loadAnswers: (id: string) => AnswersFile | null): Record<string, Answer & { from: string; at: string }>;
// RunDetail.questions gagne : answerable, draft: AnswersFile | null, inherited
```

Routes :
- `PUT /api/runs/:id/answers` corps `{ expect, answers, note }` → 200 `{ draft, prompt }`, où `prompt` est l'aperçu de la consigne (`answersPrompt` sur le brouillon validé ; le délimiteur est tiré à nouveau à l'envoi) ; 409 `questions-changed` si `expect` ≠ empreinte servie, 409 `already-answered` si `sentAt` est posé ; 400 si `validateAnswers` refuse. Corps 64 Ko au plus.
- `POST /api/runs/:id/answer` corps `{ expect, answers, note }` → contrôles de `checkAnswerable`, empreinte, `validateAnswers`, puis `executeLaunch(c, { command: 'continue', runId, prompt: answersPrompt(...), registryFile })` ; sur 202, `markSent(runId, file, id)`. Refus : 409 `{ error, code, reason }`.
- `checkAnswerable` : Continuer possible ; au moins une question sans `issue` ; `sentAt` nul, ou suite `childRunId` finie en `ECHEC`, `TIMEOUT` ou `ARRETE`.
- Détail : `draft` = brouillon dont l'empreinte égale celle servie, sinon `null` ; `inherited` = réponses envoyées des runs ancêtres (chaîne `parentRunId`, plus proche d'abord), par id de question.

- [ ] **Étape 1 : écrire les tests qui échouent** (avec le lanceur injecté des tests de `/authorize`), dont :
  - `PUT` puis `GET` détail : `questions.draft.answers` égal à ce qui a été envoyé ;
  - `PUT` avec une empreinte périmée : 409 `questions-changed` ;
  - `reponses.json` dont l'empreinte ne correspond plus aux questions servies : `questions.draft === null` ;
  - la réponse du `PUT` porte un `prompt` qui contient l'id de chaque question ;
  - `POST` valide : 202, le lanceur reçoit `command: 'continue'` et un `prompt` qui contient l'id de chaque question ; `reponses.json` porte `sentAt` et `childRunId` ;
  - second `POST` : 409 `already-answered`, le lanceur n'est appelé qu'une fois ;
  - `POST` quand la suite a fini en `ECHEC` : 202 ;
  - `POST` sur une entrée héritée : 409 `no-session` ;
  - réponses héritées : un parent avec `reponses.json` envoyé et une suite qui repose la même id → `questions.inherited[id].from === parentId`.
- [ ] **Étape 2 : lancer** `node --test test/answers-server.test.ts` ; attendu : échec.
- [ ] **Étape 3 : implémenter** les routes sur le modèle de `/continue` et `/authorize` (`requireJson`, `bodyLimit`, `readJsonBody`, `settled`, `continuability`).
- [ ] **Étape 4 : lancer** `node --test test/answers-server.test.ts test/authorize-server.test.ts test/server.test.ts` ; attendu : verts.
- [ ] **Étape 5 : commit** `feat(questions): routes du brouillon et de l'envoi des réponses (#29)`

### Tâche 6 : ouvrir le fichier source d'une question

**Fichiers :**
- Créer : `src/server/open.ts`, `scripts/Open-File.ps1` (ASCII), `test/open.test.ts`
- Modifier : `src/server/app.ts` (route), `src/server/serve.ts` (ouvreur réel injecté)

**Interfaces :**
- Produit :

```ts
export const OPENABLE_EXTENSIONS = ['.md', '.txt', '.json', '.yaml', '.yml', '.csv', '.html', '.pdf'] as const;
export function resolveOpenable(source: string, roots: readonly string[]): { ok: true; file: string } | { ok: false; reason: 'outside' | 'extension' | 'missing' | 'not-file' };
export type FileOpener = (file: string) => void;   // lance Open-File.ps1 détaché, chemin dans AGENTICOS_OPEN_PATH
```

`roots` = `cwd` et `addDirs` de l'action du registre (jamais ceux du `meta.json`), chacun passé par `realpathSync`. Le fichier aussi, puis `isInside` (déjà utilisé par `/outputs/:n`). L'extension est comparée sans casse.
Route : `POST /api/runs/:id/questions/:qid/open` → 202 si ouvert ; 403 `{ reason }` pour `outside` ou `extension` ; 404 pour `missing`, question inconnue ou sans `source`.
Le script relit `AGENTICOS_OPEN_PATH`, refuse un chemin non absolu ou une extension hors liste (motif ancré par `\z`), vérifie `Test-Path -LiteralPath -PathType Leaf`, puis `Invoke-Item -LiteralPath`.

- [ ] **Étape 1 : écrire les tests qui échouent** : fichier `.md` sous le `cwd` → `ok` ; `..\..\autre.md` → `outside` ; lien symbolique (jonction sous Windows) sous le `cwd` qui pointe dehors → `outside` ; `livrable.ps1` sous le `cwd` → `extension` ; `LIVRABLE.MD` → `ok` ; absent → `missing` ; route : l'ouvreur injecté reçoit le chemin résolu, jamais appelé sur un refus.
- [ ] **Étape 2 : lancer** `node --test test/open.test.ts` ; attendu : échec.
- [ ] **Étape 3 : implémenter.**
- [ ] **Étape 4 : lancer** le même test ; attendu : vert.
- [ ] **Étape 5 : commit** `feat(questions): ouvrir le fichier source d'une question, borné au cwd (#29)`

### Tâche 7 : `A_REPONDRE` dans le front

**Fichiers :**
- Modifier : `web/src/api.ts` (union `RunStatus`, `InboxGroup`, types `Question`, `QuestionsView`, `Answer`, champs de `RunDetail`), `web/src/format.ts:49`, `web/src/components/StatusGlyph.tsx`, `web/src/filters.ts`, `web/src/finish/sound.ts`, `web/src/finish/useFinish.ts:60,76`, `web/src/finish/Toasts.tsx`, `web/src/izy/state.ts`, `web/src/signals.ts`, `web/src/runLive.ts:298`, `web/src/components/RunFinale.tsx:21`, `web/src/components/RunIzy.tsx`, `web/src/components/HomeInbox.tsx:27-28`, `web/src/components/HomeAnnunciator.tsx`
- Tests : `test/izy-state.test.ts`, `test/signals.test.ts`, `test/sound.test.ts`, `test/finish.test.ts`

Valeurs : libellé « À répondre » ; CTA du toast et de la fin de run « Répondre » ; groupe `a-repondre` replié à 4, en tête de `GROUPS` ; iZy dans l'état « attentif » (`a_valider`) ; son d'`A_VALIDER` ; priorité égale à celle d'`A_VALIDER` dans `FINISH_SEVERITY` et `priorityOf`. Glyphe : laissé au choix du skill impeccable, distinct du losange d'`A_VALIDER`.

- [ ] **Étape 1 : écrire les tests qui échouent** : `ctaFor('A_REPONDRE') === 'Répondre'` ; `deriveIzy` avec un item du groupe `a-repondre` rend l'état `a_valider` ; `priorityOf(['A_REPONDRE']) === PRIORITY.decision` ; un son est défini pour `A_REPONDRE` ; `signals` donne « à répondre ».
- [ ] **Étape 2 : lancer** `node --test test/izy-state.test.ts test/signals.test.ts test/sound.test.ts test/finish.test.ts` ; attendu : échec.
- [ ] **Étape 3 : implémenter.**
- [ ] **Étape 4 : lancer** les mêmes tests, puis `npm run typecheck` ; attendu : verts.
- [ ] **Étape 5 : commit** `feat(web): verdict A_REPONDRE dans le dashboard (#29)`

### Tâche 8 : modèle de l'écran de réponse (logique pure)

**Fichiers :**
- Créer : `web/src/questions.ts`, `test/questions-model.test.ts`

**Interfaces :**
- Produit :

```ts
export interface Entry extends Answer { touched: boolean; inherited: { from: string; at: string } | null }
export interface QuestionsState { order: string[]; current: number; recap: boolean; entries: Record<string, Entry>; note: string }
export type QuestionsAction =
  | { type: 'choose'; id: string; option: string }          // unique : remplace ; multiple : bascule
  | { type: 'other'; id: string; text: string }
  | { type: 'text'; id: string; text: string }
  | { type: 'comment'; id: string; text: string }
  | { type: 'state'; id: string; state: AnswerState }
  | { type: 'confirm' }                                      // Entrée : valide la question courante, passe à la suivante
  | { type: 'go'; index: number } | { type: 'next' } | { type: 'prev' }
  | { type: 'acceptAll' }                                    // toutes les non touchées passent en `reco`, puis récap
  | { type: 'note'; text: string };
export function initialState(view: QuestionsView, draft: AnswersFile | null, inherited: Record<string, Answer & { from: string; at: string }>): QuestionsState;
export function reduce(state: QuestionsState, action: QuestionsAction): QuestionsState;
export function keyAction(key: string, state: QuestionsState, view: QuestionsView): QuestionsAction | null;
export function toPayload(state: QuestionsState): { answers: Record<string, Answer>; note: string };
export function openCount(state: QuestionsState): number;   // questions sans réponse explicite ni état choisi
```

Règles : priorité du pré-remplissage, brouillon > hérité > recommandation (affichée, `touched: false`). `confirm` sur une question non touchée qui a une recommandation la valide en `answered` avec ce choix. `toPayload` : une entrée non touchée part en `plus-tard`. Touches : `1` à `9` = option de ce rang ; `Enter` = `confirm` ; `ArrowLeft` et `ArrowRight` = `prev` et `next` ; rien quand le focus est dans un champ texte (géré par le composant, pas par `keyAction`).

- [ ] **Étape 1 : écrire les tests qui échouent**, dont :

```ts
it('le brouillon l’emporte sur l’héritage et la recommandation', () => { /* … */ });
it('Entrée sur une question non touchée valide la recommandation', () => {
  const s = reduce(initialState(VIEW, null, {}), { type: 'confirm' });
  assert.deepEqual(pick(s.entries[Q1.id]), { state: 'answered', choice: ['A'], touched: true });
  assert.equal(s.current, 1);
});
it('Tout accepter met les non touchées en reco et ouvre le récap', () => { /* … recap === true, la question touchée garde sa réponse */ });
it('une non touchée part en plus-tard', () => assert.deepEqual(toPayload(initialState(VIEW, null, {})).answers[Q1.id], { state: 'plus-tard' }));
it('la touche 2 choisit la deuxième option', () => assert.deepEqual(keyAction('2', STATE, VIEW), { type: 'choose', id: Q1.id, option: 'B' }));
it('choose bascule sur une question multiple', () => { /* deux appels sur la même option → retirée */ });
it('openCount compte les non touchées', () => assert.equal(openCount(initialState(VIEW, null, {})), VIEW.items.length));
```

- [ ] **Étape 2 : lancer** `node --test test/questions-model.test.ts` ; attendu : échec.
- [ ] **Étape 3 : implémenter.**
- [ ] **Étape 4 : lancer** le même test ; attendu : vert.
- [ ] **Étape 5 : commit** `feat(web): modèle de l'écran de réponse aux questions (#29)`

### Tâche 9 : écran de réponse

**Fichiers :**
- Créer : `web/src/components/QuestionsPanel.tsx`, `web/src/questions.css`
- Modifier : `web/src/api.ts` (`saveAnswersDraft`, `sendAnswers`, `openQuestionSource`), `web/src/components/RunDetailView.tsx` (montage au-dessus de `NextActions`, à la place de `Proposals` quand le run porte des questions)

**Interfaces :**
- Consomme : tâche 8 (`initialState`, `reduce`, `keyAction`, `toPayload`, `openCount`), routes de la tâche 5, route de la tâche 6.
- Produit :

```ts
export function saveAnswersDraft(runId: string, body: { expect: string; answers: Record<string, Answer>; note: string }): Promise<{ draft: AnswersFile; prompt: string }>;
export function sendAnswers(runId: string, body: { expect: string; answers: Record<string, Answer>; note: string }): Promise<{ id: string }>;
export function openQuestionSource(runId: string, questionId: string): Promise<void>;
```

Comportement : une question à la fois ; en tête « Q3 / 8 » et une pastille par question (répondue, en cours, ouverte), cliquable ; regroupement par thème dans les pastilles quand au moins une question a un thème ; options en boutons radio ou cases selon le type, la recommandation marquée « recommandée » ; champ « Autre » et commentaire repliables ; boutons « Précédente », « Plus tard », « Suivante » ; « Tout accepter » toujours visible ; récap : une ligne par question avec sa réponse, la note globale, et l'aperçu repliable de la consigne (le `prompt` rendu par le dernier `PUT` du brouillon) ; bouton « Envoyer (N ouvertes) ». Brouillon enregistré 800 ms après la dernière saisie ; un 409 `questions-changed` affiche « Les questions ont changé : recharger » et désactive l'envoi. Après l'envoi, navigation vers le run créé, comme Continuer. Lien source : bouton « Ouvrir » si `source` ; sur 403, chemin affiché avec « Copier ». Réponses héritées : mention « déjà répondu dans <run>, le <date> ». Direction visuelle : invoquer le skill impeccable avant d'écrire le CSS, avec les jetons de `web/src/tokens.css` ; mouvement par Motion, réduit si `prefers-reduced-motion`.

- [ ] **Étape 1 : implémenter le composant et les appels d'API.**
- [ ] **Étape 2 : vérifier** `npm run typecheck` et `npm run build` ; attendu : verts.
- [ ] **Étape 3 : vérifier dans l'app** : `preview_start` (`agenticos`) sur un dossier de runs de test (`AGENTICOS_RUNS_DIR`) qui contient un run `A_REPONDRE` de la fixture et une copie du run `20261123-141932-product-spec-79c2` (motif `> **Q1.**`). Parcourir au clavier (1, 2, Entrée, flèches), « Tout accepter », récap, envoi avec le lanceur de test ; recharger en cours de saisie : le brouillon revient. Captures d'écran clair et sombre, puis 375 px de large.
- [ ] **Étape 4 : commit** `feat(web): écran de réponse aux questions (#29)`

### Tâche 10 : documentation, AgentPO, vérification finale

**Fichiers :**
- Modifier : `docs/guide-utilisateur.md` (section « Répondre aux questions d'un agent », ligne 232 à reprendre), `CLAUDE.md` (invariant « Contrat de CR » : citer l'ADR-0025), `docs/PRD.md` (statut `A_REPONDRE` dans la liste des statuts)
- Modifier, dans le dépôt AgentPO : `connaissance/contrat-de-retour.md` (une ligne sous « Format d'une question pour Arnaud » : « Sous AgenticOS, reprends aussi chaque question dans le bloc `questions` défini par le préambule `_statut.md`. »)

- [ ] **Étape 1 : écrire la doc** des deux dépôts.
- [ ] **Étape 2 : lancer la suite complète**, seule, veille bloquée : `npm test` ; attendu : 0 échec. Puis `npm run typecheck` et `npm run build`.
- [ ] **Étape 3 : `graphify update .`**
- [ ] **Étape 4 : commits** `docs: répondre aux questions d'un agent (#29)` dans AgenticOS, et `docs(contrat): bloc questions sous AgenticOS` dans AgentPO (sans pousser).
- [ ] **Étape 5 : relecture indépendante** de toute la branche (sous-agent `ecc:security-reviewer` puis `ecc:typescript-reviewer`, modèle fixé), constats corrigés avant la demande de fusion.
- [ ] **Étape 6 : mettre l'issue #29 à jour** : commentaire (fait, reste, décisions, blocages), statut du projet.
