# Le suivi post-livraison

Quand une fonctionnalité d'un sujet part en production, je veux savoir si elle prend : combien de sessions et d'utilisateurs touchent l'écran, quelle part de l'application il représente, quels gestes on y fait, comparés aux semaines d'avant. iZy OS le relève **chaque semaine pendant 12 semaines**, puis rend un bilan.

La mesure vient du fournisseur (AgentPO : action `suivi-livraison`, mode « suivi » de `product-usage`). Elle lit Datadog Product Analytics par le connecteur, calcule par script et rend des chiffres agrégés, jamais par utilisateur. iZy OS ne sait rien de Datadog : il range les relevés et les affiche. Sans action `fournit: releves` au registre, il n'y a ni encart ni écran (ADR-0057).

**Comment un suivi s'ouvre.** La sonde Jira repère une fixVersion passée en production (`released`) dans les 14 derniers jours et lance le suivi sur cette version. L'agent cherche les sujets actifs dont un ticket porte la version, lit leur spec et leur maquette pour en tirer **les pages et les gestes à suivre**, mesure les **8 semaines de référence** avant la MEP et ouvre un suivi par sujet. Chaque livraison a son suivi : un sujet livré en deux fois en porte deux. Les pages et les gestes sont figés au premier relevé : les 12 semaines mesurent la même chose.

Si la spec ne dit pas quel écran est touché, le relevé finit **À répondre** : la fiche montre « Périmètre à donner » et le bouton **Répondre** mène au run, où je donne les pages. Le relevé suivant ouvre le suivi.

**Chaque semaine.** L'action se planifie depuis sa fiche (Lancer, `suivi-livraison`), le jeudi à 10:00. Elle relève les semaines closes (du lundi au dimanche) qui manquent, rattrapage compris si le poste était éteint. La semaine qui contient la MEP ne compte ni avant ni après. Un relevé ordinaire n'entre pas dans « À décider » et ne déclenche aucune alerte : la courbe suffit.

**Dans la liste et sur la fiche du sujet.** Dès qu'un suivi existe, la pastille « Suivi · −39 % » (l'écart des sessions de la dernière semaine à la référence, flèche de tendance comprise) s'affiche sur la ligne du sujet dans la liste et dans le bandeau de sa fiche ; elle ouvre l'écran du suivi. Sur la fiche, un encart « Suivi post-livraison » se place sous le parcours : une ligne par livraison (version, date de MEP, semaine N sur 12, ou « clos » avec le verdict), la phrase du dernier relevé, les sessions de la dernière semaine et leur écart à la référence, une mini-courbe, et **Voir le suivi**.

**L'écran du suivi (`/sujets/<id>/suivi`).** Un sélecteur en tête choisit la livraison. Puis :

- le verdict de tendance (« Ça prend », « Comme avant », « Moins qu'avant », ou « Pas assez de recul » avant deux semaines), qui compare la moyenne des sessions depuis la MEP à celle de la référence, avec un seuil de 10 % ; la phrase du dernier relevé ; sessions, utilisateurs et part d'écran de la dernière semaine, avec leurs écarts à la référence et à la semaine d'avant ;
- la courbe des sessions et des utilisateurs, la référence en bande grise, la MEP en trait plein, les autres livraisons sur les mêmes pages en losange (« corrélation n'est pas causalité ») ;
- la part d'écran, en pour cent : l'axe garde assez de décimales pour que deux graduations ne se ressemblent jamais (« 0,01 % », « 0,02 % »… pour une page peu vue) ;
- **repliés**, à déplier d'un clic : « Qualité et diffusion » (vues avec erreur, avec frustration, temps de chargement, et le nombre de clients qui touchent la page, jamais leur liste), puis « Gestes semaine par semaine » (la carte de chaleur) ;
- chaque geste avant et après ; les gestes de la spec portent la marque « spec », les autres sont les 5 plus fréquents de la semaine ;
- **replié** aussi, « Périmètre suivi » : pages, gestes de la spec, source et relevés.

Une semaine se pointe à la souris, ou aux flèches gauche et droite quand un graphe a le focus : ses valeurs s'écrivent sous le graphe, et la case de la carte de chaleur s'allume. Chaque graphe a ses chiffres dans « Voir les chiffres ». Les écarts sont calculés par iZy OS depuis les chiffres rangés ; les chiffres eux-mêmes viennent du script du fournisseur.

**Clore et bilan.** Au relevé qui atteint la 12e semaine, l'agent rend un bilan : un verdict (succès, mitigé, échec, indéterminé) et un court texte, en tête de l'écran ; le run entre dans « Brouillons » d'« À décider ». Pour arrêter avant, **Clore le suivi** (en bas de l'écran, sous le périmètre replié et toujours visible, deux clics : « Confirmer la clôture ») enregistre la demande et lance un relevé qui rend le bilan tout de suite. Le sujet garde son statut ; un suivi clos ne reçoit plus rien.

**Où vivent les relevés.** Dans `<sujets>/<id>/suivi.json`, écrit par le worker en fin de relevé et par `agenticos sujet suivi clore <sujet> <version>`, jamais par le serveur. Les runs sont purgés à 90 jours ; les relevés restent. Le fichier est relu et revérifié à chaque affichage : une entrée fautive est écartée avec un avertissement.

Un relevé d'ouverture en panne (Datadog injoignable, par exemple) ne repart pas tout seul : la clé `livraison:<id>` est prise pour 90 jours. On le relance depuis la fiche de l'action, avec le paramètre `version`.

La page d'un run de suivi dit, sous le compte rendu, ce qui est entré : suivis ouverts, semaines enregistrées, bilans, entrées écartées et pourquoi.
