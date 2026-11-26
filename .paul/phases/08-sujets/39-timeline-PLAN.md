# #39 Timeline d'un sujet — plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requis : superpowers:subagent-driven-development. Cases `- [ ]` pour le suivi.

**But :** frise d'un sujet (variante B, stations horizontales) dont chaque étape a un état calculé, des marques posées à la main, une étape suivante qui suit le graphe du parcours, un lancement direct confirmé et la reprise par Rejouer et Continuer.

**Architecture :** une fonction pure côté serveur (`src/subjects/timeline.ts`) calcule états, repère et étapes suivantes pour la page du sujet et pour l'accueil ; les marques vivent dans `sujets/<id>/etapes.json`, écrites seulement par `agenticos sujet marquer`, que le serveur lance par le launcher. Le web ne calcule plus rien : il dessine `timeline` et met `next` en phrase.

**Stack :** Node 24 + TypeScript (types retirés nativement), Hono, React + Vite + Motion. Tests `node --test`.

**Spec :** `docs/adr/0032-timeline-d-un-sujet.md` (fait foi : règles, formes de données, routes, codes), décisions D61 à D74 dans #39, maquettes validées (variante B) : `C:\Users\Arnaud\AppData\Local\Temp\claude\ee8a246e1f9774b4\c81cd76f-0ca5-4ec4-ae5f-4fe601c77b71\scratchpad\maquettes-39\b.html` (sources dans `src\b.css`, `src\b.js`, `src\common.js`, `src\base.css`).

## Contraintes globales

