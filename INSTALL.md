# Installer et mettre à jour iZy OS

Procédure suivie par une session Claude Code (onglet Code de l'app desktop Claude, ou CLI), après le prompt du [README](README.md). Elle installe iZy OS sur un poste Windows, enchaîne la procédure de chaque fournisseur choisi, pose les routines et les accords choisis, puis prouve que tout tourne. Décisions : ADR-0063 et ADR-0067, grilling `.paul/phases/11-partage/49-grilling.md`.

Une seule procédure, deux portes. Elle relit l'état réel du poste par le diagnostic. Rien d'installé : elle installe. Une installation existe : elle met à jour et répare. Pour reprendre après une coupure, on relance simplement la procédure : aucun état de session n'est gardé, chaque étape ne refait que ce que le diagnostic signale.

## Notations

- `<parent>` : le dossier choisi au prompt, hors OneDrive (`%USERPROFILE%\izy` par défaut). iZy OS et ses fournisseurs s'y installent côte à côte.
- `<racine>` : `<parent>\izy-os`, le clone d'iZy OS.
- Les commandes d'iZy OS s'écrivent `node '<racine>\src\cli.ts' <sous-commande>` : la commande courte `izy-os` n'existe qu'après le `npm link` facultatif.
- Le diagnostic du poste :

  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File '<racine>\scripts\Test-Station.ps1'
  ```

  Il est en lecture seule et rend un objet JSON au format 1 : `contexte` (racine, commit installé, app desktop, `port`, `scheduleFolder`), `controles`, `resume`. Code de sortie : 0 sans écart bloquant, 1 avec au moins un, 2 si le diagnostic n'a pas pu se faire. Contrôles et codes de correction : [Le diagnostic du poste](docs/guide/21-installer-et-mettre-a-jour/01-le-diagnostic-du-poste.md).

## Règles pour la session

- **Le diagnostic décide, la session n'improvise pas.** Chaque écart porte une `correction` : un `code`, un `mode` et, s'il y a lieu, la `commande` exacte et son `dossier`. La session ne lance que les commandes de ce fichier, d'un diagnostic ou d'une sortie d'iZy OS, telles quelles. Elle ne modifie jamais le code d'iZy OS ni celui d'un fournisseur pour faire passer un contrôle.
- **Mode `commande`** : montrer la commande et ce qu'elle change, demander l'accord, la lancer dans le `dossier` donné, puis relancer le diagnostic.
- **Mode `terminal`** : geste humain. Donner la commande à taper dans un terminal Windows ouvert depuis le menu Démarrer, hors de l'app Claude : ni dans la session, ni dans l'onglet Terminal de l'app, qui partage son contexte. Attendre « fait », puis relancer le diagnostic. Passent ainsi les connexions, les secrets et, depuis l'app desktop, tout ce qui écrit sous `AppData` (l'app est un paquet MSIX : ce qu'elle écrit sous `AppData` va dans un dossier virtuel que le serveur ne voit pas).
- **Mode `info`** : rien à lancer. Expliquer le constat et ce que l'utilisateur doit faire.
- **Un écart bloquant arrête la procédure.** Si l'utilisateur remet à plus tard le geste d'un écart bloquant, ne pas passer à l'étape suivante ni proposer de le sauter : dire que l'installation n'est pas finie, ce qui manque, et la phrase de reprise du README. Seuls les écarts facultatifs se laissent.
- **Relire avant de résumer.** Relancer le diagnostic juste avant tout résumé (fin d'étape, fin de procédure, arrêt) : un résumé ne cite que le dernier diagnostic.
- **Pas de boucle.** Si le même écart revient après sa correction lancée deux fois, s'arrêter sur ce point : dire le constat exact, ce qui a été tenté et ce que l'utilisateur peut faire, puis passer à la suite si l'écart est facultatif, ou arrêter la procédure s'il est bloquant. Ne jamais essayer une autre commande de son cru.
- **Claude ne voit jamais un secret.** Jetons, mots de passe et adresses à jeton se saisissent dans un terminal à part. Si l'utilisateur colle un secret dans la conversation, lui dire de le révoquer et d'en créer un autre.
- **`config.yaml` ne s'écrit que par la commande prévue**, `node '<racine>\src\cli.ts' config ajouter <clé> <valeur>`. Elle ajoute une clé absente et ne change jamais une clé réglée. Code 3 : la clé a déjà une autre valeur ; la montrer à l'utilisateur et ne rien remplacer. Code 2 : la valeur est refusée ; lire la raison. Code 1 : le disque a refusé l'écriture ; relancer une fois. Une valeur passe entre apostrophes, chaque apostrophe qu'elle contient doublée (`'N''Golo'`). Un entier ou un booléen prend `--json` ; une liste ou une table qui contient des textes passe par un fichier : l'écrire en UTF-8 dans le dossier temporaire, puis `config ajouter <clé> --fichier '<fichier>'` (Windows PowerShell retire les guillemets doubles d'un argument).
- **Aucun run ne se lance depuis la session** : il tournerait dans le contexte de l'app, avec un autre `claude.exe` et un autre login que le serveur. Un run se lance depuis le dashboard, par l'utilisateur, ou par le Planificateur (`Start-ScheduledTask`).
- **Rien n'est écrit à la main** dans `runs\`, `sujets\` ni `state\` d'iZy OS : seules les commandes d'iZy OS y écrivent.
- **Questions par AskUserQuestion**, avec des cases à cocher dès qu'il y a un choix. Une question porte au plus 4 options et un appel au plus 4 questions : une liste plus longue se découpe (par fournisseur, puis par sorte). Le texte libre ne sert que pour ce qu'aucune commande ni aucun connecteur ne trouve.
- **Annoncer avant d'agir** : au début, dire les grandes étapes et leur durée ; avant chaque étape, dire ce qu'elle va faire.

## Fournisseurs proposés

| Fournisseur | Dépôt | Ce qu'il apporte |
|---|---|---|
| AgentPO | `https://github.com/ouro84/agentpo` (privé) | Les actions des PO iSYBUY : refinement, specs, rituels, releases, usage, veille, suivi client, réponses aux questions PO. Sa procédure installe Python, les clones du code iSYBUY, les graphes, les jetons et la configuration du PO. |

## Choisir la porte

Lancer le diagnostic.

- Si `tache-serveur` est `ok` et que le contrôle `fournisseurs` compte au moins un fournisseur chargé, c'est la porte **mise à jour**.
- Sinon, c'est la porte **installation**.

## Porte « installation »

Dans cet ordre. Relancer le diagnostic après chaque geste.

1. **Runs cloud, oui ou non.** Demander si l'utilisateur voudra faire tourner des actions sur claude.ai, poste éteint (facultatif, réglé à l'étape 11). Si oui, le dossier d'état d'iZy OS devra vivre dans OneDrive : il se règle à l'étape 2, avant le premier démarrage du serveur. Retenir la réponse ; rien ne s'écrit encore (Node n'est peut-être pas installé).
2. **Outils et coquille.** Traiter les écarts du diagnostic dans l'ordre de sa sortie : `node`, `npm`, `git`, `dossier`, `clone`, `node-modules` (`lancer-npm-ci`), `tache-serveur` (`installer-tache-serveur` : construit le dashboard et pose la tâche `serveur`, lancée à chaque ouverture de session), `serveur` (`demarrer-serveur`), `claude` (`installer-claude`), `login` (`login-claude`, dans un terminal). Après une installation par winget, si le diagnostic dit `relancer-session`, demander à l'utilisateur de fermer la session, d'en rouvrir une et de coller la phrase de reprise du README.

   **Dossier d'état, si oui à l'étape 1** : dès que `node-modules` est `ok`, et avant `tache-serveur`, proposer `<OneDrive>\Documents\izy-os\state`, où `<OneDrive>` est `%OneDriveCommercial%` (sinon `%OneDrive%`), résolu en chemin absolu. Créer le dossier, puis :

   ```powershell
   node '<racine>\src\cli.ts' config ajouter stateDir '<OneDrive>\Documents\izy-os\state'
   ```

   Si `stateDir` est déjà réglé (code 3), ne rien changer.
3. **Le prénom.** Demander le prénom que iZy utilisera (« Bonjour Camille. ») et qui signera les réponses aux agents. Proposer le prénom du compte Windows s'il en a un (`(Get-CimInstance Win32_UserAccount -Filter "Name='$env:USERNAME'").FullName`), sinon texte libre. Puis :

   ```powershell
   node '<racine>\src\cli.ts' config ajouter operatorName '<prénom>'
   ```

4. **Fournisseurs.** Présenter la table des fournisseurs proposés en cases à cocher. Pour chaque fournisseur coché, s'il n'est pas déjà là :

   ```powershell
   git clone <dépôt> '<parent>\<nom>'
   ```

   Un dépôt marqué (privé) demande une connexion GitHub : lancé par la session, le clone échoue (« terminal prompts disabled »). Son clone est donc toujours un geste `terminal` : donner la commande, l'utilisateur la lance dans un terminal hors de l'app ; Git Credential Manager ouvre le navigateur et il s'y connecte lui-même avec le compte GitHub invité. Git garde ensuite cette connexion : la session et la mise à jour relisent le dépôt sans rien redemander. Un dépôt public se clone depuis la session. Clone en échec (« Repository not found », 404) : l'invitation manque ou n'est pas acceptée, s'arrêter et le dire ; l'invitation se demande avant l'installation. Relancer le diagnostic : le fournisseur apparaît en attente, avec `accepter-fournisseur`. Avant l'accord, lire seulement son manifeste `<parent>\<nom>\.izy-os\actions.yaml` (aucun de ses scripts ne tourne avant l'accord) et résumer : nombre d'actions, écritures hors du poste qu'il peut proposer. Demander l'accord, puis lancer la commande exacte du diagnostic. Une fois le fournisseur accepté, le contrôle `valeurs-poste` cite ses valeurs de poste pas encore en place (Python, dossiers, clones, graphes) : c'est attendu, sa procédure les met en place à l'étape 6 ; ne pas les traiter ici.
