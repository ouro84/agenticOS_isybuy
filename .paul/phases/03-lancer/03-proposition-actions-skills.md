# Proposition : déclarer specs-reader, refinement-council et product-spec (décision d'Arnaud)

16 octobre 2026. Issue du grilling `03-grilling-registre-et-actions-v1.md`. Rien n'est appliqué : les choix ci-dessous
élargissent des droits ou changent le comportement de tes skills, et leur preuve demande des runs réels.

## Le problème

Les trois actions sont des skills interactifs pensés pour une session Claude Code. En `claude -p` (le runner
d'AgenticOS), dans l'état actuel :

- elles ne démarrent pas : une commande slash ne s'étend qu'en tête de message, or le préambule `_statut.md` est en tête,
  et `specs-reader` interdit l'invocation par le modèle (`disable-model-invocation: true`) ;
- elles n'ont pas les droits : l'outil Skill demande une permission ; `specs-reader` a besoin de Bash (`node`), Write,
  sous-agents et publication d'un Artifact ; `product-spec` écrit `specs/` et `journal/mesures.md` dans AgentPO ; le council
  lit le code de production hors des dossiers autorisés d'AgentPO ;
- elles attendent ta décision en cours de route (premier lancement, points « à trancher », « validé » explicite), et le
  comportement d'une question posée en `-p` n'est pas documenté.

## Recommandation : un mode « skill » du runner claude

1. Champ `skill` dans le manifeste d'une action claude. Le runner place `/<skill> <arguments>` en tête de l'entrée et
   passe le préambule par `--append-system-prompt-file`. L'OS injecte toujours son préambule ; seule sa position change
   (précision d'ADR-0005 à écrire).
2. Une consigne d'appel commune, côté OS : « ne pose aucune question ; liste les points à trancher dans le CR ». Continuer
   (03-03) devient la boucle de réponse : tu lis le CR, tu réponds, la suite reprend la session.
3. Des `allowedTools` explicites par action, à valider par toi :
   - `specs-reader` : `Skill(specs-reader:specs-reader)`, `Bash(node *)` limité aux scripts du skill, `Write` dans le
     scratchpad, `Task`, publication Artifact ;
   - `product-refinement-council` : `Skill(…)`, lectures Jira (déjà permises par tes réglages), lecture de
     `C:\dev\isybuy\ibatsolution` (ajout à `additionalDirectories` d'AgentPO, ou `cwd` dédié) ; jamais l'écriture du
     commentaire Jira, qui deviendra une proposition en M3 ;
   - `product-spec` : `Skill(product-spec)`, `Write` limité à `AgentPO/specs/` et `AgentPO/journal/mesures.md` (ou
     sortie dans le CR seulement) ; jamais d'écriture Jira, proposition en M3.
4. Paramètres : `specs-reader` en deux actions (`specs-reader-dossier`, type `path` ; `specs-reader-ticket`, type
   `string` motif `IDT-\d+`), `refinement-council` (`cle`), `product-spec` (`besoin`, type `text`) ; `product-spec` et
   `refinement-council` chez le fournisseur AgentPO, dans un manifeste hébergé côté AgenticOS (`providers/agentpo-skills/`)
   tant qu'AgentPO ne déclare pas lui-même.
5. Avant toute déclaration : un run de fumée réel par skill (modèle haiku quand le skill le permet) qui prouve le
   chargement (`system/init` liste le skill) et la fin sur `STATUT:`.

## Ce qu'il te faut trancher

- Accepter le mode « skill » et la précision d'ADR-0005 (préambule en prompt système ajouté) ?
- Les outils accordés à chaque skill (liste ci-dessus), en particulier Bash et les écritures dans AgentPO ?
- Le `cwd` du council (AgentPO avec un dossier en plus, ou un dossier dédié sans CLAUDE.md de développement) ?
- Le budget des trois runs de fumée.

En attendant : les quatre routines AgentPO, `brief-etat` et toute action script se lancent depuis le dashboard ; les
trois skills restent lancés depuis Claude Code.

## Décision d'Arnaud (9 novembre 2026)

Les trois skills se lancent depuis le dashboard. Recommandations retenues telles quelles :

- mode « skill » du runner et précision d'ADR-0005 (préambule en prompt système ajouté), un run de fumée réel par skill ;
- `specs-reader` : `Skill`, `Bash(node *)` limité aux scripts du skill, `Write` dans le scratchpad, sous-agents, publication Artifact ;
- `product-spec` : `Write` limité à `AgentPO/specs/` et `AgentPO/journal/mesures.md`, aucune écriture Jira ;
- `product-refinement-council` : `cwd` AgentPO avec `C:\dev\isybuy\ibatsolution` en dossier autorisé en plus, lecture Jira seule, aucun commentaire Jira écrit.

Suite : plan 03-05.
