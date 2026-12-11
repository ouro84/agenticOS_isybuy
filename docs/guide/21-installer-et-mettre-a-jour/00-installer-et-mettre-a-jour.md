# Installer et mettre à jour

iZy OS s'installe et se met à jour par une seule procédure, versionnée dans le dépôt : [`INSTALL.md`](../../../INSTALL.md) (ADR-0063, ADR-0067, ADR-0068). On la suit depuis une session Claude Code, dans l'onglet Code de l'app desktop ou dans le CLI. La session relit d'abord l'état réel du poste avec le diagnostic : sur un poste vierge, elle installe ; sur un poste déjà installé, elle met à jour et répare ce qui manque.

## Installer

Avant : un compte claude.ai de l'organisation. Le dépôt d'iZy OS est public ; celui d'AgentPO est privé, et l'auteur m'y invite (compte GitHub, invitation acceptée). AgentPO demande aussi l'accès à l'espace Bitbucket `ibatsolution` et à la bibliothèque SharePoint des graphes de l'équipe produit. Le clone d'AgentPO est un geste terminal : je me connecte à GitHub dans le navigateur qu'ouvre Git Credential Manager.

1. Ouvrir une session Claude Code dans son dossier personnel.
2. Coller le prompt du [README](../../../README.md). Il vérifie Git, demande le dossier d'installation (`%USERPROFILE%\izy` par défaut, jamais dans OneDrive), clone iZy OS, puis fait suivre `INSTALL.md`.
3. Répondre aux questions. Les choix se font en cases à cocher : fournisseurs, routines, accords d'autonomie. Rien n'est accordé sans case cochée.
4. Faire les gestes demandés dans un terminal Windows ouvert depuis le menu Démarrer (connexion claude, jetons), puis dire « fait ».
5. À la fin, cliquer « Lancer » sur l'action légère que la session ouvre dans le dashboard, et sur `sante-connecteurs` si aucune routine ne la porte. La session lance une fois chaque routine posée par le Planificateur, puis vérifie que tout a tourné.

Comptez environ une heure. Une installation interrompue se reprend avec la phrase de reprise du README : la procédure ne refait que ce qui manque.

## Ce qu'elle fait, dans l'ordre

1. Runs cloud, oui ou non : si oui, le dossier d'état ira dans OneDrive, réglé avant le premier démarrage du serveur (le reste du cloud vient à la fin).
2. Outils et coquille : Node, Git, dépendances, dashboard, tâche `serveur` lancée à chaque ouverture de session, Claude Code et son login.
3. Mon prénom, pour iZy et pour signer mes réponses aux agents.
4. Les fournisseurs : clonés à côté d'iZy OS, acceptés après lecture de leur seul manifeste.
5. Les connecteurs claude.ai (Notion, Atlassian, Microsoft 365, plus ceux du fournisseur), branchés par moi sur claude.ai.
6. La procédure de chaque fournisseur ([La procédure d'un fournisseur](02-la-procedure-d-un-fournisseur.md)).
7. Le redémarrage du serveur, qui prend la configuration écrite, quand aucun run ne tourne.
8. La commande courte `izy-os`, facultative.
9. Les routines et les accords d'autonomie que les manifestes suggèrent ([Suggérer une cadence et des accords](../14-declarer-une-action/07-suggerer-une-cadence-et-des-accords.md)).
10. De vrais runs : l'action légère depuis le dashboard, `sante-connecteurs` et chaque routine posée, vérifiés par [`installation verifier`](03-les-commandes-de-la-procedure.md).
11. Le cloud, facultatif.
12. L'ouverture du dashboard et un résumé.

## Mettre à jour

Quand une nouvelle version est publiée, la pastille « Mise à jour » de la barre haute le dit, et son panneau donne la phrase à coller ([L'avis de mise à jour](04-l-avis-de-mise-a-jour.md)).

Coller la phrase de reprise du README dans une session Claude Code. Sur un poste installé, la procédure prend la porte « mise à jour » :

1. **L'avis.** Pour iZy OS et pour chaque fournisseur, la session me montre ce qui a changé depuis ma version, d'après le journal des versions (`CHANGELOG.md` de chaque dépôt). Elle me montre aussi les gestes de migration annoncés et mes fichiers modifiés localement, s'il y en a : elle s'arrête alors pour me demander quoi en faire, sans jamais les écraser.
2. **Mon accord**, une seule fois pour l'ensemble.
3. **iZy OS.** La mise à jour attend qu'aucun run ne tourne et qu'aucune routine ne parte dans les 30 minutes, puis arrête le serveur, tire la nouvelle version, réinstalle les dépendances et reconstruit le dashboard si besoin. Le dashboard ne répond plus jusqu'au redémarrage ; les routines continuent de partir.
4. **Les migrations** d'iZy OS, geste par geste, chacune après mon accord.
5. **Chaque fournisseur**, par sa propre procédure : pour AgentPO, son pull, ses paquets Python, `Install-Global`, ses clones et ses graphes.
6. **Le redémarrage du serveur**, toujours hors d'un run et hors des créneaux.
7. **Le diagnostic**, qui doit finir sans écart bloquant, avec un serveur qui sert la version tirée ; puis les routines nouvelles que les manifestes suggèrent, en cases à cocher.

Mes données ne bougent pas : runs, sujets, état d'iZy OS et `config.yaml` restent tels quels, sauf geste de migration annoncé et accepté. Une clé de configuration nouvelle s'ajoute sans changer les miennes. Une mise à jour interrompue se reprend avec la même phrase : le diagnostic voit où elle en est (un serveur qui sert encore l'ancienne version donne l'écart `redemarrer-serveur`).

## Le détail

- [Le diagnostic du poste](01-le-diagnostic-du-poste.md) : ce qu'il contrôle, ce qu'il rend, la table des codes de correction.
- [La procédure d'un fournisseur](02-la-procedure-d-un-fournisseur.md) : ce qu'un fournisseur (AgentPO) livre pour que la procédure d'iZy OS l'enchaîne.
- [Les commandes de la procédure](03-les-commandes-de-la-procedure.md) : `config ajouter`, `installation verifier` et `mise-a-jour`.
- [L'avis de mise à jour](04-l-avis-de-mise-a-jour.md) : la pastille de la barre haute, son panneau et la vérification quotidienne.

## Quatre règles

- **Le diagnostic ne change rien.** Il lit le poste et dit ce qui manque. Chaque écart porte la commande qui le corrige ; c'est la session qui la lance, après mon accord, puis elle relance le diagnostic. Si le même écart revient deux fois, elle s'arrête sur ce point et me dit quoi faire.
- **Aucun secret ne passe par la session.** Un login ou un jeton se tape dans un terminal à part ; la session attend « fait », puis vérifie.
- **Aucun run ne part de la session.** Elle tourne dans l'app desktop, qui ne voit pas le même `claude.exe` ni le même login que le serveur. Les runs partent du dashboard ou du Planificateur.
- **Une reprise repart du début.** Une installation interrompue se relance telle quelle : le diagnostic voit ce qui est déjà fait.

## Pourquoi un terminal à part

L'app desktop Claude est un paquet MSIX. Ce qu'une session de l'onglet Code écrit sous `AppData` va dans un dossier virtuel du paquet (`%LOCALAPPDATA%\Packages\Claude_…\LocalCache\`), que le serveur d'iZy OS, lancé par le Planificateur, ne voit pas. Claude Code installé par `npm install -g` depuis la session, `npm link` ou `claude auth login` atterriraient là. Le diagnostic le sait et propose ces gestes dans un terminal Windows ouvert depuis le menu Démarrer.
