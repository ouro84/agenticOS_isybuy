# Jury final (v3)

Grille : `../grille-jury.md`. Passage du 20 novembre 2026. Le jury note les maquettes ; le choix de la direction revient à Arnaud.

Conditions communes : vu au rendu dans Chrome (DevTools), fichiers ouverts en `file://` avec le stockage local vidé, pour partir du thème système. Viewports 1920 × 1080 et 700 × 900, et test des deux mètres par un rendu à l'échelle 0,25. `prefers-color-scheme` émulé, puis contrôlé par le bouton de bascule de chaque maquette. Contrastes calculés par script sur les quatre écrans, dans les deux thèmes. Focus visible contrôlé sur chaque élément focalisable des quatre écrans, plus une tabulation réelle, `Ctrl+K` et `Échap`. `prefers-reduced-motion` émulé par script injecté avant le chargement (la fonction `emulate` de l'outil ne le propose pas) : `matchMedia` répond vrai, les règles `reduce` sont promues et les blocs `no-preference` retirés, puis l'événement est déclenché et les animations relevées. Données recoupées avec `donnees/`.

Les trois points que leurs auteurs n'avaient pas revérifiés l'ont été :
- **A, mouvement réduit sur les ajouts v3.** Avec le mouvement réduit émulé et le run en vitesse ×10, l'entrée `stepin` de l'instrument « dernière étape » tombe à 0 ms, comme le reste ; seul le fondu de 200 ms du toast demeure.
- **C, accueil à 1920.** Recapturé en clair, en sombre et à l'échelle 0,25.
- **C, run en direct à 1920.** Recapturé en sombre : la ligne « Dernière action » et le journal inversé sont bien en place.

---

## A, Cockpit : v3, 87,4/100 (v1 76,0, v2 84,0)

Conditions : run en direct, run terminé, accueil pendant la panne et Actions vus à 1920 en sombre ; Historique vu à 700 en sombre. Contrastes, focus et mouvement réduit vérifiés. Plafond actif : aucun.

