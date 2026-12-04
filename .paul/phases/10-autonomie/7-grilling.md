# Grilling #7 — Runs planifiés sur claude.ai, résultat rapatrié dans iZy OS (poste éteint)

Session du 3 décembre 2026 (soir), jalon M9. Décisions D350 à D369. Questions posées par AskUserQuestion, réponses d'Arnaud.

## Spike : ce que claude.ai permet vraiment (3 décembre 2026, 23 h)

Faits prouvés, avec leur source :

1. **Une routine cloud tourne poste éteint avec les connecteurs du compte.** La routine du brief matinal (`trig_01ELiYZD5vrUU8f998nN5pcR`, type Cowork, `CRON_TZ=Europe/Paris 52 6 * * 1,3,5`) a tourné le 2 décembre à 05:52 UTC, a lu Jira, Outlook, Teams, l'agenda et Notion, puis a écrit dans la base de sa page par `ArtifactData batch` (journal `get_run_log` de `cse_01JM18c8CUAGkktuZBcwqnc4`). Connecteurs attachés : Claude_Docs, Atlassian, Notion, Claude_Code_Remote, Microsoft_365, Atlassian_Rovo.
2. **`claude -p` sur le poste lit un document de la base d'une page, à l'octet, sans recopie par le modèle.** Haiku, `--allowedTools ArtifactData "Edit(./out/**)"`, `CLAUDE_CODE_ARTIFACT=1`, jeton `CLAUDE_CODE_OAUTH_TOKEN` retiré : un seul `ArtifactData get` avec `out_dir: "out"` dépose `out/meta/state.json` (250 octets, version 75). Sans la règle `Edit`, l'appel demande une autorisation et échoue en `-p`.
3. **`claude -p` ne peut pas écrire dans la base d'une page.** `ArtifactData set` (depuis un fichier `file_path` ou en ligne `data`) demande une approbation à chaque écriture ; ni `--allowedTools ArtifactData`, ni `ArtifactData(*)`, ni `ArtifactData(<url>)`, ni `--permission-mode acceptEdits` ne la lèvent (claude 2.1.318). Une écriture du poste vers claude.ai ne passe donc pas par ce chemin.
4. **`RemoteTrigger` répond en `claude -p`** (outil présent à l'init, `list_runs` rendu sans refus). Il lit les runs d'une routine et leur journal, message final compris ; le journal est condensé (les longs résultats d'outils y sont coupés).
5. **Une routine se crée par `RemoteTrigger create`** avec connecteurs nommés (`mcp_connections`), modèle, outils permis et départ unique (`run_once_at`) : routine de spike `trig_01TChs9xTUiRvu48hGsqxWUF`, environnement « Default » (`anthropic_cloud`), page de test « iZy OS — retours cloud (spike) » (https://claude.ai/artifact/A9qVgMRhrkviYpDPRf4AXq, base en lecture et écriture propriétaire seul).

6. **Aucune écriture du poste vers claude.ai sans personne devant.** Un outil d'autorisation local (`--permission-prompt-tool`, serveur MCP stdio qui autorise le seul `ArtifactData set` attendu) est refusé par claude : « Permission for ArtifactData requires the user to read a consent disclosure before approving ». `RemoteTrigger update` (même un simple renommage) est refusé en `-p` : « Creating, changing or running a routine needs your approval ». Le poste ne fait que **lire** claude.ai en autonomie : `ArtifactData get`, `RemoteTrigger list`, `get`, `list_runs`, `get_run_log`. Créer ou modifier une routine, écrire dans une page : session interactive, Arnaud devant.
7. **Le cloud lit un fichier du dossier OneDrive d'AgenticOS par chemin**, sans écriture nulle part : connecteur Microsoft 365, `read_resource` sur `drive:///users/me` puis `file:///<driveId>/Documents/Claude/Projets/AgenticOS/package.json` rend le fichier à l'identique. Les `.json`, `.md`, `.txt`, `.csv` se lisent ; un `.yaml` est refusé (type `application/octet-stream`). Le connecteur n'a que des droits de lecture (`Files.Read.All`, `Sites.Read.All`) : le cloud ne peut pas y écrire. Le poste, lui, y écrit librement : c'est le dossier synchronisé.

8. **Boucle complète prouvée.** La routine de spike (type code, environnement « Default », créée par `RemoteTrigger create`, `run_once_at` 22:51 UTC) a tourné de 22:51:30 à 22:51:48 (`cse_01JM18cAoA2zWbQBk1x4FaQX`) : `ToolSearch`, `Bash` (`date`), `ArtifactData list` sur `entrees` (vide), une recherche Notion, `ArtifactData set` de `runs/spike-1`, relecture, message final. Sur le poste, `claude -p` Haiku, `ArtifactData list` de la collection `runs` avec `out_dir` et `Edit(./out2/**)`, a déposé `out2/runs/spike-1.json` (756 octets), contenu à l'identique (ligne `STATUT: OK`, bloc `pieces` de 3 liens Notion), pour 0,014 $. `get` exige un `doc_id` ; `list` sans `doc_id` rend toute la collection.

9. **Le cloud télécharge un paquet OneDrive à l'octet et l'exécute.** `read_resource` avec `?as=file` rend un `.json`, `.md`, `.txt`, `.csv` (pas un `.yaml`) comme fichier, octet pour octet, avec son sha256 (vérifié sur le poste : `1e5575…`). Routine de spike 2 (`trig_01HkNdjBbPyvd3KvCatfh2W6`, 4 décembre 07:58 UTC, `cse_01JM18cCAGpfYwKgWsy7AxAF`, 35 s) : téléchargement du paquet `Documents/Claude/spike-7/paquet-spike.json`, sha256 conforme, 3 fichiers sur 3 déballés et conformes dans `/tmp/paquet`, SKILL.md lu et appliqué, script Python lancé (`SUJETS 2 pointage;refonte-panier`, accents intacts), dépôt `runs/spike-2` dans la page. Le connecteur a été attaché avec `permitted_tools: ["read_resource"]`, accepté par l'API. L'agent cloud relit un script avant de le lancer.
10. **GitHub n'est pas une voie** (Arnaud, 4 décembre) : le compte GitHub est personnel, et au partage d'iZy OS (M10) les autres utilisateurs ne pourraient pas lier leur claude.ai à ce compte.

## Décisions

### D350 — Canal de retour : artefact, journal de la routine en secours

Le compte rendu complet d'un run cloud (ligne STATUT, rapport, blocs) est déposé par la routine dans la base d'une page claude.ai privée. iZy OS le lit par `claude -p` Haiku et `ArtifactData get` avec `out_dir` (fait 2). Sans document au nom du run, iZy OS cherche le message final dans le journal de la routine (`RemoteTrigger get_run_log`, fait 4).

### D351 — Entrées (consigne, sujets actifs) dans la même page

Choix d'Arnaud : la consigne du fournisseur et le bloc des sujets actifs vont dans une collection `entrees` de la page, la routine les lit au départ. **Remis en cause par le fait 3** : le poste ne peut pas écrire dans la base en `claude -p`. À retrancher (D354).

### D352 — La routine est créée et réglée par une commande d'iZy OS

`agenticos cloud installer <action>` (nom à figer) crée ou met à jour la routine par `RemoteTrigger`, depuis le manifeste ; rien ne part sans l'accord d'Arnaud, montré avant l'envoi.

### D353 — Suite du spike accordée

Une page privée de test et une routine cloud ponctuelle (lecture Notion seule, un document de test écrit dans la page), relue ensuite sur le poste. Le 4 décembre, Arnaud a accordé une seconde routine ponctuelle (paquet OneDrive, fait 9).

### D354 — Entrées par un fichier OneDrive (remplace D351)

Le poste dépose `state/cloud/<action>.json` dans le dossier synchronisé : la consigne complète (préambule, consigne du fournisseur, bloc des sujets actifs), construite par le même code qu'un run local. La routine la lit par le connecteur Microsoft 365 (`read_resource` par chemin, fait 7). Aucune écriture du poste dans claude.ai. Les données sont le dernier état vu poste allumé.

### D355 — Routine préparée par iZy OS, créée ou mise à jour avec Arnaud (précise D352)

`agenticos cloud preparer <action>` écrit le corps de la routine : horaire, connecteurs, modèle, prompt mince et stable (lire le fichier OneDrive, l'appliquer, déposer le CR dans la page). Arnaud la crée ou la met à jour depuis une session Claude, qui la lui montre avant l'envoi (fait 6). Mises à jour rares : le prompt ne change pas quand la consigne ou les sujets changent.

### D356 — Rapatriement à l'ouverture de session et après chaque créneau

Une tâche `\AgenticOS\` à l'ouverture de session, une après chaque créneau attendu (07:45 pour une routine de 07:30), un bouton « Rapatrier ». Chaque vérification est un `claude -p` Haiku (0,014 $ au spike).

### D357 — Un résultat rapatrié est un run complet

Un `runs/<id>/` ordinaire créé par le CLI (`createRun`), dont le worker ne lance aucun agent : le CR déposé dans le cloud est son message final, suivi du même traitement qu'un run local (verdict, blocs `pieces` et `questions`, « À décider »). `meta.json` gagne un champ `cloud` (routine, session, dépôt, rapatriement).

### D358 — Garde-fous : une routine cloud est un run planifié

Ni plafond ni pause (D271, ADR-0050) : Arnaud a décidé le départ à l'avance ; pour couper, il désactive la routine. Seul garde-fou propre : un dépôt n'est rapatrié qu'une fois (clé = identifiant du dépôt, lue sur 90 jours de `runs/`).

### D359 — Connecteurs bornés par `permitted_tools`

`allowed_tools` ne bride pas une routine cloud (au spike, `Bash` a servi sans y figurer). Seuls les connecteurs de l'action sont attachés, chacun avec `permitted_tools` = ses outils de lecture déclarés dans le manifeste. Les outils d'écriture de Notion ne sont pas permis ; Microsoft 365 n'a que des droits de lecture.

### D360 — La routine efface ses dépôts de plus de 30 jours

Le poste ne peut pas effacer (fait 6) : à chaque passage, la routine efface ses propres dépôts de plus de 30 jours, comme le brief matinal. Le run rapatrié reste dans `runs/`, avec la rétention habituelle (ADR-0028).

### D361 — Créneau sans dépôt : run PANNE avec le journal

Le rapatriement lit les passages de la routine (`RemoteTrigger list_runs`). Un passage sans dépôt donne un run PANNE, cause « dépôt absent », avec en rapport le message final du journal (secours de D350). Aucun passage : pas de run, la santé le signale.

### D362 — Éligibilité : opt-in du fournisseur et règles de l'OS

Le manifeste marque l'action `cloud` (le fournisseur répond de sa compatibilité : Linux, pas de PowerShell, connecteurs seuls), et iZy OS vérifie au chargement : runner `claude`, sans étape de préparation, sans `add_dirs` ni `outputs`, sans paramètre obligatoire, outils de connecteur en lecture seulement. Les skills sont permis : ils voyagent dans le paquet (D366). Arnaud : le but du déport est de faire tourner en heures non ouvrées des actions prêtes au début de journée (page « Aujourd'hui », analyse des pièces jointes, relevé d'usage Datadog, des sondes), qui ont des skills.

### D363 — La routine fait foi, sur claude.ai

Comme le Planificateur pour les tâches locales (ADR-0018) : iZy OS retrouve la routine par son nom (« iZy OS · <action> ») et lit son horaire et ses passages par `RemoteTrigger list` et `list_runs`. Rien n'est recopié sur le poste.

### D364 — Une page de dépôt pour toutes les actions, adresse en configuration

Une seule page privée, collection `depots`, un document par passage ; créée avec Arnaud en session ; adresse dans `config.yaml` (`cloudDropPage`, ADR-0026). La page du spike reste pour les tests.

### D365 — Interface : marque « Cloud », bouton « Rapatrier », routine sur la fiche

Marque « Cloud » sur le run (historique, page du run, avec la date du paquet), bouton « Rapatrier », et sur la fiche de l'action la routine (horaire lu sur claude.ai, dernier passage). Maquette par `/impeccable:impeccable shape`, validée avant de coder.

### D366 — Skills, consignes et scripts voyagent dans un paquet OneDrive (précise D354)

GitHub écarté (fait 10). Le poste construit `state/cloud/<action>.json` (un seul écrivain, écriture atomique), depuis la branche principale du fournisseur (`git show`, jamais une branche de travail de la copie OneDrive) : préambule, consigne, données de l'OS (sujets actifs), fichiers du skill et scripts, chacun avec son sha256. La routine le télécharge (`?as=file`), vérifie chaque sha256, déballe, exécute (fait 9). Par utilisateur, rien à republier. Écarté : plugin d'organisation (refonte des chemins d'AgentPO, republication à chaque changement, non prouvé dans une routine) ; skills du compte (copie à tenir).

### D367 — Ce lot bascule la seule collecte du contexte

Le mécanisme générique, prouvé sur `collecte-contexte` (cas déclencheur, #77). Agenda, attentes, relevé Datadog, sondes : opt-in dans des PR AgentPO suivantes, après la preuve.

### D368 — Collecte du lundi au vendredi à 07:30, heure de Paris

Rapatriement à l'ouverture de session et à 07:45 (D356).

### D369 — Paquet reconstruit une fois par jour à 16:00, et à la demande

Une tâche `\AgenticOS\` unique, à 16:00 par défaut (heure en configuration, `cloudPackTime` : 18:00 écarté, des utilisateurs futurs ont fini leur journée ; la pause de midi heurte les créneaux `\AgentPO\` de 12:45), plus une commande `agenticos cloud paquet` lançable à la demande depuis une session Claude. Le paquet porte sa date ; le run rapatrié l'affiche (« paquet du … »).
