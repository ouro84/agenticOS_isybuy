# Recevoir les questions d'un autre run

Une action peut recevoir les questions d'un autre run et y répondre. Elle le déclare par un paramètre de type `questions` :

```yaml
params:
  - { name: questions, type: questions, required: true }
```

Les règles :

- un seul paramètre `questions` par action ; il est toujours `required: true`, sans `default` ni `pattern` ;
- l'action est de runner `claude` ;
- ses autres paramètres ont une valeur par défaut ou sont facultatifs : l'envoi ne transmet que les questions ;
- `{{questions}}` se met dans la consigne (`prompt`, `prompt_file`, `skill_args`), jamais dans `add_dirs`. Un `{{questions}}` absent de la consigne donne un avertissement au chargement ;
- en mode `skill:`, `{{questions}}` arrive dans `$ARGUMENTS` du skill : ne jamais placer `$ARGUMENTS` d'un tel skill dans une commande exécutée (bloc `!`), puisque ce texte vient du compte rendu d'un autre agent ;
- l'action ne se lance que par « Envoyer à… ». Le formulaire et la palette ne la proposent pas, et `agenticos run` la refuse sans `--questions-from` ; l'inverse est refusé aussi : `--questions-from` vers une action sans ce paramètre.

Exemple : l'action de révision de spec d'AgentPO, qui révise une spec à partir des questions reçues (le skill `product-spec` en mode révision), porte ce paramètre. Une faute de règle écarte l'action seule, avec sa ligne, comme les autres fautes de manifeste.

**Ce que la cible rend.** En fin de CR, la cible écrit un bloc ` ```traitees ` : un tableau JSON, un objet par question qu'elle a traitée.

```json
[{ "id": "q1", "resume": "La spec précise le délai de relance : 48 h." }]
```

`id` reprend l'id reçu, à l'identique. `resume` tient sur une ligne, 300 caractères au plus, et dit ce que le livrable répond : c'est ce résumé que je vois sur le run d'origine. Le bloc compte 20 objets au plus et 16 Ko au plus. Un id qui ne fait pas partie de l'envoi est ignoré, avec un avertissement ; un id en double garde sa première occurrence ; un bloc mal formé, non fermé ou présent deux fois ne traite aucune question. Le fragment qui décrit ce bloc n'est ajouté qu'aux actions qui ont un paramètre `questions` : les autres runs gardent leur consigne à l'identique. Le verdict de l'agent n'est jamais modifié, et le bloc ne ferme rien : c'est ma validation qui ferme les questions.

---
[Sommaire](../../guide-utilisateur.md)
