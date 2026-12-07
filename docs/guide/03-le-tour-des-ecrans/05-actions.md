# Lancer (`/actions`)

L'écran s'appelle **Lancer** dans la barre haute ; son adresse reste `/actions`. Deux colonnes : à gauche le panneau **« Que voulez-vous faire ? »**, qui liste les actions, à droite le panneau **Lancement** de l'action choisie. Le titre ne donne que le nombre d'actions lançables.

- La **barre de filtres** : un champ « Filtrer les actions : nom, description », puis le repli **« Plus de filtres »**, qui tient les puces **Tous** et une puce par fournisseur, et la bascule **Planifiées** (seules les actions dont une tâche du Planificateur porte un passage). Le repli s'ouvre de lui-même quand un de ces filtres est posé, et sa ligne compte les filtres actifs. Chaque mot tapé doit se trouver dans le libellé, l'identifiant, le fournisseur ou la description, sans accents ni casse. La touche `/` place le curseur dans le champ depuis l'écran (hors d'un champ de saisie), `Échap` efface la recherche. Le compte « 5 sur 21 actions » et « Réinitialiser » n'apparaissent que pendant un filtre. Le filtre est dans l'adresse (`q`, `provider`, `planned=1`) : il survit au rechargement et suit le lien vers une action.
- Le panneau **« Que voulez-vous faire ? »** range les actions en blocs, dans cet ordre. Un bloc vide disparaît.
  - **À regarder** : les actions dont le dernier passage est un défaut depuis moins de 14 jours (échec, panne, délai dépassé, arrêt, résultat inconnu), ou un passage manqué (la tâche planifiée n'a pas abouti, aucun run n'a suivi). Le plus récent d'abord ; une action en échec porte « Ouvrir le CR ». Un résultat plus récent qui n'est pas un défaut efface le défaut. Un CR à valider, à répondre ou partiel n'est pas un défaut : il relève de la boîte CR. Le bloc se replie et garde son état sur ce poste ; il disparaît tant qu'un filtre est posé.
  - **Un bloc par parcours** (« Sujet produit »…), dans l'ordre du registre : une entrée par étape qui a une action lançable, dans l'ordre des étapes. Une étape sans action lançable n'apparaît pas. Une action portée par plusieurs étapes apparaît sous chacune, avec « aussi dans » et le nom de ses autres étapes.
  - **À la demande** : les actions lançables qui ne sont ni planifiées, ni portées par une étape, ni de maintenance, dans l'ordre du registre.
  - **Planifiées**, replié en bandeau d'une ligne (« 11 actions · la prochaine dans 42 min : Relevé mensuel… ») ; « Ouvrir » le déplie. Il n'apparaît que s'il y a une action planifiée ou si le Planificateur est en erreur. Ouvert, il montre une carte par action planifiée, la plus proche en tête et mise en avant. Chaque carte donne le compte à rebours (« 12 min », « 5 h 08 »), la date du prochain passage, le libellé, le statut et le dernier passage écrit. Le voyant et le mot se lisent en tête de carte, à droite du compte à rebours : « Prochain » (losange sarcelle) pour la plus proche, « En cours » (losange bleu) quand un run de l'action tourne. Une tâche désactivée ou sans date se lit en mot, sans compte à rebours. Sous les cartes viennent la **Carte des passages** (repliée elle aussi) et les **Déclencheurs cloud**.
  - **Maintenance**, replié de même (« 5 actions · cloud vérifié à 10 h 17 ») : les actions d'iZy OS lui-même, reconnues par le registre (fournisseur AgenticOS, ou action qui rend l'état d'une autre), jamais par leur nom. Sous la liste, l'état du rapatriement cloud et le bouton **Rapatrier** (voir « Faire tourner une action sur claude.ai »). Une action de maintenance planifiée apparaît aussi dans Planifiées.

  Les deux replis s'ouvrent d'eux-mêmes quand l'action choisie y vit. Pendant un filtre, ils s'affichent ouverts, sans bandeau : un résultat ne se cache pas. Au pied du panneau, le lien **« Qualité des actions »** ouvre l'écran des décisions mesurées (`/qualite`, voir « Voir la qualité de mes agents ») : taux de validation et motifs de refus, sur 30 jours.

Une ligne d'action donne le voyant du dernier résultat, le libellé, la description sous le libellé (deux lignes au plus, texte entier dans l'infobulle), les noms des paramètres (trois au plus) et le dernier passage (« Échec · il y a 3 j », « En cours », « Jamais lancée »). Le fournisseur et le prochain passage n'ont plus de colonne : le fournisseur se lit dans « Options » du panneau Lancement, le prochain passage sur la carte du bloc Planifiées.

**L'infobulle d'action** s'ouvre après un court temps (0,4 s) quand la souris reste sur une ligne, ou quand la ligne prend le focus au clavier (`Tab`). Elle dit ce que fait l'action exactement, en trois parties :

- **Départ**, ce qu'on lui donne : chaque paramètre avec « requis », « facultatif » ou sa valeur par défaut ; « Lancée seulement par « Envoyer à… » » pour une action qui reçoit des questions ;
- **Déroulé**, où elle se place et ce qu'elle fait : chaque étape de parcours qui la porte, avec les étapes d'avant et d'après (« après Discovery · avant Refinement »), puis son skill et sa fiche d'agent ;
- **Arrivée**, ce qu'elle produit : les fichiers déclarés (`outputs`) et les outils qu'elle peut proposer en fin de run, à valider avant écriture.

