# ADR-0024 — Une suite autorisée prend l'agent neutre `general-purpose`

Statut : Acceptée · 23 novembre 2026

Remplace le moyen choisi par ADR-0023 (« elle part sans `--agent` »). Le but d'ADR-0023 tient : une suite autorisée joue le rôle du chef et sort de la fiche d'agent de son action. Issue #27.

## Contexte

Premier run réel d'« Autoriser et continuer » sur `product-spec`, le 23 novembre 2026 : la suite `20261123-160759-product-spec-611d` a fini en `PANNE`, sans aucun ticket créé. `createJiraIssue` était introuvable (« No matching deferred tools found »). Pourtant, le connecteur « claude.ai Atlassian MCP » était `connected` et l'outil figurait dans `--allowedTools`.

L'événement `system/init` de la suite listait exactement les 12 outils de la fiche `product-agent-refinement`, qui interdit tout le serveur Atlassian. Une reprise (`--resume … --fork-session`) restaure donc la fiche de la session, même sans `--agent`.

Essai minimal du même jour, avec une fiche `tools: Read, Glob` :

| Session | Outils dans `init` |
|---|---|
| lancée sous la fiche | `Read,Glob` |
| reprise sans `--agent` | `Read,Glob` |
| reprise avec `--agent general-purpose` | 731 |

Écarté : partir d'une session neuve qui recevrait les propositions retenues. Elle n'a aucune fiche à contourner, mais elle perd la conversation du parent, que les aperçus supposent (« sections à recopier telles quelles » d'une spec lue au tour précédent).

## Décision

- **Une suite `chief` passe `--agent general-purpose`**, l'agent intégré de Claude Code, sans plafond d'outils. Ce nom est une constante du code (`CHIEF_AGENT`, `src/registry/snapshot.ts`). Un `agent` présent dans l'instantané d'une suite `chief` est ignoré.
- **Sous-agents** : comme sous toute fiche (ADR-0021), `--disallowedTools Agent Task`, sauf si l'action les déclare.
- Le reste d'ADR-0023 tient : `chief: true` posé par « Autoriser et continuer » seulement, outils d'ADR-0015 et d'ADR-0022, modèle du manifeste sinon le défaut.

## Conséquences

- AgenticOS dépend du nom d'un agent intégré de Claude Code. S'il disparaît, la suite autorisée échoue au lancement de `claude` : l'erreur se voit dans le CR, rien n'est écrit.
- Les outils réellement ouverts se lisent dans `system/init` du transcript de la suite. C'est la preuve à regarder quand une suite autorisée ne trouve pas un outil coché.
- Une suite simple (« Continuer ») garde la fiche du registre : la reprise la restaure de toute façon.
