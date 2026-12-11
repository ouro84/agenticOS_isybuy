# Journal des versions d'iZy OS

Ce que change chaque mise à jour pour un poste déjà installé. La porte « mise à jour » d'`INSTALL.md` le lit par `izy-os mise-a-jour verifier`. Celle-ci rend les entrées publiées depuis le commit installé, et chaque rubrique « Migration » à part, avec les entrées du journal de chaque fournisseur. La session les résume, puis annonce chaque geste de migration et ne le fait qu'après l'accord de l'utilisateur (ADR-0068).

Une entrée par livraison (PR fusionnée qui change le comportement), la plus récente en haut, titrée `## AAAA-MM-JJ (#n)`. Trois rubriques sont possibles, dans cet ordre :

- « Ajouts » : ce qui apparaît ;
- « Changements » : ce qui se comporte autrement ;
- « Migration » : les gestes à faire sur un poste existant, numérotés. Ils ne citent que des commandes qui existent (`izy-os config ajouter`, une sous-commande ou un script livré avec la PR). Un état à réécrire passe par son seul écrivain. Les dossiers `runs\`, `sujets\` et `state\` ne se touchent que par une migration annoncée et acceptée.

Le journal commence avec la porte « mise à jour » (#50).

## 2026-12-11 (#253)

Dans l'agenda de l'Accueil, une réunion préparée ouvre son fichier d'une icône, et deux réunions le même jour ne partagent plus leur support.

### Ajouts

- Une icône du fichier (PPT ou DOC) à côté du titre d'une réunion dont la préparation est prête, y compris quand le brouillon n'est pas encore relu dans « À décider ». Un clic ouvre le fichier dans l'application associée.
- Un lien « Pièces » sur la ligne de la réunion : la liste des fichiers du run et de ceux dont il descend, avec « Ouvrir » et « Afficher dans l'explorateur », lue à l'ouverture seulement.

### Changements

- L'échéance d'une action peut être un jour et une heure, `AAAA-MM-JJ_HHMM` (le jour seul reste valable). Quand le run porte une heure, il n'est relié qu'à la réunion qui commence à cette heure : deux réunions le même jour n'ont plus le même support. « Préparer » envoie le jour et l'heure de la réunion si le motif du paramètre d'échéance l'accepte, le jour seul sinon.
- Le support d'une réunion dont le dernier run est une suite sans fichier propre ouvre le fichier du run le plus proche dont elle descend.
- « Ouvrir le support » affiche, en cas d'échec, une phrase précise (indisponible, introuvable, refusé) et non plus le texte brut de l'erreur.

### Migration

1. Facultatif, pour un fournisseur qui prépare des réunions : déclarer `echeance: <param>` sur un paramètre dont le `pattern` accepte `AAAA-MM-JJ_HHMM`, et lui faire envoyer le jour et l'heure de la réunion. Sans cette déclaration, le support reste relié au jour seul, comme avant. Les runs déjà lancés avec la date seule restent reliés au jour.

## 2026-12-11 (#250)

Les fichiers produits d'un run : ceux qu'il écrit hors de son dossier de travail, et ceux des runs dont une suite descend.

### Ajouts

- Pièces hors du dossier de travail : un glob d'`outputs` peut commencer par une valeur de poste (`{{poste.nom}}/*.pptx`). Le dossier de la valeur devient un dossier de plus que l'action déclare ; ses fichiers modifiés pendant le run entrent dans « Fichiers produits », avec les gardes habituelles. Un dossier absent ne refuse pas l'action et ne donne aucune pièce. Les dossiers se lisent dans le registre configuré au moment où le run se termine : s'il est illisible ou si l'action en a disparu, le run finit normalement, sans pièce hors du dossier de travail.
- Une suite montre aussi les pièces des runs dont elle descend, groupées par run d'origine (« Ce run » d'abord, 10 groupes et 50 pièces héritées au plus). Un fichier cité par plusieurs runs de la lignée n'apparaît qu'une fois, sous le run le plus proche.
- La section « Fichiers produits » est aussi dans l'item « À décider » (brouillon, révision, recette), sous le résumé du compte rendu.
- `izy-os pieces rattraper <id>` : relève les pièces d'un run fini qui n'en a pas, dans la fenêtre de ce run (début à fin, 2 secondes de marge), sur le registre actuel.

### Migration

1. Facultatif, pour un fournisseur dont une action écrit hors de son dossier de travail : déclarer la valeur de poste du dossier, puis `outputs: ['{{poste.nom}}/*.ext']` dans l'action. Sans cette ligne, rien ne change.
2. Pour qu'un run ancien montre ses pièces après cette déclaration : `izy-os pieces rattraper <id>` (une commande par run ; elle refuse un run qui a déjà des pièces).

## 2026-12-11 (#251)

### Changements

- README, guide et `INSTALL.md` : le dépôt d'AgentPO est privé, seul celui d'iZy OS est public. L'invitation de collaborateur sur `ouro84/agentpo` se demande avant l'installation ; son clone est un geste dans un terminal, connexion GitHub par Git Credential Manager.

## 2026-12-11 (#227)

Corrections de la première passe d'installation sur un poste vierge (Windows Sandbox).

### Changements

- Diagnostic : une valeur de poste pas encore en place (valeur requise non réglée, dossier pas créé, clone pas fait) passe dans `valeurs-poste`, comptée une fois par fournisseur, en écart facultatif ; le contrôle `registre` ne la compte plus et n'accuse plus le manifeste du fournisseur. Une valeur refusée ou une faute du manifeste reste une erreur du registre.
- Diagnostic : le contrôle `login` ne dit « valide » que sur un verdict daté du serveur. `/api/health` rend `claude.loginCheckedAt`. Un serveur démarré avant l'installation de `claude`, ou un login absent, est relu toutes les 30 secondes au lieu de 5 minutes, pendant 15 minutes.
- Diagnostic : `installer-node`, `mettre-a-jour-node` et `installer-git` passent par `--source winget` (sans source, winget peut échouer sur le Microsoft Store, code 59).
- README et `INSTALL.md` : les dépôts d'iZy OS et d'AgentPO sont publics, aucun compte GitHub n'est demandé.
- `INSTALL.md` : clone d'un fournisseur en geste terminal quand GitHub demande une connexion ; terminal hors de l'app, onglet Terminal de l'app compris ; un écart bloquant remis à plus tard arrête la procédure ; diagnostic relancé avant tout résumé ; les valeurs de poste d'un fournisseur fraîchement accepté se règlent par sa procédure ; le serveur lance de lui-même les actions de l'écran « Aujourd'hui » à son démarrage.

## 2026-12-10 (#225)

iZy OS signale lui-même qu'une nouvelle version d'iZy OS ou d'un fournisseur est publiée.

### Ajouts

- Pastille « Mise à jour » dans la barre haute : elle apparaît quand iZy OS ou un fournisseur a des commits à tirer, ou quand une mise à jour tirée n'est pas encore servie. Elle prend l'accent d'alerte quand une migration est annoncée.
- Panneau de l'avis : commits à tirer, résumé de chaque livraison nouvelle du journal des versions, migrations en entier, modifications locales, et la phrase à coller dans Claude Code pour lancer la mise à jour.
- « Vérifier maintenant », dans le panneau et dans la palette (« Vérifier les mises à jour »).
- Le serveur lit l'avis (`git fetch` en lecture seule) 30 s après son démarrage, puis une fois par jour : `GET /api/mise-a-jour`, `POST /api/mise-a-jour/verifier`.
- Clé de configuration `updateCheckHours` (24 par défaut, 0 coupe l'avis) : aucune ligne à ajouter pour garder le défaut.

## 2026-12-10 (#50)

Mise à jour par la même procédure que l'installation, avec un journal des versions.

### Ajouts

- `CHANGELOG.md` : ce journal.
- `izy-os mise-a-jour verifier` : l'avis commun, en lecture seule. Il donne les commits installé, servi et distant, les entrées publiées depuis le commit installé et leurs migrations, pour iZy OS et pour chaque fournisseur chargé. Il dit aussi les modifications locales, une mise à jour tirée pas encore servie et la fenêtre (runs en cours, prochain départ planifié).
- `izy-os mise-a-jour appliquer` : dès qu'iZy OS ou un fournisseur a une mise à jour, dans une fenêtre libre (aucun run en cours, aucune tâche qui tourne ni ne part dans les 30 minutes), elle arrête le serveur, fait l'avance rapide sur l'amont, lance `npm ci` si le lock a changé, puis le build. Elle refuse s'il y a des modifications locales, une branche divergente ou une branche sans amont.
- `izy-os mise-a-jour redemarrer` : elle relance la tâche `serveur` et attend qu'il serve le commit du clone ; la fenêtre n'est gardée que si le serveur répond.
- `/api/health` rend `commit`, le commit que le serveur sert, lu à son démarrage, et `empreinte`, celle de sa racine.
- Diagnostic : l'écart `redemarrer-serveur` apparaît quand le serveur sert un autre commit que le clone (mise à jour pas encore redémarrée).
- `scripts/Install-Dependencies.ps1` : `npm ci` qui garde intacte une jonction `node_modules`.

### Changements

- `INSTALL.md` : la porte « mise à jour » est complète. Elle enchaîne l'avis, l'accord, `appliquer`, la relecture de la procédure, les migrations, la procédure de chaque fournisseur, le redémarrage, le diagnostic et les routines nouvelles. À l'étape 7 de l'installation, le serveur redémarre par `mise-a-jour redemarrer`.
- Diagnostic : la correction `lancer-npm-ci` passe par `scripts/Install-Dependencies.ps1`.
- Une installation d'avant cette version n'a pas `mise-a-jour` : elle se met à jour une fois par `git pull --ff-only`. La procédure qu'elle relit ensuite a la porte complète.
