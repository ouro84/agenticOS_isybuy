# Aujourd'hui (`/`)

L'écran d'arrivée (issue #48, ADR-0055). Il répond à une question, le matin : qu'est-ce qui m'attend aujourd'hui ? Trois bandes, de la plus urgente à la moins urgente, types mêlés.

**En tête**, iZy en grand avec sa bulle (un clic passe à la réplique suivante ; les répliques sont celles de `persona.yaml`), le titre « Aujourd'hui » avec la date et l'heure. Le run en cours se suit depuis le Dashboard ou l'onglet « Run en direct ».

**Ce qui bloque.** Ce qui m'arrête, dans cet ordre :

1. les erreurs de santé du poste (celles de l'encadré des problèmes : login, connecteurs, run orphelin…), avec la commande de réparation quand il y en a une ;
2. les lectures en échec : agenda, attentes ou to-do dont le dernier run a échoué (la liste affichée est donc ancienne), avec l'heure de la dernière lecture valide et un lien vers le CR ;
3. les questions et propositions d'« À décider », la plus ancienne d'abord, avec un lien vers l'élément.

La bande montre 5 lignes au plus. La santé et les lectures ne sont jamais coupées ; les questions et propositions complètent, et le reste se lit sur la ligne « +N autres questions ou propositions », qui ouvre « Décider ». Le compteur donne le total. Sans rien : « Rien ne bloque. »

**Aujourd'hui.** La route du jour : une étape par réunion, avec l'heure de début et de fin, la durée, « en cours » ou « passée », « Rejoindre » quand la réunion a un lien (nouvel onglet), et un trait « maintenant » à l'heure qu'il est. Il n'y a pas de compte à rebours. Au bout de la ligne, le support de la réunion, quand le fournisseur dit quelle action la prépare :

- **Ouvrir le support** : la préparation est prête ; le bouton ouvre le premier `.pptx` produit (sinon le premier fichier) dans l'application associée. Dessous, l'heure à laquelle il a été prêt (« après le début » s'il est arrivé en retard) et un lien vers l'élément d'« À décider » tant que le brouillon n'est pas relu ;
- **Préparation en cours** : le run tourne, le lien l'ouvre ;
- **Préparation à décider** : le run attend une réponse ou une validation, le lien ouvre « Décider » ;
- **Préparation échouée** : le lien ouvre le CR, et « Préparer de nouveau » relance ;
- **Préparer** : rien n'a encore été préparé pour ce jour. Le bouton ouvre une confirmation sur place (action, date, modèle) ; « Lancer la préparation » lance l'action avec la date de la réunion, comme le formulaire de lancement.

Le support est le dernier run de l'action de préparation dont l'échéance est le jour de la réunion (clé `echeance` du manifeste, ADR-0054). Sous la route, « Aussi pour aujourd'hui » liste les brouillons d'échéance du jour qu'aucune réunion ne porte. En tête de bande, l'état de la lecture : « Agenda lu à 08:02 », « Lecture en cours… », ou, en orange, « Lecture échouée à 08:02 · agenda lu hier à 17:00 » ; « Rafraîchir » relance une lecture. Sans action qui fournit l'agenda, la bande dit « Aucune source d'agenda déclarée » et le reste de la page marche sans.

**Ensuite.** Ce qui peut attendre :

- **À décider** : le reste de la file (révisions, recettes, pièces à trier, brouillons sans échéance ou pour plus tard), avec un lien vers chaque élément ;
- **Attendu ailleurs** : les endroits où quelqu'un attend ma réponse hors d'iZy OS (pour AgentPO : les commentaires Jira qui me mentionnent sans réponse de ma part depuis, sur un ticket qui n'est pas dans un statut de catégorie Terminé ; « Connu, non traité » en est un), le plus ancien d'abord, avec la source, l'auteur et un extrait. Un clic ouvre l'élément dans un nouvel onglet ; iZy OS n'y fait aucun geste et ne garde aucune marque ;
- le **prochain jour** lu par l'agenda, replié (« Demain, ven. 4 déc. · 3 réunions · 1 support prêt ») ; « Ouvrir » déplie ses réunions.

**Quand l'agenda et les attentes se relisent.** Comme la to-do : au démarrage du serveur si la dernière lecture a plus de 30 minutes (en dehors des créneaux planifiés proches), par « Rafraîchir » (en tête de la bande du jour pour l'agenda, à côté de « Attendu ailleurs » pour les attentes, avec l'heure de la dernière lecture), et une fois quand l'écran s'ouvre, onglet visible, sur une lecture d'un jour précédent. Il n'y a pas de lecture périodique. Une lecture réussie est silencieuse : ni boîte des CR, ni toast, ni « À décider ». Une lecture échouée entre dans la boîte des CR comme tout run, et dans « Ce qui bloque ».

**Ce qui n'est pas ici.** La to-do Notion reste sur le Dashboard et sur `/sujets`. Rien n'est envoyé depuis cet écran : il lit, ouvre un fichier ou un lien, et lance une préparation par le chemin habituel.

Sous 1180 px, les bandes passent en une colonne ; sous 820 px, le support passe sous le titre de la réunion.

---
[Sommaire](../../guide-utilisateur.md)