Le texte du fournisseur (champ `details` du manifeste, voir « Déclarer une action ») vient en tête de sa partie ; ce qu'iZy OS déduit du manifeste suit, en plus petit. La description entière vient en tête, au-dessus des trois parties. Une partie qui n'a rien à dire ne s'affiche pas ; une action sans description ni rien à dire n'a pas d'infobulle. Une seule infobulle est ouverte à la fois. Elle se ferme quand la souris sort, quand le focus part, sur `Échap`, au défilement ou au clic. Elle ne contient aucun lien ni bouton : la ligne elle-même reste le lien vers l'action.

- La **Carte des passages**, dans le bloc Planifiées, est repliée en bandeau d'une ligne (« Carte des passages · 3 planifiées, prochain passage dans 12 min ») ; « Ouvrir » la déplie. Ouverte, elle montre un couloir par action planifiée sur 15 jours. Repères : dernier résultat (lien vers son CR), passage manqué (code au survol), prochain passage, trait « maintenant ». À gauche du couloir : le compte à rebours et la recharge (une case par douzième de l'intervalle entre deux passages).
- Les **Déclencheurs cloud**, dans le bloc Planifiées sous la carte des passages : une carte par déclencheur (« Déclencheur cloud », son horaire, l'état lu et « Lire le CR »). Ils tournent hors du poste : ils se lisent et ne se lancent pas d'ici.
- Le panneau **Lancement** (`/actions/:id`) montre l'action choisie, dans cet ordre (détail dans « Lancer une action ») :
  - le titre, puis la première phrase de **ce que fait l'action** et un lien **« Plus »** qui déplie le reste : le contenu de l'infobulle (Départ, Déroulé, Arrivée) ; « Moins » le replie ;
  - l'exécutant en clair (« Skill : `product-spec` », « Script », « Consigne ») et le **dernier résultat**, lien vers son CR ;
  - les paramètres, puis le sujet (facultatif) et les pièces jointes ;
  - **« Avant de lancer »**, seulement s'il y a quelque chose à savoir ;
  - le bouton **Lancer** ;
  - **« Options »**, replié : modèle, autonomie, planification (ou routine cloud), qualité sur 30 jours, puis l'identifiant de l'action, son fournisseur et sa fiche d'agent.

  Sans action choisie, `/actions` ne montre qu'une invite, avec le rappel de `/` et de `Ctrl+K`.
- Si aucune action ne correspond au filtre, l'écran le dit et propose « Réinitialiser » et, quand il y a une recherche, « Chercher dans les runs ».

Ce que l'écran retient sur ce poste (préférence du navigateur, jamais dans l'adresse) : « À regarder » ouvert ou replié (`agenticos:actions:regarder:v1`, ouvert par défaut) la carte des passages (`agenticos:actions:carte:v1`, repliée par défaut), et les blocs Planifiées (`agenticos:actions:planifiees:v1`) et Maintenance (`agenticos:actions:maintenance:v1`), repliés par défaut. Une action choisie qui est rangée dans l'un des deux ouvre son bloc pour la montrer, sans changer ce choix gardé. Aucun filtre n'y est gardé.

Les dates viennent du Planificateur de tâches Windows. La carte d'une action planifiée (prochain passage, dernier résultat) se lit ainsi :

- « Prochain passage » est relatif quand c'est proche (« dans 20 min », « aujourd'hui 12 h 45 », « demain 12 h 45 », « jeudi 12 h 45 »), absolu au-delà d'une semaine (« lun. 24 nov. 12 h 45 »). Le survol donne la date complète. « tâche désactivée » ou « en cours » quand le Planificateur le dit ;
- « Dernier résultat » est le statut du dernier run de l'action, avec un lien vers son CR. Les suites (Continuer, Autoriser) ne comptent pas.

Si la tâche a tourné avec un code non nul et qu'aucun run de l'action n'a commencé entre 2 minutes avant et 10 minutes après, l'action passe dans « À regarder » et son panneau Lancement le dit sous « Avant de lancer » (« Passage planifié manqué …, code … : aucun run n'a suivi »). Le code vient du Planificateur : `1` est le code de sortie du script, `0xC000013A` un process interrompu (fermeture de session, arrêt du PC).

Le rapprochement se fait par le nom ou par la commande : une tâche est rattachée à l'action dont l'identifiant est son nom, ou dont la commande lance `run <action>` sous un autre nom (`\AgenticOS\prune` lance `run prune-runs`), quel que soit son dossier. Le serveur lit `\AgentPO\` et `\AgenticOS\` ; une tâche qui ne lance aucune action du registre est ignorée, c'est le cas de `\AgenticOS\serveur`. Si deux dossiers portent la même tâche (pendant une bascule), la tâche active passe avant la désactivée, puis la plus proche à venir. La lecture est refaite au plus une fois par minute, en arrière-plan ; juste après le démarrage du serveur, les dates arrivent quelques secondes après la page. Pour lire d'autres dossiers, poser `AGENTICOS_TASK_FOLDERS` (dossiers séparés par `;`, forme `\Nom\`) avant de lancer le serveur ; une valeur vide coupe la lecture.

Un bandeau liste les erreurs du registre (fichier, ligne, message), et une section « Consignes non déclarées » en bas de page montre les fichiers de consigne qu'aucune action ne désigne.

---
[Sommaire](../../guide-utilisateur.md)
