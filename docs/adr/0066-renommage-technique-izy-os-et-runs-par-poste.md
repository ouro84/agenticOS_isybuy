# ADR-0066 — Renommage technique en izy-os et runs par poste

Statut : Acceptée · 9 décembre 2026

Issue #51 (M10), décision D422 du grilling du 9 décembre 2026 (`.paul/phases/11-partage/49-50-grilling.md`), précisée par D481 à D494 (`.paul/phases/11-partage/51-grilling.md`). Précise ADR-0018 (dossier du Planificateur), ADR-0026 (configuration et variables), ADR-0062 (convention fournisseur), ADR-0063 (procédure d'un fournisseur) et ADR-0065 (valeurs substituées au chargement), sans en changer le fond. ADR-0003 et ADR-0015 tiennent.

## Contexte

Le nom affiché est « iZy OS » depuis #31 (PR #58 et #59). L'identité technique porte encore l'ancien nom : CLI `agenticos`, 40 variables `AGENTICOS_*`, dossier de configuration `%USERPROFILE%\.agenticos\`, convention fournisseur `<fournisseur>/.agenticos/`, dossier `\AgenticOS\` du Planificateur, en-tête `X-AgenticOS`, tubes nommés `agenticos-*`, fournisseur stocké `AgenticOS` dans chaque `meta.json`, clés de navigateur `agenticos:*`, dépôt `ouro84/agenticOS_isybuy`.

