# Dashboard (`/dashboard`)

C'est l'ancien accueil (l'ancienne « Boîte CR », élargie), inchangé depuis #48 hormis son adresse. L'ordre de lecture est : ce qui tourne, ce qui attend, les pannes, ce qui va tourner.

**L'annonciateur** : cinq voyants en haut de page. Un voyant est éteint au repos et ne s'allume que s'il a quelque chose à dire. Chacun est un lien.

| Voyant | S'allume quand | Sous-ligne | Un clic mène à |
|---|---|---|---|
| En cours (n/3) | un agent travaille | libellé du run, « N en file » ou « aucun agent au travail » | ce run, sinon la zone « En cours » |
| À relire | un CR non lu attend depuis plus de 3 jours | « N en attente depuis plus de 3 j » ou « aucun en retard » | la zone « À relire » |
| À valider | un CR porte des propositions | libellé du premier, ou « aucune proposition » | ce run, sinon « À relire » |
| Pannes 24 h | une panne, un échec ou un délai dépassé depuis 24 h | libellé de la plus récente, ou « secteur calme » | la zone « Pannes » |
| Prochain passage | jamais | heure, action et délai du prochain passage planifié | l'écran Actions |

Le seuil de 3 jours est `reglages.oubli_jours` de `persona.yaml`.

Sous 820 px (téléphone, petite fenêtre), l'annonciateur passe à **quatre voyants** sur une rangée : En cours, Relire, Valider, Pannes, chacun avec son chiffre en tête et un libellé court dessous. « Prochain passage » devient un bandeau pleine largeur sous eux : l'heure à droite, l'action et le délai à gauche. Au-delà de 820 px, la rangée de cinq voyants décrite plus haut ne change pas.

Dessous, trois colonnes (deux sous 1400 px, une sous 900 px) :

- **En cours.** iZy en grand, avec sa bulle (un clic passe à la réplique suivante). Quand un agent travaille : le statut et la clé du ticket s'il y en a une dans les paramètres, le titre, le fournisseur et l'heure de lancement, le chrono, la jauge du délai (une case par minute, avec « délai à 12:01 »), la « Dernière action » (outil, argument, âge ; la phrase de l'agent quand il a écrit), les boutons « Suivre le run » et « Arrêter » (deux clics, voir plus bas). Les autres runs actifs et la file (« En file · n° 2 ») viennent dessous. Sans run : « Aucun run en cours. », le dernier run, et les boutons « Lancer une action » et « Voir le dernier run ». En bas du panneau, la frise **« Aujourd'hui »** : un repère par run du jour, de 09:00 (ou plus tôt si un run a commencé avant) à maintenant, avec le trait « maintenant ».
- **À relire.** Le compteur « N CR non lus », une rangée de cases, une par CR (couleur du statut, estompée si lu), et la ligne du seuil d'urgence : « N en attente depuis plus de 3 jours, marqués J+ ; le reste suit sans alerte », ou « Aucun CR en attente depuis plus de 3 jours ». Les décisions (questions, propositions, révisions, recettes) ne sont plus listées ici : une ligne « n à décider → » mène à l'écran [Décider](../07-decider-tout-ce-qui-attend-mon-geste.md#décider--tout-ce-qui-attend-mon-geste). Puis quatre groupes dans cet ordre : « À valider », « En échec » (PANNE, ECHEC, TIMEOUT, ARRETE, INCONNU), « Partiels », « OK ». Dans chaque groupe, les plus anciens d'abord ; 4 lignes pour « À valider » et « En échec », 2 pour les autres, puis « N de plus ». Une ligne en retard porte « J+10 » (nombre de jours d'attente) et un filet orange. Le bouton « Lu » de la ligne apparaît au survol et au focus. Une lampe marque un groupe qui a reçu du nouveau depuis ma dernière visite. Pied : « Tout marquer lu ». Un run « À valider » qui porte des propositions reste dans la liste tant que je n'ai pas décidé, même lu ; il en sort dès qu'il a une suite (réponses à ses questions, Continuer avec une précision), la décision passant alors à la suite. Quand tout est lu, la zone affiche un grand « 0 », iZy content, et « Tout est lu. ».
- **Pannes**, puis **À venir**, puis les cartes « Déclencheurs cloud » (une par action `cloud-trigger` : « Ouvrir », horaire du manifeste, dernier état lu).
  - Pannes : « Alerte pannes » quand il y a au moins une panne, un échec ou un délai dépassé depuis 24 h. Chaque ligne donne le statut, le libellé (lien vers le CR), la cause, l'heure, et « rejoué : OK à 11:08 » quand une relance existe. Pied : « N autres sur 7 jours », qui ouvre l'Historique. Sans panne : « Secteur calme ».
  - À venir : les six prochains passages planifiés. Par passage : l'heure, le jour et le délai, le libellé (lien vers l'action), « dernier » et son statut, « manqué 16/11 » quand un passage a été manqué, et une jauge de recharge (« recharge 42 % », ou « cloud : recharge non mesurée »). Si le Planificateur est illisible, une note le dit. Le bouton « Carte des passages » mène à l'écran Actions.

---
[Sommaire](../../guide-utilisateur.md)
