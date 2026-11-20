## C, Jeu vidéo : v1, 79,4/100

Conditions : vu au rendu. Accueil vu à 1920 en sombre et en clair (pendant la panne simulée), à 700 en sombre et à l'échelle 0,25. Run en direct, run terminé, Actions et Historique vus à 1920 en clair. Les quatre écrans contrôlés à 700 (aucun débordement).
Plafond actif : aucun.

| Axe | Note | Justification (une ligne, lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 8/10 | Les compteurs du HUD (en mission, à relire, pannes) suivent sur tous les écrans. La jauge à un segment par minute du délai et la tablette d'iZy (dernier outil appelé) donnent de la vie par les données. Réserve : les lignes de « À relire » portent cause et bouton LU, l'ensemble reste dense. |
| 2. Accueil (14 %) | 8/10 | Ordre tenu : mission en tête, puis trois colonnes à relire, pannes, à venir. À l'échelle 0,25, on lit 1, 04:28, 14, le 2 rouge et 12:45, et la barre de butin montre la répartition. La zone Pannes ne se distingue toutefois que par son chiffre rouge. |
| 3. iZy (10 %) | 9/10 | Quatre états lisibles par la forme (yeux, bras, antenne tordue, « ! », étincelles). La tablette affiche l'outil réel. Bulle tirée de `persona.json`, iZy dans chaque toast et en petit dans la barre ailleurs. Retour au travail après l'alerte. |
| 4. Direction (12 %) | 7/10 | HUD franc sur l'accueil et dans la barre : panneaux à coins coupés, jauges segmentées, butin, mission. #run reste un journal et un tableau de comptage, #historique un tableau classique. Le run terminé n'a pas de moment de fin de mission. |
| 5. Craft (12 %) | 7/10 | Oxanium, Barlow et JetBrains bien répartis, chiffres tabulaires, coins coupés cohérents. Défauts : à 1920, le toast de panne recouvre la durée écoulée du run en cours (#accueil, en haut à droite). Le champ de recherche de #historique n'a pas d'icône et sa bordure paraît coupée. La colonne Fournisseur est mal alignée. Le bloc « STATUT: OK » du CR est en monospace. |
| 6. Thèmes et largeurs (10 %) | 8/10 | Les deux thèmes tiennent, le clair n'est pas un parent pauvre. À 700 px, rien ne déborde, l'ordre et l'iZy restent lisibles. À 1920 px, l'accueil remplit la largeur ; #historique s'étire en tableau large. |
| 7. Accessibilité (10 %) | 8/10 | Pictogramme et libellé pour chaque statut. Aucun échec de contraste réel relevé dans les deux thèmes. Focus visible (2 px sarcelle). `Ctrl+K` et `Échap` opérants. `role=alert` sur la panne. Bloc `reduce` présent (code seulement). |
| 8. Tenue 8 h (8 %) | 8/10 | Aucune animation infinie : rebond, anneau et confettis une fois par événement. La couleur reste réservée aux statuts. Réserve : la grille de fond et les capitales espacées partout ajoutent une texture permanente. |
| 9. Complétude (8 %) | 9/10 | Les 13 éléments sont présents et opérants : lancement avec validation du motif, tableau de planification avec passage manqué, inbox zero fêtée une fois. Les événements simulés sont marqués « SIMULÉE ». |
| **Pondéré** | **79,4/100** | 128 + 112 + 90 + 84 + 84 + 80 + 80 + 64 + 72 = 794, soit 79,4 ; aucun plafond. |

Forces à garder :
- Les compteurs du HUD dans la barre, présents sur tous les écrans : l'instant T ne quitte jamais l'œil.
- La jauge segmentée à une minute par segment, et la barre de butin colorée par statut : la signature, toujours tirée des données.
- iZy en robot, dont la tablette montre l'outil réel : un personnage qui travaille vraiment.
- Le mouvement réglé une fois par événement, sans boucle.
- L'honnêteté : événements marqués « SIMULÉE », « Autoriser et continuer » indisponible avec sa raison.

Axes d'amélioration, par gain attendu décroissant :
1. #run, le run terminé et #historique sortent du HUD → donner au déroulé une forme de journal de mission, au run terminé un écran de fin de mission (verdict, durée, coût, CR), et à l'historique un tableau des missions (axe 4 et axe 1, +3).
2. La zone Pannes ne pèse que par son chiffre → lui donner un état d'alerte visible quand elle n'est pas vide et un état calme explicite quand elle l'est (axe 2, +1,5).
3. À 1920, le toast recouvre la durée écoulée → le placer où il ne masque aucun compteur (axe 5, +1).
4. Le champ de recherche de #historique et l'alignement de ses colonnes, le bloc monospace du CR, les capitales espacées sur les libellés longs (axe 5, +1).
5. Les lignes de « À relire » portent cause et LU → au repos, garder statut, titre et âge (axe 1, +1).

Recommandation : continuer à pousser. Le socle est équilibré et sans faiblesse majeure. Mais le jeu s'arrête à l'accueil, alors que la direction autorise d'aller plus loin. Il reste environ 7 points à gagner, surtout sur l'axe 4.

---

