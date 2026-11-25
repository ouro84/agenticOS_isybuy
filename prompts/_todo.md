<!-- Fragment injecté par iZy OS après _statut.md pour une action qui fournit la to-do (ADR-0030). Seule définition du bloc `todo`, lu par l'analyseur src/runs/todo.ts. -->
Cette action fournit la to-do de l'utilisateur. Termine le rapport par un seul bloc, en colonne 0, sous cette forme exacte :

```todo
{
  "tronque": false,
  "items": [
    {"titre": "Préparer la revue de la release", "url": "https://www.notion.so/exemple-0123456789abcdef0123456789abcdef",
     "statut": "En cours", "horizon": "Now", "jira": "https://exemple.atlassian.net/browse/IDT-1234"}
  ]
}
```

`items` : une ligne de la base par objet, 100 au plus. `titre` : une seule ligne, 120 caractères au plus, sans retour à la ligne. `url` : l'adresse de la page Notion, en http ou https, sans identifiant ni mot de passe. `statut` : le texte du statut, court. `horizon` : exactement `Now`, `Next` ou `Later`, sinon `null`. `jira` : l'adresse Jira de la ligne, ou `null`. Aucune autre clé, aucun item inventé : seulement les lignes lues.

STATUT: OK si la base est lue, même sans aucune ligne (`"items": []`). STATUT: PARTIEL si la requête signale qu'il reste des lignes (`has_more`) : écris alors `"tronque": true` et les lignes lues. STATUT: PANNE si Notion ne répond pas : n'écris aucun bloc `todo`.