5. **Connecteurs claude.ai** (geste humain). Sur claude.ai, dans Paramètres, puis Connecteurs, brancher Notion, Atlassian et Microsoft 365, plus ceux que la procédure du fournisseur demande. Ils se vérifient à l'étape 10 par l'action `sante-connecteurs`.
6. **Procédure du fournisseur.** Pour chaque fournisseur accepté, lire `<parent>\<nom>\.izy-os\INSTALL.md` en entier et le suivre, jusqu'à ce que ses contrôles (`<nom>:…` dans le diagnostic d'iZy OS) n'aient plus d'écart bloquant. Ses valeurs de poste s'écrivent par :

   ```powershell
   node '<racine>\src\cli.ts' config ajouter poste.<nom>.<valeur> '<chemin>'
   ```

   Il rend ensuite la main ici, en disant quelle action légère lancer à l'étape 10.
7. **Redémarrer le serveur.** Seulement quand le diagnostic n'a plus d'écart bloquant, ceux du fournisseur compris. Il ne relit `config.yaml` qu'à son démarrage. La commande attend elle-même qu'aucun run ne tourne et qu'aucune tâche planifiée ne parte dans les 30 minutes, puis relance la tâche `serveur` et attend qu'il réponde :

   ```powershell
   node '<racine>\src\cli.ts' mise-a-jour redemarrer --attendre 30
   ```

   Elle n'attend la fenêtre libre que si le serveur répond : un serveur arrêté démarre tout de suite. Code 0 : c'est fait. Code 1 : la fenêtre est restée occupée (la sortie dit par quoi) ; le dire à l'utilisateur et relancer plus tard. Code 2 : relancer le diagnostic, qui dit la cause (si le serveur de ce poste sert un autre clone, la commande n'a rien touché : le dire). Puis relancer le diagnostic : il ne doit plus rester d'écart bloquant. Dire à l'utilisateur qu'au démarrage le serveur rafraîchit de lui-même l'écran « Aujourd'hui » : il lance les actions des fournisseurs qui l'alimentent (agenda, to-do, attentes), qui consomment des jetons claude.ai.
