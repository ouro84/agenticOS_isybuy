# ADR-0062 — Fédération des fournisseurs : déclaration par poste, découverte et accord

Statut : Acceptée · 8 décembre 2026

Noms techniques renommés par ADR-0066 (#51) : `agenticos` → `izy-os`.

Issue #11 (M10), grilling du 8 décembre 2026 (`.paul/phases/11-partage/11-grilling.md`, D387 à D400). Précise ADR-0001 (la liste en dur des fournisseurs disparaît du code) et ADR-0013 (la relecture à chaud surveille aussi les racines de découverte et le fichier des accords), sans les remplacer.

## Contexte

Le `actions.yaml` du code incluait en dur `../AgentPO`, `../AgentQA` et `providers/brief-matinal`, et portait le `drift` d'AgentPO. Un autre poste (Laurent, M10) n'a ni ces dossiers ni ces fournisseurs ; un fournisseur nouveau obligeait à modifier le code. Le brief matinal d'Arnaud, avec son identifiant de trigger, était versionné dans le dépôt. L'OS doit rester une coquille neutre (ADR-0001), sans exécuter ni charger ce qu'un dossier voisin lui présente avant que son propriétaire l'ait accepté.

## Décision

### Deux sources de fournisseurs, un accord pour l'une

- **Liste explicite** (D387) : clé `providers` de `config.yaml`, chemins absolus de manifestes. La citer vaut accord.
- **Découverte** (D388) : clé `providerRoots` (défaut : le dossier parent de la racine du code ; aucun si ce parent est une racine de volume, ni sous `node --test` quand la configuration chargée ne l'écrit pas, fichier ou pas). L'OS ne lit que `<racine>/*/.agenticos/actions.yaml`, un niveau, nom de fichier fixe.
- **Accord** (D389 à D393) : un fournisseur découvert ne charge qu'accepté ; ses actions n'existent pas avant. L'accord tient pour le couple nom + dossier (une évolution du manifeste ne le redemande pas ; un autre dossier du même nom, si). Décisions (`accepte`, `refuse`) dans `state/fournisseurs.json`, dont le seul écrivain est `agenticos fournisseur accepter|refuser --dossier`, que le serveur lance par le launcher (comme `agenticos autonomie`). Le refus fait taire un worktree ou un dossier de test ; il se défait par `accepter`.
- **Nom** (D394) : `provider:` facultatif, sinon le dossier parent de `.agenticos`.
- **Doublon** (D395) : le nom se réserve d'abord par la liste explicite, puis par les découverts acceptés (entre deux découverts acceptés, le premier dans l'ordre alphabétique des dossiers), et, pour l'affichage seulement, par les découverts sans décision. Un découvert en attente ou refusé ne réserve jamais un nom face à un accepté, quel que soit l'ordre des dossiers, et un fichier d'accords invalide ne donne aucun accepté. Un découvert sans décision du même nom qu'un explicite ou qu'un accepté est écarté. Deux explicites du même nom chargent tous deux (les collisions d'id restent visibles en erreurs). La copie écartée porte l'état `ecarte` avec sa raison, qui tient lieu d'avertissement. Un découvert refusé ne participe pas au dédoublonnage : refuser un worktree ne masque pas le vrai fournisseur. Une copie écartée ne s'accepte pas, mais se refuse pour la faire taire (D402).
- **Ids d'action globaux** (D396) : ordre plomberie de l'OS, liste explicite, découverts acceptés. Un id en double garde la première déclaration. Aucun préfixe : `runs/`, tâches `\AgenticOS\`, `autonomie.json` et corrections ne migrent pas.
- **Absent ou cassé** (D397) : avertissement visible, actions retirées, le reste charge. La santé signale `planificateur:action-inconnue:<dossier><tâche>` pour toute tâche planifiée lue (tous les `taskFolders`, pas seulement `scheduleFolder`) dont la commande, à la forme écrite `cli.ts run <id>` (`commandTarget` seul), vise une action absente ; une tâche d'une autre forme est ignorée.
- **Un seul registre** (D398) : le serveur et `agenticos run` lisent le même ; une tâche qui vise l'action d'un fournisseur non accepté finit comme une action inconnue. La découverte est refaite à chaque relecture.
- **brief-matinal** (D399) : sort du dépôt vers `%USERPROFILE%\.agenticos\fournisseurs\brief-matinal`, déclaré dans la liste explicite du poste d'Arnaud. Les ids `brief-matinal` et `brief-etat` ne changent pas.
- **Dérive** (D400) : `drift` est permis dans le manifeste d'un fournisseur chargé (explicite ou découvert accepté), résolu par rapport à ce manifeste. Le `drift` d'AgentPO quitte le code pour `AgentPO/.agenticos/actions.yaml`. Un manifeste inclus par `include:` garde l'avertissement actuel.

### Choix d'implémentation

- **États** (`src/contract/providers.ts`) : `charge`, `en-attente`, `refuse`, `ecarte`, `absent`, `invalide`. L'état d'un découvert non chargé est sa décision ; `invalide` est réservé à ce qui doit charger. Une erreur de lecture d'un découvert en attente va dans `reason`.
- **Avant l'accord, seul le manifeste est lu** : 256 Ko au plus, aucun `include` suivi, aucun `stat` de ses références ; le résumé le dit (`includesNotRead`). Rien n'agit avant l'accord.
- **Fédération du registre configuré seulement** : `loadPosteRegistry` applique la fédération au registre de la configuration du poste ; un registre passé explicitement (tests, fixtures) reste identique à l'octet.
- **Route `POST /api/providers`** : le corps donne `{ dir, decision }`, mais le dossier partant au CLI est celui de l'instantané du registre, jamais la chaîne du corps (ADR-0015).
- **Santé** : entrée `fournisseurs` quand `fournisseurs.json` est illisible (aucun découvert ne charge) ; un fichier illisible n'est jamais écrasé.
- **Bornes** : 32 chemins au plus pour chacune des listes `providers` et `providerRoots`, dédoublonnées après `path.resolve`.

## Conséquences

- Le `actions.yaml` du code ne garde que la plomberie de l'OS et l'include de `providers/notion-sujets`. Le dépôt ne contient plus de trigger ni de chemin de poste. Depuis le 9 décembre 2026 (#224, D427), l'include est retiré aussi : `proposer-sujet-notion` vit chez AgentPO (voir ADR-0037).
- La bascule du poste d'Arnaud est ordonnée (bilan du 8 décembre) : `providers:` dans `config.yaml` avant de tirer le code, sans quoi AgentPO, AgentQA et brief disparaissent ; la PR AgentPO qui porte `drift` est fusionnée avant.
- Un poste neuf découvre les dossiers voisins et en présente chaque manifeste, sans le charger, dans l'encart « Fournisseurs à accepter » de l'écran Actions.
- Un fournisseur s'exécute avec les droits de son manifeste dès l'accord : accepter est une décision de confiance, d'où l'affichage des actions et des outils déclarés avant le geste.
- `state/fournisseurs.json` s'ajoute aux fichiers surveillés de la relecture à chaud (ADR-0013).
