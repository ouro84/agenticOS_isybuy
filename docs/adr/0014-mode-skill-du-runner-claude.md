# ADR-0014 — Mode skill du runner claude : commande en tête, préambule en prompt système, dossiers déclarés

Statut : Acceptée · 17 novembre 2026

Précise ADR-0005, ADR-0006 et ADR-0012 sans les remplacer. Proposition et décision d'Arnaud : `.paul/phases/03-lancer/03-proposition-actions-skills.md` (16 octobre, tranchée le 9 novembre, droits validés le 17 novembre).

## Contexte

Trois actions de la V1 (PRD 6.2) sont des skills Claude Code : `specs-reader`, `product-spec`, `product-refinement-council`. Le runner claude ne savait pas les lancer :

- une commande `/skill` ne s'étend qu'en tête de message, et le runner y place le préambule `_statut.md` ;
- `specs-reader` interdit l'invocation par le modèle (`disable-model-invocation`), donc une consigne « utilise le skill X » ne le charge pas ;
- ces skills attendent des réponses en cours de route, alors qu'un `claude -p` n'a pas d'interlocuteur ;
- le council lit le code de production hors du `cwd`, et le manifeste ne savait pas déclarer un dossier en plus.

Constats faits le 17 novembre sur l'événement `system/init` d'un run réel (Claude Code 2.1.319) : `product-spec` et `specs-reader:specs-reader` figurent dans les skills d'un `claude -p` ; `product-refinement-council`, synchronisé depuis claude.ai, n'y figure pas ; l'outil `Artifact` non plus. `--append-system-prompt-file` et `--add-dir` existent.

## Décision

- **Champ `skill`** d'une action claude : le runner écrit `/<skill> <arguments>` seul sur l'entrée standard. Les arguments viennent du gabarit `skill_args`.
- **Champ `skill_file`** pour un skill que le CLI ne connaît pas : le contenu du `SKILL.md` (sans son frontmatter) devient la consigne, précédé des arguments. Le fichier est surveillé comme un `prompt_file`.
- Une action claude déclare exactement un de `prompt`, `prompt_file`, `skill`, `skill_file`.
- **Avec `skill_file`, la disposition reste classique** : préambule en tête de l'entrée standard, puis `_skill.md`, puis le skill, puis un rappel de la ligne de statut. Rien n'oblige ici à libérer la tête du message, et le run de fumée du 17 novembre (`20261117-094837`, INCONNU) a montré qu'un préambule en prompt système ne pèse pas face à un `SKILL.md` de 270 lignes.
- **Avec `skill`, le préambule passe en prompt système** : le runner écrit `_statut.md` puis `_skill.md` dans le fichier que le worker lui désigne, `runs/<id>/system-prompt.md`, et le passe par `--append-system-prompt-file`. Le runner tourne dans le process du worker : le dossier du run garde un seul écrivain (ADR-0010). `_statut.md` reste la seule définition du format du CR ; seule sa position change.
- **`prompts/_skill.md` est la consigne commune du mode skill** : aucune question, option la plus prudente, décisions attendues listées sous « Points à trancher », aucun contournement d'un outil refusé. « Continuer » (ADR-0012) sert de boucle de réponse.
- **Champ `add_dirs`** : dossiers passés à `--add-dir`. Une entrée est un chemin littéral ou exactement `{{param}}` d'un paramètre de type `path`. Au lancement, chaque dossier doit exister et ne pas être une racine de volume, sinon aucun run n'est créé (code 2).
- **Clé `pattern` d'un paramètre** `string` ou `text` : motif que la valeur doit respecter en entier, vérifié par le CLI.
- Une suite (ADR-0012) d'un run en mode skill reste en mode skill si l'action du registre l'est encore. Elle ne reconduit que les dossiers littéraux que le registre déclare : un dossier venu d'un paramètre n'a pour seule source que le `meta.json` du parent, que rien ne permet de vérifier. Comme pour les outils, une suite ne gagne aucun droit par un `meta.json` modifié.
- Un chemin en `\\?\` ou `\\.\` est refusé partout : il contourne le contrôle de racine de volume.

## Conséquences

- Les droits d'une action se lisent en entier dans son manifeste : `allowedTools` et `add_dirs`, en plus du `.claude/settings.json` de son `cwd` (ADR-0006). Aucune option de permission n'est ajoutée.
- Le dossier d'un run en mode skill contient le prompt système réellement envoyé.
- « Continuer » sur un run dont un dossier vient d'un paramètre (`specs-reader-dossier`) repart sans ce dossier ; le CLI l'annonce. Les scripts du skill y accèdent toujours, les outils de lecture de claude non.
- Un skill qui publie un Artifact ne le peut pas en `-p` : sa sortie reste un fichier local, cité dans le CR.
- `skill_file` vers un skill synchronisé encode un chemin de poste dans un manifeste. Si le fichier disparaît, l'action passe en erreur visible (ADR-0013) ; rien ne se lance sur une consigne absente.
- Un skill mis à jour change le comportement de l'action sans changement de manifeste. Le CR garde la trace par le transcript.
- La preuve de chaque action skill est un run de fumée réel : le skill est chargé, le run finit sur une ligne `STATUT:`, et `permission_denials` montre les règles d'outil qui ne correspondent pas.
