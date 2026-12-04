# La sonde d'événements

La sonde Jira regarde Jira à ma place et lance les runs que je lancerais moi-même (ADR-0052, issue #46). C'est une action `claude` ordinaire, en lecture seule : elle relève ce qui mérite un run et rend la liste en fin de compte rendu. Ce n'est pas elle qui lance : iZy OS lit sa liste et lance, un événement après l'autre, par le départ de déclencheur (« Départs de déclencheur », plus haut). La sonde n'a aucun droit d'écriture ni de commande.

**Ce qu'elle relève.**

- Un ticket IDT entré en recette (statut « Prêt pour démo PO/UX », ou « A tester QA » avec une fixVersion non livrée) lance `product-recette` sur ce ticket. Tout le stock est vu à chaque tour, pas seulement les entrées récentes : après des vacances, les départs suivent au rythme du plafond.
- Une Question PO lance `product-reponse`, une fois par question (un rapport de QA peut en porter plusieurs).
- Un nouveau ticket IDT ne lance rien pour l'instant.

**Planification.** Je la pose depuis la fiche de l'action sonde (« Planifier une action ») : toutes les 2 heures, de 09:00 à 17:00, en jours ouvrés (fréquence « Toutes les N heures », jours ouvrés). En ligne de commande : `agenticos schedule set <sonde> --modele toutes-les-n-heures --heures 2 --debut 09:00 --fin 17:00 --jours ouvres`. Elle tourne en Haiku, avec les outils Jira en lecture seule.

**Aucun état à garder.** À chaque tour, la sonde rapporte tout ce qui correspond. Les clés du départ de déclencheur écartent ce qui est déjà parti (une clé ne part qu'une fois par action en 90 jours) : un événement déjà lancé revient « doublon », sans nouveau run. Un départ refusé au plafond du jour ne consomme pas sa clé : le tour suivant le repropose.

**Les garde-fous sont ceux d'ADR-0050.** Pause autonome, plafond du jour (`autoRunsPerDay`), clé déjà vue, lecture de `runs/` complète. Au premier refus de pause ou de plafond (code 5), à la première file occupée (code 1) ou au premier délai de 60 secondes, le reste du tour s'arrête : les événements suivants sont notés « refusé », sans lancement. Un tour lance au plus 20 départs : les événements valides au-delà sont « refusé » (« plafond du tour ») et reviennent au tour suivant. Un doublon (clé déjà traitée) ne crée aucun run et ne compte pas dans ces 20 : 25 événements dont 10 doublons lancent 15 runs, sans refus. Un événement invalide est écarté seul. La table que le run de la sonde a emportée est recoupée avec celle du registre au moment du départ : si elle a changé entre-temps (ou si la sonde a été retirée du registre), rien ne part et chaque événement est « erreur » (« table de la sonde différente du registre »).

**La page « Déclenchements ».** Sur la page du run de la sonde, sous le compte rendu, un panneau dit ce qui a été fait de chaque événement. Une ligne de bilan : « 2 lancés, 1 doublon, 1 refusé (plafond atteint…), 1 invalide ». Puis un tableau :

| Colonne | Contenu |
|---|---|
| Événement | Le type, tel que la table `declenche` le nomme (`recette`, `question-po`) |
| Clé | `<type>:<ref>`, en clair : c'est le seul endroit où elle s'affiche (jamais transmise à l'agent déclenché) ; « — » quand elle n'a pas pu se composer |
| Issue | **Lancé** (run créé), **Doublon** (clé déjà consommée), **Refusé** (pause, plafond du jour ou du tour, tour arrêté ; la clé n'est pas consommée), **Erreur** (dont une table différente du registre), **Invalide** (entrée écartée) : chacune avec son pictogramme de statut |
| Run | Lien vers le run créé, ou vers celui qui avait déjà la clé, avec sa pastille de statut quand le run est récent ; sinon son identifiant. La raison s'écrit dessous. Les pastilles se mettent à jour quand un run finit, pas à chaque ligne de progression |

Sous 820 px, chaque ligne devient une carte. Le panneau n'apparaît que si la sonde a lancé ou écarté quelque chose : un tour qui ne trouve rien n'écrit rien dans le `meta.json`.

**Ce que je reçois ensuite.** `product-recette` finit en recette (groupe « Recettes » de « À décider »). `product-reponse` déclare `fournit: brouillon` : son run entre dans le groupe « Brouillons » jusqu'à ce que je dise « Relu » ou « Classer ». Les deux portent la marque « sonde-jira » dans l'historique et dans la file.

**Déclarer une sonde.** Voir « Déclarer une action » : la clé `declenche` (la table type d'événement vers action) et, côté agent, le bloc `evenements`.

---
[Sommaire](../../guide-utilisateur.md)
