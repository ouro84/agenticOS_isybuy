# Grilling du 3 décembre 2026 — écran « Aujourd'hui » (#48)

Questions interactives, réponses d'Arnaud. Numéros réservés : D330 à D349, ADR-0055, R181 à R190. Design du 24 novembre 2026 (corps de #48) : un écran d'accueil rassemble l'agenda du jour avec les supports préparés, la to-do Notion et la boîte « À décider » ; ordre : ce qui bloque d'abord, puis les échéances du jour, puis le reste. Le grilling écarte la to-do de l'écran (D338).

#48 s'appuie sur #41 (« À décider », ADR-0038), #37 (rôle `fournit`, cache dans le dossier du run, ADR-0030) et #47 (échéance d'un run, ADR-0054). L'OS ne lit pas Outlook (ADR-0001) : l'agenda vient d'une action du fournisseur.

## L'agenda

- **D330** — **Rôle `fournit: agenda`**, sur le modèle de la to-do (ADR-0030) :
  - AgentPO déclare une action `agenda-du-jour` : runner `claude`, Haiku, `mcp: claudeai`, un seul outil, `outlook_calendar_search`, en lecture ;
  - elle rend un bloc ` ```agenda ` dont le format est défini par l'OS dans un fragment de préambule (`prompts/_agenda.md`), ajouté pour cette action seulement ;
  - le worker écrit `agenda.json` dans le dossier du run ; le serveur le relit et le revalide à chaque lecture (donnée non fiable, ADR-0015) ;
  - une seule action du rôle au registre ; sans elle, aucune route n'échoue et l'écran le dit (D340).
  - La sonde d'agenda (`sonde-agenda`) reste une action distincte : un rôle par action, et sa fenêtre (réunions pas encore commencées) ne montre pas la matinée passée.
- **D331** — **Lien réunion → support** : chaque réunion du bloc peut nommer l'action qui la prépare (`action`, id d'une action du registre qui déclare `echeance`). L'OS cherche alors le dernier run de cette action dont l'échéance vaut le jour de la réunion, et montre son état. Le fournisseur sait quelle action prépare quelle réunion ; l'OS ne sait pas ce qu'est un rituel.
- **D336** — **Ce que montre une réunion** : heure de début et de fin, titre borné (120 caractères, même revalidation que le titre d'une ligne de to-do), durée, état calculé à l'affichage (en cours, passée ; aucun compte à rebours, D347), support préparé, lien de réunion. Pas de repère d'organisateur.
- **D342** — **Lien de réunion** : URL `https` sans identifiants (`httpUrlProblem`), ouverte dans un nouvel onglet (`noopener`, `noreferrer`). Une URL refusée est retirée seule, la réunion reste.
- **D343** — **Deux jours lus** : la journée entière d'aujourd'hui et le prochain jour ouvré. Les réunions passées s'éteignent ; le prochain jour ouvré se lit en aperçu replié dans « Ensuite » (D337).

## La place de l'écran

- **D332** — **« Aujourd'hui » devient l'accueil `/`**. L'accueil actuel devient l'onglet « Dashboard » (`/dashboard`) : annonciateur, sujets récents, en cours avec la frise des runs, à relire, pannes, prochains passages, to-do. « Aujourd'hui » garde iZy et sa bulle en tête ; la ligne « N runs en cours » d'abord prévue est retirée (D347).
- **D333** — **Onglets** : Aujourd'hui (`/`), Dashboard (`/dashboard`), Décider, puis les onglets actuels dans leur ordre (Run en direct, Actions, Sujets, Historique). « Qualité » reste sans onglet, comme aujourd'hui.

## L'ordre

- **D334** — **Trois bandes par urgence**, les types mêlés dans une bande : « Ce qui bloque », « Aujourd'hui », « Ensuite ».
- **D335** — **« Ce qui bloque »** : les questions et les propositions d'« À décider » (un agent attend Arnaud), les erreurs de santé du poste (`/api/health` : claude introuvable, login expiré, connecteurs coupés, run orphelin), et les lectures en échec (agenda ou to-do : la liste affichée est ancienne). Les pannes non lues restent sur le Dashboard.
- **D336 (suite)** — **« Aujourd'hui »** : les réunions du jour, avec leur support, et les brouillons d'échéance du jour qu'aucune réunion ne porte.
- **D337** — **« Ensuite »** : le reste d'« À décider » (révisions, recettes, pièces à trier, brouillons sans échéance ou pour plus tard), une ligne chacun avec le lien vers l'élément, puis l'aperçu replié du prochain jour ouvré (nombre de réunions, supports prêts).
- **D338** — **La to-do Notion n'est pas sur « Aujourd'hui »** (écart au corps de #48, choix d'Arnaud) : elle reste sur le Dashboard et sur `/sujets`.

## Le rafraîchissement et les états

- **D339** — **Relecture de l'agenda** : au démarrage du serveur si le cache a plus de 30 minutes (report hors des créneaux planifiés, comme R41 et R42), par le bouton « Rafraîchir », et quand l'écran s'ouvre alors que le cache date d'un jour précédent. Pas de sondage périodique. « À décider » et la santé suivent déjà le flux SSE.
- **D340** — **États vides** : une ligne calme par bande (« Rien ne bloque », « Aucune réunion aujourd'hui », « Rien d'autre en attente ») ; l'ordre reste visible. Tout vide : une réplique d'iZy de journée libre. Sans action `fournit: agenda` : « Aucune source d'agenda déclarée », sans erreur.
## Ce qui attend une réponse ailleurs (ajout d'Arnaud en cours de session)

- **D344** — **Rôle générique `fournit: attentes`** : une action du fournisseur (AgentPO : Haiku, outils Jira en lecture seule) rend un bloc ` ```attentes ` de ce qui attend une réponse d'Arnaud hors d'iZy OS : source (texte court, affiché seulement), titre, URL, depuis (date), auteur, extrait de 160 caractères au plus. Format défini par l'OS dans un fragment de préambule, cache `attentes.json` écrit par le worker, revalidé à chaque lecture, comme la to-do et l'agenda. L'OS ne sait pas que c'est Jira : la même action pourra ajouter d'autres sources. Une seule action du rôle ; sans elle, rien ne s'affiche et aucune route n'échoue. Relecture comme l'agenda (D339).
- **D345** — **Règle tenue par la consigne du fournisseur** : un commentaire qui mentionne Arnaud (@) sur un ticket IDT, MT ou MA des 30 derniers jours, sans commentaire d'Arnaud postérieur sur ce ticket. Le plus ancien d'abord, « depuis N j ».
- **D346** — **Place et geste** : dans « Ensuite », pas dans « Ce qui bloque » (une réponse Jira n'arrête aucun agent). La ligne montre source, titre, auteur, « depuis N j », extrait, et ouvre l'URL dans un nouvel onglet. Aucun geste local, aucune marque : la ligne sort quand la lecture suivante ne la relève plus.

## La préparation

- **D341** — **« Préparer »** : une réunion dont l'action est nommée et qui n'a pas de support propose « Préparer » ; une confirmation (action, date, modèle) puis un lancement par `POST /api/runs`, comme « Lancer ». Un run de l'action pour ce jour qui tourne : « Préparation en cours » et le lien du run.

## Retours sur la maquette v1

- **D347** — **Retraits** : pas de ligne « run en cours » sur « Aujourd'hui » (le Dashboard la porte) ; pas de compte à rebours (« dans 18 min ») sur une réunion : seuls « en cours » et « passée » s'écrivent, l'heure suffit pour le reste.
- **D348** — **Support prêt = ouvrir le fichier** : le bouton du support ouvre le fichier produit par le run dans l'application Windows associée, par la route existante `POST /api/runs/:id/outputs/:n/open` (ADR-0033) : le premier `.pptx` des sorties, sinon la première sortie. Un lien discret mène à l'élément d'« À décider » (« Relu », « Classer »). Un run sans sortie lisible : le bouton mène à l'élément d'« À décider ».
- **D349** — **Plafond de « Ce qui bloque »** : 5 lignes au plus. Les erreurs de santé et les lectures en échec passent en premier et ne sont jamais coupées ; les questions et propositions complètent, la plus ancienne d'abord. Au-delà : une ligne « +N autres questions ou propositions » vers `/decider`. Le compteur de la bande dit le total.

## Notes d'implémentation (3 décembre 2026)

- La bulle d'iZy de l'écran reprend `HomeBubble` : ses répliques viennent des événements existants de `persona.yaml` (run lancé, CR oublié, boîte vide, début de journée, inactivité). Aucune réplique nouvelle n'est écrite dans le code ni dans la persona.
- La santé reprise dans « Ce qui bloque » ne garde que les erreurs (`level` absent ou `error`) : les avertissements (login qui expire bientôt, démarrage lent) restent dans l'encadré des problèmes sous la barre haute.
