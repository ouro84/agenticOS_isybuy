# ADR-0038 — Boîte « À décider » : une file calculée à la lecture, le rôle `fournit: recette`, la marque `recette`

Statut : Acceptée · 27 novembre 2026 · Précisée par ADR-0052 (groupe « Brouillon » : `fournit: brouillon`, marque `brouillon`) · Précisée par ADR-0059 (l'écran devient le filtre « À décider » de Runs)

Issue #41 (M8), décisions D183 à D194 et D202 du grilling du 27 novembre 2026, D207 à D209 de la maquette validée, D216 à D219 tranchées sur le plan. Précise ADR-0001, ADR-0003, ADR-0005, ADR-0010, ADR-0015, ADR-0025, ADR-0030, ADR-0031, ADR-0032 et ADR-0036 sans les remplacer. Plan : `.paul/phases/09-decider/41-boite-a-decider-PLAN.md`.

## Contexte

Ce qui attend un geste d'Arnaud est aujourd'hui dispersé. Les questions d'un `A_REPONDRE` (ADR-0025) et les propositions d'un `A_VALIDER` (ADR-0015) restent dans la boîte CR, mêlées aux comptes rendus à relire. Les révisions à valider d'une chaîne cible (ADR-0031) y restent aussi, sous un drapeau (`targetPending`). Une recette préparée par un agent n'attend rien du tout : le run finit OK et sort de la boîte une fois lu, alors que la recette reste à faire. Pour décider, Arnaud ouvre chaque CR, un par un.

Les contraintes restent : coquille neutre (ADR-0001), fichiers = vérité (ADR-0003), un seul écrivain par fichier (ADR-0010), sortie d'agent = donnée non fiable (ADR-0015), rien en dur (ADR-0026). Les gestes existants (autoriser, refuser, classer, valider la révision, répondre) ont leurs routes et leurs contrôles ; la file ne doit pas en changer le comportement. `/api/inbox` reste tel quel : le panneau « À relire » et ses tests en dépendent.

## Décision

### La file et ses quatre types (D184, D187, D192)

- **Écran `/decider`**, onglet « Décider » juste après Accueil. Le voyant « À décider » de l'accueil et le compteur « à décider » de la barre y mènent. Le panneau « À relire » de l'accueil garde la lecture des CR (OK, partiels, échecs) et n'a plus qu'une ligne « n à décider → ».
- **Quatre types, dans cet ordre** : Questions, Propositions, Révisions à valider, Recettes. Dans chaque groupe, le plus ancien d'abord (`endedAt`, sinon `createdAt`), avec le seuil d'oubli de `persona.yaml` (`oubli_jours`). Le sujet rattaché (explicite ou déduit, ADR-0029) s'affiche en puce.
- **Calcul à la lecture** : `GET /api/decide`, par un module pur `src/server/decide.ts`, depuis l'index. Aucun fichier d'état, aucun cache écrit (ADR-0003). Les règles de la boîte sont reprises telles quelles : `awaitsAnswer`, `awaitsDecision` (exportées de `view.ts`, sans changement) et le drapeau `targetPending` d'`inboxFlagsOf`. `/api/inbox` ne change pas.
- **Compteurs** : « à décider » = taille de la file ; « à relire » = boîte CR moins les runs de la file, calculé par le dashboard à partir des deux réponses.

### Règles d'entrée et de sortie

Un run est dans la file au plus une fois. Le type se décide dans cet ordre, et la première règle qui s'applique l'emporte :

| Règle | Type | Geste reçu par |
|---|---|---|
| origine verrouillée par un envoi (`locked`), ou lecture to-do silencieuse (`quietTodo`) | hors file | — |
| `A_REPONDRE` avec une question exploitable non traitée, sans classement ni suite (ADR-0025) | question | le run |
| `A_VALIDER` avec propositions, sans décision ni suite (ADR-0015) | proposition | le run |
| dernier run d'une chaîne cible finie dont la racine n'a pas de marque (`targetPending`, ADR-0031) | révision | la **racine** de la chaîne |
| recette en attente (voir plus bas) | recette | le run |

Le geste d'une révision part sur la racine de la chaîne, comme sur la page du CR : la file sert l'id qui reçoit le geste (`decideOn`) à côté du run affiché. Une chaîne en échec n'offre que « Classer ».

On sort de la file par le geste de son type, et par lui seul : réponses envoyées ou « Classer sans répondre » ; « Autoriser et continuer » (une suite naît) ou « Refuser » ; « Valider la révision » ou « Classer » ; « Recette faite » ou « Classer ». Chaque geste annulable remet l'élément dans la file quand on l'annule.

### Le rôle `fournit: recette` (D183)

- **Liste fermée d'ADR-0030, complétée** : `fournit` accepte `todo`, `proposition-notion` et `recette`. Le code ne connaît aucun id d'action. Contrat du rôle : action claude ; aucune contrainte de paramètres (Arnaud lance la recette du catalogue, le serveur ne la lance jamais) ; une seule action du rôle au registre (règle générique « déjà fourni par »).
- **Lu dans l'instantané du run** (`meta.action.provides`), que `agenticos run` écrit déjà pour toute action, sans code nouveau. Le runner et le worker ne testent que `todo` : une action `fournit: recette` se lance, s'exécute et finit comme une action ordinaire.
- **Suite d'une recette (D217)** : une suite ne porte jamais `fournit` dans son instantané (`buildContinuation`). Son rôle se lit sur la racine de sa chaîne : une suite dont la racine porte `provides: 'recette'` et a le même `actionId` est une recette. `continue` ne change pas.
- Raison de l'instantané plutôt que du registre courant : déclarer le rôle sur une action existante ne fait pas entrer d'un coup toutes ses recettes passées ; seuls les runs lancés après la déclaration entrent dans la file. L'instantané est une donnée modifiable : il ne sert qu'à l'affichage, jamais à une ligne de commande (ADR-0015). Un `meta.json` réécrit pour porter le rôle ne fait qu'ajouter un élément à la file.
- La ligne `fournit: recette` de l'action `product-recette` d'AgentPO est proposée à Arnaud à part ; elle n'est jamais écrite sans son accord. Sans action du rôle, le groupe Recettes est vide, aucune route n'échoue.

### Recette en attente et marque `recette` (D191)

- **En attente** : run de rôle recette (instantané, ou racine de sa chaîne pour une suite), verdict `OK` ou `PARTIEL`, run AgenticOS (pas une entrée héritée), sans suite, aucune marque `recette` lisible, et aucune étape du parcours du sujet rattaché, dont l'action est celle du run, marquée `fait` ou `sans-objet` après sa création (D218 ; `at` postérieur à `createdAt`, même comparaison qu'ADR-0032 : un run créé après la marque, ou à la même date, l'emporte).
- **Lue, elle reste** : le travail de recette n'est pas fait parce que le CR est lu.
- **Continuée, elle sort (D217)**, comme tout run qui a une suite (ADR-0012). La suite entre à son tour si elle finit `OK` ou `PARTIEL` : la file montre toujours le dernier état de la recette.
- **Marque dans `marks.json`**, posée par le serveur seul, par `MarksStore` (ADR-0010), aucun nouvel écrivain : `recette: { doneAt }` pour « Recette faite », `recette: { classedAt }` pour « Classer » (D216), jamais `decision: { outcome: 'refused' }` : un classement de recette n'est pas un refus. Exactement une des deux clés, date ISO ; toute autre forme est ignorée à la lecture (la recette reste dans la file), et un `marks.json` illisible n'est jamais écrasé. Les autres champs du fichier sont gardés. `RunMarks` conserve déjà les champs inconnus : `src/runs/` ne change pas.
- **Routes** : `POST /api/runs/:id/recette` avec `{ outcome: 'done' | 'classed' }`, `DELETE /api/runs/:id/recette` pour annuler. Refus 409 si le run n'a pas le rôle recette (instantané, ou racine de sa chaîne pour une suite) ou n'est pas `OK` ou `PARTIEL`. « Recette faite » ne lance rien et n'écrit rien hors d'iZy OS.

### Le lot, sans route d'écriture nouvelle (D185, D190, D208)

- **Tout élément est cochable**, aperçu ouvert ou non. Trois gestes de lot, chacun affiche combien d'éléments il touche :
  - « Autoriser » : chaque proposition dont toutes les propositions accordables sont accordées (une suite par run, sans précision), chaque révision validable, chaque recette (marquée faite) ;
  - « Refuser » : les propositions ;
  - « Classer » : questions, révisions, recettes. Une proposition ne se classe pas : pour elle, classer est refuser (même marque, ADR-0025).
- **Aucune route nouvelle pour le lot** : le dashboard appelle les routes existantes, une fois par run, **en série**, jamais deux en vol, sans rien changer à ce qu'elles font : `POST /api/runs/:id/authorize` (porte `LaunchGate`, 429 au-delà de 4 lancements en vol, inchangée), `POST|DELETE /api/runs/:id/decision`, et la route de recette. Une réponse en erreur n'arrête pas le lot.
- **Garde-fou du récapitulatif** : le premier clic ouvre un récapitulatif (nombre de suites, outils accordés par serveur MCP, aperçus non ouverts, éléments hors de ce geste) ; il reste ouvert jusqu'à « Confirmer » ou Échap ; le second clic envoie. Chaque autorisation garde son empreinte (`expect`, ADR-0015), lue au moment du récapitulatif : des propositions réécrites entre-temps donnent 409 `proposals-changed` sur cette ligne seule, l'élément reste dans la file, décoché.
- **Résultat ligne par ligne** (Partie, Faite, Validée, Refusée, Classée, Erreur), puis rechargement de la file.

### L'élément déplié (D186, D189, D193, D194, D207, D209)

- **Questions** : réponse sur place, par le panneau de questions existant (même composant, mêmes routes `PUT /answers` et `POST /answer`). Le lot ne s'applique qu'à « Classer ».
- **Propositions : diff par lecture du texte.** L'aperçu (`apercu`, texte libre de l'agent) est mis en forme à l'affichage : lignes `champ : avant → après`, lignes « ajouter » ou `+`, « retirer » ou `−`, repérées ; le reste tel quel, en police mono ; le texte brut de l'agent reste à un clic. Rien n'est écrit ni déduit : c'est une lecture. Des champs avant/après structurés dans le bloc `propositions` changeraient `prompts/_statut.md`, donc la consigne de tous les runs : reportés à une issue après la fin de l'observation de M5 (30 novembre 2026).
- **Emplacement du motif de refus** : le premier clic sur « Refuser » ouvre une zone vide en #41, qui n'envoie aucun champ de plus. #42 y placera ses puces (`RefusalReasons.tsx`) et ajoutera les champs facultatifs `motif` et `texte` au corps de `POST /api/runs/:id/decision` (D196, ADR-0039).
- **Révision et recette (D219)** : résumé du CR, lien vers le run, « Ouvrir la fiche » pour une recette (fichier produit, ADR-0033), deux gestes. Rien n'est extrait du CR par l'OS (ADR-0001) : ni lieu de test, ni vérifications, ni comparaison de versions.
- **Disposition** : à partir de 820 px, deux volets (liste, élément ouvert), J et K au clavier, l'élément suivant s'ouvre après une décision ; en dessous, liste unique, un seul élément déplié. Un élément décidé se replie et s'efface en 200 ms, les autres remontent ; instantané en mouvement réduit. Une trace d'une ligne reste en tête avec « Annuler » quand le geste s'annule.
- **Lien profond** `/decider?run=<id>` : le lien « Décider » du panneau Notion d'un sujet (ADR-0037) et les lignes de décision de l'accueil y mènent, élément déplié. Un run qui n'attend plus de décision donne une trace et le lien vers son CR.
- **Squelette** : gabarit `DecideSkeletons` aux vraies classes de l'écran (ADR-0036).

