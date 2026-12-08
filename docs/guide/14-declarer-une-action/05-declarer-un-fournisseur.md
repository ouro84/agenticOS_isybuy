# Déclarer un fournisseur

Un fournisseur est un dossier qui porte ses actions dans `.agenticos/actions.yaml` (AgentPO, AgentQA, le brief…). Le code d'iZy OS n'en cite aucun : chaque poste dit lesquels il charge (ADR-0062).

## Deux façons de le connaître

**Dans la configuration du poste.** La clé `providers` de `config.yaml` liste des chemins absolus de manifestes. Le citer vaut accord : le fournisseur se charge sans autre geste.

```yaml
providers:
  - C:\Users\moi\Documents\AgentPO\.agenticos\actions.yaml
  - C:\Users\moi\.agenticos\fournisseurs\brief-matinal\actions.yaml
```

**Par découverte.** La clé `providerRoots` liste des dossiers (par défaut, le dossier parent de celui d'iZy OS). iZy OS y regarde chaque sous-dossier, un seul niveau, à la recherche de `.agenticos/actions.yaml`. Un fournisseur trouvé ainsi n'est pas chargé : il attend ton accord.

## Accepter ou refuser

L'écran Actions affiche un encart « Fournisseurs à accepter » avec, pour chaque dossier trouvé, les actions et les outils qu'il déclare. Seul son manifeste est lu à ce stade, aucune de ses actions n'existe encore.

- « Accepter » charge le fournisseur ; ses actions apparaissent dans la liste.
- « Refuser » le fait taire (un worktree, un dossier de test). Tu peux revenir sur ce choix par « Accepter ».

Le même geste existe en ligne de commande :

```
agenticos fournisseur accepter --dossier <chemin absolu du dossier du fournisseur>
agenticos fournisseur refuser --dossier <chemin absolu du dossier du fournisseur>
```

L'accord vaut pour le couple nom + dossier. Une évolution du manifeste (une action de plus, un outil de plus) ne le redemande pas ; un autre dossier qui porte le même nom, si. Accepter, c'est faire confiance au fournisseur : lis la liste des outils avant de cliquer.

## Ce que montre l'écran

Chaque fournisseur a un état : chargé, en attente, refusé, écarté, absent ou invalide.

- **Écarté** : le même nom existe déjà. La liste de `config.yaml` passe avant la découverte ; entre deux découverts, le premier dossier dans l'ordre alphabétique. La raison nomme le dossier retenu. Une copie écartée ne s'accepte pas ; « Refuser » (ou `agenticos fournisseur refuser`) la fait taire.
- **Absent** ou **invalide** : le dossier a disparu ou son manifeste est cassé. Ses actions disparaissent, le reste continue de charger.
- Une tâche planifiée qui vise l'action d'un fournisseur non chargé finit comme une action inconnue, et l'écran Santé la signale.

Un identifiant d'action reste unique dans tout le registre : si deux fournisseurs déclarent le même, le premier chargé gagne et l'autre est signalé.

## La dérive se déclare chez le fournisseur

Le bloc `drift` (les consignes qu'aucune action ne déclare, badge « non déclarée ») se met dans le manifeste du fournisseur, pas dans le code d'iZy OS. Ses dossiers se résolvent par rapport à ce manifeste :

```yaml
# AgentPO/.agenticos/actions.yaml
drift:
  - { dir: ../scripts/consignes, glob: "**/*.md", ignore: ["_*.md"] }
```

Un manifeste repris par `include:` garde l'avertissement « drift ignoré » : seul un fournisseur chargé par `providers` ou accepté après découverte peut le déclarer.
