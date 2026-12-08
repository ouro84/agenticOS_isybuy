# Déclarer un fournisseur

Un fournisseur est un dossier qui porte ses actions dans `.agenticos/actions.yaml` (AgentPO, AgentQA, le brief…). Le code d'iZy OS n'en cite aucun : chaque poste dit lesquels il charge (ADR-0062).

## Deux façons de le connaître

**Dans la configuration du poste.** La clé `providers` de `config.yaml` liste des chemins absolus de manifestes. Le citer vaut accord : le fournisseur se charge sans autre geste.

```yaml
providers:
  - C:\Users\moi\Documents\AgentPO\.agenticos\actions.yaml
  - C:\Users\moi\.agenticos\fournisseurs\brief-matinal\actions.yaml
```

**Par découverte.** La clé `providerRoots` liste des dossiers (par défaut, le dossier parent de celui d'iZy OS, sauf s'il s'agit de la racine d'un disque comme `C:\` : aucune découverte alors). iZy OS y regarde chaque sous-dossier, un seul niveau, à la recherche de `.agenticos/actions.yaml`. Un fournisseur trouvé ainsi n'est pas chargé : il attend ton accord.

## Accepter ou refuser

L'écran Lancer affiche, en tête, au-dessus des erreurs du registre, un encart « Fournisseurs à accepter » avec le nombre de dossiers en attente. Chaque dossier trouvé a sa carte : son chemin, le nombre d'actions et d'outils qu'il déclare, et « Voir ce qu'il déclare », qui déplie ses actions avec leurs outils (permis à chaque run), leurs outils « sur demande » (seulement après ton « Autoriser et continuer ») et leurs dossiers en plus. Seul son manifeste est lu à ce stade, aucune de ses actions n'existe encore ; s'il en inclut d'autres, une note le dit : ceux-là ne sont lus qu'après l'accord.

- « Accepter… » ouvre un dialogue qui rappelle ce qui entre au registre, action par action ; « J'accepte <nom> » charge le fournisseur, et ses actions apparaissent dans la liste.
- « Refuser » le fait taire en un clic (un worktree, un dossier de test). Il passe dans la ligne discrète des refusés, en bas de l'encart, d'où « Accepter… » le reprend.
- Un manifeste illisible pour l'instant (fichier verrouillé par OneDrive, YAML cassé) montre la raison au lieu de ses actions ; « Accepter quand même… » le charge tel qu'il sera.
- Un fournisseur découvert déjà accepté se refuse depuis la liste des actions : filtre « Fournisseur » sur lui, puis « Ne plus charger » en tête de ses actions, à confirmer.

Sans rien en attente, l'encart se réduit à la ligne des refusés et des écartés ; sans rien du tout, il ne s'affiche pas.

Le même geste existe en ligne de commande :

```
agenticos fournisseur accepter --dossier <chemin absolu du dossier du fournisseur>
agenticos fournisseur refuser --dossier <chemin absolu du dossier du fournisseur>
```

L'accord vaut pour le couple nom + dossier. Une évolution du manifeste (une action de plus, un outil de plus) ne le redemande pas ; un autre dossier qui porte le même nom, si. Accepter, c'est faire confiance au fournisseur : lis la liste des outils avant de cliquer.

## Ce que montre l'écran

Chaque fournisseur a un état : chargé, en attente, refusé, écarté, absent ou invalide.

- **Écarté** : le même nom existe déjà. La liste de `config.yaml` passe avant la découverte, puis un découvert accepté passe avant un découvert en attente, quel que soit l'ordre des dossiers ; entre deux découverts acceptés, le premier dossier dans l'ordre alphabétique. La raison nomme le dossier retenu. Une copie écartée ne s'accepte pas ; « Refuser » (ou `agenticos fournisseur refuser`) la fait taire.
- **Absent** ou **invalide** : le dossier a disparu ou son manifeste est cassé. Ses actions disparaissent, le reste continue de charger.
- Une tâche planifiée qui vise l'action d'un fournisseur non chargé finit comme une action inconnue, et l'écran Santé la signale, quel que soit son dossier du Planificateur (`\AgenticOS\`, `\AgentPO\`…) dès qu'elle lance `agenticos run`.

Un identifiant d'action reste unique dans tout le registre : si deux fournisseurs déclarent le même, le premier chargé gagne et l'autre est signalé.

## La dérive se déclare chez le fournisseur

Le bloc `drift` (les consignes qu'aucune action ne déclare, badge « non déclarée ») se met dans le manifeste du fournisseur, pas dans le code d'iZy OS. Ses dossiers se résolvent par rapport à ce manifeste :

```yaml
# AgentPO/.agenticos/actions.yaml
drift:
  - { dir: ../scripts/consignes, glob: "**/*.md", ignore: ["_*.md"] }
```

Un manifeste repris par `include:` garde l'avertissement « drift ignoré » : seul un fournisseur chargé par `providers` ou accepté après découverte peut le déclarer.
