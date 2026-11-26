# État des lieux : M7 « Sujets », issues #40, #79 et #82, 26 novembre 2026

La session a mené trois issues de M7 en parallèle, du grilling à la livraison en production. Trace : issue de session #93.

## 1. Le cadre

- Un worktree hors OneDrive par issue (`C:\dev\agenticos-m7-40`, `-79`, `-82`), une branche et une PR par issue ; fusion dans l'ordre #82, #40, #79 (échéance de #82 le 15 décembre ; #40 puis #79 se partagent `api.ts`, `app.ts` et la palette), chaque branche rebasée sur `origin/main` avant sa CI.
- M5 reste en observation jusqu'au 30 novembre : `run`, `continue`, le worker, le runner et les permissions n'ont pas changé ; `snapshotAction` recopie le nouveau champ `description` sans modification ; empreintes `test/fixtures/m5/` intactes.
- Sous-agents (modèle fixé à chaque délégation) :
  - opus : critique impeccable de #79, maquettes des trois issues, ADR-0033 à 0035, revues finales de code et de sécurité (deux par issue) ;
  - sonnet : plans, lots d'implémentation avec leurs tests, vérifications à l'écran, passes d'homogénéisation impeccable, corrections ;
  - haiku : recherches, docs, relevé des globs `outputs`.
