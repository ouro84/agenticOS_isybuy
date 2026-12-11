# Déclarer des valeurs de poste

Un fournisseur cite souvent des chemins qui changent d'un poste à l'autre : un clone de code, le Python, un dossier de travail, son propre dossier dans une règle `Bash`. Plutôt que de les écrire en dur, son manifeste les déclare comme valeurs de poste, et chaque utilisateur les règle dans sa configuration (ADR-0065). Un `git pull` du fournisseur ne touche plus à rien de personnel.

## Dans le manifeste

Le bloc `poste:`, en tête du manifeste, nomme chaque valeur et son type :

```yaml
# AgentPO/.izy-os/actions.yaml
provider: AgentPO
poste:
  codeIsybuy:
    type: dossier
    description: Clone ibatsolution (production)
  python:
    type: fichier
    defaut: '%LOCALAPPDATA%\Programs\Python\Python312\python.exe'
  tempClaude:
    type: dossier
    defaut: '%LOCALAPPDATA%\Temp\claude'
  skillRefinement:
    type: dossier
    description: Dossier de la skill d'organisation product-refinement-council
```

- `type` : `dossier` ou `fichier`. Rien d'autre : une valeur de poste est toujours un chemin.
- `description` : une ligne qui dit à quoi sert la valeur.
- `defaut` : facultatif. Il commence par `%USERPROFILE%\` ou `%LOCALAPPDATA%\`, suivi d'un chemin relatif sans `..`. Une valeur réglée dans la configuration passe avant.
- `facultative: true` : la valeur peut manquer sur un poste, voir [Une valeur facultative](#une-valeur-facultative).
- Nom : une lettre puis lettres et chiffres (`codeIsybuy`), 32 valeurs au plus. `fournisseur` est réservé.

Une action cite une valeur par `{{poste.nom}}`. `{{poste.fournisseur}}` existe d'office : c'est le dossier du fournisseur, celui qui contient `.izy-os`.

```yaml
actions:
  - id: spec
    label: Rédiger une spec
    runner: claude
    cwd: ..
    add_dirs: ['{{poste.codeIsybuy}}']
    allowedTools:
      - 'Edit({{poste.fournisseur}}/journal/sorties/product-spec/**)'
      - 'Bash(git -C {{poste.codeIsybuy}} log *)'
      - 'Bash("{{poste.python}}" "{{poste.fournisseur}}/scripts/lire_document.py"*)'
  - id: conseil
    label: Conseil de refinement
    runner: claude
    skill_file: '{{poste.skillRefinement}}/SKILL.md'
```

## Où une valeur peut aller

| champ | où dans le texte | forme rendue |
|---|---|---|
| `allowedTools`, règle `Read`, `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `Glob` ou `Grep` | entre les parenthèses de la règle | `//c/dev/isybuy` |
| `allowedTools`, autre règle (`Bash`…) | entre les parenthèses de la règle | `C:/dev/isybuy` |
| `args` d'une action script, `args` du bloc `prepare` | n'importe où | `C:/dev/isybuy` |
| `add_dirs`, `skill_file`, `prompt_file`, `command`, `prepare.command` | en tête, suivie au plus d'un chemin relatif (`{{poste.specs}}/archives`) | le chemin résolu, `C:\dev\isybuy` |
| `outputs` | en tête d'un glob, valeur de type `dossier` non facultative (voir [Un dossier de sortie hors du `cwd`](#un-dossier-de-sortie-hors-du-cwd--outputs)) | le dossier devient une racine de fichiers produits |

Tu écris toujours `{{poste.x}}` : iZy OS choisit la forme qu'attend l'outil. Une règle `Edit` avec un chemin absolu doit commencer par `//`, sinon claude le lit comme relatif au dossier de l'action. Dans une règle `Bash`, mets toi-même les guillemets autour d'un chemin qui peut contenir des espaces.

Partout ailleurs (consigne `prompt`, `skill_args`, `cwd`, `url`, `details`…), `{{poste.…}}` est une erreur et l'action n'est pas chargée.

