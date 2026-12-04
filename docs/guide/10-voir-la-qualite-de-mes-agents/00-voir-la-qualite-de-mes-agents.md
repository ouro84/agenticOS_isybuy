# Voir la qualité de mes agents

L'écran **Qualité** (`/qualite`) dit, action par action, ce que je prends tel quel, ce que je retouche, ce que je rejette, et si ça s'améliore. Je l'ouvre :

- par le bouton **Qualité** au bout de la barre de filtres d'Actions (l'onglet Actions reste allumé) ;
- par le lien **Toute la qualité** du bloc Qualité de la fiche d'une action : l'écran s'ouvre sur cette action, dépliée ;
- par la palette (`Ctrl+K`, « qualité ») ; « qualité » suivi d'un mot du nom ou du fournisseur d'une action propose « Qualité · <action> », qui ouvre l'écran sur elle ;
- par l'adresse : `/qualite?action=<id>` déplie l'action.

**Ce qui est mesuré.** Un geste de ma part sur le travail d'un agent. Trois verdicts :

- **Tel quel** : toutes les propositions accordables autorisées sans précision, révision acceptée, réponses toutes sur la recommandation de l'agent, recette faite.
- **Retouché** : autorisation partielle ou avec une précision, réponse qui s'écarte de la recommandation.
- **Rejeté** : « Tout refuser », avec ou sans motif, ou « Classer » une révision (un classement de révision vaut un rejet sans motif).

Ne comptent pas : « Classer » un CR à répondre sans répondre, un run OK ou PARTIEL que je n'ai fait que lire (la lecture automatique ne vaut pas validation), une recette classée sans être faite. Le serveur note le verdict dans le `marks.json` du run décidé, juste après le geste, sans rien changer à ce que le geste fait ; « Annuler » un refus, une validation de révision ou une recette faite retire la mesure (une autorisation ne s'annule pas). L'historique commence au jour du déploiement.

**Les jauges du jour et de la semaine.** Quatre instruments en tête : **Runs OK** (part des runs du jour qui finissent OK ; à valider et à répondre comptent OK, arrêté se compte à part), **Coût**, **Temps machine** (somme des durées des runs) et **Temps de décision** (médiane du temps entre la fin d'un run et ma décision). Chacun donne le chiffre d'aujourd'hui en gros, la semaine à côté (du lundi au dimanche), la tendance, et sept barres, une par jour : aujourd'hui en sarcelle, un jour sans valeur en trait plat, et pour Runs OK le pied rouge qui dit la part des pannes. Survoler une barre donne le jour et sa valeur ; un lecteur d'écran lit les sept valeurs.

**La tendance.** Les 7 derniers jours (aujourd'hui compris) sont comparés à « d'habitude », la moyenne des 4 semaines d'avant (jours 8 à 35). Un mot porte le verdict :

- **mieux** (vert) et **moins bien** (ocre : le rouge reste aux pannes) ; un rejet, un coût ou un temps de décision en hausse est « moins bien » ;
- **comme d'habitude** : moins de 10 % d'écart relatif ;
- **pas assez de recul** : moins de 5 décisions sur 7 jours, ou moins de 2 semaines d'historique ; ni flèche ni couleur. Les premières semaines suivant le déploiement le disent presque partout ;
- **plus** ou **moins** pour le temps machine, sans couleur : ni bien ni mal.

La flèche dit seulement le sens de la valeur (elle monte, elle baisse), jamais le verdict. Sous le mot : l'écart chiffré, puis « 7 j : x ; d'habitude : y ». Il n'y a pas de trait « d'habitude » sur les barres.

**Le tableau par action.** Au-dessous, une ligne par action, sur la période que je choisis (**1 j**, **7 j**, **30 j** ; 30 j au départ). Un clic sur un en-tête de colonne trie, un second inverse ; l'ordre de départ est le nombre de décisions, décroissant, les actions sans décision en bas (« Pas encore de décision : n runs sur 30 jours », jamais 0 %). Les colonnes :

- **Décisions** : le nombre sur le nombre de runs, et une barre tel quel, retouché, rejeté ;
- **Tel quel**, **Retouché**, **Rejeté** : taux et nombre. La tendance de « tel quel » et de « rejeté » est toujours calculée sur 7 jours, quelle que soit la période du tableau ;
- **Motifs de rejet** : les motifs comptés (sous 1 400 px, ils passent dans le dépli) ;
- **D'affilée** : le nombre de « tel quel » de suite jusqu'à la dernière décision, sur toute l'histoire, quelle que soit la période, en cinq cases. À 5, une action au niveau « Après 5 » affiche le bouton **Passer en automatique** ; au niveau automatique, la cellule porte le badge **Auto** (et le nombre de gestes automatiques de la période), ou **Suspendue**. Rien ne passe en automatique sans mon clic (voir [Passer une action en automatique](02-passer-une-action-en-automatique.md#passer-une-action-en-automatique)).

Le chevron au bout de la ligne la déplie : les six comptes de motifs (les cinq puces et « sans motif ») et les derniers motifs et précisions, datés, avec le texte que j'ai écrit et un lien vers le run. Sous 1 100 px, chaque action devient une carte, sans tri possible : l'ordre reste celui du dernier tri choisi en bureau (par défaut, le plus de décisions d'abord). Au pied du tableau, **Comment on compte** (replié) redonne ces définitions, avec celle de la tendance.

**Le bloc de la fiche d'une action.** Sous la fiche du panneau Lancement, avant « Paramètres » : « Qualité · 30 jours », avec le nombre de décisions sur les runs, la barre, les trois taux (et la tendance de tel quel et de rejet), les motifs de rejet, « D'affilée » et le dernier motif avec son texte. Une action sans décision dit « Pas encore de décision » et le nombre de runs ; si son dernier run attend ma décision, elle le dit. « Toute la qualité » ouvre l'écran sur cette action. Le bloc a son squelette au premier chargement ; si la lecture échoue, il disparaît sans bruit (l'écran Qualité, lui, affiche l'erreur).

**Au fil de la journée.** L'écran se relit tout seul toutes les minutes tant que l'onglet est visible, sans repasser en squelette ; le changement de période garde la vue précédente le temps de la réponse. Les trois verdicts ont chacun leur forme (coche, demi-disque, croix), pas seulement leur couleur.

---
[Sommaire](../../guide-utilisateur.md)
