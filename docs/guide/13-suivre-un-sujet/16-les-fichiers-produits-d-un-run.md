# Les fichiers produits d'un run

Sur la page d'un run, la section **Fichiers produits** reprend les mêmes lignes et les mêmes gestes que le panneau Documents d'un sujet : le nom d'un `.md`, `.txt` ou `.json` ouvre l'aperçu, les deux pictogrammes ouvrent l'application ou l'explorateur, un `.html` n'a pas de bouton « Ouvrir ». Il n'y a pas de colonne « run du … » : je suis déjà sur ce run. Le compteur dit combien de fichiers sont indisponibles. L'état de chaque fichier est revalidé à chaque affichage de la page, contre les dossiers que l'action déclare : un fichier supprimé, hors de ces dossiers, d'un type refusé ou d'une action retirée du registre reste listé, grisé, avec son motif, sans boutons. Le lien direct vers le fichier n'existe plus dans l'interface, et aucun chemin complet de fichier produit ne s'affiche : ni dans la liste, ni dans le compte rendu, dont l'affichage ne montre plus la section « Fichiers produits » que le run y ajoute (le fichier `report.md` du run la garde). Le détail du run garde d'autres chemins, comme le dossier de travail de l'action. Un lien symbolique ou une jonction qui mène à un partage réseau n'est jamais suivi : le fichier est refusé comme étant hors du dossier de l'action.

Un fichier `.log` ou `.svg` écrit par un run est refusé comme les autres types hors liste : il apparaît grisé, « type de fichier non pris en charge ». Le compte rendu du run peut, lui, en contenir.

---
[Sommaire](../../guide-utilisateur.md)
