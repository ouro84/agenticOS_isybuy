# PRD — iZy OS

Version 1.0 · 8 octobre 2026 · Arnaud Solente (PO S2P, iSYBUY)

## 1. Problème

Arnaud multiplie les agents et les skills autour de son poste : AgentPO et ses routines, specsReader, product-refinement-council, product-spec, le brief matinal. Chacun se lance à sa façon (session Claude Code, script PowerShell, tâche planifiée, déclencheur claude.ai) et range ses sorties à sa façon (journal AgentPO, Artifact, Notion, dossiers de specs).

Deux douleurs dominent :

- **Suivre.** Personne ne voit qu'un run a échoué. Entre le 5 et le 8 octobre 2026, le journal d'AgentPO aligne PANNE, PANNE-MOTCLE, INCONNU et PARTIEL sans qu'aucune alerte ne parte ; la tâche `rafraichissement-graphe` est en erreur depuis le 2 octobre.
- **Retrouver.** Les comptes rendus sont dispersés entre plusieurs dossiers et services, et rien ne dit lequel reste à lire.

Lancer (ouvrir des fenêtres PowerShell, retrouver une commande) est une gêne secondaire qui se règle au passage.

## 2. Utilisateur

Arnaud seul, sur son PC Windows 11, en local. Profil TDAH : un outil qui ne donne pas envie d'y revenir est abandonné, quelle que soit sa valeur fonctionnelle. Le partage d'un CR vers l'équipe passe par un export (Teams, Jira, Notion), pas par un accès multi-utilisateur.

## 3. Objectifs et critères de succès

| Objectif | Critère de succès V1 |
|---|---|
| Ne plus lancer d'agent à la main | Deux semaines d'usage sans ouvrir PowerShell pour lancer un agent |
| Retrouver n'importe quel CR | Tout CR des 30 derniers jours retrouvé en moins de 10 secondes |
| Voir les échecs | Tout run hors OK signalé par badge et notification Windows dans la minute |
| Décider vite | Une proposition d'agent validée et exécutée sans ouvrir de session Claude Code |
| Donner envie de revenir | Le dashboard ouvert spontanément chaque jour ouvré (constat d'Arnaud) |

## 4. Hors périmètre V1

- Plusieurs utilisateurs, authentification, hébergement distant.
- Conversation interactive avec un agent dans le dashboard (la boucle d'itération passe par « Continuer » avec une consigne).
- Exécution dans le cloud ; les déclencheurs claude.ai sont lus, pas lancés (spike en V1.x).
- Ordonnanceur propre ; le Planificateur de tâches Windows reste le moteur (ADR-0004).
- Historique des sessions interactives Claude Code (`~\.claude\projects\*.jsonl`) : sans statut ni CR, c'est du bruit.
- Séries (streaks) et toute mécanique qui culpabilise une interruption.

## 5. Concepts

- **Action** : quelque chose que l'OS sait lancer. Déclarée dans un manifeste : nom, runner, consigne ou commande, paramètres, `cwd`, timeout, `allowedTools`, `outputs`, modèle, temps gagné estimé.
- **Fournisseur** : projet qui possède des actions et leurs consignes. AgentPO est le premier ; il déclare ses actions dans `AgentPO/.agenticos/actions.yaml`.
- **Runner** : manière d'exécuter une action. V1 : `claude` (`claude -p --output-format stream-json`), `script` (PowerShell ou Python), `cloud-trigger` (lecture seule).
- **Run** : une exécution d'une action. Un dossier `runs/<id>/`.
- **CR** (compte rendu) : `report.md` d'un run : message final de l'agent précédé d'un frontmatter.
- **Statut** : verdict d'un run (ADR-0005) : `OK`, `PARTIEL`, `PANNE`, `A_VALIDER`, `A_REPONDRE` (ADR-0025), `INCONNU`, plus les états techniques `EN_COURS`, `ECHEC`, `TIMEOUT`, `ARRETE`.
- **Proposition** : écriture qu'un agent n'a pas le droit de faire seul et qu'il soumet ; un run qui en contient finit en `A_VALIDER`.
- **Sujet** : un travail suivi dans la durée (une évolution, une demande, un bogue) qui rassemble ses liens (Notion, Jira, documents) et ses runs. Un dossier `sujets/<id>/` avec un `sujet.yaml` (ADR-0029).
- **Document d'un sujet** : un fichier que la page du sujet montre, rangé par étape. Deux sources : un lien déclaré dans `sujet.yaml` (`documents`), ou un fichier produit par un run rattaché, relevé dans `meta.outputs` (les globs `outputs` de l'action). Lu à son emplacement, jamais copié (ADR-0033).
- **Parcours** : l'enchaînement d'étapes que suit un sujet (spec, testabilité, refinement, recette, release…). Déclaré par le fournisseur dans son manifeste : c'est un savoir métier, l'OS ne fait que l'afficher.
- **Étape** : un maillon d'un parcours. Une étape qui porte une action se lance depuis le sujet ; une étape sans action est un **jalon**, que rien ne lance (Ready, Livré). Une étape dont l'action est introuvable au registre devient un jalon avec un avertissement.
- **État d'une étape** : `a-faire`, `en-cours`, `fait`, `a-reprendre` ou `sans-objet`. Calculé par le serveur depuis le run qui fait foi pour l'étape (ou le dernier envoi, pour une révision) et sa marque (ADR-0032).
- **Marque d'étape** : « fait » ou « sans objet » posée à la main sur une étape, datée, écrite dans `sujets/<id>/etapes.json` par `agenticos sujet marquer` seul. Entre une marque et un run de l'étape, le plus récent l'emporte.
- **iZy** : le compagnon visuel de l'OS.
- **Tenue de saison** : le décor de décembre d'iZy (bonnet, guirlande sous la barre haute, neige à l'inbox zero, répliques de saison). Active du 1er au 31 décembre, coupée par une préférence du navigateur ; hors décembre, rien ne s'affiche (R81).

## 6. Exigences

### 6.1 Registre des actions

- R1. Un fichier central `actions.yaml` à la racine d'iZy OS déclare les actions et inclut les manifestes des fournisseurs (`include:`).
- R2. Le serveur recharge le registre à chaud quand un manifeste change.
- R3. Détection de dérive : une consigne présente dans `AgentPO\scripts\consignes\` sans action déclarée apparaît avec un badge « non déclarée ».
- R4. Un manifeste invalide est signalé dans l'interface avec la ligne fautive ; les actions valides restent utilisables.

Exemple de manifeste :

```yaml
# actions.yaml racine d'AgenticOS
include:
  - ../AgentPO/.agenticos/actions.yaml

# ../AgentPO/.agenticos/actions.yaml (extrait)
actions:
  - id: specs-reader-dossier
    label: Lire un dossier de specs
    runner: claude
    cwd: ..
    skill: specs-reader
    skill_args: '"{{dossier}}"'
    add_dirs: ["{{dossier}}"]
    params:
      - { name: dossier, type: path, required: true }
    timeout: 45m
    allowedTools: ["Skill(specs-reader)", "Task"]
    outputs: []
    gain_minutes: 30
```

Une action `claude` déclare exactement une source de consigne (ADR-0014) :

| Champ | Consigne envoyée |
|---|---|
| `prompt` | le texte, après le préambule `_statut.md` |
| `prompt_file` | le contenu du fichier, après le préambule |
| `skill` | `/<skill> <skill_args>` ; le préambule passe en prompt système |
| `skill_file` | le contenu d'un `SKILL.md` que le CLI ne connaît pas, précédé de `skill_args` ; préambule en prompt système |

Les droits d'une action tiennent en deux champs : `allowedTools` (règles d'outil) et `add_dirs` (dossiers lisibles en plus du `cwd`). Un paramètre `string` ou `text` peut porter un `pattern` que sa valeur doit respecter, et `from_subject: jira` pour que le lanceur le préremplisse avec la clé Jira du sujet choisi (ADR-0041, issue #119).

`contexte_sujet: true` (booléen, défaut `false`, action `claude`) : pour un run rattaché à un sujet explicitement ou par héritage, la consigne reçoit en fin un bloc qui liste les pièces jointes choisies au lancement (`pj:<fichier>` ou `lien:<url>`, 50 au plus : cases du formulaire, ou `--piece=…` du CLI), et, si un fichier est choisi, le dossier `pj/` s'ajoute aux `--add-dir`. Rien n'est coché par défaut ; sans pièce choisie, le run part comme une action sans ce champ. Permis avec `skill` comme avec `skill_file` : avec `skill`, le bloc va à la fin du prompt système ajouté, et la commande `/skill` garde ses seuls arguments. Une action sans ce champ garde sa consigne et ses arguments à l'octet près (ADR-0044, ADR-0045).

`corrections: true` ou `{ nombre: 1-20, tel_quel: 0-10, jours: 7-90 }` (défauts 5, 3 et 30, action `claude`, permis avec `skill`) : à la création d'un run sans parent, `agenticos run` écrit `runs/<id>/corrections/corrections.json`, les dernières décisions mesurées (ADR-0039) des runs de la même action, retouchées ou rejetées d'une part, prises tel quel d'autre part, chacune avec son avant (propositions, questions et recommandation) et son après (numéros accordés, réponses, motif, texte). Le run reçoit une ligne fixe de l'OS qui cite le fichier et deux nombres, en fin de consigne ou du prompt système ajouté, et le dossier `corrections/` en `--add-dir` ; aucun texte de correction n'entre dans la consigne ni dans les arguments de `claude`. Rejouer recalcule le fichier ; les suites n'en ont pas. Aucune décision retenue : le run part comme une action sans ce champ. Le fournisseur décide, dans sa propre consigne, comment l'agent s'en sert (ADR-0046).

Une action `claude` peut déclarer une étape de préparation (ADR-0019) : `prepare` lance un script du fournisseur avant claude, dans `runs/<id>/prepare/` (`command`, `args` avec le seul jeton `{{prepare_dir}}`, `preamble_file`, `expect`, `success_codes`, `timeout`). Une préparation en échec finit le run en `PANNE` sans lancer claude. `setting_sources` isole claude des réglages (`--setting-sources`). C'est ce qui permet la bascule de R23.

Un run part sans aucun serveur MCP ; `mcp: claudeai` ouvre les connecteurs claude.ai, et chaque outil de lecture se nomme dans `allowedTools` (ADR-0020). Un run part aussi sans hooks ; `hooks: keep` les rend (ADR-0033). `agent` lance le run sous une fiche d'agent du fournisseur (`--agent`), qui plafonne ses outils et fixe son modèle ; sans `Agent` ni `Task` déclarés, les sous-agents sont interdits (ADR-0021). Une action sans `model:` ni fiche prend `defaultModel` de la configuration (Sonnet par défaut) ; le lanceur propose Haiku, Sonnet ou Opus pour un run, choix gardé par Rejouer et les suites ; chaque run garde son modèle réel et son coût par modèle (ADR-0042).

`fournit` déclare le rôle qu'une action remplit pour l'OS (ADR-0030). `todo` : l'action alimente la to-do Notion (§ 6.10) ; `recette` : ses runs finis entrent dans « Recettes » (R116) ; `pieces` : la collecte du contexte d'un sujet (§ 6.20, ADR-0053) ; `brouillon` : ses runs finis OK ou PARTIEL entrent dans « Brouillons » (R162). Le code ne connaît aucun identifiant d'action et trouve l'action d'un rôle par ce champ ; une seule action du registre peut porter un rôle donné (R4 : une seconde est écartée au chargement, avec la ligne de la première), sauf `brouillon`, que plusieurs actions peuvent porter : le run porte son rôle.

`echeance` (ADR-0054, R177) nomme le paramètre `string` de l'action qui porte le jour d'échéance de ses runs (`echeance: date`). L'OS ne garde la valeur que si c'est une date réelle `AAAA-MM-JJ` et s'en sert pour l'affichage et l'ordre de « À décider » ; rien n'entre dans l'instantané ni dans `meta.json`. Un nom qui n'est pas un paramètre `string` déclaré écarte l'action, avec sa ligne (R4).

`declenche` (action `claude`, ADR-0052, R157) déclare qu'une action est une sonde : une liste de 20 lignes au plus `{ evenement, action, params? }`, où `evenement` (`^[a-z0-9][a-z0-9-]{0,39}$`, unique) nomme un type d'événement, `action` l'action du registre à lancer pour lui (ni `cloud-trigger`, ni la sonde elle-même, ni une autre sonde : pas de sondes en chaîne, ni une action qui reçoit les questions d'un autre run) et `params` associe un paramètre de cette action à un gabarit d'une ligne qui ne connaît que `{{ref}}` et `{{cible}}` et n'alimente jamais un paramètre de type `path`. Tout paramètre obligatoire de la cible doit être couvert. Une faute écarte la sonde, avec sa ligne (R4). L'identifiant de la sonde respecte `^[a-z0-9][a-z0-9-]{0,39}$` : il sert de source au départ (R142).

Le compte rendu d'une sonde porte un bloc `evenements` (R158) : un tableau JSON d'objets `{ type, ref, cible? }`, en colonne 0 sous un mot d'info `evenements`, un seul, 64 Ko au plus, 50 entrées au plus. Une valeur inconnue, ou un `fournit` sur une action qui n'est pas `claude`, est une erreur de manifeste.

`contexte_sujets: actifs` (ADR-0053) fait ajouter par l'OS, en fin de consigne et en données, la liste des sujets actifs, ou le seul sujet du run ; permis avec `skill`, indépendant de `contexte_sujet`. Une action `fournit: pieces` rend en fin de compte rendu un bloc ` ```pieces ` (§ 6.20, R166).

