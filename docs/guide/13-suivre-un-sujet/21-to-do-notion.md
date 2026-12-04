# To-do Notion

Ma to-do vient de la roadmap Notion « Roadmap Produit 2026 ». Je n'y vois que les lignes dont je suis Owner. Les lignes au statut Done, Annulé ou Doublon sont exclues. La to-do est en tête de `/sujets` et en bande sur l'accueil. Elle ne fait que lire Notion : elle ne modifie rien dans Notion.

**Ce que montre `/sujets`.** Un bandeau en haut de la section est un relevé en trois lignes (légende, valeur, détail), avec « Rafraîchir » à droite :

- « Dernière lecture / HH:MM / il y a N min » : l'heure de la dernière lecture réussie. Au-delà de 30 minutes, la valeur devient « il y a N min », le détail dit « lue à HH:MM » et le bouton « Rafraîchir » est mis en avant.
- « Lecture en cours depuis / HH:MM / liste de HH:MM gardée · voir le run » : une lecture tourne. La liste reste affichée, et « Rafraîchir » est grisé avec sa raison (« Une lecture tourne déjà. »).
- « Lecture échouée / HH:MM / liste de HH:MM gardée · voir le CR » : la dernière lecture a échoué (PANNE, TIMEOUT, ARRETE, ou verdict sans bloc exploitable). La liste de la dernière lecture réussie reste affichée, et le lien mène au compte rendu du run en échec. Un échec de « Rafraîchir » lui-même (le run ne part pas) s'écrit dans un encadré d'avertissement sous le bandeau.
- « Dernière lecture / HH:MM / N lignes, liste tronquée » : la roadmap compte plus de 100 lignes. Seules les 100 premières sont gardées. Pour tout voir, je resserre ma vue dans Notion.

Deux états n'ont pas de liste. Avant toute lecture, « La to-do Notion n'a pas encore été lue » explique ce que fait « Rafraîchir » (le relevé dit « Dernière lecture / — / jamais lue »). Quand la lecture est bonne mais ne contient aucune ligne à mon nom, « Rien à faire dans Notion » donne l'heure de la lecture.

Les lignes sont rangées en trois couloirs : Now, Next, Later. Les lignes sans horizon sont dans un dernier couloir, « Sans horizon ». Later et Sans horizon se replient après deux lignes : « Voir les N autres » déplie le reste, « Replier » le remet. Chaque ligne donne son titre, son statut, un lien vers la page Notion et, s'il y en a une, la clé Jira (un lien vers le ticket quand son adresse est sûre).

**Suivre une ligne.** Un clic sur « Suivre » crée le sujet local de la ligne. Le titre, le lien Notion et la clé Jira sont repris. S'il n'y a qu'un parcours, il est choisi tout seul ; sinon un petit menu me demande lequel (flèches, Début, Fin, Échap pour fermer). Une fois le sujet créé, la ligne porte le badge « suivi · ouvrir » et le focus s'y pose. Une ligne déjà suivie n'est pas recréée : elle mène à son sujet. Si deux lignes ont le même titre, le second sujet prend le suffixe `-2` dans son identifiant (puis `-3`, jusqu'à `-9`). Si le registre ne déclare aucun parcours, « Suivre » est grisé et la section dit pourquoi.

**La bande de l'accueil.** Sous l'annonciateur, une bande pleine largeur montre le nombre de lignes, les trois premières lignes Now (« et N autres » mène à `/sujets`), l'état de la lecture et « Rafraîchir ». L'état se lit en une phrase : « Lu à HH:MM », « Lu il y a N min » (au-delà de 30 minutes), « Lecture en cours lancée à HH:MM · voir le run », « Dernière lecture échouée à HH:MM · liste de HH:MM · voir le CR », « N lignes, liste tronquée », « Jamais lue ». Sans ligne, la bande dit « Rien à faire dans Notion à HH:MM » ou « Jamais lue : Rafraîchir lance une première lecture de la roadmap ». Une seconde bande, « Sujets récents », liste les sujets suivis (actifs) sur lesquels il y a eu un run, du plus récent au plus ancien : quatre au plus, trois sur un écran de 375 px, « Tous les sujets » mène au reste. Pour chacun, elle montre « Ensuite » : l'étape principale que calcule le serveur pour la page du sujet (« en cours » quand une étape tourne, « parcours terminé », « fin du chemin » ou « sujet clos » sans étape suivante), et le compte rendu à relire.

**La palette.** `Ctrl+K` propose « Rafraîchir la to-do Notion » : elle lance la lecture, ou rejoint celle qui tourne, et ouvre son run. L'action de lecture elle-même n'apparaît pas dans le groupe « Lancer ». La palette propose aussi « Suivre : <titre> » pour chaque ligne qui n'est pas encore suivie, huit au plus ; taper un mot du titre suffit à la trouver, et « notion » ou « todo » montre les lignes par horizon. Choisir « Suivre » crée le sujet et ouvre sa page. Avec plusieurs parcours, la palette demande lequel ; Échap ou Retour arrière revient à la liste sans fermer la palette.

**Ce que la lecture ne fait pas dans la boîte CR.** Une lecture OK ou PARTIEL de la to-do n'entre pas dans la boîte CR et ne déclenche pas de toast : c'est une lecture de routine, la liste se lit sur `/sujets` et sur l'accueil. Une lecture en échec, elle, entre dans la boîte CR et déclenche son toast comme tout run hors OK.

**Quand elle se rafraîchit.** Il n'y a pas de lecture périodique. Au démarrage du serveur, une lecture part si la dernière lecture réussie a plus de 30 minutes, ou s'il n'y en a pas, et si aucun run de l'action ne tourne. Si une tâche planifiée des dossiers lus (`taskFolders` de la configuration, dont `\AgentPO\`), rattachée à une action par son nom, tourne ou part dans les 15 minutes, la lecture attend la fin de ce créneau, une seule fois. Ce report est perdu au redémarrage du serveur. Le bouton « Rafraîchir » et la palette restent toujours disponibles.

**Ce qu'il faut pour que ça marche.**

- AgentPO déclare l'action `notion-todo`, avec `fournit: todo`. Sans cette action au registre, ni la section de `/sujets` ni la bande de l'accueil n'apparaissent.
- Le connecteur Notion doit être connecté au login de Claude Code du poste : `claude auth login`, à taper dans un terminal Windows ouvert hors de l'application desktop Claude. Cette application a son propre login, que le serveur ne voit pas.
- Si le connecteur est coupé, la lecture échoue et l'encadré des problèmes côté serveur le signale aussi (source « Connecteurs »).

---
[Sommaire](../../guide-utilisateur.md)
