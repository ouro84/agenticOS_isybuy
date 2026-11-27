# #42 — Mesure de qualité par action : plan d'implémentation

> **Pour les exécutants :** sous-skill requis : `superpowers:subagent-driven-development` (recommandé) ou `superpowers:executing-plans`. Les étapes se cochent (`- [ ]`). Messages de commit en français, écrits dans un `.txt` passé par `git commit -F` (accents, mémoire « .ps1 sans BOM »), fin de message : `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Modèle de chaque implémenteur : **sonnet** ; revue finale : **opus**.

**But :** Arnaud voit, par action, combien de ses décisions prennent le travail de l'agent tel quel, le retouchent ou le rejettent, pourquoi il rejette, et si ça s'améliore ; en tête, les jauges du jour et de la semaine (runs OK, coût, temps machine, temps de décision).

**Architecture :** une marque `qualite` dans le `marks.json` du run décidé, posée par le serveur (`MarksStore`) **après** chaque geste de décision, sans rien changer au geste ; agrégats et tendance calculés à la lecture par des fonctions pures (`src/quality/`) servies par `GET /api/quality` ; un écran `/qualite` et deux entrées (Actions, fiche d'une action).

**Stack :** Node 24 + TypeScript, Hono, React + Vite + Motion (ADR-0007). Tests `node --test`.

**Spec :** issue #42 (`gh issue view 42 --comments`, D195 à D202), décisions de maquette D210 à D215 (sur l'issue), maquette `…\scratchpad\maquettes\42\index.html` ; issue #41 (D183 à D194, D207 à D209 : file `/decider`, marque `recette`) ; ADR-0003, 0005, 0010, 0012, 0015, 0025, 0028, 0031 ; **ADR-0039** (brouillon livré avec ce plan, `docs/adr/0039-mesure-de-qualite.md`).

**Branche :** `feat/42-qualite`, worktree `C:\dev\agenticos-m8-42`. Propriété des fichiers : `…\scratchpad\proprietes.md` (ordre de fusion #101, #41, #42).

## Décisions d'Arnaud (D220 à D223, 27 novembre 2026)

- **D220 — Enregistrement par middleware, routes intactes.** Aucune modification du code des routes d'Autoriser, de Répondre, de Valider la révision et de Recette faite. La mesure s'enregistre dans un middleware Hono qui enveloppe chaque route (`await next()`, puis, si le statut est celui du succès, relecture du corps de la requête et de la réponse clonée), sans toucher à `c.res`. Un échec est journalisé (`console.error`, et erreur `qualite:<id>` de `MarksStore` dans `/api/health`) et ne change rien à la réponse. Seule modification de route : le corps de `POST /api/runs/:id/decision` accepte `motif` et `texte` facultatifs, limite portée de 1 Ko à 12 Ko ; tout corps accepté avant l'est encore, à l'identique.
- **D221 —** « Classer » une révision (racine d'une chaîne cible, ADR-0031) = rejeté. Réponses : seules les questions recommandées sont jugées (`reco`, ou `answered` sur exactement les options recommandées sans « Autre ») ; `hypothese` ou `plus-tard` sur une question recommandée, note ou commentaire non vide = retouché ; aucune question recommandée = rien n'est mesuré. Champ `geste` dans la marque : « Annuler » ne retire que ce que son geste a posé.
- **D222 —** `OK`, `A_VALIDER`, `A_REPONDRE` comptent OK ; `PARTIEL` partiel ; `ECHEC`, `TIMEOUT` panne ; `ARRETE` à part. Jauge « Semaine » civile (lundi au dimanche) ; tableau : 1 j = aujourd'hui, 7 j et 30 j glissants ; tendance toujours sur 7 jours glissants contre les jours 8 à 35. Entrées héritées exclues, runs d'un autre poste comptés.
- **D223 —** `agenticos marks` n'exporte pas `qualite` dans #42 (issue séparée après le 30 novembre).
- **Recette (décision de #41)** : « Recette faite » pose `recette: { doneAt }` = tel quel ; « Classer » une recette pose `recette: { classedAt }` = non compté.

## Contraintes globales

- **Le geste ne change pas.** Autoriser, Refuser, Répondre, Valider la révision, Recette faite : même corps accepté (plus `motif` et `texte` de `decision`), mêmes réponses (statut et corps), mêmes lancements, code des routes intact (D220). L'enregistrement est un middleware qui constate le succès du geste après `next()` ; un échec d'écriture de la mesure se signale dans `/api/health` (erreur `qualite:<id>` de `MarksStore`), jamais dans la réponse du geste.
- **Un seul écrivain** : `MarksStore` (ADR-0010). Aucun fichier d'agrégat (D198). Marques gardées à vie (ADR-0028).
- **Interdits** (sauf accord d'Arnaud) : `src/runs/`, `src/runners/`, worker, `continue`, `src/cli.ts`, permissions, `prompts/_statut.md`, manifestes (`providers/*/actions.yaml`, AgentPO). Fin de chaque lot : `git diff origin/main -- src/runs src/runners src/cli.ts prompts providers test/fixtures/m5` vide.
- **Données non fiables** (ADR-0015) : la marque relue de `marks.json` est revalidée champ par champ ; une marque mal formée est ignorée, jamais une erreur. Le texte n'est qu'affiché (échappé par React), jamais dans une commande.
- **Horloge injectée** : toute fonction de `src/quality/` prend `now: number` ; jour **local** par arithmétique de calendrier (`new Date(y, m, d + n)`), jamais `n * 86_400_000`.
- **Aucun run réel** (D202). Tests : `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR`, `AGENTICOS_STATE_DIR` vers des dossiers temporaires, lanceur simulé ; serveur testé comme `test/authorize-server.test.ts` (`startServer`, port libre) ou par `createApp`.
- **Aucune couleur en dur** : jetons de `tokens.css` ; couleurs OK/PARTIEL/ECHEC existantes (D211).
- Après chaque lot de code : `graphify update .`. Docs et messages en français, identifiants de code en anglais.

## Revue ciblée (cas que les lots testent explicitement)

1. **Bords du jour local et heure d'été** : run fini à 23:59 et 00:01, semaine du lundi 19 au dimanche 25 octobre 2026 (passage à l'heure d'hiver le 25), décision un lundi à 00:00 (lots 2, 3).
2. **Marque forgée** dans `marks.json` : verdict inconnu, `at` invalide ou futur de plus de 5 min, motif inconnu, texte non chaîne ou de 1 Mo, `qualite` tableau : ignorée, rien ne tombe, non comptée (lots 1, 9).
3. **Échec d'écriture de la mesure** (marks.json illisible, double de `MarksStore` en échec ou qui lève) : statut et corps du geste identiques à ceux d'un geste qui enregistre, erreur `qualite:<id>` dans `/api/health` (lot 8).
4. **Corps de décision** : `{ "outcome": "refused" }` seul toujours 200 ; `motif` inconnu, `motif` avec `accepted`, `texte` non chaîne, NUL, UTF-16 mal formé, plus de 2 000 caractères : 400 ; champ inconnu : 400 comme avant ; corps de plus de 12 Ko : 413 (lot 8).
5. **Annuler** : DELETE après un refus retire la mesure ; DELETE sur une racine dont la mesure vient d'`autoriser` ne la touche pas ; refus répété (idempotent) avec un autre motif met à jour motif et texte, garde `at` (lots 1, 7, 8).

## Propriété des fichiers et dépendances

| Lot | Fichiers possédés (C création, M modification) | Attend |
|---|---|---|
| 1 | C `src/quality/mark.ts`, C `src/quality/verdicts.ts`, C `test/quality-verdicts.test.ts` | rien |
| 2 | C `src/quality/calendar.ts`, C `src/quality/trend.ts`, C `test/quality-calendar.test.ts`, C `test/quality-trend.test.ts` | rien |
| 3 | C `src/quality/aggregate.ts`, C `src/quality/report.ts`, C `test/quality-aggregate.test.ts`, C `test/quality-report.test.ts` | 1, 2 |
| 4 | C `web/src/qualityApi.ts`, C `web/src/qualityModel.ts`, C `test/quality-model.test.ts`, C `test/quality-contract.test.ts` | 3 (contrat) |
| 5 | C `web/src/components/QualityView.tsx`, `QualityGauges.tsx`, `QualityTable.tsx`, `QualityTrend.tsx`, `ActionQualityBlock.tsx`, `RefusalReasons.tsx`, C `web/src/quality.css`, C `web/src/components/skeletons/QualitySkeletons.tsx`, C `web/src/skeletons/qualityTemplates.ts`, C `test/skeleton-templates-quality.test.ts` | 4 |
| 6 | C `docs/adr/0039-mesure-de-qualite.md` (brouillon livré ; relu et passé « Acceptée » en lot 13) | rien |
| 7 | M `src/server/marks.ts`, C `test/quality-marks.test.ts` | 1 ; **fusion de #41** (rebase) |
| 8 | C `src/quality/record.ts` (middlewares, dépendances injectées), M `src/server/app.ts` (lignes `app.use` et corps de décision), C `test/quality-record-server.test.ts` | 7 |
| 9 | M `src/server/app.ts` (`GET /api/quality`), C `test/quality-route.test.ts` | 3, 8 (même fichier : enchaîner) |
| 10 | M `web/src/routes.ts`, `web/src/App.tsx`, `web/src/palette.ts`, `web/src/components/ActionsView.tsx`, `ActionsFilters.tsx`, `ActionFormView.tsx`, `web/src/actions.css`, `CommandPalette.tsx` si besoin ; C `test/quality-routes.test.ts`, M `test/palette-commands.test.ts` | 5, 9 ; **fusion de #41** |
| 11 | M `web/src/components/Proposals.tsx`, l'élément de `/decider` de #41 (nom relevé après fusion), `web/src/decideApi.ts` (champ `motif`/`texte` de l'appel de refus) ; C `test/quality-refusal-ui.test.ts` | 5, 8 ; **fusion de #41** |
| 12 | polish impeccable (fichiers de 5, 10, 11) | 10, 11 |
| 13 | M `docs/guide-utilisateur.md`, `docs/PRD.md`, `DESIGN.md`, `.impeccable/design.json`, ADR-0039 (statut) | 12 |
| 14 | vérification à l'écran (aucun fichier) | 13 |
| 15 | revue finale opus, code et sécurité | 14 |
| 16 | CI locale | 15 |

**Tout de suite, en parallèle :** 1, 2, 6 ; puis 3 (après 1 et 2) ; 4 et 5 s'enchaînent après 3 (contrat figé) ; ils ne touchent aucun fichier de 1 à 3. **Après #41 :** 7, 8, 9 en chaîne (un seul agent pour `app.ts`) ; 10 et 11 en parallèle entre eux (fichiers disjoints ; `decideApi.ts` à 11 seul).

Tests de #42 (après chaque lot) :

```bash
node --test --test-concurrency=4 test/quality-*.test.ts test/skeleton-templates-quality.test.ts test/palette-commands.test.ts
```

Non-régression des gestes (lots 7 à 11, fichiers inchangés) : `node --test test/authorize-server.test.ts test/answers-server.test.ts test/marks.test.ts test/marks-accepted.test.ts test/export.test.ts` plus les tests de la file et de la recette livrés par #41. Types : `npm run typecheck`.

---

### Task 1 — Lot 1 : La marque et les verdicts (pur)

**Fichiers :** C `src/quality/mark.ts`, C `src/quality/verdicts.ts`, C `test/quality-verdicts.test.ts`.

**Interfaces — produit :**
```ts
// src/quality/mark.ts
export const QUALITY_VERDICTS = ['tel-quel', 'retouche', 'rejete'] as const;
export const REFUSAL_MOTIFS = ['inexact', 'incomplet', 'mauvaise-cible', 'deja-fait', 'pas-maintenant'] as const;
export const QUALITY_GESTURES = ['autoriser', 'refuser', 'repondre', 'valider-revision', 'recette'] as const;
export type QualityVerdict = (typeof QUALITY_VERDICTS)[number];
export type RefusalMotif = (typeof REFUSAL_MOTIFS)[number];
export type QualityGesture = (typeof QUALITY_GESTURES)[number];
export const MOTIF_LABELS: Record<RefusalMotif, string>; // Inexact, Incomplet, Mauvaise cible, Déjà fait, Pas maintenant
export const MAX_QUALITY_TEXT = 2000;                  // points de code
export interface QualityMark { verdict: QualityVerdict; geste: QualityGesture; motif?: RefusalMotif; texte?: string; at: string }
export function parseQualityMark(raw: unknown, now: number): QualityMark | null;
export function clipText(text: string): string | undefined;   // trim ; '' → undefined ; coupé au point de code, suivi de « … »
// src/quality/verdicts.ts
export function authorizeMark(i: { allow: readonly number[]; grantable: readonly number[]; note: string }, at: string): QualityMark;
export function answersMark(i: { questions: readonly AnswerableQuestion[]; answers: Readonly<Record<string, Answer>>; note: string }, at: string): QualityMark | null;
export function refusalMark(i: { status: string; targetRoot: boolean; motif?: RefusalMotif; texte?: string }, at: string): QualityMark | null;
export function acceptMark(at: string): QualityMark;   // valider-revision, tel-quel
export function recetteMark(at: string): QualityMark;  // Recette faite (doneAt), tel-quel ; Classer (classedAt) : aucune marque
export function clearsOnUndo(mark: QualityMark | null, undone: readonly QualityGesture[]): boolean;
```
`AnswerableQuestion = { id: string; issue: unknown; recommended: readonly string[]; type: string }` (structurel, compatible avec `Question` de `src/runs/answers.ts`) ; `Answer` importé en type seul de `src/runs/answers.ts` (aucune modification).

Règles (D195, D221) :
- `authorizeMark` : `tel-quel` si `allow` couvre toutes les propositions accordables et `note` vide ; sinon `retouche`, `texte = clipText(note)`.
- `answersMark` : questions jugées = sans `issue` et avec `recommended` non vide ; aucune → `null`. Une question est « sur la recommandation » si `state === 'reco'`, ou `answered` avec `choice` égal (ensemble) à `recommended` et `other` vide. `tel-quel` si toutes le sont, `note` et tous les `comment` vides ; sinon `retouche`, `texte = clipText(note)`.
- `refusalMark` : `status === 'A_REPONDRE' && !targetRoot` → `null` (classement) ; sinon `rejete` avec `motif` et `texte` reçus.
- `parseQualityMark` : objet ; `verdict` et `geste` dans leurs listes ; `at` ISO (motif `ISO_INSTANT` de `marks.ts`) et pas plus de 5 min dans le futur ; `motif` absent ou dans la liste ; `texte` absent ou chaîne de `MAX_QUALITY_TEXT + 1` points de code au plus ; tout écart → `null`.

- [ ] **Étape 1 : tests d'abord** (`quality-verdicts.test.ts`) : `autoriser tout sans précision : tel-quel` ; `une proposition non cochée : retouche` ; `précision « x » : retouche, texte x` ; `précision de 3 000 caractères : texte coupé à 2 000 + …` ; `réponses toutes reco : tel-quel` ; `answered sur les options recommandées : tel-quel` ; `answered avec Autre : retouche` ; `hypothese sur une question recommandée : retouche` ; `commentaire non vide : retouche` ; `aucune question recommandée : null` ; `question libre sans recommandation ignorée, les autres reco : tel-quel` ; `classer un A_REPONDRE : null` ; `refuser un A_VALIDER avec motif deja-fait et texte : rejete` ; `classer une racine de révision A_REPONDRE : rejete` ; `parseQualityMark` rejette chacun des cas forgés de la revue ciblée 2 ; `clearsOnUndo` : vrai pour `refuser` sous `['refuser','valider-revision']`, faux pour `autoriser`, faux pour `null`.
- [ ] **Étape 2 :** FAIL (module absent). **Étape 3 :** implémenter. **Étape 4 :** PASS + `npm run typecheck`. **Étape 5 :** commit `feat(#42): marque qualite et verdicts des gestes (ADR-0039)`.

### Task 2 — Lot 2 : Calendrier local et tendance (pur)

**Fichiers :** C `src/quality/calendar.ts`, C `src/quality/trend.ts`, C `test/quality-calendar.test.ts`, C `test/quality-trend.test.ts`.

**Interfaces — produit :**
```ts
// src/quality/calendar.ts — bornes [from, to[ en ms, jour local
export function dayKey(ms: number): string;                       // 'AAAA-MM-JJ' local
export function dayStart(ms: number, offsetDays?: number): number; // minuit local du jour de ms, décalé de n jours civils
export function weekOf(ms: number): { from: number; to: number };  // lundi 00:00 → lundi suivant 00:00
export interface Windows { today: Range; week: Range; last7: Range; usual: Range; period: Range; days7: Range[] }
export type Range = { from: number; to: number };
export function windowsAt(now: number, days: 1 | 7 | 30): Windows;
// last7 = [dayStart(now,-6), now] ; usual = jours 8 à 35 = [dayStart(now,-34), dayStart(now,-6)[ ;
// period = [dayStart(now, 1 - days), now] ; days7 = les 7 jours civils, le plus ancien d'abord, aujourd'hui en dernier.
// src/quality/trend.ts
export type TrendWord = 'mieux' | 'moins-bien' | 'comme-d-habitude' | 'plus' | 'moins' | 'pas-assez-de-recul';
export type TrendSense = 'higher-better' | 'lower-better' | 'neutral';
export interface Trend { word: TrendWord; recent: number | null; usual: number | null; delta: number | null; reason: string | null }
export const TREND_THRESHOLD = 0.1; export const MIN_DECISIONS = 5; export const MIN_HISTORY_DAYS = 14;
export function trendOf(recent: number | null, usual: number | null, sense: TrendSense, lacking: string | null): Trend;
```
Règle de `trendOf` (D214, maquette) :
```ts
if (lacking !== null || recent === null || usual === null) → { word: 'pas-assez-de-recul', reason: lacking ?? 'aucune donnée d’habitude' }
delta = recent - usual ; rel = usual !== 0 ? Math.abs(delta) / usual : (delta !== 0 ? 1 : 0)
rel < TREND_THRESHOLD → 'comme-d-habitude'
sense 'neutral' → delta > 0 ? 'plus' : 'moins'
sinon (delta > 0) === (sense === 'higher-better') ? 'mieux' : 'moins-bien'
```

- [ ] **Étape 1 : tests d'abord.** `quality-calendar` (dates construites par `new Date(2026, 9, 25, …)`, indépendantes du fuseau du poste) : `23:59 et 00:01 tombent sur deux jours` ; `semaine du jeudi 22 octobre 2026 : lundi 19 → lundi 26, 7 jours civils malgré le passage à l'heure d'hiver du 25` ; `lundi 00:00 ouvre une semaine` ; `usual couvre 28 jours civils, last7 7, sans recouvrement` ; `period 1 = aujourd'hui seul`. `quality-trend` : `9 % d'écart : comme d'habitude` ; `10 % : mieux ou moins bien selon le sens` ; `coût en hausse : moins-bien` ; `temps machine en hausse : plus` ; `usual 0, recent > 0 : écart relatif 1` ; `lacking « 3 décisions sur 7 jours » : pas-assez-de-recul avec la raison`.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** PASS. **Étape 5 :** commit `feat(#42): calendrier local et tendance de la mesure de qualité`.

### Task 3 — Lot 3 : Agrégats et rapport (pur)

**Fichiers :** C `src/quality/aggregate.ts`, C `src/quality/report.ts`, C `test/quality-aggregate.test.ts`, C `test/quality-report.test.ts`.

**Interfaces — consomme :** lots 1 et 2. **Produit** (le contrat de `GET /api/quality`, repris tel quel par le lot 4) :
```ts
// src/quality/aggregate.ts — entrée construite par le lot 9 depuis l'index
export interface QualityRun {
  id: string; actionId: string; providerId: string | null; status: string;
  endedAt: string | null; durationMs: number | null; costUsd: number | null; // costUsd différentiel pour une suite (ADR-0012)
  quality: QualityMark | null;   // déjà passée par parseQualityMark
  decidedEndAt: string | null;   // fin de référence du temps de décision (voir lot 9)
}
export interface RunCounts { total: number; ok: number; partial: number; failed: number; stopped: number }
export interface DayFigures { runs: RunCounts; costUsd: number; machineMs: number; decisions: number; decisionMedianMs: number | null }
// src/quality/report.ts
export interface QualityReport {
  generatedAt: string; days: 1 | 7 | 30;
  today: DayFigures & { date: string };
  week: DayFigures & { from: string; to: string };          // dates locales du lundi et du dimanche
  bars: Array<DayFigures & { date: string }>;               // 7 jours civils, aujourd'hui en dernier
  usual: { okRate: number | null; costPerDay: number | null; machinePerDay: number | null; decisionMedianMs: number | null };
  trend: { okRate: Trend; costPerDay: Trend; machinePerDay: Trend; decisionMedian: Trend };
  actions: ActionQuality[];
  measuredDecisions: number;                                 // dans la période
}
export interface ActionQuality {
  actionId: string; providerId: string | null; label: string | null;
  runs: number; decisions: number; telQuel: number; retouche: number; rejete: number;
  motifs: Partial<Record<RefusalMotif | 'sans-motif', number>>; // refus de la période (six comptes : cinq motifs et « sans motif »)
  streak: number; candidate: boolean;                        // D201, D211 : candidate = streak >= 5
  recent: Array<{ runId: string; at: string; verdict: QualityVerdict; motif: RefusalMotif | null; texte: string | null }>; // 5 derniers motifs ou précisions, toutes périodes, le plus récent d'abord
  trend: { telQuel: Trend; rejete: Trend };
  lastRun: { id: string; status: string; endedAt: string | null; pending: boolean } | null;
}
export function buildQualityReport(input: { runs: readonly QualityRun[]; now: number; days: 1 | 7 | 30;
  labelOf: (actionId: string) => string | null; pendingOf: (runId: string) => boolean }): QualityReport;
export function parseDays(raw: string | undefined): 1 | 7 | 30 | null;   // absent → 30
```
Définitions (D195, D198, D199, D212 à D214, D222) :
- Un run compte dans une fenêtre par son `endedAt` (runs finis seulement) ; temps machine = somme des `durationMs` ; coût = somme des `costUsd` (null = 0).
- Une décision compte par son `quality.at` ; temps de décision = `at − decidedEndAt`, gardé s'il est ≥ 0 ; médiane (moyenne des deux du milieu pour un nombre pair).
- Taux OK = `ok / total` ; habitude des jauges : taux et médiane sur `usual`, coût et temps machine par jour = somme sur `usual` / 28, comparés à la somme sur `last7` / 7.
- Historique global = jours civils depuis le plus ancien `endedAt` ; moins de 14 → `pas-assez-de-recul` sur les quatre jauges ; temps de décision : aussi moins de 5 décisions sur `last7`.
- Par action : taux tel quel et rejet sur `last7` contre `usual` (en points de pourcentage), **quel que soit `days`** (D213) ; `pas-assez-de-recul` sous 5 décisions sur `last7` ou 14 jours d'historique de l'action. Sens : tel quel `higher-better`, rejet `lower-better`, OK `higher-better`, coût et temps de décision `lower-better`, temps machine `neutral`.
- `streak` : décisions de l'action triées par `at`, `tel-quel` comptés depuis la plus récente jusqu'au premier autre verdict, toutes périodes.
- Lignes : actions avec au moins un run fini dans la période ; tri par `decisions` décroissant, puis `runs`, puis `actionId` ; actions sans décision en bas (D211).

- [ ] **Étape 1 : tests d'abord.** `quality-aggregate` (jeu de 40 runs fabriqué, `now` = vendredi 27 novembre 2026 11:00 local) : comptes OK/partiel/panne/arrêté du jour et de la semaine ; coût et temps machine ; médiane paire et impaire ; décision dont `at` précède `decidedEndAt` écartée ; run sans `endedAt` hors fenêtre ; `streak` 5 → `candidate`, interrompu par un `retouche` ; `recent` limité à 5, toutes périodes ; refus sans motif compté en `sans-motif` ; `trend` d'une action identique pour `days` 1, 7 et 30 ; tri et actions sans décision en bas ; 13 jours d'historique → `pas-assez-de-recul` partout. `quality-report` : `parseDays` (`'1'`, `'7'`, `'30'`, absent → 30, `'2'`, `'7.0'`, `'030'` → null) ; `bars` a 7 entrées, aujourd'hui en dernier ; une semaine à cheval sur le changement d'heure ; `generatedAt` égal à `now`.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** PASS. **Étape 5 :** commit `feat(#42): agrégats, tendance et rapport de qualité calculés à la lecture`.

### Task 4 — Lot 4 : Client web : types, appel, mise en forme (pur)

**Fichiers :** C `web/src/qualityApi.ts`, C `web/src/qualityModel.ts`, C `test/quality-model.test.ts`, C `test/quality-contract.test.ts`.

**Interfaces — produit :** `qualityApi.ts` recopie les types du contrat du lot 3 (le web n'importe rien de `src/`), plus `fetchQuality(days, signal): Promise<QualityReport>` (modèle : `web/src/api.ts`, en-têtes inchangés) et `isQualityReport(value: unknown): value is QualityReport` (garde de forme). `qualityModel.ts` : `formatUsd`, `formatDuration` (« 1 h 52 », « 14 min », espaces insécables), `formatRate`, `trendGap(trend, unit)` (« +12 pts », « −18 min », « +0,42 $ / jour »), `trendLabel(word)` (« mieux », « moins bien », « comme d'habitude », « plus », « moins », « pas assez de recul »), `toneOf(word)` (D215 : `good` pour mieux, `warn` famille PARTIEL pour moins bien, `neutral` pour les quatre autres, jamais `bad`), `okRateBars(bars)` (taux OK par jour, `null` sans run, D210), `barScale(bars, metric)`, `sortRows(rows, key, dir)`, `toggleMotif(current, motif)` (un seul motif, retirable, D209). Réutiliser `web/src/format.ts` s'il a l'équivalent, sans le modifier.

- [ ] **Étape 1 : tests d'abord.** `quality-contract` : `isQualityReport(buildQualityReport(jeu du lot 3))` vrai ; faux pour un champ manquant ou de mauvais type. `quality-model` : formats aux bornes (0, 59 min, 60 min, 0,005 $) ; écart négatif avec `−` (U+2212) ; libellés des six mots ; `toneOf` (jamais `bad`) ; `okRateBars` avec un jour sans run ; tri par chaque colonne ; `toggleMotif` pose, remplace, retire.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** PASS. **Étape 5 :** commit `feat(#42): client de /api/quality et mise en forme`.

### Task 5 — Lot 5 : Écran `/qualite`, bloc d'action, puces de motif, squelette

**Fichiers :** voir le tableau. Composants neufs, non branchés (branchement aux lots 10 et 11).

**Rendu attendu (maquette, D210 à D215) :**
- `QualityGauges` : variante B (D210), quatre instruments ; gros chiffre du jour, semaine à côté, 7 barres des derniers jours (biais de −18°, aujourd'hui en sarcelle ; « Runs OK » : taux OK du jour ; temps de décision : trait plat sans décision). **Aucun trait « d'habitude » sur les barres** (D215) : la référence est dans la ligne de texte « 7 j : x ; d'habitude : y ». Mot de tendance, flèche du sens de la variation, écart chiffré (D214) ; « moins bien » en ocre, famille PARTIEL, le rouge reste aux pannes (D215) ; « mieux » en famille OK ; « comme d'habitude », « plus », « moins » et « pas assez de recul » sans couleur de verdict, « pas assez de recul » sans flèche. Coût et temps en encre neutre (D211). `aria-label` qui lit les 7 valeurs et l'habitude.
- `QualityTable` : bascule 1 j / 7 j / 30 j (refait l'appel), en-têtes triables (`aria-sort`), colonnes Action, Décisions, Tel quel, Retouché, Rejeté (pourcentage et nombre, familles OK / PARTIEL / ECHEC avec pictogramme ; action sans décision : « Pas encore de décision », jamais 0 %), Motifs de rejet, D'affilée (« candidate à l'automatique » à 5, sans bouton), Détail (dépli : six motifs comptés, derniers motifs et précisions cités, datés, lien vers le run) ; tendance sur Tel quel et Rejeté, **toujours sur 7 jours quelle que soit la période** (D213, même mot et mêmes couleurs que les jauges) ; sous 1 400 px les motifs passent dans le dépli, sous 1 100 px une carte par action ; « Comment on compte » replié en pied, avec la ligne Tendance.
- `ActionQualityBlock` (props : `actionId`, rapport à 30 jours) : trois lignes, lien « Toute la qualité » ; sans décision : « Pas encore de décision », runs sur 30 jours, et « le dernier attend votre décision » si `lastRun.pending`.
- `RefusalReasons` : cinq puces (`MOTIF_LABELS`), une seule active, retirable, champ texte facultatif (2 000 caractères), refus sans motif possible ; rend `{ motif?, texte? }` à son parent.
- `QualitySkeletons` + `qualityTemplates.ts` (ADR-0036) : vraies classes ; titres, bascule et en-têtes restent, valeurs et barres pulsent, fixes en mouvement réduit.

- [ ] **Étape 1 : tests d'abord.** `skeleton-templates-quality.test.ts` (modèle : `test/skeleton-templates-lists.test.ts`) : gabarit `quality` enregistré ; chaque classe existe dans un CSS de `web/src` et est posée par le gabarit ; aucune couleur en dur dans le gabarit ni dans `quality.css` (hors `var(--…)`).
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter (direction visuelle par le skill impeccable, `DESIGN.md`). **Étape 4 :** PASS + `npm run typecheck` + `npm run build`. **Étape 5 :** commit `feat(#42): écran Qualité, bloc d'action, puces de motif et squelette`.

### Task 6 — Lot 6 : ADR-0039

Brouillon livré avec ce plan (`docs/adr/0039-mesure-de-qualite.md`, statut « Proposée »). Les décisions D220 à D223 y sont reportées ; il passe « Acceptée » au lot 13.

### Task 7 — Lot 7 : `MarksStore` : écrire et retirer la marque (après #41)

**Fichiers :** M `src/server/marks.ts`, C `test/quality-marks.test.ts` (modèle : `test/marks-accepted.test.ts`).

**Interfaces — produit :**
```ts
export type QualityResult = { ok: true; quality: QualityMark | null } | { ok: false; error: string };
recordQuality(id: string, mark: QualityMark): QualityResult;                         // remplace la marque ; garde tous les autres champs
clearQuality(id: string, undone: readonly QualityGesture[]): QualityResult;           // retire seulement si clearsOnUndo
```
Même forme que `accept` : `loadMarks` (illisible → aucune écriture, erreur `qualite:<id>`), écriture par `writeMarks`, `index.setMarks`, `clearError`. Idempotent : marque identique (même verdict, geste, motif, texte, `at`) → aucune écriture. `errors()` purge aussi les `qualite:<id>` d'un run disparu.

- [ ] **Étape 1 : tests d'abord** : garde `readAt`, `decision`, `notifiedAt`, `recette` et un champ inconnu ; remplace une marque précédente ; `clearQuality(['refuser','valider-revision'])` retire un refus, laisse une marque `autoriser` ; marks.json illisible jamais écrasé, erreur `qualite:<id>` ; run disparu : erreur purgée ; idempotence sans écriture (date du fichier inchangée).
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** PASS + `test/marks.test.ts test/marks-accepted.test.ts` inchangés. **Étape 5 :** commit `feat(#42): MarksStore écrit et retire la marque qualite`.

### Task 8 — Lot 8 : Enregistrer la mesure par middleware après les cinq gestes (après #41)

**Fichiers :** C `src/quality/record.ts`, M `src/server/app.ts` (lignes `app.use(...)` et corps de décision, rien d'autre), C `test/quality-record-server.test.ts` (modèles : `test/authorize-server.test.ts`, `test/answers-server.test.ts`).

**Interfaces — produit :**
```ts
// src/quality/record.ts
export interface QualityRecorderDeps {
  marks: Pick<MarksStore, 'recordQuality' | 'clearQuality'>;
  runOf: (id: string) => { folder: string; status: string } | null;                    // index.get + settled
  proposalsOf: (id: string) => { fingerprint: string; grantable: number[] } | null;    // proposalsView du parent, recalculée
  questionsOf: (id: string) => readonly AnswerableQuestion[] | null;                   // questions servies (answerableOf)
  isTargetRoot: (id: string) => boolean;
  now: () => number;
  log: (message: string) => void;                                                       // console.error par défaut
}
export function qualityMiddlewares(deps: QualityRecorderDeps): Record<
  'authorize' | 'answer' | 'decision' | 'decisionUndo' | 'recette' | 'recetteUndo', MiddlewareHandler>;
```
**Forme commune :**
```ts
async (c, next) => {
  await next();                                  // la route répond, inchangée
  try {
    if (c.req.method !== METHODE || c.res.status !== SUCCES) return;
    const body = JSON.parse(new TextDecoder().decode(await c.req.arrayBuffer())); // cache de HonoRequest (hono 4.13, bodyCache)
    const reply = await c.res.clone().json();    // jamais c.res lui-même
    // marque du lot 1, puis deps.marks.recordQuality / clearQuality ; { ok: false } → deps.log
  } catch (error) { deps.log(`mesure de qualité non enregistrée : ${messageOf(error)}`); } // ne lève jamais, ne touche pas c.res
}
```
- **Ordre d'enregistrement** : dans Hono, un handler qui répond arrête la chaîne ; chaque `app.use(<chemin>, <middleware>)` se place donc **avant** la route qu'il enveloppe et s'exécute après elle grâce à `await next()`.
- **Corps relu** : `readJsonBody` lit `c.req.arrayBuffer()`, que `HonoRequest` garde dans `bodyCache` ; le middleware le relit après `next()`. Le test « texte = note envoyée » le prouve. S'il échoue (cache perdu derrière `bodyLimit`), cloner la requête avant `next()` (`c.req.raw.clone()`, lu seulement après un succès) ; ne jamais consommer le corps avant la route.
- `authorize` (202) : corps `{ allow, expect, note }` ; `proposalsOf(id)` ; empreinte différente de `expect` : rien, une ligne journalisée ; sinon `authorizeMark({ allow, grantable, note }, now)` sur le parent.
- `answer` (202) : `answersMark(questionsOf(id), validateAnswers(...).answers, note)` ; `null` : rien.
- `decision` POST (200) : `reply.decision.outcome === 'refused'` → `refusalMark({ status, targetRoot, motif, texte }, reply.decision.at)` ; `'accepted'` → `acceptMark(reply.decision.at)`.
- `decisionUndo` DELETE (200, `decision: null`) → `clearQuality(id, ['refuser', 'valider-revision'])`.
- `recette` (succès de la route de #41, nom relevé après fusion) : `recette.doneAt` → `recetteMark(doneAt)` ; `recette.classedAt` (Classer) → rien. `recetteUndo` → `clearQuality(id, ['recette'])`.

**Corps de décision** (seule modification de route, D220) : `DECISION_FIELDS = {'outcome', 'motif', 'texte'}` ; `MAX_DECISION_BODY = 12 * 1024` ; `motif` facultatif dans `REFUSAL_MOTIFS`, `texte` facultatif chaîne (sans NUL, bien formée, 2 000 points de code au plus) ; l'un ou l'autre avec `accepted` : 400. Un classement d'`A_REPONDRE` accepte les champs et ne les écrit pas.

- [ ] **Étape 1 : tests d'abord** : pour chaque geste, statut, en-têtes et corps de réponse identiques (`deepEqual`) avec et sans middleware, et avec un double de `recordQuality` qui échoue ou qui lève ; marque attendue dans `marks.json` (tel-quel, retouche avec texte = note envoyée, rejete avec motif) ; lanceur simulé en refus (409) : aucune marque ; empreinte changée entre la route et le middleware : aucune marque, une ligne journalisée ; corps de la revue ciblée 4 ; annulations de la revue ciblée 5 ; refus répété avec un autre motif ; Classer une recette : aucune marque ; `/api/health` porte `qualite:<id>` quand l'écriture échoue ; un seul appel au lanceur par geste. Contrôle de revue : `git diff origin/main -- src/server/app.ts` ne touche que les lignes `app.use`, `DECISION_FIELDS`, `MAX_DECISION_BODY` et `parseDecisionBody`.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** PASS + non-régression des gestes (liste plus haut) sans aucune modification de ces fichiers de test. **Étape 5 :** commit `feat(#42): mesure enregistrée par middleware après Autoriser, Refuser, Répondre, Valider et Recette faite`.

### Task 9 — Lot 9 : `GET /api/quality` (après le lot 8)

**Fichiers :** M `src/server/app.ts`, C `test/quality-route.test.ts`.

**Contrat :** `GET /api/quality?days=1|7|30` (absent → 30) ; 400 `{ error }` pour toute autre valeur ou tout autre paramètre ; 200 `QualityReport` (lot 3). Construction : `index.list()` sans entrées héritées, runs finis ; `quality = parseQualityMark(entry.marks.qualite, now)` ; `decidedEndAt` = `endedAt` du run, ou pour une racine de chaîne cible (`index.chainOf`) le plus grand `endedAt` de la chaîne qui précède `quality.at` ; `labelOf` depuis la vue du registre ; `pendingOf` depuis le calcul de la file de #41 (`src/server/decide.ts`). Aucune lecture de fichier par requête, aucune écriture.

- [ ] **Étape 1 : tests d'abord** : `days` absent, `1`, `7`, `30` ; `2`, `abc`, `days=7&x=1` → 400 ; garde `isQualityReport` vraie sur la réponse ; entrée héritée absente ; run d'un autre `host` compté ; marque forgée ignorée (revue ciblée 2) ; temps de décision d'une révision mesuré depuis la fin du dernier run de la chaîne ; dossier de runs identique avant et après (liste des fichiers et dates).
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** PASS. **Étape 5 :** commit `feat(#42): route GET /api/quality`.

### Task 10 — Lot 10 : Entrées : route, palette, Actions, fiche d'une action (après #41)

**Fichiers :** voir le tableau. Route `/qualite` (`parseRoute` → `{ name: 'quality' }`), hors barre haute, onglet Actions allumé sur `/qualite` (D211) ; bouton « Qualité » au bout de la barre de filtres d'Actions (outil, pas filtre) ; `ActionQualityBlock` sous la fiche, avant Paramètres ; palette : « Qualité » dans le groupe Écran, et « Qualité · <action> » quand la saisie nomme une action (ouvre `/qualite` avec l'action dépliée, `?action=<id>`).

- [ ] **Étape 1 : tests d'abord.** `quality-routes.test.ts` : `parseRoute('/qualite')`, avec `?action=` ; onglet actif = Actions. `palette-commands.test.ts` : commande « Qualité » (groupe Écran) ; « qual » + nom d'action propose sa qualité.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter (squelette branché par `SkeletonZone`, lecture de `/api/quality` rafraîchie sur les événements de marques). **Étape 4 :** PASS + build. **Étape 5 :** commit `feat(#42): entrées vers la qualité (Actions, fiche, palette)`.

### Task 11 — Lot 11 : Motif au refus dans Proposals et `/decider` (après #41)

**Fichiers :** voir le tableau. Au premier clic sur Refuser, `RefusalReasons` s'ouvre (D196, D209) ; le second confirme ; l'appel de refus envoie `motif` et `texte` seulement s'ils sont posés. Si #41 a déjà livré un emplacement de motif, `RefusalReasons` le remplace sans changer le flux de #41.

- [ ] **Étape 1 : tests d'abord** (`quality-refusal-ui.test.ts`, sur la fonction qui compose le corps, extraite dans `decideApi.ts`) : sans motif → `{ outcome: 'refused' }` exactement ; avec motif → `{ outcome, motif }` ; texte vide non envoyé.
- [ ] **Étape 2 :** FAIL. **Étape 3 :** implémenter. **Étape 4 :** PASS + tests de #41 sur `/decider` inchangés. **Étape 5 :** commit `feat(#42): motif de refus en un clic`.

### Task 12 — Lot 12 : Polish impeccable

Skill impeccable (`polish`, puis `audit`) sur `/qualite`, le bloc d'action et les puces : alignements, chiffres tabulaires, focus clavier, contraste des couleurs OK/PARTIEL/ECHEC en clair et sombre, mouvement réduit. Corrections dans les fichiers des lots 5, 10 et 11. Commit `style(#42): polish de l'écran Qualité`.

### Task 13 — Lot 13 : Docs (après #41)

`docs/guide-utilisateur.md` (écran Qualité, comment on compte, motif au refus, entrées), `docs/PRD.md` (exigence mesure de qualité), `DESIGN.md` et `.impeccable/design.json` (jauges variante B, tendance), ADR-0039 passée « Acceptée » avec les réponses d'Arnaud. Agent : opus pour l'ADR, sonnet pour le reste. Commit `docs(#42): guide, PRD, DESIGN et ADR-0039`.

### Task 14 — Lot 14 : Vérification à l'écran

Serveur de test sur le port **4797**, `AGENTICOS_CONFIG`, `AGENTICOS_RUNS_DIR`, `AGENTICOS_SUBJECTS_DIR`, `AGENTICOS_STATE_DIR` temporaires, `AGENTICOS_CLAUDE` vers le faux claude des tests ; jeu de runs et de marques sur 40 jours (dont une semaine à cheval sur un changement d'heure). Parcours : autoriser, refuser avec motif, répondre, valider une révision, recette faite, annuler ; voir chaque geste arriver dans `/qualite` sans rechargement. Clair, sombre, 375 px, 1 100 et 1 400 px, réseau ralenti (squelette visible puis remplacé sans saut). Captures dans le scratchpad. Arrêter serveur et navigateur à la fin.

### Task 15 — Lot 15 : Revue finale

Un agent **opus**, code et sécurité, sur `git diff origin/main` : le geste inchangé (comparer les réponses), marques forgées, texte non fiable, bornes du corps, aucun fichier hors propriété, aucun interdit touché. Corrections dans le même lot de travail.

### Task 16 — Lot 16 : CI locale

`npm run ci` (typecheck, suite complète lancée seule, veille bloquée, build) vert, après la revue et ses corrections, avant le push. Une seule PR pour #42.
