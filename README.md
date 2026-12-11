# iZy OS

[![CI](https://img.shields.io/github/actions/workflow/status/ouro84/izy-os/ci.yml?event=pull_request&label=CI)](https://github.com/ouro84/izy-os/actions/workflows/ci.yml)
[![Licence PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/licence-PolyForm%20Noncommercial-blue)](LICENSE.md)
![Plateforme Windows 11](https://img.shields.io/badge/plateforme-Windows%2011-0078D4)

iZy OS est un cockpit local pour lancer, suivre et relire des agents Claude Code sur un PC Windows. Tu lances une action, tu la suis en direct, tu relis son compte rendu, puis tu valides ou tu relances. Les actions viennent de fournisseurs ; iZy OS n'en porte que la plomberie.

Le code est public, mais l'outil est conçu pour le poste et l'organisation de son auteur : voir [Prérequis](#prérequis).

## Ce que fait iZy OS

- Un tableau de bord local, sur `http://127.0.0.1:4680`. Le serveur n'écoute que sur cette adresse, et une tâche planifiée Windows le lance à l'ouverture de session.
- Lancer : un formulaire généré depuis la déclaration de chaque action, ou la palette `Ctrl+K`. La ligne de commande `izy-os run` passe par le même chemin. Trois runs tournent en même temps au plus, les autres attendent. Une action peut aussi être planifiée depuis l'interface, par le Planificateur de tâches Windows.
- Suivre : chaque run se regarde en direct, et il finit sur un statut (`OK`, `PARTIEL`, `PANNE`, `A_VALIDER`...). Un run qui a mal fini se remarque sans chercher.
- Relire : chaque run laisse un compte rendu. L'historique se filtre et se recherche.
- Valider ou relancer : tu marques un compte rendu comme lu, tu réponds à l'agent par « Continuer », tu rejoues le run, ou tu accordes une écriture que l'agent propose. L'agent propose, tu décides.
- Suivre un sujet de bout en bout : un sujet regroupe ses étapes, les documents produits par les runs et des pièces jointes.
- Pas de base de données : les fichiers font foi. Chaque run range son compte rendu, ses métadonnées et sa transcription dans `runs/<id>/`, et l'interface ne montre que ce qui est sur le disque. Des runs sur claude.ai, poste éteint, sont possibles en option.
- L'interface est en français. iZy, un compagnon animé, reflète l'état du système et commente les événements.

## Actions et fournisseurs

iZy OS ne contient aucun savoir métier. Les consignes, les skills et les scripts d'une action restent chez son fournisseur, qui les déclare dans un manifeste. Livré seul, iZy OS n'embarque que quelques actions de plomberie, comme la santé des connecteurs claude.ai. Pour écrire ton propre fournisseur, voir [Déclarer un fournisseur](docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md).

Le seul fournisseur que propose la procédure d'installation est AgentPO, qui rassemble des actions pour les Product Owners : refinement, spécifications, rituels, releases, usage, veille, suivi client. Son dépôt, `ouro84/agentpo`, est privé : l'auteur invite chaque utilisateur. `ouro84/izy-os`, lui, est public.

## Prérequis

iZy OS est un projet perso. La procédure d'installation suppose :

- un PC Windows 11 (le diagnostic du poste tourne sous PowerShell 5.1, et les tâches passent par le Planificateur de tâches) ;
- Claude Code, dans l'onglet Code de l'app desktop Claude ou en ligne de commande avec `claude` ;
- un compte claude.ai de l'organisation de l'auteur, où la procédure fait brancher les connecteurs Notion, Atlassian et Microsoft 365 ;
- pour AgentPO, à demander à l'auteur avant l'installation : l'invitation de collaborateur sur `ouro84/agentpo` (un compte GitHub, invitation acceptée), l'accès à l'espace Bitbucket `ibatsolution` (code iSYBUY) et à la bibliothèque SharePoint de l'équipe produit qui publie les graphes. Sans l'invitation, la procédure s'arrête au clone d'AgentPO ;
- Git, et Node 24 ou plus : la procédure te propose de les installer avec winget.

Sans ce compte et sans cet accès, iZy OS ne s'installe pas de bout en bout. Tu peux quand même lire le code et la documentation.

## État du projet

La V1 est achevée (roadmap du 7 décembre 2026) et la version 1.0.0 est publiée depuis le 24 novembre 2026. La V2 est en cours : les jalons M6 à M8 (robustesse, sujets, décider et apprendre) sont livrés, M9 (autonomie) est livré avec une preuve de bout en bout encore attendue, et M10 (partage) est en cours. C'est lui qui porte l'installation guidée ci-dessous. Son critère de sortie, une installation sur le poste d'un tiers avec ce seul prompt, n'est pas encore validé dans la roadmap.

Chaque livraison qui change le comportement d'un poste installé est datée dans le [journal des versions](CHANGELOG.md).

## Installation

Ouvre une session Claude Code dans ton dossier personnel, puis colle ce prompt :

```text
Installe iZy OS sur ce poste, en me guidant par des questions interactives.
1. Lance `git --version`. Si Git manque, propose-moi `winget install --id Git.Git -e --source winget` et attends mon accord ; si la commande git reste introuvable après l'installation, demande-moi de rouvrir la session et de recoller ce prompt.
2. Demande-moi le dossier d'installation : `%USERPROFILE%\izy` par défaut, jamais dans OneDrive. Résous-le en chemin absolu (`$env:USERPROFILE` en PowerShell).
3. Si `<dossier>\izy-os` n'existe pas, lance `git clone https://github.com/ouro84/izy-os '<dossier>\izy-os'`, chemin entre apostrophes.
4. Lis `<dossier>\izy-os\INSTALL.md` en entier, puis suis-le pas à pas.
```

L'installation dure environ une heure, dont une demi-heure de clones et de vérifications. Elle demande plusieurs gestes dans un terminal Windows à part : les connexions et les jetons ne passent jamais par la session.

## Reprendre ou mettre à jour

Pour reprendre une installation interrompue, ou pour mettre à jour un poste déjà installé, colle dans une session Claude Code :

```text
Lis %USERPROFILE%\izy\izy-os\INSTALL.md en entier, puis suis-le pas à pas.
```

(Remplace `%USERPROFILE%\izy` par le dossier choisi à l'installation.) La procédure relit l'état réel du poste : elle ne refait que ce qui manque. Sur un poste installé, elle montre ce qui a changé ([journal des versions](CHANGELOG.md)), demande ton accord, puis met à jour iZy OS et ses fournisseurs sans toucher aux données. Une pastille « Mise à jour » apparaît aussi dans la barre haute du tableau de bord quand une nouvelle version est publiée.

## Documentation

- [Guide utilisateur](docs/guide-utilisateur.md), dont le chapitre [Installer et mettre à jour](docs/guide/21-installer-et-mettre-a-jour/00-installer-et-mettre-a-jour.md).
- [INSTALL.md](INSTALL.md) : la procédure que suit la session Claude Code après le prompt.
- [PRD](docs/PRD.md), [roadmap](docs/roadmap.md) et [décisions d'architecture](docs/adr/).
- [CHANGELOG.md](CHANGELOG.md) : le journal des versions.
- [CLAUDE.md](CLAUDE.md) : les consignes que lit Claude Code quand il travaille sur ce dépôt. Le projet est développé avec lui.

## Avertissement

iZy OS est un projet perso, sans lien avec Anthropic. Il lance Claude Code avec tes propres comptes : chaque run consomme tes jetons claude.ai.

Un run hérite des permissions du dossier où il tourne et de celles que déclare son action. Elles ne s'élargissent que par « Autoriser et continuer », dans la limite des outils que l'action a déclarés proposables. Le mode `bypassPermissions` et l'option `--dangerously-skip-permissions` restent hors du code.

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE.md) : tu peux utiliser, modifier et partager le code à des fins non commerciales. Toute utilisation commerciale est interdite.