8. **Commande courte (facultatif).** Proposer `npm link` (`lancer-npm-link`), qui donne la commande `izy-os` dans un terminal. Depuis l'app desktop, c'est un geste dans un terminal.
9. **Routines et accords.** Lire ce que les manifestes suggèrent :

   ```powershell
   node '<racine>\src\cli.ts' suggestions --json
   ```

   - **Routines** : les cadences proposées (`cochee: true`) sont recommandées. Demander d'abord : toutes, au choix ou aucune ; « au choix » ouvre des cases par fournisseur, avec le libellé de la cadence. Une tâche déjà posée n'a pas de case.
   - **Accords d'autonomie** : aucun n'est recommandé. Les présenter en cases, avec la description de chacun (ce qu'il permet sans clic). Rien de coché ne veut rien dire : ne rien accorder.
   - Pour chaque case cochée, lancer sa `commande` telle quelle (`schedule set` pour une routine, `autonomie` pour un accord), en remplaçant `izy-os` par `node '<racine>\src\cli.ts'` si la commande courte n'existe pas. Relancer `suggestions` : les cases cochées doivent apparaître posées ou données.
10. **Vrais runs.** Lancer une fois l'action légère, `sante-connecteurs` et chaque routine posée, puis les vérifier.
    1. Noter l'instant de départ : `Get-Date -Format o` (noté `<départ>`).
    2. Relancer le diagnostic : code 0 exigé.
    3. Ouvrir la fiche de l'action légère dans le dashboard : `Start-Process 'http://127.0.0.1:<port>/actions/<action légère>'`. L'utilisateur clique « Lancer », puis dit « fait ».
    4. Lister ce qui reste à lancer :

       ```powershell
       node '<racine>\src\cli.ts' installation verifier --depuis '<départ>' --action '<action légère>'
       ```

       Chaque élément « à lancer » porte son geste. Une commande `Start-ScheduledTask …` (une routine) : la session la lance. Une adresse du dashboard (`sante-connecteurs` quand aucune tâche ne la porte, par exemple) : l'utilisateur ouvre la fiche et clique « Lancer » lui-même. Montrer la liste, dire que chaque run consomme des jetons claude.ai et prend quelques minutes, demander un seul accord, puis lancer les commandes et donner les adresses.
    5. Attendre la fin, sans boucle écrite par la session. La commande attend aussi un run pas encore apparu ; elle s'arrête dès que tout est bon, qu'un run a raté, ou au délai :

       ```powershell
       node '<racine>\src\cli.ts' installation verifier --depuis '<départ>' --action '<action légère>' --attendre 30
       ```

       Code 0 : l'installation est vérifiée. Code 1 : pour chaque élément « à reprendre », lire la cause du run (fiche du run dans le dashboard), corriger ce qu'elle désigne (connecteur non branché, jeton absent, valeur de poste), relancer ce seul run, puis relancer la vérification. Deux échecs du même run : appliquer la règle « pas de boucle ».
11. **Runs cloud (facultatif, si oui à l'étape 1).** Seulement si une action du registre est marquée `cloud: true`. Suivre [Faire tourner une action sur claude.ai](docs/guide/03-le-tour-des-ecrans/07-faire-tourner-une-action-sur-claude-ai.md), geste par geste :
    1. L'utilisateur crée sur claude.ai une page privée pour les dépôts et donne son adresse ; l'environnement cloud des routines (`env_…`) ; l'uuid et l'adresse de chaque connecteur de l'action. Les écrire par `config ajouter` : `cloudDropPage`, `cloudEnvironmentId`, et `cloudConnectors` par `--fichier` (la table JSON écrite d'abord dans un fichier temporaire, supprimé ensuite). Redémarrer le serveur (étape 7).
    2. Pour chaque action cloud, demander l'horaire, puis `node '<racine>\src\cli.ts' cloud preparer <action> --horaire '<cron>'`. Créer la routine sur claude.ai depuis le fichier `state\cloud\<action>.routine.json` qu'elle écrit, la relire avec l'utilisateur ; il l'approuve.
    3. Relancer `suggestions --json` : les routines `cloud-paquet` et `cloud-rapatrier` y apparaissent ; les poser comme à l'étape 9.
12. **Fin.** Ouvrir le dashboard (`Start-Process 'http://127.0.0.1:<port>/'`). Résumer : commit installé (`contexte.commit`), fournisseurs acceptés, routines posées, accords donnés, écarts facultatifs laissés et ce qu'ils coûtent. Dire qu'iZy propose dans sa bulle un tour guidé des écrans, à faire ou à remettre (D433, #226).

## Porte « mise à jour »

Elle met à jour iZy OS, puis chaque fournisseur chargé (ADR-0068). Elle ne touche jamais aux données : `runs\`, `sujets\`, `state\` et `config.yaml` restent tels quels, sauf pour un geste de migration annoncé et accepté. Elle se reprend comme l'installation : chaque commande relit l'état réel, une relance ne refait que ce qui reste.

1. **L'avis.** Lancer :

   ```powershell
   node '<racine>\src\cli.ts' mise-a-jour verifier
   ```

   Si la sous-commande est inconnue, l'installation date d'avant la porte « mise à jour ». La mettre à jour une fois par `git -C '<racine>' pull --ff-only` (s'il y a des modifications locales, voir l'étape 2), puis relire `INSTALL.md` en entier et reprendre à l'étape 1.

   Résumer l'avis à l'utilisateur, dépôt par dépôt (iZy OS, puis chaque fournisseur) : commit installé et commit distant, ce qu'apporte chaque entrée du journal des versions, chaque rubrique « Migration » annoncée. Code 1 : une mise à jour est à tirer, ou déjà tirée mais pas encore servie (l'avis dit « Mise à jour en cours » et redonne ses entrées et ses migrations) ; continuer à l'étape 2. Code 0 : tout est à jour ; passer à l'étape 8 si le serveur attend un redémarrage, sinon à l'étape 9. Code 3 : la mise à jour est bloquée (commits locaux absents de l'amont alors que l'amont a avancé, ou branche sans amont) ; le montrer à l'utilisateur, ne rien forcer et s'arrêter. Code 2 : dire la cause (réseau, accès au dépôt, dépôt illisible) et s'arrêter.
2. **Modifications locales.** Si l'avis en signale pour iZy OS, s'arrêter et les montrer. Demander à l'utilisateur ce qu'il veut en faire : les ranger lui-même, ou ne pas mettre à jour maintenant. Ne jamais les écraser, ni par `git stash` ni par `git checkout`. Une rubrique « Migration » peut dire quoi faire d'un fichier précis : la proposer alors. Les modifications d'un fournisseur se traitent dans sa procédure (étape 7).
3. **L'accord.** Demander un seul accord pour mettre à jour maintenant, ou plus tard. Dire que le dashboard ne répond plus pendant la mise à jour et que les routines restent planifiées. Dire aussi ce que montre la fenêtre de l'avis : runs en cours, prochain départ planifié.
4. **iZy OS.** Dès qu'iZy OS ou un fournisseur a une mise à jour, la commande attend une fenêtre libre (aucun run en cours, aucune tâche qui tourne ni ne part dans les 30 minutes) et arrête le serveur. Si iZy OS a une mise à jour, elle tire l'amont en avance rapide, réinstalle les dépendances si le lock a changé et reconstruit le dashboard :

   ```powershell
   node '<racine>\src\cli.ts' mise-a-jour appliquer --attendre 30
   ```

   Code 0 : c'est fait, et le serveur reste arrêté (si la sortie dit « rien à faire, serveur laissé tel quel », passer à l'étape 9). Code 1 : la fenêtre est restée occupée ; dire par quoi, puis proposer d'attendre encore (même commande) ou de reprendre plus tard avec la phrase de reprise du README. Code 3 : refus (modifications locales, branche divergente, branche sans amont) ; lire la raison et revenir à l'étape 2. Code 2 : une étape a échoué, le serveur est arrêté. Si c'est le pull, le clone peut être à moitié mis à jour : montrer `git -C '<racine>' status` à l'utilisateur, ne rien écraser et ne pas relancer ; décider avec lui. Sinon (dépendances, build), lire la sortie, corriger et relancer une fois, puis appliquer la règle « pas de boucle ». Dans tous les cas, le serveur se relance par l'étape 8.
5. **Relire la procédure.** Le pull a pu changer ce fichier. Relire `<racine>\INSTALL.md` en entier, puis reprendre à l'étape 6 de cette porte.
6. **Migrations d'iZy OS.** Prendre les rubriques « Migration » de l'avis pour iZy OS, de la plus ancienne entrée à la plus récente. Annoncer chaque geste et demander l'accord, puis le faire tel qu'il est écrit. Un geste refusé reste à faire : le dire dans le résumé de fin.
7. **Fournisseurs.** Pour chaque fournisseur de l'avis, lire `<parent>\<nom>\.izy-os\INSTALL.md` en entier. Suivre sa porte « mise à jour » (son pull, ses migrations, ses réglages) jusqu'à ce que ses contrôles (`<nom>:…` dans le diagnostic) n'aient plus d'écart bloquant. L'avis a déjà montré ses entrées : ne demander que les accords que sa procédure demande. Un fournisseur sans procédure (contrôle `<nom>:procedure`) n'est pas mis à jour : le dire. Le serveur reste arrêté pendant ce temps.
8. **Redémarrer le serveur.** Il prend ainsi le code tiré et la configuration écrite pendant la mise à jour :

   ```powershell
   node '<racine>\src\cli.ts' mise-a-jour redemarrer --attendre 30
   ```

   Mêmes codes qu'à l'étape 7 de l'installation.
9. **Réparer.** Relancer le diagnostic et traiter ses écarts comme à l'installation : tâche cassée (`reparer-tache`), dépendances, valeur de poste nouvelle (`config ajouter`, qui n'ajoute qu'une clé absente). Il ne doit plus rester d'écart bloquant. Le contrôle `serveur` doit être `ok` : le serveur sert le commit du clone.
10. **Routines nouvelles.** Lancer `node '<racine>\src\cli.ts' suggestions --json` et procéder comme à l'étape 9 de l'installation. Une routine nouvelle y apparaît `absente`, cochée ; ce qui est déjà posé ou accordé n'a pas de case.
11. **Fin.** Résumer, dépôt par dépôt : commit avant et après, entrées appliquées, migrations faites ou laissées, routines nouvelles posées, écarts facultatifs restants. Proposer d'ouvrir le dashboard (`Start-Process 'http://127.0.0.1:<port>/'`).

## Ce que la procédure ne fait pas

- Elle n'écrit rien dans Jira, Notion ni SharePoint, et ne donne aucun accord d'autonomie que l'utilisateur n'a pas coché.
- Elle ne lance aucun run depuis la session.
- Elle ne fait pas le tour des écrans : le dashboard s'ouvre à la fin et propose lui-même [le tour guidé](docs/guide/03-le-tour-des-ecrans/11-le-tour-guide.md) (#226) ; le [guide](docs/guide-utilisateur.md) décrit le reste.
