# Déclarer des valeurs de poste

Un fournisseur cite souvent des chemins qui changent d'un poste à l'autre : un clone de code, le Python, un dossier de travail, son propre dossier dans une règle `Bash`. Plutôt que de les écrire en dur, son manifeste les déclare comme valeurs de poste, et chaque utilisateur les règle dans sa configuration (ADR-0065). Un `git pull` du fournisseur ne touche plus à rien de personnel.

## Dans le manifeste

Le bloc `poste:`, en tête du manifeste, nomme chaque valeur et son type :

```yaml
# AgentPO/.agenticos/actions.yaml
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
- Nom : une lettre puis lettres et chiffres (`codeIsybuy`), 32 valeurs au plus. `fournisseur` est réservé.

Une action cite une valeur par `{{poste.nom}}`. `{{poste.fournisseur}}` existe d'office : c'est le dossier du fournisseur, celui qui contient `.agenticos`.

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

Tu écris toujours `{{poste.x}}` : iZy OS choisit la forme qu'attend l'outil. Une règle `Edit` avec un chemin absolu doit commencer par `//`, sinon claude le lit comme relatif au dossier de l'action. Dans une règle `Bash`, mets toi-même les guillemets autour d'un chemin qui peut contenir des espaces.

Partout ailleurs (consigne `prompt`, `skill_args`, `cwd`, `url`, `details`…), `{{poste.…}}` est une erreur et l'action n'est pas chargée.

## Dans la configuration du poste

Chaque utilisateur règle les valeurs dans `%USERPROFILE%\.agenticos\config.yaml`, sous `poste:`, puis le nom du fournisseur (`provider:` de son manifeste, sinon le nom de son dossier) :

```yaml
poste:
  AgentPO:
    codeIsybuy: 'D:\dev\isybuy\ibatsolution'
    skillRefinement: 'C:\Users\moi\.claude\skills\product-refinement-council'
```

Une valeur est un chemin absolu à lettre de lecteur, ni partage réseau ni racine de disque, sans guillemet, joker (`*`, `?`), accolade, crochet, parenthèse ni virgule (un chemin sous `Program Files (x86)` est refusé : la parenthèse fermerait la règle d'outil). Elle doit exister : un dossier pour le type `dossier`, un fichier pour le type `fichier`. Dès qu'un clone est créé ou un outil installé, le registre se relit de lui-même.

## Quand une valeur manque

- **Valeur non réglée, sans défaut, ou invalide** : chaque action qui la cite disparaît de la liste, et l'encart des erreurs du registre dit quelle clé écrire ou corriger (`valeur non réglée ; écrire poste.AgentPO.codeIsybuy (chemin d'un dossier) dans config.yaml`). Les autres actions du fournisseur restent là.
- **Valeur que le fournisseur ne déclare pas**, ou fournisseur inconnu : l'encart la signale, une faute de frappe se voit. Pour un fournisseur pas encore accepté, rien n'est dit : tu peux remplir sa configuration avant de l'accepter.
- Le serveur lit la configuration à son démarrage : après une modification, redémarre-le. Un run lancé ensuite voit la nouvelle valeur tout de suite.

Avant l'accord d'un fournisseur découvert, l'encart « Fournisseurs à accepter » montre ses règles telles qu'écrites, `{{poste.x}}` compris : rien n'est lu sur le poste avant ton accord.

Un manifeste repris par `include:` ne déclare pas de valeurs (avertissement « poste ignoré ») ; il cite celles du manifeste qui l'inclut. Un manifeste sans `poste:` ni `{{poste.…}}` se charge exactement comme avant.
