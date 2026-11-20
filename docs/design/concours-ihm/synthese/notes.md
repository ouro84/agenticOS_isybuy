# Synthèse : monde de C, plan des pages de A

## v1 (20 novembre 2026)

Livrable : `v1.html`. Source et outils dans `travail/` (`s_src.html`, `build_c.py` qui injecte les données de `../donnees/`, scripts de collage, `shots.py` pour les captures). Point de départ : la v3 de C ; la structure des pages vient de la v3 de A, redessinée dans le monde de C (panneaux à coins coupés, cases d'objet, jauges segmentées, Oxanium, Barlow et JetBrains Mono, palette sarcelle et familles de statut, iZy robot, effets joués une fois, toasts en bas à gauche).

### Ce que j'ai pris de A, écran par écran, et comment je l'ai traduit

**Accueil**
- *Annonciateur* (5 voyants dans l'ordre imposé) → rangée de cinq plaques HUD à coins coupés : En mission 1/3, À relire, À valider, Pannes 24 h, Prochain passage. Elles ne s'allument que quand elles ont quelque chose à dire. En clair, la plaque prend la couleur du statut ; en sombre, elle reste teintée, avec le chiffre et le bord dans la couleur du statut (le jury reprochait à A ses aplats éblouissants la nuit). Sur l'accueil, elles remplacent les compteurs de la barre haute.
- *Trois colonnes* (Au travail + iZy | À relire | Pannes puis Prochains passages) → même grille, avec iZy en grand dans le panneau « En mission » : bulle, run en cours, minuteur, jauge d'une case par minute et ligne « Dernière action » avec son âge (acquis C).
- *Bande « Aujourd'hui »* → frise des runs du jour de 09:00 à maintenant : une case d'objet par run (pictogramme et couleur du statut), une tige, une barre de durée en biais et le trait « maintenant ». Les repères proches s'alternent sur deux hauteurs. Seule la frise garde une grille de fond.
- *Seuil d'urgence à 3 jours* (emprunt retenu) → « À relire » ne passe en alerte que pour un CR en attente depuis plus de `oubli_jours` (3 j, `persona.json`) : le voyant s'allume, la zone prend un liseré orange, et les deux CR concernés portent « J+10 » et « J+3 » avec un sablier. Le reste suit sans alerte. Les groupes se replient, avec « n de plus ».
- *Route des prochains passages* (waypoints) → route verticale à losanges, le prochain en sarcelle, heure en grand, dernier résultat et passage manqué.
- Gardé de C : la zone « Alerte pannes » en plaque rouge avec bande hachurée, « rejoué : OK à 11:08 », et « n autres sur 7 jours ».

**Run en direct**
- *Rangée d'instruments* → quatre panneaux HUD : Étapes (24 cases, une par étape), Dernier signe (chrono depuis la dernière étape, 10 cases de 30 s, il passe en orange au-delà de 5 min), Outils appelés (cases d'objet par famille avec quantité, l'inventaire de C), Coût (éteint, « connu à la fin du run »).
- *Enregistreur* → axe horaire du run, un trait par appel d'outil, une case « rapport » par message de l'agent, la dernière action en bleu EN_COURS, le trait « maintenant ».
- *Instrument « Dernière étape »* : déjà couvert par mon acquis « Dernière action » ; il reste en tête, dans la barre de mission.
- *Étapes précédentes* compactes, sans répéter la dernière, et *Fiche* (action, fournisseur, paramètre, run rejoué, session) → reprises, avec une carte iZy au travail sous la fiche.

**Run terminé**
- *Rangée d'instruments du verdict* (verdict de l'agent, durée, coût, permissions refusées) → quatre cartes de bilan, sous l'écran « Mission terminée » de C (tampon, iZy content, rejeu PANNE vers OK).
- *Compte rendu avec ses actions au pied* et *Fiche* → « Rapport de mission » avec Rejouer, Continuer et Autoriser et continuer (indisponible, avec sa raison réelle), et la fiche à droite.

**Actions**
- *Panneau de commandes* (une baie par fournisseur, une ligne par action : voyant du dernier résultat, plaque de runner, paramètres, prochain passage ou « à la demande ») → baies à plaque d'en-tête sombre, case d'objet colorée par le dernier rapport, plaque Claude, Script ou Cloud. Le brief matinal montre son état OK au lieu de « jamais lancée ».
- *Pré-vol du lancement* (emprunt retenu) → dans l'Ordre de mission : paramètres valides, créneau libre sur 3, passage planifié qui ferait doublon (moins de 2 h ; c'est le cas de la veille, à 12:45). Le bouton passe à « Prêt : lancer la mission » quand les trois sont verts. Vérifié : la saisie de IDT-15968 fait passer le bouton à prêt.
- *Carte des passages sur 15 jours* → un couloir par mission planifiée, du 16 au 30 novembre : dernier résultat, passage manqué, prochain passage, trait « maintenant ». À gauche de chaque couloir, mon minuteur de recharge (compte à rebours, 12 cases, « recharge 42 % »).

