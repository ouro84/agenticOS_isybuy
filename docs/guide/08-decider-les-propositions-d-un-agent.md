# Décider : les propositions d'un agent

Un agent qui veut faire une écriture qu'il n'a pas le droit de faire seul (un commentaire Jira par exemple) ne la tente pas. Il la décrit à la fin de son CR et finit en `A_VALIDER`. Le détail du run affiche alors une carte par proposition, juste sous le bandeau : un titre lisible, un aperçu du contenu, et « Texte brut de l'agent ». Le titre reprend la cible quand elle se lit (un ticket, une page) ; une cible opaque (`collection://…`, un identifiant) cède la place au début du contenu. La cible exacte et le nom exact de l'outil (`mcp__…`) sont sous « Texte brut de l'agent », avec le texte que l'agent a écrit. Dans la barre de gestes, « Valider les propositions (n) » mène aux cases.

Je coche ce que j'accepte, puis « Autoriser et continuer ». iZy OS relance la session de l'agent avec les seuls outils cochés et lui ordonne d'exécuter les seules propositions retenues. Cette suite joue le rôle du chef : elle part sans la fiche d'agent de l'action, puisqu'une fiche comme celles d'AgentPO interdit justement les écritures externes, et sans sous-agent (ADR-0023). Comme une reprise garderait la fiche de la session, la suite prend à sa place l'agent intégré `general-purpose` de Claude Code (ADR-0024). La suite s'ouvre en direct, et son CR liste les appels réellement faits avec les outils accordés. « Tout refuser » clôt la décision sans rien lancer (et s'annule) ; il me laisse dire pourquoi (voir « Le motif d'un refus »).

Avant de cliquer :

- les cases sont décochées au départ : rien n'est accordé par défaut ;
- l'accord porte sur l'outil, pas sur la cible. L'écran le rappelle, et c'est pour ça que la suite liste ses appels ;
- un agent ne peut proposer que les outils que son action déclare proposables (`proposable_tools` dans le manifeste). Une proposition hors liste s'affiche sans case, avec la raison ;
- une décision par run. Après une suite finie en ECHEC, TIMEOUT ou ARRETE, les cases reviennent, avec l'avertissement qu'elle a pu écrire en partie ;
- si les propositions ont changé entre l'affichage et le clic (fichier resynchronisé), l'accord est refusé : il faut relire.

Depuis le 23 novembre 2026, `product-spec` d'AgentPO déclare `createJiraIssue` comme proposable : la création des tickets d'une spec validée passe par cet écran. Pour ouvrir un autre outil, il faut deux gestes côté fournisseur : le déclarer dans `proposable_tools`, et le retirer de la liste `ask` de son `.claude/settings.json` (Claude Code fait passer `ask` avant tout accord, donc un outil en `ask` reste refusé en `claude -p`). La liste `ask` de `~\.claude\settings.json` compte aussi : le 23 novembre 2026, `createJiraIssue` y était encore et la suite autorisée a été refusée (`"source":"config"` dans le transcript).

---
[Sommaire](../guide-utilisateur.md)
