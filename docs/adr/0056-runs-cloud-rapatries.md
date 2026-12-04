# ADR-0056 — Runs cloud rapatriés : paquet OneDrive, routine claude.ai préparée, dépôt dans une page, rapatriement par `--depot`

Statut : Acceptée · 4 décembre 2026

Issue #7 (M9), décisions D350 à D369 du grilling des 3 et 4 décembre 2026 (`.paul/phases/10-autonomie/7-grilling.md`), spike des mêmes jours (faits 1 à 10 du même fichier). Précise ADR-0002 et ADR-0009 (un seul chemin d'exécution), ADR-0003 (fichiers = vérité), ADR-0005 (contrat de CR), ADR-0018 (le Planificateur fait foi), ADR-0020 (connecteurs), ADR-0050 (garde-fous) et ADR-0053 (sujets actifs), sans les remplacer ; dans le cadre d'ADR-0001 (coquille neutre) et d'ADR-0026 (rien en dur).

## Contexte

Certaines actions doivent être prêtes au début de la journée : la collecte du contexte des sujets à 07:30 (#77), plus tard l'agenda et les attentes de la page « Aujourd'hui », l'analyse des pièces jointes, le relevé d'usage Datadog, des sondes. À cette heure, le poste d'Arnaud est éteint ; la tâche `\AgenticOS\` rattrape le passage à l'allumage (`StartWhenAvailable`), donc trop tard.

claude.ai sait faire tourner une routine planifiée dans le cloud, poste éteint, avec les connecteurs du compte. Le spike a établi ce qui est possible, sans rien supposer :

- une routine écrit dans la base d'une page claude.ai (`ArtifactData`) ; le poste la relit, à l'octet, par `claude -p` Haiku (`ArtifactData list` avec `out_dir`), sans recopie par le modèle ;
- **le poste ne peut rien écrire dans claude.ai sans personne devant** : `ArtifactData set` et `RemoteTrigger create` ou `update` demandent une approbation que ni `--allowedTools`, ni `--permission-mode acceptEdits`, ni un `--permission-prompt-tool` ne donnent (« requires the user to read a consent disclosure »). Le poste ne fait que lire claude.ai en autonomie ;
- le cloud lit un fichier du OneDrive de l'utilisateur par le connecteur Microsoft 365 (`read_resource`), et le télécharge à l'octet avec `?as=file` (`.json`, `.md`, `.txt`, `.csv` ; pas `.yaml`), sha256 compris ; il ne peut pas y écrire ;
- une routine de type code déballe un paquet téléchargé, lit un SKILL.md, lance un script Python du paquet et dépose son résultat (spike 2, 35 s) ;
- `allowed_tools` ne bride pas une routine cloud ; `permitted_tools`, par connecteur, est accepté par l'API ;
- GitHub n'est pas une voie : le compte est personnel, et au partage d'iZy OS (M10) d'autres utilisateurs ne pourraient pas lier leur claude.ai à ce compte.

## Décision

### Le second chemin est un import, pas une exécution (D350, D357)

Rien ne s'exécute en parallèle sur le poste. Le travail tourne sur claude.ai ; le poste **rapatrie** un compte rendu déjà produit. Le rapatriement crée un run ordinaire par le CLI (`agenticos run <action> --depot …`, `createRun`), dont le worker ne lance aucun agent : le CR déposé est son message final, suivi du même traitement qu'un run local (verdict par la ligne `STATUT:`, blocs `questions`, `pieces`, `propositions`, caches de rôle, résumé, « À décider », toast, gestes d'autonomie). ADR-0002 tient : tout run du poste naît par `createRun` dans le CLI et finit par le worker ; le serveur observe les fichiers.

### Éligibilité : opt-in du fournisseur et règles de l'OS (D362, D367)

- Le manifeste du fournisseur marque l'action `cloud: true` : il répond de sa compatibilité (Linux, pas de PowerShell, connecteurs seuls). Ce lot marque la seule `collecte-contexte` d'AgentPO.
- iZy OS vérifie au chargement, sinon l'action est écartée avec sa raison (R4) : runner `claude` ; `mcp: claudeai` ; au moins un outil, et chaque outil de `allowedTools` est un outil de connecteur claude.ai (`mcp__claude_ai_<Connecteur>__<outil>`), `ArtifactData` exclu ; sans `prepare`, `add_dirs`, `outputs`, `declenche` ni `proposable_tools` ; sans `agent` (la fiche reste sur le poste), `contexte_sujet` (les pièces jointes aussi) ni `corrections` ; aucun paramètre obligatoire sans défaut. Un skill du fournisseur (`skill_file`, ou `skill` qui nomme un dossier de `<cwd>/.claude/skills/`) voyage dans le paquet ; un skill de plugin est refusé, le cloud ne connaît pas les plugins du poste (`src/cloud/eligibility.ts`).
- Configuration : `cloudDropPage` (adresse de la page de dépôt) absente = déport coupé, `cloud: true` ignoré sans erreur. `cloudDrivePath` (chemin du dossier d'état vu du OneDrive, déduit de `stateDir` par défaut), `cloudConnectors` (connecteurs attachés à la routine), `cloudEnvironmentId` et `cloudModelIds` complètent le corps de la routine.

### Le paquet : seul canal du poste vers le cloud (D354, D366, D369)

- `agenticos cloud paquet` écrit, pour chaque action éligible, `state/cloud/<action>.json` dans le dossier synchronisé, par écriture atomique. Seul écrivain : cette commande.
- Contenu (`schemaVersion: 1`) : `action`, `construitLe`, `source` (dépôt du fournisseur, référence, commit), `modele`, `stdin` (la consigne complète, composée par le même code que `runClaude` : préambule, fragments de rôle, ligne des outils proposables, consigne, bloc des sujets actifs), `systemPrompt` (prompt système ajouté d'un skill, sinon `null`) et `fichiers` (chemin relatif, contenu, sha256 : fichiers du skill et ses scripts).
- La consigne et les fichiers du fournisseur sont lus sur sa branche principale (`git show origin/HEAD:<chemin>` après un `git fetch` sans échec bloquant), jamais sur une branche de travail de sa copie OneDrive. Un fournisseur hors git : copie de travail, avec un avertissement dans le paquet.
- Le bloc des sujets actifs est celui d'ADR-0053, calculé à la construction. Un `{{now}}` restant dans la consigne rend l'action inéligible au paquet (l'instant serait celui de la construction).
- Construction une fois par jour par la tâche `\AgenticOS\cloud-paquet` (action de l'OS `cloud-paquet`, runner `script` `scripts/Invoke-CloudPack.ps1`, installée à 16:00 : 18:00 laisse dehors ceux qui ont fini leur journée, la pause de midi heurte les créneaux `\AgentPO\` de 12:45 ; l'heure est celle de la tâche, que le Planificateur garde, sans clé de configuration), et à la demande (`agenticos cloud paquet`, depuis une session Claude). Le paquet porte sa date ; le run rapatrié l'affiche.

### La routine : préparée par iZy OS, créée avec Arnaud, elle fait foi (D352, D355, D359, D363, D368)

- `agenticos cloud preparer <action> --horaire "<min> <h> <jdm> <mois> <jds>"` écrit `state/cloud/<action>.routine.json` : nom `iZy OS · <action>`, `cron_expression` `CRON_TZ=Europe/Paris <horaire>`, modèle (id complet tiré de `cloudModelIds`), environnement cloud par défaut, connecteurs déduits de `allowedTools` avec `permitted_tools` = les seuls outils déclarés, et le prompt mince tiré de `prompts/cloud-routine.md` (chemin du paquet, page de dépôt, nom de l'action). Ce prompt ne change pas quand la consigne ou les sujets changent.
- Arnaud crée ou met à jour la routine depuis une session Claude, qui lui montre le corps avant l'envoi (approbation de `RemoteTrigger`). iZy OS n'écrit jamais dans claude.ai.
- La routine fait foi, comme le Planificateur (ADR-0018) : iZy OS la retrouve par son nom et lit son horaire, son état et ses passages au rapatriement. Rien n'est recopié sur le poste. La collecte tourne du lundi au vendredi à 07:30, heure de Paris.
- Microsoft 365 n'a que des droits de lecture ; Notion est borné à ses outils de lecture déclarés.

### Le prompt de la routine (contrat cloud)

Dans l'ordre : trouver le OneDrive (`read_resource drive:///users/me`), télécharger le paquet (`?as=file`), vérifier son sha256 et ceux de ses fichiers par un script Python, déballer dans un dossier de travail ; appliquer `stdin` (et `systemPrompt`) avec les seuls outils de l'action, comme le ferait `claude -p` sur le poste ; puis déposer **un** document dans la collection `depots` de la page ; effacer ses propres dépôts de plus de 30 jours (D360) ; finir sur le compte rendu comme message final (secours de D350). Paquet introuvable ou sha256 faux : dépôt `STATUT: PANNE — paquet …`, sans rien lancer.

Document déposé : id `<action>--<AAAAMMJJTHHMMSSZ>` (heure UTC du départ), données `{ schemaVersion: 1, action, debut, depose, paquet: { construitLe, sha256 }, cr }`. `cr` est le compte rendu complet, ligne `STATUT:` en tête (ADR-0005).

### Le rapatriement (D350, D356, D358, D361)

- Action de l'OS `cloud-rapatrier` : runner `claude`, Haiku, `mcp: claudeai`, `allowedTools: [ArtifactData, RemoteTrigger]`, rôle `fournit: depots` (une seule action). Sa consigne (`prompts/cloud-rapatrier.md`) permet trois lectures et rien d'autre : `ArtifactData list` de `depots` avec `out_dir` vers le dossier `depots/` du run, `RemoteTrigger list`, et `RemoteTrigger list_runs` (première page) de chaque routine `iZy OS · `. Pas de `get_run_log` : le run d'un passage sans dépôt porte le lien de son journal sur claude.ai, ce qui suffit pour le lire. Le fragment `prompts/_depots.md`, injecté après `_statut.md`, est la seule définition du bloc `cloud` que l'agent rend (routines, passages des 7 derniers jours) ; l'analyseur `src/cloud/retrieve.ts` le revalide comme une donnée non fiable. Le worker calcule le dossier `depots/` depuis l'identifiant du run et ouvre l'écriture de ce seul dossier ; l'agent ne recopie rien. Lecture silencieuse sur OK seulement (R183) : un PARTIEL (routines non lues, ou un compte rendu qui ne revient pas) reste visible, comme un échec.
- En fin de run (OK ou PARTIEL), avant d'écrire l'issue du run, le worker écrit `cloud.json` dans le dossier du run (les routines `iZy OS · *` lues : action, horaire, active, prochain passage, dernier passage, pour la fiche de l'action) puis traite les dépôts. Le nom de fichier est filtré avant toute lecture : action `cloud: true` du registre, départ (porté par l'id) de moins de 30 jours, la fenêtre du ménage de la routine. Les dépôts déjà rapatriés sont sautés (une lecture de `runs/`, fermée sur échec comme ADR-0050), les plus récents passent d'abord, cinq au plus par action et par vérification : les autres attendent la suivante. Chaque fichier retenu est relu (320 Ko au plus), revalidé (forme, `cr` de 256 Ko au plus, `action` égale au préfixe de l'id) et lancé, un par un : `agenticos run <action> --depot <idRapatriement>:<idDépôt>`. Un lancement refusé hors doublon, un registre ou un `runs/` illisible font finir le rapatriement en PARTIEL, avec la liste sous « Rapatriements en échec » : un compte rendu perdu ne passe pas pour une vérification silencieuse.
- Un dépôt écarté à la relecture (forme, taille) n'est pas perdu en silence : il donne, une fois, un run PANNE cause « dépôt écarté », par le chemin du passage sans dépôt (`passages/<idDépôt>.json` avec son `motif`). Un dépôt au nom valide, même écarté, couvre son passage : celui-ci ne donne pas en plus un « dépôt absent ».
- Paquet introuvable ou altéré au passage : la routine dépose quand même son CR PANNE, `paquet` à null ; iZy OS le rapatrie comme les autres.
- `--depot` : ids validés par motif, fichier relu depuis le dossier du run de rapatriement (chemin déduit des ids, jamais d'un `meta.json`), revalidé. Sous le verrou de la file : un run de la même action portant ce `cloud.depot`, créé dans les 90 jours : refus, code 4 (« Doublon ») ; `runs/` illisible en entier : refus, code 5. Puis `createRun` : `meta.cloud = { depot, debut, depose, paquet: { construitLe, sha256 }, rapatrieDe }`, dépôt copié en `depot.json`. Exclut `--replay-of`, `--questions-from`, `--declencheur` et les paramètres.
- Un passage de routine fini des 7 derniers jours (la portée de `list_runs` ; un week-end y tient) sans dépôt dans sa fenêtre (`debut` entre la création du passage et son dernier événement) est décrit par le worker du rapatriement dans `passages/<idSession>.json` de son dossier de run, puis donne `agenticos run <action> --passage <idRapatriement>:<idSession>` : run PANNE, cause « dépôt absent », rapport = statut, début et fin du passage, et lien de son journal sur claude.ai. Même clé, même refus en doublon. Un passage au statut « en cours » (running, pending, queued…) n'est pas jugé : son dépôt peut encore arriver.
- Un run rapatrié est un run planifié (D271) : ni plafond, ni pause, ni marque « Auto ». Seul garde-fou propre : un dépôt ou un passage n'est rapatrié qu'une fois.
- Tâche `\AgenticOS\cloud-rapatrier` : à l'ouverture de session et à 07:45 en jours ouvrés (`Install-RoutineTask.ps1 -At 07:45 -Weekdays -AtLogOn`, deux options ajoutées au script). Bouton « Rapatrier » : `POST /api/runs` de l'action, route existante. Chaque vérification coûte environ 0,014 $.

### Interface (D365)

Maquette `docs/design/cloud-7/`, validée le 4 décembre 2026 avant de coder.

- Historique : marque « Cloud » sur la ligne (contour et nuage : une provenance, ni une couleur de statut ni la plaque d'« Auto »). L'heure du run est son départ sur claude.ai, sa durée va du départ au dépôt ; un passage sans dépôt n'a pas de durée. En tête d'écran, l'état de la dernière vérification et le bouton « Rapatrier ».
- Page du run : rangées « Exécution » (« Dans le cloud, sur claude.ai », nom de la routine), « Paquet » (date, empreinte de 12 caractères) et « Rapatrié » (heure, lien vers le run de rapatriement).
- Fiche d'une action `cloud: true` : le bloc « Routine cloud » remplace « Planification » (la routine fait foi, pas une tâche du poste). Il montre l'état lu au dernier rapatriement (active, désactivée, pas de routine, pas encore lue), l'horaire en clair, le prochain et le dernier passage, l'âge du paquet (avertissement au-delà de 36 h ou sans paquet), la marche à suivre quand la routine manque, et « Rapatrier ».
- « Rapatrier » lance l'action de rapatriement par `POST /api/runs`. Pendant la vérification, un anneau fixe aux couleurs EN_COURS, jamais une roue qui tourne (DESIGN.md) ; un doublon (409) suit le run déjà en cours.
- Le serveur garde la vue d'un run local à l'octet : la clé `cloud` n'apparaît que sur un run rapatrié.

### Santé

`cloudDropPage` posée et aucun rapatriement OK depuis 48 h : avertissement `cloud-rapatriement`. Routine d'une action `cloud: true` introuvable ou désactivée au dernier rapatriement : avertissement `cloud-routine:<action>`. Les deux sont classés « Runs cloud » dans l'encadré de santé.

## Écarté

- **Entrées dans la page claude.ai** (D351) : le poste ne peut pas y écrire sans personne devant (fait 6).
- **Consigne figée dans le prompt de la routine** : les sujets vieilliraient entre deux sessions avec Arnaud.
- **Clone GitHub du fournisseur** (fait 10) : compte personnel, intransmissible au partage.
- **Plugin d'organisation** : refonte des chemins d'AgentPO, republication à chaque changement, non prouvé dans une routine.
- **Skills du compte claude.ai** : une copie à tenir à jour à la main.
- **Rapatriement toutes les 15 minutes** : 60 vérifications par jour pour un gain de quelques minutes.
- **Run cloud à part** : un second format de run, un second affichage.
- **Lire le seul journal de la routine** : condensé, conservation inconnue ; il reste le secours.
- **Pause et plafond sur une routine** (D358) : un départ décidé à l'avance, comme une tâche planifiée (ADR-0050).

## Conséquences

- Le poste n'écrit jamais dans claude.ai. Le cloud n'écrit que dans sa page de dépôt ; il lit le OneDrive, ne l'écrit pas.
- Les données qui partent dans le cloud : la consigne du fournisseur, ses fichiers de skill, le bloc des sujets actifs (titres, clés Jira, liens), comme pour un run local qui les envoie au modèle. Elles restent dans le OneDrive de l'utilisateur et dans sa page privée.
- Un utilisateur futur (M10) refait trois gestes : page de dépôt, routine approuvée en session, `cloudDropPage`. Rien ne dépend du compte d'Arnaud.
- Une action sans `cloud: true` et un run sans `--depot` ni `--passage` restent identiques à l'octet (`test/fixtures/m5/`).
- Le CR rapatrié est un texte d'agent, comme celui d'un run local : mêmes analyseurs, mêmes revalidations (ADR-0015). Un run rapatrié ne relit pas la consigne du registre : son instantané dit seulement « consigne du paquet du … » ; la routine a exécuté celle du paquet.
- La routine a plus de pouvoirs qu'un run local de la même action. L'environnement cloud par défaut donne Bash, le réseau, et les connecteurs de la routine bornés par `permitted_tools` ; Microsoft 365 y est ajouté pour `read_resource` (le téléchargement du paquet), qui lit tout le OneDrive. Une consigne détournée (un mail lu par la collecte, par exemple) pourrait s'en servir. Parade : un environnement sans réseau sortant (`cloudEnvironmentId`), à créer une fois sur claude.ai ; la routine ne garde alors que ses connecteurs.
- Le paquet n'est pas signé : son sha256 vérifie la copie, pas l'auteur. Quiconque écrit dans `state/cloud/` du OneDrive change la consigne de la routine. Le risque est accepté : le code de production d'iZy OS et les consignes des fournisseurs vivent déjà dans ce même OneDrive.
- L'écriture du rapatriement (`Edit` borné au dossier `depots/` de son run) suit la règle de permission de Claude Code ; une règle `ask` ou `deny` plus large du poste l'emporte (piège connu). Elle se prouve par un run réel : `permission_denials` vide dans le CR.
- Un flot de documents déposés dans la page (ou un ménage de routine en panne) ne lance que cinq runs par action et par vérification ; un dépôt de plus de 30 jours n'est plus jamais relu.
- Coût : un paquet par jour (aucun modèle), deux ou trois rapatriements Haiku par jour, le run cloud lui-même sur le compte claude.ai.
- La routine du spike (`trig_01TChs9xTUiRvu48hGsqxWUF`, `trig_01HkNdjBbPyvd3KvCatfh2W6`, déjà passées) et la page « iZy OS — retours cloud (spike) » restent pour les essais ; Arnaud peut les supprimer sur claude.ai.
