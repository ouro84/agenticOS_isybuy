# 6.1 Registre des actions

- R1. Un fichier central `actions.yaml` à la racine d'iZy OS déclare les seules actions de plomberie de l'OS. Les fournisseurs ne s'y listent pas : ils viennent de la clé `providers` de la configuration du poste et de la découverte sous `providerRoots` (R215 à R222, ADR-0062). Depuis le 9 décembre 2026 (#224, D427), le dépôt ne livre plus aucun fournisseur : `proposer-sujet-notion`, qui nomme une base Notion d'iSYBUY, est passée chez AgentPO.
- R2. Le serveur recharge le registre à chaud quand un manifeste change.
- R3. Détection de dérive : une consigne présente dans un dossier que le manifeste d'un fournisseur déclare par `drift` (par exemple `AgentPO\scripts\consignes\`) sans action déclarée apparaît avec un badge « non déclarée » (R222).
- R4. Un manifeste invalide est signalé dans l'interface avec la ligne fautive ; les actions valides restent utilisables.

Exemple de manifestes :

```yaml
# actions.yaml racine d'AgenticOS : la plomberie de l'OS, rien d'autre
actions:
  - id: prune-runs
    label: Rétention des runs
    runner: script
    command: scripts/Invoke-Prune.ps1
    timeout: 30m

# %USERPROFILE%\.agenticos\config.yaml du poste : le fournisseur cité vaut accord (D387) ; un autre se découvre
# sous providerRoots, puis s'accepte (R215 à R222)
providers: ['C:\Projets\AgentPO\.agenticos\actions.yaml']

# C:\Projets\AgentPO\.agenticos\actions.yaml (extrait) : chez le fournisseur, jamais dans le dépôt de l'OS
provider: AgentPO
actions:
  - id: specs-reader-dossier
    label: Lire un dossier de specs
    runner: claude
    cwd: ..
    skill: specs-reader
    skill_args: '"{{dossier}}"'
    add_dirs: ["{{dossier}}"]
    params:
      - { name: dossier, type: path, required: true }
    timeout: 45m
    allowedTools: ["Skill(specs-reader)", "Task"]
    outputs: []
    gain_minutes: 30
```

Une action `claude` déclare exactement une source de consigne (ADR-0014) :

| Champ | Consigne envoyée |
|---|---|
| `prompt` | le texte, après le préambule `_statut.md` |
| `prompt_file` | le contenu du fichier, après le préambule |
| `skill` | `/<skill> <skill_args>` ; le préambule passe en prompt système |
| `skill_file` | le contenu d'un `SKILL.md` que le CLI ne connaît pas, précédé de `skill_args` ; préambule en prompt système |

