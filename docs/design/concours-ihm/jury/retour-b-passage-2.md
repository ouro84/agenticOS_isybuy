## B, Immersif : v2, 88,0/100 (+7,8 depuis v1)

Conditions : vu au rendu. Accueil vu à 1920 en clair, en sombre pendant la panne simulée, à l'échelle 0,25 en sombre, et à 700 en sombre. En direct vu à 1920 en clair. Actions vu à 1920 en sombre. Historique contrôlé par script. Contrastes et focus vérifiés sur les quatre écrans ; `reduced-motion` émulé.
Plafond actif : aucun.

| Axe | v1 → v2 | Justification (une ligne, lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 8 → 9 | Les tuiles compactes de « À relire » portent titre, statut et âge. Huit CR tiennent à l'écran sans perdre la pochette. La vie vient du lecteur et de l'étape courante. |
| 2. Accueil (14 %) | 7 → 9 | À 1920 × 1080, les quatre zones tiennent dans le premier écran. À l'échelle 0,25, on lit « Au travail 1 », la durée, 14, « Pannes 7 » dans un cadre rouge et « À venir 6 ». La zone Pannes pèse désormais autant que son rang. |
| 3. iZy (10 %) | 9 → 9 | Silhouettes toujours distinctes. L'égaliseur bat une fois par étape au lieu de tourner. |
| 4. Direction (12 %) | 9 → 9 | Le lecteur, la page d'album et la vue « paroles » restent tenus sur tous les écrans. |
| 5. Craft (12 %) | 8 → 8 | Le bandeau « Passage manqué » de #actions dit la tâche, la date et la cause en mots. Défauts : la tuile simulée gagne une ligne (« simulé » sous le statut) et casse la grille de « À relire ». Plusieurs titres de tuile sont coupés à deux lignes à 1920. À 1920, le toast de panne recouvre la droite de « À venir ». |
| 6. Thèmes et largeurs (10 %) | 9 → 9 | Deux thèmes égaux, et une recomposition à 700 en grille de deux tuiles, sans débordement. |
| 7. Accessibilité (10 %) | 8 → 9 | Les 260 éléments focalisables des quatre écrans ont un indicateur visible ; aucun `tabindex` positif. Arrêter demande confirmation. Sous `reduce` émulé, aucune animation ne se lance à l'arrivée d'une panne. Aucun échec de contraste mesurable ; le fond dégradé de l'en-tête du direct est vérifié à l'œil. |
| 8. Tenue 8 h (8 %) | 5 → 8 | Plus aucune règle `infinite`. En 10 s d'observation au repos, seule la barre de temps bouge (transition de largeur). Les pochettes sont désaturées dans les listes. Réserves : à chaque panne, la page entière vire au rouge pendant une dizaine de secondes. Le catalogue garde de grandes pochettes à 60 %. |
| 9. Complétude (8 %) | 9 → 9 | Les 13 éléments sont présents et opérants, et la panne simulée est marquée « simulé » dans les deux zones. |
| **Pondéré** | **80,2 → 88,0** | 144 + 126 + 90 + 108 + 96 + 90 + 90 + 64 + 72 = 880 ; aucun plafond. |

Suivi des améliorations demandées au passage 1 :
1. Arrêter la boucle de l'égaliseur : **traité**.
2. Rééquilibrer l'accueil (pochettes, « À venir », Pannes) : **traité**.
3. Baisser la saturation : **traité**. Les listes sont désaturées ; le catalogue l'est à moitié.
4. Faire remonter le passage manqué et le dire en mots : **traité**.
5. Marquer la panne simulée : **traité**.

Forces à garder :
- Le lecteur persistant, avec iZy en pochette et Arrêter à portée sur chaque écran.
- Le nouvel équilibre de l'accueil : quatre zones dans le premier écran, dans l'ordre imposé.
- L'égaliseur qui bat une fois par étape : de la vie sans bruit continu.
- Le bandeau du passage manqué, qui dit la tâche, la date et la cause.
- La recomposition à 700 px en application.

Axes d'amélioration pour la v3, par gain attendu décroissant :
1. La grille de « À relire » se casse sur la tuile simulée, et des titres sont coupés → poser « simulé » sur la ligne du statut, et donner aux titres la place de deux lignes entières (axe 5, +1).
2. Toute la page vire au rouge à chaque panne → limiter la teinte d'alerte à la scène (iZy et en-tête), et laisser le reste de la page à sa teinte (axe 8, +1).
3. Le catalogue de #actions reste dominé par des pochettes de 180 px → réduire les pochettes du catalogue comme celles de « À relire », et garder la grande pochette pour la page d'album (axes 8 et 1, +1).
4. À 1920, le toast de panne recouvre la rangée « À venir » → le placer où il ne masque aucune zone de l'accueil (axe 5, +0,5).

Recommandation : peut s'arrêter là. La note est au-dessus de 80, aucun axe n'est sous 8, aucun plafond n'est actif, et les retouches restantes valent environ 3 points. La direction peut servir de base à `DESIGN.md`. Si la v3 a lieu, elle doit polir sans rien rouvrir.

---

