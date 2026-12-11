# Pour Laurent (#227, D550)

Préparé pour Arnaud, **rien n'est envoyé** : aucun message ne part sans son accord explicite. Rien de propre à Arnaud dans la procédure elle-même (ADR-0026) : Laurent ne reçoit que le lien du README.

## Ce qu'Arnaud fait en amont (D408, D552)

- [ ] Vérifier que le compte claude.ai de Laurent est dans l'organisation iSYBUY, avec les connecteurs Notion, Atlassian et Microsoft 365 branchés (Paramètres, puis Connecteurs).
- [ ] Bitbucket : accès en lecture de Laurent à l'espace `ibatsolution` (clones `ibatsolution`, `-testci`, `-histo`).
- [ ] SharePoint : accès de Laurent à la bibliothèque de l'équipe produit qui publie les graphes (`TEAM - Equipe PRODUIT`, dossier `Outils\Claude\Plugins`), et, s'il les utilise, « Suivi des releases » et « Espace clients ».
- [ ] GitHub : inviter Laurent comme collaborateur (lecture) sur `ouro84/agentpo`, privé, et vérifier qu'il a accepté. `ouro84/izy-os` est public : rien à faire.
- [ ] Attendre la fusion des corrections de la passe 2 en Sandbox avant d'envoyer.

## Brouillon du message (Teams, voix d'Arnaud)

> Hello Laurent !
>
> Je t'ai parlé d'iZy OS, le cockpit que j'utilise pour lancer et relire mes agents Claude. Il est prêt à s'installer chez un autre PO, et j'aimerais que tu sois le premier
>
> Tu fais tout seul : dans l'app desktop Claude, onglet Code, tu colles le prompt de la section "Installation" du README ici https://github.com/ouro84/izy-os
> La session te pose les questions et te donne les commandes à lancer dans un terminal. Claude voit jamais un mot de passe ni un jeton
>
> Compte environ une heure (dont une demi-heure de clones et de vérifs).
> À avoir sous la main :
> - l'app Claude connectée à ton compte iSYBUY, avec les connecteurs Notion, Atlassian et Microsoft 365
> - ton compte GitHub, avec l'invitation sur agentpo acceptée (je te l'envoie), ton accès Bitbucket ibatsolution et la bibliothèque SharePoint de l'équipe produit (je vérifie tes accès avant)
> - facultatif : un token Jira en lecture seule (read:jira-work) et l'adresse de ton flux d'absences Malibou
>
> Seule chose que je te demande : note chaque endroit où tu bloques, où tu hésites ou ce que t'as dû deviner. C'est ce qui me sert à corriger la procédure (elle doit marcher sans moi).
>
> Tu me dis quand tu veux t'y mettre ?

À noter pour Arnaud : la passe 1 en Sandbox a duré 2 h 27, avec de longues attentes humaines ; l'estimation d'une heure du README reste à confirmer à la passe 2 avant l'envoi.

## Ce que Laurent rapporte, à reprendre dans #227

- Chaque geste où il a bloqué ou hésité, et ce qu'il a dû deviner.
- Les faits ouverts du grilling : ids de serveur des connecteurs (`mcp__<uuid>__…`) sur son compte, skills de l'organisation visibles (`helpdesk-isybuy`, `core-*`, `product-refinement-council`).
