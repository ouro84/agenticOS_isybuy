# ADR-0051 — Écriture des tâches planifiées par `agenticos schedule` : modèles de fréquence, périmètre `\AgenticOS\<action>`, reprise des tâches héritées

Statut : Acceptée · 2 décembre 2026

Issue #75 (M9), design du grilling du 25 novembre 2026 (corps de l'issue, remplace #10) et décisions D271, D279 à D284 du grilling du 2 décembre 2026 (commun avec #45). Précise ADR-0004 (le Planificateur reste l'ordonnanceur ; `schedule sync` abandonné) et ADR-0018 (lecture, rapprochement par le nom), dans le cadre d'ADR-0015 (rien de non fiable dans une ligne de commande) et d'ADR-0026 (rien en dur). Plan : `.paul/phases/10-autonomie/75-planifier-PLAN.md`.

## Contexte

Arnaud veut planifier une action, ou changer sa fréquence, sans ouvrir le Planificateur de tâches Windows. Aujourd'hui l'OS lit les tâches (ADR-0018) et n'en écrit aucune. Sur le poste : cinq tâches `\AgentPO\` qui lancent déjà `agenticos run` (seul leur dossier reste à basculer), dont `fin-de-sprint`, une semaine sur deux ; sous `\AgenticOS\`, `sante-connecteurs`, `prune` (nommée autrement que son action `prune-runs`) et `serveur` (hors registre).

## Décision

### Le Planificateur reste la vérité, le CLI son seul écrivain