## Dans la configuration du poste

Chaque utilisateur règle les valeurs dans `%USERPROFILE%\.izy-os\config.yaml`, sous `poste:`, puis le nom du fournisseur (`provider:` de son manifeste, sinon le nom de son dossier) :

```yaml
poste:
  AgentPO:
    codeIsybuy: 'D:\dev\isybuy\ibatsolution'
    skillRefinement: 'C:\Users\moi\.claude\skills\product-refinement-council'
```

Une valeur est un chemin absolu à lettre de lecteur, ni partage réseau ni racine de disque, sans guillemet, joker (`*`, `?`), accolade, crochet, parenthèse ni virgule (un chemin sous `Program Files (x86)` est refusé : la parenthèse fermerait la règle d'outil). Elle doit exister : un dossier pour le type `dossier`, un fichier pour le type `fichier`. Dès qu'un clone est créé ou un outil installé, le registre se relit de lui-même.

## Quand une valeur manque

- **Valeur non réglée, sans défaut, ou invalide** (hors [valeur facultative](#une-valeur-facultative) non réglée) : chaque action qui la cite disparaît de la liste, et l'encart des erreurs du registre dit quelle clé écrire ou corriger (`valeur non réglée ; écrire poste.AgentPO.codeIsybuy (chemin d'un dossier) dans config.yaml`). Les autres actions du fournisseur restent là.
- **Valeur que le fournisseur ne déclare pas**, ou fournisseur inconnu : l'encart la signale, une faute de frappe se voit. Pour un fournisseur pas encore accepté, rien n'est dit : tu peux remplir sa configuration avant de l'accepter.
- Le serveur lit la configuration à son démarrage : après une modification, redémarre-le. Un run lancé ensuite voit la nouvelle valeur tout de suite.

## Une valeur facultative

Certains outils ne sont installés que sur un poste : AgentQA, par exemple, n'existe que chez Arnaud. Une action qui lui donne accès s'il est là, et se lance sans lui sinon, cite une valeur déclarée facultative (#231) :

```yaml
poste:
  agentqa:
    type: dossier
    description: Dossier d'AgentQA (grille de testabilité, campagnes)
    facultative: true
actions:
  - id: product-spec
    # …
    add_dirs:
      - '{{poste.agentqa}}/campagnes'
      - '{{poste.agentqa}}/.claude/agents'
```

- **Réglée** dans la configuration, ou défaut présent sur le disque : elle se comporte comme toute valeur.
- **Non réglée**, ou défaut introuvable (l'outil n'est pas installé) : chaque entrée d'`add_dirs` et chaque règle d'`allowedTools` qui la citent sont retirées de l'action, sans erreur ni avertissement. L'action se charge avec le reste. Une règle qui cite plusieurs valeurs part en entier. Rien n'est remplacé : l'agent a seulement moins de droits.
- **Réglée mais invalide** (introuvable, caractère refusé, mauvais genre) : erreur, comme pour une valeur requise, pour qu'une faute de frappe se voie. Un défaut présent mais du mauvais genre est aussi une erreur.
- **Seulement dans `add_dirs` et `allowedTools`.** Citée dans `skill_file`, `prompt_file`, `command`, `args` ou le bloc `prepare`, une valeur facultative refuse l'action sur tout poste, même là où elle est réglée : retirer une consigne ou un argument changerait ce que fait l'action.

La fiche de l'action le dit en une ligne discrète sous ses paramètres (« Valeur de poste agentqa non réglée (facultative) : 2 dossiers en moins pour l'agent. »). La santé reste verte, et le contrôle `valeurs-poste` du [diagnostic du poste](../21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md) cite les facultatives non réglées sans passer en écart. La consigne de l'action doit savoir se passer de ces dossiers.

Avant l'accord d'un fournisseur découvert, l'encart « Fournisseurs à accepter » montre ses règles telles qu'écrites, `{{poste.x}}` compris : rien n'est lu sur le poste avant ton accord.

Un manifeste repris par `include:` ne déclare pas de valeurs (avertissement « poste ignoré ») ; il cite celles du manifeste qui l'inclut. Un manifeste sans `poste:` ni `{{poste.…}}` se charge exactement comme avant.

## Un dossier de sortie hors du `cwd` : `outputs`

Un agent qui écrit hors du `cwd` de son action déclare ce dossier en tête d'un glob d'`outputs` (#250, ADR-0070) :

```yaml
actions:
  - id: preparer-reunion
    runner: claude
    outputs: ['{{poste.supports}}/*.pptx']
```

- La référence est seule en tête, suivie d'un glob relatif : `{{poste.nom}}/*.pptx`, `{{poste.nom}}/**/*.md`. Pas de référence au milieu d'une chaîne, pas de `..`, pas de `:`.
- La valeur est de type `dossier` et non facultative. Une valeur facultative, un `{{os.…}}` ou une valeur de type `fichier` refusent l'action au chargement, avec la clé nommée.
- Les fichiers modifiés pendant le run dans ce dossier entrent dans « Fichiers produits », avec les gardes habituelles (pas de UNC, pas de lien qui sort du dossier, extensions de la liste blanche).
- Un dossier absent n'est pas une erreur : l'action se charge et part, le run n'a aucun fichier de ce dossier.
- Les dossiers se relèvent à la fin du run, dans le registre configuré (`registry` de `config.yaml`), pas dans un fichier passé à `--registry`. Si ce registre est illisible à ce moment ou n'a plus l'action, le run finit normalement sans fichier hors du `cwd`.
- Une action qui déclare un tel glob n'est pas éligible aux [runs cloud](../03-le-tour-des-ecrans/07-faire-tourner-une-action-sur-claude-ai.md), comme avec n'importe quel `outputs`.
- Le dossier se lit toujours dans le registre du moment : si la valeur change après un run, ses fichiers passent en grisé. Pour un run déjà fini qui n'a rien listé, voir [Les fichiers produits d'un run](../13-suivre-un-sujet/16-les-fichiers-produits-d-un-run.md#deux-runs-en-même-temps-et-les-runs-déjà-finis).

## Les dossiers de l'OS : `{{os.runs}}` et `{{os.sujets}}`

Un fournisseur qui lit les runs ou les sujets d'iZy OS (#51) cite deux valeurs que l'OS fournit lui-même :

- `{{os.runs}}` : le dossier des runs ;
- `{{os.sujets}}` : le dossier des sujets.

Elles viennent de la configuration d'iZy OS (`runsDir`, `subjectsDir`, ou leurs variables `IZY_OS_RUNS_DIR` et `IZY_OS_SUBJECTS_DIR`), lue au chargement du registre du poste, jamais d'un run. Aucune déclaration `poste:` à écrire, aucune valeur à régler.

```yaml
actions:
  - id: bilan
    runner: claude
    add_dirs: ['{{os.runs}}', '{{os.sujets}}/archives']
```

- Mêmes champs permis que les valeurs de poste : `allowedTools` (entre les parenthèses d'une règle), `add_dirs`, `skill_file`, `prompt_file`, `command`, `args`, `prepare`.
- Un suffixe relatif est permis (`{{os.sujets}}/archives`).
- Un dossier pas encore créé (poste neuf, avant le premier run ou le premier sujet) fait tomber l'entrée d'`add_dirs` ou d'`allowedTools` qui le cite : l'action se lance sans elle, et sa fiche affiche « Dossier os.runs d'iZy OS pas encore créé ». Dans les autres champs, il refuse l'action.
- Un nom inconnu (`{{os.autre}}`), un registre isolé (`--registry` d'une fixture) ou `{{os.…}}` hors des champs permis : l'action est refusée, avec la raison dans l'encart des erreurs du registre.
- Un fournisseur ne s'appelle ni `izy-os` ni `AgenticOS` : ces noms sont réservés à l'OS, et un manifeste qui en prend un est refusé.
