# ADR-0032 — Timeline d'un sujet : état des étapes, marques et étape suivante

Statut : Acceptée · 26 novembre 2026

Issue #39 (M7), décisions D61 à D73 du grilling du 26 novembre 2026. Précise ADR-0002, ADR-0003, ADR-0009, ADR-0010, ADR-0011, ADR-0012, ADR-0015, ADR-0025, ADR-0029 et ADR-0031 sans les remplacer. Remplace la règle D18 de l'étape suivante (`nextStep`, calculée par le web depuis #37).

## Contexte

La page d'un sujet liste les étapes de son parcours avec le dernier run de chacune (ADR-0029). L'étape suivante est calculée par le web (`web/src/subjectModel.ts`, `nextStep`, règle D18) dans l'ordre de la liste, sans lire `apres` : les retours et les cycles n'y comptent pas, un jalon ne se passe jamais, une étape faite hors d'iZy OS ou inutile ne se déclare nulle part, et l'étape de révision de la spec ignore l'état de son envoi (ADR-0031). L'accueil refait le même calcul pour « Ensuite ».

Le critère de sortie de M7 est qu'Arnaud reprenne un sujet à l'étape où il l'avait laissé. Il faut donc un état par étape qui dise la vérité, une façon de marquer une étape à la main, et une étape suivante qui suive le graphe du parcours. Les contraintes restent : coquille neutre (ADR-0001), un seul chemin d'exécution par le CLI (ADR-0002), fichiers = vérité (ADR-0003), un seul écrivain par fichier (ADR-0010), rien de non fiable en ligne de commande (ADR-0015), rien en dur (ADR-0026). Pendant l'observation de M5 (jusqu'au 30 novembre), `run`, `continue`, le worker, le runner et les permissions ne changent pas.

## Décision

### Un seul calcul, côté serveur

- **Module `src/subjects/timeline.ts`**, fonction pure `subjectTimeline(input)`. Entrées : le parcours résolu (`resolveJourneys`), les actions du registre du serveur, le sujet (titre, clés Jira, statut), les runs rattachés (résumés de l'index), les envois dont la racine est un run rattaché, les marques relues d'`etapes.json`. Sortie : une entrée par étape (état, ce qui fait foi, rappel, gestes possibles) et le bloc `next` (repère, étape principale, secondaires, retours).
- **Les deux routes l'appellent** : `GET /api/subjects/:id` (frise de la page du sujet) et `GET /api/subjects` (« Ensuite » des tuiles de l'accueil). Le web ne calcule plus d'état ni d'étape suivante : `nextStep` et `isStepDone` sont retirés, `homeSubjects.ts` met en phrase le bloc `next` reçu.
- **Le serveur prépare les entrées depuis son index**, sans rien écrire : runs rattachés (`attachmentOf`), envois (`sendViewOf`, `sendStateOf`, filtre d'empreinte d'`originSends`), marques (`etapes.json`, lu avec `sujet.yaml`).

### Les runs d'une étape (D61, D63)

- **Runs comptés** : les runs rattachés au sujet, explicites et déduits (ADR-0029) ; les ambigus non. Les suites de Continuer et les cibles d'envoi en font partie : elles portent l'action de leur étape et héritent du sujet ou le déduisent par leurs paramètres.
- **Étape d'un run** : la première étape de la liste dont l'action résolue est celle du run. Une action portée par deux étapes ne donne ses runs qu'à la première (règle de #36, D63).
- **Run qui fait foi** : le plus récent par `createdAt` parmi les runs de l'étape ; à date égale, l'ordre de l'index. `createdAt` et non `startedAt` : un run en file n'a pas encore de début, et c'est la même date qui se compare aux marques. Une suite autorisée `OK` après un `A_VALIDER` est plus récente que lui : l'étape est faite.

### L'état d'une étape (D62)

Cinq états : `a-faire`, `en-cours`, `fait`, `a-reprendre`, `sans-objet`. Pour une étape à action sans paramètre `questions`, l'état vient du run qui fait foi :

| Run qui fait foi | État | Rappel (`note`) |
|---|---|---|
| aucun | `a-faire` | — |
| `EN_COURS` (file comprise) | `en-cours` | — |
| `OK` | `fait` | — |
| `PARTIEL` | `fait` | `partiel` |
| `A_VALIDER` sans refus | `fait` | `propositions-a-decider` |
| `A_VALIDER` refusé | `a-reprendre` | `propositions-refusees` |
| `A_REPONDRE` | `a-reprendre` | `questions-a-repondre` |
| `ECHEC`, `TIMEOUT`, `ARRETE`, `PANNE`, `INCONNU` | `a-reprendre` | `echec` |

