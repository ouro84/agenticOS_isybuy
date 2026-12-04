# Suivre un run et l'arrêter

Un run en cours se suit sur l'écran Run (voir « Le tour des écrans ») : la barre du run, quatre instruments et l'Enregistreur. L'Enregistreur affiche les étapes au fil de l'eau : démarrage (avec le modèle), appels d'outils (nom, résumé, « ok » ou « erreur »), texte de l'agent, « Permission refusée », fin du run. Il garde les 2 000 dernières étapes. Depuis l'accueil, le panneau « En cours » donne la dernière action du run et les boutons « Suivre le run » et « Arrêter ». Avec plusieurs runs en parallèle, la rangée d'onglets « En cours » en haut de l'écran Run passe de l'un à l'autre.

Pour arrêter un run : « Arrêter » puis « Confirmer l'arrêt » dans les 4 secondes (`Échap` annule), depuis le run ou l'accueil. Le worker tue l'arbre de processus du run et pose le statut ARRETE. En ligne de commande, `agenticos stop <id>` renvoie 0 (demande écrite ou déjà faite), 1 (run déjà terminé, ou venu d'une autre machine), 2 (id invalide ou introuvable).

---
[Sommaire](../guide-utilisateur.md)
