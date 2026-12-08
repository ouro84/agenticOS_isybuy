# Grilling du 8 décembre 2026 — fédération générale des manifestes fournisseurs (#11)

Questions interactives, réponses d'Arnaud. Numéros réservés : D387 à D399, ADR-0062, R215 à R222.

## Point de départ

Le chargement par `include:` existe depuis la V1 (R1). La liste des fournisseurs est écrite en dur dans le `actions.yaml` versionné du code : `../AgentPO`, `../AgentQA`, et deux fournisseurs embarqués dans le dépôt, `providers/brief-matinal` (avec le `trigger_id` et l'URL d'artefact d'Arnaud) et `providers/notion-sujets`. Un autre poste ne peut pas déclarer les siens sans modifier le code (contraire à ADR-0026). Le critère de sortie de M10 suppose qu'il le puisse.

## Décisions

- **D387** — **Liste explicite par poste** : clé `providers` de `config.yaml`, liste de chemins absolus de manifestes. La citer vaut accord. Le `actions.yaml` du code ne garde que la plomberie de l'OS et l'include de `providers/notion-sujets`.
- **D388** — **Découverte en complément** : clé `providerRoots` de `config.yaml` (liste), défaut déduit = le dossier parent de la racine du code. L'OS ne lit que `<racine>/*/.agenticos/actions.yaml`, un seul niveau, nom de fichier fixe.
- **D389** — **Accord avant chargement** : un fournisseur découvert ne charge qu'après l'accord d'Arnaud. Tant qu'il n'est pas accepté, ses actions n'existent pas.
- **D390** — **Portée de l'accord** : l'accord tient pour le couple nom du fournisseur + dossier. Une évolution du manifeste (actions, outils) ne le redemande pas ; un autre dossier du même nom le redemande.
- **D391** — **Geste** : encart « Fournisseurs à accepter » dans l'écran Actions, qui montre ce que le fournisseur déclare (actions, outils). Le bouton fait lancer `agenticos fournisseur accepter` par le serveur, via le launcher (comme `agenticos autonomie`). Le CLI marche aussi seul.
- **D392** — **Refus** : `agenticos fournisseur refuser` (et bouton) fait taire un dossier découvert (worktree, dossier de test). Réversible par `accepter`.
- **D393** — **État** : accords et refus dans `state/fournisseurs.json`, dont le seul écrivain est `agenticos fournisseur`. Le serveur n'y écrit pas.
- **D394** — **Nom** : la clé `provider:` reste facultative ; sans elle, le nom se déduit du dossier parent de `.agenticos` (comportement actuel).
- **D395** — **Fournisseur en double** (même nom vu deux fois) : la liste explicite gagne ; entre deux découverts, le premier dans l'ordre alphabétique des dossiers. La copie écartée donne un avertissement, pas une erreur.
- **D396** — **Ids d'action globaux** (inchangé) : ordre de chargement plomberie de l'OS, liste explicite, puis découverts acceptés dans l'ordre alphabétique. Un id en double garde la première déclaration et signale la suivante. Aucun préfixe : ni `runs/`, ni les tâches `\AgenticOS\`, ni `autonomie.json`, ni les corrections ne migrent.
- **D397** — **Fournisseur absent ou cassé** (dossier introuvable, manifeste invalide) : avertissement visible, ses actions disparaissent, le reste charge. La santé signale les tâches planifiées qui visent une action absente.
- **D398** — **Un seul registre** : le serveur et `agenticos run` lisent le même registre ; une tâche planifiée qui vise l'action d'un fournisseur non accepté finit comme une action inconnue. La découverte est refaite à chaque relecture du registre (ADR-0013).
- **D399** — **brief-matinal sort du dépôt** vers `%USERPROFILE%\.agenticos\fournisseurs\brief-matinal` (rien de versionné), déclaré dans la liste explicite d'Arnaud. Les ids `brief-matinal` et `brief-etat` ne changent pas : aucune tâche planifiée à migrer. La liste explicite du poste d'Arnaud déclare AgentPO, AgentQA et brief-matinal ; leurs copies découvertes sont écartées (D395).

- **D400** — **Dérive chez le fournisseur** : la clé `drift` est permise dans le manifeste d'un fournisseur chargé (explicite ou découvert accepté), résolue par rapport à ce manifeste ; le `drift` d'AgentPO quitte le `actions.yaml` du code pour `AgentPO/.agenticos/actions.yaml` (PR AgentPO). Un manifeste inclus par `include:` garde la règle actuelle (ignoré avec avertissement). Exécution du plan : sous-agents par lot, relecteur frais à chaque lot.

## Documentation attendue

ADR-0062 (fédération par poste, découverte et accord) ; PRD `docs/prd/06-26-federation-des-fournisseurs-m10.md` (R215 à R222) et mise à jour de R1 dans `06-01` ; guide `docs/guide/14-declarer-une-action` (déclarer, découvrir, accepter un fournisseur) ; `config.example.yaml` (`providers`, `providerRoots`).

## Maquette de l'encart (8 décembre 2026, validée)

Maquette : `docs/design/fournisseurs-11/maquette.html` (captures 1440 et 375 px).

- **D401** — Un fournisseur découvert déjà accepté se refuse aussi depuis l'IHM : bouton discret « Ne plus charger » sur la tête de son groupe dans l'écran Actions (le CLI accepte déjà cette cible).
- **D402** — Une copie écartée peut être refusée (« Refuser » dans la ligne discrète) pour la faire taire ; `agenticos fournisseur refuser` accepte un fournisseur `ecarte`, `accepter` le refuse toujours.
- **D403** — Le compteur de l'encart est au corps du titre, pas au grand chiffre des zones : l'encart est une décision ponctuelle.
- Revenir sur un refus passe par « Accepter… » (pas de verbe pour remettre en attente).