- **Refus d'un `A_VALIDER`** : la marque `decision: { outcome: 'refused' }` du `marks.json` de ce run, que l'index expose en `decision` du résumé (`RunSummary.decision.outcome === 'refused'`). Une suite autorisée est un run plus récent : elle fait foi à sa place.
- **Jalon** : `a-faire` sans marque ; sinon l'état de sa marque.
- Une marque peut l'emporter sur le run (voir « Marque contre run »).

### L'étape de révision : action à paramètre `questions` (D68)

- **L'état vient du dernier envoi**, pas des runs. Envois de l'étape : les racines de chaîne cible (ADR-0031) rattachées au sujet dont l'action est celle de l'étape et dont l'empreinte colle encore (une cible écartée par `originSends` ne compte pas). Le dernier par `createdAt` fait foi. Correspondance : `running` → `en-cours` ; `to-validate` → `fait`, rappel `revision-a-valider` ; `validated` → `fait` ; `reopened` → `a-reprendre`, rappel `revision-rouverte`.
- **Ce qui fait foi** porte l'id du run d'origine, l'id de la racine cible et celui du run le plus récent de la chaîne : la frise renvoie au run qui porte les questions (« Envoyer à… ») et à la cible (« Valider la révision »), sans bouton dupliqué.
- **Jamais lancée par la frise.** Sans envoi, l'étape est `a-faire` ; son lien d'origine est le run qui fait foi le plus récent parmi les étapes de son `apres` qui porte au moins une question exploitable (`questionsCount > 0`). Sans un tel run, il n'y a rien à réviser : l'étape n'est pas proposée et se traverse (voir plus bas).

### Marque contre run (D65)

- **Comparaison** : la date `at` de la marque contre la `createdAt` du run qui fait foi (pour une étape de révision, la `createdAt` la plus récente de la chaîne du dernier envoi). Un run créé après la marque, ou à la même date, l'emporte ; sinon la marque. Un run créé après une marque, c'est un travail relancé après la déclaration : il dit l'état réel.
- **Toute étape** se marque, jalon ou étape à action. `fait` donne l'état `fait` sans rappel ; `sans-objet` donne `sans-objet`. « Annuler » retire la marque : l'état revient au run, ou à `a-faire`.
- **La marque reste visible** même quand un run plus récent l'emporte, pour qu'on puisse l'annuler.

### Le repère et l'étape suivante (D66)

- **Date de l'événement « fait »** d'une étape à l'état `fait` : fin du run qui fait foi (`endedAt`, sinon `createdAt` si la fin est illisible) ; pour une marque, son `at` ; pour une révision, la fin du run le plus récent de la chaîne du dernier envoi. La validation de la révision n'est pas la date retenue : c'est une décision, pas le travail.
- **Repère** : l'étape à l'état `fait` dont l'événement est le plus récent ; à date égale, la plus loin dans la liste. Une étape `sans-objet`, `en-cours` ou `a-reprendre` n'est jamais repère : seul l'état courant compte, pas un « fait » passé.
- **Successeurs** d'une étape : les étapes qui la citent dans `after`. **En avant** : plus bas dans la liste. **Retours** : à son rang ou plus haut (une étape qui se cite elle-même est un retour).
- **Candidats** : les successeurs en avant du repère ; sans repère, l'entrée du parcours. On parcourt les candidats dans l'ordre de la liste :
  - `sans-objet` : non proposé, traversé (ses successeurs en avant deviennent candidats) ;
  - `fait` : non proposé, traversé ;
  - révision sans envoi ni run d'origine : non proposée, traversée ;
  - `a-faire`, `a-reprendre`, `en-cours` : proposé, pas traversé.
  Le parcours en avant ne revient jamais en arrière dans la liste : il se termine même avec des cycles.
