# Marquer une étape

Une marque déclare à la main qu'une étape est faite hors d'iZy OS, ou qu'elle ne sert à rien. Toute étape se marque, jalon ou étape à action.

- **« Marquer fait »** donne l'état « fait » ; **« Sans objet »** donne « sans objet » ; **« Annuler la marque »** la retire (l'état revient au run, ou à « à faire »). Une étape en cours ne se marque pas (refus `running`) : la marque cacherait l'issue du run.
- **Marque contre run.** La marque et le dernier run se comparent par leur date de création : le plus récent l'emporte. Un run lancé après la marque dit l'état réel (cycles, travail repris). La marque reste visible, pour pouvoir l'annuler. Marquer à nouveau pose une nouvelle date.
- Un jalon proposé comme étape suivante offre « Marquer fait » et « Sans objet » à la place d'un lancement.
- Les marques s'écrivent dans `sujets\<id>\etapes.json`, par la commande `agenticos sujet marquer` seule ; le serveur n'écrit rien dans `sujets\`. Je ne modifie pas ce fichier à la main. Une marque d'une étape qui sort du parcours est ignorée avec un avertissement, sans être retirée du fichier : elle revient avec l'étape.
- Un sujet clos refuse le marquage.

---
[Sommaire](../../guide-utilisateur.md)