**Historique**
- *Relevé* (emprunt retenu) → une colonne par jour d'activité (21 jours), une case à pictogramme par run, empilée du plus ancien en bas au plus récent. Les cases hors filtre s'éteignent. Sous 900 px, une colonne par semaine (8 semaines). Un clic sur une colonne mène au jour dans la liste.
- *Sélecteurs segmentés* fournisseur et période, et « Non lus seulement » → repris en segments HUD. Les tuiles de statut de C restent les filtres de statut, et leurs compteurs suivent les autres filtres.

### Corrections des faiblesses que le jury relevait chez C
- Capitales espacées : réservées aux pastilles de statut ; titres, onglets, boutons et légendes en casse normale.
- Grille de fond : retirée du fond de page, gardée seulement dans les graphes temporels.
- Libellés : « 4 min écoulées sur 45 · délai à 12:01 » au lieu de « 4 min sur 45 avant le délai ».

### Vérifié au rendu
- Chrome sans interface : les quatre écrans à 700 px en clair et en sombre ; à 1920, l'accueil en clair et en sombre, et le run en direct, Actions et Historique en sombre. Le run terminé est vu à 1920 en clair et à 700 en sombre.
- Dans un onglet dédié, par script :
  - aucun défilement horizontal à 700 px sur les quatre écrans ni sur le run terminé ;
  - la panne simulée passe iZy en inquiet, et le toast ne couvre aucun compteur à 1920 ;
  - le pré-vol passe à prêt, et la veille affiche l'avertissement de doublon ;
  - le filtre PANNE éteint 53 cases ;
  - le clic sur une colonne du relevé mène au jour ;
  - `Ctrl+K` ouvre la palette, et la console n'a aucune erreur.
- La carte des passages est vue à 1920 en clair et en sombre, et à 700.

### Limites connues
- L'en-tête des captures sans interface est décalé (artefact de l'outil). L'annonciateur a été contrôlé dans l'onglet dédié.
- Le run terminé reste un autre run que celui en cours (limite des données).
- Le parcours au clavier n'a pas été refait à la main ; le mouvement réduit repose sur le bloc `reduce` hérité de C.

## v2 (20 novembre 2026), après le passage 1 du jury (86,0/100)

Livrable : `v2.html` (v1 inchangée). Source : `travail/s2_src.html`, corrections dans `v2fix.py`, `v2fix2.py` et `v2fix3.py`, variante de test du mouvement réduit dans `rm_variant.py`.

1. **iZy rapetissé (axe 3)** : fait. Dans le panneau « En mission », iZy passe à 236 px à 1920 (mesuré), 220 px jusqu'à 1400 et 146 px à 700. La bulle reste à côté de lui, au-dessus du run.
2. **Aplats clairs en sombre (axes 6 et 8)** : fait, vu au rendu à 1920.
   - « Alerte pannes » passe à une plaque sombre teintée de rouge. Le chiffre et le pictogramme sont en rouge, avec un liseré bas rouge et la bande hachurée.
   - « Ordre de mission » prend une plaque sombre, avec titre et liseré sarcelle.
   - Les plaques allumées de l'annonciateur gardent leur teinte sombre (16 % de la couleur), avec le chiffre et le bord dans la couleur du statut.
   - En clair, les aplats pleins restent.
3. **Toast qui couvrait « Suivre le run » et la frise (axe 5)** : fait.
   - Le toast est compact : iZy en vignette, statut, titre, cause sur une ligne, bouton et fermeture ; la réplique complète reste lue par les lecteurs d'écran.
   - Sur l'accueil, à partir de 1680 px, il se loge dans la barre haute, entre la navigation et les commandes, qui étaient mal placées sur l'accueil (corrigé : elles reviennent à droite).
   - Ailleurs, il se place en bas à droite.
   - Vérifié par script à 1920 × 1080 : aucun bouton, lien, compteur, minuteur ni graphe recouvert, sur les quatre écrans.
   - Clavier : le toast suit la barre haute dans l'ordre de tabulation (Tab depuis le bouton de thème : « Voir les pannes »), et `Échap` le ferme. Le focus revient alors à `main`, désormais focalisable, sans anneau.
4. **Annonciateur à 700 sur trois rangées (axe 6)** : fait. Sous 820 px, une seule rangée de cinq plaques compactes (pictogramme, libellé court, chiffre), haute de 65 px (mesuré).
5. **Restes de craft (axe 5)** : fait, vu au rendu.
   - Les onglets du run sont en casse normale (« En direct », « Terminé, avec son CR »), ainsi que « Mission terminée ».
   - Une action jamais lancée a une case en pointillés et le libellé « jamais lancée ».
   - Dans l'enregistreur, « maintenant » est monté au-dessus de la piste et ne recouvre plus la dernière case.

Vérifications au rendu :
- **Captures sans interface** : accueil à 1920 et 700 en clair et en sombre ; run en direct, Actions et Historique à 1920 en sombre ; « Mission terminée » à 1920 en clair ; run et Actions à 700 dans les deux thèmes.
- **Onglet dédié** : annonciateur à 700 sur une rangée ; aucun débordement horizontal à 700 sur les quatre écrans ; tabulation et `Échap` sur le toast.
- **Mouvement réduit** : variante où `matchMedia` répond vrai et où les règles `reduce` sont promues. Après la panne, la fin de run, la saisie du pré-vol et l'ouverture de « Mission terminée », il ne reste qu'un fondu de 200 ms.
- **Console** : aucune erreur.
