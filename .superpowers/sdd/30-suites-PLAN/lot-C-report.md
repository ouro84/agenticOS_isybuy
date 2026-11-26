# Rapport du lot C (#30) : serveur

Statut : DONE_WITH_CONCERNS (réserves en fin de rapport). Rien de commité.

## Fichiers touchés

Source : `src/server/index.ts`, `marks.ts`, `app.ts`, `launcher.ts`, `view.ts`. `answers.ts` (serveur) inchangé (rien à y ajouter).
Tests nouveaux : `test/server-send.test.ts` (19), `test/marks-accepted.test.ts` (4), `test/index-sends.test.ts` (5). Aucun test existant modifié.

## Routes et codes

- `POST /api/runs/:id/send` `{ target, expect }` (4 Ko, aucun autre champ) : 202 `{ id }` ; 400 corps ; 404 run, action inconnue ou sans paramètre `questions` ; 409 `{ error, code, reason }` avec `code` parmi `not-final` (ajout), `no-question`, `questions-changed`, `locked` (+ `targetRunId`), `refused`, `already-answered`, `cli-refused`, doublon (`runId`, sans `code`) ; 413 `prompt-too-long` ; 429 LaunchGate ; 503. Ordre : no-question, questions-changed, locked, refused/already-answered, ids ouverts vides (no-question), taille. Questions lues dans `meta.questions` seulement ; `paramsForSend` appliqué.
- `launcher` : `{ command: 'send-questions'; actionId; originRunId; expect; registryFile }` → `[cli, 'run', actionId, '--questions-from=<id>', '--expect=<h>', '--detach', '--registry', file]`. Code 2 « Envoi impossible : … » → 409 `cli-refused` ; code 4 → 409 `runId`.
- `POST /api/runs/:id/decision` : `{ outcome: "accepted" }` ou `"refused"`. `accepted` : 409 `not-a-target` (y compris une suite), `superseded`, `running`, `failed`, `already-decided` ; 200 `{ id, decision: { outcome: 'accepted', at } }`, idempotent. `refused` sur une racine cible : bypass de `checkDecidable` (quel que soit le verdict), 409 `already-decided` si `accepted`, `already-authorized` si suite autorisée, `running` si la chaîne tourne. `DELETE` : retire toute marque, sans précondition sur une racine cible.
- `PUT /answers`, `POST /answer` : 409 `sent` pendant le verrou ; questions traitées exclues de `validateAnswers`/`answersPrompt` (empreinte inchangée).
- `POST /api/runs` d'une action à paramètre `questions` : 409 (message « questions-only », sans `code`). Rejouer une cible : 409 `not-replayable`.
- `GET /api/actions` : `questionsOnly: true` sur ces actions seulement (champ absent sinon).

## Forme JSON ajoutée au détail d'un run (`GET /api/runs/:id`, valeurs vides si hors envoi, y compris entrées héritées)

```
send: {
  compatible: { id, label }[],            // run final avec question exploitable, sinon []
  preview: { count, withDraft, bytes } | null,
  lock: { locked: boolean, targetRunId: string | null, state: 'validated'|'reopened'|'running'|'to-validate' | null },
  warnings: string[]                      // ajout : envoi écarté (empreinte), origine introuvable
},
questionStates: Record<id, { state: 'treated'|'sent'|'untreated'|'open', targetRunId?, summary? }>,
sends: { rootId, state, createdAt, sentIds }[],     // du plus ancien au plus récent
target: null | { originRunId, rootRunId /* ajout */, state, treated: {id, summary}[], validatable: true | 'superseded'|'running'|'failed'|'already-decided', warnings: string[] /* ajout */ }
```
`target` est servi sur chaque run de la chaîne (racine et suites) ; Valider/Classer visent `rootRunId`. `questions.answerable` vaut `{ ok: false, code: 'sent', reason }` pendant le verrou. `validatable` vaut `true` si déjà validé.

## Choix

- Cible = racine (sans `parentRunId`), `questionsFrom` valide, instantané qui déclare un paramètre `questions` (`sendOriginOf` dans `index.ts`) : un run ordinaire avec `questionsFrom` à la main n'est ni cible ni verrou (test).
- Index : `targetsOf(origin)`, `chainOf(root)`, événement `updated` sur l'origine quand un run de la chaîne ou la marque de la racine change ; `questionsFrom` mal formé → erreur d'index `<id>/questionsFrom`.
- Un envoi dont l'empreinte ne colle plus aux questions du meta d'origine est écarté (pas de verrou) avec avertissement sur les deux détails.
- État de révision lu dans la marque de la racine (`entry.marks`), pas `decisionOf` : « Autoriser » puis « Valider » passe (test).
- `superseded` se juge sur les cibles liées par l'index (empreinte non comparée). Ordre de validation : not-a-target, accepted (succès), superseded, running, failed, already-decided.
- Boîte CR : `buildInbox(summaries, flags?)`, drapeaux `locked`, `openQuestions`, `targetPending` calculés par `inboxFlagsOf` ; sans drapeaux, comportement identique. Dernier run de la chaîne cible finie sans marque : dans la boîte, lu ou non (inclut une chaîne rouverte par échec).
- `MarksStore.accept` ajouté ; `decide(id, true)` refuse d'écraser une marque `accepted`.

## Écarts et réserves

- `typecheck` : une erreur dans le test du lot B `test/run-questions-from.test.ts(252,34)` (`string | undefined`), pas dans mes fichiers.
- Code d'erreur `not-final` ajouté (origine non finale), non listé au brief. `questions-only` n'a pas de champ `code`.
- Le CLI (lot B) n'est pas appelé : lanceur simulé. Le décompte `unread` de la page sujet n'utilise pas les drapeaux d'envoi.
- Tests lancés : server-send, marks-accepted, index-sends + server, marks, index, answers, answers-server, launcher, authorize-server, registry-server, subjects-server, todo-server : tous verts.

## Corrections de revue

1. `POST /api/runs` d'une action à paramètre `questions` : 409 avec `code: 'questions-only'` (comme `not-replayable`). Test.
2. Cible dont l'envoi est écarté (empreinte qui ne colle plus, origine introuvable) : `target` reste servi avec `validatable: 'stale'` et ses avertissements ; `accepted` → 409 `not-a-target` (`checkValidatable` exige que l'envoi soit dans `originSends`) ; hors boîte au titre de D56. `questionsFrom` rejeté : `target` null, `not-a-target`. Tests.
3. `unread` de `GET /api/subjects` : `buildInbox(..., inboxFlagsOf(index.list(), sendIndex))`. Test (origine verrouillée exclue, cible à valider comptée).
4. `superseded` : comparaison par `Date.parse(createdAt)`, puis position dans l'ordre de l'index à date égale ; calculé sur les envois retenus (les écartés ne supplantent rien). Test avec décalage horaire.
5. Marque `accepted` sur un run non racine : refus (`refused`) → 409 `already-decided` avant tout autre contrôle (plus de 503). Test. `marks.ts` inchangé.
6. `questionsFrom.runId` égal au run lui-même : `sendOriginOf` rend null (ni cible ni lien), erreur d'index `<id>/questionsFrom`. Test.
7. Classer une racine cible pendant qu'une suite tourne : 409 `running`, gardé (déjà testé).

Tests : `server-send` 23, `marks-accepted` 4, `index-sends` 5 ; server, marks, index, answers, answers-server, launcher, authorize-server, subjects-server, todo-server verts. Typecheck vert.
