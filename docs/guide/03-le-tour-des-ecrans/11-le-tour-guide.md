# Le tour guidé

Au premier passage sur l'Accueil, iZy propose une visite dans sa bulle (#226) : « Première visite ? Je vous fais faire le tour du QG : neuf arrêts, deux minutes. » Trois boutons :

- **Visiter** lance le tour ;
- **Plus tard** retire la proposition jusqu'au prochain chargement du dashboard (nouvel onglet, rechargement). Au troisième « Plus tard », iZy ne la refait plus ;
- **Non merci** la retire pour de bon.

Quand la proposition ne reviendra plus (refus, troisième « Plus tard », tour fini ou passé), la bulle dit où retrouver le tour, jusqu'au prochain clic ou pendant 18 secondes.

## Les neuf arrêts

Le tour assombrit la page et détoure l'élément dont il parle, avec quatre crochets d'angle. Une carte à côté porte une phrase d'iZy, puis le geste en clair, le compteur (« 3 / 9 ») et une jauge d'une case par arrêt. Il change lui-même d'écran quand l'arrêt l'exige, puis revient à l'Accueil :

1. Bienvenue, la boucle en une phrase (carte centrée) ;
2. les quatre onglets de la barre haute ;
3. Accueil, « Ce qui bloque » ;
4. Accueil, « À relire » ;
5. Accueil, « Agenda » et « Ensuite » ;
6. Lancer, le panneau des actions (fiche, lancement, planification) ;
7. Runs, les filtres rapides et « À décider » ;
8. Sujets ;
9. `Ctrl K` et le menu d'iZy, où se rejoue le tour.

Un élément absent sur ce poste (pas d'agenda chez le fournisseur, aucun sujet) ne fait pas sauter l'arrêt : au bout d'une seconde et demie, la carte se centre et dit ce qui apparaîtra là. Si l'élément arrive plus tard (écran lent), le détourage le rejoint. Qualité n'y est pas : elle n'a de sens qu'après quelques jours de runs.

## Au clavier et à la souris

« Suivant » ou `→` avance, « Précédent » ou `←` recule ; `Entrée` avance quand le focus est sur la carte (il y va à chaque arrêt). « Passer le tour », `Échap` ou le retour arrière du navigateur le quittent : c'est noté comme vu, et il n'est plus proposé. Une touche tenue enfoncée n'avance que d'un arrêt. Pendant le tour, la page ne réagit ni aux clics ni au clavier, et `Ctrl K` attend la fin ; la molette fait toujours défiler la page, et le détourage suit. Sous 820 px de large, la carte se colle en bas de l'écran.

## Le rejouer

À tout moment, qu'il ait été vu, passé ou refusé :

- dans la palette (`Ctrl K`), « Tour guidé » (à chercher aussi par « visite » ou « aide ») ;
- dans le menu d'iZy (clic sur iZy dans la barre haute), « Refaire le tour ».

## Où c'est gardé

Dans le navigateur, comme les préférences : la clé `izy-os:tour:v1` de `localStorage` (statut et nombre de « Plus tard »). Aucune route ni aucun fichier côté serveur. Un autre navigateur, ou un nettoyage des données du site, propose donc le tour une fois de plus.

---
[Sommaire](../../guide-utilisateur.md)