- **`agenticos schedule set|enable|disable|delete|reprendre <action>`** est le seul code qui écrit une tâche. Le serveur ne garde rien : il lit le Planificateur (ADR-0018) et lance la commande.
- **Lancée comme `agenticos autonomie`** (D284) : par le launcher et la porte `LaunchGate`, sans dossier `runs/`, réponse en quelques secondes. Après un succès, le serveur relance aussitôt la lecture du Planificateur (cache d'ADR-0018 périmé, événement `rescan`).
- Routes : `POST /api/schedule/:actionId` avec `{ op: 'set', modele, params }`, ou `{ op: 'enable' | 'disable' | 'delete' | 'reprendre' }`. Supprimer demande un second clic dans l'interface.
- **Écriture par un PowerShell à script fixe**, comme la lecture : `powershell.exe` par son chemin absolu, script constant en `-EncodedCommand`, données validées passées en JSON sur l'entrée standard (`Register-ScheduledTask`, `Enable-`, `Disable-`, `Unregister-ScheduledTask`). Jamais `detached` (CLAUDE.md). La fonction d'écriture est injectable : les tests ne touchent jamais le Planificateur du poste.
- Verrou nommé `schedule` (ADR-0011) autour de toute écriture : deux commandes sur le poste ne se croisent pas.
- Codes : 0 fait, 1 échec technique (PowerShell, verrou), 2 usage ou précondition, message « Planification impossible : <raison> ».

### La ligne de commande de la tâche (ADR-0015)

- Même forme que les tâches du poste : `<SystemRoot>\System32\conhost.exe --headless "<node>" "<racine>\src\cli.ts" run <action> [--<paramètre> <valeur>]...`.
- `<node>` : `process.execPath` du CLI (chemin absolu) ; `<racine>` : racine du code (`AGENTICOS_ROOT`) ; `<SystemRoot>` : variable d'environnement. Rien en dur (ADR-0026).
- `<action>` : identifiant lu au registre (`ID_PATTERN`), jamais du texte saisi tel quel.
- **Paramètres** (D283) : une action se planifie si chacun de ses paramètres est facultatif. Pour un paramètre facultatif de type `string` qui déclare un `pattern`, le formulaire peut choisir une valeur ; elle doit valider le motif du manifeste en entier **et** `^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$` (ni espace, ni guillemet, ni tiret en tête). Une valeur égale au défaut ne s'écrit pas. Les autres paramètres facultatifs (sans motif, `text`, `path`, `questions`) prennent toujours leur défaut. Une date laissée vide veut dire « prochaine séance non passée » : c'est le fournisseur qui la résout (ADR-0001, D281). À l'exécution, `agenticos run` revalide tout comme pour un lancement à la main.
- Une action à paramètre obligatoire, ou de runner `cloud-trigger`, ne se planifie pas.

### Les modèles de fréquence (D279, D280)

| Modèle | Saisie | Déclencheur natif |
|---|---|---|
| Quotidien | heure `HH:MM` | quotidien, tous les jours |
| Jours ouvrés | heure | hebdomadaire, lundi à vendredi |
| Hebdomadaire | un jour au moins, heure, toutes les N semaines (N de 1 à 4) | hebdomadaire, intervalle N |
| Toutes les N heures | N de 1 à 23, plage `HH:MM` à `HH:MM` (début avant fin, même jour), tous les jours ou jours ouvrés | quotidien ou hebdomadaire lundi à vendredi, répétition `PT<N>H` sur la durée de la plage |

- Heure à la minute près, de `00:00` à `23:59` (D279). Le CLI refuse tout le reste (code 2) ; le formulaire n'offre que ces champs.
- **Un modèle se reconnaît à la lecture** : une tâche dont l'unique déclencheur, actif, sans date de fin ni délai aléatoire, a l'une de ces formes est « dans les modèles », et le formulaire s'ouvre sur ses valeurs. Sinon elle est « hors modèles ».
- Le champ `schedule` d'un manifeste, s'il existe, ne sert que de valeur proposée au formulaire quand aucune tâche n'existe. Il ne se synchronise pas.
- **Réglages de la tâche**, comme celles du poste : session interactive de l'utilisateur courant, privilèges limités, rattrapage d'un passage manqué (`StartWhenAvailable`), départ permis sur batterie, une seule instance (`IgnoreNew`), durée limite = délai de l'action plus 15 minutes, description « Créée par iZy OS (agenticos schedule) ».

### Le périmètre modifiable

- Le dossier écrit est `scheduleFolder` de la configuration, `\AgenticOS\` par défaut (nouvelle clé, `config.example.yaml`). Il doit figurer dans `taskFolders`.
- **Une tâche est modifiable** si elle vit dans ce dossier, porte le nom d'une action planifiable du registre, a un déclencheur dans les modèles et une action de la forme écrite plus haut (`run <son nom>`, paramètres permis). Sinon elle s'affiche en **lecture seule**, avec sa raison : `heritee` (dossier hérité, « à reprendre »), `hors-modeles` (libellé lu du déclencheur), `commande` (ligne de commande d'une autre forme), `non-planifiable`.
- Le CLI relit la tâche avant toute écriture et refuse ce qui n'est pas modifiable : le jugement du serveur ne fait pas foi.
- Une tâche dont le nom n'est pas une action du registre (`serveur`, `prune`) n'est jamais touchée.
- `set` crée la tâche si elle n'existe pas. Il refuse si une tâche active du même nom existe dans un autre dossier de `taskFolders` : il faut d'abord la reprendre ou la désactiver, sans quoi l'action partirait deux fois.

### Reprendre une tâche héritée (D282)

- `agenticos schedule reprendre <action>` lit la tâche du même nom dans un autre dossier de `taskFolders` (`\AgentPO\` aujourd'hui). Si son déclencheur est dans les modèles et sa commande lance `run <action>`, il crée `<scheduleFolder><action>` avec le même modèle et les mêmes paramètres, relit la tâche créée, puis **désactive** l'ancienne, sans la supprimer ni la modifier autrement.
- Création ratée ou relecture différente : rien n'est désactivé. Désactivation ratée : la nouvelle tâche est désactivée aussi, et l'erreur le dit (jamais deux tâches actives).
- Désactiver est le seul geste de l'OS sur une tâche hors de `scheduleFolder`.

### Côté fournisseurs (D281)

`product-rituels` d'AgentPO résout déjà une date vide (« la prochaine séance de l'agenda, à défaut le prochain jour du rituel »). Il précise « non passée » : la séance du jour compte si elle n'a pas commencé, une séance tenue renvoie à la suivante. Les libellés `depart` de `rituel-sync-po`, `rituel-refinement-pm` et `rituel-sprint-planning` le disent. Rien dans l'OS ne sait ce qu'est une séance.

### Frontière avec #45 (D271)

Un run lancé par une tâche planifiée n'est pas automatique : ni plafond, ni clé d'événement, ni pause (ADR-0050).

### Écarté

- **`agenticos schedule sync` depuis le manifeste** (#10) : deux vérités.
- **Grille fermée au quart d'heure** (D279) : Arnaud préfère la minute.
- **Tâches hors modèles modifiables par import XML** : la ligne de commande ne serait plus prouvée par le code.
- **Écriture comme un run dans `runs/`** (D284) : trop lourd pour un changement de planning.
- **Supprimer la tâche héritée à la reprise** : désactiver suffit et se défait d'un clic dans le Planificateur.

## Précisions de réalisation

Ce que le code fait de plus ou de plus précis que les décisions ci-dessus :

- **Une plage de répétition dure au moins N heures** : le Planificateur refuse une durée plus courte que l'intervalle. Le modèle « toutes les N heures » exige donc `fin - début >= N h` en plus de `début < fin`.
- **Hebdomadaire du lundi au vendredi, chaque semaine** devient « jours ouvrés » à la validation : c'est le même déclencheur, et une relecture le reconnaît ainsi.
- **`set` et `enable` refusent** quand une tâche active du même nom existe dans un autre dossier de `taskFolders` (l'action partirait deux fois). L'ADR ne le disait que de `set`.
- **Reprise, relecture différente** : l'ancienne tâche reste active, et la tâche créée est désactivée (jamais deux tâches actives). Désactivation de l'ancienne ratée : la nouvelle est désactivée aussi.
- **Reconnaissance d'une commande** : l'emplacement de `node` et du `cli.ts` n'est pas comparé à la lettre (une copie du code ou un Node mis à jour ne rend pas la tâche illisible) ; il est réécrit à la prochaine écriture. Conhost, la forme `run <action>` et chaque jeton de paramètre restent contrôlés strictement.
- **Garde d'écriture** : `runScheduleOp` refuse toute écriture hors de `scheduleFolder` ; la seule exception est la désactivation de l'ancienne tâche pendant `reprendre`.
- **Relecture après écriture** : `refreshFresh()` attend la lecture en vol (commencée avant l'écriture, donc périmée) puis en lance une neuve.
- **Corps de la requête** : `{ op: 'set', modele: { type, ... }, params? }`, `modele` ayant exactement les clés du modèle (`heure`, `jours`, `semaines`, `heures`, `debut`, `fin`). Corps limité à 4 Ko.
- **Interface** : le bloc importe les modèles purs de `src/schedule/models.ts` (sans dépendance Node) pour valider le formulaire et calculer l'aperçu avec les mêmes règles que le serveur. C'est la seule exception à « le front n'importe rien de `src/` » (généralisée par ADR-0060 : le contrat `src/contract/` s'y ajoute).
- **Revue du 3 décembre 2026.**
  - **Une tâche se rattache à une action par son nom OU par sa commande** (`run <action>`). Même dossier, autre nom (`\AgenticOS\prune` lance `run prune-runs`) : lecture seule, raison `autre-nom` (« Planifiée par la tâche <chemin>, gérée hors de la fiche. »), pas de reprise ; `set`, `enable` et `reprendre` sont refusés (code 2) tant qu'elle est active, ce qui évite deux rétentions par nuit. Autre dossier, quel que soit le nom : `heritee`, reprenable ; la nouvelle tâche prend le nom de l'action.
  - **Préférence de la fiche** : la tâche de `scheduleFolder` au nom de l'action passe avant celles des autres dossiers, même désactivée (sinon la fiche proposerait une reprise que le CLI refuse).
  - **`enable` réécrit toute la tâche** (commande, principal, réglages du poste ; réglage et paramètres reconnus ; `enabled: true`) : une commande reconnue d'un autre Node ou d'une autre copie du code ne repart pas telle quelle. La vue expose `commandForeign` (vrai quand node ou `cli.ts` lus diffèrent du poste), sans les chemins : `/api/actions` ne porte aucun chemin de lecteur (garde de `test/server.test.ts`).
  - **Ordre de `reprendre`** : créer la nouvelle désactivée, la relire, désactiver l'ancienne, activer la nouvelle, relire. Un échec ou une relecture différente à l'une de ces étapes redésactive la nouvelle et réactive l'ancienne (seule exception à « désactiver est le seul geste hors de `scheduleFolder` » : la réactivation de l'ancienne, retour arrière). Ancienne déjà désactivée : la nouvelle reste désactivée.
  - **Échéance globale de 100 s** du CLI, sous les 120 s du launcher : chaque lecture et écriture passe par elle, la commande sort en code 1 avec un message explicite avant le kill ; le plan ne laisse jamais deux tâches actives, même interrompu.
  - **Premier passage** : `StartBoundary` est le prochain passage strictement futur du modèle (jamais l'heure déjà passée d'aujourd'hui, que `StartWhenAvailable` rattraperait aussitôt). Toutes les N semaines : la phase de l'ancre lue est gardée (décalage d'un multiple de N semaines) ; sans ancre, le premier passage est le prochain jour choisi. Toutes les N heures : l'heure du déclencheur reste le début de plage (la relecture la reconnaît ainsi), le jour est le premier jour concerné dont le début est à venir ; les créneaux restants du jour de création ne sont pas rattrapés.
  - **Garde de test** : `powerShellWriter` et le lecteur réel du Planificateur refusent de s'exécuter sous `node --test` (`NODE_TEST_CONTEXT`), sauf `AGENTICOS_SCHEDULER_REAL=1`, que rien ne pose.
  - **Relecture en échec après une écriture réussie** : la route rend 200 avec `stale: true` ; la fiche dit « Enregistré ; relecture du Planificateur en attente. »
  - **Interface** : la relecture périodique ne réinitialise ni pendant une écriture ni quand le brouillon diffère du réglage lu ; la confirmation de suppression est un groupe nommé, focus sur « Supprimer la tâche » puis rendu au bouton déclencheur.
- **Aperçu** : les semaines d'un intervalle se comptent à partir du lundi de la semaine du jour d'ancrage de la tâche lue (vérifié sur la tâche réelle `fin-de-sprint`). Une plage « toutes les N heures » compte sa fin comme un passage. Le Planificateur fait foi pour le prochain passage réel.

## Conséquences

- ADR-0004 : `schedule sync` n'aura pas lieu ; le CLI `schedule` le remplace. ADR-0018 : la lecture expose en plus le déclencheur, la commande et l'état « modifiable ou lecture seule » de chaque tâche, toujours par la commande fixe.
- La lecture doit rendre le déclencheur et l'action de chaque tâche : le script de lecture constant s'enrichit, sans donnée nouvelle en argument.
- Une valeur de paramètre choisie au formulaire entre dans la ligne de commande d'une tâche : bornée par le motif du manifeste et par un jeu de caractères fermé, revalidée par `agenticos run` à chaque passage.
- Les tests ne lancent jamais `Register-ScheduledTask` : la preuve qu'une tâche créée depuis l'IHM tourne à l'heure dite est un run réel d'Arnaud.
- `config.example.yaml` gagne `scheduleFolder`.
