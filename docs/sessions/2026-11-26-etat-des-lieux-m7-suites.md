# État des lieux — M7 « Sujets », issue #30, 25 et 26 novembre 2026

La session a livré l'issue #30 « Suites entre actions », de son grilling à la preuve réelle en production. Trace : issue de session #74.

## 1. Le cadre

- #30 a été prise avant #39 : écart assumé à l'ordre D1 de #36.
- M5 reste en observation jusqu'au 30 novembre. Le travail s'est fait dans le worktree `C:\dev\agenticos-m7`. La copie OneDrive n'a été mise à jour que par `git pull` après la fusion. Aucun identifiant technique n'a été renommé (#51). Un run sans paramètre `questions` garde consigne, `system-prompt.md`, `meta.json` et `report.md` identiques à l'octet.
- Sous-agents, selon la tâche :
  - opus : l'ADR, les maquettes, la revue finale ;
  - sonnet : les lots A à D, les revues par lot, les corrections, le jeu de démo ;
  - haiku : les re-revues courtes et le premier jet des docs.
- Lots B et C (CLI et serveur) en parallèle, sur des fichiers disjoints.

## 2. Décisions

| Réf. | Décision |
|---|---|
| D41 à D52 | Grilling en questions interactives : sujet hérité, étape « Révision de la spec » du parcours, composition par le CLI (`--questions-from`), bloc `traitees`, validation explicite, retour des non traitées, droits de product-spec, écritures fournisseurs libres, `ref` documenté dans `_statut.md` après le 30 novembre, rien à changer dans le council, budget de 2 runs (6 $), circuit reconduit |
| D53 à D56 | Conception : type `questions` (un seul, requis, runner claude), lien `questionsFrom`, verrou porté par le CLI et pré-contrôlé par le serveur, boîte CR |
| D57 à D60 | Maquettes : panneau sur place, bouton grisé avec raison, pas d'aperçu brut, questions traitées dans un repli |

Détail dans #30 (deux commentaires de décisions et le bilan), dans ADR-0031 et dans la précision d'ADR-0025.

## 3. Ce qui a été livré

| Dépôt | Référence | Contenu |
|---|---|---|
| AgenticOS | PR #84 (`9d5c8bc`) | Type de paramètre `questions` ; `run --questions-from --expect` ; lien `questionsFrom` ; fragment `_traitees.md` et `treatedQuestions` ; marque `accepted` et « Valider la révision » ; verrou de l'origine calculé à la lecture ; écrans « Envoyer à… », verrou, retour ; boîte CR ; ADR-0031 ; PRD R56 à R64 ; guide |
| AgentQA | `9a3415f` | Consigne `qa-testabilite` : bloc `questions` avec `ref` en fin de rapport |
| AgentPO | `4069108` | Mode révision du skill `product-spec`, ligne au registre des skills |
| AgentPO | `d16b60b` | Action `revision-spec` (paramètre `questions`, droits de product-spec, Jira proposable : `editJiraIssue`, `addCommentToJiraIssue`) et étape `revision-spec` du parcours `produit` |

## 4. Preuves

- **CI locale** verte avant le push, lancée seule, veille bloquée : 1 940 tests, 0 échec, 2 sautés. Elle a été relancée après la fusion d'`origin/main`, qui n'apportait que des docs. CI GitHub verte.
- **Revues par lot** (A, B, C, D) suivies de leurs corrections et re-revues.
- **Revue finale opus indépendante** : 0 critique. Ses 3 importants et 11 mineurs ont été corrigés en une seule vague, puis revérifiés. 5 mineurs résiduels sont gardés en note (§ 5).
- **Dashboard** vérifié sur un serveur de démo isolé (faux claude), en clair, en sombre et à 375 px. Les gestes ont été essayés : envoi, cible, validation, retour, état sans action compatible. Trois défauts de rendu ont été corrigés.
- **Production** :
  - pull, build et redémarrage de `\AgenticOS\serveur` à 10 h 41, hors créneau et sans run en cours ;
  - `/api/health` sans erreur, registre sans erreur après chaque écriture des fournisseurs ;
  - `revision-spec` vue en `questionsOnly`.
- **Preuve réelle (D51)**, 3,98 $ sur 6 $ :
  1. **Premier `qa-testabilite`** : `ECHEC`, « worker jamais démarré », 0 $. Le démarrage à froid a dépassé 60 s juste après le pull et le build dans OneDrive. Une reproduction par tâche planifiée avec le faux claude passe, `veille` comprise : ce n'est pas une régression.
  2. **`qa-testabilite` relancé** (IDT-15798, ticket IDT-15961, Opus) : `OK` en 5 min, 1,70 $. 8 questions, toutes avec `ref`. 2 refus de permission, sur des commandes composées par l'agent.
  3. **« Envoyer à… »** depuis le navigateur, en production : cible `20261126-110112-revision-spec-9b8b`. Sa ligne de commande ne porte que l'id d'origine, l'empreinte et le registre.
  4. **Révision** : `A_VALIDER` en 7 min, 2,28 $.
     - Une seule spec retrouvée : `circuit d'appro réception/IDT-15798-notifications-circuit-reception.md`, passée à `Révisions : 1`.
     - 5 ids traités avec leur résumé : Q-01, Q-18, Q-19, Q-20, Q-21.
     - 1 proposition `addCommentToJiraIssue` sur IDT-15961.
     - Refus de permission sur la lecture d'AgentQA, des dossiers de recette (`ibatsolution-testci`, `code-testci-graphify`) et des commandes composées.
     - L'origine est verrouillée « à valider ».

## 5. Ce qui reste

- **Geste d'Arnaud** sur la cible `20261126-110112-revision-spec-9b8b` :
  - relire la spec révisée ;
  - décider du commentaire Jira par « Autoriser et continuer » ou non ;
  - « Valider la révision » pour fermer les 5 questions traitées, ou « Classer ».
- **Fichier modifié non commité dans AgentQA** : `campagnes/IDT-15798/IDT-15961/testabilite.md` (testabilité refaite par le run réel), à garder ou à restaurer.
- **Droits de `revision-spec`** : la révision n'a lu ni le `testabilite.md` d'AgentQA, ni le code de recette, ni Jira. Candidats, à décider avec Arnaud :
  - le dossier `AgentQA/campagnes` en lecture ;
  - `ibatsolution-testci` et `code-testci-graphify` dans `add_dirs` ;
  - une lecture Jira.
- **`ref` dans `prompts/_statut.md`** (D49) : petite PR après le 30 novembre, empreintes M5 régénérées.
- **Délai de 60 s avant « worker jamais démarré »** : trop court pour un démarrage à froid sur OneDrive juste après un pull. Préexistant ; issue à ouvrir si cela se reproduit.
- **Mineurs gardés en note** par la revue finale :
  - une cible créée avant son origine reste vue comme racine dans `sendOriginOf` ;
  - `DELETE` d'une marque `accepted` à date non ISO ;
  - 409 `busy` sans raison dédiée dans l'écran de réponse ;
  - garde de `params` non objet absente de `view.ts` ;
  - libération du verrou en mémoire après une exception, non testée.
- **Suite de M7** : #39 (timeline), #40, #38, et les ajouts des 25 et 26 novembre (#76, #78, #79, #81, #82). M5 : observation jusqu'au 30 novembre.
