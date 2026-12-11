# iZy OS (izy-os)

Cockpit local d'Arnaud pour lancer, suivre et relire ses agents Claude (AgentPO, specsReader, refinement, brief…). Un seul utilisateur, sur son PC Windows. Le produit tient en une boucle : **lancer → suivre en direct → relire le CR → valider ou relancer**.

## Où lire quoi

Les docs sont volumineuses (guide 220 Ko, ADR 570 Ko) : ne jamais lire un document entier. Partir du sommaire ou de `graphify query`, chercher la section par `Grep`, puis lire seulement le fichier ou la plage de lignes utile. Une exploration large passe par un sous-agent, qui rend sa conclusion.

- `docs/PRD.md` : sommaire du PRD, avec les exigences (R1, R2…) que porte chaque fichier de `docs/prd/` (cadre et concepts, une section d'exigences par fichier, format du manifeste dans `06-01`). Lire la section concernée avant toute fonctionnalité nouvelle.
- `docs/roadmap.md` : jalons M0 à M5 et critères de sortie. Lire pour savoir ce qui est dans le périmètre du jalon en cours.
- `docs/adr/` : décisions d'architecture, une par fichier. Lire l'ADR concernée avant de toucher à l'exécution des runs, au stockage, aux statuts, aux permissions ou à la stack. Toute décision structurante nouvelle donne une nouvelle ADR (numéro suivant, format contexte / décision / conséquences) ; une ADR remplacée passe au statut « Remplacée par NNNN ».
- `docs/guide-utilisateur.md` : sommaire du guide ; le contenu est dans `docs/guide/`, un fichier par chapitre ou par section (écrans, lancer, relire, décider, sujets, déclarer une action…). Tenir à jour le fichier concerné dans le même commit que tout changement visible ; un chapitre nouveau prend un fichier et une ligne au sommaire.
- `docs/sessions/` : état des lieux de fin de session (ce qui a été fait, où en est le projet, ce qui reste).
- `README.md` et `INSTALL.md` : prompt court et procédure d'installation guidée (#49, ADR-0067), suivie par une session Claude Code chez un autre PO ; sa porte « mise à jour » passe par `izy-os mise-a-jour` (#50, ADR-0068).
- `CHANGELOG.md` : journal des versions, lu par la mise à jour d'un poste installé (#50, ADR-0068).
- `docs/bascule-routines.md` : procédure pour passer une routine AgentPO d'`Invoke-Routine.ps1` à `izy-os run` (M5, R23). Geste d'Arnaud : runs réels et tâches planifiées.
- `docs/pieges.md` : pièges vérifiés du poste et de Claude Code, une section par piège (index plus bas).
- `.paul/` : état du jalon et du plan en cours (méthode PAUL, comme AgentPO). `STATE.md` garde le présent ; ce qui est achevé part dans `.paul/archive/STATE-historique.md`.
- GitHub : repo public `ouro84/izy-os` (ancien nom `agenticOS_isybuy`, redirigé), projet [« AgenticOS — Roadmap »](https://github.com/users/ouro84/projects/9) (vues Kanban et Roadmap). Un jalon de la roadmap = un milestone GitHub.

## Traçabilité des sessions

Chaque session de travail est tracée dans une issue du repo :

1. En début de session, retrouver l'issue du travail en cours (`gh issue list`) ou en créer une, rattachée au milestone du jalon et ajoutée au projet. La passer en « In progress ».
2. En fin de session, mettre l'issue à jour avant de rendre la main : un commentaire qui dit ce qui a été fait, ce qui reste, les décisions prises et les blocages ; le statut dans le projet (« In progress », « Stand by » avec la raison, ou « Done » et issue fermée).

Statuts du kanban : Backlog, In progress, Stand by, Done.

Ajouter une issue au projet par `gh project item-add 9 --owner ouro84 --url <issue>` puis régler le statut par `gh project item-edit` : l'option `--project` de `gh issue create` a échoué sans erreur visible le 8 octobre 2026.

## Invariants

Ces règles viennent des ADR ; elles tiennent tant que l'ADR source n'est pas remplacée.

- **Coquille neutre** (ADR-0001) : l'OS contient de la plomberie, jamais de savoir métier. Les consignes et les skills restent chez leur fournisseur (AgentPO en premier) ; le manifeste pointe vers elles.
- **Un seul chemin d'exécution** (ADR-0002, précisé par ADR-0009) : tout run, manuel ou planifié, passe par le CLI `izy-os run`, qui tourne en process détaché et écrit dans `runs/<id>/`. Le serveur lance le CLI et observe les fichiers ; il ne garde aucun état qu'il ne puisse relire au démarrage.
- **Fichiers = vérité** (ADR-0003) : pas de base de données. Le dossier est synchronisé par OneDrive ; un index se reconstruit en mémoire.
- **Le serveur n'écrit rien dans `sujets/`** (ADR-0029, ADR-0032, ADR-0037, ADR-0044) : `sujet.yaml` vient de `sujet new` puis d'Arnaud, sauf la seule ligne `notion`, écrite par `izy-os sujet lier`, et les ajouts à `documents` ainsi que le dossier `pj/` (fichiers déposés), écrits par `izy-os sujet attach` ; le dépôt transite par un dossier temporaire hors de `sujets/` ; `etapes.json` (marques d'étape) a pour seul écrivain `izy-os sujet marquer`, que le serveur lance par le launcher.
- **Autonomie** (ADR-0047) : `state/autonomie.json` a pour seul écrivain `izy-os autonomie`, que le serveur lance par le launcher. Un geste automatique part du worker en fin de run, par `izy-os continue --auto`, qui revérifie tout sous le verrou et fait foi. Aucun outil proposable n'est accordé sans l'accord enregistré pour cette action et cet outil ; un geste automatique ne laisse aucune marque `qualite`. Run de déclencheur (ADR-0050) : `izy-os run --declencheur <source> --evenement <clé>` contrôle pause, clé (90 jours, une par action), plafond `autoRunsPerDay` et lecture complète de `runs/` sous le verrou de la file, avant `createRun` (codes 4 et 5) ; `declencheur` de `meta.json` a pour seul écrivain `createRun`, ni source ni clé ne vont à l'agent ; un run sans `--declencheur` reste identique à l'octet (`test/fixtures/m5/`). Une cible de `declenche` ne déclare pas `proposable_tools` : la sonde est refusée au chargement ; une sonde reçoit `--disallowedTools` pour Bash, PowerShell, Edit, Write, NotebookEdit, WebFetch, WebSearch, Agent et Task qu'elle ne déclare pas, car elle hérite sinon des règles `allow` du poste (ADR-0054).
- **Runs cloud** (ADR-0056) : le poste n'écrit jamais dans claude.ai. Le cloud lit le paquet `state/cloud/<action>.json`, dont le seul écrivain est `izy-os cloud paquet`, et dépose dans la page `cloudDropPage`. Un run rapatrié naît par `izy-os run <action> --depot <idRapatriement>:<idDépôt>` ou `--passage <idRapatriement>:<idSession>`, lancé par le worker de l'action `fournit: depots` en fin de run ; `cloud` de `meta.json` a pour seul écrivain `createRun`. Le dépôt est relu par un chemin déduit des ids, jamais d'un `meta.json`, et revalidé (ADR-0015). Une action sans `cloud: true` et un run sans `--depot` ni `--passage` restent identiques à l'octet.
- **Fournisseurs** (ADR-0062) : `state/fournisseurs.json` a pour seul écrivain `izy-os fournisseur`, que le serveur lance par le launcher ; un fournisseur découvert ne charge qu'accepté ; seul son manifeste est lu avant l'accord ; le registre du poste passe par `loadPosteRegistry`.
- **Valeurs de poste** (ADR-0065) : une valeur `{{poste.nom}}` vient de la clé `poste` de `config.yaml` (passée par `loadPosteRegistry` au seul registre du poste) ou du défaut du manifeste, jamais d'un run ; elle est validée (chemin à lettre de lecteur, sans `"*?<>|{}[](),`) et substituée au chargement, dans les seuls champs `allowedTools` (entre les parenthèses d'une règle), `add_dirs`, `skill_file`, `prompt_file`, `command`, `args`, `prepare` (`command`, `args`) et `outputs` (en tête d'un glob seulement : le dossier devient une racine déclarée, `Action.outputRoots`, jamais écrite dans un meta.json ; ADR-0070). Un manifeste sans `poste:` ni `{{poste.…}}` reste identique à l'octet. Les valeurs de l'OS `{{os.runs}}` et `{{os.sujets}}` (ADR-0066) suivent les mêmes règles ; elles viennent de `IZY_OS_RUNS_DIR` et `IZY_OS_SUBJECTS_DIR`, sinon de `runsDir` et `subjectsDir` de la configuration, pour le seul registre du poste ; un dossier pas encore créé fait tomber son entrée d'`add_dirs` ou d'`allowedTools` et refuse l'action ailleurs. Les noms de fournisseur `izy-os` et `AgenticOS` sont réservés à l'OS.
- **Noms techniques** (ADR-0066) : `izy-os` partout (CLI, `%USERPROFILE%\.izy-os\`, `IZY_OS_*`, `<fournisseur>/.izy-os/`, `\izy-os\`, `X-Izy-Os`) ; aucun ancien nom `agenticos` n'est lu, sauf la valeur de fournisseur `AgenticOS` des anciens `meta.json` et les clés `agenticos:*` du navigateur, reprises une fois. `runs/` est propre à chaque poste, hors synchronisation.
- **Configuration du poste** (ADR-0067) : `config.yaml` a pour seul écrivain programmatique `izy-os config ajouter`, qui ajoute une clé absente sans jamais changer une clé réglée ; l'humain l'édite aussi à la main ; le serveur n'y écrit rien. La procédure d'installation (`INSTALL.md`) ne lance aucun run depuis la session : les runs de fin passent par le dashboard ou le Planificateur, et `izy-os installation verifier` les juge.
- **Mise à jour** (ADR-0068) : `izy-os mise-a-jour` ne tire qu'en avance rapide, jamais par-dessus des modifications locales ; l'arrêt du serveur, le pull et `npm ci` n'ont lieu que dans une fenêtre libre (aucun run local, aucune tâche qui tourne ni ne part dans les 30 minutes). `izy-os-mise-a-jour.json`, dans le dossier git du clone, a pour seul écrivain `appliquer` et n'est effacé que par `redemarrer` ; c'est une donnée relue (deux sha). `/api/health` rend le commit servi et l'empreinte de la racine, jamais un chemin.
- **Avis de mise à jour** (ADR-0069) : le serveur ne fait que lire (`git fetch`, qui n'écrit que dans `.git`, et `git status --no-optional-locks`), en arrière-plan, au démarrage puis toutes les `updateCheckHours` heures ; aucune requête n'attend la lecture, et seule la dernière vue reste en mémoire, recalculable depuis `.git` (date de `FETCH_HEAD`). Il ne lance jamais `mise-a-jour appliquer` ni `redemarrer` : l'avis donne la phrase de la porte « mise à jour ». Les textes des CHANGELOG distants sont des données (ADR-0015).
- **Pièces produites** (ADR-0070) : `meta.outputs` a pour seuls écrivains le worker en fin de run et `izy-os pieces rattraper` ; le serveur n'y écrit rien. Les racines d'ouverture sont le `cwd` et les `outputRoots` de l'action du registre courant (glob d'`outputs` à valeur de poste), jamais d'un `meta.json` ni d'un CR ; l'instantané de `meta.json` ne les écrit pas. Un run sans pièce hors `cwd` reste identique à l'octet.
- **Suivi post-livraison** (ADR-0057) : `<sujet>/suivi.json` a pour seul écrivain `src/subjects/followup.ts`, appelé par le worker en fin de run de l'action `fournit: releves` et par `izy-os sujet suivi clore` (que le serveur lance par le launcher). Le bloc `releves` est une donnée non fiable, revalidée à l'écriture et à chaque relecture ; les écarts affichés sont calculés par le code, jamais demandés au modèle. Une action sans `fournit: releves` ni `contexte_sujets: suivis` reste identique à l'octet.
- **Contrat de CR** (ADR-0005, complétée par ADR-0025 pour `A_REPONDRE` et le bloc `questions`) : chaque run finit sur un statut parmi ceux de l'ADR. Le préambule `_statut.md` injecté par l'OS est la seule définition du format attendu des agents.
- **Permissions** (ADR-0006, précisée par ADR-0014 et ADR-0015) : un run hérite du `.claude/settings.json` de son `cwd`, des `allowedTools` et des `add_dirs` de son action ; l'élargissement passe uniquement par « Autoriser et continuer », borné aux `proposable_tools` du manifeste. `bypassPermissions` et `--dangerously-skip-permissions` restent hors du code.
- **Rien de non fiable dans une ligne de commande** (ADR-0015) : le compte rendu d'un agent, un `meta.json` ou un `marks.json` relus sont des données modifiables. Une règle d'outil, un dossier, un modèle passés à `claude` viennent du registre ; un instantané relu est revalidé avant usage. Exceptions du modèle (ADR-0042) : `modelChoice` relu, revérifié contre la liste fermée, et, pour une suite autorisée sous fiche, le modèle relevé sur le parent, revérifié au motif. Le dossier préparé (ADR-0019) se déduit de l'identifiant du run, jamais d'un `meta.json`.
- **Réseau** : le serveur écoute sur `127.0.0.1` seulement.
- **Rien en dur** (ADR-0026) : aucun chemin, port, nom de personne, dossier de fournisseur ni emplacement d'outil dans le code ; tout passe par `src/config.ts` (`%USERPROFILE%\.izy-os\config.yaml`, `IZY_OS_CONFIG`), avec un défaut neutre ou déduit de la racine du code, et `config.example.yaml` à jour.

## Pièges connus de l'environnement

Détail dans `docs/pieges.md`, une section par piège : la lire avant de toucher au sujet.

- Consigne de `claude -p` : toujours par l'entrée standard, jamais en argument.
- `claude.exe` : ordre de recherche du runner, jamais `claude.cmd`.
- PowerShell 5.1 : `ConvertFrom-Json $texte` puis `foreach`, pas de tube.
- Permissions Claude Code : `Edit(dossier/**)`, `Bash(...)` ne couvre pas `PowerShell`, `ask` l'emporte ; prouver par un run réel.
- Suite de tests : 2 min 30 à 6 min, à lancer seule, veille bloquée (commande PowerShell vérifiée dans la section).
- Test hors `node --test` : lit la vraie configuration du poste.
- Serveur isolé de vérification : lance de lui-même les rôles to-do, agenda et attentes avec les vrais fournisseurs.
- Scripts lancés par le serveur ou un worker : jamais `detached: true` sur `powershell.exe` ; preuve par tâche planifiée.
- Toast : coupé dans les tests (`IZY_OS_TOAST_FORCE=1`), script en ASCII, `\z` en regex.
- Modèle d'un run : ordre de choix, `meta.model`, `meta.costByModel`.
- `claude -p --agent` : nom de fiche, plafond d'outils, reprise.
- Commandes en `claude -p` : `cd "<cwd>" && powershell -NoProfile -File …` dans `Bash`.
- App desktop MSIX : `AppData` virtualisé ; reproduire depuis une tâche planifiée.
- OneDrive : `node_modules` de la production en jonction hors OneDrive ; un `npm install` dedans bloque la synchro.
- Démarrage de `claude` lent : verrou sur `~\.claude.json`, runs sans hooks, ni `--bare` ni `--safe-mode`.
- `CLAUDE_CODE_OAUTH_TOKEN` : ni connecteurs ni plugins ; retiré pour `mcp: claudeai`.
- Outils Artifact : coupés en `claude -p`, `CLAUDE_CODE_ARTIFACT=1`.
- Écriture sur claude.ai en `claude -p` : approbation impossible ; le poste ne fait que lire, une routine se crée en session.
- `args` d'un `.ps1` : par position.

## Conventions

- Docs, commentaires de haut niveau et messages de commit en français ; identifiants de code en anglais.
- Stack : Node 24 + TypeScript (types retirés nativement côté serveur), Hono, React + Vite + Motion + cmdk + Radix (ADR-0007). La direction visuelle passe par le skill `/impeccable:impeccable` (plugin `impeccable`), jamais par l'ancienne copie `/anthropic-skills:impeccable`.
- Le style compte autant que la fonction : une interface terne est un défaut produit, pas un détail (voir PRD, section « Expérience »).
- CI locale avant tout push (règle d'Arnaud du 24 novembre 2026, #32) : `npm run ci` (typecheck, suite complète lancée seule et veille bloquée, build) doit être vert avant chaque `git push`. Une passe rouge évitable gaspille des minutes GitHub Actions Windows (comptées double tant que le repo était privé). Une PR de docs seules (`docs/`, `.paul/`, `*.md`) ne lance pas de CI (`paths-ignore` du workflow). La CI ne tourne que sur les PR, jamais sur un push dans `main` : une PR n'est donc fusionnée qu'à jour de `main` et avec sa CI verte. Regrouper : une PR par lot de travail, corrections de revue comprises dans le même push, jamais une PR par petit correctif (18 passes en 5 h le 24 novembre : trop).
- Journal des versions (D421, D509) : toute PR qui change le comportement d'un poste installé ajoute son entrée en tête de `CHANGELOG.md`, `## AAAA-MM-JJ (#n)`, avec les rubriques « Ajouts », « Changements » et, si un poste existant a un geste à faire, « Migration ». Une migration ne cite que des commandes existantes, et un état ne se réécrit que par son seul écrivain (ADR-0068). Un test vérifie le format, pas la présence de l'entrée.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
