# ADR-0021 — Une action peut tourner sous une fiche d'agent du fournisseur

Statut : Proposée · 18 novembre 2026

Précise ADR-0001, ADR-0006 et ADR-0015 sans les remplacer.

Amendée par ADR-0023 (23 novembre 2026) : une suite issue de « Autoriser et continuer » part sans la fiche.

Précisée par ADR-0042 (30 novembre 2026) : sans `model:` ni fiche d'agent, une action prend `defaultModel` de la configuration ; un choix au lancement passe avant la fiche.

## Contexte

Le 18 novembre 2026, AgentPO a réparti ses skills entre cinq agents (Refinement, Delivery, Stratège, Discovery, Post-prod), chacun décrit par une fiche `.claude/agents/product-agent-*.md` : liste d'outils, outils interdits, modèle, périmètre fermé de skills, contrat de retour. Arnaud veut que les runs d'AgenticOS passent par ces fiches dès maintenant, plutôt que de recopier leurs limites dans le manifeste (issue #23).

Essais du même jour, `claude -p` dans le dossier d'AgentPO :

- `--agent <nom>` lance la session principale sous la fiche. Il prend le `name:` de l'en-tête, cherché dans `.claude/agents/` du cwd. Un chemin ou un nom inconnu sort en code 1 ;
- la fiche plafonne les outils : sous Delivery, la session a exactement les 9 outils de la fiche. `--allowedTools` ne peut pas en ajouter un, il ne fait qu'autoriser d'avance à l'intérieur de ce plafond. Un outil de la fiche absent d'`--allowedTools` reste refusé en `-p` s'il demande une approbation ;
- le `model:` de la fiche s'applique, sauf si `--model` est passé ;
- un sous-agent lancé par l'outil `Agent` (ou `Task`) ne garde pas le plafond : il retrouve tous les outils, écritures Jira comprises. AgentPO a consigné ce risque, et seule Refinement a l'outil `Agent` ;
- `system/init` ne dit pas quel agent tourne. Les outils et le modèle le montrent.

## Décision

- **Champ `agent` d'une action `claude`** : nom d'une fiche du fournisseur. Motif `^[a-z0-9][a-z0-9-]{0,63}$`. Au chargement, la fiche `<cwd>/.claude/agents/<agent>.md` doit exister et son en-tête doit porter `name: <agent>`, sinon l'action est en erreur. L'OS ne lit rien d'autre de la fiche : le périmètre et les outils restent le savoir du fournisseur (ADR-0001).
- **Ligne de commande** : `--agent <nom>` après l'isolement et avant la reprise. Le nom est revalidé par sa forme dans `claudeArgs`, comme le modèle (ADR-0015). Pour une suite, il vient du registre, jamais du `meta.json`.
- **Sous-agents** : si les `allowedTools` de l'action ne contiennent ni `Agent` ni `Task`, le runner ajoute `--disallowedTools Agent Task`. Une action qui a besoin d'un sous-agent le déclare, et elle accepte alors le risque en connaissance de cause.
- **Modèle** : celui de la fiche, sauf `model` dans le manifeste. Le défaut de `~\.claude\settings.json` ne s'applique plus à une action sous agent.
- **Format du CR** : le préambule `_statut.md` fixe la première ligne (ADR-0005), et les rubriques du contrat de retour de la fiche suivent. Si un run montre un conflit, c'est le fournisseur qui ajuste son contrat.
- **Où le poser** : seulement sur une action qui lance une skill du périmètre de la fiche. Une fiche à périmètre fermé répond « Hors périmètre » à tout le reste.

## Conséquences

- `allowedTools` et `proposable_tools` ne peuvent plus élargir au-delà de la fiche. « Autoriser et continuer » ne propose donc qu'un outil que la fiche connaît. Un outil proposé hors fiche n'existerait pas pour la session.
- Une fiche modifiée change le comportement des runs suivants sans que le manifeste bouge. La fiche n'est pas surveillée par le registre (ADR-0013) : un renommage de fiche se voit au prochain rechargement, pas avant.
- La fiche d'action du dashboard affiche l'agent à côté de la skill.
- Non vérifié de bout en bout : l'expansion de `/skill` sur l'entrée standard sous `--agent` (mode skill, ADR-0014), et la cohabitation du préambule avec le contrat de retour. À prouver par le premier run réel d'une action sous agent.