- **Principale** : le premier candidat proposé. **Secondaires** : les autres, dans l'ordre de la liste. **Retours** : les retours du repère, sauf `sans-objet`, avec leur état (une étape faite se relance) ; dessinés en arc annoté (« retour depuis Refinement »), jamais déroulés.
- **Geste** de chaque proposition : `lancer` (étape à action `a-faire` ou faite, lancement direct possible) ; `formulaire` (même cas, un paramètre requis sans valeur) ; `reprendre` (`a-reprendre` : Rejouer et Continuer) ; `marquer` (jalon) ; `envoyer` (révision : lien vers le run d'origine) ; `attendre` (`en-cours`, lien vers le run).
- **Étapes en cours** : listées à part dans `next.running`, qu'elles soient candidates ou non. Elles ne déplacent pas le repère. L'accueil dit « en cours » avant « Ensuite ».
- **Cas limites** :
  - repère sur la dernière étape, ou tous les candidats faits : pas de principale ; `end: 'complete'` si toutes les étapes sont `fait` ou `sans-objet`, sinon `end: 'end-of-path'` (des étapes restent à faire hors du chemin, la frise les montre) ; les retours restent proposés ;
  - aucun repère : l'entrée est candidate ; une entrée jalon propose « Marquer fait » (D70) ;
  - sujet `clos` : états et repère calculés, frise en lecture seule : ni principale, ni secondaires, ni retours, ni lancement, ni Rejouer, `end: 'closed'` ; le marquage est refusé (voir plus bas). Rouvrir un sujet reste une modification de `sujet.yaml` à la main ;
  - parcours inconnu du registre : pas de frise (`timeline: null`), comme `journeyMissing` aujourd'hui.

### Les marques : `sujets/<id>/etapes.json` (D64)

- **Forme** : `{ "schemaVersion": 1, "marks": { "<stepId>": { "state": "fait" | "sans-objet", "at": "<ISO>" } } }`. Clé : id d'étape au motif `SUBJECT_ID_PATTERN`. 100 entrées au plus, 16 Ko au plus.
- **Lecture** comme `sujet.yaml` : dossier ou fichier lien symbolique ou jonction refusé, taille bornée avant lecture, UTF-8 strict (BOM accepté, UTF-16 refusé avec un message), JSON. Fichier absent : aucune marque. `schemaVersion` autre que 1, racine ou `marks` mal formés, fichier illisible : aucune marque, un avertissement sur la page du sujet. Entrée mal formée (état inconnu, `at` illisible, clé hors motif) : ignorée avec un avertissement.
- **Revalidation contre le parcours** : par `subjectTimeline`. Une marque d'étape inconnue du parcours courant est ignorée avec un avertissement, sans être retirée du fichier : elle revient si l'étape revient.
- **Seul écrivain** : la commande `agenticos sujet marquer` (ADR-0010). Le serveur, le worker et `sujet new` ne l'écrivent jamais. Ce fichier ne se modifie pas à la main.

### La commande `agenticos sujet marquer`

- **Formes** : `agenticos sujet marquer [--registry <fichier>] <id> <etape> fait|sans-objet` et `agenticos sujet marquer --annuler [--registry <fichier>] <id> <etape>`. Positionnels seulement pour l'id, l'étape et l'état ; nombre exact attendu.
- **Contrôles, dans l'ordre** (rien d'écrit au premier refus) :
  1. formes : id de sujet et id d'étape au motif, état `fait` ou `sans-objet`, ou `--annuler` sans état ;
  2. sujet lisible (`readSubject`) ;
  3. sujet `actif` : un sujet `clos` est figé, son marquage est refusé (y compris `--annuler`) ;
  4. registre chargé, parcours du sujet connu, étape dans ce parcours ;
  5. sous le verrou des sujets : `etapes.json` relu ; illisible ou d'une autre `schemaVersion` → refus, jamais écrasé ; plafond de 100 entrées atteint par une étape nouvelle → refus.
- **Écriture** : sous le verrou, relecture, modification, écriture atomique (`writeTextAtomic`), libération. `fait` ou `sans-objet` écrit toujours une nouvelle date `at` (marquer à nouveau sert aux cycles). `--annuler` sur une étape sans marque n'écrit rien. Les entrées valides des autres étapes sont réécrites telles quelles, celles d'étapes inconnues comprises ; les entrées mal formées tombent.
- **Verrou** : nouveau verrou nommé `subjects` de `src/runs/lock.ts` (pipe `agenticos-subjects-<empreinte du dossier des sujets>`), distinct de la file (ADR-0011) pour qu'un marquage n'attende jamais un lancement. Attente de 5 s : l'écriture dure quelques millisecondes.
- **Sorties** (ADR-0009) : `0` marque écrite ou déjà absente, ligne `Marque <id> <etape> fait|sans-objet|annulée` sur stdout ; `2` erreur d'usage ou précondition non remplie, un refus de précondition commençant par « Marquage impossible : » ; `1` verrou non obtenu ou écriture impossible.
- **Aide du CLI** mise à jour ; `sujet` gagne cette sous-commande, rien d'autre ne change.

### Le serveur

