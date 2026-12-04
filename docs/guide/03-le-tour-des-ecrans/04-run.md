# Run (`/runs/:id`)

L'écran dépend du run : en direct tant qu'il tourne, terminé ensuite. Le passage de l'un à l'autre se fait tout seul, sans onglet à choisir.

**Plusieurs runs en parallèle.** Dès qu'un autre run tourne ou attend en file, une rangée « En cours » apparaît tout en haut de l'écran : un onglet par run, dans l'ordre de lancement (la file à la fin, avec son rang), le run affiché encadré en bleu. Un clic sur un onglet ouvre ce run. La rangée suit les départs et les fins sans rechargement, et reste là depuis un run terminé tant que d'autres tournent.

**En direct.** En haut, la barre du run : statut, paramètres (deux au plus), titre, fournisseur et heure de lancement, chrono et bouton « Arrêter ». Dessous, la « Dernière action » et la jauge du délai (une case par minute ; les longs délais comptent plusieurs minutes par case, et la légende le dit). Tant que claude n'a envoyé aucun événement, la « Dernière action » laisse place à « Démarrage · claude démarre », avec le temps écoulé : chargement des plugins et des serveurs MCP, 3 à 15 s sur un poste calme. Au-delà de 30 s, la ligne passe en ambre, « plus long que d'habitude : poste chargé, ou autres sessions de claude ouvertes ». La durée de démarrage s'inscrit ensuite dans la fiche du run (« Démarrage », suivi de « lent » au-delà de 30 s). Un run en file affiche à la place « En attente d'une place » avec son rang.

Puis quatre instruments :

- « Étapes » : le nombre d'étapes, dont les rapports d'agent ;
- « Dernier signe » : le temps écoulé depuis la dernière étape, une case par 30 s sur une échelle de 5 min. Au-delà de 5 min, l'instrument passe en orange : « aucun signe depuis plus de 5 min » ;
- « Outils appelés » : le total, puis une ligne par famille d'outil (Jira, fichiers, recherche…) avec « ×n » ;
- « Coût » : éteint, « connu à la fin du run ».

L'**Enregistreur** est la pièce centrale : un axe horaire du run, un trait par appel d'outil, une case « rapport » par message de l'agent, la dernière étape plus haute, le trait « maintenant ». Dessous, « Étapes précédentes » : heure, outil et famille, argument, et les messages de l'agent entre guillemets, de la plus récente à la plus ancienne ; la dernière ligne est le démarrage. Le journal garde les 2 000 dernières étapes ; « Nouvelles étapes » ramène en bas si tu as remonté la liste. Si le flux se coupe, le dashboard se reconnecte seul. Pour un script, ce sont les lignes brutes.

Dans la colonne de droite : la **Fiche** (action, fournisseur, runner, paramètres, début, délai accordé, modèle, préparation, session, lignée, état de lecture) et la carte iZy (au travail, avec sa tablette et une réplique).

**Terminé.** En haut, le bandeau « Run terminé » (« Run arrêté » pour un ARRETE) : iZy dans l'état du statut, le tampon du statut, posé une fois, le libellé du run, une réplique d'iZy (avec, à la ligne et en gras, la phrase de résultat de l'agent), la cause quand elle apporte quelque chose, et, pour une relance, « Rejoue un run PANNE de 11:05 → OK à 11:09 ». Dessous, quatre cartes de bilan : verdict de l'agent, durée, coût (avec le modèle relevé au démarrage de claude, et le coût de chaque modèle quand des sous-agents en ont utilisé un autre), permissions refusées (éteinte quand il n'y en a aucune).

Puis le **Compte rendu** (le CR, voir « Relire un compte rendu »), avec ses métadonnées repliées et les boutons « Rejouer », « Continuer » et « Autoriser et continuer ». Un bouton indisponible garde sa place et dit pourquoi. Sur le run d'une sonde, le panneau « Déclenchements » vient juste dessous (voir « La sonde d'événements »). Viennent ensuite les pièces proposées par une collecte (s'il y en a, voir « Collecter le contexte d'un sujet »), les propositions (s'il y en a), l'Enregistreur du run (s'il a un transcript), les fichiers produits (voir « Les fichiers produits d'un run »), les suites et relances, et le transcript brut (replié). La Fiche reste à droite. Un run fini est marqué lu après 1,5 seconde d'affichage ; « Marquer non lu » le remet dans « À relire ».

---
[Sommaire](../../guide-utilisateur.md)
