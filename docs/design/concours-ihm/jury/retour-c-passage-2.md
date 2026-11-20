## C, Jeu vidéo : v2, 82,8/100 (+3,4 depuis v1)

Conditions : vu au rendu. Accueil vu à 1920 en sombre et à l'échelle 0,25 en clair. Run en direct et « Mission terminée » vus à 1920 en sombre, run en direct à 700 en clair. Historique vu à 1920 en clair. Les quatre écrans contrôlés à 700 (aucun débordement). Contrastes et focus vérifiés sur les quatre écrans ; `reduced-motion` émulé.
Plafond actif : aucun.

| Axe | v1 → v2 | Justification (une ligne, lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 8 → 8 | « À relire » allégé au repos, compteurs du HUD partout. Mais dans #run, le journal de mission va du plus ancien au plus récent : à 1920, la dernière action est sous la ligne de flottaison et la barre de mission ne la nomme pas. L'écran du direct ne dit donc pas ce qui se passe à l'instant. |
| 2. Accueil (14 %) | 8 → 8 | « Alerte pannes » gagne bord, liseré et bande hachurée fixe. À l'échelle 0,25, la zone se repère mieux, mais son poids tient encore surtout au chiffre rouge. L'état calme existe dans le code, sans pouvoir s'afficher avec les données. |
| 3. iZy (10 %) | 9 → 9 | iZy content en grand sur « Mission terminée », avec la réplique `run_ok`, la tablette toujours tirée des données et le retour au travail après l'alerte. |
| 4. Direction (12 %) | 7 → 8 | Barre de mission, journal à cases d'objet et familles d'outils, inventaire, « Mission terminée » avec son tampon, tableau des missions à tuiles de statut : le HUD couvre désormais trois écrans. #actions garde sa forme de v1. |
| 5. Craft (12 %) | 7 → 8 | Toast déplacé, champ de recherche complet, pastille de verdict, capitales réservées aux libellés courts. La colonne Fournisseur n'est pas corrigée : la pastille reste calée en haut de la ligne, les autres cellules sont centrées (#historique, 1920, clair). |
| 6. Thèmes et largeurs (10 %) | 8 → 8 | Les deux thèmes tiennent, rien ne déborde à 700, et la barre de mission se recompose bien à 700. |
| 7. Accessibilité (10 %) | 8 → 9 | Les 101 éléments focalisables des quatre écrans ont un indicateur visible ; aucun `tabindex` positif. `role=alert` et région `assertive` sur la panne. Sous `reduce` émulé, les transitions tombent à 0 ms et il ne reste qu'un fondu de 200 ms. Contrastes : aucun échec réel (les boutons pleins à fond en `clip-path` faussent la mesure ; vérifiés à l'œil). |
| 8. Tenue 8 h (8 %) | 8 → 8 | Aucune boucle, bande de danger fixe, grille de fond adoucie. Les capitales espacées et la grille restent une texture permanente. |
| 9. Complétude (8 %) | 9 → 9 | Les 13 éléments sont présents et opérants ; les tuiles de statut de l'historique servent de filtres. |
| **Pondéré** | **79,4 → 82,8** | 128 + 112 + 90 + 96 + 96 + 80 + 90 + 64 + 72 = 828 ; aucun plafond. |

Suivi des améliorations demandées au passage 1 :
1. Sortir le HUD de l'accueil : **traité** pour #run, le run terminé et #historique ; #actions n'est pas repris.
2. Donner du poids à la zone Pannes : **traité**, avec un gain modeste à deux mètres.
3. Déplacer le toast : **traité**.
4. Finitions : **partiellement traité**. La colonne Fournisseur reste mal alignée.
5. Alléger « À relire » : **traité**.

Forces à garder :
- La barre de mission : minuteur, jauge d'une case par minute, compteurs et heure du délai.
- « Mission terminée » : verdict tamponné, iZy content, rejeu PANNE vers OK tiré des données, bilan en quatre cartes.
- L'inventaire, des cases d'objet qui comptent les outils réellement appelés.
- Les compteurs du HUD présents sur tous les écrans.
- Le mouvement réglé une fois par événement, et sa version réduite.

Axes d'amélioration pour la v3, par gain attendu décroissant :
1. Dans #run, la dernière action est en bas du journal, hors champ → inverser l'ordre (le plus récent en haut), ou afficher « dernière action » dans la barre de mission avec l'outil, l'argument court et l'âge (axe 1, +1,5).
2. #actions est resté en v1 → le traiter en tableau des missions disponibles : panneau de lancement en fiche de mission, planification en minuteurs de recharge (axe 4, +1,5).
3. La zone Pannes pèse encore surtout par son chiffre → donner à son état d'alerte un poids lisible à 25 % (fond, en-tête), sans animation (axe 2, +1).
4. La pastille Fournisseur est calée en haut dans #historique, et les arguments longs en monospace se coupent dans le journal → aligner, et réduire les chemins à leurs derniers segments (axe 5, +1).

Recommandation : continuer à pousser. Le socle est sain et la v2 a franchi l'étape du HUD sur trois écrans. Mais l'écran du direct ne montre pas l'instant présent, et #actions n'est pas traité : il reste environ 5 points à gagner en une itération.

---

