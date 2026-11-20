# Jury, passage 1 (v1)

Grille : `../grille-jury.md`. Passage du 20 novembre 2026.

Conditions communes : vu au rendu dans Chrome (DevTools), fichiers ouverts en `file://` (le hash fonctionne). Viewports 1920 × 1080 et 700 × 900. Thèmes obtenus par émulation de `prefers-color-scheme` puis par le bouton de bascule de chaque maquette. Test des deux mètres par un rendu à l'échelle 0,25. Contrastes calculés par script sur les couleurs calculées, dans les deux thèmes. Parcours clavier réel : Tab, `Ctrl+K`, `Échap`. Animations relevées par `document.getAnimations()` et par lecture des feuilles de style. Données recoupées avec `donnees/` (statuts, comptes, causes, durées, coûts, planification, répliques de `persona.json`). L'outil n'émule pas `prefers-reduced-motion` : ce point est vérifié dans le code seulement.

---

## A, Cockpit : v1, 76,0/100

Conditions : vu au rendu. Accueil vu à 1920 en clair et en sombre, à 700 en clair, et à l'échelle 0,25. Run (en direct et terminé), Actions et Historique vus à 1920 en clair. Historique vu à 700 en sombre.
Plafond actif : aucun.

| Axe | Note | Justification (une ligne, lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 7/10 | #accueil : l'annonciateur dit l'instant T d'un coup d'œil et la bande « Aujourd'hui » donne de la vie par les données. Mais la colonne « À relire » aligne 13 lignes avec leur cause, et #run, #actions et #historique se lisent comme un back-office soigné. |
| 2. Accueil (14 %) | 9/10 | À l'échelle 0,25, on lit sans zoom 1/3, 13, 0, la panne en rouge et 12:45. Ordre 1-2-3-4 tenu à 1920 et à 700. Tri par urgence visible (pannes et arrêts, partiels, OK, âge J+3 et J+10). Cause en une ligne. |
| 3. iZy (10 %) | 7/10 | Grand, à jour, une graduation allumée par étape, répliques réelles. Au calme comme au travail, l'œil reste un pictogramme générique. En « inquiet », l'œil est remplacé par un symbole d'onde rouge : l'état se lit par la couleur et le symbole plus que par une expression. |
| 4. Direction (12 %) | 6/10 | L'accueil est un vrai tableau de pilotage (annonciateur, enregistreur, route des passages, interrupteur gardé). #run se résume à un journal à horodatage, #actions à une grille de cartes, #historique à un tableau classique : la langue cockpit s'arrête à l'accueil. |
| 5. Craft (12 %) | 7/10 | Archivo condensé bien choisi, chiffres tabulaires, puces de statut identiques partout. Défauts : un filet pleine largeur parasite sous le contenu de « Terminé, avec son CR » (#run, 1920, clair). Le déroulé est en monospace sur toute la largeur (chemins Windows longs). Le catalogue de #actions est une grille de cartes identiques. |
| 6. Thèmes et largeurs (10 %) | 8/10 | Deux thèmes réglés séparément, la planche de nuit est réussie. À 700 px, rien ne déborde et l'ordre tient. Réserve : en sombre, le voyant « À relire » reste un aplat presque blanc. |
| 7. Accessibilité (10 %) | 8/10 | Chaque statut a un pictogramme de forme propre et un libellé. Contrastes : aucun échec réel relevé dans les deux thèmes. Focus visible (2 px cyan). `Ctrl+K` ouvre, `Échap` ferme et rend le focus. Bloc `reduce` global plus `matchMedia` (code seulement). Région `aria-live`. |
| 8. Tenue 8 h (8 %) | 8/10 | Aucune animation infinie ; au repos ne bougent que la durée et l'horloge, et le toast part après 7 s. Réserve : avec 13 CR non lus en régime normal, trois voyants restent allumés en permanence, ce qui contredit le principe du cockpit sombre. |
| 9. Complétude (8 %) | 9/10 | Les 13 éléments sont présents et opérants : Arrêter en deux temps, pré-vol, passage manqué signalé, deux événements simulés sur des runs réels. Cas limites non montrés. |
| **Pondéré** | **76,0/100** | 112 + 126 + 70 + 72 + 84 + 80 + 80 + 64 + 72 = 760, soit 76,0 ; aucun plafond. |

Forces à garder :
- L'annonciateur : cinq voyants dans l'ordre imposé, lisibles à deux mètres. C'est le meilleur garant de l'axe 2.
- La bande « Aujourd'hui » : un repère par run du jour sur un axe horaire, qui fait vivre l'écran à partir des données.
- L'interrupteur gardé sur Arrêter et le pré-vol du formulaire de lancement : la métaphore y sert la tâche.
- L'honnêteté des données : le run gardé pour l'événement, « Autoriser et continuer » grisé avec la vraie raison, le prochain passage du brief déduit et dit tel.
- Le mouvement sobre : une fois par événement, rien en boucle.

Axes d'amélioration, par gain attendu décroissant :
1. #run, #actions et #historique retombent dans le générique → les instrumenter à leur tour : déroulé comme enregistreur de vol, catalogue comme panneau de commandes, historique en relevé d'instruments (axe 4 et axe 1, +4 points environ).
2. iZy ne dit son état que par la couleur et le symbole → lui donner une expression par état (paupière, pupille, inclinaison), lisible aussi à 34 px dans la barre (axe 3, +2).
3. « À relire » aligne 13 lignes avec leur cause → au repos, garder titre, statut et âge, et ne montrer la cause qu'au survol ou au focus (axe 1, +1,5).
4. Le filet parasite sous le run terminé, les chemins en monospace sur toute la largeur du déroulé et les cartes identiques du catalogue (axe 5, +1).
5. Les voyants restent allumés en régime normal → n'allumer « À relire » qu'au-delà d'un seuil d'urgence (CR ancien, proposition), pour que la planche soit vraiment éteinte quand tout va bien (axe 8, +1).

Recommandation : continuer à pousser. L'accueil est déjà au niveau du jalon, mais la direction s'arrête à sa porte. Il reste environ 8 points à gagner, surtout sur les trois autres écrans.

---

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

## Classement, passage 1

| Rang | Concurrent | Note | Écart | En une phrase : ce que cette direction apporte à Arnaud |
|---|---|---|---|---|
| 1 | B, Immersif | 80,2 | — | Une application où l'on a envie de rester, iZy au centre et le run en cours qui joue comme un morceau. |
| 2 | C, Jeu vidéo | 79,4 | — | Un HUD dont les compteurs suivent partout et un iZy qui travaille sous ses yeux. |
| 3 | A, Cockpit | 76,0 | — | Le meilleur accueil lu de loin : cinq voyants suffisent à savoir où en sont les agents. |

L'écart entre B et C tient à moins d'un point. B gagne sur la direction, iZy et les largeurs, et perd sur la tenue sur huit heures et la hiérarchie de l'accueil. A gagne l'axe 2 avec la meilleure note, mais sa direction ne dépasse pas l'accueil. Aucun plafond ne fausse le classement. Pour trancher, Arnaud peut regarder trois choses :
- l'accueil de B pendant vingt minutes avec un run en cours (l'égaliseur bouge sans arrêt) ;
- les trois accueils à 25 % ;
- l'écran Run des trois, là où les directions faiblissent le plus.
