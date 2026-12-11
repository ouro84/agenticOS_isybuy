# iZy OS

Cockpit local pour lancer, suivre et relire des agents Claude Code sur un PC Windows : lancer une action, la suivre en direct, relire son compte rendu, puis valider ou relancer. Les actions viennent de fournisseurs (AgentPO pour les PO iSYBUY) ; iZy OS n'en porte que la plomberie.

## Installer

Prérequis : un PC Windows 11, Claude Code (onglet **Code** de l'app desktop Claude, ou le CLI `claude`), un compte claude.ai de l'organisation. Les dépôts `ouro84/izy-os` et `ouro84/agentpo` sont publics sur GitHub : aucun compte GitHub n'est demandé. AgentPO demande en plus l'accès à l'espace Bitbucket `ibatsolution` (code iSYBUY) et à la bibliothèque SharePoint de l'équipe produit qui publie les graphes.

Ouvrir une session Claude Code dans son dossier personnel, puis coller ce prompt :

```text
Installe iZy OS sur ce poste, en me guidant par des questions interactives.
1. Lance `git --version`. Si Git manque, propose-moi `winget install --id Git.Git -e --source winget` et attends mon accord ; si la commande git reste introuvable après l'installation, demande-moi de rouvrir la session et de recoller ce prompt.
2. Demande-moi le dossier d'installation : `%USERPROFILE%\izy` par défaut, jamais dans OneDrive. Résous-le en chemin absolu (`$env:USERPROFILE` en PowerShell).
3. Si `<dossier>\izy-os` n'existe pas, lance `git clone https://github.com/ouro84/izy-os '<dossier>\izy-os'`, chemin entre apostrophes.
4. Lis `<dossier>\izy-os\INSTALL.md` en entier, puis suis-le pas à pas.
```

L'installation dure environ une heure, dont une demi-heure de clones et de vérifications. Elle demande plusieurs gestes dans un terminal Windows à part : les connexions et les jetons ne passent jamais par la session.

## Reprendre ou mettre à jour

Pour reprendre une installation interrompue, ou pour mettre à jour un poste déjà installé, coller dans une session Claude Code :

```text
Lis %USERPROFILE%\izy\izy-os\INSTALL.md en entier, puis suis-le pas à pas.
```

(Remplacer `%USERPROFILE%\izy` par le dossier choisi à l'installation.) La procédure relit l'état réel du poste : elle ne refait que ce qui manque. Sur un poste installé, elle montre ce qui a changé ([journal des versions](CHANGELOG.md)), demande l'accord, puis met à jour iZy OS et ses fournisseurs sans toucher aux données.

## Documentation

- [Guide utilisateur](docs/guide-utilisateur.md), dont le chapitre [Installer et mettre à jour](docs/guide/21-installer-et-mettre-a-jour/00-installer-et-mettre-a-jour.md).
- [PRD](docs/PRD.md), [roadmap](docs/roadmap.md) et [décisions d'architecture](docs/adr/).
