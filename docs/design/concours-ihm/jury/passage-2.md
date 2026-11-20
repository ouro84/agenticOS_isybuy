# Jury, passage 2 (v2)

Grille : `../grille-jury.md`. Passage du 20 novembre 2026. Avant-dernier passage : il reste une v3, puis le jugement final.

Conditions communes : vu au rendu dans Chrome (DevTools), fichiers ouverts en `file://`. Viewports 1920 × 1080 et 700 × 900. `prefers-color-scheme` émulé, puis contrôlé par le bouton de bascule de chaque maquette. Test des deux mètres par un rendu à l'échelle 0,25. Contrastes calculés par script sur les quatre écrans, dans les deux thèmes. Données recoupées avec `donnees/`.

Deux contrôles sont nouveaux à ce passage.
- **Clavier.** Chaque élément focalisable des quatre écrans reçoit le focus avec `focusVisible`, et le jury vérifie qu'un indicateur apparaît. S'y ajoutent un vrai parcours à la tabulation depuis le haut de l'accueil et `Ctrl+K` puis `Échap`.
- **`prefers-reduced-motion`.** La fonction `emulate` de l'outil ne propose pas ce réglage (seulement `colorScheme`, viewport, réseau, processeur). Le jury l'a donc émulé par script injecté avant le chargement. `matchMedia('(prefers-reduced-motion: reduce)')` répond vrai, les règles `@media (prefers-reduced-motion: reduce)` sont promues et les blocs `no-preference` retirés. Puis l'arrivée d'une panne est déclenchée et les animations relevées. C'est une émulation fidèle des feuilles de style et du JavaScript de la maquette, pas l'émulation native du navigateur.

---

## A, Cockpit : v2, 84,0/100 (+8,0 depuis v1)

Conditions : vu au rendu. Accueil vu à 1920 en clair, à 700 en sombre et à l'échelle 0,25. Run en direct vu à 1920 en clair. Run terminé, Actions (page entière) et Historique vus à 1920 en sombre. Contrastes et focus vérifiés sur les quatre écrans ; `reduced-motion` émulé.
Plafond actif : aucun.

