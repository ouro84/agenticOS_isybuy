# 6.10 To-do Notion

- R36. **Source.** Une action dont le manifeste porte `fournit: todo` alimente la to-do ; sans elle, aucun écran to-do n'apparaît et aucune route ne répond d'erreur pour ce motif.
- R37. **Lecture seule.** La lecture ne prend que les lignes de la roadmap Notion dont l'utilisateur est Owner, par les seuls outils de lecture nommés dans `allowedTools`, et ne modifie aucune page Notion.
- R38. **Lignes gardées.** La lecture écarte les lignes dont le statut appartient au groupe terminé (Done, Annulé, Doublon) et garde 100 lignes au plus ; une liste tronquée le dit à l'écran.
- R39. **Cache.** La dernière lecture OK ou PARTIEL de l'action est gardée dans `todo.json` du dossier de son run, écrit par le worker seul ; l'écran affiche l'heure de cette lecture.
- R40. **Revalidation.** Le serveur revalide `todo.json` à chaque lecture (titre de 120 caractères au plus, URL http ou https sans identifiants, horizon dans la liste fermée sinon vide, clé Jira au motif d'ADR-0029 sinon vide) et n'affiche que les items valides.
- R41. **Démarrage.** Au démarrage du serveur, une lecture part seulement si le cache a plus de 30 minutes ou n'existe pas, et si aucun run de l'action n'est en cours.
- R42. **Créneaux.** Si une tâche planifiée des `taskFolders` tourne ou part dans les 15 minutes, la lecture de démarrage est reportée une fois, à la fin de ce créneau ; le report est perdu au redémarrage du serveur.
- R43. **Rafraîchir.** Le bouton « Rafraîchir » et la palette lancent une lecture à tout moment ; une lecture déjà en cours n'en crée pas une seconde.
- R44. **Échec visible.** Après une lecture en PANNE, TIMEOUT ou ARRETE, ou dont le verdict ne porte aucun bloc exploitable, l'écran garde la liste précédente et renvoie au CR du run. `/sujets` le dit par le relevé « Lecture échouée / HH:MM / liste de HH:MM gardée · voir le CR », l'accueil par « Dernière lecture échouée à HH:MM · liste de HH:MM · voir le CR ».
- R45. **Ancienneté.** Au-delà de 30 minutes depuis la dernière lecture valide, l'écran date la lecture par l'âge (`/sujets` : « Dernière lecture / il y a N min / lue à HH:MM » ; accueil : « Lu il y a N min ») et met « Rafraîchir » en avant. Une lecture en cours s'affiche « Lecture en cours depuis HH:MM » sur `/sujets` et « Lecture en cours lancée à HH:MM » à l'accueil, avec un lien vers le run ; la liste gardée reste affichée.
- R46. **Suivre.** « Suivre » crée le sujet local d'un clic par `agenticos sujet new` (titre, URL Notion, clé Jira), à partir du cache courant seulement ; le serveur ignore toute valeur venue du corps de la requête.
- R47. **Parcours du suivi.** Un seul parcours au registre est choisi d'office ; plusieurs parcours donnent un petit menu ; aucun parcours refuse le suivi.
- R48. **Déjà suivi.** Un item dont la page Notion est déjà celle du champ `notion` d'un sujet mène à ce sujet au lieu d'en créer un ; la comparaison porte sur l'identifiant de page.
- R49. **Titre en double.** Quand le slug du titre est pris, le serveur essaie les suffixes `-2` à `-9` ; au-delà, il refuse avec le code 409.
- R50. **Affichage des sujets.** `/sujets` affiche en tête la section « À faire dans Notion », groupée Now, Next, Later, puis « Sans horizon ».
- R51. **Affichage de l'accueil.** L'accueil affiche, sous l'annonciateur, une bande pleine largeur de la to-do (variante B : nombre de lignes, trois lignes Now, état de la lecture, « Rafraîchir »), puis la bande « Sujets récents » : les sujets suivis (actifs) qui ont un run rattaché, triés par dernier run, quatre au plus (trois à 375 px). L'« Ensuite » d'une tuile suit la règle de la page du sujet ; « à la fin de ce run » seulement quand le run en cours est une étape du parcours.
- R52. **Palette.** `Ctrl+K` propose « Rafraîchir la to-do Notion » (elle ouvre le run de la lecture ; l'action de lecture n'est pas répétée dans « Lancer ») et, pour chaque ligne non suivie, « Suivre : <titre> », huit lignes au plus ; « Suivre » ouvre la page du sujet créé. Avec plusieurs parcours, la palette demande lequel ; Échap ou Retour arrière revient à la liste.
- R53. **Navigation.** La barre de navigation du haut compte une entrée « Sujets ».
- R54. **Mise à jour.** La to-do se rafraîchit à l'écran à la fin d'un run de l'action, par les événements `run` existants du flux SSE ; aucun événement nouveau n'est ajouté.
- R55. **Pas de bruit de routine.** Une lecture OK ou PARTIEL de la to-do n'entre pas dans la boîte CR et ne déclenche pas de toast ; une lecture en échec y entre et déclenche son toast comme tout run hors OK (R25).

---
[Sommaire](../PRD.md)
