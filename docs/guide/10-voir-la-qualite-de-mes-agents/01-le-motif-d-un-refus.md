# Le motif d'un refus

Quand je refuse les propositions d'un agent (page d'un run ou file « Décider »), un premier clic sur « Tout refuser » arme le refus et ouvre, sous les propositions :

- cinq puces, une seule active à la fois (un second clic la retire) : **Inexact**, **Incomplet**, **Mauvaise cible**, **Déjà fait**, **Pas maintenant** ;
- une **Précision**, texte libre de 2 000 caractères au plus : « ce qu'il fallait faire autrement ».

Les deux sont facultatifs : refuser sans motif reste possible. Le bouton devient « Confirmer le refus » ; un second clic envoie. Le motif et le texte sont gardés avec la mesure, comptés par action dans l'écran Qualité et cités dans le dépli. Dans la file « Décider », un refus **en lot** ne propose pas de motif : il compte « sans motif ». Le texte de la précision d'une autorisation partielle ou de la note d'une réponse est aussi gardé, comme précision du « retouché ».

Le motif et la précision d'un refus ne partent vers aucun agent ni fournisseur par la ligne de commande : ils restent dans `marks.json`, servent à la mesure, et une action qui déclare `corrections` les lit dans un fichier au run suivant (ADR-0046).

---
[Sommaire](../../guide-utilisateur.md)
