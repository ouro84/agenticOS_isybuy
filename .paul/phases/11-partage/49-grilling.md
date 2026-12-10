# Grilling du 10 décembre 2026 — procédure d'installation guidée (#49)

Trois rounds de questions interactives, réponses d'Arnaud. Numéros pris : D495 à D504, R256 et suivants, ADR-0067. Prolonge D404 à D435 (`49-50-grilling.md`) et D460 à D472 (`223-grilling.md`).

## Faits relevés avant les questions

- **Ce qui existe déjà** (vérifié dans le code le 10 décembre 2026) : `scripts/Test-Station.ps1` et `izy-os diagnostic --json` (#223) ; `izy-os suggestions --json` (#222) ; `izy-os fournisseur accepter` (#11) ; `izy-os autonomie` (ADR-0047) ; `izy-os schedule set` (ADR-0051) ; `scripts/Install-StartupTask.ps1` (build, tâche `serveur`) ; la procédure d'AgentPO `.izy-os/INSTALL.md` et son diagnostic (ouro84/agentpo#248). Ni README, ni `INSTALL.md` à la racine d'iZy OS.
- **Aucune commande n'écrit `config.yaml`.** Seul l'humain l'édite ; la procédure d'AgentPO demande pourtant à la session d'y ajouter les valeurs de poste et le prénom (`operatorName`).
- **Un run lancé depuis la session tourne dans l'app.** `izy-os run` lancé par une session de l'onglet Code hérite du contexte MSIX : `claude.exe` et le login vus là peuvent différer de ceux du serveur (ADR-0020, `docs/pieges.md`). Les vrais runs de la fin passent donc par le serveur (dashboard) ou par le Planificateur (`Start-ScheduledTask`).
- **Diagnostic du poste d'Arnaud** (lecture seule, 10 décembre) : étage Node vert (46 actions, 0 erreur de registre, 14 tâches) ; l'étage PowerShell signale `node-modules` en écart (le `package-lock.json` de #51 est plus récent que la dernière installation des dépendances de la jonction de production).
- **Paramétrage d'AgentPO propre à l'équipe d'Arnaud** (inventaire en lecture seule) : codes d'équipe `OT|RAS` en dur, membres des équipes pour Malibou sans modèle ni contrôle, table créateur → équipe en dur, capacité des sprints versionnée, rituels et colonnes Sync PO en dur, `porteurs.md` versionné, périmètre produit non enregistré.
- **Plugins Claude Code** (doc officielle lue le 10 décembre) : un plugin porte skills, agents, hooks et scripts, mais ni `CLAUDE.md` ni règles de permissions ; ses agents perdent `permissionMode` ; il vit dans un cache recréé à chaque version, sans écriture durable ; ses skills sont préfixées par le nom du plugin. Une organisation Team ou Enterprise peut le distribuer depuis claude.ai.

## Décisions

### Round 1

- **D495** — **`config.yaml` s'écrit par une sous-commande.** `izy-os config ajouter <clé> <valeur>` : ajoute une clé absente, ne change jamais une clé déjà réglée, valide la valeur par les mêmes règles que le chargement, garde les commentaires du fichier. La session n'écrit jamais `config.yaml` elle-même. Sert aussi la mise à jour (#50, D420).
- **D496** — **Le run de fin se lance depuis le dashboard, par l'utilisateur.** La session ouvre le dashboard sur l'action désignée ; l'utilisateur clique « Lancer » et dit « fait » ; la session vérifie le run. Aucun run n'est lancé depuis la session (`izy-os run`) : il tournerait dans le contexte de l'app.
- **D497** — **La fin se prouve par une sous-commande en lecture seule.** `izy-os installation verifier --depuis <horodatage>` relit les runs exigés depuis le début de l'étape de fin et rend un code 0 seulement si tout est bon. Le garde-fou est dans le code, pas dans la consigne.
- **D498** — **Le cloud est une étape facultative d'`INSTALL.md`**, guidée geste par geste avec les commandes existantes (`izy-os cloud preparer`, `Install-RoutineTask.ps1`, `izy-os schedule`). Aucun code neuf ; la preuve relève de #227.

### Round 2

- **D499** — **Fournisseurs proposés : une table dans `INSTALL.md`** (nom, dépôt, ce qu'il apporte), présentée en cases à cocher. Le prompt reste générique ; aucun savoir métier n'entre dans iZy OS, seulement une adresse de dépôt.
- **D500** — **Une routine passe sur un verdict d'agent.** Chaque routine posée, lancée une fois par le Planificateur, passe si son run finit sur `OK`, `PARTIEL`, `A_VALIDER` ou `A_REPONDRE`. `PANNE`, `ECHEC`, `TIMEOUT` ou `ARRETE` bloquent la fin ; la session montre la cause. `sante-connecteurs` et l'action légère, elles, doivent finir sur `OK` (D426).
- **D501** — **Le commit installé, c'est `HEAD`.** Le diagnostic le rend déjà (`contexte.commit`) ; la mise à jour (#50) le note avant son `git pull`. Aucun fichier d'installation.

### Round 3

- **D502** — **Le paramétrage d'équipe d'AgentPO se règle à l'installation, avant Laurent** : équipes et membres, sprints et capacité, rituels et colonnes Sync PO, fichiers personnels et périmètre produit.
- **D503** — **Ce paramétrage est une issue d'AgentPO** : ouro84/agentpo#249 (jalon « J4 — Partage »), qui complète l'étape « opérateur » de `.izy-os/INSTALL.md` d'AgentPO et bloque #227. #49 la cite sans la faire.
- **D504** — **AgentPO reste un clone, pas un plugin, pour #49.** Un plugin ne porterait ni le `CLAUDE.md` de règles, ni les permissions, ni un dossier stable pour le manifeste accepté, le `cwd` des runs et les sorties : un clone resterait nécessaire, et seul `Install-Global.ps1` disparaîtrait. La distribution d'organisation par claude.ai reste un atout à étudier plus tard, hors #49.

## Précisions de conception (choix courants, sans question)

- `izy-os config ajouter` : clés de premier niveau de la configuration, plus `poste.<fournisseur>.<valeur>` ; valeur passée telle quelle (texte), ou en JSON avec `--json` pour une liste ou un objet (`providerRoots`, `cloudConnectors`). Codes : 0 écrit, ou déjà réglée à la même valeur ; 3 déjà réglée à une autre valeur (rien écrit, la valeur actuelle est dite) ; 2 refus (clé inconnue, valeur invalide, fichier illisible, jamais écrasé) ; 1 écriture impossible.
- `izy-os installation verifier` : exige un run de `sante-connecteurs` fini sur `OK`, un run de l'action légère (`--action`) fini sur `OK`, et, pour chaque tâche du dossier `scheduleFolder` qui lance une action du registre, un run de cette action fini sur un verdict d'agent (D500), tous commencés après `--depuis`. Un élément sans run porte la commande qui le lance (`Start-ScheduledTask` pour une routine) ; un run en cours fait attendre. `--attendre <minutes>` relit lui-même jusqu'à la fin des runs en cours ou au délai : la session n'a pas de boucle à écrire.
- `INSTALL.md` : règle « pas de boucle » du dépôt modèle `Gathin23/cleanyourtv` : une correction qui échoue deux fois arrête la procédure sur ce point ; la session dit le constat et ce qu'il faut faire, sans improviser d'autre commande.
