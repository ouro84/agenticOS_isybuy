# Jury, synthèse : passage 1 (v1)

Grille : `../grille-jury.md`. Décision d'Arnaud : `../synthese/brief-synthese.md` (monde de C posé sur l'agencement des pages de A, avec trois emprunts de A). Passage du 20 novembre 2026 ; il reste une v2 avant la validation d'Arnaud.

## Synthèse v1 : 86,0/100

### Conditions

Vu au rendu dans Chrome (DevTools), fichier ouvert en `file://` avec le stockage local vidé.
- **Accueil** : à 1920 en sombre (au repos puis pendant la panne simulée), en clair à l'échelle 0,25, et à 700 en clair sur toute la page.
- **Run** : en direct et « Mission terminée » vus à 1920 en clair.
- **Actions** (page entière) et **Historique** : vus à 1920 en sombre ; le relevé de l'historique vu à 700 en sombre.
- **Mesures** : rien ne déborde à 700 sur les quatre écrans. Contrastes mesurés par script sur les quatre écrans, dans les deux thèmes. Focus contrôlé sur chaque élément focalisable, tabulation réelle, `Ctrl+K` et `Échap`.
- **Mouvement réduit** : émulé par script injecté avant le chargement (`matchMedia` et règles `reduce` promues), puis l'arrivée d'une panne, la fin de run et la saisie du pré-vol sont déclenchées.
- **Pré-vol** : saisie réelle de `IDT-15968`.
- **Données** recoupées avec `donnees/`.

Plafond actif : aucun.

### Les deux questions propres à la synthèse

**Se lit-elle comme du C, ou comme du A repeint ? Comme du C.** On reconnaît C au premier regard :
- panneaux à coins coupés, Oxanium, cases d'objet, jauges segmentées ;
- iZy robot à tablette, vocabulaire de mission ;
- minuteurs de recharge, écran « Mission terminée », effets joués une fois.

Les structures de A y sont redessinées, pas collées : l'annonciateur devient une rangée de plaques HUD, la route des passages des losanges, l'enregistreur une piste à cases « rapport ». Les endroits où A affleure le plus sont le panneau de commandes de #actions et la liste de #historique. Ils restent dans la langue de C, mais avec moins de relief que l'accueil.

**Les structures de A et les trois emprunts sont-ils fidèles et lisibles ? Oui, tous présents et opérants.**

| Élément | Constat |
|---|---|
| Annonciateur | Cinq plaques dans l'ordre imposé ; seules celles qui ont quelque chose à dire s'allument. À l'échelle 0,25 en clair, on lit 1/3, 14, 0, 2 et 12:45 sans zoom. |
| Bande « Aujourd'hui » | Frise de 09:00 à maintenant, une case par run, « 8 runs depuis 09:00 » (conforme aux données). |
| Route des prochains passages | Six passages, le prochain en sarcelle, passage manqué du 16/11 signalé. |
| Rangée d'instruments et enregistreur du run | Étapes, dernier signe, outils appelés, coût éteint ; un trait par appel d'outil et le trait « maintenant ». |
| Carte des passages | Du 16 au 30 novembre, un couloir par mission, minuteur de recharge à gauche ; valeurs recoupées avec `lastTaskRunAt` et `nextRunAt`. |
| Emprunt 1, seuil de 3 jours | « À relire » s'allume pour 2 CR en retard (J+10 et J+3, liseré orange, sablier) ; le reste suit sans alerte. |
| Emprunt 2, pré-vol | Trois vérifications ; la saisie de `IDT-15968` fait passer le bouton à « Prêt : lancer la mission ». |
| Emprunt 3, relevé | 21 colonnes par jour à 1920, 8 colonnes par semaine à 700 (« sem. 16 » = 30 runs, juste) ; les cases hors filtre s'éteignent. |

### Notes par axe