- **Routes** : `POST /api/subjects/:id/steps/:step/mark` avec `{ "state": "fait" | "sans-objet" }` et rien d'autre ; `DELETE /api/subjects/:id/steps/:step/mark` sans corps. Derrière la garde Host/Origin existante.
- **Pré-contrôles** (le CLI refait les siens et fait foi) : index des sujets ou lanceur absent → 503 ; id ou étape hors motif → 404 ; sujet illisible → 422 ; introuvable → 404 ; `clos` → 409 `closed` ; parcours inconnu ou étape absente du parcours → 404 `unknown-step` ; corps invalide → 400 ; étape dont le run qui fait foi ou le dernier envoi est en cours → 409 `running` (une marque posée pendant un run cacherait son issue).
- **Lancement** par le launcher : nouvelle commande `subject-mark`, sans shell, arguments en tableau, `--` avant les positionnels : `sujet marquer [--annuler] --registry <fichier> -- <id> <etape> [fait|sans-objet]`. Elle passe par `LaunchGate` (429 au-delà de 4 lancements en vol) ; comme `subject-new`, son résultat n'est jamais attendu dans l'index des runs.
- **Traduction** : code 0 → 200 `{ id, step, mark }`, `mark` relu dans `etapes.json` après la sortie du CLI (`{ state, at }`, ou `null` après annulation) ; code 2 avec « Marquage impossible : » → 409 `cli-refused` avec le message ; autre code 2 → 400 ; code 1, délai dépassé → 503.
- **Lecture** : `SubjectIndex` lit `etapes.json` avec `sujet.yaml` ; la signature `stat` du dossier inclut ce fichier, pour que la liste voie une marque nouvelle. Le serveur n'écrit toujours rien dans `sujets/` (ADR-0029).

### Lancer, reprendre et marquer depuis la frise (D67, D69 à D71)

- **Lancement direct (D70)** : le bouton principal d'une étape à action `lancer` demande une confirmation d'une ligne (« Lancer Refinement sur IDT-… ? »), puis appelle la route existante `POST /api/runs` avec `{ actionId, params, subjectId }`. `params` sont les valeurs de préremplissage calculées par le serveur (`expandStepParams`, seuls `{{sujet.titre}}` et `{{sujet.jira}}`, D67) ; elles repassent `prepareLaunch` et `resolveParams` comme une saisie, puis le CLI refait tout. Aucune route nouvelle.
- **Quand ouvrir le formulaire** : un paramètre `required` de l'action sans valeur préremplie non vide ni `default` donne le geste `formulaire` (la liste `missing` le nomme). Un 400 au lancement direct affiche l'erreur et un lien vers le formulaire prérempli (arbitrage du 26 novembre). Un 409 de doublon montre le run en cours.
- **Autres étapes à action (D71)** : « Lancer… » ouvre le formulaire prérempli ; une étape déjà lancée offre aussi Rejouer et Continuer sur son dernier run.
- **Reprise (D69)** : « Rejouer » appelle `POST /api/runs/:id/replay` sur le dernier run de l'étape (sujet hérité selon ADR-0029, refus affichés tels quels). Offert si ce run est fini, son action présente au registre, lançable et sans paramètre `questions`. « Continuer… » est un lien vers le CR de ce run, ancre `#continuer` qui ouvre la zone Continuer ; la page du run dit si la suite est possible.
- **Jalon (D70)** : « Marquer fait » appelle la route de marque. Toute étape offre « Marquer fait », « Sans objet » ou « Annuler la marque » selon son état.

### Chargement du registre (D63)

- `resolveJourneys` signale par un avertissement une action résolue portée par deux étapes d'un même parcours : « étape « b » du parcours « p » : action « x » déjà portée par l'étape « a », ses runs vont à « a » ». Le parcours reste valide. Le CLI `run` ne change pas.

### Données exposées

```ts
type StepState = 'a-faire' | 'en-cours' | 'fait' | 'a-reprendre' | 'sans-objet';
type StepNote = 'partiel' | 'propositions-a-decider' | 'revision-a-valider'
  | 'propositions-refusees' | 'questions-a-repondre' | 'revision-rouverte' | 'echec' | null;
type Gesture = 'lancer' | 'formulaire' | 'reprendre' | 'marquer' | 'envoyer' | 'attendre';

interface TimelineStep {
  id: string; label: string; after: string[];
  kind: 'action' | 'jalon';
  action: { id: string; label: string; questionsOnly: boolean } | null;
  declaredAction: string | null; reason: 'absente' | 'non-lancable' | null;
  state: StepState; note: StepNote;
  ruling:                                   // ce qui fait foi
    | { kind: 'run'; runId: string; status: RunStatus; createdAt: string; endedAt: string | null; queued: boolean }
    | { kind: 'envoi'; originRunId: string; targetRunId: string; latestRunId: string; sendState: SendState }
    | { kind: 'marque'; state: 'fait' | 'sans-objet'; at: string }
    | null;
  mark: { state: 'fait' | 'sans-objet'; at: string } | null;   // même si un run plus récent l'emporte
  doneAt: string | null;                    // date de l'événement « fait »
  runs: number;                             // runs de l'action donnés à cette étape
  launch: { mode: 'direct'; params: Record<string, string> }
        | { mode: 'form'; params: Record<string, string>; missing: string[] } | null;
  replay: { runId: string } | null;
  origin: { runId: string } | null;         // révision : run qui porte les questions
}

interface NextItem { stepId: string; label: string; state: StepState; gesture: Gesture }
interface TimelineNext {
  anchor: { stepId: string; at: string } | null;
  principal: NextItem | null;
  secondary: NextItem[];
  returns: NextItem[];
  running: string[];
  end: 'complete' | 'end-of-path' | 'closed' | null;
}
```

