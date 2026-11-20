## B, Immersif : v1, 80,2/100

Conditions : vu au rendu. Accueil vu à 1920 en clair et en sombre (avant et pendant la panne simulée), à 700 en clair et à l'échelle 0,25. En direct, run terminé, Actions, page d'une action et Historique vus à 1920 en sombre. En direct et Historique vus à 700 en sombre.
Plafond actif : aucun.

| Axe | Note | Justification (une ligne, lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 8/10 | Caractère immédiat : bibliothèque, lecteur persistant, teinte d'ambiance qui suit l'état. « Au travail 1 », la durée et l'outil courant disent l'instant T. Réserve : dans « À relire », la pochette occupe l'essentiel de chaque carte sans porter d'information. |
| 2. Accueil (14 %) | 7/10 | Ordre respecté par position. À l'échelle 0,25, on lit « Au travail 1 », 14 et « Pannes 7 ». Mais les pochettes pèsent plus lourd que la zone des pannes. L'étagère ne montre que 4 CR et demi sur 14. « À venir » passe sous la ligne de flottaison à 1920 × 1080 (#accueil). |
| 3. iZy (10 %) | 9/10 | 280 px, quatre silhouettes lisibles sans couleur (casque, pointes et goutte, arcs, yeux clos). Répliques réelles, variables remplies. Présent dans le lecteur sur les quatre écrans. Inquiet à l'arrivée de la panne, retour au travail mesuré entre 8 et 16 s. |
| 4. Direction (12 %) | 9/10 | Le lecteur tient sur tous les écrans. Une action devient une page d'album, l'historique une liste de morceaux, le déroulé une vue « paroles ». Aucun écran ne retombe dans le formulaire générique. |
| 5. Craft (12 %) | 8/10 | Bricolage Grotesque et Instrument Sans bien appariées, chiffres tabulaires pour les durées, composants cohérents. Défauts : dans « Planifié » (#actions), le passage manqué est relégué à la sixième carte, hors champ, et s'affiche avec un code brut `0xC000…`. Les pochettes se ressemblent (grands disques). |
| 6. Thèmes et largeurs (10 %) | 9/10 | Deux thèmes de même niveau, l'encre violette du sombre est réussie. À 700 px, la page se recompose en application : barre d'onglets basse et lecteur, sans débordement. À 1920 px, la composition remplit la largeur. |
| 7. Accessibilité (10 %) | 8/10 | Statuts à pictogramme et libellé. Aucun échec de contraste relevé dans les deux thèmes. Focus visible (2 px violet). `Ctrl+K` et `Échap` opérants. Arrêter demande confirmation. Bloc `reduce` présent (code seulement). |
| 8. Tenue 8 h (8 %) | 5/10 | L'égaliseur d'iZy tourne en boucle infinie (1,4 s, ampleur de 0,45 à 1) tant qu'un run est en cours : jusqu'à 45 minutes de mouvement continu sur le plus grand objet de l'accueil. Pochettes saturées partout (bibliothèque, catalogue, historique), donc de la couleur forte hors des statuts. |
| 9. Complétude (8 %) | 9/10 | Les 13 éléments sont présents et opérants, plus une page par action avec ses derniers runs. Réserve : la panne simulée entre dans la zone Pannes avec « à l'instant », sans marque « simulé » visible dans la liste. |
| **Pondéré** | **80,2/100** | 128 + 98 + 90 + 108 + 96 + 90 + 80 + 40 + 72 = 802, soit 80,2 ; aucun plafond. |

Forces à garder :
- Le lecteur persistant : le run en cours comme un morceau qui joue, iZy en pochette, Arrêter à portée sur chaque écran.
- La teinte d'ambiance (`--mood-h`) qui bascule au rouge à l'arrivée d'une panne puis revient seule : la vie vient de l'état réel.
- iZy, dont chaque état se reconnaît à la silhouette sans lire la bulle.
- La page d'album d'une action : lancement, planification et derniers runs au même endroit.
- La recomposition à 700 px, avec barre d'onglets et lecteur, la plus aboutie des largeurs étroites.

Axes d'amélioration, par gain attendu décroissant :
1. L'égaliseur tourne en continu pendant tout le run (#accueil, iZy au travail) → le faire battre une fois à l'arrivée de chaque étape, puis le laisser au repos (axe 8, +2,5).
2. Les pochettes de « À relire » pèsent plus lourd que l'information et repoussent « À venir » sous la ligne de flottaison → réduire la pochette dans l'étagère, montrer plus de CR à l'écran et donner à la zone Pannes un poids qui la fait voir à deux mètres (axe 2, +2,5).
3. Couleur saturée partout → baisser la saturation des pochettes dans la bibliothèque et l'historique, et la garder pleine pour la scène et la page d'album (axe 8 et axe 1, +1,5).
4. Le passage manqué est caché en bout d'étagère et le code `0xC000013A` est affiché brut → le faire remonter dans la planification et le dire en mots (axe 5, +1).
5. La panne simulée apparaît « à l'instant » sans marque dans la zone Pannes → la marquer « simulé » là aussi (axe 9, +0,5).

Recommandation : continuer à pousser. La direction est tenue de bout en bout. Mais la tenue sur huit heures reste sous 6, et l'accueil laisse le visuel l'emporter sur l'ordre de lecture : ces deux points valent à eux seuls environ 5 points.

---

