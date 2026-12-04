# 6.15 La boîte « À décider » (M8)

Ce qui attend un geste d'Arnaud tient dans une seule file, au lieu de rester dispersé dans la boîte des CR (ADR-0038, issue #41).

- R115. **File unique.** L'écran `/decider` (onglet « Décider », juste après Accueil) liste six types : questions d'un agent, propositions à autoriser, révisions à valider, recettes à faire, pièces à trier (R171), brouillons à relire (R162). Dans chaque groupe, le plus ancien d'abord (sauf « Brouillons », rangés par échéance, R178), avec le seuil d'oubli de `persona.yaml` ; le sujet rattaché en puce. La file est calculée par le serveur à la lecture (`GET /api/decide`), sans fichier d'état.
- R116. **Recette.** Une action qui déclare `fournit: recette` (ADR-0030) fait entrer ses runs finis OK ou PARTIEL dans la file. « Recette faite » et « Classer » posent une marque dans `marks.json`, annulable ; une étape du sujet marquée faite ou sans objet la fait sortir.
- R117. **Décider sur place.** L'élément s'ouvre avec les composants existants (questions, propositions avec diff « avant → après », résumé du CR) ; chaque geste appelle la route existante. Deux volets à partir de 820 px (J et K pour passer d'un élément à l'autre), liste unique dessous. Après un geste, une trace d'une ligne avec « Annuler » reste en tête.
- R118. **Lot.** Tout élément est cochable. « Autoriser », « Refuser » et « Classer » affichent combien d'éléments ils touchent ; les trois gestes passent par un récapitulatif (ce qui part, outils accordés pour « Autoriser », aperçus non ouverts) et un second clic. Les gestes partent un par un ; le résultat se lit ligne par ligne.
- R119. **Compteurs.** La barre haute gagne un compteur « à décider » (taille de la file) et un losange sur l'onglet ; « à relire » ne compte plus que les CR hors file. À l'accueil, le voyant « À décider » remplace « À valider », et « À relire » n'a plus qu'une ligne « n à décider → ». Sous 560 px, l'onglet « Run en direct » sort de la barre ; la palette garde « Run en direct ».

---
[Sommaire](../PRD.md)