- `GET /api/subjects/:id` : `{ subject, journey: { id, label, provider } | null, journeyMissing, timeline: { steps: TimelineStep[], next: TimelineNext, warnings: string[] } | null, runs, runsTotal, jiraBrowseUrl }`. `timeline` remplace `journey.steps`.
- `GET /api/subjects` : chaque item garde ses champs et `prefill`, perd `steps`, gagne `next: TimelineNext | null` et `lastRun.stepId` (étape qui reçoit l'action du dernier run, ou `null`).
- Routes de marque : `POST /api/subjects/:id/steps/:step/mark` `{ state }` et `DELETE` → 200 `{ id, step, mark: { state, at } | null }` ; 400, 404 (`unknown-step`), 409 (`closed`, `running`, `cli-refused`), 422, 429, 503.

## Conséquences

- Non-régression de M5 : `run`, `continue`, le worker, le runner, les permissions et `POST /api/runs` ne changent pas. Un run, avec ou sans sujet, garde sa consigne, son `system-prompt.md`, son `meta.json` et son `report.md` à l'identique ; les tâches planifiées ne voient aucune différence. La frise ne fait que lire des runs et lancer par les routes existantes.
- Ce qui change : `sujet` gagne `marquer` ; le launcher gagne `subject-mark` ; `LockName` gagne `subjects` ; `SubjectIndex` lit `etapes.json` ; `resolveJourneys` gagne un avertissement ; les deux routes des sujets changent de forme ; le web perd `nextStep` et `isStepDone`. La PR suit le circuit de #37 (D73), avec revue indépendante avant fusion ; le guide utilisateur est mis à jour dans le même commit.
- `GET /api/subjects` calcule une frise par sujet : un passage sur les runs rattachés et quelques étapes par sujet, plus un `sendViewOf` par étape de révision. Le coût reste celui de la liste actuelle.
- Le serveur reste sans écriture dans `sujets/` ; le CLI reste le seul écrivain de chaque fichier d'un sujet (`sujet.yaml` par `sujet new` puis Arnaud, `etapes.json` par `sujet marquer`).
- Limites acceptées :
  - **horloges** : une marque posée sur un PC et un run créé sur un autre se comparent par leurs dates locales ; un décalage peut inverser l'ordre. Marquer à nouveau, ou annuler, corrige ;
  - **verrou local** : le verrou des sujets ne protège qu'une machine. Deux marquages simultanés sur deux PC donnent une copie de conflit OneDrive (ignorée : elle ne s'appelle pas `etapes.json`) et l'un des deux est perdu ;
  - **parcours modifié** : une étape marquée qui sort du parcours garde sa marque dormante, avec un avertissement ; elle revient avec l'étape. Un sujet qui change de parcours garde les marques dont l'id d'étape existe dans le nouveau ;
  - **déduction par clé Jira** : ajouter une clé à `sujet.yaml` rattache aussitôt les runs passés qui la portent, et peut changer des états et le repère. L'interface marque toujours ces runs « déduit » ;
  - **action dans deux étapes** : la seconde ne reçoit jamais de run, seulement des marques ;
  - **après un retour**, les étapes faites avant lui sont traversées, pas reproposées : les relancer passe par leur propre « Lancer… » ou « Rejouer » ;
  - **`A_REPONDRE` classé** (ADR-0025) reste `a-reprendre` : marquer l'étape `fait` si le travail est clos ;
  - **CLI direct** : `sujet marquer` ne lit pas les runs ; lancé à la main, il marque une étape même pendant un run, et la marque l'emporte si elle est plus récente que la création du run ;
  - un run rattaché de façon ambiguë ne compte pour aucune étape, comme aujourd'hui.
