# Guide d'utilisation d'AgenticOS

AgenticOS est le cockpit local d'où je lance mes agents Claude (les routines d'AgentPO, specs-reader, le conseil de refinement, product-spec, l'état du brief matinal), je les regarde travailler et je relis leurs comptes rendus au même endroit. Il tourne sur mon PC Windows, pour un seul utilisateur, et ne contient aucun savoir métier : les consignes restent chez leur fournisseur. Ce guide s'adresse à un collègue à qui je montre l'outil, ou à moi dans trois mois. Il décrit ce qui est livré sur `main` au 17 novembre 2026.

## Sommaire

1. [À quoi ça sert](#à-quoi-ça-sert)
2. [Démarrer](#démarrer)
3. [Le tour des écrans](#le-tour-des-écrans)
4. [Lancer une action](#lancer-une-action)
5. [Suivre un run et l'arrêter](#suivre-un-run-et-larrêter)
6. [Relire un compte rendu](#relire-un-compte-rendu)
   - [iZy, le son et les toasts](#izy-le-son-et-les-toasts)
   - [Le toast Windows](#le-toast-windows)
7. [Décider : les propositions d'un agent](#décider--les-propositions-dun-agent)
8. [Rejouer et Continuer](#rejouer-et-continuer)
9. [Retrouver un compte rendu](#retrouver-un-compte-rendu)
10. [Déclarer une action](#déclarer-une-action)
11. [Ce qu'un run a le droit de faire](#ce-quun-run-a-le-droit-de-faire)
12. [Où sont les fichiers](#où-sont-les-fichiers)
13. [Quand ça ne marche pas](#quand-ça-ne-marche-pas)
14. [Ce qui n'est pas encore là](#ce-qui-nest-pas-encore-là)
15. [Lexique](#lexique)

## À quoi ça sert

Avant AgenticOS, chaque agent se lançait à sa façon (session Claude Code, script PowerShell, tâche planifiée, déclencheur claude.ai) et rangeait ses sorties à sa façon. Deux conséquences : personne ne voyait qu'un run avait échoué, et les comptes rendus étaient dispersés sans que rien dise lequel restait à lire.

AgenticOS pose par-dessus un registre des actions, un lanceur, un historique et un dashboard. Tout tient dans une boucle :

1. lancer une action ;
2. suivre le run en direct ;
3. relire le compte rendu (CR) ;
4. valider, ou relancer.

Lancer passe par le dashboard (formulaire ou palette) ou par la ligne de commande `agenticos run`. Les deux utilisent le même CLI (ADR-0002), donc un run lancé d'un côté se retrouve de l'autre. Valider, c'est marquer un CR comme lu, répondre à l'agent par « Continuer », ou accorder une écriture qu'il propose.

## Démarrer

Prérequis : Windows 11, PowerShell 5.1, Node 24 ou plus, Claude Code installé par `npm install -g` (le runner cherche `claude` dans `%APPDATA%\npm`).

Installation, depuis le dossier du projet :

```powershell
scripts\Install-StartupTask.ps1
```

Le script contrôle Node, construit le dashboard (`npm run build`, dossier `dist\`), épingle le dossier dans OneDrive, enregistre la tâche planifiée `\AgenticOS\serveur` puis la vérifie. Il ne demande aucune élévation. Deux options : `-Verify` pour un contrôle seul, `-Uninstall` pour tout retirer.

La tâche se déclenche à l'ouverture de session et lance le serveur. Le dashboard est ensuite sur http://127.0.0.1:4680. Le serveur n'écoute que sur cette adresse locale.

Pour arrêter ou relancer le serveur :

```powershell
Stop-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur
Start-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur
```

Arrêter le serveur ne tue pas les runs en cours (leurs workers sont détachés). À la main, `agenticos serve [--port N]` fait la même chose, mais un seul serveur peut tenir le port 4680 : arrête d'abord la tâche. Le CLI `agenticos` est sur le PATH grâce à `npm link` ; `node src\cli.ts` est équivalent.

Le serveur relit seul les manifestes et les consignes. Il ne relit pas son propre code : après une mise à jour d'AgenticOS, redémarre la tâche.

## Le tour des écrans

La barre haute est commune à toutes les pages (refonte « Le QG d'iZy » en cours, `DESIGN.md`) : la marque « AgenticOS » (retour à l'accueil), les onglets Accueil, Run en direct (le run en cours, marqué d'un losange bleu, sinon le dernier run), Actions et Historique ; hors de l'accueil, trois compteurs (en mission, CR à relire, pannes depuis 24 h, cadre rouge quand il y en a) ; puis iZy en miniature avec son état écrit à côté (un clic ouvre son menu), le bouton « Commandes » qui ouvre la palette (`Ctrl+K` depuis n'importe où), le bouton du son de fin de run et celui du thème.

Quand le serveur a un problème, un encadré rouge « N problèmes côté serveur » s'affiche juste sous le bandeau, sur tous les écrans. Il reprend la liste `errors` de `/api/health` : source (Claude Code, Planificateur, Journal hérité, iZy · persona.yaml, Index des runs, Lancement, Marques de lecture, Recherche, Flux en direct), message, ancienneté. Quand le serveur connaît la réparation, la commande est écrite à côté avec un bouton « Copier » : c'est le cas de `claude` introuvable (`npm install -g @anthropic-ai/claude-code`). La liste est relue toutes les 20 secondes tant que l'onglet est visible, à chaque reconnexion du flux et par le bouton « Relire ». L'encadré disparaît seul une fois le problème réglé. Au-delà de 4 erreurs, il dit « et N autres » ; le reste est dans `/api/health`.

Boîte CR (`/`). C'est l'écran d'accueil : la file des runs finis et non lus, avec le compteur « N à relire ». De haut en bas :

- le tableau des casiers, un par groupe : son compte, le dernier CR arrivé, et une lampe quand quelque chose est arrivé depuis ma dernière visite. Un clic amène au groupe ;
- les cartes « Déclencheurs cloud », une par action `cloud-trigger` : bouton « Ouvrir », horaire tel qu'écrit dans le manifeste, dernier état lu ;
- le bandeau « En cours », avec les runs actifs puis ceux en file (« En file · n° 2 ») ;
- les runs à relire, en quatre groupes dans cet ordre : « À valider », « En échec » (PANNE, ECHEC, TIMEOUT, ARRETE, INCONNU), « Partiels », « OK ».

Une lampe laiton marque chaque CR non lu. Un run « À valider » qui porte des propositions reste dans la boîte tant que je n'ai pas décidé, même lu. Quand tout est lu, la boîte affiche un grand « 0 », iZy content, et « Tout est lu. ».

Historique (`/historique`). Tous les runs, avec recherche, filtre par action, par période (« Tout », « 7 jours », « 30 jours », « Dates ») et par statut. Les filtres sont dans l'adresse de la page : une recherche se partage en copiant l'URL. Sans filtre, les suites se rangent sous leur run d'origine (bouton « N suites »). La réponse est limitée à 200 runs.

Détail d'un run (`/runs/:id`). Statut, cause, lignée, état de lecture, puis début, durée, coût, fournisseur, runner et session. Tant que le run tourne, le panneau « En direct » liste les étapes. Ensuite viennent les propositions (s'il y en a), le CR, les boutons « Continuer » et « Rejouer », les suites et relances, les fichiers produits et le transcript brut (replié). Un run fini est marqué lu après 1,5 seconde d'affichage ; « Marquer non lu » le remet dans la boîte.

Actions (`/actions`). Les actions du registre, regroupées par fournisseur : libellé, id, runner, skill éventuel, paramètres, bouton « Lancer ». Un bandeau liste les erreurs du registre (fichier, ligne, message), et une section « Consignes non déclarées » montre les fichiers de consigne qu'aucune action ne désigne.

Une action planifiée porte en plus une fiche à deux cases, sous son titre :

- « Prochain passage » : lu dans le Planificateur de tâches Windows. Relatif quand c'est proche (« dans 20 min », « aujourd'hui 12 h 45 », « demain 12 h 45 », « jeudi 12 h 45 »), absolu au-delà d'une semaine (« lun. 24 nov. 12 h 45 »). Le survol donne la date complète. « tâche désactivée » ou « en cours » quand le Planificateur le dit ;
- « Dernier résultat » : le statut du dernier run de l'action, routines héritées d'AgentPO comprises, avec un lien vers son CR. Les suites (Continuer, Autoriser) ne comptent pas.

Si la tâche a tourné avec un code non nul et qu'aucun run de l'action n'a commencé entre 2 minutes avant et 10 minutes après, la carte ajoute « Lancement de … raté, code … : aucun run n'a suivi ». Le code vient du Planificateur : `1` est le code de sortie du script, `0xC000013A` un process interrompu (fermeture de session, arrêt du PC). Le chemin de la tâche (`\AgentPO\audit-hygiene`) est écrit en petit sous la fiche.

Le rapprochement se fait par le nom : une tâche est rattachée à l'action dont l'identifiant est son nom, quel que soit son dossier. Le serveur lit `\AgentPO\` et `\AgenticOS\` ; une tâche sans action du même nom est ignorée, c'est le cas de `\AgenticOS\serveur`. Si deux dossiers portent la même tâche (pendant une bascule), la tâche active passe avant la désactivée, puis la plus proche à venir. La lecture est refaite au plus une fois par minute, en arrière-plan ; juste après le démarrage du serveur, les fiches arrivent quelques secondes après la page. Pour lire d'autres dossiers, poser `AGENTICOS_TASK_FOLDERS` (dossiers séparés par `;`, forme `\Nom\`) avant de lancer le serveur ; une valeur vide coupe la lecture.

L'interface suit le thème clair ou sombre du système. Le bouton lune ou soleil de la barre haute force l'autre thème ; la palette (« thème ») le fait aussi, et propose de revenir au thème du système. C'est le navigateur qui garde ce choix.

## Lancer une action

Par le dashboard. Écran Actions, bouton « Lancer », formulaire, « Lancer » (ou `Ctrl+Entrée` depuis un champ). Un paramètre `string` donne une ligne, `text` une zone de six lignes, `path` une ligne à chasse fixe. Quand un paramètre a un motif (une clé `IDT-15968` par exemple), le formulaire l'affiche et refuse une valeur qui ne le respecte pas. Une fois le lancement accepté, le dashboard ouvre le run.

Par la palette. `Ctrl+K`, quelques lettres (la recherche ignore accents et casse, et porte sur le libellé, l'id et le fournisseur), `Entrée` pour lancer. Une action sans paramètre obligatoire part tout de suite ; sinon la palette ouvre son formulaire. `Maj+Entrée` ouvre le formulaire même quand le lancement direct est possible. Le groupe « Ouvrir un CR » liste les 20 derniers runs et cherche côté serveur dès deux caractères.

Par la ligne de commande :

```powershell
agenticos actions [--json]
agenticos run <action> [--<param> <valeur>]... [--detach]
agenticos continue <id> [--prompt-file <chemin>] [--detach]
agenticos show <id>
agenticos stop <id>
agenticos serve [--port N]
```

`run` attend la fin du run, sauf avec `--detach`. Un chemin relatif se résout depuis le dossier courant. `show` affiche `meta.json` puis le CR. Chaque commande accepte `--registry <fichier>` pour pointer un autre registre.

Codes de sortie de `run` et `continue` :

| Code | Sens |
|---|---|
| 0 | OK. Avec `--detach` : run lancé, même s'il est en file |
| 1 | État technique (ECHEC, TIMEOUT, ARRETE), ou file d'attente occupée plus de 20 s |
| 2 | Erreur d'usage, action inconnue, paramètre refusé, dossier introuvable, suite impossible. Aucun run créé |
| 3 | Verdict autre que OK (PARTIEL, PANNE, A_VALIDER, INCONNU) |
| 4 | Doublon. Aucun run créé ; la sortie porte `Doublon <id>` |

Les règles de lancement sont les mêmes partout :

- 3 runs simultanés au plus, quel que soit l'endroit du lancement. Les suivants restent « En file », dans l'ordre de création, et passent en TIMEOUT après 2 h d'attente ;
- pas de doublon : même action et mêmes paramètres qu'un run local pas encore fini, c'est refusé (code 4 en CLI, refus au dashboard avec un lien vers le run en cours).

## Suivre un run et l'arrêter

Le panneau « En direct » affiche les étapes au fil de l'eau : démarrage (avec le modèle), appels d'outils (nom, résumé, « ok » ou « erreur »), texte de l'agent, « Permission refusée », fin du run. Pour un script, ce sont les lignes brutes. Le panneau garde les 2 000 dernières étapes ; « Nouvelles étapes » ramène en bas si tu as remonté la liste. Si le flux se coupe, le dashboard se reconnecte seul.

Pour arrêter un run : « Arrêter » puis « Confirmer l'arrêt » dans les 4 secondes (`Échap` annule). Le worker tue l'arbre de processus du run et pose le statut ARRETE. En ligne de commande, `agenticos stop <id>` renvoie 0 (demande écrite ou déjà faite), 1 (run déjà terminé, ou venu d'une autre machine), 2 (id invalide ou introuvable).

## Relire un compte rendu

Le CR est le fichier `report.md` du run : un en-tête (action, paramètres, statut, cause, début, durée, coût, session) puis le message final de l'agent, rendu sans HTML brut. Au-delà de 1 Mo, le corps est tronqué et une note le dit.

| Statut | Libellé | Sens |
|---|---|---|
| OK | OK | Travail fait |
| PARTIEL | Partiel | Fait en partie, la cause est donnée |
| PANNE | Panne | Rien d'exploitable |
| A_VALIDER | À valider | Travail fait, des écritures attendent mon accord |
| INCONNU | Inconnu | La ligne `STATUT:` manque en tête du message final |
| EN_COURS | En cours / En file | Run pas fini ; « En file » s'il attend une place |
| ECHEC | Échec | Process en erreur, worker disparu, session introuvable |
| TIMEOUT | Délai dépassé | Délai de l'action dépassé, ou 2 h d'attente en file |
| ARRETE | Arrêté | Arrêt demandé |

Les cinq premiers sont des verdicts, rendus par l'agent ; les quatre derniers sont des états techniques posés par AgenticOS. L'agent écrit son verdict sur la première ligne de son message (`STATUT: OK`, `STATUT: PARTIEL — cause`). C'est le préambule `prompts/_statut.md`, injecté par AgenticOS dans chaque consigne, qui le lui demande (ADR-0005).

Deux sections du CR sont à lire en premier :

- « Permissions refusées » liste ce que l'agent a tenté sans en avoir le droit. C'est là qu'on voit qu'une règle du manifeste ne correspond pas ;
- « Points à trancher », dans le CR d'un skill : un run tourne sans interlocuteur, donc l'agent ne pose aucune question. Il prend l'option la plus prudente et liste ce qu'il attendait de moi. J'y réponds par « Continuer ».

Pour `brief-etat`, le verdict décrit l'état du brief observé, pas la qualité de la lecture.

### iZy, le son et les toasts

iZy est le petit robot à visière, à droite de la barre haute. Son état se lit à sa forme, et son nom est écrit à côté (« iZy · au travail ») :

| État | Forme | Ce que ça veut dire |
|---|---|---|
| Calme | Yeux en capsules, bras le long du corps | Rien à signaler ; avec un losange violet, un CR attend ma décision |
| Au travail | Penché, bras devant lui, une tablette | Un run tourne |
| Inquiet | Yeux ronds, bras levés, goutte de sueur, antenne tordue | Une panne non lue de moins de 24 h, ou le serveur ne répond plus |
| Content | Bras au-dessus de la tête, étincelles | La boîte est vide |

Il commente aussi ce qui se passe dans une bulle : un run lancé, un run fini, la boîte vidée, une coupure. Ses répliques sont dans `persona.yaml`, à la racine du projet : elles se réécrivent à la main, et le serveur les recharge sans redémarrer. Le ton est celui d'un majordome ; sur une panne ou un CR oublié, il devient un peu plus pince-sans-rire.

Un clic sur iZy ouvre son menu : ses dernières répliques, le niveau des bulles (toutes, importantes, aucune), le son (actif ou non, volume, « Tester le son »). Les mêmes réglages sont dans la palette (`Ctrl+K`, puis « son » ou « bulles »). C'est le navigateur qui les garde.

Le son de fin de run est **coupé par défaut** (depuis le 20 novembre 2026). Le bouton haut-parleur de la barre haute l'active ou le coupe ; son libellé dit l'état (« Son de fin de run : coupé » ou « activé »).

Quand un run finit :

- un toast apparaît en bas à droite, avec iZy dans l'état de l'événement, le statut, la cause et un bouton vers le CR (`Alt+O` ouvre le dernier, `Échap` le ferme) ;
- si le son est activé, une sonnette discrète retentit, un seul onglet sonne même si plusieurs sont ouverts ;
- le titre de l'onglet porte le nombre de CR à relire.

Si le détail du run est déjà ouvert, pas de toast : le statut se tamponne sur la page. Si l'onglet était caché, un seul toast de synthèse attend au retour. Le son ne joue qu'après un premier clic dans la page (règle des navigateurs), et le menu d'iZy le dit.

## Décider : les propositions d'un agent

Un agent qui veut faire une écriture qu'il n'a pas le droit de faire seul (un commentaire Jira par exemple) ne la tente pas. Il la décrit à la fin de son CR et finit en `A_VALIDER`. Le détail du run affiche alors une carte par proposition : la cible, le nom exact de l'outil, un aperçu du contenu.

Je coche ce que j'accepte, puis « Autoriser et continuer ». AgenticOS relance la session de l'agent avec les seuls outils cochés et lui ordonne d'exécuter les seules propositions retenues. La suite s'ouvre en direct, et son CR liste les appels réellement faits avec les outils accordés. « Tout refuser » clôt la décision sans rien lancer (et s'annule).

Avant de cliquer :

- les cases sont décochées au départ : rien n'est accordé par défaut ;
- l'accord porte sur l'outil, pas sur la cible. L'écran le rappelle, et c'est pour ça que la suite liste ses appels ;
- un agent ne peut proposer que les outils que son action déclare proposables (`proposable_tools` dans le manifeste). Une proposition hors liste s'affiche sans case, avec la raison ;
- une décision par run. Après une suite finie en ECHEC, TIMEOUT ou ARRETE, les cases reviennent, avec l'avertissement qu'elle a pu écrire en partie ;
- si les propositions ont changé entre l'affichage et le clic (fichier resynchronisé), l'accord est refusé : il faut relire.

Aujourd'hui aucune action ne déclare d'outil proposable, donc aucun agent ne finit en `A_VALIDER`. Pour l'ouvrir sur Jira, il reste deux gestes côté AgentPO : déclarer les outils dans `proposable_tools`, et les retirer de la liste `ask` de son `.claude/settings.json` (Claude Code fait passer `ask` avant tout accord, donc un outil en `ask` reste refusé en `claude -p`).

## Rejouer et Continuer

Deux façons de relancer depuis le détail d'un run (ADR-0012).

Rejouer relance l'action avec les mêmes valeurs de paramètres, en lisant le registre tel qu'il est aujourd'hui. Si le manifeste a changé depuis, la consigne peut donc être différente. Le nouveau run porte la puce « relance ».

Continuer envoie une nouvelle consigne dans la même session Claude. On tape la consigne dans « Consigne de la suite » (`Ctrl+Entrée` envoie, `Échap` ferme) puis « Lancer la suite ». La suite garde le dossier de travail et les outils du run d'origine encore déclarés au registre, sans droit en plus. En ligne de commande, la consigne vient de `--prompt-file` ou de l'entrée standard (64 Ko au plus).

Le bouton « Continuer » est grisé, avec sa raison, quand :

- le run n'est pas fini, ou n'est pas un run `claude` ;
- il n'a pas de session, ou vient d'un autre PC ;
- son dossier de travail a disparu ou changé, ou son action a été retirée ;
- la session Claude n'existe plus (elle expire au bout de 30 jours).

Dans tous ces cas, Rejouer reste possible. Une seule suite à la fois par run d'origine. Un run qui a une suite sort de la boîte. Le coût affiché pour une suite est le coût rapporté moins celui du parent.

Une suite ne reprend que les dossiers en plus écrits en dur dans le manifeste. Continuer un `specs-reader-dossier` repart donc sans l'accès direct au dossier choisi au lancement (le CLI l'annonce).

## Retrouver un compte rendu

Dans l'historique, le champ de recherche cherche dans le libellé, l'id d'action, la cause et le corps du CR, sans accents ni casse. Les filtres action, période et statut se combinent avec le texte, et tout est dans l'URL. Depuis n'importe quel écran, la palette (`Ctrl+K`) retrouve un CR par quelques lettres.

Les routines historiques d'AgentPO apparaissent aussi, avec la puce « hérité » : AgenticOS lit leur journal `_execution.log` sur place, sans jamais le modifier. Les lignes d'étape du lanceur (`calcul …`, `extraction …`, déclarées dans `legacy_journal.steps`) ne ferment pas un run ; `INTERROMPU` et `QUOTA` y comptent comme des échecs.

Pour savoir ce qui a été fait des runs, par exemple pour un taux d'acceptation, `agenticos marks` sort en JSON une ligne par run : statut, coût, minutes gagnées déclarées, lu ou non, refusé ou autorisé, rejoué, continué. `--since 2026-11-01` et `--provider AgentPO` filtrent ; `GET /api/marks?since=…&provider=…` rend les mêmes lignes. Les entrées héritées n'y sont pas.

Un run tombé sur la limite d'usage de Claude finit en échec, avec pour cause « quota Claude atteint » et l'heure de remise à zéro quand Claude la donne. Rien n'est reprogrammé : « Rejouer » après cette heure.

## Déclarer une action

Une action se déclare dans un manifeste YAML. Le registre est `actions.yaml` à la racine d'AgenticOS, qui inclut les manifestes des fournisseurs (`include:`). Le serveur relit le registre seul quand un manifeste, une consigne ou un script change. Un manifeste cassé perd ses actions jusqu'à sa réparation, et ses erreurs s'affichent sur l'écran Actions.

Un exemple réel, tiré de `AgentPO/.agenticos/actions.yaml` :

```yaml
provider: AgentPO

actions:
  - id: product-spec                 # minuscules, chiffres, tirets ; unique dans tout le registre
    label: Du besoin à l'US iSYBUY   # nom affiché
    runner: claude                   # claude, script ou cloud-trigger
    cwd: ..                          # dossier de travail, relatif au manifeste
    skill: product-spec              # la consigne est la commande /product-spec
    skill_args: "{{besoin}}"         # ses arguments
    params:
      - { name: besoin, type: text, required: true }
    timeout: 30m                     # 90s, 15m, 1h ; défaut 15m
    allowedTools:                    # règles d'outil passées à claude
      - Skill(product-spec)
      - Edit(specs/**)
      - Bash(graphify query *)
      - PowerShell(graphify query *)
    outputs:                         # fichiers produits, liés dans le CR
      - specs/*.md
```

Dans une consigne ou un argument, `{{besoin}}` est remplacé par la valeur du paramètre et `{{now}}` par l'instant du lancement.

Une action `claude` déclare exactement une source de consigne :

| Champ | Ce que reçoit l'agent |
|---|---|
| `prompt` | Le texte, après le préambule `_statut.md` |
| `prompt_file` | Le contenu du fichier, après le préambule |
| `skill` | `/<skill> <skill_args>`, seule sur l'entrée standard ; le préambule passe en prompt système |
| `skill_file` | Le contenu d'un `SKILL.md` que le CLI ne connaît pas par son nom, précédé du préambule et de `skill_args` |

Les autres champs :

| Champ | Défaut | Règle |
|---|---|---|
| `id`, `label`, `runner` | requis | `runner` vaut `claude`, `script` ou `cloud-trigger` |
| `cwd` | dossier du manifeste | Relatif au manifeste |
| `params` | aucun | `name`, `type` (`string`, `text`, `path`), `required`, `default`, `pattern` |
| `timeout` | `15m` | `90s`, `15m`, `1h` |
| `allowedTools` | aucun | Règles d'outil accordées en plus des réglages du dossier |
| `add_dirs` | aucun | Dossiers lisibles en plus du `cwd` : un chemin, ou `{{param}}` d'un paramètre `path` |
| `proposable_tools` | aucun | Outils MCP que l'agent peut proposer (nom complet, 20 au plus) |
| `outputs` | aucun | Globs des fichiers produits, sous le `cwd` |
| `model` | celui de la fiche d'agent, sinon de `~\.claude\settings.json` | Passé à `--model` |
| `prepare` | aucun | Script lancé avant claude (voir plus bas) |
| `mcp` | aucun serveur | `claudeai` : connecteurs claude.ai (Notion, Datadog…) et serveurs des réglages ; chaque outil de lecture se nomme dans `allowedTools`. Demande un `claude auth login` valide fait dans un terminal hors de l'app desktop (le jeton de `setup-token` ne porte pas les connecteurs). `none` équivaut au défaut (ADR-0020) |
| `agent` | aucun | Fiche d'agent du fournisseur (`<cwd>/.claude/agents/<nom>.md`) : elle plafonne les outils et fixe le modèle. Sans `Agent` ni `Task` dans `allowedTools`, ces deux outils sont interdits (ADR-0021) |
| `setting_sources` | toutes | Réglages lus par claude, parmi `user`, `project`, `local` (`--setting-sources`) |
| `url`, `schedule`, `state_of` | aucun | Pour les cartes de déclencheur de la boîte |

Un `pattern` est un motif que la valeur doit respecter en entier (`IDT-[0-9]+`). Un dossier d'`add_dirs` doit exister au lancement et ne peut pas être une racine de disque.

### Préparer les données avant l'agent

Une action `claude` peut lancer un script du fournisseur avant l'agent (ADR-0019). C'est ainsi qu'une routine AgentPO lit Jira par l'API REST avant que Claude démarre :

```yaml
  - id: audit-hygiene
    runner: claude
    cwd: ..
    prompt_file: ../scripts/consignes/audit-hygiene.md
    mcp: none
    setting_sources: [project, local]
    prepare:
      command: ../scripts/Get-JiraExtract.ps1
      args: [audit-hygiene, "{{prepare_dir}}"]
      preamble_file: ../scripts/consignes/_extraction.md
      expect: _manifeste.json
      success_codes: [0, 2]
      timeout: 10m
```

| Champ de `prepare` | Défaut | Règle |
|---|---|---|
| `command` | requis | Un `.ps1` ou un `.exe`, relatif au manifeste, lancé comme le runner `script` |
| `args` | aucun | Textes fixes. Seul jeton : `{{prepare_dir}}`, le dossier créé par AgenticOS |
| `preamble_file` | aucun | Texte placé en tête de la consigne |
| `expect` | aucun | Fichier que le script doit écrire dans le dossier |
| `success_codes` | `[0]` | Codes de sortie qui valent succès |
| `timeout` | `10m` | `1h` au plus |

Ce qui se passe au lancement :

1. AgenticOS crée `runs/<id>/prepare/` et lance le script. Sa sortie va dans le transcript, jetons et mots de passe reconnaissables masqués.
2. Le script échoue (code hors `success_codes`, délai dépassé, fichier `expect` absent, ou dossier vide sans `expect`) : le run finit en `PANNE`, la cause tient en une ligne, Claude n'est pas lancé et le coût est nul.
3. Sinon, l'agent reçoit le préambule `_statut.md`, le `preamble_file`, la consigne, puis une dernière ligne `Dossier préparé : <chemin>`. Le dossier est lisible par l'agent (`--add-dir`).

Le détail du run montre la ligne « Préparation » : issue, durée, code de sortie. `meta.json` la garde dans son champ `prepare`.

Les arguments arrivent au script par position. `-Profil x` ne marche pas : PowerShell reçoit `-Profil` comme une valeur. `{{param}}` n'est pas permis dans `args`, par prudence : le script tourne avec les droits du poste avant l'agent, et ses entrées doivent se lire en entier dans le manifeste.

`prepare` est interdit avec `skill` : la commande `/skill` doit rester seule en tête du message. Il marche avec `skill_file`.

« Continuer » ne relance pas la préparation. La suite garde le dossier préparé de son run d'origine en lecture. Une suite dont le `meta.json` porterait quand même un `prepare` finit en `ECHEC` sans rien lancer.

Le délai d'un run préparé vaut `prepare.timeout` plus `timeout` : le dashboard ne le déclare pas « sans nouvelles » avant. `mcp` et `setting_sources` sont relus dans le manifeste.

Avec `setting_sources: [project, local]`, ni les plugins ni les hooks ni les skills de mon profil ne sont chargés. Les skills du projet restent là.

Les deux autres runners : `script` prend `command` (un `.ps1` lancé par Windows PowerShell 5.1, ou un `.exe`) et `args` ; `cloud-trigger` prend `trigger_id`, s'affiche sur la boîte et ne se lance pas.

Un champ inconnu donne un avertissement et est ignoré. Une action invalide est écartée seule, un YAML invalide écarte tout le manifeste.

Actions déclarées aujourd'hui :

| id | Fournisseur | Ce qu'elle lance | Paramètres |
|---|---|---|---|
| audit-hygiene | AgentPO | consigne claude | aucun |
| collecte-reporting | AgentPO | consigne claude | aucun |
| fin-de-sprint | AgentPO | consigne claude | aucun |
| rafraichissement-graphe | AgentPO | script (30 min) | aucun |
| product-spec | AgentPO | skill `product-spec` | `besoin` (texte) |
| refinement-council | AgentPO | skill par fichier (conseil de refinement) | `cle` (clé de ticket) |
| specs-reader-dossier | specsReader | skill `specs-reader` | `dossier` (chemin) |
| specs-reader-ticket | specsReader | skill `specs-reader` | `cle` (`IDT-n`) |
| brief-matinal | brief-matinal | déclencheur cloud, lecture seule | aucun |
| brief-etat | brief-matinal | consigne claude (haiku, 2 min) | aucun |

## Ce qu'un run a le droit de faire

Un run hérite du `.claude/settings.json` de son dossier de travail. Son action y ajoute ses `allowedTools` et ses `add_dirs` (ADR-0006, ADR-0014). Sans `mcp: claudeai`, il n'a aucun serveur MCP (ADR-0020). Sous une fiche d'agent, il n'a que les outils de la fiche, et `allowedTools` ne peut pas en ajouter (ADR-0021). Tout ce qu'une action peut faire en plus se lit donc dans son manifeste et dans sa fiche. AgenticOS ne passe aucune option de permission : `bypassPermissions` et `--dangerously-skip-permissions` n'existent pas dans le code.

Règles de Claude Code à connaître pour écrire un manifeste (vérifiées dans sa documentation et sur des runs réels) :

- une écriture limitée à un dossier s'écrit `Edit(specs/**)`. `Write(specs/**)` est ignorée ;
- sous Windows, l'agent passe par l'outil `Bash` ou par `PowerShell`, et une règle `Bash(...)` ne couvre pas `PowerShell` ;
- une règle de commande couvre une commande seule. Une commande composée (`$d = …; …`, `cd x && …`, `Set-Location …; …`) est découpée, et chaque morceau doit être couvert. Vu le 18 novembre 2026 : `cd "<cwd>" && powershell -NoProfile -File scripts/X.ps1 …` passe dans `Bash` avec la règle `Bash(powershell -NoProfile -File scripts/X.ps1 *)`, alors que l'outil `PowerShell` refuse toujours `powershell -File …` (« Command spawns a nested PowerShell process which cannot be validated »), quelle que soit la règle. La consigne de la skill doit donc donner la forme exacte de la commande, et le manifeste la même forme ;
- une règle `ask` du `settings.json` passe avant tout accord, et un `ask` sans réponse est refusé en `claude -p`.

Côté serveur : il n'écoute que sur 127.0.0.1, refuse tout autre en-tête `Host`, refuse les écritures venues d'une autre origine, et ne sort aucun chemin absolu par l'API des actions. Les secrets (en-têtes `Authorization`, clés `token`, `password`, `secret`, `api_key`, identifiants dans une URL) sont masqués dans les étapes en direct et dans la cause d'un run. Le transcript brut et le CR ne sont pas masqués.

## Où sont les fichiers

```
AgenticOS/
  actions.yaml              registre racine
  providers/brief-matinal/  manifeste et consigne du brief
  providers/specs-reader/   manifeste de specs-reader
  prompts/_statut.md        préambule injecté dans chaque consigne
  prompts/_skill.md         consigne commune des skills (aucune question, points à trancher)
  persona.yaml              répliques d'iZy, rechargées à chaud
  runs/<id>/
    meta.json               état du run (écrit par le worker seul)
    report.md               le CR
    transcript.jsonl        flux brut horodaté
    system-prompt.md        prompt système envoyé (action `skill` seulement)
    prepare/                données écrites par le script de préparation (action avec `prepare`)
    marks.json              lecture et refus (écrit par le serveur seul)
    stop.request            demande d'arrêt
  state/
    serveur.out.log, serveur.err.log, serveur.pid
```

Un run s'appelle `AAAAMMJJ-HHmmss-<action>-<4 hex>`, à l'heure locale. Tout le dossier est synchronisé par OneDrive ; `runs/` et `state/` sont hors Git. Un run venu d'un autre PC s'affiche ici, mais ne s'arrête pas et ne se continue pas : les sessions Claude restent sur la machine qui les a créées.

### Le toast Windows

Quand un run finit autrement que par `OK`, Windows affiche une notification en bas à droite, même si le dashboard est fermé. Elle porte le nom de l'action, le statut et la cause. Un clic ouvre le détail du run dans le navigateur, sur `http://127.0.0.1:4680/runs/<id>`. Il faut que le serveur tourne pour que la page s'affiche ; le toast, lui, n'en a pas besoin.

- Les statuts `PARTIEL`, `PANNE`, `A_VALIDER`, `INCONNU`, `ECHEC` et `TIMEOUT` en produisent un. Pas `OK`, ni `ARRETE` : un run que tu arrêtes toi-même ne te notifie pas.
- Les runs planifiés comme les runs manuels : c'est le process qui porte le run qui l'émet, pas le serveur.
- Le toast s'affiche sous le nom « Windows PowerShell », parce qu'AgenticOS n'a pas d'identité d'application propre. C'est normal.
- Un toast qui échoue ne change rien au run. La raison est dans `runs/<id>/toast.log` ou dans la ligne « toast Windows » du transcript.
- Un toast désactivé (`AGENTICOS_NO_TOAST=1`, faux claude, dossier de test) laisse la ligne « toast Windows ignoré : <raison> » dans le transcript. Un run `OK` ou `ARRETE` n'en laisse aucune.
- Si le serveur écoute sur un autre port que 4680 (`serve --port`), le lien du toast reste sur 4680.
- Pour tout couper : variable d'environnement `AGENTICOS_NO_TOAST=1`. Les tests et le faux claude n'affichent jamais de toast ; `AGENTICOS_TOAST_FORCE=1` lève cette garde pour une vérification à la main.

## Quand ça ne marche pas

| Symptôme | Cause | Que faire |
|---|---|---|
| Le dashboard ne répond pas | Tâche arrêtée | `Start-ScheduledTask`, puis lire `state\serveur.err.log` |
| `port 4680 déjà utilisé` | Le serveur de la tâche tient le port | Arrêter la tâche avant de lancer un serveur à la main |
| Run en ECHEC « claude introuvable » | Claude installé par l'application, invisible des tâches planifiées | Installer Claude Code par `npm install -g @anthropic-ai/claude-code`. Le dashboard le dit avant tout run, dans l'encadré « problèmes côté serveur », avec la commande à copier |
| Pas de « Prochain passage » sur une action planifiée | Le nom de la tâche n'est pas l'id de l'action, ou la tâche est hors de `\AgentPO\` et `\AgenticOS\` | Renommer la tâche, ou poser `AGENTICOS_TASK_FOLDERS`. Une lecture en échec s'affiche dans l'encadré, source « Planificateur ». Une tâche illisible (accès refusé) est sautée seule ; le détail est dans `state\serveur.err.log` |
| « Lancement … raté » sur une carte | La tâche a tourné sans qu'aucun run ne suive (script introuvable, session fermée) | Lire l'historique de la tâche dans le Planificateur, puis lancer l'action à la main |
| Un skill finit PANNE ou PARTIEL sur un refus | Une règle d'`allowedTools` ne correspond pas à la commande ou au chemin réels | Lire « Permissions refusées » dans le CR, corriger la règle dans le manifeste, Rejouer |
| Un skill finit INCONNU | La ligne `STATUT:` manque en tête du CR | Lire le CR (il est entier), puis Rejouer |
| `Lancement impossible : dossier introuvable` | Un dossier d'`add_dirs` n'existe pas | Corriger le chemin ou le paramètre |
| PANNE « préparation : code de sortie 1 » | Le script de préparation a échoué (jeton Jira absent ou expiré, Jira injoignable) | Lire « Erreurs de la préparation » dans le CR et le dossier `prepare/` du run, réparer, Rejouer |
| PANNE « préparation : délai de 10 min dépassé » | Le script n'a pas fini à temps | Augmenter `prepare.timeout`, ou chercher ce qui bloque |
| `brief-etat` en PANNE « ArtifactData introuvable » | En `claude -p`, les outils Artifact sont coupés par défaut | Corrigé le 20 novembre : le runner les allume quand l'action en déclare un dans `allowedTools`. Rejouer |
| `audit-hygiene` finit PARTIEL | La consigne demande d'écrire dans `journal/routines/` | Attendu jusqu'à la bascule (M5) |
| CR en style télégraphique | Les hooks de mon profil Claude tournent aussi dans les runs | Réglage de mon profil, pas d'AgenticOS |
| Process encore vivant après Stop | Process hors de l'arbre du runner | Le tuer à la main |
| Une action disparaît quelques secondes | Manifeste en cours d'édition | Finir l'édition, la liste se met à jour seule |
| Code modifié sans effet | Le serveur ne recharge pas son propre code | Redémarrer la tâche |
| « Continuer indisponible » | Session expirée, autre PC, dossier de travail changé | Rejouer |
| Pas de toast Windows après un run en échec | Assistant de concentration actif, toasts de « Windows PowerShell » coupés, ou `AGENTICOS_NO_TOAST=1` | Lire `runs/<id>/toast.log` et la ligne « toast Windows » du transcript, puis les réglages de notifications de Windows |

## Ce qui n'est pas encore là

- La recette des trois skills : `specs-reader`, `refinement-council` et `product-spec` se lancent, mais leur premier run réel a fini en PANNE, INCONNU et PARTIEL. Les trois correctifs sont livrés et n'ont pas été rejoués.
- Les propositions sur Jira : le mécanisme est livré, aucune action ne déclare encore d'outil proposable.
- Le lien « CR suivant non lu » depuis le détail d'un run (M5).
- M5, basculer : routines AgentPO passées à `agenticos run`, retrait du journal hérité. Les toasts Windows, le prochain passage et le dernier résultat des tâches planifiées sont livrés ; la bascule elle-même reste à faire.
- Sans jalon : purge des transcripts après 90 jours, scripts Python (le runner n'accepte que `.ps1` et `.exe`).

Le détail est dans `docs/roadmap.md` et `docs/PRD.md` ; les décisions d'architecture dans `docs/adr/`.

## Lexique

- Action : ce qu'AgenticOS sait lancer, déclaré dans un manifeste.
- Runner : la manière d'exécuter une action (`claude`, `script`, `cloud-trigger`).
- Run : une exécution d'une action, rangée dans `runs/<id>/`.
- CR : compte rendu d'un run, le fichier `report.md`.
- Statut : verdict de l'agent ou état technique du run.
- Fournisseur : le projet qui possède des actions et leurs consignes (AgentPO en premier).
- Manifeste : fichier YAML qui déclare des actions. Le registre est l'ensemble des manifestes lus.
- Skill : une procédure Claude Code. Une action peut en lancer un par son nom (`skill`) ou par son fichier (`skill_file`).
- Boîte CR : la file des runs finis et non lus.
- iZy : le petit robot de la barre haute, qui montre l'état de l'outil et commente les événements.
- Proposition : une écriture qu'un agent décrit au lieu de la faire, et que j'accorde ou non.
- Suite : run créé par « Continuer » ou par « Autoriser et continuer », dans la même session Claude.
- Relance : run créé par « Rejouer ».
- Entrée héritée : ligne du journal AgentPO, affichée comme un run.
