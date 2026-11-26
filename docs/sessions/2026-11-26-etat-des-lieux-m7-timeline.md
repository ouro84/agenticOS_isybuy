# État des lieux — M7 « Sujets », issue #39, 26 novembre 2026

La session a livré l'issue #39 « Timeline d'un sujet : enchaîner et reprendre les étapes », du grilling à la preuve réelle en production. Trace : issue de session #88.

## 1. Le cadre

- Suite de l'ordre D1 de #36 après #30. M5 reste en observation jusqu'au 30 novembre : `run`, `continue`, le worker, le runner et les permissions n'ont pas changé ; un run garde consigne, `system-prompt.md`, `meta.json` et `report.md` identiques (empreintes `test/fixtures/m5/` vertes).
- Travail dans le worktree `C:\dev\agenticos-m7` ; la copie OneDrive n'a été mise à jour que par `git pull` après la fusion.
- Sous-agents :
  - opus : l'ADR, les maquettes, la revue finale ;
  - sonnet : les lots A à E, les revues par lot, les corrections, les docs ;
  - haiku : les re-revues courtes.
- Lots B, C et D en parallèle sur des fichiers disjoints ; le chef commitait par lot.

## 2. Décisions

| Réf. | Décision |
|---|---|
| D61 à D73 | Grilling en questions interactives : runs comptés et run qui fait foi, cinq états, action dans deux étapes, marques par `agenticos sujet marquer` dans `etapes.json`, marques sur toute étape, repère chronologique et étape suivante par le graphe, deux jetons seulement, révision de la spec traduite de l'état de l'envoi, reprise, lancement direct confirmé en une ligne, formulaire pour les autres étapes, place (page du sujet et « Ensuite » de l'accueil), budget et circuit |
| D74 | Maquettes : variante B (stations horizontales) |
| Arbitrages | À date égale, le run l'emporte sur la marque ; un 400 au lancement direct affiche l'erreur et un lien vers le formulaire ; `subject-mark` n'attend pas l'index dans la porte de lancement ; la preuve réelle passe par un run Sonnet (aucune action Haiku dans le parcours `produit`) |

Détail dans #39 (deux commentaires de décisions et le bilan) et dans ADR-0032.

## 3. Ce qui a été livré

| Référence | Contenu |
|---|---|
| PR #91 (`8c81af6`) | `src/subjects/timeline.ts` (calcul pur), `src/subjects/marks.ts` et `mark-step.ts` (`etapes.json`, `agenticos sujet marquer`, verrou `subjects`), routes `GET /api/subjects*` (`timeline`, `next`, `lastRun.stepLabel`) et `POST`/`DELETE /api/subjects/:id/steps/:step/mark` (commande `subject-mark` du launcher), frise B (`SubjectTimeline.tsx`, `StepActions.tsx`), `#continuer` sur la page d'un run, « Ensuite » de l'accueil, avertissement d'une action portée par deux étapes ; ADR-0032 ; PRD R65 à R80 ; guide ; invariant dans `CLAUDE.md` |

## 4. Preuves

- **CI locale** : une seule passe après la revue finale et ses corrections, suite lancée seule, veille bloquée : 2 122 tests, 2 119 verts, 0 échec, 3 sautés ; typecheck et build verts. CI GitHub verte.
- **Revues** : une revue par lot (A à D) suivie de corrections et de re-revues ; revue finale opus indépendante : 0 critique, 2 importants (motif d'un refus de marquage, focus après l'annulation de la confirmation) et 6 mineurs, tous corrigés puis revérifiés.
- **Dashboard** sur un serveur de démo isolé (faux claude, trois sujets dont un clos), en clair, en sombre et à 375 px. Gestes essayés : marquer, lancement direct confirmé, Rejouer, étape suivante après un retour, sujet clos, accueil, Échap. Deux défauts vus à l'écran et corrigés (faux « introuvable » sous chaque étape à action, message de marque gardé).
- **Production** : pull, build et redémarrage de `\AgenticOS\serveur` à 13 h 48, hors créneau et sans run en cours ; `/api/health` sans erreur, registre sans erreur ni avertissement ; frises des trois sujets réels lues.
- **Run réel** : `20261126-135310-product-spec-a872`, retour vers la spec du sujet IDT-19696 lancé depuis la frise (formulaire prérempli). Pendant le run, l'étape Spec est « en cours » et `next.running` la nomme. Fin : `PARTIEL` en 4 min, 1,21 $ (« rien à composer ni à créer : la spec est validée et ses 11 tickets existent ; seul Q6 reste ouvert »), une commande refusée (`Get-JiraExtract.ps1 -Profil revision-spec`). Après le run : Spec « fait » avec le rappel « partiel », repère sur Spec, étape principale Maquette (lancement direct).

## 5. Ce qui reste

- **Réglage d'Arnaud** : la règle « CI après la revue finale et ses corrections, une seule passe » est notée en mémoire (une CI lancée en parallèle de la revue a dû être refaite).
- **Auto-fix d'une PR** : `set_monitor` est refusé par le classifieur du mode auto sans demande explicite ; Arnaud l'active lui-même.
- **Limites acceptées par ADR-0032** : horloges de deux PC, verrou des sujets local à une machine, marque posée par le CLI direct qui masque un run en cours, `A_REPONDRE` classé qui reste « à reprendre ».
- **Continuer depuis la frise** : vérifié jusqu'à l'ouverture de la page du run (`#continuer`) ; l'ouverture de la zone sur un run continuable n'a pas été vue (le faux claude n'a pas de session reprenable).
- **Reste de #30** : la révision réelle `20261126-110112-revision-spec-9b8b` attend toujours la validation d'Arnaud ; `ref` dans `prompts/_statut.md` après le 30 novembre.
- **Droits de `product-spec`** : le run réel a vu refuser `Get-JiraExtract.ps1 -Profil revision-spec` (commande hors des règles de l'action) ; à décider avec Arnaud, comme les droits de `revision-spec` restés en note après #30.
- **Suite de M7** : #40, #38, et les ajouts #76, #78, #79, #81, #82. M5 : observation jusqu'au 30 novembre.
