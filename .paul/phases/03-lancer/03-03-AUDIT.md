# Enterprise Plan Audit Report

**Plan :** .paul/phases/03-lancer/03-03-PLAN.md
**Audité le :** 2026-10-16
**Verdict :** conditionnellement acceptable ; prêt pour APPLY une fois les upgrades appliqués et 03-02 unifié

---

## 1. Verdict exécutif

Conditionnellement acceptable. ADR-0012 tient : Continuer est une commande du CLI qui partage `launchRun`, la file, le verrou et l'anti-doublon, la reprise passe par `--resume --fork-session` et une suite n'a jamais plus d'outils que son parent. Le grilling a déjà corrigé les erreurs les plus coûteuses de l'ébauche (reprise sans fork qui mêle deux transcripts, coût compté deux fois, consigne de preuve qui faussait l'état du brief). Le plan, lui, s'appuyait sur deux mécanismes de 03-02 sans vérifier comment ils lisent les runs existants, et laissait plusieurs chemins d'échec silencieux. Je ne l'aurais pas signé en l'état, pour six raisons :

1. **La clé de doublon d'une suite ne pouvait pas marcher.** Le plan passe `duplicateKey` en option à `launchRun`. Or `findDuplicate` recalcule la clé de chaque run existant à partir de `meta.actionId` et `meta.params` (`queue.ts`) : une suite déjà créée a donc la clé d'un run simple de son action. Deux effets : un second Continuer du même parent n'est jamais vu comme doublon (l'AC-1 échoue), et un `agenticos run brief-etat` lancé pendant qu'une suite de `brief-etat` tourne répond « Doublon » avec l'id de la suite, ce que le grilling exclut explicitement.
2. **`continue` ne recevait pas le registre du serveur.** La forme prévue `['continue', id, '--detach']` laisse le CLI charger `actions.yaml` par défaut. En production, le résultat est le même par hasard ; en test, le serveur tourne sur un registre de test et toutes les suites échouent en « action retirée du registre ». Surtout, cela rompt la règle de 03-01 : le registre transmis au CLI est celui du serveur, jamais un défaut implicite.
3. **Un CLI qui sort sans lire son stdin faisait tomber le serveur.** Le plan écrit la consigne dans un tube vers le CLI. Si le CLI sort avant de le lire (précondition échouée, crash), Node émet `error` (EPIPE) sur `child.stdin` ; sans écouteur, c'est une exception non rattrapée dans le process du serveur. Le serveur de la tâche tombe sur un clic.
4. **Une suite devenait la lecture d'état du brief.** `actionSummary` prend pour état d'une action cloud-trigger le dernier run, par `createdAt`, dont l'action ou l'instantané déclare `stateOf`. Une suite de `brief-etat` hérite de `stateOf` par l'instantané du parent. Un Continuer de `brief-etat` avec une consigne libre (« explique-moi l'état ») réécrit la carte du brief avec un verdict qui n'est pas une lecture d'état. La preuve réelle elle-même aurait fait de la suite la référence de la carte.
5. **Le coût différentiel pouvait disparaître sans bruit.** « Rapporté − rapporté du parent, borné à 0 » donne 0 dès que la règle est fausse (fork non cumulé) : le coût réel s'efface sans signal. Le plan ne disait pas non plus quoi faire d'un parent sans `reportedCostUsd` (tout run antérieur à 03-03) ni d'un parent ARRETE ou TIMEOUT sans `result`, donc sans coût.
6. **Rejouer une entrée héritée pouvait lancer deux routines AgentPO en même temps.** Les entrées du journal sont hors de la limite et de l'anti-doublon (ADR-0011). Le plan autorisait Rejouer sur une entrée dont l'action est connue, sans exiger qu'elle soit finale ni qu'aucune autre entrée de la même routine soit ouverte. Une routine en cours dans le Planificateur et sa relance par AgenticOS auraient écrit dans Jira côte à côte.

