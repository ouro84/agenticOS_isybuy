# #131 · Décisions d'épuration de l'IHM

Arrêtées avec Arnaud le 7 décembre 2026, après l'audit écran par écran (`audit.html`) et trois tours de grilling. Critère de tri : on garde ce qui sert à décider (lancer, suivre, relire le CR, valider ou relancer) ; le reste se replie ou disparaît.

Sauf mention contraire, les verdicts de `audit.html` sont acceptés tels quels. Ce fichier liste les décisions qui les complètent ou les corrigent.

## Navigation

- Quatre onglets, avec leurs libellés toujours visibles : **Accueil · Lancer · Runs · Sujets**.
- Accueil : fusion d'Aujourd'hui et du Dashboard.
- Lancer : l'écran Actions, renommé.
- Runs : fusion de « Run en direct » et d'Historique. Les runs en cours sont épinglés en tête.
- Décider sort de la barre et devient le filtre « À décider » de Runs. Raison : Arnaud décide le plus souvent depuis le CR, parce qu'il a besoin du contexte du run. L'onglet Runs porte des pastilles chiffrées (en cours, à décider).
- Les quatre compteurs de la barre deviennent des pastilles sur les onglets.
- La pastille d'autonomie passe dans la vue À décider.
- Le son et le thème passent dans le menu d'iZy.
- Le libellé « Commandes Ctrl K » reste toujours visible.
- Le bandeau « problèmes côté serveur » tient sur une ligne, dépliable, en langage de PO, et ne montre que ce qui bloque un geste.

## Accueil

- Ordre : Ce qui bloque, En cours, À relire, **Sujets récents** (gardés, contrairement à l'audit), Agenda, Ensuite replié.
- « Lancer une action » est le bouton principal, en tête.
- Un bloc dont la source n'est pas branchée ou reste vide (agenda, roadmap Notion, mentions Jira) est masqué, sans état vide. Le branchement des sources relève de l'installation (#49, #51).

## Run, en direct et terminé

- Déroulé de l'agent : seuls les messages de Claude (bulles vertes) sont visibles par défaut, en fil compact. Les appels d'outils vont dans « Détails techniques », replié. Exception : un appel en erreur reste visible, avec un lien pour approfondir.
- Le graphique à barres de l'Enregistreur disparaît.
- Un seul bloc replié « Détails techniques » : instruments, appels d'outils, fiche technique, métadonnées, transcript.
- Fichiers produits : **dans la colonne de droite, sous la fiche**, pour les voir en haut d'écran même sur un long CR.
- Le bouton principal suit le statut : Valider, Répondre, Rejouer ou Terminé. La barre de gestes reste collante.

## Lancer et fiche d'action

- L'exécutant reste visible, en clair : « Skill : product-spec ». C'est le nom de la skill appelée, qui sert aussi pour les demandes passées en session Claude hors d'iZy OS. Le libellé suit le runner : skill, consigne ou script.
- L'id de l'action en police mono et la pastille du fournisseur passent dans les options repliées.
- « Ce que fait cette action » : la première phrase reste visible sous le titre, et un lien « Plus » déplie le reste.

## Sujets

- Les sujets **actifs** passent en tête de l'écran : c'est pour eux qu'Arnaud y va.
- Chaque sujet actif porte des pastilles de lien vers Jira et vers Notion, qui s'ouvrent dans un nouvel onglet.
- La pastille « Suivi · écart » apparaît dans la liste Sujets et dans l'en-tête de la fiche sujet. Elle ouvre l'écran de suivi.

## Fiche sujet

- Le repère de l'étape en cours passe **au-dessus** de la frise du parcours.
- On garde la légende et les flèches de retour, contrairement à l'audit.
- On garde « Marquer fait » dans le détail de l'étape, contrairement à l'audit : c'est le seul moyen de valider une étape sans action.
- Documents :
  - les documents qui ne viennent pas d'une action (déposés, liens) passent en tête de liste ;
  - les documents produits par les actions sont groupés par action et repliés par défaut.
- L'encart « Suivi post-livraison » descend sous le parcours.

## Vocabulaire

- On garde « run » et « CR » : c'est le vocabulaire fixe du PRD.
- Fournisseur, runner et session ne restent visibles que dans les détails techniques.
- « Pré-vol » devient « Avant de lancer ».

## Écarts de données, corrigés dans #131

- La tuile « À traiter » ne compte que ce qui attend encore une décision. Aujourd'hui, elle compte tous les A_VALIDER et A_REPONDRE (`HistoryTiles.tsx`).
- Le tampon de fin d'un run montre la décision prise (par exemple « Validé le 4 déc. ») au lieu de « À valider ».
- L'axe « Part d'écran » du suivi n'affiche plus de valeurs arrondies fausses.

## Maquette

Les six écrans principaux, sur une planche HTML statique dans ce dossier, avec le style de l'app :

1. la barre haute ;
2. l'Accueil ;
3. le Run, en direct et terminé ;
4. Runs, avec le filtre À décider ;
5. Lancer et la fiche d'action ;
6. Sujets et la fiche sujet.

Qualité et l'écran de suivi changent peu : on les traite directement dans le code.
