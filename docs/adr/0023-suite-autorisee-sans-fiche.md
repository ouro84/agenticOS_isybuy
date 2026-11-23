# ADR-0023 — Une suite autorisée part sans la fiche d'agent

Statut : Remplacée en partie par 0024 · 23 novembre 2026. « Partir sans `--agent` » ne suffit pas : une reprise restaure la fiche de la session. La suite autorisée passe `--agent general-purpose` (ADR-0024) ; le reste de cette ADR tient.

Amende ADR-0021 sur un point : la fiche d'agent d'une suite issue de « Autoriser et continuer ». Le reste d'ADR-0021 et d'ADR-0015 tient. Issue #27.

## Contexte

Recette de M3, 23 novembre 2026 : `product-spec`, qui tourne sous la fiche `product-agent-refinement` d'AgentPO, a validé la spec de la facturation électronique et propose de créer l'Epic et ses US dans Jira. Une suite autorisée reprenait jusqu'ici la fiche du registre (ADR-0021). Or la fiche Refinement interdit tout le serveur Atlassian (`disallowedTools`). L'outil coché n'aurait donc pas existé dans la suite, et l'accord d'Arnaud serait resté sans effet.

C'est voulu côté AgentPO : aucun agent n'a d'outil d'écriture externe, et « le chef est le seul à écrire dans Jira et Notion », après l'accord d'Arnaud. La suite autorisée est justement ce geste : Arnaud a lu les propositions, coché celles qu'il accepte, et la suite les exécute.

Écarté : ouvrir la fiche à `createJiraIssue`. L'agent Refinement aurait eu l'outil partout, y compris quand le chef le lance en session, contre la règle d'AgentPO.

## Décision

- **Une suite autorisée joue le rôle du chef** : elle part sans `--agent`, et son instantané porte `chief: true`. C'est « Autoriser et continuer » qui le pose ; une suite simple garde la fiche du registre, et un `chief` lu dans le `meta.json` d'un parent n'est jamais repris.
- **Ses outils** restent ceux d'ADR-0015 et d'ADR-0022 : les `allowedTools` du registre plus les outils cochés. Tout autre outil qui demande une approbation est refusé, comme dans tout run `claude -p`.
- **Sous-agents** : une suite `chief` reçoit `--disallowedTools Agent Task`, sauf si l'action les déclare, comme une action sous fiche (ADR-0021). Un sous-agent garderait tous les outils de la session.
- **Modèle** : celui du manifeste s'il en déclare un, sinon le défaut de `~\.claude\settings.json`, puisque la fiche ne s'applique plus.

## Conséquences

- Une proposition de création Jira peut aboutir depuis le dashboard, sans ouvrir la fiche de l'agent qui l'a rédigée.
- La suite n'a plus le contrat de retour de la fiche dans son prompt système. Elle garde la conversation du parent et la consigne générée par le CLI, qui ordonne d'exécuter les seules propositions retenues et liste les numéros.
- Le fournisseur reste maître de ce qui se propose (`proposable_tools`) et de ce qui reste en `ask` dans son `settings.json`.