Défauts de moindre portée mais réels : les ids de session des fixtures (`sess-1234`) ne passent pas le motif `^[0-9a-f-]{8,64}$`, donc aucun parent de test n'était continuable ; le `sessionId` relu dans un meta.json synchronisé n'était validé qu'à la création, pas au moment où le runner le met après `--resume` (une valeur qui commence par `--` devient une option de claude) ; `replay-of` et `continue-of` sont déjà refusés par `PARAM_NAME_PATTERN`, alors que les vraies collisions, `detach` et `registry`, ne sont refusées que par la route POST, et que les ajouter à `RESERVED_PARAMS` rendrait `{{registry}}` valide dans une consigne ; un stdin non TTY qui ne se ferme jamais (mintty, tube oublié) bloquait le CLI sans fin ; un 409 du serveur et un 400 du CLI auraient rendu deux codes pour la même précondition ; la preuve réelle ne disait pas quoi faire si le fork n'était pas confirmé ; les tâches 1 et 3 étaient trop larges pour un implémenteur unique.

## 2. Ce qui est solide

- **Fork systématique.** Chaque suite a sa propre session : Continuer depuis n'importe quel run reprend exactement sa fin, un Stop (`taskkill /F`) sur une suite n'abîme pas le parent, deux reprises ne se mêlent jamais. C'était la décision au plus fort enjeu, et elle est la bonne.
- **Un seul chemin.** `continue` est une commande du CLI qui finit dans `launchRun`, sous le verrou de la file, avec les codes 0 à 4. Aucun lancement depuis le serveur, aucune exception pour M3 : « Autoriser et continuer » se construira sur la même commande.
- **Aucun élargissement.** `allowedTools` = parent ∩ registre, aucun `--permission-mode`, `extraTools` interne et vide. Un outil retiré du manifeste ne revit pas, un outil ajouté au manifeste n'entre pas dans une suite. Le cwd est celui du parent, donc le `.claude/settings.json` hérité aussi (ADR-0006).
- **Consigne par stdin.** Node vers Node, jamais en argument : le piège PowerShell 5.1 d'octobre ne peut pas revenir, et la consigne ne s'expose pas dans la liste des process.
- **Pré-contrôle du fichier de session par recherche dans `projects/*`.** Il ne dépend pas de l'encodage du nom de projet, que Claude Code ne documente pas, et suit le choix de Claude Code 2.1.223 de chercher dans tous les projets de la machine.
- **Rejouer par le registre actuel.** ADR-0009 tient : ce qui tourne est ce qui est validé maintenant, et chaque run garde sa consigne dans son instantané. La traçabilité repose sur deux instantanés lisibles, pas sur une promesse d'identité.
- **Une seule vraie paire de runs, bien choisie.** `brief-etat` est haiku, en lecture, à environ 0,15 $ ; la consigne « recopie ta ligne STATUT » ne peut réussir que si le contexte est repris. Tout le reste passe par fake-claude.
- **Le chargeur ne lit pas `resume`.** Il construit chaque action champ par champ et ignore une clé inconnue avec un avertissement : `resume` ne peut venir que de l'instantané d'une suite.

## 3. Failles et risques latents

