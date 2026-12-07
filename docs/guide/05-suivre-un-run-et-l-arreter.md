# Suivre un run et l'arrêter

Un run en cours se suit sur l'écran Run (voir « Le tour des écrans ») : la barre du run dit ce que fait l'agent en ce moment, en clair (« Lit le ticket IDT-15798 dans Jira »), et où en est le délai (« 12 min sur 45 »). Elle signale aussi un agent muet depuis plus de 5 min. Dessous, « Ce que dit Claude » ne garde que ses messages, et les appels en erreur ou refusés, chacun avec « Approfondir ». Le reste (compteurs, journal des appels d'outils au fil de l'eau, fiche technique, transcript) est dans le repli « Détails techniques », qui garde les 2 000 dernières étapes ; « Approfondir » l'ouvre sur l'appel visé. Depuis l'accueil, le panneau « En cours » donne la dernière action du run et les boutons « Suivre le run » et « Arrêter ». Avec plusieurs runs en parallèle, la rangée d'onglets « En cours » en haut de l'écran Run passe de l'un à l'autre.

Pour arrêter un run : « Arrêter » puis « Confirmer l'arrêt » dans les 4 secondes (`Échap` annule), depuis le run ou l'accueil. Le worker tue l'arbre de processus du run et pose le statut ARRETE. En ligne de commande, `agenticos stop <id>` renvoie 0 (demande écrite ou déjà faite), 1 (run déjà terminé, ou venu d'une autre machine), 2 (id invalide ou introuvable).

---
[Sommaire](../guide-utilisateur.md)
