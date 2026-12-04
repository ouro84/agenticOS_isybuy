# 6.8 Expérience

L'interface est un produit en soi : un outil terne est un outil abandonné. La direction visuelle se fixe avec impeccable avant M4.

- R26. **Boîte CR** : file des CR non lus, triée `A_VALIDER`, puis échecs, puis OK, avec compteur. Un état « inbox zero » visible et gratifiant quand tout est lu.
- R27. **Palette `Ctrl+K`** : lancer n'importe quelle action, ouvrir n'importe quel CR, en quelques frappes.
- R28. **Run en direct** : étapes et outils appelés défilent pendant le run (SSE).
- R29. **Fin de run marquée** : animation, son discret désactivable, toast.
- R30. **iZy** : entité animée qui reflète l'état du système (repos, run en cours, panne, CR à valider, inbox zero) et commente les événements dans une bulle de texte.
  - Répliques scriptées par événement dans `persona.yaml`, avec variables (action, durée, nombre d'éléments) et tirage aléatoire (ADR-0008).
  - Ton Jarvis par défaut (majordome compétent, flegme, légère ironie) ; une veine GLaDOS perce sur les pannes et sur les CR non lus depuis longtemps.
  - Pas de voix.
- R81. **Tenue de saison.** En décembre (du 1er au 31, heure locale du navigateur), iZy porte un bonnet à la place de son antenne, une guirlande sous la barre haute, une neige brève à l'inbox zero et des répliques de saison (banque `noel` de `persona.yaml`, cinq événements). Une seule préférence du navigateur, « Tenue de Noël », active par défaut, la coupe ; elle est réglable dans le menu d'iZy et dans la palette, visibles en décembre seulement. Jamais de réplique de fête sur une panne, quand iZy est hors ligne ou quand un statut autre que OK est en jeu. La neige ne tombe pas en mouvement réduit.
- R141. **Avatar d'iZy.** iZy prend l'une de cinq apparences : Robot (défaut), Renard, Ours, Claude, Axolotl (ADR-0049). Chaque avatar montre les six états à la forme (yeux, membres, pose), garde les pastilles communes, l'onde de fin de run OK et les confettis d'inbox zero, et porte le bonnet en décembre. Le choix est une préférence du navigateur (`avatar`, robot quand la valeur manque ou est inconnue), réglable dans le menu d'iZy (vignettes en tête) et dans la palette (une commande par avatar). Aucune route ni aucun fichier côté serveur ; les répliques ne changent pas.
- R31. Recherche plein texte et filtres (action, statut, période) sur l'historique.

---
[Sommaire](../PRD.md)
