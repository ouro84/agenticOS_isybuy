# Les fichiers produits d'un run

Sur la page d'un run, la section **Fichiers produits** reprend les mêmes lignes et les mêmes gestes que le panneau Documents d'un sujet : le nom d'un `.md`, `.txt` ou `.json` ouvre l'aperçu, les deux pictogrammes ouvrent l'application ou l'explorateur, un `.html` n'a pas de bouton « Ouvrir ». Il n'y a pas de colonne « run du … » : je suis déjà sur ce run. Le compteur dit combien de fichiers sont indisponibles. L'état de chaque fichier est revalidé à chaque affichage de la page, contre les dossiers que l'action déclare : un fichier supprimé, hors de ces dossiers, d'un type refusé ou d'une action retirée du registre reste listé, grisé, avec son motif, sans boutons. Le lien direct vers le fichier n'existe plus dans l'interface, et aucun chemin complet de fichier produit ne s'affiche : ni dans la liste, ni dans le compte rendu, dont l'affichage ne montre plus la section « Fichiers produits » que le run y ajoute (le fichier `report.md` du run la garde). Le détail du run garde d'autres chemins, comme le dossier de travail de l'action. Un lien symbolique ou une jonction qui mène à un partage réseau n'est jamais suivi : le fichier est refusé comme étant hors du dossier de l'action.

Un fichier `.log` ou `.svg` écrit par un run est refusé comme les autres types hors liste : il apparaît grisé, « type de fichier non pris en charge ». Le compte rendu du run peut, lui, en contenir.

## Un fichier écrit hors du dossier de travail

Un agent peut écrire ailleurs que dans le dossier de travail de son action (le support d'une réunion, par exemple). Le fournisseur le déclare par une [valeur de poste](../14-declarer-une-action/06-declarer-des-valeurs-de-poste.md) en tête d'un glob d'`outputs` : le dossier de cette valeur devient un dossier de plus que l'action déclare, et ses fichiers modifiés pendant le run entrent dans la section comme les autres, avec les mêmes gestes et les mêmes refus. Si le dossier n'existe pas (OneDrive pas encore synchronisé, valeur pas créée), l'action part quand même : le run n'a simplement aucun fichier de ce dossier. Les dossiers déclarés se lisent dans le registre configuré à la fin du run (même un run lancé avec une option `--registry` sur un autre fichier) : si ce registre est illisible à ce moment ou n'a plus l'action, le run se termine normalement mais sans fichier hors du dossier de travail. Si je change la valeur de poste après le run, les anciens fichiers ne sont plus sous un dossier déclaré : ils restent listés, grisés « hors des dossiers de l'action », sans boutons.

## Les fichiers des runs d'avant

Une suite (« Continuer », une reprise en chaîne) montre aussi les fichiers des runs dont elle descend, pas ceux des runs voisins ni de ses propres suites. La section se range alors en groupes : « Ce run » d'abord, puis un groupe par run d'origine, du plus proche au plus lointain, chacun avec le libellé de son action, sa date, son nombre de fichiers et un lien « Ouvrir ce run ». Les gestes d'une ligne héritée agissent sur le run d'origine. Un fichier écrit par plusieurs runs de la lignée n'apparaît qu'une fois, sous le run le plus proche : si ma copie est grisée alors que celle d'un ancêtre est intacte, c'est la ligne grisée que je vois. L'affichage s'arrête à 10 groupes et à 50 fichiers hérités. Sans ancêtre, la section garde son aspect habituel, sans en-tête de groupe. Elle est aussi dans « À décider », sous le résumé d'un brouillon, d'une révision ou d'une recette.

## Deux runs en même temps, et les runs déjà finis

Les fichiers d'un run sont ceux qui ont été modifiés pendant sa durée. Deux runs vraiment simultanés sur un même dossier se partagent donc leurs fichiers : chacun peut montrer ceux de l'autre. C'est une limite connue.

Un run fini avant que l'action ne déclare ce dossier n'a pas de fichier listé. `izy-os pieces rattraper <id>` les relève après coup, dans la fenêtre du run (de son début à sa fin, 2 secondes de marge) et sur le registre d'aujourd'hui. Il refuse un run qui a déjà des fichiers, un run pas fini ou dont l'action a quitté le registre, et n'écrit rien s'il ne trouve rien. Rien ne se rattrape tout seul.

---
[Sommaire](../../guide-utilisateur.md)