D422 place ce renommage avant la première installation de Laurent : seul le poste d'Arnaud a quelque chose à migrer. La procédure d'installation (#49, ADR-0063) et celle d'AgentPO (ouro84/agentpo#239) s'écrivent ensuite directement avec les noms définitifs.

Sur le poste d'Arnaud, `runs/` (441 runs, 132 Mo) vit sous la copie OneDrive du code, qui est aussi la production. Deux postes qui écriraient dans le même `runs/` synchronisé se marcheraient dessus. Chez un nouvel utilisateur, l'installation hors OneDrive (D415) règle déjà la question.

Aucun code ne lance le binaire `agenticos` : tâches planifiées, serveur et worker appellent `node <racine>\src\cli.ts`. Le shim npm ne sert qu'au terminal.

## Décision

- **Racine `izy-os`, coupure nette** (D481, D483). Aucun ancien nom n'est lu :

  | avant | après |
  |---|---|
  | CLI `agenticos`, `bin/agenticos.js` | `izy-os`, `bin/izy-os.js` |
  | `%USERPROFILE%\.agenticos\config.yaml`, `AGENTICOS_CONFIG` | `%USERPROFILE%\.izy-os\config.yaml`, `IZY_OS_CONFIG` |
  | `AGENTICOS_*` (40 noms) | `IZY_OS_*`, même suffixe |
  | `<fournisseur>/.agenticos/` (`actions.yaml`, `INSTALL.md`, `Test-Station.ps1`), paramètre `-AgenticOS` | `<fournisseur>/.izy-os/`, paramètre `-IzyOs` |
  | dossier du Planificateur `\AgenticOS\` (et `\AgentPO\`) | `\izy-os\` seul (D484) |
  | en-tête `X-AgenticOS` | `X-Izy-Os` |
  | tubes `agenticos-*`, `%LOCALAPPDATA%\AgenticOS\locks` | `izy-os-*`, `%LOCALAPPDATA%\izy-os\locks` |
  | dépôt `ouro84/agenticOS_isybuy` | `ouro84/izy-os` (D482) |

  Laurent n'a jamais vu les anciens noms ; le poste d'Arnaud est migré en une fois. Un alias aurait doublé le code et les tests pour un seul poste.
- **Données : l'ancien nom reste lisible** (D485, D486). Les nouveaux runs écrivent le fournisseur `izy-os`. `normalizeMeta` sert un ancien `meta.json` (`AgenticOS`) sous `izy-os`, sans réécrire le fichier ; `isOsProvider` reconnaît les deux valeurs. Au premier chargement de l'interface, chaque clé de navigateur `agenticos:*` est copiée vers `izy-os:*` si la nouvelle n'existe pas, puis effacée (`web/src/storageRename.ts`).
- **`runs/` par poste** (D487). Chez Arnaud, `runsDir` vaut `%USERPROFILE%\izy\runs`, hors OneDrive ; le code, `state/` et `sujets/` restent dans OneDrive. Le dossier local `Projets\AgenticOS` garde son nom (D488) : le code ne suppose ce nom nulle part.
- **Valeurs de l'OS `{{os.runs}}` et `{{os.sujets}}`** (D491). Un manifeste de fournisseur peut citer les dossiers des runs et des sujets d'iZy OS, dans les mêmes champs et sous les mêmes formes que les valeurs de poste (ADR-0065). `loadPosteRegistry` les tire de la configuration (`runsDir`, `subjectsDir`, ou `IZY_OS_RUNS_DIR`, `IZY_OS_SUBJECTS_DIR`), pour le seul registre du poste ; ils sont validés comme un dossier et signés (ADR-0013). Dossier pas encore créé (poste neuf, avant le premier run ou le premier sujet) : l'entrée d'`add_dirs` ou d'`allowedTools` qui le cite tombe, comme pour une valeur facultative non réglée (D476), et la fiche de l'action le dit ; cité dans `skill_file`, `prompt_file`, `command`, `args` ou `prepare`, il refuse l'action. Nom inconnu, registre isolé, `{{os.…}}` dans un champ non permis : l'action est refusée. Aucune valeur ne vient d'un run (ADR-0015). Les noms `izy-os` et `AgenticOS` sont réservés à l'OS : un manifeste de fournisseur qui en prend un est refusé, car ses runs passeraient pour de la maintenance (lus d'office, masqués par défaut). Un filtre `provider=AgenticOS` (lien, préférence, `izy-os export --provider`) se lit `izy-os`. AgentPO remplace ainsi sa valeur de poste `agenticos` et ses chemins `..\AgenticOS\runs`.
- **Migration du seul poste d'Arnaud** (D489, D490, D492, D493). `scripts/Migrate-Poste-51.ps1`, idempotent, avec `-WhatIf`, refuse de tourner si un run est EN_COURS. En un créneau, après fusion des PR d'iZy OS et d'AgentPO : sauvegarde XML et désactivation des tâches, arrêt du serveur, `git pull --ff-only` des deux copies et build, déplacement de la configuration et réécriture de ses clés (`taskFolders`, `scheduleFolder`, chemins des fournisseurs, valeur `agenticos` retirée, `runsDir` et `subjectsDir` écrits en clair, ce dernier pour AgentPO qui ne suppose plus le nom du dossier), déplacement des runs, `git mv .agenticos .izy-os` dans AgentQA (commit après accord), shim npm `izy-os` posé sans `npm install`, anciens verrous retirés, tâches recréées dans `\izy-os\` (doublon désactivé supprimé), serveur relancé. Le script a été retiré du dépôt après usage (#242).

## Conséquences

- Le contrat avec un fournisseur change : `.izy-os/`, variables `IZY_OS_RUN_ID`, `IZY_OS_PREPARE_DIR`, `IZY_OS_NODE`, paramètre `-IzyOs`. AgentPO change dans une PR liée ; AgentQA et `brief-matinal` passent par le script.
- `test/fixtures/m5/` ne contient aucun des noms : un run sans déclencheur reste identique à l'octet.
- Un onglet ouvert pendant la bascule envoie encore `X-AgenticOS` : refusé jusqu'au rechargement.
- Les ADR acceptées, les sessions et les grillings gardent l'ancien nom (prose datée) ; leurs en-têtes renvoient ici.
- `scripts/Start-Server.ps1` écrit encore ses journaux dans `<racine>\state` même si `stateDir` est configuré (ADR-0026) : hors de ce renommage.
