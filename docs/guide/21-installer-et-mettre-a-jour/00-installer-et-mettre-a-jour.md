# Installer et mettre à jour

iZy OS s'installe et se met à jour par une seule procédure, versionnée dans le dépôt (ADR-0063). On la suit depuis une session Claude Code, dans l'onglet Code de l'app desktop ou dans le CLI. La session relit d'abord l'état réel du poste avec le diagnostic : sur un poste vierge, elle installe ; sur un poste déjà installé, elle met à jour et répare les écarts.

La procédure elle-même (`INSTALL.md` et le prompt du README) arrive avec #49, la porte « mise à jour » et le journal des versions avec #50. Ce chapitre décrit déjà ce sur quoi elles reposent :

- [Le diagnostic du poste](01-le-diagnostic-du-poste.md) : ce qu'il contrôle, ce qu'il rend, la table des codes de correction.
- [La procédure d'un fournisseur](02-la-procedure-d-un-fournisseur.md) : ce qu'un fournisseur (AgentPO) livre pour que la procédure d'iZy OS l'enchaîne.

## Trois règles

- **Le diagnostic ne change rien.** Il lit le poste et dit ce qui manque. Chaque écart porte la commande qui le corrige ; c'est la session qui la lance, après mon accord, puis elle relance le diagnostic.
- **Aucun secret ne passe par la session.** Un login ou un jeton se tape dans un terminal à part ; la session attend « fait », puis vérifie.
- **Une reprise repart du début.** Une installation interrompue se relance telle quelle : le diagnostic voit ce qui est déjà fait.

## Pourquoi un terminal à part

L'app desktop Claude est un paquet MSIX. Ce qu'une session de l'onglet Code écrit sous `AppData` va dans un dossier virtuel du paquet (`%LOCALAPPDATA%\Packages\Claude_…\LocalCache\`), que le serveur d'iZy OS, lancé par le Planificateur, ne voit pas. Claude Code installé par `npm install -g` depuis la session, `npm link` ou `claude auth login` atterriraient là. Le diagnostic le sait et propose ces gestes dans un terminal Windows ouvert depuis le menu Démarrer.
