# Le panneau Documents

Sous la frise, le panneau **Documents** liste ce que les runs rattachés au sujet ont produit, et les liens que j'ai déclarés dans `sujet.yaml`. Les fichiers sont rangés par étape, dans l'ordre de la frise ; chaque groupe porte le nom et l'état de son étape. Une étape sans fichier n'apparaît pas : la frise la montre déjà. Viennent ensuite le groupe **Hors parcours** (les fichiers d'un run dont l'action n'est portée par aucune étape du parcours) et, en fin de panneau, les **liens** de `sujet.yaml`, marqués « déclarés dans sujet.yaml ».

Sur chaque fichier, je vois son nom, la mention « run », son dossier relatif à celui de l'action (par exemple `journal\sorties\product-spec\`, ou `.\` à la racine) et le run qui l'a écrit en dernier, avec sa pastille de statut et sa date. Un clic sur la date ouvre ce run. Le chemin complet ne s'affiche jamais.

Un même fichier écrit par plusieurs runs ne prend qu'une ligne, celle de la dernière version. Les autres se replient sous « 3 versions », avec l'avertissement : « Le disque ne garde que la dernière : les versions précédentes ont été écrasées, seul leur run reste lisible. » Je relis donc une ancienne version dans le run qui l'a produite ; je ne peux pas l'ouvrir. Un fichier se reconnaît à son chemin, sans tenir compte des majuscules, comme Windows le fait.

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
- « Refinement, Recette : ces actions ne déclarent aucun fichier produit. » : leur manifeste AgentPO ne déclare pas de `outputs`. C'est là que je complète la liste ; iZy OS ne modifie pas les manifestes.
- « N chemins de fichiers produits ignorés » : une entrée invalide du run (chemin relatif, trop long, avec un caractère de contrôle) est écartée. Le message ne cite aucun chemin.

Le panneau ne voit que ce que le run a relevé pendant son exécution : un fichier écrit à la main hors d'un run n'y figure pas. Un fichier OneDrive « en ligne seulement » est téléchargé par l'application qui l'ouvre, et par l'aperçu. Sans fichier produit ni lien, le panneau dit : « Aucun document pour l'instant. »

---
[Sommaire](../../guide-utilisateur.md)
