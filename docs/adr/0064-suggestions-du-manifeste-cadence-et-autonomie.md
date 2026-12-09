# ADR-0064 — Suggestions du manifeste : cadence et autonomie

Statut : Acceptée · 9 décembre 2026

Issue #222 (M10), décisions D418 et D428 du grilling du 9 décembre 2026 (`.paul/phases/11-partage/49-50-grilling.md`), précisées par D446 à D455 (`.paul/phases/11-partage/222-grilling.md`). Complète ADR-0047 (autonomie) et ADR-0051 (écriture des tâches planifiées), sans les remplacer : leurs écrivains restent les seuls. ADR-0001 tient : la suggestion est un savoir du fournisseur, le choix reste à l'utilisateur.

## Contexte

Les cadences des routines vivent seulement dans le Planificateur d'Arnaud, et ses accords d'autonomie dans son `state/autonomie.json`. Un poste neuf (Laurent, M10) ne sait ni quelles routines poser, ni à quelle heure, ni quels accords proposer. La procédure d'installation (#49) et la mise à jour (#50) doivent pouvoir les présenter en cases à cocher, puis poser les choix par `agenticos schedule` et `agenticos autonomie`.

Le manifeste a déjà un champ `schedule:`, texte libre d'une ligne affiché sur la carte d'une action `cloud-trigger` et lu par l'accueil pour estimer un prochain passage. Il ne se prête pas à une écriture de tâche. ADR-0047 a écarté le niveau d'autonomie dans le manifeste, parce que c'est un choix de l'utilisateur : une suggestion n'en est pas un.

## Décision

### Déclaration (D446 à D448)

- Une action déclare sous `suggestion:` ce que son fournisseur suggère, en deux sous-clés facultatives :

  ```yaml
  suggestion:
    cadence:
      modele: jours-ouvres      # quotidien, jours-ouvres, hebdomadaire, toutes-les-n-heures
      heure: "07:45"
      si: cloud                 # facultatif : sans objet sans action cloud: true au registre
    autonomie:
      niveau: automatique       # facultatif : demander, apres-5, automatique
      accords:                  # facultatif : outils des proposable_tools de l'action
        - mcp__claude_ai_Atlassian__createJiraIssue
  ```

- `cadence` prend les clés de `agenticos schedule set` : `modele`, puis `heure` (quotidien, jours ouvrés, hebdomadaire), `jours` (hebdomadaire : liste de `lun` à `dim` ; toutes les N heures : `tous` ou `ouvres`, `tous` par défaut), `semaines` (hebdomadaire, 1 à 4, 1 par défaut), `heures`, `debut`, `fin` (toutes les N heures). Elle passe par `validateFrequency`, le même code que le CLI, et se range sous sa forme canonique (« hebdomadaire du lundi au vendredi, chaque semaine » devient « jours ouvrés »). `params` (facultatif, nom vers valeur) suit D283 : paramètre facultatif de type `string` à motif, valeur dans le motif et dans `SAFE_PARAM_VALUE` ; une valeur égale au défaut ne s'écrit pas. L'action doit être planifiable (aucun paramètre obligatoire, runner autre que `cloud-trigger`). Une cadence par action, comme une tâche par action.
- `si: cloud`, seule condition admise (D453), rend la cadence sans objet tant que le registre n'a aucune action `cloud: true`. Aucun id d'action n'est écrit dans le code.
- `autonomie` ne vaut que sur une action `claude` : `niveau` parmi les trois d'ADR-0047, `accords` de 1 à 20 outils, sans doublon, chacun dans les `proposable_tools` de l'action. Une sous-clé vide ou sans `niveau` ni `accords` est une faute.

### Faute (D449)