| Axe | v1 → v2 | Justification (une ligne, lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 7 → 8 | La rangée d'instruments de #run (étapes, dernier signe, outils, coût) dit l'instant T du run d'un coup d'œil. « À relire » ne garde plus que statut, titre et âge. Le caractère cockpit tient sur les quatre écrans. |
| 2. Accueil (14 %) | 9 → 9 | À l'échelle 0,25, l'annonciateur se lit toujours sans zoom. L'ordre tient à 1920 et à 700. |
| 3. iZy (10 %) | 7 → 8 | Sourcil, œil et bouche changent selon l'état ; « inquiet » se lit par le sourcil haut et la bouche tremblée. Réserve : en « inquiet », l'œil reste remplacé par une cible rouge, si bien que la couleur porte encore une part du message. |
| 4. Direction (12 %) | 6 → 8 | Enregistreur sur l'axe horaire du run, panneau de commandes en baies par fournisseur, carte des passages sur 15 jours, relevé par jour dans #historique : la langue cockpit couvre désormais tous les écrans. Sous l'enregistreur, la liste du déroulé reste un journal classique. |
| 5. Craft (12 %) | 7 → 8 | Déroulé en colonnes bornées, catalogue sans cartes identiques, bordures d'accent retirées. Le « filet » signalé n'est pas corrigé : c'est l'anneau de focus de `main#main`, focalisé à chaque changement d'écran. Il trace un trait pleine largeur sous les écrans courts (#run, Terminé, 1920, deux thèmes). |
| 6. Thèmes et largeurs (10 %) | 8 → 8 | Les deux thèmes sont réglés et rien ne déborde à 700. Réserves : en sombre, le voyant « Au travail » (bleu clair) et les en-têtes de baie bleu pâle de #actions sont les surfaces les plus lumineuses de la nuit. À 700, les cases du relevé (environ 11 px) ne se lisent plus. |
| 7. Accessibilité (10 %) | 8 → 9 | Les 238 éléments focalisables des quatre écrans ont un indicateur visible. Tabulation réelle dans l'ordre logique (voyants, Suivre le run, Arrêter, listes). Aucun `tabindex` positif. `Ctrl+K` et `Échap` opérants. Sous `reduce` émulé, toutes les animations tombent à 0 ms. Aucun échec réel de contraste (seuls des libellés `.sr` faussent la mesure). |
| 8. Tenue 8 h (8 %) | 8 → 9 | « À relire » ne s'allume plus qu'au-delà de 3 jours d'attente ou pour une proposition, seuil tiré de `persona.json`. Dans l'instantané il reste allumé, à juste titre (J+3 et J+10). Aucune boucle. |
| 9. Complétude (8 %) | 9 → 9 | Les 13 éléments sont présents et opérants. Le bouton Lancer s'arme quand le pré-vol est vert. |
| **Pondéré** | **76,0 → 84,0** | 128 + 126 + 80 + 96 + 96 + 80 + 90 + 72 + 72 = 840 ; aucun plafond. |

Suivi des améliorations demandées au passage 1 :
1. Instrumenter #run, #actions et #historique : **traité**.
2. Donner une expression à iZy : **traité**, avec la réserve de la cible rouge en « inquiet ».
3. Alléger « À relire » : **traité**.
4. Craft : **partiellement traité**. Déroulé et catalogue sont repris, mais le filet pleine largeur est toujours là (anneau de focus de `main`).
5. Éteindre les voyants en régime normal : **traité**.

Forces à garder :
- L'annonciateur, devenu plus juste : il ne s'allume que sur ce qui attend vraiment.
- La rangée d'instruments du run et l'enregistreur, où chaque trait vient d'une étape réelle.
- La carte des passages : dernier résultat, passage manqué, prochain passage et « maintenant » sur un même axe.
- Le relevé de l'historique, une case à pictogramme par run, qui s'éteint hors filtre.
- La rigueur clavier et mouvement, vérifiée sur tous les écrans.

Axes d'amélioration pour la v3, par gain attendu décroissant :
1. Le trait pleine largeur sous les écrans courts est l'anneau `:focus-visible` de `main#main` → garder le focus programmatique au changement d'écran, sans anneau sur ce conteneur (axe 5, +1).
2. Dans #run, l'étape mise en avant au-dessus de la liste se répète en première ligne, et la liste reste un journal → faire de la dernière étape un instrument (nom d'outil, argument court, âge) et compacter la liste dessous (axes 1 et 4, +1,5).
3. En « inquiet », la cible rouge remplace l'œil → garder l'œil et laisser sourcil, pupille et bouche porter l'inquiétude, lisible à 36 px (axe 3, +1).
4. En sombre, le voyant « Au travail » et les en-têtes de baie bleu pâle éblouissent → les ramener à la luminosité des autres plaques allumées (axes 6 et 8, +1).
5. À 700 px, les cases du relevé deviennent illisibles → regrouper par semaine sous 900 px, ou laisser la liste seule (axe 6, +0,5).

Recommandation : continuer à pousser. La note dépasse 80 et aucun axe n'est sous 6, mais les cinq points ci-dessus valent encore environ 5 points. Ce sont des retouches, pas une refonte : une itération suffit.

---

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

## Classement, passage 2

| Rang | Concurrent | Note | Écart | En une phrase : ce que cette direction apporte à Arnaud |
|---|---|---|---|---|
| 1 | B, Immersif | 88,0 | +7,8 | Une application où l'on a envie de rester, désormais lisible de loin et calme au repos. |
| 2 | A, Cockpit | 84,0 | +8,0 | Un tableau d'instruments qui ne s'allume que sur ce qui attend, sur les quatre écrans. |
| 3 | C, Jeu vidéo | 82,8 | +3,4 | Un HUD qui fait de chaque run une mission, du lancement au tampon final. |

Les trois ont traité l'essentiel des demandes. B gagne en réglant ses deux points faibles (boucle et hiérarchie de l'accueil) sans rien perdre de sa direction. A gagne le plus en points en étendant le cockpit à tous les écrans. C progresse moins, parce que #actions est resté en v1 et que l'écran du direct cache l'instant présent. Aucun plafond ne fausse le classement ; l'écart entre A et C tient à un peu plus d'un point. Pour trancher, Arnaud peut comparer deux choses :
- l'écran Run des trois, pendant un run en cours ;
- l'accueil de chacun en sombre à 700 px, sa configuration de demi-écran.
