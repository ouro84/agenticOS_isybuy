# Le panneau Documents

En bas de la page d'un sujet, le panneau **Documents** a deux parties (#131) :

- **Déposés et liens**, en tête : les fichiers et les liens que j'ai ajoutés moi-même, puis la zone de dépôt et « Ajouter un lien » ([Pièces jointes](14-pieces-jointes.md#pièces-jointes)).
- **Produits par les actions** : ce que les runs rattachés au sujet ont produit, **un repli par action**, l'action la plus récente d'abord. Chaque repli est fermé à l'arrivée ; sa ligne dit le nom de l'action, le nombre de documents et la date du plus récent (« Refinement d'un ticket par le conseil produit · 17 documents · dernier le mar. 1 déc. »). Une action dont les runs n'ont relevé aucun fichier n'a pas de repli : une ligne en bas du panneau la nomme, avec son nombre de runs.

Dans un repli déplié, le dossier commun à tous les fichiers de l'action s'écrit une fois en tête, relatif au dossier de l'action (par exemple `journal › sorties › product-refinement-council › IDT-19696`). Si un seul run a écrit tous les fichiers, il s'écrit là aussi, avec sa pastille de statut et sa date. Puis chaque fichier, le plus récent d'abord : son nom, son type, le sous-dossier qui le distingue des autres s'il y en a un (`IDT-19697\`), et le run qui l'a écrit en dernier quand les fichiers viennent de plusieurs runs. Un clic sur la date ouvre ce run. Le chemin complet ne s'affiche jamais.

Un même fichier écrit par plusieurs runs ne prend qu'une ligne, celle de la dernière version. Les autres se replient sous « 2 versions », avec l'avertissement : « Le disque ne garde que la dernière : les versions précédentes ont été écrasées, seul leur run reste lisible. » Je relis donc une ancienne version dans le run qui l'a produite ; je ne peux pas l'ouvrir. Un fichier se reconnaît à son chemin, sans tenir compte des majuscules, comme Windows le fait.

Chaque ligne a deux gestes :

- **Le nom.** Pour un `.md`, `.txt` ou `.json`, il ouvre l'[aperçu](17-l-apercu-d-un-fichier.md#laperçu-dun-fichier) dans iZy OS. Pour les autres types, il ouvre le fichier dans l'application Windows par défaut.
- **Deux pictogrammes à droite**, chacun avec une infobulle et son nom complet : « Ouvrir dans l'application » (le fichier s'ouvre avec son application) et « Afficher dans l'explorateur » (l'explorateur s'ouvre à son dossier, le fichier sélectionné). Sur tactile, ils font 44 px. Un fichier `.html` produit par un agent ne s'ouvre pas depuis iZy OS (il pourrait charger une ressource distante) : il n'a pas de bouton « Ouvrir », son nom n'est pas cliquable et la sous-ligne dit « pas d'ouverture depuis iZy OS ». « Afficher dans l'explorateur » reste là : je l'ouvre moi-même par un double-clic.

Sous le nom, une sous-ligne donne le type du fichier en mots (« Markdown », « Classeur Excel », « Page HTML »).

Une note au-dessus du panneau confirme le geste : « Ouverture demandée : … » ou « Explorateur demandé : … ». Elle disparaît seule au bout de six secondes ; une erreur reste jusqu'au geste suivant. Rien ne limite les gestes : un clic répété ouvre plusieurs fenêtres.

Quand un fichier ne peut plus s'ouvrir, sa ligne reste, grisée, avec la raison courte écrite à côté du nom et une phrase qui explique ce qui s'est passé. Ses boutons sont retirés : il n'y a rien à tenter. Le lien vers le run reste actif. Les raisons :

- « absent du disque » : le fichier a été supprimé ou déplacé ; son nom est barré ;
- « fichier non retrouvé dans ce run » : le run ne le référence plus ; nom barré ;
- « action retirée du registre » : l'action n'existe plus dans le manifeste ; nom barré ;
- « ce n'est pas un fichier » : le chemin désigne un dossier ; nom barré ;
- « hors des dossiers de l'action » : le dossier de l'action a changé depuis le run, ou le fichier est un lien qui sort de ce dossier ;
- « type de fichier non pris en charge » : l'extension n'est pas dans la liste ci-dessous.

Les types qui s'ouvrent : `.md`, `.txt`, `.json`, `.yaml`, `.yml`, `.csv`, `.html`, `.pdf`, `.docx`, `.xlsx`, `.pptx`, `.png`, `.jpg`, `.jpeg`. Les formats à macros (`.docm`, `.xlsm`, `.pptm`), `.svg`, `.log`, `.htm`, `.hta`, `.lnk`, `.url`, les scripts et les exécutables restent refusés : leur ligne reste visible, grisée.

En bas du panneau, quelques lignes disent ce qui manque à la liste :

- « Documents des 200 runs les plus récents sur N » : au-delà de 200 runs rattachés, les plus anciens ne sont pas lus. Un fichier écrit seulement par l'un d'eux n'apparaît pas ; il reste dans la page de son run.
- « Liste tronquée » : au-delà de 300 fichiers, seuls les plus récents s'affichent.
- « Aucun fichier relevé pour Suivi post-livraison d'un sujet (Datadog) (2 runs) » : des runs de ces actions sont rattachés au sujet, mais n'ont relevé aucun fichier. Si une action devrait en produire, c'est son manifeste qui les déclare (`outputs`) ; iZy OS ne modifie pas les manifestes.
- « N chemins de fichiers produits ignorés » : une entrée invalide du run (chemin relatif, trop long, avec un caractère de contrôle) est écartée. Le message ne cite aucun chemin.

Le panneau ne voit que ce que le run a relevé pendant son exécution : un fichier écrit à la main hors d'un run n'y figure pas. Un fichier OneDrive « en ligne seulement » est téléchargé par l'application qui l'ouvre, et par l'aperçu. Sans fichier produit, la partie dit : « Aucun fichier produit pour l'instant. »

---
[Sommaire](../../guide-utilisateur.md)