- Une sous-clé fautive (modèle ou heure invalide, action non planifiable, paramètre refusé, condition inconnue, accord hors `proposable_tools`, autonomie sur une action non `claude`, clé inconnue, forme autre qu'une map) est ignorée seule, avec un avertissement de registre (`suggestion.cadence`, `suggestion.autonomie`, ou `suggestion` pour le bloc). L'action charge sans elle.
- La suggestion se lit après l'acceptation de l'action : une action refusée ne produit pas d'avertissement de suggestion.

### Lecture : `agenticos suggestions` (D450 à D452)

- `agenticos suggestions [--json] [--registry <fichier>]`, en lecture seule : registre du poste (`loadPosteRegistry`), Planificateur (tous les `taskFolders`, par le script de lecture constant d'ADR-0018) et `autonomie.json` (`readAutonomy`). Aucun verrou d'écriture, aucune écriture. Code 0, même quand le Planificateur ou `autonomie.json` sont illisibles ; 2 pour une erreur d'usage.
- Pour chaque action qui porte une suggestion valide :
  - **Cadence**, un état parmi :

    | État | Quand | Case | Commande |
    |---|---|---|---|
    | `absente` | aucune tâche ne planifie l'action | cochée | `schedule set` avec la cadence suggérée |
    | `posee` | tâche modifiable de `scheduleFolder`, active, même modèle, mêmes paramètres | aucune | — |
    | `differente` | tâche modifiable, autre modèle, autres paramètres ou désactivée | décochée | `schedule set` avec la cadence suggérée |
    | `heritee` | tâche d'un autre dossier de `taskFolders`, reprenable | décochée | `schedule reprendre` |
    | `lecture-seule` | tâche hors modèles, d'un autre nom, d'une autre commande, héritée non reprenable, ou doublon dans un autre dossier | aucune | — |
    | `sans-objet` | `si: cloud` et aucune action `cloud: true` | aucune | — |
    | `inconnu` | Planificateur illisible, ou `scheduleFolder` hors `taskFolders` | aucune | — |

    La tâche lue est décrite (chemin, réglage lu, active ou non) : rien ne remplace l'existant sans geste.
  - **Autonomie** : une case pour le niveau, une par outil, toujours décochées. Un niveau suggéré est `a-poser` quand l'action est au niveau par défaut (`apres-5`), `deja` s'il est déjà celui-là, `different` si l'utilisateur en a choisi un autre (pas de case). Un accord est `a-poser` ou `deja`. Chaque case dit ce qu'elle permet ; un accord dit qu'il ne joue qu'au niveau `automatique`. `autonomie.json` illisible : état `inconnu`, aucune commande.
- Chaque case donne ses arguments sous forme de liste (`["schedule", "set", "sante-connecteurs", "--modele", "quotidien", "--heure", "07:30"]`), à passer tels quels à `agenticos` : la procédure ne compose aucune ligne de commande. `--registry` donné à `suggestions` est repris dans chaque commande.
- `--json` sert à la procédure (forme versionnée, `schemaVersion: 1`) ; le texte sert à l'utilisateur.

### Ce qu'une suggestion ne fait jamais (D454)

- Elle n'accorde ni ne planifie rien : seuls `agenticos schedule` et `agenticos autonomie`, lancés après un geste de l'utilisateur, écrivent. Une cadence ou un accord suggérés n'entrent pas dans le jugement d'un geste automatique (ADR-0047) ni dans celui d'une tâche (ADR-0051).
- La suggestion n'entre ni dans l'instantané d'un run (`snapshotAction` la retire, comme `echeance`), ni dans la consigne, ni dans une ligne de commande, ni dans `/api/actions`.
- Un manifeste sans `suggestion:` donne un registre identique à l'octet.

### Plomberie d'iZy OS (D455)

`actions.yaml` d'iZy OS suggère : `sante-connecteurs` quotidien 07:30, `prune-runs` quotidien 03:00, `cloud-paquet` quotidien 16:00 (`si: cloud`), `cloud-rapatrier` jours ouvrés 07:45 (`si: cloud`). Le déclencheur d'ouverture de session de `cloud-rapatrier` sur le poste d'Arnaud n'est pas un modèle : il reste à la main, et sa tâche se lit `lecture-seule`.

### Écarté

- **Réutiliser `schedule:`** : un texte libre affiché, lu par l'accueil ; le structurer casserait les libellés des actions `cloud-trigger`.
- **Deux clés `cadence:` et `autonomie:`** : `autonomie:` se lirait comme un niveau imposé, qu'ADR-0047 a écarté.
- **Bloc de tête `suggestions:`** : loin de l'action, un id mal tapé ne se voit qu'au chargement.
- **Chaîne compacte (`jours-ouvres 07:45`)** : une syntaxe de plus à maintenir à côté des modèles.
- **Accords seuls, ou niveau seul** : un accord sans niveau automatique dort ; un niveau sans accord ne couvre pas les écritures.
- **Suggestion fautive qui refuse l'action** : une faute de frappe dans une suggestion coûterait l'action.
- **Champ dans `actions --json`** : l'état « déjà posée » demande de lire le Planificateur, ce que `actions` ne fait pas.
- **Proposer d'aligner une tâche différente (case cochée)** : la mise à jour écraserait un réglage choisi.

## Conséquences

- La procédure d'installation (#49) lit `agenticos suggestions --json`, montre les cases, puis lance les commandes des cases cochées, chacune par son écrivain ; la mise à jour (#50) fait de même, et une routine nouvelle d'un fournisseur apparaît `absente`, cochée.
- AgentPO (ouro84/agentpo#239) déclare ses cadences et ses accords suggérés dans son manifeste ; un poste qui ne l'a pas encore accepté ne voit pas ses suggestions (ses actions n'existent pas, ADR-0062).
- `agenticos suggestions` lit le Planificateur par PowerShell : quelques secondes, et le même refus sous `node --test` que la lecture du serveur (ADR-0051). Les tests passent par la fonction pure qui construit la liste.
- Une suggestion reste une donnée du manifeste, revalidée à chaque chargement : un fournisseur qui retire un outil de ses `proposable_tools` voit son accord suggéré ignoré, avec un avertissement.