## Conséquences

- Le serveur gagne une lecture (`GET /api/decide`) et une marque (`recette`) ; aucun écrivain nouveau, aucun fichier nouveau. `run`, `continue`, le worker, le runner, les permissions, `prompts/_statut.md`, `meta.json` et `/api/inbox` ne changent pas ; `test/fixtures/m5/` non plus.
- La boîte CR et la file se recouvrent : un run de la file reste dans `/api/inbox` selon ses règles. Le recouvrement est retiré à l'affichage (« à relire » = boîte moins file), pas dans l'API.
- Un lot n'est pas atomique : chaque ligne réussit ou échoue seule, et un lot interrompu (onglet fermé) laisse les lignes déjà parties. Le lot est tenu par le fournisseur de données du dashboard, pas par l'écran : changer d'écran ne l'arrête pas.
- Autoriser en lot accorde des outils sans que chaque aperçu ait été lu : le récapitulatif le dit (aperçus non ouverts) et le second clic est exigé. L'accord porte toujours sur l'outil, pas sur la cible (ADR-0015).
- Le diff par lecture se trompe sur un aperçu qui n'a pas ces formes : il le montre alors tel quel. Le texte brut reste accessible.
- Une seule action `fournit: recette` (règle générique acceptée) : à rediscuter quand AgentQA en déclarera une.
- Rejouer une recette crée un second élément ; Arnaud classe l'ancien.
- La file dépend de l'index des sujets pour la sortie par étape marquée faite : sans index de sujets, seule la marque `recette` sort une recette.
- #42 lit la marque `recette` (`doneAt` = tel quel, `classedAt` non compté dans les taux, D216) et ajoute sa propre marque, après la fusion de #41.
- Preuve réelle après livraison (D202) : un run Haiku de proposition, décidé depuis `/decider` ; l'écriture dans Notion seulement sur autorisation d'Arnaud.
- Une recette ou une révision d'un autre poste (index des runs partagé par OneDrive) est listée sans marqueur : le geste est refusé en 409 par la route, la file ne sait pas à qui appartient le run.
- `DecideProvider` sonde `/api/decide` en permanence, pas seulement sur l'écran `/decider` : le voyant, le compteur de la barre et l'onglet en dépendent. Chaque évènement du flux relu coûte deux requêtes avec la boîte (`/api/inbox` et `/api/decide`), au plus une fois par 500 ms chacune.