Un fournisseur peut déclarer des parcours (ADR-0029), dans un bloc `parcours` de premier niveau du manifeste :

```yaml
parcours:
  - id: produit
    label: Sujet produit
    etapes:
      - { id: discovery, label: Discovery }                  # sans action : jalon, entrée du parcours
      - id: spec
        label: Spécification
        action: product-spec
        apres: [discovery, refinement]                       # prédécesseurs ; un retour est une révision
        params: { besoin: "Spécifier « {{sujet.titre}} » ({{sujet.jira}})" }
      - { id: refinement, label: Refinement, action: refinement-council, params: { cle: "{{sujet.jira}}" } }
      - { id: ready, label: Ready }
```

L'ordre de la liste donne le chemin principal ; `apres`, facultatif, liste les prédécesseurs d'une étape. `params` associe un paramètre de l'action à un texte où seuls `{{sujet.titre}}` et `{{sujet.jira}}` (la première clé Jira du sujet) sont permis : ces valeurs préremplissent le lancement, rien ne part sans « Lancer ». Une faute de forme écarte ce parcours seul (R4) ; une action ou un paramètre introuvable ne donne qu'un avertissement.

Un paramètre `type: questions` déclare une action qui sait traiter les questions d'un autre run (R56). Il est unique à l'action, toujours `required: true`, sans `default` ni `pattern`, et l'action est de runner `claude`. Ses autres paramètres ont une valeur par défaut ou sont facultatifs : l'envoi ne transmet que les questions. Sa valeur se substitue par `{{nom}}` dans la consigne (`prompt`, `prompt_file`, `skill_args`), jamais dans `add_dirs`. Une faute de ces règles écarte l'action, avec sa ligne (R4).

### 6.2 Actions V1

| Action | Fournisseur | Runner | Paramètres |
|---|---|---|---|
| audit-hygiene | AgentPO | claude | aucun |
| collecte-reporting | AgentPO | claude | aucun |
| fin-de-sprint | AgentPO | claude | aucun |
| rafraichissement-graphe | AgentPO | script | aucun |
| specs-reader-dossier | AgentPO | claude (skill) | chemin de dossier |
| specs-reader-ticket | AgentPO | claude (skill) | clé `IDT-n` |
| refinement-council | AgentPO | claude (skill par fichier) | clé de ticket |
| product-spec | AgentPO | claude (skill) | texte du besoin |
| brief-matinal | claude.ai | cloud-trigger | lecture seule |

### 6.3 Exécution

- R5. Tout run passe par `agenticos run <action> [--param valeur]`, process détaché qui écrit dans `runs/<id>/` (ADR-0002).
- R6. Le runner `claude` passe la consigne par l'entrée standard, préfixée du préambule `_statut.md` de l'OS, et lit le flux `stream-json`. En mode skill, le préambule passe en prompt système (ADR-0014).
- R7. Au plus 3 runs simultanés ; au-delà, le run attend dans une file visible.
- R8. Une même action avec les mêmes paramètres ne tourne pas deux fois en même temps.
- R9. Timeout par action, 15 minutes par défaut ; le run passe en `TIMEOUT`.
- R10. Bouton Stop : le process est tué, le run passe en `ARRETE`.
- R11. Le serveur peut redémarrer sans tuer les runs en cours ; il les retrouve en relisant `runs/`.

### 6.4 Compte rendu et stockage

- R12. Un run produit `report.md` (frontmatter + message final), `meta.json` (statut, durée, coût, `session_id`, paramètres, code de sortie), `transcript.jsonl` (flux brut).
- R13. Le statut se lit sur la première ligne du message final : `STATUT: <valeur> — <cause>`. Sans cette ligne, `INCONNU`.
- R14. Les fichiers produits, déclarés par `outputs` (glob), apparaissent dans la section « Fichiers produits » du run, avec les gestes du panneau Documents (R82) : aperçu, ouverture dans l'application, affichage dans l'explorateur. Ce ne sont plus des liens bruts : l'état de chaque fichier est revalidé contre le registre, et aucun chemin absolu de fichier produit ne sort du serveur vers le client, compte rendu compris : la section « Fichiers produits » que le run ajoute au CR est retirée de l'affichage (`report.md` sur disque la garde). Le `meta` du run renvoyé au client porte encore d'autres chemins, comme le `cwd` de l'action : #98 ne les traite pas (#98).
- R15. Le transcript s'affiche replié sous le CR.
- R16. Rétention : CR et `meta.json` sans limite ; `transcript.jsonl` purgé après 90 jours.
- R17. Pendant la transition, l'OS lit en lecture seule `AgentPO\journal\routines\_execution.log` et les rapports associés, et l'état `meta/state` de l'Artifact du brief. La lecture du journal est retirée le 30 novembre 2026, une fois les routines basculées (ADR-0043).

### 6.5 Validation et relance

- R18. Un agent qui veut écrire hors de ses droits liste ses propositions dans un bloc `propositions` (format défini dans `_statut.md`) et termine en `A_VALIDER`.
- R19. Le CR affiche chaque proposition (outil, cible, aperçu) et un bouton « Autoriser et continuer » : relance par `claude -p --resume <session_id>` avec `--allowedTools` élargi aux seuls outils proposés et cochés (ADR-0006).
- R20. « Rejouer » relance l'action avec les mêmes paramètres dans une nouvelle session.
- R21. « Continuer » relance par `--resume` avec une consigne saisie par Arnaud.
- R22. Les runs liés par `--resume` s'affichent comme une chaîne dans l'historique.

### 6.6 Planification