- Cadence : lots disjoints en parallèle (jusqu'à dix agents), le chef commitait par lot (`git add` fichier par fichier) ; une seule CI locale par issue, après la revue finale et ses corrections, lancée seule.

## 2. Décisions

| Réf. | Décision |
|---|---|
| D75 à D78, D90 | #40 : panneau « Documents » (liens et fichiers produits, lus sans copie), filtres de la liste, palette inchangée, modèle extensible (source `lien`, `run`, plus tard `pj`), un run réel Sonnet (budget) |
| D79 à D85, D98 à D101, D106, D107 | #79 : Actions par étape de parcours avec fournisseur en puce, Historique par jour avec bascule par action, bandeaux repliés, cinq groupes de statut, paramètre et sujet sur la ligne, filtre Sujet visible, recherche d'Actions, description d'une phrase par action (champ optionnel du manifeste) |
| D86 à D89, D102 à D105 | #82 : bonnet penché en composant autonome, banque `noel` à 40 %, neige sur l'accueil et l'Inbox, interrupteur visible en décembre seulement, guirlande fine, répliques rédigées par moi et relues en PR |
| D91 à D97 | #40 : documents = fichiers produits seulement (pas le CR), versions repliées, aperçu rendu (Markdown) et application Windows, « à reprendre » = question ou proposition à valider, ou dernier run en échec sans rejeu ; globs `outputs` laissés à AgentPO |
| D96, D97 | ordre de fusion #82, #40, #79 ; passe d'homogénéisation impeccable sur les pages touchées |
| D108 à D112, D123 | #82 : bonnet B « Pointe » (validé après deux corrections de pose), guirlande « Ampoules », neige devant le contenu, une seule case |
| D113 à D117 | #40 : variantes A (panneau) et B (filtres), plaques Notion et Jira gardées au bandeau, pictogrammes à infobulle |
| D118 à D122 | #79 : Actions A avec routines en cartes, Historique barre B, bandeaux sous la barre, description sous chaque libellé |
| D124 à D130 | #40, revue : `.html` produit non ouvrable (décision d'Arnaud), risque Office accepté et écrit, prédicat de chemin unique avec lettre de lecteur, `realpath` mémoïsé, lecture défensive face à un ancien serveur |
| Défauts retenus sans question | D112, D117, D122 : voir les issues et les PR |

ADR : 0033 (documents d'un sujet), 0034 (regroupements, filtres et description des actions), 0035 (saison de Noël). Le grilling a eu trois tours (D75 à D107) après un premier tour jugé trop léger par Arnaud.

## 3. Ce qui a été livré

| Réf. | Contenu |
|---|---|
| PR #96 (`a27e4a7`), #82 | `IzyHat` (six mines, ancres), guirlande `--garland-h`, neige, banque `noel` (50 répliques, schéma serveur strict), préférence `saison`, menu d'iZy et palette, correctif du menu à 375 px ; ADR-0035 |
| PR #97 (`8bd3f04`), #40 | panneau Documents, aperçu, ouverture et explorateur (`Show-InExplorer.ps1`), liste filtrable, « à reprendre », garde de chemins ; ADR-0033 |
| PR #99, #79 | Actions et Historique refaits, `description` du manifeste, `paramPreview`, `subjectId`, `journeys`, palette ; ADR-0034 |

## 4. Preuves

- CI locale, une seule passe par issue, suite lancée seule, branche rebasée : #82 2 229 tests (2 226 verts, 3 sautés) ; #40 2 480 (2 477 verts) ; #79 2 669 (2 666 verts) ; typecheck et build verts.
- Revues opus indépendantes (code et sécurité) pour chaque issue : un critique trouvé (écriture d'URL d'Actions qui effaçait `?sujet=` et `?from=`), plusieurs importants et mineurs, tous corrigés.
- Vérification à l'écran de chaque issue sur un serveur de démo isolé (ports 4795 à 4797), clair, sombre, 375 px, gestes réels ; défauts corrigés : réplique de fête pendant une panne (#82), débordement par une valeur de paramètre sans espace et « Tout » affiché pressé à tort (#79).
- Production : #82 (redémarrage 18 h 01) et #40 (18 h 26) livrées, `/api/health` et registre sans erreur.

## 5. Ce qui reste

- **Globs `outputs` chez AgentPO** : `product-maquette` et les trois rituels appliqués à la demande d'Arnaud (AgentPO #93, commit `5386362`, registre de production sans erreur). Restent à décider : `product-spec` et `revision-spec` (livrable hors du `cwd`, invisible), `rafraichissement-graphe` (`.log` et `.err` refusés : faire écrire un résumé `.md` ou `.txt` à `Update-Graph.ps1`).
- **20 descriptions d'actions** à appliquer par Arnaud dans le manifeste d'AgentPO : `docs/sessions/2026-11-26-descriptions-actions-agentpo.md`.
- **Run réel Sonnet de #40 non lancé** (action avec `outputs` et sujet à choisir avec Arnaud).
- **Ouverture et explorateur à contrôler en production** : aucune fenêtre n'est apparue depuis le serveur de démo lancé dans la session du bureau de Claude ; si le même effet apparaît en production, retirer `detached` de `launchDetached` (`src/server/open.ts`).
- **50 répliques de saison** à relire (`.paul/phases/08-sujets/82-noel-repliques.md`).
- **#98** : aligner `GET /api/runs/:id/outputs/:n` sur la garde du registre (ADR-0015).
- **Retouches visuelles héritées, rassemblées dans #101** (et non dans #78, qui ne traite que les squelettes de chargement) : cadre du menu d'iZy, libellé du voyant « Prochain passage » coupé à 375 px, gouttière de 1 px de la barre, cibles tactiles du bandeau (30 à 32 px) et de l'encadré de santé (40 px), libellés de semaine du relevé qui se chevauchent à 375 px, défilement perdu au retour arrière dans l'Historique, hauteur de 34 px des segments sans jeton.
- **Réglage d'Arnaud** : fixer ou non `part_noel` ; `agenticos:izy:date` reste active en production (ADR-0035).
- **Observation de M5** jusqu'au 30 novembre, puis `ref` dans `_statut.md` ; suite de M7 : #78 (squelettes de chargement), #101 (retouches visuelles), #38, #76, #81.
- Pas de `hideSubject` appelant dans `HistoryRow` (la page d'un sujet passe par `RunLine`) : prop conservée.
