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

