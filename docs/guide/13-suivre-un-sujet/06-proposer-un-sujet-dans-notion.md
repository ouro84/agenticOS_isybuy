# Proposer un sujet dans Notion

Un sujet local passe dans la roadmap Notion sur mon accord, en trois temps. Tant que rien n'est en cours, il porte dans le bandeau la pastille en pointillés **« sans Notion · Proposer dans Notion »** ; ensuite, une ligne **Notion**, sous les pastilles, dit où j'en suis. L'une et l'autre n'existent que si le registre déclare l'action qui sait proposer un item, et pas pour un sujet clos.

1. **Proposer.** Le bouton **« Proposer dans Notion »** de la pastille (ou `Ctrl+K` puis « Proposer dans Notion : <titre> », sur la page du sujet) lance un run en lecture seule. Rien n'est écrit dans Notion pendant ce run. Pendant qu'il tourne, la ligne dit « Proposition en cours » et mène au run (« Suivre le run ») ; un second clic ne relance rien.
2. **Décider.** Le run finit en « À valider » avec l'item à créer. La ligne dit « Proposition à valider » et mène à l'écran [Décider](../07-decider-tout-ce-qui-attend-mon-geste.md#décider--tout-ce-qui-attend-mon-geste), l'élément déjà ouvert (« Décider ») : j'y coche et j'utilise « Autoriser et continuer » ([Décider](../08-decider-les-propositions-d-un-agent.md#décider--les-propositions-dun-agent)). Si je refuse, la ligne dit « Proposition refusée le … » et le bouton « Proposer dans Notion » revient : le sujet reste local, et une nouvelle proposition remplace la décision précédente.
3. **Rattacher.** La suite autorisée crée la page dans Notion. La ligne dit « Item créé dans Notion » :
   - si la suite a créé **une seule** page (adresse lue dans le résultat de l'outil de création du journal du run, à défaut dans le CR, et absente de la to-do), le bouton **« Rattacher à « <titre> » »** la propose (l'adresse s'affiche dessous) : un clic de ma part, jamais fait à ma place ;
   - sinon, un **champ** « Adresse de l'item Notion » : je colle l'adresse (⋯ de la page Notion, puis « Copier le lien ») et je clique « Rattacher ». Une adresse sans http ou https, avec identifiants, ou qui n'est pas une page Notion est refusée, avec la raison.

   Le rattachement écrit la seule ligne `notion` de `sujet.yaml`, une fois. Il refuse si un lien Notion est déjà posé, ou si le fichier a changé pendant l'opération (je l'ai édité à la main, OneDrive l'a remplacé) : la ligne le dit, rien n'est écrit, et je recommence.

**Une suite qui échoue.** Si la suite autorisée finit en échec, la page a peut-être été créée avant. La ligne repasse à « Proposer dans Notion » avec l'avertissement « La suite a échoué : vérifiez dans Notion qu'aucune page n'a été créée avant de reproposer », un lien vers le CR en échec et, si ce CR cite une seule adresse Notion, « Rattacher à ». Je regarde dans Notion avant de reproposer : iZy OS ne vérifie rien lui-même, et reproposer sans regarder peut créer un second item.

**Une fois rattaché.** La ligne s'efface. La plaque **Notion** du bandeau porte le statut Notion de l'item (« En cours », « Now »…), et une légende dit son titre. Titre et statut sont lus dans la dernière lecture de la to-do : lecture seule, jamais Notion en direct. Si l'item n'est plus dans la to-do (statut terminé, autre Owner, lecture ancienne), la plaque dit « statut inconnu » et garde le lien. La to-do reconnaît l'item comme **déjà suivi** : « Suivre » sur sa ligne mène à ce sujet au lieu d'en créer un second.

Erreurs, en clair sous la ligne : « l'état du sujet a changé » (la page est relue), « un run tourne déjà » (avec un lien vers lui), « saisie refusée » (le message du CLI), « trop de lancements en cours » (réessayer), « écriture impossible » (réessayer), « le serveur ne répond pas » (voir le bandeau de santé).

Ce qui reste à la main : changer ou retirer le lien Notion d'un sujet (`sujet.yaml`, le rattachement refuse un lien déjà posé), lier un sujet à un item créé hors iZy OS (`agenticos sujet lier`), archiver l'item dans Notion, mettre à jour le titre local quand celui de Notion change.

---
[Sommaire](../../guide-utilisateur.md)