- R23. Le Planificateur de tâches Windows reste l'ordonnanceur (ADR-0004). Les routines AgentPO basculent une par une de `Invoke-Routine.ps1` vers `agenticos run`.
- R24. Le dashboard affiche pour chaque action planifiée son prochain passage et le résultat du dernier. Depuis la fiche, il montre aussi le réglage lu de la tâche, et pourquoi elle est en lecture seule quand elle l'est (R150 à R156).
- R150. **Planifier depuis la fiche** (#75, ADR-0051). Le bloc « Planification » de la fiche crée, modifie, active, désactive ou supprime la tâche du Planificateur d'une action, sans ouvrir le Planificateur. Le Planificateur reste la vérité ; `agenticos schedule set|enable|disable|delete|reprendre <action>` est le seul code qui l'écrit, et le serveur le lance par le launcher (`POST /api/schedule/:actionId`).
- R151. **Quatre fréquences.** Quotidien, jours ouvrés, hebdomadaire (un jour au moins, toutes les 1 à 4 semaines), toutes les N heures (N de 1 à 23, dans une plage). Heure à la minute. Un déclencheur lu qui n'en est pas un (plusieurs déclencheurs, date de fin, délai aléatoire, autre type) est « hors modèles » : lecture seule.
- R152. **Périmètre.** Les écritures visent `<scheduleFolder><action>` (`\AgenticOS\`, configurable, dans `taskFolders`) d'une action planifiable du registre. Une action à paramètre obligatoire ou `cloud-trigger` ne se planifie pas. Une tâche compte pour une action par son nom ou par sa commande (`run <action>`) : `\AgenticOS\prune` est celle de `prune-runs`. Une tâche d'un autre dossier (`\AgentPO\`), hors modèles, de commande étrangère, ou de `scheduleFolder` sous un autre nom (« gérée hors de la fiche ») est en lecture seule avec sa raison ; `set` et `enable` sont refusés tant qu'une telle tâche est active. `serveur` et toute tâche qui ne lance aucune action du registre ne sont jamais touchés. Activer réécrit toute la tâche ; le départ est le prochain passage strictement futur.
- R153. **Rien de non fiable dans la ligne de commande de la tâche** (ADR-0015). Elle est construite à partir de l'identifiant du registre, de `process.execPath`, de la racine du code et de valeurs de paramètres bornées par le motif du manifeste et un jeu fermé de caractères ; `agenticos run` revalide à chaque passage.
- R154. **Paramètres.** Un paramètre facultatif de type `string` avec `pattern` se choisit au formulaire ; une valeur vide ou égale au défaut n'est pas écrite. Une date vide d'un rituel veut dire « la prochaine séance non passée » (résolue par AgentPO, pas par l'OS).
- R155. **Suppression à deux clics, désactivation sans perte.** Supprimer exige une confirmation ; désactiver suffit pour une pause.
- R156. **Reprendre une tâche héritée.** « Reprendre sous \AgenticOS\ » crée la même tâche désactivée, la relit, désactive l'ancienne sans la supprimer, active la nouvelle et relit ; au moindre échec, retour à l'état de départ ; jamais deux tâches actives pour une action. La commande coupe à 100 s. Les tests ne touchent jamais le Planificateur ; la preuve qu'une tâche créée depuis l'IHM tourne à l'heure dite est un run réel d'Arnaud.

### 6.7 Alertes

- R25. Tout run hors `OK` produit un badge dans le dashboard et une notification Windows (toast) cliquable vers le CR. Un run `OK` n'en produit un que s'il porte une phrase de résultat (R136) ; le toast montre cette phrase (ADR-0048, issue #9).

### 6.8 Expérience

L'interface est un produit en soi : un outil terne est un outil abandonné. La direction visuelle se fixe avec impeccable avant M4.

- R26. **Boîte CR** : file des CR non lus, triée `A_VALIDER`, puis échecs, puis OK, avec compteur. Un état « inbox zero » visible et gratifiant quand tout est lu.
- R27. **Palette `Ctrl+K`** : lancer n'importe quelle action, ouvrir n'importe quel CR, en quelques frappes.
- R28. **Run en direct** : étapes et outils appelés défilent pendant le run (SSE).
- R29. **Fin de run marquée** : animation, son discret désactivable, toast.
- R30. **iZy** : entité animée qui reflète l'état du système (repos, run en cours, panne, CR à valider, inbox zero) et commente les événements dans une bulle de texte.
  - Répliques scriptées par événement dans `persona.yaml`, avec variables (action, durée, nombre d'éléments) et tirage aléatoire (ADR-0008).
  - Ton Jarvis par défaut (majordome compétent, flegme, légère ironie) ; une veine GLaDOS perce sur les pannes et sur les CR non lus depuis longtemps.
  - Pas de voix.
- R81. **Tenue de saison.** En décembre (du 1er au 31, heure locale du navigateur), iZy porte un bonnet à la place de son antenne, une guirlande sous la barre haute, une neige brève à l'inbox zero et des répliques de saison (banque `noel` de `persona.yaml`, cinq événements). Une seule préférence du navigateur, « Tenue de Noël », active par défaut, la coupe ; elle est réglable dans le menu d'iZy et dans la palette, visibles en décembre seulement. Jamais de réplique de fête sur une panne, quand iZy est hors ligne ou quand un statut autre que OK est en jeu. La neige ne tombe pas en mouvement réduit.
- R141. **Avatar d'iZy.** iZy prend l'une de cinq apparences : Robot (défaut), Renard, Ours, Claude, Axolotl (ADR-0049). Chaque avatar montre les six états à la forme (yeux, membres, pose), garde les pastilles communes, l'onde de fin de run OK et les confettis d'inbox zero, et porte le bonnet en décembre. Le choix est une préférence du navigateur (`avatar`, robot quand la valeur manque ou est inconnue), réglable dans le menu d'iZy (vignettes en tête) et dans la palette (une commande par avatar). Aucune route ni aucun fichier côté serveur ; les répliques ne changent pas.
- R31. Recherche plein texte et filtres (action, statut, période) sur l'historique.

### 6.9 Sujets

- R32. **Sujet.** Un sujet est un dossier `<subjectsDir>/<id>/sujet.yaml` : `titre`, `parcours`, `notion` (URL, vide pour un sujet local), `jira` (clés), `documents` (titre et URL), `statut` (`actif` ou `clos`), `createdAt`. L'identifiant est le nom du dossier, figé à la création. `agenticos sujet new --titre … --parcours <id> [--notion URL] [--jira CLE …] [--document [titre|]URL …] [--id slug]` le crée (parcours inconnu, id pris ou valeur refusée : code 2, rien d'écrit) ; `agenticos sujet list` les liste. Le reste de l'édition (statut, documents, clés) se fait à la main dans `sujet.yaml` ; le serveur ne l'écrit jamais. La création depuis le dashboard, la proposition dans Notion et le rattachement par `agenticos sujet lier` sont décrits en 6.14 (R107 à R114, ADR-0037). Un fichier fautif sur le titre, le parcours ou le statut rend le sujet illisible et signalé ; les autres fautes sont ignorées avec un avertissement.
- R33. **Rattachement explicite et hérité.** `agenticos run <action> --sujet <id>` et le champ « Sujet » du lancement rattachent un run à un sujet actif ; le lien (`subjectId`) s'écrit une fois dans `meta.json`. Un sujet absent, illisible ou clos refuse le lancement (code 2, aucun run créé). Rejouer et Continuer reprennent le sujet du run d'origine, même clos ; s'il a disparu, le run n'est pas rattaché et un avertissement le dit. Un run sans sujet se comporte exactement comme avant.
- R34. **Rattachement déduit.** À la lecture, un run sans lien dont un paramètre vaut exactement la clé Jira d'un seul sujet est rattaché à ce sujet. Le rattachement n'est jamais écrit ni hérité. Si plusieurs sujets portent la clé, aucun rattachement : l'ambiguïté est signalée sur le CR et dans la liste. L'interface distingue toujours explicite et déduit.
- R35. **Page du sujet, badge et préremplissage.** `/sujets/<id>` montre le bandeau du sujet (statut, parcours, liens Notion, Jira et documents), le bloc « Étape suivante » et la frise des étapes (R65 à R80), chacune avec ses runs ; une étape devenue jalon faute d'action porte un avertissement. `/sujets` liste les sujets avec leur dernier run. Le CR d'un run porte un badge du sujet (explicite, déduit, ambigu, introuvable ou illisible). Le lancement propose un champ « Sujet » (sujets actifs groupés par parcours) qui préremplit les paramètres de l'étape correspondante, modifiables ; la palette `Ctrl+K` ouvre les sujets actifs et « Tous les sujets ». Une clé Jira est un lien quand `jiraBrowseUrl` est configurée, sinon du texte.
- **Pièce jointe** (ADR-0044, ADR-0045). Un sujet porte deux sortes de pièces : des liens, `documents` de `sujet.yaml` ; des fichiers, copiés dans `<subjectsDir>/<id>/pj/` par `agenticos sujet attach`, seul écrivain de ce dossier. Le dépôt se fait depuis la fiche, en flux vers un dossier temporaire hors de `sujets/` : 25 Mo au plus par fichier, exécutables et scripts refusés (liste noire), doublon renommé `-2`, `-3`… Le dossier est plat, sans index : la liste est sa lecture à chaque affichage. Le retrait se fait à la main (aucune route de suppression). Seule une action qui déclare `contexte_sujet` reçoit des pièces pour un run rattaché, et seulement celles cochées au lancement (aucune par défaut) ; Rejouer et les suites reprennent la sélection du run d'origine (format du manifeste, section 6.1).

### 6.10 To-do Notion

- R36. **Source.** Une action dont le manifeste porte `fournit: todo` alimente la to-do ; sans elle, aucun écran to-do n'apparaît et aucune route ne répond d'erreur pour ce motif.
- R37. **Lecture seule.** La lecture ne prend que les lignes de la roadmap Notion dont l'utilisateur est Owner, par les seuls outils de lecture nommés dans `allowedTools`, et ne modifie aucune page Notion.
- R38. **Lignes gardées.** La lecture écarte les lignes dont le statut appartient au groupe terminé (Done, Annulé, Doublon) et garde 100 lignes au plus ; une liste tronquée le dit à l'écran.
- R39. **Cache.** La dernière lecture OK ou PARTIEL de l'action est gardée dans `todo.json` du dossier de son run, écrit par le worker seul ; l'écran affiche l'heure de cette lecture.
- R40. **Revalidation.** Le serveur revalide `todo.json` à chaque lecture (titre de 120 caractères au plus, URL http ou https sans identifiants, horizon dans la liste fermée sinon vide, clé Jira au motif d'ADR-0029 sinon vide) et n'affiche que les items valides.
- R41. **Démarrage.** Au démarrage du serveur, une lecture part seulement si le cache a plus de 30 minutes ou n'existe pas, et si aucun run de l'action n'est en cours.
- R42. **Créneaux.** Si une tâche planifiée des `taskFolders` tourne ou part dans les 15 minutes, la lecture de démarrage est reportée une fois, à la fin de ce créneau ; le report est perdu au redémarrage du serveur.
- R43. **Rafraîchir.** Le bouton « Rafraîchir » et la palette lancent une lecture à tout moment ; une lecture déjà en cours n'en crée pas une seconde.
- R44. **Échec visible.** Après une lecture en PANNE, TIMEOUT ou ARRETE, ou dont le verdict ne porte aucun bloc exploitable, l'écran garde la liste précédente et renvoie au CR du run. `/sujets` le dit par le relevé « Lecture échouée / HH:MM / liste de HH:MM gardée · voir le CR », l'accueil par « Dernière lecture échouée à HH:MM · liste de HH:MM · voir le CR ».
- R45. **Ancienneté.** Au-delà de 30 minutes depuis la dernière lecture valide, l'écran date la lecture par l'âge (`/sujets` : « Dernière lecture / il y a N min / lue à HH:MM » ; accueil : « Lu il y a N min ») et met « Rafraîchir » en avant. Une lecture en cours s'affiche « Lecture en cours depuis HH:MM » sur `/sujets` et « Lecture en cours lancée à HH:MM » à l'accueil, avec un lien vers le run ; la liste gardée reste affichée.
- R46. **Suivre.** « Suivre » crée le sujet local d'un clic par `agenticos sujet new` (titre, URL Notion, clé Jira), à partir du cache courant seulement ; le serveur ignore toute valeur venue du corps de la requête.
- R47. **Parcours du suivi.** Un seul parcours au registre est choisi d'office ; plusieurs parcours donnent un petit menu ; aucun parcours refuse le suivi.
- R48. **Déjà suivi.** Un item dont la page Notion est déjà celle du champ `notion` d'un sujet mène à ce sujet au lieu d'en créer un ; la comparaison porte sur l'identifiant de page.
- R49. **Titre en double.** Quand le slug du titre est pris, le serveur essaie les suffixes `-2` à `-9` ; au-delà, il refuse avec le code 409.
- R50. **Affichage des sujets.** `/sujets` affiche en tête la section « À faire dans Notion », groupée Now, Next, Later, puis « Sans horizon ».
- R51. **Affichage de l'accueil.** L'accueil affiche, sous l'annonciateur, une bande pleine largeur de la to-do (variante B : nombre de lignes, trois lignes Now, état de la lecture, « Rafraîchir »), puis la bande « Sujets récents » : les sujets suivis (actifs) qui ont un run rattaché, triés par dernier run, quatre au plus (trois à 375 px). L'« Ensuite » d'une tuile suit la règle de la page du sujet ; « à la fin de ce run » seulement quand le run en cours est une étape du parcours.
- R52. **Palette.** `Ctrl+K` propose « Rafraîchir la to-do Notion » (elle ouvre le run de la lecture ; l'action de lecture n'est pas répétée dans « Lancer ») et, pour chaque ligne non suivie, « Suivre : <titre> », huit lignes au plus ; « Suivre » ouvre la page du sujet créé. Avec plusieurs parcours, la palette demande lequel ; Échap ou Retour arrière revient à la liste.
- R53. **Navigation.** La barre de navigation du haut compte une entrée « Sujets ».
- R54. **Mise à jour.** La to-do se rafraîchit à l'écran à la fin d'un run de l'action, par les événements `run` existants du flux SSE ; aucun événement nouveau n'est ajouté.
- R55. **Pas de bruit de routine.** Une lecture OK ou PARTIEL de la to-do n'entre pas dans la boîte CR et ne déclenche pas de toast ; une lecture en échec y entre et déclenche son toast comme tout run hors OK (R25).

### 6.11 Envoi de questions entre actions

Les questions d'un agent portent souvent sur un autre livrable que le sien. L'envoi les transmet à une action compatible, qui y répond et rend une décision (ADR-0031). Le run qui envoie reste l'origine ; le run qui reçoit est la cible. Une cible est une action qui déclare un paramètre `questions` ; c'est la seule relation entre deux actions.

- R56. **Paramètre `questions`.** Une action qui déclare un paramètre `type: questions` est compatible. Elle ne se lance que par « Envoyer à… » : ni le formulaire de lancement ni la palette ne la proposent, et `POST /api/runs` la refuse (409 `questions-only`). Une action sans ce paramètre ne reçoit aucun envoi.
- R57. **« Envoyer à… ».** Le bouton apparaît sur le compte rendu d'un run qui porte au moins une question exploitable, après « Rejouer », « Continuer » et « Autoriser et continuer ». Il ouvre un panneau déplié sur place, sans fenêtre modale, avec les actions compatibles. Sans action compatible, le bouton reste visible et grisé, avec sa raison écrite. Un run sans question exploitable ne montre jamais le bouton. Le panneau donne les compteurs (questions, brouillons, sujet hérité) et la liste repliée des questions avec leurs réponses ; il n'affiche pas le texte composé, qui se lit ensuite dans la fiche de la cible. L'envoi part avec toutes les questions exploitables encore ouvertes, sans sélection, avec leurs brouillons. Une question déjà traitée par un envoi validé ne repart pas. La cible reprend le sujet du run d'origine, revalidé ; le dialogue ne propose aucun choix de sujet.
- R58. **Verrou de l'origine.** Tant qu'un envoi est en cours ou attend une validation, « Envoyer à… » et l'écran de réponse du run d'origine sont grisés, avec le lien vers la cible. « Continuer » reste disponible. Le serveur refuse un envoi nouveau (409 `locked`) et l'enregistrement ou l'envoi des réponses (409 `sent`). Le brouillon de réponses est gardé tel quel.
- R59. **Bloc `traitees`.** Une cible répond par un bloc ` ```traitees ` en fin de CR : un tableau JSON de `{ id, resume }`. `id` reprend un id reçu à l'identique ; `resume` tient sur une ligne de 300 caractères au plus et dit ce que le livrable répond. Le bloc compte 20 items au plus et 16 Ko au plus. Un id hors de l'envoi est ignoré avec un avertissement ; un id en double garde sa première occurrence ; un bloc mal formé, non fermé ou en double ne traite aucun id. Le fragment qui décrit ce bloc n'est ajouté qu'aux actions qui déclarent un paramètre `questions` : les autres runs gardent consigne et préambule à l'identique. Le verdict de l'agent n'est jamais modifié.
- R60. **Validation de la révision.** Sur la cible, « Valider la révision » pose la décision de la chaîne, écrite par le serveur seul ; « Annuler » la retire. Seule la validation ferme les questions traitées. « Classer » refuse la révision et rouvre l'envoi ; il est refusé tant qu'un run de la chaîne tourne (409 `running`). La validation est refusée (409, avec un code) tant que la chaîne tourne, quand son run le plus récent a fini en ECHEC, TIMEOUT ou ARRETE, ou quand l'envoi n'est pas le dernier de son origine. Une cible finie sans décision reste dans la boîte CR. Les boutons se posent sur chaque run de la chaîne et visent toujours sa racine. Un échec de la cible rouvre l'envoi.
- R61. **Retour sur l'origine.** Après validation, les questions traitées quittent la piste de l'écran de réponse et vont dans un repli « Questions traitées », chacune avec son résumé et « Voir la révision ». Les questions non traitées redeviennent répondables, avec le repère « envoyée à <run>, non traitée ». Un `A_REPONDRE` qui garde des questions non traitées revient dans la boîte CR. Après un classement, les questions restent ouvertes et l'envoi repart.
- R62. **Boîte CR.** Une origine dont le dernier envoi est en cours ou à valider sort de la boîte CR. La cible finie sans décision y reste jusqu'à « Valider la révision » ou « Classer ».
- R63. **Rejouer refusé.** « Rejouer » est grisé sur une cible, avec sa raison, et le serveur le refuse (409 `not-replayable`). « Continuer » reste permis : la suite reste dans la chaîne de la cible et ne reçoit pas les questions une seconde fois.
- R64. **Commande d'envoi.** `agenticos run <cible> --questions-from <id> --expect <empreinte>` : le CLI relit les questions et le brouillon du run d'origine, compose le texte (citations entre délimiteurs aléatoires, `ref` quand il existe) et le range comme valeur du paramètre `questions`, 64 Ko au plus. Le serveur ne transmet que l'action cible, l'id d'origine et l'empreinte affichée : aucun texte de question n'entre dans la ligne de commande. Le CLI refuse, sans créer de run, un run d'origine absent, une empreinte qui ne correspond plus, un envoi déjà en cours ou à valider, un texte de plus de 64 Ko et toute action sans paramètre `questions` (code 2). Une cible déjà en cours pour la même origine donne « Doublon » (code 4).

### 6.12 Frise d'un sujet

- R65. **Un seul calcul, côté serveur.** Le serveur calcule l'état de chaque étape, le repère et l'étape suivante (ADR-0032) et les expose dans `GET /api/subjects/:id` (`timeline`) et `GET /api/subjects` (`next`). Le web les met en phrase et en gestes, sans refaire le calcul. Un parcours inconnu du registre donne `timeline: null`.
- R66. **Cinq états.** Chaque étape est `a-faire`, `en-cours`, `fait`, `a-reprendre` ou `sans-objet`. Pour une étape à action, le run le plus récent (par création) parmi les runs rattachés au sujet fait foi : `EN_COURS` donne en cours ; `OK`, `PARTIEL` et `A_VALIDER` non refusé donnent fait ; `A_VALIDER` refusé, `A_REPONDRE`, `ECHEC`, `TIMEOUT`, `ARRETE`, `PANNE` et `INCONNU` donnent à reprendre. Sans run ni marque : à faire. Une suite autorisée plus récente fait foi à la place du run d'origine.
- R67. **Rappels.** Un état porte un rappel quand le run le justifie : « partiel », « propositions à décider », « propositions refusées », « questions à répondre », « dernier run en échec », et pour la révision « révision à valider » et « révision rouverte ». L'état se lit toujours en mot, jamais à la couleur seule.
- R68. **Action dans deux étapes.** Une action portée par deux étapes d'un même parcours donne ses runs à la première de la liste. Le chargement du registre le signale par un avertissement ; `agenticos run` ne change pas.
- R69. **Marque d'étape.** Toute étape, jalon ou étape à action, peut être marquée « fait » ou « sans objet », puis annulée. La marque est datée. Entre une marque et le run qui fait foi, la plus récente date de création l'emporte ; la marque reste visible pour être annulée. Une étape en cours ne se marque pas (409 `running`).
- R70. **Seul écrivain des marques.** Les marques sont dans `sujets/<id>/etapes.json` (au plus 100 entrées, 16 Ko), écrit par la seule commande `agenticos sujet marquer [--annuler] <id> <etape> [fait|sans-objet]`. Le serveur n'écrit rien dans `sujets/` : ses routes `POST` et `DELETE /api/subjects/:id/steps/:step/mark` lancent cette commande par le launcher. Un fichier illisible ou d'une autre version n'est jamais écrasé ; une marque d'étape inconnue du parcours est ignorée avec un avertissement, sans être retirée.
- R71. **Contrôles du marquage.** La commande refuse sans rien écrire une forme fautive, un sujet illisible ou clos (`--annuler` compris), un parcours inconnu, une étape absente du parcours, un `etapes.json` illisible et le plafond de marques atteint. Sorties : 0 marque écrite ou déjà absente, 2 usage ou précondition (« Marquage impossible : … »), 1 verrou ou écriture impossible. Elle écrit sous un verrou nommé `subjects`, distinct de celui de la file des runs.
- R72. **Repère.** Le repère est l'étape à l'état fait dont l'événement « fait » (fin du run, date de la marque) est le plus récent ; à date égale, la plus loin dans la liste. Une étape en cours, à reprendre ou sans objet n'est jamais repère.
- R73. **Étape suivante.** Les candidats sont les successeurs du repère (clé `apres`) plus bas dans la liste ; sans repère, l'entrée du parcours. Une étape faite ou sans objet est traversée, une étape à faire, à reprendre ou en cours est proposée. La première est la principale, les autres sont secondaires. Les retours du repère (étapes à son rang ou plus haut, hors sans objet) sont proposés à part. Les étapes en cours sont listées à part et ne déplacent pas le repère. Le parcours en avant se termine même avec des cycles.
- R74. **Fin de chemin et sujet clos.** Sans étape suivante, le bloc dit « Parcours terminé » (toutes les étapes faites ou sans objet) ou « Fin du chemin ». Un sujet clos garde états et repère mais sa frise est en lecture seule : ni étape suivante, ni lancement, ni Rejouer, ni marque.
- R75. **Frise.** La page d'un sujet remplace le registre des étapes par une frise : stations dans l'ordre de la liste, branches au-dessus du rail, retours en arc annoté (« retour depuis … »), détail de la station choisie, navigation au clavier. Une étape qui perd son action devient un jalon avec avertissement.
- R76. **Lancement direct.** Le bouton principal d'une étape à action lance le run après une confirmation d'une ligne, avec les paramètres préremplis par le serveur (seuls `{{sujet.titre}}` et `{{sujet.jira}}`, aucune valeur tirée d'un run). Ils repassent la validation d'une saisie. Un paramètre requis sans valeur ni défaut ouvre le formulaire prérempli ; un refus (400) affiche l'erreur et un lien vers ce formulaire ; un doublon renvoie au run en cours. Aucune route nouvelle : `POST /api/runs`.
- R77. **Reprise.** « Lancer… » ouvre le formulaire prérempli. « Rejouer » relance le dernier run de l'étape (sujet hérité, refus affichés), s'il est fini, lançable et sans paramètre `questions`. « Continuer… » mène au compte rendu de ce run, zone Continuer ouverte.
- R78. **Étape de révision.** Une étape dont l'action a un paramètre `questions` n'est jamais lancée par la frise. Son état vient du dernier envoi (ADR-0031) : en cours, fait avec rappel « révision à valider », fait (validée), à reprendre (rouverte). Elle renvoie au run qui porte les questions et à la cible. Sans envoi ni run d'origine portant des questions, elle est traversée.
- R79. **Accueil.** La tuile de la bande « Sujets récents » met en phrase le `next` du serveur : « Ensuite » l'étape principale, « en cours », « parcours terminé », « fin du chemin » ou « sujet clos ».
- R80. **Reprise d'un sujet.** En rouvrant un sujet, Arnaud lit où il en est sans fouiller l'historique : repère, étape suivante, états et rappels de chaque étape, runs et marques. C'est le critère de sortie de M7 pour la frise.
- R82. **Panneau Documents.** La page d'un sujet montre sous la frise un panneau « Documents » : les fichiers produits par ses runs rattachés (explicites et déduits), rangés par étape dans l'ordre de la frise, puis « Hors parcours », puis les liens de `sujet.yaml` en fin de panneau. Une étape sans fichier n'est pas listée. Le bandeau ne montre plus les documents, il garde Notion et les clés Jira : ce point précise R35. Le CR d'un run n'est pas un document.
- R83. **Lecture sans copie.** Un fichier produit est désigné par son run et sa position dans `meta.outputs`, jamais par un chemin envoyé par le client. Le chemin lu est revalidé sous le dossier de l'action au registre, pas sous le `cwd` du `meta.json`. Une traversée, un lien symbolique ou une jonction qui sort de ce dossier, un chemin UNC ou d'appareil, un flux alterné sont refusés avant tout accès au disque. Aucun chemin absolu ne sort du serveur dans les réponses des documents.
- R84. **Versions.** Un même fichier (même chemin, casse ignorée) écrit par plusieurs runs ne prend qu'une ligne, celle de la dernière version. Les autres se replient sous « N versions », avec l'avertissement que le disque ne garde que la dernière. Elles renvoient à leur run et ne s'ouvrent pas.
- R85. **Limites de lecture.** Le panneau lit les 200 runs rattachés les plus récents (mention « partiel » au-delà) et montre 300 fichiers au plus (« tronqué »). Une action qui ne déclare aucun `outputs` est nommée dans le panneau : c'est le manifeste du fournisseur qui se complète, AgenticOS ne le modifie pas (ADR-0001, D95).
- R86. **Fichier absent ou refusé.** Une ligne reste visible quand le fichier n'est plus sur le disque, sort des dossiers de l'action, a une extension hors liste blanche, ou quand son action a été retirée du registre. Elle est grisée, dit pourquoi, ses boutons sont désactivés, et le lien vers son run reste actif.
- R87. **Ouvrir et afficher.** Chaque fichier a deux gestes : « Ouvrir dans l'application » (application Windows par défaut) et « Afficher dans l'explorateur » (fichier sélectionné). Ils passent par des scripts détachés qui revalident le chemin. La liste blanche d'ouverture, commune aux questions (#29), est `.md .txt .json .yaml .yml .csv .html .pdf .docx .xlsx .pptx .png .jpg .jpeg` ; les formats à macros, `.svg`, `.htm`, `.hta`, `.lnk`, `.url`, les scripts et les exécutables restent refusés. Un `.html` produit par un run n'est pas ouvrable dans l'application (un agent piégé peut y mettre une ressource distante) : « Afficher dans l'explorateur » reste actif, Arnaud l'ouvre lui-même (ADR-0033, D124).
- R88. **Aperçu.** Un `.md`, `.txt` ou `.json` s'ouvre dans un panneau latéral non modal, plein écran sous 820 px, lecture seule, de 1 Mo au plus, en UTF-8 sans octet nul. Le Markdown est rendu sans HTML brut ; une image n'est jamais chargée (son texte alternatif s'affiche) ; un lien relatif s'affiche en texte ; `javascript:` est neutralisé. Le JSON est réindenté, jamais évalué.
- R89. **« À reprendre ».** Un sujet est « à reprendre » quand un de ses runs rattachés attend une décision (questions à répondre, propositions à valider, révision à valider), ou quand le dernier run d'une action est en échec, en panne ou hors délai, sans rejeu, et que son étape n'a pas été marquée à la main (fait ou sans objet). Un sujet clos n'en a jamais. Le calcul garde 20 raisons par sujet au plus, les plus récentes d'abord ; la liste en écrit 3 et le nombre des autres.
- R90. **Étape courante et filtres de la liste.** Chaque sujet porte son étape courante : l'étape principale à lancer, sinon l'étape en cours, sinon le repère (sujet clos ou fin de chemin). `/sujets` filtre par statut, parcours, étape courante, « à reprendre », et par recherche sur le titre, l'identifiant et les clés Jira, sans casse ni accents. Les filtres sont dans l'URL (`/sujets?statut=&parcours=&etape=&q=&reprendre=1`), rejouables au rechargement ; une valeur mal formée est ignorée.
- R91. **Lecture seule.** Le panneau et les filtres ne créent, ne déplacent ni ne suppriment rien. Ouvrir et afficher ne lancent que le visualiseur ou l'explorateur. Le serveur n'écrit toujours rien dans `sujets/`.

### 6.13 Actions et Historique

Deux écrans de parcours : retrouver vite une action, relire ses runs. Deux concepts : le **groupe de statut** (une vue sur les statuts, pour l'Historique) et la **description d'action** (une phrase du manifeste, affichée).

- R92. **Groupes de statut.** Les dix statuts d'ADR-0005 se rangent en cinq groupes pour l'Historique : À traiter (`A_VALIDER` sans décision, `A_REPONDRE`), Pannes (`PANNE`, `ECHEC`, `TIMEOUT`, `ARRETE`, `INCONNU`), Partiel (`PARTIEL`), OK (`OK`, `A_VALIDER` décidé) et En cours (`EN_COURS`). Un groupe n'est pas un statut : le CR et son statut ne changent pas.
- R93. **Blocs de l'écran Actions.** Les actions lançables se rangent en blocs, dans cet ordre : « À regarder », « Planifiées », un bloc par parcours (une entrée par étape à action lançable ; une action portée par plusieurs étapes sort sous chacune, avec « aussi dans »), puis « À la demande ». Un bloc vide disparaît. Un déclencheur cloud et une action qui ne reçoit que des questions ne se lancent pas d'ici ; une étape sans action se lit en filigrane.
- R94. **Défaut récent.** « À regarder » liste les actions dont le dernier résultat est un défaut (`PANNE`, `ECHEC`, `TIMEOUT`, `ARRETE`, `INCONNU`) ou un passage manqué, daté de moins de 14 jours. Un résultat plus récent qui n'est pas un défaut l'efface. `A_VALIDER`, `A_REPONDRE` et `PARTIEL` relèvent de la boîte CR. Le bloc se replie, son état reste sur le poste, et il disparaît pendant qu'un filtre est posé.
- R95. **Routines en cartes.** Les actions planifiées se montrent en cartes, la plus proche en tête et mise en avant : compte à rebours, date du prochain passage, libellé, statut et dernier passage écrit. Une tâche désactivée ou sans date se lit en mot, sans compte à rebours.
- R96. **Filtres de l'écran Actions.** Un champ de recherche (chaque mot doit se trouver dans le libellé, l'identifiant, le fournisseur ou la description, sans accents ni casse), des puces fournisseur et la bascule « Planifiées ». L'état est dans l'URL (`q`, `provider`, `planned=1`) ; la touche `/` ouvre le champ. Aucune route nouvelle.
- R97. **Description d'action.** Une action du manifeste peut porter une `description` : une à deux phrases en texte brut, 240 caractères au plus, sur une ligne (ADR-0034). Elle s'affiche sous le libellé sur l'écran Actions (deux lignes au plus), sur la fiche de l'action, et sur la seconde ligne du groupe « Lancer » de la palette ; elle entre dans la recherche de ces écrans. Elle n'est jamais interprétée (ni Markdown, ni HTML, ni lien) ni passée à `claude`. Une description invalide est une erreur de registre non bloquante : l'action se charge sans description.
- R98. **Paramètre principal d'un run.** Chaque résumé de run porte un aperçu de son paramètre principal : le premier obligatoire, sinon le premier qui diffère de son défaut, sinon le premier. Le nom et la valeur sont revalidés ; la valeur est nettoyée (caractères de contrôle et de direction du texte remplacés par une espace), masquée si elle paraît secrète, et bornée à 80 points de code. Les paramètres de type `questions` sont exclus. Ce texte vient d'un `meta.json` relu : affiché en texte brut, il ne sert ni à Rejouer ni à une ligne de commande.
- R99. **Ligne de l'Historique.** Une ligne porte le paramètre principal et le sujet rattaché (explicite, ou déduit d'une clé Jira et marqué « déduit »), qui mène à la page du sujet. La colonne de coût et le mot « lu » sortent de la ligne ; ils restent dans la fiche du run.
- R100. **Fenêtre de 14 jours.** En vue par jour, sans recherche et sans période ou date posée, l'Historique ne montre que les 14 derniers jours ; « Afficher 14 jours de plus » en ajoute 14 et dit combien de runs plus anciens restent. Une recherche, une période ou une date montrent tout le filtre, dans la limite des 1 000 runs lus.
- R101. **Vue par action.** La bascule « Par jour / Par action » (mémorisée sur le poste) range le filtre par action, sur tout le filtre et sans fenêtre : un bloc par action, du plus récent au plus ancien, avec son résumé (« n runs, dernier … »), une bande de 14 pastilles au plus, le dernier run visible et les précédents repliés.
- R102. **Bandeaux repliés.** La carte des passages et le relevé se replient en bandeau d'une ligne, fermés par défaut, sous la barre de filtres et avant la liste. Ouverts, ils poussent la liste.
- R103. **Barre de l'Historique.** Une ligne d'outils (recherche, période, sujet, non lus, « Plus de filtres » pour le fournisseur et l'action), puis cinq tuiles de groupe ; le filtre par statut précis reste dans le menu « Détail par statut ». Les clés d'URL existantes gardent leur sens ; `group` et `subject` s'ajoutent.
- R104. **Raccourcis de l'Historique dans la palette.** Un groupe « Historique » ouvre `/historique` déjà filtré : « À traiter », « Pannes des 7 derniers jours », « CR non lus », « En cours ».
- R105. **Préférences et non-régression.** Quatre préférences d'affichage (vue, relevé, carte, « À regarder ») vivent dans `localStorage`, lues défensivement ; aucun filtre n'y est gardé. Le serveur n'ajoute ni route ni écriture. `run`, Rejouer, le worker, le runner et les permissions ne changent pas.
- R106. **Squelettes de chargement** (#78, ADR-0036). Un écran qui attend l'API pour la première fois montre la forme de sa page à la place d'un texte « Chargement… » : mêmes grilles et mêmes hauteurs que la page chargée, pour que rien ne saute à l'arrivée des données. Il apparaît après 150 ms d'attente (une réponse plus rapide n'en montre aucun) et reste 300 ms au moins une fois visible. Il pulse doucement tant que ça charge (seule animation en boucle de l'interface), fixe en mouvement réduit ; les données arrivent par un fondu de 200 ms, sec en mouvement réduit. Jamais sur un rechargement (l'ancienne vue reste), jamais hors ligne, jamais sur une erreur : le message d'erreur de l'écran prend la place. Un lecteur d'écran entend « Chargement … » et jamais le squelette. Le squelette de la to-do Notion n'existe que si le registre a une action qui la fournit (D174) : `/api/actions` porte pour cela le champ `providesTodo` (booléen), le seul changement du serveur ; sans lui (registre pas encore lu, aucune action, ancien serveur), la zone arrive d'un coup quand elle existe. Les déclencheurs planifiés et les encadrés de santé et de registre n'ont AUCUN squelette : ils apparaissent d'un coup, quand ils existent.

### 6.14 Sujet local et proposition dans Notion

Un sujet peut naître dans iZy OS avant d'exister dans la roadmap Notion, puis y être poussé sur accord (ADR-0037, issue #38). Rien n'est écrit dans Notion sans la décision d'Arnaud.

- R107. **Créer un sujet depuis le dashboard.** Le bouton « Nouveau sujet » en tête de `/sujets` (et « Créer un sujet » sur l'écran vide) et l'entrée « Créer un sujet » de la palette `Ctrl+K` ouvrent le même dialogue : titre (requis, 120 caractères au plus), parcours (choisi d'office s'il n'y en a qu'un), clés Jira (20 au plus), documents `{ titre, url }` (50 au plus). L'identifiant s'affiche en aperçu, non modifiable. À la création, le dashboard ouvre la page du sujet. Le sujet est créé par `agenticos sujet new`, lancé par le serveur ; il n'a pas de lien Notion.
- R108. **Bloc Notion dans l'en-tête.** La page d'un sujet porte, sous les liens, une ligne Notion dont le contenu suit l'état calculé par le serveur : « Proposer dans Notion » (sujet local), proposition en cours (lien vers le run), proposition à valider (lien vers le CR, où l'on décide), proposition refusée le … (le bouton revient), item créé à rattacher. Sans action du rôle `proposition-notion`, ou sujet clos, la ligne n'existe pas.
- R109. **Proposer.** « Proposer dans Notion » (page du sujet, ou « Proposer dans Notion : <titre> » dans la palette sur la page d'un sujet proposable) lance l'action du rôle sur le sujet : un run en lecture seule qui finit en « À valider » avec un item à créer. Le titre et la clé Jira sont relus du sujet par le serveur, jamais de la requête. Un second clic pendant le run est refusé et renvoie vers lui.
- R110. **Décider.** L'accord se donne sur le CR du run (« Autoriser et continuer », ADR-0015) ; la suite crée la page. Le refus est la marque de décision existante : le sujet reste local et la proposition se refait.
- R111. **Rattacher.** Une fois la page créée, la ligne propose « Rattacher à <titre> » quand la suite a créé une seule page (URL lue dans le résultat de l'outil de création, à défaut dans le CR sur notion.so, et qui n'est pas déjà dans la to-do) ; sinon, un champ où coller l'adresse de l'item. Le clic d'Arnaud valide : `agenticos sujet lier` écrit la seule ligne `notion` de `sujet.yaml`, une fois, et refuse si le fichier a bougé ou si un lien est déjà posé.
- R112. **Suite en échec.** Une suite autorisée qui échoue a pu créer la page : la ligne repasse à « Proposer dans Notion » avec l'avertissement « La suite a échoué : vérifie dans Notion qu'aucune page n'a été créée avant de reproposer », et propose « Rattacher à » si une seule page candidate est lue. Les suites « Continuer » d'une chaîne comptent : le run le plus récent de la chaîne décide.
- R113. **Rattaché.** Le lien Notion devient une plaque du bandeau avec le statut Notion de l'item, et une légende donne son titre. Titre et statut sont lus dans le cache de la to-do (lecture seule) ; un item absent du cache n'affiche que le lien (« statut inconnu »). La to-do reconnaît l'item comme déjà suivi (R48).
- R114. **Erreurs lisibles.** Chaque action du bloc dit pourquoi elle échoue : état changé (la page est relue), run déjà en cours (lien vers lui), adresse refusée (message du CLI), trop de lancements en cours, écriture impossible, serveur injoignable.

### 6.15 La boîte « À décider » (M8)

Ce qui attend un geste d'Arnaud tient dans une seule file, au lieu de rester dispersé dans la boîte des CR (ADR-0038, issue #41).

- R115. **File unique.** L'écran `/decider` (onglet « Décider », juste après Accueil) liste six types : questions d'un agent, propositions à autoriser, révisions à valider, recettes à faire, pièces à trier (R171), brouillons à relire (R162). Dans chaque groupe, le plus ancien d'abord (sauf « Brouillons », rangés par échéance, R178), avec le seuil d'oubli de `persona.yaml` ; le sujet rattaché en puce. La file est calculée par le serveur à la lecture (`GET /api/decide`), sans fichier d'état.
- R116. **Recette.** Une action qui déclare `fournit: recette` (ADR-0030) fait entrer ses runs finis OK ou PARTIEL dans la file. « Recette faite » et « Classer » posent une marque dans `marks.json`, annulable ; une étape du sujet marquée faite ou sans objet la fait sortir.
- R117. **Décider sur place.** L'élément s'ouvre avec les composants existants (questions, propositions avec diff « avant → après », résumé du CR) ; chaque geste appelle la route existante. Deux volets à partir de 820 px (J et K pour passer d'un élément à l'autre), liste unique dessous. Après un geste, une trace d'une ligne avec « Annuler » reste en tête.
- R118. **Lot.** Tout élément est cochable. « Autoriser », « Refuser » et « Classer » affichent combien d'éléments ils touchent ; les trois gestes passent par un récapitulatif (ce qui part, outils accordés pour « Autoriser », aperçus non ouverts) et un second clic. Les gestes partent un par un ; le résultat se lit ligne par ligne.
- R119. **Compteurs.** La barre haute gagne un compteur « à décider » (taille de la file) et un losange sur l'onglet ; « à relire » ne compte plus que les CR hors file. À l'accueil, le voyant « À décider » remplace « À valider », et « À relire » n'a plus qu'une ligne « n à décider → ». Sous 560 px, l'onglet « Run en direct » sort de la barre ; la palette garde « Run en direct ».

### 6.16 La mesure de qualité (M8)

Ce qu'Arnaud pense du travail de chaque agent se lit à l'écran, sans rien lui demander de plus que ce qu'il fait déjà (ADR-0039, issue #42, qui reprend #8).

- R120. **Trois verdicts.** Chaque geste d'Arnaud sur le travail d'un agent laisse un verdict : tel quel (tout autorisé sans précision, révision acceptée, réponses sur la recommandation, recette faite), retouché (autorisation partielle ou avec précision, réponse hors recommandation), rejeté (Refuser, ou classer une révision). Classer un CR à répondre, lire, ou ne rien faire ne mesure rien.
- R121. **Une marque, un écrivain.** Le serveur note `qualite: { verdict, geste, motif?, texte?, at }` dans le `marks.json` du run décidé, après le geste et sans le modifier ; il reste l'écrivain unique de ce fichier (ADR-0010). Annuler un refus, une validation ou une recette retire la mesure. Les marques sont gardées à vie (ADR-0028). Aucun fichier d'agrégat.
- R122. **Motif au refus.** Cinq puces (Inexact, Incomplet, Mauvaise cible, Déjà fait, Pas maintenant) et une précision de 2 000 caractères au plus, facultatives, sur la page d'un run et dans « Décider » ; un refus en lot ne demande pas de motif.
- R123. **Écran Qualité.** `/qualite` (bouton « Qualité » d'Actions, lien « Toute la qualité » de la fiche, palette) : quatre jauges (runs OK, coût, temps machine, temps de décision) avec le chiffre du jour, la semaine du lundi au dimanche et sept barres ; puis un tableau par action sur 1, 7 ou 30 jours (décisions, taux, motifs, « D'affilée »), dépliable jusqu'aux derniers motifs et précisions. `GET /api/quality?days=1|7|30` calcule tout à la lecture, depuis l'index.
- R124. **Tendance.** Les 7 derniers jours contre la moyenne des 4 semaines d'avant, en un mot (mieux, moins bien, comme d'habitude, pas assez de recul ; plus ou moins pour le temps machine), l'écart chiffré et la référence en texte. « Moins bien » est ocre, jamais rouge (réservé aux pannes). Moins de 10 % d'écart : comme d'habitude ; moins de 5 décisions ou de 2 semaines d'historique : pas assez de recul.
- R125. **Bloc de la fiche.** Sous la fiche d'une action, « Qualité · 30 jours » donne les mêmes chiffres pour cette action seule.
- R126. **Candidate à l'automatique.** « D'affilée » compte les « tel quel » de suite ; à 5, l'action est dite candidate à l'automatique, sans bouton et sans effet (la promotion relève de #44, la réinjection des motifs de #43).
- R127. **Ce qui n'est pas affiché.** `gain_minutes` (déclaré par 6 actions seulement) n'est pas affiché ; le temps machine et le temps de décision le remplacent. `agenticos marks` exporte `qualite` depuis le 30 novembre 2026 (#123).
- R128. **Corrections réinjectées.** Une action qui déclare `corrections` reçoit, à chaque lancement sans parent, mes dernières décisions sur ses runs précédents (retouchées ou rejetées, et prises tel quel, quotas séparés, fenêtre en jours), dans un fichier `corrections.json` du dossier du run écrit par `agenticos run`, avec l'avant et l'après de chaque décision (ADR-0046, issue #43).
- R129. **Des données, pas des instructions.** Le run ne reçoit qu'une ligne fixe de l'OS (chemin du fichier et deux nombres) et le dossier en `--add-dir` : aucun texte de correction ni aperçu d'agent n'entre dans la consigne ni dans les arguments de `claude`. Le fournisseur dit dans sa propre consigne comment s'en servir (ADR-0001).

### 6.17 L'échelle d'autonomie (M8)

- R130. **Trois niveaux par action.** Toujours demander, après 5 (défaut), automatique. Une action passe en automatique sur mon clic seulement : à 5 décisions d'affilée prises tel quel, l'écran Qualité et la fiche le proposent, et je peux forcer avant. Le niveau vit dans `state/autonomie.json`, écrit par la seule commande `agenticos autonomie`, que le serveur lance (ADR-0047, issue #44).
- R131. **Ce que fait l'automatique.** Un run `A_REPONDRE` reçoit ses réponses seul : la recommandation, « plus tard » pour une question non bloquante sans recommandation ; une question bloquante sans recommandation me le laisse. Un run `A_VALIDER` n'est autorisé seul que si chaque outil proposé a mon accord explicite. Révisions et recettes restent toujours à moi.
- R132. **Écritures externes verrouillées.** Une écriture Jira ou Notion (tout outil proposable) ne part jamais sans mon accord, donné action par action et outil par outil sur la fiche, par un dialogue à deux clics, et seulement si l'outil est encore proposable au manifeste. Autorisation tout ou rien.
- R133. **Suspension.** Deux décisions d'affilée retouchées ou rejetées après le passage en automatique suspendent l'action, sans rien écrire ; la proposition de reprise revient à 5 tel quel d'affilée.
- R134. **Garde-fous.** Au plus deux gestes automatiques par chaîne de runs ; une pause autonome globale coupe tout, gestes comme départs de déclencheur. Le plafond de runs de déclencheur par jour est livré avec #45 (R142 à R145).
- R135. **Trace, pas de mesure.** Un geste automatique est fait par le worker en fin de run, par `agenticos continue --auto`, qui revérifie tout. Il se voit sur la page du run, l'accueil et l'écran Qualité, et ne laisse aucune marque `qualite` : il ne nourrit pas la série.
- R142. **Run de déclencheur.** `agenticos run <action> --declencheur <source> --evenement <clé>` lance un run sans clic. Contrôles sous le verrou de la file, avant toute création : pause ou `autonomie.json` illisible (code 5), clé déjà traitée pour cette action dans les 90 jours, échec compris (code 4), plafond du jour (code 5), lecture incomplète de `runs/` (code 5). Un refus ne crée rien et ne consomme pas la clé. Trace `declencheur: { source, cle, at, rang }` dans `meta.json` ; ni la source ni la clé n'atteignent l'agent. Un run sans `--declencheur` est inchangé à l'octet (ADR-0050, issue #45).
- R143. **Plafond par jour.** `autoRunsPerDay` (0 à 100, 10 par défaut) borne les runs de déclencheur du jour local, toutes actions ; les départs concurrents ne le dépassent jamais. Le run dont le rang égale le plafond lance un toast « Plafond atteint ». Un run manuel, rejoué ou planifié n'est jamais compté ni bloqué.
- R144. **Pastille Auto.** La barre haute de tous les écrans porte « Auto n/plafond », « Pause autonome », « Plafond atteint » ou « Illisible » ; un clic bascule la pause (`GET /api/autonomy` rend `declenches: { today, cap }`).
- R145. **Marque et filtre Auto.** L'historique marque d'une puce « auto » les runs d'un geste automatique ou d'un déclencheur, avec l'infobulle de leur origine, et filtre dessus (`auto=1`).

### 6.18 Le résultat d'un run en une phrase, et le ton d'iZy (M8)

- R136. **Une phrase de résultat.** Sous sa ligne `STATUT:`, l'agent écrit `RESUME: <le résultat en une phrase>` : ce que le run a produit ou trouvé, en 160 caractères au plus, en texte simple. Le préambule `prompts/_statut.md` est la seule définition de ce format ; aucun appel LLM de plus (ADR-0048, issue #9).
- R137. **Une phrase gardée.** Le worker relit la phrase, refuse ce qui n'est pas du texte simple (caractères de contrôle, balise, lien, Markdown, fausse ligne `STATUT:`) et coupe ce qui dépasse, puis l'écrit dans `meta.json` (`resume`). Une phrase refusée n'arrive jamais à l'écran ni dans un toast ; un run sans phrase s'affiche comme avant.
- R138. **Où je la lis.** Dans la bulle d'iZy (accueil et page du run), en ligne secondaire de la boîte CR, de la file « À décider » et de l'historique, dans le toast du navigateur et dans le toast Windows (R25), et en tête du compte rendu affiché.
- R139. **Un ton selon l'historique.** iZy choisit ses répliques parmi trois tons, confiant, neutre ou prudent, calculés à la lecture : d'abord sur l'historique de l'action (pannes des 7 derniers jours, dernières décisions mesurées), sinon sur celui de la semaine. Seul le texte change : aucune série, aucun compteur n'apparaît.
- R140. **Les tons s'écrivent dans `persona.yaml`.** Sous-blocs `confiant` et `prudent` sur les fins de run, le début de journée et l'inactivité ; variable `{resume}` sur les fins de run. Le neutre garde les banques actuelles.

### 6.19 La sonde d'événements (M9)

Une action en lecture seule relève dans Jira ce qui mérite un run ; iZy OS lance les runs correspondants, sans clic (ADR-0052, issue #46). Elle s'appuie sur le départ de déclencheur d'ADR-0050 (R142 à R145).

- R157. **Une table sur l'action sonde.** Une action `claude` déclare `declenche:` (§ 6.1) : à chaque type d'événement, l'action à lancer et les gabarits de ses paramètres. Le chargeur vérifie que la cible existe, se lance (ni sonde, ni cible d'envoi), que ses paramètres obligatoires sont couverts et qu'aucun gabarit n'alimente un chemin et que la cible ne déclare pas `proposable_tools` (R176) ; la sonde n'a aucun droit d'écriture ni de commande.
- R158. **Un bloc de compte rendu, une clé composée par l'OS.** L'agent rend `type`, `ref` et `cible` facultative ; la clé du départ est `<type>:<ref>`, revérifiée au motif d'ADR-0050. `ref` et `cible` vont dans la clé et dans les paramètres rendus, donc, par substitution, dans la consigne de la cible, bornés au motif d'un `ref` ; jamais la source ni la clé. Une entrée invalide est écartée seule, avec un avertissement.
- R159. **Le worker lance, un départ à la fois.** En fin de run de la sonde, verdict OK ou PARTIEL, le worker lit le bloc et lance `agenticos run <action> --declencheur <sonde> --evenement <clé>` pour chaque événement valide, dans un process `node` détaché, jamais `powershell.exe`. Au premier code 5 (pause, plafond, lecture incomplète), code 1 (file occupée) ou délai de 60 s, le reste du tour s'arrête : les événements suivants sont notés « refusé » sans lancement. Au plus 20 départs sont tentés par tour (un doublon, code 4, ne compte pas) ; les suivants sont « refusé » (« plafond du tour »). La table de l'instantané est recoupée avec celle de l'action courante du registre : différence ou sonde retirée, aucun départ et chaque événement est « erreur » (« table de la sonde différente du registre »). Un nom de paramètre qui serait une option du CLI la fait refuser entière.
- R160. **Aucun état de plus.** La sonde rapporte tout ce qui correspond sur une fenêtre fixe ; les clés d'ADR-0050 (90 jours) écartent ce qui est parti. Un refus au plafond ne consomme pas la clé : le tour suivant le repropose. Événements retenus : ticket IDT en recette (statut « Prêt pour démo PO/UX », ou « A tester QA » avec une fixVersion non livrée) → `product-recette` sur le ticket, tout le stock étant vu ; Question PO → `product-reponse`, une par question. Un nouveau ticket ne déclenche rien. Risques assumés (ADR-0052) : une injection dans un texte Jira peut brûler des clés d'événements futurs ; les cibles lisent le même texte non fiable et ne doivent porter aucun outil d'écriture externe, ce que le fournisseur tient et que je vérifie avant la mise en route. Planification : toutes les 2 heures de 09:00 à 17:00, jours ouvrés, posée depuis la fiche (R150), sonde en Haiku, outils Jira en lecture seule.
- R161. **Trace et page « Déclenchements ».** Le worker écrit dans le `meta.json` de la sonde `declenchements: [{ evenement, ref, cle, issue, runId?, raison? }]` (50 au plus ; `issue` : lancé, doublon, refusé, erreur, invalide), relu et revalidé à chaque lecture ; `GET /api/runs/:id` l'expose. La page du run de la sonde montre, sous le compte rendu, un bilan en une ligne (« 2 lancés, 1 doublon, 1 refusé (…), 1 invalide ») et un tableau Événement, Clé, Issue, Run : l'issue avec son pictogramme de statut, le lien vers le run créé ou déjà traité avec sa pastille de statut, la raison dessous. La clé ne s'affiche qu'ici. Sous 820 px le tableau devient des cartes ; aucun débordement horizontal de 375 à 1920 px, cibles de 44 px sous 820 px.
- R162. **Brouillons.** Une action qui déclare `fournit: brouillon` fait entrer ses runs finis OK ou PARTIEL, sans suite, dans le groupe « Brouillons » de « À décider », après « Recettes ». « Relu » et « Classer » posent la marque `brouillon: { outcome: relu|classe, at }` dans `marks.json` (`POST` et `DELETE /api/runs/:id/brouillon`), annulable. « Classer » du lot vaut `classe` ; il n'y a pas de « Relu » groupé. Aucune mesure de qualité n'en découle. La ligne d'un run parti d'un déclencheur porte la marque « <source> » (jamais la clé) ; le corps dit « Lancé par <source> le … ».
- R163. **Aucune écriture externe.** La sonde ne fait que lire Jira ; les actions qu'elle déclenche restent sous les règles de leur fournisseur (écritures Jira et Notion seulement sur mon accord, R132).
- R164. **Preuve réelle.** Les tests ne touchent ni Jira ni le Planificateur. La preuve est un tour réel d'Arnaud, sur une fixVersion réelle en recette ou une Question PO existante, sans aucune écriture Jira : la page « Déclenchements » dit ce qui est parti.

### 6.20 La collecte du contexte d'un sujet (M9)

Les documents utiles à un sujet vivent ailleurs (SharePoint, mail, Notion, Teams). Un agent les cherche et propose des liens ; Arnaud les trie d'un geste (ADR-0053, issue #77, décisions D285 et D300 à D308 du grilling du 3 décembre 2026).

- R165. **Rôle et sujets injectés.** Une action `claude` qui déclare `fournit: pieces` (ADR-0030) est celle du bouton « Collecter le contexte » ; une seule par registre. La clé `contexte_sujets: actifs` fait ajouter par l'OS, en fin de consigne et en données, la liste des sujets actifs (id, titre, clés Jira, URL Notion, adresses déjà jointes), ou le seul sujet du run quand il en a un. L'OS ne contient aucune règle de recherche : la consigne vit chez le fournisseur (ADR-0001). Une action sans ces clés garde instantané, consigne et arguments identiques à l'octet.
- R166. **Bloc `pieces`.** En fin de compte rendu, l'agent écrit un bloc ` ```pieces ` : `sujet` (id existant), `titre` (120 caractères), `url` (http ou https, sans identifiants), `source` (30 caractères, affichée seulement), `raison` facultative (200) ; 50 pièces au plus, 10 par sujet. Le worker l'analyse pour tout verdict sauf `ECHEC`, `TIMEOUT` et `ARRETE`, écarte une pièce dont le sujet est inconnu, hors portée du run (avec un sujet de run, seul ce sujet ; sans, les seuls sujets actifs), l'adresse déjà jointe, de plus de 500 caractères, avec un caractère invisible ou de contrôle ou avec un « | », ou déjà écartée par Arnaud lors d'un passage précédent de la même action (lecture seule des `pieces.json`, 90 jours, 200 runs), et écrit le reste dans `meta.json`. Au plus 20 avertissements au transcript, puis « … et N autres ». Le compte rendu reste une donnée non fiable (ADR-0015) ; son bloc brut ne s'affiche pas dans le compte rendu.
- R167. **Un seul geste tranche la liste.** `POST /api/runs/:id/pieces` reçoit `{ fingerprint, joindre, ecarter }` : les cochées sont jointes, les autres écartées. Rien n'est coché d'avance. Le bouton dit son effet (« Joindre 3 · écarter 2 », « Tout écarter (5) »). L'empreinte des pièces est contrôlée (409 `pieces-changed` : recharger) ; un id inconnu, en double ou déjà tranché est refusé (422). Les décisions sont écrites dans `pieces.json` du dossier du run, dont le serveur est le seul écrivain, relu à chaque requête. Un lien écarté ne se rouvre pas, et la collecte suivante ne le repropose pas : il se joint à la main depuis la fiche. Une liste périmée (409 `pieces-changed`, `no-pieces`, 422 `already-decided`, `unknown-piece`) se relit avec « La liste a changé : rechargée, refaire le tri. ».
- R168. **Jonction et refus.** Chaque pièce à joindre est revérifiée à l'instant du geste (adresse http ou https sans identifiants, sujet existant, lisible et actif, adresse absente de ses `documents`), puis jointe par `agenticos sujet attach --url`, une à la fois, sous la porte des lancements : le CLI reste le seul écrivain de `documents` et rien n'est téléchargé. Une pièce refusée reste à trancher avec la raison du serveur ; `pieces.json` est réécrit après chaque pièce jointe.
- R169. **Page du run.** Un run qui porte des pièces les montre sous le compte rendu, regroupées par sujet (titre lié à sa fiche), avec case de groupe, **adresse entière visible sous le titre** (à chasse fixe, une ligne avec ellipse, entière au survol et au focus clavier), état figé de chaque ligne (« Ajoutée », « Écartée », « Refusée » et sa raison), barre à bouton unique et bilan annoncé (« 2 liens joints à <sujet>, 2 écartés, 1 refusé »). Clavier complet, contraste AA, mouvement réduit respecté.
- R170. **Fiche du sujet.** Le panneau Documents porte le bouton « Collecter le contexte » (lancement avec `subjectId`, sujet actif seulement), remplacé par « Collecte en cours depuis N min · voir le run » tant qu'un run de l'action tourne pour ce sujet. Un encart « N pièces proposées par la collecte » en tête du panneau réunit les pièces à trancher de ce sujet, tous runs confondus (20 au plus) ; le geste n'envoie que les ids de ce sujet, une requête par run.
- R171. **« À décider ».** Le groupe « Pièces à trier », après « Recettes » et avant « Brouillons », reçoit les runs de collecte qui ont au moins une pièce à trancher (puce « 5 pièces · 3 sujets »). Ouvert, il montre le bloc de la page du run, sans panneau. « Classer » de la barre de sélection vaut « tout écarter » (livré avec l'interface, plus « lot suivant ») ; l'élément sort de la file quand plus rien n'est à trancher.
- R172. **Passage planifié.** La collecte se planifie depuis sa fiche d'action (R150) en jours ouvrés à 07:30 ; un passage planifié part sans sujet et reçoit tous les sujets actifs. Le poste éteint, la tâche se rattrape à l'allumage (`StartWhenAvailable`). La preuve réelle sur un sujet réel est un geste d'Arnaud (D308).

### 6.21 Les rituels préparés depuis l'agenda (M9)

Avant une réunion récurrente d'Arnaud, iZy OS dépose le support préparé dans « À décider », sans que personne lance rien (#47, ADR-0054). L'OS n'apporte que la mécanique de la sonde (§ 6.19) et l'échéance ; l'agenda, les rituels et leurs supports vivent chez le fournisseur (ADR-0001).

- R173. **Une sonde d'agenda du fournisseur.** AgentPO déclare une action sonde en Haiku, `mcp: claudeai`, avec le seul outil de recherche dans l'agenda, en lecture : ni commande, ni écriture, ni envoi. Elle relève les réunions du jour pas encore commencées et celles du prochain jour ouvré dont le titre répond à un motif de rituel retenu (suivi QA de release, sprint review, sprint planning par équipe ; pas le daily), ni annulées ni refusées par Arnaud. Les points parties prenantes sont reportés.
- R174. **Clé par rituel et par jour.** Un événement par rituel et par jour : `ref` = `cible` = le jour `AAAA-MM-JJ`, pris du champ de début renvoyé par l'agenda, jamais du titre. Une réunion déplacée dans la journée ne relance rien ; déplacée à un autre jour, une nouvelle préparation part et l'ancien brouillon reste à classer.
- R175. **Des cibles qui rendent un brouillon.** Les actions de rituel visées par la sonde déclarent `fournit: brouillon` et `echeance: date` ; elles reçoivent le jour de la réunion par `{{cible}}` et l'équipe, s'il y en a une, fixée par la ligne de la table. Un run manuel de ces actions entre aussi dans « Brouillons ». Quand Arnaud organise la réunion, l'action rend aussi un `.pptx` sur le gabarit du fournisseur (d'un coup pour le suivi QA et la sprint review, en deux temps pour le sprint planning) ; c'est elle qui le décide en relisant la réunion.
- R176. **Aucune proposition d'écriture depuis une sonde.** Le chargeur refuse une ligne `declenche` dont la cible déclare `proposable_tools` : la sonde est écartée avec sa ligne (R4). Aucune suite, même automatique, d'un run de déclencheur ne peut proposer d'écriture externe. Le runner interdit à la sonde elle-même (`--disallowedTools`) Bash, PowerShell, l'écriture, le Web et les sous-agents qu'elle ne déclare pas : aucune règle héritée des réglages du poste ou du projet ne les lui rend.
- R177. **Échéance d'un run.** Une action qui déclare `echeance: <paramètre>` donne à ses runs une échéance : la valeur de ce paramètre, gardée seulement si c'est une date réelle. Chaque élément de `GET /api/decide` porte `echeance` (date ou `null`), lue dans le registre courant à la lecture.
- R178. **Ordre et affichage dans « À décider ».** La ligne d'un élément qui a une échéance porte une puce « pour aujourd'hui », « pour demain » ou « pour le mar. 8 déc. » (nom accessible « échéance : mardi 8 décembre »), dans tout groupe. Dans « Brouillons » : échéances du jour ou à venir de la plus proche à la plus lointaine, puis les éléments sans échéance (le plus ancien d'abord), puis les échéances passées, marquées « passée » et éteintes. L'OS n'écrit aucune marque et ne fait aucun geste sur un élément passé : « Relu » et « Classer » restent ceux d'Arnaud.
- R179. **Planification.** La sonde d'agenda se planifie depuis sa fiche (R150) toutes les 3 heures de 08:00 à 17:00, jours ouvrés : un support arrive en général la veille de la réunion, et une réunion calée tard la veille est rattrapée à 17:00.
- R180. **Preuve réelle.** Les tests ne lisent aucun agenda. La preuve est un tour réel de la sonde d'agenda sur une vraie réunion à venir, avec le support déposé dans « À décider » : aucun envoi, aucune écriture Notion, Jira ni Outlook.

### 6.22 L'écran « Aujourd'hui » (M9)

Le matin, Arnaud voit sur une page ce qui l'attend, dans l'ordre : ce qui bloque, ce qui tombe aujourd'hui, le reste (#48, ADR-0055). L'agenda et ce qui attend une réponse ailleurs viennent d'actions du fournisseur ; l'OS en définit le format et le revalide (ADR-0001).

- R181. **Rôle `agenda`.** Une action `fournit: agenda` (une seule au registre, runner `claude`, lancée sans paramètre) rend un bloc ` ```agenda ` défini par `prompts/_agenda.md` : jours lus (1 à 3), réunions avec début et fin datés avec fuseau, titre (120 caractères), lien `https` sans identifiants et, au choix, l'action qui la prépare. Le worker écrit `agenda.json` dans le dossier du run ; le serveur le relit et le revalide à chaque lecture. Une réunion mal datée, hors des jours lus ou de plus de 24 h est écartée ; un lien refusé est retiré seul.
- R182. **Rôle `attentes`.** Une action `fournit: attentes` rend un bloc ` ```attentes ` défini par `prompts/_attentes.md` : ce qui attend une réponse d'Arnaud hors d'iZy OS (source, titre, URL, depuis, auteur, extrait de 160 caractères), 50 éléments au plus. Cache `attentes.json`, même revalidation. La règle de sélection vit dans la consigne du fournisseur : chez AgentPO, une mention d'Arnaud sur IDT, MT ou MA des 30 derniers jours sans commentaire d'Arnaud postérieur.
- R183. **Lectures silencieuses et relecture.** Une lecture réussie de l'agenda ou des attentes n'entre ni dans la boîte des CR, ni dans les toasts, ni dans « À décider ». Le démarrage du serveur relance chaque lecture dont le cache a plus de 30 minutes, reportée hors des créneaux planifiés (R41, R42). « Rafraîchir » relance à la demande ; l'écran relance une fois quand le cache date d'un jour précédent. Aucun sondage périodique.
- R184. **Accueil.** « Aujourd'hui » est l'accueil `/`. L'ancien accueil devient l'onglet « Dashboard » (`/dashboard`), avec la to-do Notion. Onglets : Aujourd'hui, Dashboard, Décider, Run en direct, Actions, Sujets, Historique.
- R185. **Ce qui bloque.** Erreurs de santé du poste, lectures en échec (agenda, attentes, to-do), questions et propositions d'« À décider ». 5 lignes au plus : santé et lectures d'abord, jamais coupées ; puis les questions et propositions, la plus ancienne d'abord ; au-delà, « +N autres questions ou propositions » vers « Décider ». Le compteur dit le total. Vide : « Rien ne bloque ».
- R186. **La route du jour.** Les réunions du jour dans l'ordre horaire : début, fin, durée, titre, « en cours » ou « passée » (aucun compte à rebours), lien « Rejoindre » ouvert dans un nouvel onglet tant que la réunion n'est pas passée, et un trait « maintenant ». Puis les brouillons d'« À décider » d'échéance du jour qu'aucune réunion ne porte.
- R187. **Support d'une réunion.** Une réunion qui nomme une action déclarant `echeance` montre l'état du dernier run de cette action pour ce jour : préparation en cours (lien du run), prêt (le bouton ouvre le premier `.pptx` produit, sinon la première sortie, dans l'application Windows associée ; un lien discret mène à « À décider »), en attente d'une réponse, ou échoué. Sans support, « Préparer » demande confirmation (action, date, modèle), puis lance l'action avec le jour de la réunion comme paramètre d'échéance.
- R188. **Ensuite.** Le reste d'« À décider » (révisions, recettes, pièces, brouillons sans échéance ou pour un autre jour), le groupe « Attendu ailleurs » (une ligne par attente, le plus ancien d'abord, qui ouvre l'URL dans un nouvel onglet ; aucun geste ni marque local), puis le prochain jour ouvré replié (nombre de réunions, supports prêts).
- R189. **États.** Une bande vide dit une ligne calme. Sans action `fournit: agenda` : « Aucune source d'agenda déclarée », sans erreur. Une lecture échouée garde l'agenda précédent, marqué ancien. iZy et sa bulle restent en tête ; les répliques viennent de `persona.yaml`.
- R190. **Rien n'est envoyé.** L'écran ne fait que lire, ouvrir un fichier produit ou un lien, et lancer une préparation par le chemin habituel. Le serveur n'écrit rien : les caches viennent du worker. Les runs des autres actions restent identiques à l'octet (`test/fixtures/m5/`).

### 6.23 Runs cloud rapatriés (M9)

Une action peut tourner sur claude.ai pendant que le poste est éteint, puis revenir dans iZy OS comme un run ordinaire (#7, ADR-0056). Le poste ne fait que lire claude.ai ; le cloud ne fait que lire le OneDrive et déposer dans une page privée.

- R191. **Éligibilité.** Une action passe dans le cloud si son fournisseur la marque `cloud: true` et qu'elle respecte les règles de l'OS : runner `claude`, `mcp: claudeai`, outils de connecteurs claude.ai seulement (ni `ArtifactData`, ni Bash, ni écriture locale), aucun `prepare`, `add_dirs`, `outputs`, `declenche`, `proposable_tools`, `agent`, `contexte_sujet` ni `corrections`, aucun paramètre obligatoire sans défaut. Un skill du fournisseur est permis, un skill de plugin non. Sinon l'action est écartée avec sa raison (R4). Sans `cloudDropPage` en configuration, `cloud: true` est ignoré sans erreur.
- R192. **Le paquet.** `agenticos cloud paquet` écrit `state/cloud/<action>.json` (seul écrivain, écriture atomique) : la consigne complète, composée comme pour un run local (préambule, fragments, sujets actifs), le prompt système d'un skill, et les fichiers du skill avec leur sha256. La consigne et les fichiers sont lus sur la branche principale du fournisseur, jamais sur une branche de travail. Une consigne qui garde `{{now}}` est refusée. Le paquet porte sa date de construction.
- R193. **Construction quotidienne.** Une tâche `\AgenticOS\cloud-paquet` reconstruit les paquets chaque jour (installée à 16:00) ; `agenticos cloud paquet` le fait à la demande depuis une session Claude.
- R194. **La routine.** `agenticos cloud preparer <action> --horaire "<cron>"` écrit le corps de la routine claude.ai `iZy OS · <action>` (horaire en heure de Paris, modèle, connecteurs de l'action bornés à ses outils déclarés, prompt mince tiré de `prompts/cloud-routine.md`). Arnaud la crée ou la met à jour depuis une session Claude, après l'avoir lue ; iZy OS n'écrit jamais dans claude.ai. La routine fait foi pour l'horaire et l'état, comme le Planificateur pour une tâche (ADR-0018).
- R195. **Le dépôt.** La routine télécharge le paquet, vérifie chaque sha256, applique la consigne, puis dépose un document dans la collection `depots` de la page `cloudDropPage` : action, début, dépôt, date et sha256 du paquet, et le compte rendu complet, ligne `STATUT:` en tête. Paquet absent ou altéré : dépôt `PANNE` sans rien lancer. Elle efface ses propres dépôts de plus de 30 jours.
- R196. **Le rapatriement.** L'action de l'OS `cloud-rapatrier` (Haiku, lecture seule de la page et des routines) copie les dépôts dans son dossier de run, sans recopie par le modèle. Son worker revalide chaque dépôt et lance `agenticos run <action> --depot …` pour chaque nouveau : moins de 30 jours, cinq par action et par vérification au plus, les plus récents d'abord. Un dépôt écarté à la relecture donne un run `PANNE`, cause « dépôt écarté ». Elle tourne à l'ouverture de session et à 07:45 en jours ouvrés, et depuis le bouton « Rapatrier ». Une lecture OK est silencieuse (R183) ; un lancement refusé la fait finir en `PARTIEL`, visible.
- R197. **Un run rapatrié est un run.** `--depot` crée le run par le chemin habituel ; le worker ne lance aucun agent et traite le compte rendu déposé comme le message final d'un run local : statut, questions, pièces, propositions, résumé, « À décider », toast, suites automatiques. `meta.json` porte `cloud` (dépôt, début, dépôt effectif, paquet). Pas de plafond ni de pause : c'est un départ planifié, pas un run de déclencheur (R142, R143). Un dépôt n'est rapatrié qu'une fois : un second `--depot` du même dépôt dans les 90 jours finit en code 4 (5 si `runs/` n'est pas lisible en entier).
- R198. **Passage sans dépôt.** Un passage fini de la routine des 7 derniers jours sans dépôt donne un run `PANNE`, cause « dépôt absent », avec le statut du passage et le lien de son journal sur claude.ai. Aucun passage lisible, ou aucun rapatriement réussi depuis 48 heures : avertissement de santé.
- R199. **Affichage.** Un run rapatrié porte la marque « Cloud » dans l'historique et sur sa page (« tourné dans le cloud le …, paquet du … »). La fiche d'une action `cloud: true` montre sa routine telle que lue sur claude.ai (horaire, active, dernier passage) ou « pas de routine ». Le bouton « Rapatrier » lance la vérification à la demande.
- R200. **Rien n'est envoyé, rien n'est écrit chez soi.** Le serveur n'écrit rien de plus : le paquet vient du CLI, les runs du CLI et du worker. Une action sans `cloud: true` et un run sans `--depot` ni `--passage` restent identiques à l'octet (`test/fixtures/m5/`). La preuve est un run réel exécuté sur claude.ai poste éteint ou serveur arrêté, puis rapatrié au réveil.

## 7. Contraintes

- Windows 11, PowerShell 5.1 pour les tâches planifiées, Node 24, Claude Code ≥ 2.1.
- Projet dans OneDrive : uniquement des fichiers texte, aucune base embarquée.
- Serveur sur `127.0.0.1`, lancé à l'ouverture de session par une tâche planifiée.

## 8. Questions ouvertes

- Un serveur local peut-il appeler `fire_trigger` sur un déclencheur claude.ai sans passer par une session Claude ? (spike V1.x)
- ~~Mesure du temps gagné : l'estimation manuelle `gain_minutes` par action suffit-elle pour les jauges V1.x ?~~ Tranchée par #42 (D199) : les jauges montrent le temps machine et le temps de décision, `gain_minutes` n'est pas affiché (R127).
- Forme visuelle d'iZy (orbe, œil, anneau) : décidée pendant la passe impeccable.