| Axe | Note | Justification (une ligne, lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | 9/10 | L'annonciateur et « Dernière action » avec son âge (« il y a 5 s ») disent l'instant T ; la vie vient des données ; densité tenue ; caractère de C intact. |
| 2. Accueil (14 %) | 9/10 | L'ordre se lit par position. Le test des deux mètres est réussi. Le seuil de 3 jours rend « À relire » juste. À 700, l'ordre tient. |
| 3. iZy (10 %) | 8/10 | Quatre états lisibles par la forme, bulle tirée de `persona.json`, réaction à la panne. Mais iZy a rapetissé (environ 150 px dans le panneau « En mission », contre environ 220 px dans la v3 de C) : à l'échelle 0,25, son état ne se lit plus. |
| 4. Direction (12 %) | 9/10 | Monde de C sur les quatre écrans, structures de A traduites sans perdre leur fonction. |
| 5. Craft (12 %) | 8/10 | Voir les défauts listés sous le tableau. |
| 6. Thèmes et largeurs (10 %) | 8/10 | Les deux thèmes tiennent et rien ne déborde à 700. Mais à 700, l'annonciateur s'empile sur trois rangées (environ 350 px avant le premier panneau). En sombre, deux aplats clairs (« Alerte pannes », « Ordre de mission ») sont les surfaces les plus lumineuses de la page. |
| 7. Accessibilité (10 %) | 9/10 | Voir le détail sous le tableau. |
| 8. Tenue 8 h (8 %) | 8/10 | Aucune règle `infinite`, grille de fond limitée aux graphes, capitales réduites. Mais en sombre, les plaques allumées et les deux aplats clairs restent présents toute la journée, puisque les 2 CR en retard et les 2 pannes du jour durent. |
| 9. Complétude (8 %) | 9/10 | Les 13 éléments sont présents et opérants ; la panne simulée est marquée « simulée ». |
| **Pondéré** | **86,0/100** | 144 + 126 + 80 + 108 + 96 + 80 + 90 + 64 + 72 = 860 ; aucun plafond. |

Défauts relevés à l'axe 5 (craft) :
- **Toast mal placé.** À 1920, le toast de panne (en bas à gauche) recouvre le bouton « Suivre le run » et la frise « Aujourd'hui » (#accueil, sombre).
- **Capitales encore présentes.** Elles restent sur les onglets du run (« EN DIRECT », « TERMINÉ, AVEC SON CR ») et sur « MISSION TERMINÉE », alors que les notes les réservent aux pastilles.
- **Pictogramme ambigu.** Dans #actions, le pictogramme d'onde des actions jamais lancées n'a pas de libellé et se confond avec un signal d'activité.
- **Chevauchement.** Dans l'enregistreur, le libellé « maintenant » recouvre la dernière case.

Détail de l'axe 7 (accessibilité) :
- **Focus.** 133 éléments focalisables sur les quatre écrans, tous avec un indicateur visible ; aucun `tabindex` positif.
- **Tabulation réelle.** Elle suit l'annonciateur, avec des libellés parlants (« 14 CR à relire, 2 en retard »). `Ctrl+K` ouvre la palette avec le focus dans le champ ; `Échap` la ferme.
- **Mouvement réduit.** Sous l'émulation, les nouveaux composants (plaques, frise, pré-vol, toast) n'animent rien ; il ne reste qu'un fondu de 200 ms.
- **Contrastes.** Aucun échec réel. Les échecs mesurés viennent des fonds dessinés en `clip-path` (plaques et boutons pleins) ; vérifiés à l'œil.

### Forces à garder

- **L'annonciateur en plaques HUD.** Il s'allume seulement sur ce qui attend, avec des libellés lus au clavier qui disent le chiffre et le retard.
- **« Dernière action » avec son âge**, en tête de l'accueil comme du run.
- **La carte des passages fondue avec les minuteurs de recharge.** Passé, présent et prochain passage se lisent sur une seule ligne par mission.
- **Le pré-vol** qui arme le bouton, et l'avertissement de doublon avec la veille de 12:45.
- **Le relevé** qui passe par semaine sous 900 px, avec des comptes justes.

### Axes d'amélioration pour la v2, par gain attendu décroissant

1. **iZy a rapetissé** dans le panneau « En mission » → lui rendre la taille d'un cœur d'accueil (au moins 220 px à 1920), pour que son état se lise à deux mètres. La bulle peut passer sous lui ou à côté du run (axe 3, +1,5).
2. **Aplats clairs en sombre** (« Alerte pannes », « Ordre de mission », plaques allumées) → en sombre, faire porter l'alerte par le bord, le chiffre et la bande hachurée sur une plaque teintée sombre, comme les autres plaques ; garder l'aplat plein pour le clair (axes 6 et 8, +1,5).
3. **Toast** qui recouvre « Suivre le run » et la frise à 1920 → le placer sur une zone sans commande, ou le rétrécir à une ligne avec son bouton (axe 5, +1).
4. **Annonciateur à 700** sur trois rangées → une seule rangée compacte de cinq plaques (chiffre et pictogramme, libellé court), ou deux rangées au plus (axe 6, +0,5).
5. **Restes de craft** → onglets du run et « Mission terminée » en casse normale, comme annoncé ; un libellé « jamais lancée » à côté du pictogramme d'onde ; « maintenant » décalé hors de la dernière case de l'enregistreur (axe 5, +0,5).

Recommandation : continuer à pousser. La synthèse tient sa promesse : c'est du C, sur le plan de A, avec les trois emprunts fidèles. Les cinq points ci-dessus valent environ 5 points et tiennent dans une itération ; aucun ne demande de rouvrir la structure.
