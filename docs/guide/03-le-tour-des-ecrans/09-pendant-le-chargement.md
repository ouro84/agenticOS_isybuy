# Pendant le chargement

Quand un écran s'ouvre et que le serveur met du temps à répondre, la page se dessine d'abord à vide : des barres grises aux places du texte, des cases grises aux places des pastilles et des jauges, les titres et les boutons fixes restant lisibles. C'est un **squelette** : il dit « la page arrive » et en montre la forme. Il touche l'Accueil (« À relire », sujets récents), Actions, Historique, Sujets, la page d'un sujet, la page d'un run (étapes en direct et transcript compris), l'aperçu d'un fichier, le formulaire de lancement, l'écran Qualité (et le bloc Qualité de la fiche d'une action) et la palette `Ctrl+K`.

- **Seulement au premier chargement.** Un écran qui a déjà ses données ne repasse jamais en squelette : une mise à jour en direct ou un rechargement garde la vue précédente.
- **Après 150 ms.** Une réponse plus rapide s'affiche d'un coup, sans squelette ni clignotement. Une fois affiché, le squelette reste 300 ms au moins, pour ne pas faire un éclair.
- **Il pulse doucement** tant que les données ne sont pas là, puis laisse place au contenu par un fondu de 200 ms, à la même place. Avec « Réduire les animations » activé dans Windows (mouvement réduit), il reste fixe et le contenu le remplace sans fondu.
- **Rien hors ligne, rien sur une erreur.** Serveur injoignable : l'état hors ligne habituel s'affiche, sans squelette. Lecture en échec : le message d'erreur de l'écran prend la place du squelette, rien ne pulse sur un échec.
- **La to-do Notion** n'a de squelette que si le registre a une action qui la fournit : sans elle, rien n'apparaît puis ne disparaît. Les **déclencheurs planifiés** et les **encadrés de santé et de registre** n'ont **aucun** squelette : ils s'affichent d'un coup, quand ils existent. La carte des passages d'Actions non plus.
- Un lecteur d'écran annonce « Chargement des actions » (ou de la page concernée) ; le squelette lui est masqué.

---
[Sommaire](../../guide-utilisateur.md)
