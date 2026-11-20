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

