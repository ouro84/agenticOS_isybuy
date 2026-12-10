# ADR-0067 — Procédure d'installation guidée : prompt court, écriture de la configuration et preuve de fin

Statut : Acceptée · 10 décembre 2026

Porte « mise à jour » complétée par ADR-0068 (#50) ; l'étape 7 redémarre le serveur par `izy-os mise-a-jour redemarrer`.

Issue #49 (M10). Décisions D495 à D504 du grilling du 10 décembre 2026 (`.paul/phases/11-partage/49-grilling.md`), qui appliquent D404 à D409, D412, D413, D415 à D417, D425, D426 et D429 (`49-50-grilling.md`). S'appuie sur ADR-0063 (procédure versionnée et diagnostic), ADR-0062 (fédération), ADR-0064 (suggestions), ADR-0065 (valeurs de poste) et ADR-0047 (autonomie). Respecte ADR-0001 (coquille neutre), ADR-0002 (un seul chemin d'exécution), ADR-0015 (rien de non fiable en ligne de commande) et ADR-0026 (rien en dur).

## Contexte

ADR-0063 a posé la forme : un prompt court, une procédure versionnée à deux portes, un diagnostic en lecture seule qui donne chaque commande de correction. Il restait à écrire la procédure elle-même, et trois trous sont apparus en la déroulant sur le code du 10 décembre 2026 :

- La procédure doit régler `config.yaml` (le prénom, les valeurs de poste du fournisseur, les clés du cloud), mais aucune commande n'écrit ce fichier. Laisser le modèle l'éditer, c'est risquer une indentation fausse, un chemin mal cité ou une clé déjà réglée écrasée, surtout à la mise à jour.
- La fin exige de vrais runs (D426). Or un run lancé depuis la session de l'onglet Code hérite du contexte MSIX de l'app desktop : son `claude.exe` et son login ne sont pas ceux du serveur (ADR-0020). Un run réussi depuis la session ne prouverait rien sur le poste.
- « Tout est vert » se juge sur plusieurs runs de sortes différentes. Laissé au modèle, ce jugement peut se tromper ou boucler.

## Décision

### Le prompt et la procédure (D412, D499)

- Le README porte le prompt à coller : vérifier Git (et le proposer par winget), demander le dossier (`%USERPROFILE%\izy` par défaut, hors OneDrive), cloner `izy-os`, puis lire et suivre `INSTALL.md`. Il porte aussi la phrase de reprise, qui sert à la mise à jour. Il ne nomme ni personne ni chemin de poste.
- `INSTALL.md`, à la racine, est la procédure : règles de conduite, porte « installation » en douze étapes, porte « mise à jour » préparée pour #50. Ses règles reprennent le dépôt modèle `Gathin23/cleanyourtv` : le diagnostic décide, aucune commande de son cru, pas de boucle (deux échecs du même écart arrêtent ce point), preuve après chaque geste, reprise par relecture de l'état réel.
- Les fournisseurs proposés sont une table d'`INSTALL.md` (nom, dépôt, apport), présentée en cases à cocher. L'OS ne connaît qu'une adresse de dépôt, aucun savoir métier.

### L'écriture de la configuration (D495)

- `izy-os config ajouter <clé> <valeur> [--json]` est le seul écrivain programmatique de `config.yaml`. Il ajoute une clé absente (une clé écrite sans valeur compte comme absente) et ne change jamais une clé réglée : code 3 et la valeur actuelle, rien d'écrit. La valeur passe par la règle du chargement (`checkConfigValue`) ; une valeur de poste (`poste.<fournisseur>.<valeur>`) passe en plus la forme d'ADR-0065 et doit exister sur le disque. La valeur réglée et la nouvelle se comparent après la même normalisation qu'au chargement (chemin résolu, nom sans espaces autour) ; une valeur mal typée est un refus, pas un conflit. Le document YAML est modifié en place : commentaires et autres clés restent. Un fichier illisible, en UTF-16 ou non UTF-8 n'est jamais écrasé (code 2). Une liste ou une table qui contient des textes passe par `--fichier <valeur.json>` : Windows PowerShell 5.1 retire les guillemets doubles d'un argument passé à un programme.
- L'humain reste libre d'éditer le fichier à la main. Le serveur n'y écrit toujours rien.

### Les vrais runs (D496, D497, D500)

- Aucun run ne se lance depuis la session. L'action légère se lance depuis le dashboard, par l'utilisateur ; les routines, par le Planificateur (`Start-ScheduledTask`) ; `sante-connecteurs` par sa tâche, sinon depuis le dashboard. Tous passent donc par le serveur ou le Planificateur, hors de l'app (ADR-0002).
- `izy-os installation verifier --depuis <horodatage> --action <action légère> [--attendre <minutes>] [--json]`, en lecture seule, juge les runs commencés depuis le début de l'étape : `sante-connecteurs` et l'action légère finis sur `OK` (D426) ; pour chaque tâche active de `scheduleFolder` qui lance une action, un run fini sur `OK`, `PARTIEL`, `A_VALIDER` ou `A_REPONDRE` (D500). Un élément sans run, ou raté, porte son geste (commande du Planificateur, ou adresse de sa fiche dans le dashboard). `--attendre` relit lui-même toutes les 15 s tant qu'un run tourne ou n'est pas encore apparu : la session n'écrit pas de boucle. Codes : 0 vérifiée ; 1 pas encore (run absent, en cours, raté, routine dont l'action n'est plus au registre, Planificateur illisible ou `scheduleFolder` absent des dossiers lus) ; 2 erreur d'usage, dont un `--action` absent du registre. La cause d'un run, relue d'un `meta.json`, s'affiche sur une ligne, sans caractère de contrôle et bornée (ADR-0015).

### Le cloud et l'état (D498)

- L'étape cloud reste facultative et finale, avec les commandes existantes. Seule sa question vient en tête : le dossier d'état doit vivre dans OneDrive pour le cloud (D415). Il s'écrit à l'étape des outils, dès que Node et `node_modules` sont là et avant la tâche `serveur` : avant que le serveur n'y écrive.

### Hors de cette décision (D501 à D504)

- Le commit installé est `HEAD`, que le diagnostic rend déjà : aucun fichier d'installation.
- Le paramétrage d'équipe d'AgentPO (équipes, membres, sprints, rituels, périmètre) se règle à l'installation, mais dans la procédure d'AgentPO : ouro84/agentpo#249.
- AgentPO reste un clone à côté d'iZy OS. Un plugin Claude Code ne porterait ni son `CLAUDE.md`, ni ses permissions, ni un dossier stable pour le manifeste accepté et le `cwd` des runs.

## Conséquences

- Deux sous-commandes nouvelles : `src/config-add.ts` et `src/station/install-check.ts`, avec leurs tests ; `checkConfigValue` exporté de `src/config.ts`.
- Une procédure de fournisseur règle ses valeurs de poste par `izy-os config ajouter`, et désigne l'action légère que la procédure d'iZy OS fait lancer à la fin.
- La preuve sur poste vierge (Windows Sandbox, puis chez Laurent) relève de #227 : `winget` depuis l'app, connexion GitHub par Git Credential Manager depuis l'app, création de la routine cloud depuis la session.
- `INSTALL.md` cite uniquement des sous-commandes existantes et n'écrit `config.yaml` que par `config ajouter` : un test le vérifie, avec l'absence de nom de personne et de dossier de profil.