Les droits d'une action tiennent en deux champs : `allowedTools` (règles d'outil) et `add_dirs` (dossiers lisibles en plus du `cwd`). Un paramètre `string` ou `text` peut porter un `pattern` que sa valeur doit respecter, et `from_subject: jira` pour que le lanceur le préremplisse avec la clé Jira du sujet choisi (ADR-0041, issue #119).

`contexte_sujet: true` (booléen, défaut `false`, action `claude`) : pour un run rattaché à un sujet explicitement ou par héritage, la consigne reçoit en fin un bloc qui liste les pièces jointes choisies au lancement (`pj:<fichier>` ou `lien:<url>`, 50 au plus : cases du formulaire, ou `--piece=…` du CLI), et, si un fichier est choisi, le dossier `pj/` s'ajoute aux `--add-dir`. Rien n'est coché par défaut ; sans pièce choisie, le run part comme une action sans ce champ. Permis avec `skill` comme avec `skill_file` : avec `skill`, le bloc va à la fin du prompt système ajouté, et la commande `/skill` garde ses seuls arguments. Une action sans ce champ garde sa consigne et ses arguments à l'octet près (ADR-0044, ADR-0045).

`corrections: true` ou `{ nombre: 1-20, tel_quel: 0-10, jours: 7-90 }` (défauts 5, 3 et 30, action `claude`, permis avec `skill`) : à la création d'un run sans parent, `agenticos run` écrit `runs/<id>/corrections/corrections.json`, les dernières décisions mesurées (ADR-0039) des runs de la même action, retouchées ou rejetées d'une part, prises tel quel d'autre part, chacune avec son avant (propositions, questions et recommandation) et son après (numéros accordés, réponses, motif, texte). Le run reçoit une ligne fixe de l'OS qui cite le fichier et deux nombres, en fin de consigne ou du prompt système ajouté, et le dossier `corrections/` en `--add-dir` ; aucun texte de correction n'entre dans la consigne ni dans les arguments de `claude`. Rejouer recalcule le fichier ; les suites n'en ont pas. Aucune décision retenue : le run part comme une action sans ce champ. Le fournisseur décide, dans sa propre consigne, comment l'agent s'en sert (ADR-0046).

Une action `claude` peut déclarer une étape de préparation (ADR-0019) : `prepare` lance un script du fournisseur avant claude, dans `runs/<id>/prepare/` (`command`, `args` avec le seul jeton `{{prepare_dir}}`, `preamble_file`, `expect`, `success_codes`, `timeout`). Une préparation en échec finit le run en `PANNE` sans lancer claude. `setting_sources` isole claude des réglages (`--setting-sources`). C'est ce qui permet la bascule de R23.

Un run part sans aucun serveur MCP ; `mcp: claudeai` ouvre les connecteurs claude.ai, et chaque outil de lecture se nomme dans `allowedTools` (ADR-0020). Un run part aussi sans hooks ; `hooks: keep` les rend (ADR-0058). `agent` lance le run sous une fiche d'agent du fournisseur (`--agent`), qui plafonne ses outils et fixe son modèle ; sans `Agent` ni `Task` déclarés, les sous-agents sont interdits (ADR-0021). Une action sans `model:` ni fiche prend `defaultModel` de la configuration (Sonnet par défaut) ; le lanceur propose Haiku, Sonnet ou Opus pour un run, choix gardé par Rejouer et les suites ; chaque run garde son modèle réel et son coût par modèle (ADR-0042).

`fournit` déclare le rôle qu'une action remplit pour l'OS (ADR-0030). `todo` : l'action alimente la to-do Notion (§ 6.10) ; `recette` : ses runs finis entrent dans « Recettes » (R116) ; `pieces` : la collecte du contexte d'un sujet (§ 6.20, ADR-0053) ; `brouillon` : ses runs finis OK ou PARTIEL entrent dans « Brouillons » (R162). Le code ne connaît aucun identifiant d'action et trouve l'action d'un rôle par ce champ ; une seule action du registre peut porter un rôle donné (R4 : une seconde est écartée au chargement, avec la ligne de la première), sauf `brouillon`, que plusieurs actions peuvent porter : le run porte son rôle.

`echeance` (ADR-0054, R177) nomme le paramètre `string` de l'action qui porte le jour d'échéance de ses runs (`echeance: date`). L'OS ne garde la valeur que si c'est une date réelle `AAAA-MM-JJ` et s'en sert pour l'affichage et l'ordre de « À décider » ; rien n'entre dans l'instantané ni dans `meta.json`. Un nom qui n'est pas un paramètre `string` déclaré écarte l'action, avec sa ligne (R4).

`declenche` (action `claude`, ADR-0052, R157) déclare qu'une action est une sonde : une liste de 20 lignes au plus `{ evenement, action, params? }`, où `evenement` (`^[a-z0-9][a-z0-9-]{0,39}$`, unique) nomme un type d'événement, `action` l'action du registre à lancer pour lui (ni `cloud-trigger`, ni la sonde elle-même, ni une autre sonde : pas de sondes en chaîne, ni une action qui reçoit les questions d'un autre run) et `params` associe un paramètre de cette action à un gabarit d'une ligne qui ne connaît que `{{ref}}` et `{{cible}}` et n'alimente jamais un paramètre de type `path`. Tout paramètre obligatoire de la cible doit être couvert. Une faute écarte la sonde, avec sa ligne (R4). L'identifiant de la sonde respecte `^[a-z0-9][a-z0-9-]{0,39}$` : il sert de source au départ (R142).

Le compte rendu d'une sonde porte un bloc `evenements` (R158) : un tableau JSON d'objets `{ type, ref, cible? }`, en colonne 0 sous un mot d'info `evenements`, un seul, 64 Ko au plus, 50 entrées au plus. Une valeur inconnue, ou un `fournit` sur une action qui n'est pas `claude`, est une erreur de manifeste.

`contexte_sujets: actifs` (ADR-0053) fait ajouter par l'OS, en fin de consigne et en données, la liste des sujets actifs, ou le seul sujet du run ; permis avec `skill`, indépendant de `contexte_sujet`. Une action `fournit: pieces` rend en fin de compte rendu un bloc ` ```pieces ` (§ 6.20, R166).

Un fournisseur peut déclarer des parcours (ADR-0029), dans un bloc `parcours` de premier niveau du manifeste :

```yaml
parcours:
  - id: produit
    label: Sujet produit
    etapes:
      - { id: discovery, label: Discovery }                  # sans action : jalon, entrée du parcours
      - id: spec
        label: Spécification
        action: product-spec
        apres: [discovery, refinement]                       # prédécesseurs ; un retour est une révision
        params: { besoin: "Spécifier « {{sujet.titre}} » ({{sujet.jira}})" }
      - { id: refinement, label: Refinement, action: refinement-council, params: { cle: "{{sujet.jira}}" } }
      - { id: ready, label: Ready }
```

L'ordre de la liste donne le chemin principal ; `apres`, facultatif, liste les prédécesseurs d'une étape. `params` associe un paramètre de l'action à un texte où seuls `{{sujet.titre}}` et `{{sujet.jira}}` (la première clé Jira du sujet) sont permis : ces valeurs préremplissent le lancement, rien ne part sans « Lancer ». Une faute de forme écarte ce parcours seul (R4) ; une action ou un paramètre introuvable ne donne qu'un avertissement.

Un paramètre `type: questions` déclare une action qui sait traiter les questions d'un autre run (R56). Il est unique à l'action, toujours `required: true`, sans `default` ni `pattern`, et l'action est de runner `claude`. Ses autres paramètres ont une valeur par défaut ou sont facultatifs : l'envoi ne transmet que les questions. Sa valeur se substitue par `{{nom}}` dans la consigne (`prompt`, `prompt_file`, `skill_args`), jamais dans `add_dirs`. Une faute de ces règles écarte l'action, avec sa ligne (R4).

---
[Sommaire](../PRD.md)