| Axe | v1 → v2 → v3 | Justification v3 (lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 7 → 8 → 8 | #run : l'instrument « Dernière étape » (n°, outil, argument court, heure, âge) et la rangée d'instruments disent l'instant T. En clair, l'ensemble reste plus proche d'un tableau de bord professionnel soigné que d'un monde propre. |
| 2. Accueil (14 %) | 9 → 9 → 9 | L'annonciateur se lit toujours à deux mètres. L'ordre tient à 1920 et à 700. |
| 3. iZy (10 %) | 7 → 8 → 8 | En « inquiet », l'œil reste une amande ; sourcil haut, pupille rétrécie et bouche tremblée portent l'expression. iZy reste un instrument, plus juste que vivant. |
| 4. Direction (12 %) | 6 → 8 → 9 | Annonciateur, enregistreur, instrument de dernière étape, panneau de commandes, carte des passages, relevé : chaque écran est un poste de pilotage. |
| 5. Craft (12 %) | 7 → 8 → 9 | Filet supprimé (`main` garde le focus, sans anneau). « Étapes précédentes » est compact et ne répète plus l'étape courante. Les en-têtes de baie passent en plaque sombre. Reste : à 1920, le toast de panne recouvre « Prochains passages ». |
| 6. Thèmes et largeurs (10 %) | 8 → 8 → 9 | Les plaques de nuit sont baissées, et le relevé passe par semaine sous 900 px (cases de 20 px, sans débordement à 700). Reste : le grand voyant OK du run terminé est la surface la plus claire de la nuit. |
| 7. Accessibilité (10 %) | 8 → 9 → 9 | 239 éléments focalisables, tous avec indicateur visible ; aucun `tabindex` positif. `Ctrl+K` ouvre la palette avec le focus dans le champ, `Échap` ferme. Mouvement réduit respecté, ajouts v3 compris. Aucun échec réel de contraste. |
| 8. Tenue 8 h (8 %) | 8 → 9 → 9 | Aucune boucle. Les voyants ne s'allument que sur ce qui attend vraiment. |
| 9. Complétude (8 %) | 9 → 9 → 9 | Les 13 éléments sont présents et opérants. |
| **Pondéré** | **76,0 → 84,0 → 87,4** | 128 + 126 + 80 + 108 + 108 + 90 + 90 + 72 + 72 = 874 ; aucun plafond. |

Suivi du passage 2 : les cinq demandes sont **traitées** (filet, instrument de dernière étape, iZy inquiet, plaques de nuit, relevé à 700).

Forces : l'annonciateur à seuil d'urgence, l'instrument de dernière étape, la carte des passages sur 15 jours, le relevé par jour ou par semaine, et la rigueur clavier et mouvement.

Faiblesses restantes : un caractère plus « outil professionnel parfait » que « monde où l'on a envie de revenir », surtout en clair. Un iZy plus instrument que compagnon. Le toast qui recouvre les prochains passages à 1920. Le voyant OK le plus clair de la nuit.

---

## B, Immersif : v3, 89,2/100 (v1 80,2, v2 88,0)

Conditions : accueil vu à 1920 en clair et en sombre pendant la panne simulée, et à 700 en clair avec le toast. Actions (catalogue) vu à 1920 en sombre. Contrastes, focus, tabulation et mouvement réduit vérifiés. Plafond actif : aucun.

| Axe | v1 → v2 → v3 | Justification v3 (lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 8 → 9 → 9 | Instant T dans la scène et le lecteur. Vie par les données (étape courante, égaliseur à chaque étape). Densité tenue par les tuiles compactes. Caractère reconnaissable à la première capture. |
| 2. Accueil (14 %) | 7 → 9 → 9 | À 1920 × 1080, les quatre zones sont dans le premier écran ; « À venir » arrive au bord, et la note du Planificateur est montée dans son en-tête. |
| 3. iZy (10 %) | 9 → 9 → 9 | Quatre silhouettes lisibles sans couleur, présent sur tous les écrans par le lecteur, répliques réelles. |
| 4. Direction (12 %) | 9 → 9 → 9 | Le lecteur, la page d'album, la vue « paroles », la bibliothèque et le catalogue désormais compact parlent tous la même langue. |
| 5. Craft (12 %) | 8 → 8 → 9 | « simulé » prend la place de l'âge sur la ligne du statut, et la grille ne casse plus. Titres sur trois lignes sans troncature. Toast posé dans le lecteur dès 1024 px. Reste : les deux rangées de tuiles n'ont pas la même hauteur quand un titre prend trois lignes. |
| 6. Thèmes et largeurs (10 %) | 9 → 9 → 9 | Deux thèmes égaux ; à 700, grille de deux tuiles et toast au-dessus du lecteur, sans débordement. |
| 7. Accessibilité (10 %) | 8 → 9 → 9 | 260 éléments focalisables, tous avec indicateur visible ; tabulation réelle dans l'ordre (palette, thème, Suivre, Arrêter, Tout marquer lu). Sous mouvement réduit émulé, aucune animation à l'arrivée d'une panne. Aucun échec de contraste mesurable ; l'en-tête dégradé du direct n'est pas mesurable par script. |
| 8. Tenue 8 h (8 %) | 5 → 8 → 8 | En sombre, la teinte d'alerte reste dans la scène et la carte du run garde la sienne. En clair, la teinte saumon descend jusqu'à la zone « À relire » (#accueil, 1920, clair, panne simulée) : la consigne n'est tenue qu'à moitié. Plus aucune boucle. |
| 9. Complétude (8 %) | 9 → 9 → 9 | Les 13 éléments sont présents et opérants, et les simulations sont marquées. |
| **Pondéré** | **80,2 → 88,0 → 89,2** | 144 + 126 + 90 + 108 + 108 + 90 + 90 + 64 + 72 = 892 ; aucun plafond. |

Suivi du passage 2 :
- Grille et titres de « À relire » : **traité**.
- Teinte d'alerte : **partiellement traité** (tenue en sombre, débordement en clair).
- Catalogue compact : **traité**.
- Toast : **traité**.

Forces : le lecteur persistant, avec iZy en pochette et Arrêter sur chaque écran. L'iZy le plus vivant des trois. La teinte d'ambiance qui suit l'état réel. La page d'album d'une action. La meilleure recomposition à 700 px. Une envie d'y revenir, ce que le PRD pose comme exigence pour un utilisateur TDAH.

Faiblesses restantes : la teinte d'alerte déborde en clair. Les rangées de tuiles sont de hauteur inégale. Deux runs en cours repoussent encore les zones 2 à 4. Dans le catalogue, une action cloud affiche « jamais lancée » alors que son état est OK.

---

## C, Jeu vidéo : v3, 88,0/100 (v1 79,4, v2 82,8)

Conditions : accueil vu à 1920 en clair, et en sombre à l'échelle 0,25. Run en direct et Actions vus à 1920 en sombre ; Actions vu à 700 en sombre. Alignement de l'historique mesuré par script. Contrastes, focus et mouvement réduit vérifiés. Plafond actif : aucun.

| Axe | v1 → v2 → v3 | Justification v3 (lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 8 → 8 → 9 | #run : la ligne « Dernière action » (famille, outil, argument, « il y a 5 s ») et le journal inversé disent enfin l'instant T. Compteurs du HUD sur tous les écrans. |
| 2. Accueil (14 %) | 8 → 8 → 9 | « Alerte pannes » en plaque rouge pleine : à l'échelle 0,25 en sombre, la zone se voit au premier coup d'œil, sans animation. |
| 3. iZy (10 %) | 9 → 9 → 9 | Le robot à tablette, ses quatre états, et iZy content sur « Mission terminée ». |
| 4. Direction (12 %) | 7 → 8 → 9 | #actions devient un tableau des missions : minuteurs de recharge tirés de `lastTaskRunAt` et `nextRunAt` (recoupés), passage manqué en plaque, ordre de mission. Le HUD couvre les quatre écrans. |
| 5. Craft (12 %) | 7 → 8 → 8 | Pastille Fournisseur centrée (écart mesuré à 0 px sur 5 lignes), arguments abrégés avec info-bulle. Restent : les capitales espacées en abondance, et des libellés maladroits (« 4 min sur 45 avant le délai »). |
| 6. Thèmes et largeurs (10 %) | 8 → 8 → 9 | Deux thèmes réussis ; à 700, minuteurs sur deux colonnes, aucun débordement sur les quatre écrans. |
| 7. Accessibilité (10 %) | 8 → 9 → 9 | 98 éléments focalisables, tous avec indicateur visible ; aucun `tabindex` positif. Sous mouvement réduit émulé, il ne reste qu'un fondu de 200 ms. `role=alert` sur la panne. Les boutons pleins dessinés en `clip-path` faussent la mesure de contraste ; vérifiés à l'œil. |
| 8. Tenue 8 h (8 %) | 8 → 8 → 8 | Aucune boucle. La grille de fond et les capitales gardent une texture permanente. |
| 9. Complétude (8 %) | 9 → 9 → 9 | Les 13 éléments sont présents et opérants. |
| **Pondéré** | **79,4 → 82,8 → 88,0** | 144 + 126 + 90 + 108 + 96 + 90 + 90 + 64 + 72 = 880 ; aucun plafond. |

Suivi du passage 2 : les quatre demandes sont **traitées** (dernière action, tableau des missions, zone Pannes, finitions).

Forces : la barre de mission avec « Dernière action », les minuteurs de recharge, « Mission terminée », l'inventaire et les compteurs du HUD partout. C'est la plus forte progression du concours sur la dernière itération.

Faiblesses restantes : la typographie en capitales et la grille de fond fatiguent sur une journée. Quelques libellés maladroits. Le registre du jeu reste un parti pris qu'Arnaud doit vouloir huit heures par jour.

---

## Verdict

### Classement final et gagnant

| Rang | Concurrent | v1 | v2 | v3 |
|---|---|---|---|---|
| 1 | **B, Immersif** | 80,2 | 88,0 | **89,2** |
| 2 | C, Jeu vidéo | 79,4 | 82,8 | **88,0** |
| 3 | A, Cockpit | 76,0 | 84,0 | **87,4** |

**Gagnant : B, Immersif.** L'écart est court (1,8 point du premier au troisième) : les trois maquettes sont abouties, et aucune ne porte de plafond. B l'emporte pour trois raisons.
- **Le diagnostic d'Arnaud.** B est la seule maquette qui répond aussi à « pas assez de caractère » et à « donner envie de revenir » (PRD, principe 2) sans rien céder sur l'instant T ni la lecture de loin. A est le plus rigoureux, mais reste un outil professionnel parfait ; C est le plus ludique, mais son registre et sa typographie se paient sur huit heures.
- **iZy.** C'est chez B qu'iZy est le plus clairement le cœur vivant de l'accueil et un compagnon présent sur chaque écran, par le lecteur.
- **La régularité.** B est en tête depuis le premier passage. Sa seule faiblesse lourde (la boucle de l'égaliseur) a été corrigée dès la v2.

Si Arnaud préfère la sobriété d'un instrument, A est un choix sûr. S'il veut un outil qui l'amuse, C est le plus abouti dans son registre. La grille ne tranche pas à sa place.

### Ce que B doit corriger avant de devenir le DESIGN.md d'AgenticOS

À reprendre au passage en production (React, Vite, Motion, cmdk, Radix, ADR-0007) :

1. **Teinte d'alerte en clair.** La borner à la scène (iZy et en-tête) dans les deux thèmes, avec une limite explicite, et non par un dégradé qui déborde sur « À relire ».
2. **Grille de « À relire ».** Rangées de hauteur égale : titre limité à deux lignes, texte complet en info-bulle et pour les lecteurs d'écran.
3. **Deux et trois runs en cours.** Dessiner la carte compacte du deuxième et du troisième run (trois au plus, PRD), pour que les zones 2 à 4 restent dans le premier écran à 1920 × 1080.
4. **Pochettes génératives.** Écrire la règle dans `DESIGN.md` : graine = identifiant d'action, palette = fournisseur, saturation 40 % en liste, 60 % en tuile, pleine sur la scène et la page d'album. La pochette est une identité, jamais une donnée ni un statut. Varier davantage les motifs.
5. **Typographie.** Héberger en local Bricolage Grotesque, Instrument Sans et Cascadia Mono. Bricolage n'a pas de chiffres tabulaires : en faire une règle (durées et heures en Instrument Sans 700 tabulaire).
6. **Teinte d'ambiance et états d'iZy.** Fixer la table complète état vers teinte (calme, au travail, inquiet, content, et chaque statut de fin de run). Sous mouvement réduit, le changement de teinte est immédiat.
7. **Égaliseur.** Un battement par étape réelle, piloté par le flux SSE des étapes, via Motion avec `useReducedMotion`.
8. **Codes Windows en mots.** Le libellé de `0xC000013A` doit venir d'une table tenue par l'OS (code vers libellé), pas d'un texte écrit dans l'écran ; le code reste en info-bulle.
9. **Actions cloud.** Dans le catalogue, dire « état OK » (le `stateRun`) plutôt que « jamais lancée » pour le brief matinal, et l'écrire comme règle d'affichage.
10. **Ce qui relève de la maquette.** Retirer les boutons de simulation et les marques « simulé », et brancher toast, iZy et teinte sur les vrais événements du serveur.
11. **Contrastes non mesurables.** Mesurer en production les textes posés sur un dégradé (en-tête du direct, scène) dans les deux thèmes.
12. **Son.** Le garder coupé par défaut, comme dans la maquette ; aligner ADR-0016 et le code, qui l'activent encore (écart noté dans PRODUCT.md).

### Ce qui vaudrait d'être emprunté par B sans la dénaturer

Arnaud tranche ; chaque emprunt se fond dans la langue du lecteur.

1. **De A, le seuil d'urgence de l'annonciateur.** « À relire » ne prend sa couleur d'alerte qu'au-delà de `oubli_jours` (3 j, `persona.json`) ou pour une proposition. Raison : calme quand tout va bien, et 13 CR non lus ne sont pas une urgence en soi.
2. **De A, le pré-vol du lancement** (paramètres valides, créneau libre sur 3, planification), en trois pastilles sur la page d'album avant le bouton Lancer. Raison : il évite une erreur avec des données réelles, sans rien d'étranger au lecteur.
3. **De A, le relevé de l'historique** (une case à pictogramme par run, par jour ou par semaine), en vue « discographie » au-dessus de la liste de morceaux. Raison : retrouver un run des 30 derniers jours en moins de 10 secondes (PRD §3), d'un coup d'œil.
4. **De C, « Dernière action » avec son âge qui avance** (« il y a 5 s »), en sous-titre du lecteur. Raison : c'est le dernier signe de vie, il fait voir un agent bloqué sans ouvrir le direct.
5. **De C, les minuteurs de recharge** de la planification (compte à rebours, part écoulée depuis le dernier déclenchement), sur les cartes de l'étagère « Planifié ». Raison : le passage manqué et le prochain passage se lisent au même endroit, à partir de `lastTaskRunAt` et `nextRunAt`.