- M5 en observation jusqu'au 30 novembre : `run`, `continue`, le worker, le runner, les permissions et `POST /api/runs` ne changent pas. Un run, avec ou sans sujet, garde consigne, `system-prompt.md`, `meta.json` et `report.md` identiques (`test/fixtures/m5/`, tests existants verts).
- Aucun identifiant technique renommé (#51). Rien en dur (ADR-0026). Serveur sur 127.0.0.1, routes derrière la garde Host/Origin.
- Un seul écrivain par fichier (ADR-0010) : `etapes.json` = CLI `sujet marquer` seul ; le serveur n'écrit rien dans `sujets/`.
- Tout fichier relu (`etapes.json`, `sujet.yaml`, `meta.json`, `marks.json`) est revalidé ; aucune valeur relue ne passe en ligne de commande, hormis id de sujet et id d'étape au motif `SUBJECT_ID_PATTERN` (ADR-0015).
- Textes en français, interface à l'infinitif et à l'impersonnel ; identifiants en anglais. Direction visuelle : `DESIGN.md`, interdits de `PRODUCT.md` (pas d'animation d'opacité en boucle).
- Un sous-agent ne lance que les tests de ses fichiers (`node --test test/<fichier>.test.ts`) et ne commite pas ; le chef commite par lot (`git add` fichier par fichier) et lance seul la suite complète, veille bloquée.

## Points de revue (à épingler par un test du lot indiqué)

1. Cycle Spec ← Refinement : spec refaite après le retour → repère Spec, principale Maquette (ou la suivante non faite) ; le parcours en avant se termine toujours → lot A.
2. Marque et run à la même `createdAt` : le run l'emporte ; run créé après la marque l'emporte ; marque plus récente qu'un run `ECHEC` → `fait` → lot A.
3. `etapes.json` illisible ou `schemaVersion: 2` : `sujet marquer` refuse (2) et ne l'écrase jamais ; la page affiche un avertissement, aucune marque → lots B et C.
4. Sujet `clos` : frise en lecture seule (`end: 'closed'`, ni principale ni `launch` ni `replay`) ; marquage refusé par le CLI (2) et le serveur (409 `closed`) → lots A, B, C.
5. Lancement direct refusé par `POST /api/runs` (400) : le formulaire s'ouvre avec les valeurs et l'erreur ; un paramètre requis sans valeur donne le geste `formulaire` → lots A et D.

---

## Lot A — Calcul pur et marques en lecture (sonnet) · aucune dépendance

**Fichiers possédés :** Créer `src/subjects/marks.ts`, `src/subjects/timeline.ts` ; Modifier `src/registry/journeys.ts` (`resolveJourneys` seulement) ; tests Créer `test/step-marks.test.ts`, `test/timeline.test.ts`, Modifier `test/journeys.test.ts`.

**Produit :**
- `marks.ts` : `STEP_MARKS_FILE = 'etapes.json'`, `MAX_STEP_MARKS = 100`, `MAX_STEP_MARKS_BYTES = 16 * 1024` ; `type StepMarkState = 'fait' | 'sans-objet'` ; `interface StepMark { state: StepMarkState; at: string }` ; `type StepMarksRead = { ok: true; marks: Record<string, StepMark>; warnings: string[] } | { ok: false; error: string }` ; `parseStepMarks(text: string): StepMarksRead` (JSON, `schemaVersion` 1, BOM accepté, entrée mal formée ignorée avec avertissement) ; `readStepMarks(id: string, dir?: string, lstat?): StepMarksRead` (absent → `{ ok: true, marks: {} }`, lien symbolique refusé, taille bornée avant lecture, UTF-16 refusé : mêmes gardes que `readSubject`) ; `serializeStepMarks(marks: Record<string, StepMark>): string` (forme d'ADR-0032, clés triées, saut de ligne final).
- `timeline.ts` : types `StepState`, `StepNote`, `Gesture`, `TimelineStep`, `NextItem`, `TimelineNext`, `Timeline = { steps: TimelineStep[]; next: TimelineNext; warnings: string[] }` exactement comme ADR-0032 § « Données exposées » ; `interface TimelineRun { id: string; actionId: string; status: RunStatus; createdAt: string; endedAt: string | null; queued: boolean; refused: boolean; questionsCount: number }` ; `interface TimelineSend { rootId: string; latestRunId: string; originRunId: string; actionId: string; createdAt: string; latestCreatedAt: string; latestEndedAt: string | null; state: SendState }` ; `subjectTimeline(input: { journey: Journey; actions: readonly Action[]; subject: { title: string; jira: readonly string[]; status: SubjectStatus }; runs: readonly TimelineRun[]; sends: readonly TimelineSend[]; marks: Record<string, StepMark>; marksWarnings?: string[] }): Timeline`. Pure : ni fichier ni horloge. Préremplissage par `expandStepParams` ; `launch` = `form` avec `missing` si un paramètre `required` sans `default` n'a pas de valeur non vide ; `questionsOnly` = l'action déclare un paramètre `questions` ; `replay` seulement si le dernier run est fini, l'action présente, lançable et sans paramètre `questions`.
- `journeys.ts` : avertissement D63 (texte d'ADR-0032 § « Chargement du registre »).

**Tests (extraits obligatoires) :** table D62 complète (un cas par ligne, `A_VALIDER` refusé → `a-reprendre`/`propositions-refusees`) ; envoi `to-validate` → `fait`/`revision-a-valider`, `reopened` → `a-reprendre` ; révision sans envoi ni run à questions dans son `after` → traversée, non proposée ; parcours AgentPO réel (11 étapes, `apres` de spec, revision-spec et ready) : sans run → principale `discovery` geste `marquer` ; testabilité faite (repère) + refinement `ECHEC` → principale refinement geste `reprendre` ; points de revue 1, 2, 4, 5 ; tout fait → `end: 'complete'` ; étape en cours listée dans `running`, repère inchangé ; marque d'étape inconnue → avertissement ; `parseStepMarks` : `schemaVersion: 2` → `ok: false`, état inconnu → ignoré + avertissement, 101 entrées → `ok: false` ; journeys : action dans deux étapes → un avertissement, parcours gardé.

- [ ] Tests rouges → code → verts (`node --test test/step-marks.test.ts test/timeline.test.ts test/journeys.test.ts`), `test/subjects.test.ts` et `test/registry*.test.ts` verts → commit `feat(sujets): état des étapes, repère et marques en lecture (#39)`.

## Lot B — CLI `sujet marquer` (sonnet) · après A

**Fichiers possédés :** `src/cli.ts` (`commandSujet` et l'aide `USAGE` seulement), `src/runs/lock.ts` (`LockName` gagne `subjects`, chemin du pipe `agenticos-subjects-<empreinte du dossier des sujets>`, attente paramétrable), Créer `src/subjects/mark-step.ts` ; tests Créer `test/sujet-marquer.test.ts`, Modifier `test/lock.test.ts`.

**Consomme :** `readStepMarks`, `serializeStepMarks`, `StepMark` (A) ; `readSubject`, `subjectsDir`, `writeTextAtomic` existants ; chargement du registre comme `sujet new`.
**Produit :** `markStep(input: { id: string; stepId: string; state: StepMarkState | null; journeyHas: (journeyId: string, stepId: string) => boolean; dir?: string; now?: () => Date; lockWaitMs?: number }): Promise<{ ok: true; mark: StepMark | null } | { ok: false; code: 1 | 2; message: string }>` (contrôles 1 à 5 d'ADR-0032, verrou `subjects` 5 s) ; commande `agenticos sujet marquer [--annuler] [--registry <f>] [--] <id> <etape> [fait|sans-objet]`, sorties 0/1/2, préfixe « Marquage impossible : », ligne `Marque <id> <etape> fait|sans-objet|annulée`.

**Tests (extraits obligatoires) :** marquer `fait` puis relire → `at` ISO ; remarquer → `at` rafraîchi ; `--annuler` sans marque → 0, fichier inchangé (ou absent) ; sujet `clos` → 2 « Marquage impossible : », `--annuler` compris ; étape hors parcours → 2 ; point de revue 3 (fichier illisible et `schemaVersion: 2` intacts à l'octet après refus) ; 101e étape → 2 ; marque d'étape inconnue du parcours conservée à la réécriture ; deux `markStep` concurrents sur deux étapes → les deux marques présentes ; état sans `--annuler` manquant → 2 ; lock : nom `subjects` distinct de `queue` (deux verrous tenus en même temps).

- [ ] Tests rouges → code → verts (`node --test test/sujet-marquer.test.ts test/lock.test.ts test/sujet-cli.test.ts`) → commit `feat(cli): agenticos sujet marquer, verrou des sujets (#39)`.

## Lot C — Serveur (sonnet) · après A ; en parallèle de B (le test de route bout en bout attend B)

**Fichiers possédés :** `src/server/app.ts` (routes `/api/subjects*`, nouvelles routes de marque ; `journeyStepsOf` remplacé par l'appel à `subjectTimeline`), `src/server/subjects.ts` (instantané : marques par sujet), `src/subjects/store.ts` (`subjectsSignature` inclut `etapes.json`), `src/server/launcher.ts` (commande `subject-mark`, traduction des sorties), `src/server/view.ts` (seulement si une aide de lecture des envois manque : `TimelineSend` depuis `sendViewOf`) ; tests Modifier `test/subjects-server.test.ts`, `test/launcher.test.ts`, Créer `test/subject-mark-route.test.ts`.

**Consomme :** `subjectTimeline`, `readStepMarks` (A) ; CLI de B pour le test bout en bout.
**Produit :** `GET /api/subjects/:id` → `{ subject, journey: { id, label, provider } | null, journeyMissing, timeline, runs, runsTotal, jiraBrowseUrl }` ; `GET /api/subjects` → items sans `steps`, avec `next: TimelineNext | null` et `lastRun.stepId` ; `POST|DELETE /api/subjects/:id/steps/:step/mark` (pré-contrôles et traduction d'ADR-0032 § « Le serveur », `LaunchGate`, 200 `{ id, step, mark }` relu après la sortie du CLI) ; launcher : `{ command: 'subject-mark'; subjectId; stepId; state: StepMarkState | null }` → arguments `sujet marquer [--annuler] --registry <f> -- <id> <etape> [état]`, sans shell.

**Tests (extraits obligatoires) :** `timeline` présent, `journey.steps` absent ; marque posée sur disque → visible au GET suivant (signature) ; étape en cours → POST 409 `running` sans spawn ; sujet clos → 409 `closed` sans spawn ; étape inconnue → 404 `unknown-step` ; corps `{ state: "x" }` ou champ en plus → 400 ; 5e marquage simultané → 429 ; sortie 2 « Marquage impossible : » → 409 `cli-refused` ; launcher : arguments en tableau, `--` avant les positionnels, aucune valeur collée sans motif ; bout en bout par le vrai CLI (après B) : POST puis DELETE → `mark` puis `null` ; `etapes.json` illisible → GET 200 avec avertissement dans `timeline.warnings`.

- [ ] Tests rouges → code → verts (`node --test test/subjects-server.test.ts test/subject-mark-route.test.ts test/launcher.test.ts test/run-subject.test.ts`) → commit `feat(serveur): frise d'un sujet et routes de marque (#39)`.

## Lot D — Écrans (sonnet) · après A (types figés par l'ADR) ; en parallèle de B et C ; vérification réelle après C

**Fichiers possédés :** `web/src/api.ts` (types `Timeline*`, `SubjectDetail`, `SubjectItem`, appels `markStep`/`unmarkStep`), `web/src/hooks.ts` (si besoin), `web/src/subjectModel.ts` (retrait de `nextStep`, `isStepDone`, `NextStep` ; libellés d'état et de rappel, phrase de `next`), `web/src/homeSubjects.ts`, `web/src/components/SubjectView.tsx`, Créer `web/src/components/SubjectTimeline.tsx` (stations, arcs, détail de l'étape choisie), `web/src/components/StepActions.tsx` (Lancer direct confirmé, Lancer…, Rejouer, Continuer…, Marquer fait, Sans objet, Annuler la marque), `web/src/components/HomeSubjects.tsx`, `web/src/components/RunDetailView.tsx` (ancre `#continuer` qui ouvre la zone Continuer, rien d'autre), `web/src/subjects.css`, `web/src/home-subjects.css` ; tests Modifier `test/subject-model.test.ts`, `test/home-subjects.test.ts`.

**Consomme :** formes d'API de C (ADR-0032) ; routes existantes `POST /api/runs`, `POST /api/runs/:id/replay`.
**Produit :** page `/sujets/:id` selon la maquette B : bloc « Étape suivante » (principale avec confirmation d'une ligne « Lancer <étape> sur <clé> ? » Lancer / Annuler, « Lancer… avec le formulaire » en secondaire, secondaires et retours discrets, lien de révision), ligne de stations (branches au-dessus du rail, retour annoté dessous, station choisie par défaut = principale, sinon repère), détail de l'étape choisie (run qui fait foi, anciens repliés, deux gestes visibles + « Autres gestes »). 5 états lisibles sans la couleur (glyphe + mot). À 375 px : défilement horizontal avec accroche, boutons de 44 px, aucun débordement de page. Sujet clos : frise sans geste. Accueil : tuiles inchangées, « Ensuite » tiré de `next`.

**Tests (extraits obligatoires) :** `next` → phrase de tuile (« en cours », étape principale, « parcours terminé », sujet clos) ; libellé de chaque `StepState` et `StepNote` ; point de revue 5 côté modèle (400 → ouverture du formulaire avec valeurs, fonction pure de décision du geste).

- [ ] Tests rouges → code → verts (`node --test test/subject-model.test.ts test/home-subjects.test.ts`), `npm run typecheck` vert → commit `feat(web): frise d'un sujet, variante B (#39)`.

## Lot E — Jeu de démo isolé (sonnet) · après C, en parallèle de D

**Fichiers possédés :** hors dépôt, `C:\Users\Arnaud\AppData\Local\Temp\claude\ee8a246e1f9774b4\c81cd76f-0ca5-4ec4-ae5f-4fe601c77b71\scratchpad\demo-39\` (script, configuration temporaire, dossiers `runs`, `sujets`, registre de démo).
**Produit :** un script qui crée un registre avec le parcours `produit` (cycle et branche), un sujet actif et un sujet clos, des runs dans chaque état (OK, PARTIEL, A_VALIDER refusé, A_REPONDRE, ECHEC, EN_COURS, envoi à valider), des marques `fait` et `sans-objet`, et démarre `agenticos serve` sur un port libre avec le faux claude (`AGENTICOS_CLAUDE`, `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR`, `AGENTICOS_SUBJECTS_DIR`). Aucun fichier du dépôt modifié.

- [ ] Script lancé, `GET /api/subjects/<id>` rend une `timeline` avec les 5 états → livré au chef (pas de commit).

## Lot F — Docs (haiku) · après D

**Fichiers possédés :** `docs/guide-utilisateur.md` (page d'un sujet : frise, états, marques, étape suivante, reprise ; CLI `sujet marquer`), `docs/PRD.md` (exigences suivantes de R64, concept d'état d'étape), `docs/roadmap.md` (M7 : #39 livrée), `CLAUDE.md` (invariant « le serveur n'écrit rien dans `sujets/` » si absent).

- [ ] Relu par le chef, commité avec le dernier lot visible (même commit que l'écran, règle de CLAUDE.md).

## Fin

- [ ] Revue opus indépendante de la branche (lecture seule, aucun test pendant la suite), corrections en une vague, re-revue haiku.
- [ ] `graphify update .` ; `git fetch`, fusion d'`origin/main` si besoin ; `npm run ci` seul, veille bloquée.
- [ ] Vérification dans le navigateur intégré sur le serveur de démo (clair, sombre, 375 px ; gestes réels : étape suivante, marquer, annuler, Rejouer, Continuer…).
- [ ] PR unique, fusion par Claude (D73 : ni `run`, ni `continue`, ni worker, ni permissions), pull + `npm run build` + redémarrage de `\AgenticOS\serveur` hors créneaux sans run en cours, `/api/health` et registre sans erreur, un run Haiku réel sur un vrai sujet (D73), contrôle de la frise en production.