1. **Anti-doublon d'un run lié.** Clé passée en option, jamais retrouvée sur un meta existant ; suite prise pour le doublon d'un run simple, et l'inverse.
2. **Frontière serveur → CLI.** `continue` sans `--registry` ; écriture sur un stdin que personne ne lit (EPIPE) ; code 2 du CLI traduit en 400 alors que le serveur répond 409 pour la même précondition ; limite du corps à 64 Ko qui refuse en 413 une consigne de 60 Ko riche en sauts de ligne une fois échappée en JSON, alors que le CLI l'accepte.
3. **Entrée de la consigne.** Décodage non défini (UTF-8 invalide, BOM, NUL, consigne faite d'espaces), priorité entre `--prompt-file` et stdin non dite, `--prompt-file` sur un dossier ou un fichier énorme, stdin non TTY jamais fermé. Et une consigne qui passerait par `substitute` perdrait ses `{{…}}` ou recevrait un `{{now}}` qu'Arnaud n'a pas écrit.
4. **Identifiant de session.** Validé à la création seulement ; le runner le relit dans un meta.json que OneDrive synchronise. Fixtures hors motif.
5. **Préconditions.** Parent EN_COURS au worker mort jugé « non final » faute de `markOrphan` préalable ; action du registre devenue invalide ou d'un autre runner non distinguée ; raisons en texte libre seulement, donc l'interface aurait parsé du français ; `continuable` sans borne de calcul (une lecture de `projects/` par run, si l'index l'avait mis dans les listes).
6. **Chaîne et boîte.** Le parent ne change pas de meta.json quand une suite naît : sans `updated` émis pour lui, il reste dans la boîte jusqu'au rescan de 60 s. Le plan ne disait pas si une relance fait sortir l'original de la boîte, ni comment l'historique groupe des suites quand la racine est sur une autre page ou exclue par un filtre. Les relances n'étaient visibles que dans un sens (`replayOf`), pas depuis l'original : R22 n'était tenue que pour les suites.
7. **État du brief.** Une suite lue comme une lecture d'état (voir verdict, point 4).
8. **Coût.** Borne à 0 silencieuse ; parent sans coût connu ; critère « cumulé ou non » décidé après avoir vu les chiffres, donc ajustable à la mesure.
9. **Entrées héritées.** Relance d'une entrée non finale ou pendant qu'une autre entrée de la même routine est ouverte ; `--replay-of legacy:<at>|<routine>|<état>` refusé par un motif d'id de run, ce qui rendait la relance d'une routine impossible.
10. **Cause d'un échec sans `result`.** « Première ligne utile » non définie : la première ligne de stderr est souvent un avertissement, l'erreur est en dernier. La cause s'affiche dans les listes, la boîte et les événements, plus largement que le CR : elle doit passer par le même masquage des secrets que les étapes. Le test `sans-resultat` existant attend l'ancienne cause.
11. **Preuve réelle.** Rien ne prouvait que le fork n'écrit pas dans la session du parent, ce qui est la raison même du fork ; aucune conduite si le `session_id` revenait identique ; le format réel de « session introuvable » restait une supposition alors qu'un appel sans coût le donne ; aucune preuve de Rejouer sur le serveur de la tâche.
12. **Tests.** Rien n'empêchait un test mal configuré de lancer le vrai `claude.exe` sur une reprise, donc de payer ; `FAKE_CLAUDE_RECORD` doublait `FAKE_CLAUDE_ARGS` et `FAKE_CLAUDE_STDIN`, qui existent déjà ; fake-claude émettait toujours le même id, donc ne savait pas simuler un fork.
13. **Taille et séquence.** Tâche 1 : dix fichiers, quatre critères, du pur et de l'intégration mêlés. Tâche 3 : détail, historique et formulaire. Six fichiers partagés avec 03-02, en cours d'APPLY : aucun parallélisme possible, et la dépendance n'avait pas de porte vérifiable.

## 4. Upgrades appliqués au plan

### Must-Have (bloquants)

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Clé de doublon d'une suite passée en option, jamais retrouvée par `findDuplicate` ; suite prise pour le doublon d'un run simple | Faits de l'audit, AC-1, tâche 1a (`queue.ts`), tâche 1b (`--replay-of`), vérification | `linkDuplicateKey(meta)` : `continue:<parentRunId>` pour un run lié, sinon `duplicateKey` ; appliquée par `findDuplicate` à chaque meta et par `admit` au candidat ; aucune clé en option ; tests dans les deux sens et entre parents ; grep d'une seule définition |
| 2 | `continue` lancé sans le registre du serveur | AC-1, AC-4, tâche 2 (`launcher.ts`), limites | `continue --registry` accepté ; forme `['continue', id, '--detach', '--registry', registryFile]` ; registre jamais choisi par la requête |
| 3 | EPIPE sur le stdin du CLI : exception non rattrapée dans le serveur | AC-4, tâche 2 (`launcher.ts`), critères de succès | Écouteur `error` sur `child.stdin` (EPIPE, ERR_STREAM_DESTROYED ignorés et consignés), décision par le code de sortie ; test avec un CLI qui sort sans lire |
| 4 | Une suite de `brief-etat` devient la lecture d'état de la carte du brief | Faits de l'audit, AC-4, AC-7, tâche 2 (vue), tâche 4, critères de succès | `actionSummary` ignore les runs à `parentRunId` non nul ; une relance reste une lecture ; AC-7 vérifie que `stateRun` désigne le parent après la suite |
| 5 | Identifiant de session validé à la création seulement ; fixtures hors motif | Faits de l'audit, AC-2, tâche 1a, tâche 1b (fake-claude) | `SESSION_ID_PATTERN` unique, lu par `checkContinuable`, `sessionFileExists` et `claudeArgs` (qui lève `LaunchError` hors motif) ; code `bad-session-id` ; fake-claude émet des UUID |
| 6 | Coût différentiel borné à 0 sans signal ; parent sans coût connu non traité | AC-5, tâche 1a (`differentialCost`), tâche 1b (worker) | Coût du parent = `reportedCostUsd ?? costUsd ?? null` ; inconnu → rapporté ; rapporté < parent → rapporté et ligne `system` au transcript ; invariant « somme de la chaîne = dernier rapporté » testé |
| 7 | Relance d'une entrée héritée non finale, ou pendant qu'une autre entrée de la même routine est ouverte | AC-3, tâche 2 (Rejouer) | Run ou entrée non final → 409 « run en cours » ; entrée héritée visible et non finale de la même action → 409 « routine en cours dans le journal du fournisseur » ; aucun spawn |
| 8 | Préconditions incomplètes ou incohérentes entre CLI et serveur | AC-2, AC-4, tâche 1a (`checkContinuable`), tâche 1b (ordre du CLI), tâche 2 (traduction) | `markOrphan` du parent avant de juger ; action du registre présente, valide et de runner claude ; codes stables (`not-final` … `action-missing`) avec raison ; code 2 de `continue` → 409 `{ error, reason }` ; ordre des contrôles fixé |
| 9 | Preuve réelle sans conduite si le fork n'est pas confirmé ; critère du coût décidé après la mesure | AC-7, tâche 4, vérification | Taille et mtime du fichier de session du parent avant et après ; critère « rapporté de la suite ≥ celui du parent → cumulé » écrit avant la mesure ; `session_id` identique ou parent modifié → Continuer désactivé (`fork-unconfirmed`), ADR-0012 revue avant UNIFY |

### Fortement recommandés

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Décodage et lecture de la consigne non définis ; stdin non TTY qui ne se ferme jamais | AC-2, tâche 1b (consigne) | `--prompt-file` prioritaire, fichier ordinaire de 64 Ko au plus ; stdin borné à 64 Ko + 1 octet et 10 s (`AGENTICOS_STDIN_TIMEOUT_MS`) ; UTF-8 strict, BOM retiré, NUL et consigne d'espaces refusés ; CRLF gardés |
| 2 | Consigne susceptible de passer par `substitute` | AC-1, tâche 1a (`buildContinuation`), tâche 1b, limites | Consigne jamais substituée ; pas de second `snapshotAction` ; test `{{now}}` intact |
| 3 | Limite du corps de la route Continuer plus stricte que celle du CLI ; contrôles du texte absents | AC-4, tâche 2 (Continuer) | Corps `{ prompt }` seul, 192 Ko au plus ; `prompt` 64 Ko UTF-8, sans NUL, bien formé, non vide hors espaces |
| 4 | Noms réservés visant des noms déjà impossibles ; `RESERVED_PARAMS` détourné | Faits de l'audit, AC-3, tâche 1a, `files_modified` | `CLI_FLAG_NAMES = ['detach', 'registry']` refusé par `load.ts`, distinct de `RESERVED_PARAMS` ; `app.ts` lit la constante ; `{{registry}}` reste une erreur ; constat sur `PARAM_NAME_PATTERN` consigné |
| 5 | `--replay-of` validé par un motif de run, ce qui interdit la relance d'une entrée héritée | AC-3, tâche 1b, tâche 2 (`launcher.ts`) | Run (`isRunIdShape`) ou entrée héritée (`legacy:` + règles d'`acceptableId`) ; `--replay-of=<id>` avant `--detach` ; `replayOf` écrit par `createRun` seul |
| 6 | Champs de lien et `resume` sans écrivain ni type définis ; ordre des arguments libre ; `extraTools` non câblé | AC-1, tâche 1a (instantané, champs de lien, `buildContinuation`) | Champs écrits une fois par `createRun` ; `resume` sur le seul type d'instantané ; `resumeSessionId` = `resume` testé ; signature `extraTools` vide et aucun flag pour l'alimenter ; ordre fixe des arguments |
| 7 | Cause « première ligne utile » non définie, non masquée ; test existant cassé | AC-5, tâche 1b, `files_modified` | Motif connu, sinon dernière ligne non vide, contrôles retirés, `maskSecrets`, 200 caractères, préfixe « claude sorti en code N : » ; `claude-runner.test.ts` mis à jour |
| 8 | Boîte et chaîne : parent pas rafraîchi, relances invisibles depuis l'original | AC-4, tâche 2 (index et vue), tâche 3a | `childrenCount`, `rootRunId`, `replayOf` dans `RunSummary` ; `updated` émis pour le parent ; relance sans effet sur la boîte ; `replays` et « Relance de … » dans le détail |
| 9 | Regroupement de l'historique indéfini avec filtres et pagination ; formulaire prérempli sans règle | AC-6, tâche 3b | Regroupement sans filtre et sur la page seulement, compteur du serveur, suite orpheline de page avec lien ; préremplissage limité aux paramètres déclarés, `from` invalide → formulaire vide |
| 10 | Route Rejouer en copie de POST /api/runs | AC-3, tâche 2 (validation partagée) | Une seule fonction de validation et de lancement pour les deux routes (422, noms réservés, longueur, 429, ingestion) |
| 11 | Garde non prouvée sur les nouvelles routes POST | AC-4, tâche 2 (tests) | Test Origin étranger et en-tête manquant sur replay et continue |
| 12 | `continuable` sans borne de calcul | AC-4, tâche 2 (vue) | Calculé dans le seul détail d'un run final claude, jamais dans les listes, la boîte, la recherche ni le SSE |
| 13 | Preuves réelles incomplètes alors que deux sont gratuites | AC-7, tâche 4 | Suite lancée depuis le dashboard de la tâche ; format réel de « session introuvable » par un appel `--resume` sur un UUID inexistant, arrêt si un modèle est appelé ; Rejouer d'une action script sans effet de bord sur le serveur de la tâche |
| 14 | Tests non hermétiques vis-à-vis du vrai claude ; fixture dupliquée | Tâche 1b (fake-claude, herméticité), vérification | `AGENTICOS_CLAUDE` contrôlé avant tout lancement ; `FAKE_CLAUDE_ARGS`/`STDIN` réutilisés, `CWD`, `CONFIG`, `SESSION_ID`, `COST` ajoutés ; id nouveau sous `--fork-session` ; scénario `session-introuvable` ; greps des options de permission ; deux passes de `npm test` |
| 15 | Tâches 1 et 3 trop larges ; dépendance à 03-02 sans porte | Contexte (porte d'entrée), tâches (découpage), `files_modified`, vérification | 1 → 1a (pur) + 1b (intégration) ; 3 → 3a (détail) + 3b (historique, formulaire) ; ordre strict ; APPLY après le SUMMARY de 03-02 ; noms livrés par 03-02 suivis tels quels |

### Différés (sans risque)

| # | Constat | Raison du report |
|---|---------|------------------|
| 1 | Action sans `model` reprise : modèle du transcript ou défaut des réglages, non documenté | Les actions claude qui comptent déclarent leur modèle (`brief-etat` : haiku) ; le modèle de `init` est relevé à chaque run, donc visible |
| 2 | Aucun indicateur quand la consigne d'une relance diffère de celle de l'original | Chaque instantané garde sa consigne (ADR-0012) ; un indicateur se calcule plus tard sans changer le format |
| 3 | Une suite de `brief-etat` hérite d'`ArtifactData`, qui autorise aussi l'écriture | Aucun élargissement par rapport au parent ; issue déjà ouverte depuis 02-04, à régler avant que M5 planifie la lecture |
| 4 | Le cwd du parent reste celui de la suite même si le manifeste a déplacé l'action | Décision d'ADR-0012 (identité de la session) ; le dossier doit exister, et le `.claude/settings.json` du cwd continue de borner les droits |
| 5 | Fichier de session effacé entre le pré-contrôle et le lancement (rétention) | Fenêtre de secondes sur une rétention de 30 jours ; l'échec reste visible, ECHEC « session introuvable » |
| 6 | Aucun avertissement avant l'expiration d'une session à 30 jours | Le bouton se grise avec la raison ; un compte à rebours est du confort |
| 7 | Coût cumulé d'une chaîne affiché dans le détail | Les données y sont (`costUsd` par run, invariant testé) ; l'affichage relève de M4 |
| 8 | Relance d'une entrée héritée dont l'origine est ensuite masquée par le dédoublonnage | Le détail affiche « run d'origine introuvable » ; l'entrée héritée disparaît au retrait du journal en M5 |
| 9 | Lecture de `projects/` à chaque ouverture d'un détail, sans cache | Quelques centaines de dossiers, un `stat` chacun, sur le seul détail ; à mettre en cache si le détail ralentit |

## 5. Préparation audit et conformité

- **Preuves.** Les droits d'une suite se prouvent par ses arguments réels : fake-claude enregistre argv, cwd, stdin et `CLAUDE_CONFIG_DIR`, et le test compare à parent ∩ registre, sans option de permission. Le fork se prouve sur le vrai couple de runs, par un nouvel id et un fichier de session du parent inchangé. Le coût d'une chaîne se prouve par un invariant, pas par un chiffre.
- **Échecs silencieux.** Un coût qui ne colle pas à la règle laisse une ligne au transcript au lieu d'un 0. Une consigne qui n'arrive pas fait sortir le CLI en 10 s avec un message. Un CLI qui sort tôt ne fait plus tomber le serveur. Un parent au worker mort est jugé avant d'être refusé. Une précondition rend un code stable et une raison lisible, des deux côtés.
- **Reconstruction après incident.** meta.json d'une suite porte `parentRunId`, `rootRunId`, `resumeSessionId`, son instantané (consigne d'Arnaud et note d'interruption comprises), `reportedCostUsd` et `costUsd` ; une relance porte `replayOf` et son propre instantané. `invocation.argv` dit `continue` ou `run --replay-of`. Les champs de lien ne changent jamais après la création.
- **Responsabilité des écritures.** `createRun` écrit les liens, le worker le reste, `markOrphan` dans les cas d'ADR-0010 et ADR-0011. Le serveur n'écrit rien dans `runs/` pour Rejouer ni Continuer, et ne journalise pas la consigne.
- **Ce qui échouerait encore à un audit réel.** L'élargissement par outil et non par cible (ADR-0006) : une suite de `brief-etat` peut, si la consigne d'Arnaud le demande, écrire dans ArtifactData avec l'outil que son parent avait déjà. C'est conforme à la décision, mais un auditeur externe le noterait. Et la règle du coût repose sur une seule mesure, sur un modèle (haiku) ; un autre modèle ou une version de Claude Code peut changer le comportement. La ligne de transcript du must-have 6 le rendrait visible.

## 6. Barre de release finale

- **Avant de livrer :** 03-02 unifié. AC-1 à AC-6 vertes, ajouts compris, en deux passes de `npm test`, sans claude réel ni dossier laissé. Greps des options de permission et des définitions uniques consignés. AC-7 tenue : même ligne STATUT, nouvel id de session, fichier du parent inchangé, carte du brief sur le parent, règle du coût fixée par le critère écrit d'avance. Format réel de « session introuvable » relevé. Tâche serveur redémarrée, `/api/health` sans erreur, Rejouer prouvé sur le serveur de la tâche.
- **Risques restants :** les différés ci-dessus. Le plus sensible est le n° 3 : la lecture seule d'ArtifactData n'est pas structurelle, et Continuer donne à Arnaud un moyen direct de demander une écriture à un agent de lecture. Il ne peut pas en obtenir plus que le parent n'avait.
- **Signature :** oui, avec les upgrades appliqués.

---

**Résumé :** 9 must-have et 15 fortement recommandés appliqués ; 9 points différés.
**Statut du plan :** mis à jour et prêt pour APPLY après l'unification de 03-02

---
*Audit réalisé par le workflow PAUL Enterprise Audit*
*Version du gabarit d'audit : 1.0*
