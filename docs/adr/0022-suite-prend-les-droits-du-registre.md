# ADR-0022 — Une suite prend les droits du registre au moment où elle part

Statut : Acceptée · 23 novembre 2026

Amende ADR-0015 sur un point : les outils et les dossiers d'une suite. Le reste d'ADR-0015 tient. Issue #25.

## Contexte

Jusqu'ici, « Continuer » donnait à la suite les outils du run parent encore déclarés par le registre (une intersection), et seulement les dossiers en plus que le parent avait déjà. Une suite pouvait perdre un droit, jamais en gagner, sauf par « Autoriser et continuer ».

Le 23 novembre 2026, `product-spec` a pris des refus de permission : lecture Notion, écriture dans le dossier du sujet sous `Projets/Specs/`, lecture de ce dossier. Arnaud a corrigé le manifeste d'AgentPO (ouro84/agentpo#81), puis a cliqué « Continuer » pour répondre aux points à trancher sans perdre la session. La suite `20261123-131154-product-spec-faa8` a été refusée sur la lecture de `Projets/Specs/FacturationElectronique` : son parent datait d'avant le correctif, donc la suite n'avait ni le dossier ni les nouvelles règles. Corriger le manifeste puis continuer ne servait à rien, alors que c'est le geste naturel quand un run bute sur un droit oublié.

L'intersection n'ajoutait pas de sécurité. ADR-0015 pose déjà que les règles d'outil et les dossiers passés à `claude` viennent du registre, jamais d'un `meta.json` relu. Le registre est écrit par Arnaud et relu au départ de chaque run.

## Décision

- **Outils d'une suite** : les `allowedTools` de l'action du registre au départ de la suite, dans l'ordre du registre, puis les outils cochés par « Autoriser et continuer ». Ceux du `meta.json` du parent ne comptent plus.
- **Dossiers en plus d'une suite** : les entrées littérales de `add_dirs` du registre qui passent les contrôles du lancement (absolu, existant, dossier, ni racine de volume ni chemin d'appareil). Une entrée `{{param}}` n'est toujours pas reconduite : sa valeur ne se lit que dans le `meta.json` du parent. Chaque dossier du parent absent de la suite reste signalé sur la sortie d'erreur du CLI.
- **Outils proposables d'une suite simple** : ceux du registre au départ de la suite, même raisonnement (précision du 23 novembre, recette M3 : `product-spec` a reçu `proposable_tools` après le run à continuer, qui n'en avait aucun). Une suite autorisée n'en a toujours aucun. « Autoriser et continuer » n'accorde qu'un outil proposable à la fois au registre et dans l'instantané du run qui a proposé.
- **Inchangé** : un outil accordé par « Autoriser et continuer » ne vit que dans sa suite (une suite de cette suite le perd, sauf s'il est déclaré dans `allowedTools`) ; le dossier préparé (ADR-0019), le modèle, le délai, l'isolement et la fiche d'agent viennent du registre comme avant.

## Conséquences

- Un droit oublié se corrige dans le manifeste, puis « Continuer » le donne à la suite, sans perdre la session.
- Un droit retiré du manifeste est perdu par la suite suivante, comme avant.
- Une suite peut avoir plus de droits que son parent. C'est voulu : le registre en décide, pas l'historique du run. Un manifeste élargi par erreur s'applique donc aussi aux suites, comme il s'applique déjà aux nouveaux runs.
- `specs-reader-dossier` et toute action à dossier `{{param}}` repartent toujours sans ce dossier en suite.
