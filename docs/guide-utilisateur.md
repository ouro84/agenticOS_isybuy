# Guide d'utilisation d'iZy OS

iZy OS est le cockpit local d'où je lance mes agents Claude (les routines d'AgentPO, specs-reader, le conseil de refinement, product-spec, l'état du brief matinal, la testabilité d'AgentQA), je les regarde travailler et je relis leurs comptes rendus au même endroit. Il tourne sur mon PC Windows, pour un seul utilisateur, et ne contient aucun savoir métier : les consignes restent chez leur fournisseur. Ce guide s'adresse à un collègue à qui je montre l'outil, ou à moi dans trois mois. Il décrit l'état du 20 novembre 2026, avec la refonte de l'interface « Le QG d'iZy ».

Le produit s'appelle iZy OS. Son nom technique, `agenticos`, reste dans le CLI (`agenticos run`, `agenticos serve`), dans les tâches planifiées (dossier `\AgenticOS\`), dans les variables `AGENTICOS_*` et dans les noms de dossiers et de fichiers, jusqu'à M10 : quand ce guide cite une commande, une tâche ou un chemin, il garde donc ce nom.

## Sommaire

1. [À quoi ça sert](#à-quoi-ça-sert)
2. [Démarrer](#démarrer)
3. [Le tour des écrans](#le-tour-des-écrans)
   - [La barre haute](#la-barre-haute)
   - [Aujourd'hui](#aujourdhui-)
   - [Dashboard](#dashboard-dashboard)
   - [Run](#run-runsid)
   - [Actions](#actions-actions)
   - [Planifier une action](#planifier-une-action)
   - [Faire tourner une action sur claude.ai, poste éteint](#faire-tourner-une-action-sur-claudeai-poste-éteint)
   - [Historique](#historique-historique)
   - [Pendant le chargement](#pendant-le-chargement)
4. [Lancer une action](#lancer-une-action)
5. [Suivre un run et l'arrêter](#suivre-un-run-et-larrêter)
6. [Relire un compte rendu](#relire-un-compte-rendu)
   - [iZy, le son et les toasts](#izy-le-son-et-les-toasts)
   - [Le toast Windows](#le-toast-windows)
7. [Décider : tout ce qui attend mon geste](#décider--tout-ce-qui-attend-mon-geste)
8. [Décider : les propositions d'un agent](#décider--les-propositions-dun-agent)
9. [Répondre aux questions d'un agent](#répondre-aux-questions-dun-agent)
   - [Envoyer les questions à une autre action](#envoyer-les-questions-à-une-autre-action)
10. [Voir la qualité de mes agents](#voir-la-qualité-de-mes-agents)
    - [Le motif d'un refus](#le-motif-dun-refus)
    - [Passer une action en automatique](#passer-une-action-en-automatique)
    - [La sonde d'événements](#la-sonde-dévénements)
11. [Rejouer et Continuer](#rejouer-et-continuer)
12. [Retrouver un compte rendu](#retrouver-un-compte-rendu)
13. [Suivre un sujet](#suivre-un-sujet)
    - [Collecter le contexte d'un sujet](#collecter-le-contexte-dun-sujet)
   - [To-do Notion](#to-do-notion)
14. [Déclarer une action](#déclarer-une-action)
   - [Déclarer un parcours](#déclarer-un-parcours)
   - [Recevoir les questions d'un autre run](#recevoir-les-questions-dun-autre-run)
15. [Ce qu'un run a le droit de faire](#ce-quun-run-a-le-droit-de-faire)
16. [Où sont les fichiers](#où-sont-les-fichiers)
   - [Rétention des runs](#rétention-des-runs)
17. [Configuration par utilisateur](#configuration-par-utilisateur)
18. [Quand ça ne marche pas](#quand-ça-ne-marche-pas)
19. [Ce qui n'est pas encore là](#ce-qui-nest-pas-encore-là)
20. [Lexique](#lexique)

## À quoi ça sert

Avant iZy OS, chaque agent se lançait à sa façon (session Claude Code, script PowerShell, tâche planifiée, déclencheur claude.ai) et rangeait ses sorties à sa façon. Deux conséquences : personne ne voyait qu'un run avait échoué, et les comptes rendus étaient dispersés sans que rien dise lequel restait à lire.

iZy OS pose par-dessus un registre des actions, un lanceur, un historique et un dashboard. Tout tient dans une boucle :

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

Le serveur relit seul les manifestes et les consignes. Il ne relit pas son propre code : après une mise à jour d'iZy OS, redémarre la tâche.

## Le tour des écrans

L'interface s'appelle « Le QG d'iZy » (refonte du 20 novembre 2026, `DESIGN.md`). Les écrans : Aujourd'hui (l'accueil), Dashboard, Décider, Run, Actions, Sujets, Historique, sous une barre haute commune.

### La barre haute

Elle reste en haut de chaque page. De gauche à droite :

- la marque « iZy OS » (retour à l'accueil, l'écran « Aujourd'hui ») ;
- les onglets Aujourd'hui, Dashboard, Décider, Run en direct, Actions, Sujets et Historique. « Décider » mène à la [file des décisions](#décider--tout-ce-qui-attend-mon-geste) ; un losange magenta le marque tant qu'elle n'est pas vide. « Run en direct » mène au run en cours (un losange bleu le marque), sinon au dernier run ; sans aucun run, l'onglet est grisé. Sous 560 px (téléphone), cet onglet sort de la barre : la palette (`Ctrl+K`, « Run en direct ») ouvre le run en cours, ou dit qu'aucun ne tourne. « Sujets » mène à la liste des [sujets](#suivre-un-sujet), avec la to-do Notion en tête quand elle existe ;
- hors d'« Aujourd'hui » et du Dashboard, quatre compteurs : runs en cours, éléments à décider (un clic ouvre « Décider »), CR à relire, pannes depuis 24 h (cadre rouge quand il y en a). « À relire » ne compte que les CR qui ne sont pas déjà dans la file « à décider » : un élément n'est compté qu'une fois. Ils s'effacent quand la place manque (voir plus bas). Un clic sur celui des pannes ouvre l'Historique filtré sur PANNE, ECHEC et TIMEOUT depuis 24 h. Sur ces deux écrans, ils ne sont pas répétés : « Aujourd'hui » a ses bandes, le Dashboard son annonciateur ;
- iZy en miniature avec son état écrit à côté (« iZy · au travail »). Un clic ouvre son menu. Sur « Aujourd'hui » et sur le Dashboard, la miniature est masquée : iZy y est déjà en grand ;
- le bouton « Commandes » qui ouvre la palette (`Ctrl+K` depuis n'importe où), le bouton du son de fin de run (coupé par défaut) et celui du thème.

Quand la fenêtre se rétrécit, la barre haute se resserre sans déborder. Au-dessus de 880 px, elle mesure ce qui dépasse et cède, dans cet ordre et seulement ce qu'il faut : les libellés des compteurs, puis « en direct » de l'onglet Run, puis le mot « Commandes » et sa touche ainsi que le mot « Auto » de la pastille (le compte reste), puis le nom des onglets (le pictogramme reste ; le nom reste lu par un lecteur d'écran et s'affiche en infobulle), puis le libellé de la pastille dans tous ses états (« Pause autonome », « Plafond atteint » : le glyphe et la couleur gardent l'état), et en dernier les quatre compteurs. La barre de défilement de la page et l'état de la pastille comptent dans la mesure : rien ne déborde, de 881 à 1 920 px et au-delà. Sous 1 280 px, le nom de l'état d'iZy disparaît (le robot le montre, et le libellé lu par un lecteur d'écran le garde). Sous 880 px, les onglets perdent leur pictogramme et la marque son nom ; de 700 à 561 px, les onglets repassent en pictogrammes seuls (le texte débordait) ; sous 560 px (téléphone), ils le gardent (le nom reste lu par un lecteur d'écran), et iZy, « Commandes » et le thème restent dans la barre. Le bouton du son en sort : il se règle alors dans le menu d'iZy ou par la palette, et la barre garde sa marge de 16 px à droite.

Quand le serveur a un problème, un encadré rouge « N problèmes côté serveur » s'affiche juste sous la barre haute, sur tous les écrans. Il reprend la liste `errors` de `/api/health` : source (Claude Code, Claude Code · login, Claude Code · démarrage, Connecteurs, Run orphelin, Planificateur, Configuration, iZy · persona.yaml, Index des runs, Lancement, Marques de lecture, Recherche, Flux en direct), message, ancienneté. Quand le serveur connaît la réparation, la commande est écrite à côté avec un bouton « Copier » : c'est le cas de `claude` introuvable (`npm install -g @anthropic-ai/claude-code`). Quand la réparation est un geste et non une commande (connecteurs, run orphelin), elle est écrite en phrase. Une ligne d'avertissement (source en ambre, « à surveiller ») annonce une panne à venir plutôt qu'une panne présente. La liste est relue toutes les 20 secondes tant que l'onglet est visible, à chaque reconnexion du flux et par le bouton « Relire ». L'encadré disparaît seul une fois le problème réglé. Au-delà de 4 erreurs, il dit « et N autres » ; le reste est dans `/api/health`.

Ce que l'encadré surveille en plus des fichiers du serveur (#34) :

- **Claude Code · login.** Le serveur demande à claude s'il est connecté (`claude auth status`, aucune requête au modèle), au démarrage puis au plus toutes les 5 minutes. Il lit le même login que les runs à connecteurs claude.ai (`mcp: claudeai`), c'est-à-dire sans le jeton `CLAUDE_CODE_OAUTH_TOKEN`. Erreur si claude n'est connecté à aucun compte, s'il l'est autrement que par claude.ai, si le login a expiré, ou si sa réponse est illisible deux fois de suite ; avertissement quand le login expire dans moins de 3 jours. La réparation est `claude auth login`, à taper dans un terminal Windows ouvert hors de l'app desktop Claude : l'app a son propre login, invisible du serveur. Aucune identité (adresse, organisation) ne sort de la sonde.
- **Claude Code · démarrage.** Avertissement, jamais erreur, quand claude met plus de 15 secondes à répondre à la sonde, ou ne répond pas en 60 secondes. Ce n'est pas le login : `claude auth status` réécrit `~\.claude.json` sous un verrou que toutes les instances de claude se partagent, et sur un poste chargé il attend (mesuré le 26 novembre 2026, issue #85). Les runs démarrent alors lentement eux aussi. Pas de commande de réparation : moins d'instances de claude ouvertes (sessions de l'app desktop), un poste moins chargé ; pour mesurer, `claudeDebugLog: true` dans la [configuration](#configuration-par-utilisateur).
- **Connecteurs.** Le serveur lit le dernier compte rendu de l'action `sante-connecteurs`, qui essaie Notion, Jira et Outlook chaque matin. Un connecteur coupé, une sonde jamais passée, trop ancienne ou illisible, chacun a sa ligne et son geste de réparation.
- **Run orphelin.** Un run dont le process est mort sans écrire de statut (PC éteint, process tué) est clos en `ECHEC` par le serveur, avec la cause (« worker disparu sans statut final », « worker disparu avant le redémarrage »…). Il reste dans l'encadré 24 heures, ou jusqu'à ce que tu l'aies lu, avec un bouton « Ouvrir le run » pour le relire puis le rejouer. Un run fini en échec par son propre process n'y figure jamais : il a déjà son compte rendu et son toast.
- **Serveur injoignable.** Si `/api/health` ne répond plus (serveur arrêté, ou erreur 502, 503, 504), l'encadré devient « Serveur injoignable » dès le premier échec et donne la commande qui relance la tâche : `Start-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur`. Il dit que l'écran affiché peut être périmé, avec l'heure du dernier contact avec le serveur quand la page en a eu un, et la page retente seule. Il apparaît au bout de deux échecs d'affilée, à 1,5 s d'écart, pour ne pas clignoter au retour de veille. C'est le seul message de panne : l'accueil, les actions, l'historique et le détail d'un run n'ajoutent pas leur propre encadré tant qu'il est affiché. Une autre erreur de lecture (un 500 sur une route, par exemple) reste dite par l'écran concerné. Les écrans gardent leur dernière lecture. L'encadré disparaît dès que le serveur répond de nouveau.

L'interface suit le thème clair ou sombre du système. Le bouton lune ou soleil de la barre haute force l'autre thème ; la palette (« thème ») le fait aussi, et propose de revenir au thème du système. C'est le navigateur qui garde ce choix.

### Aujourd'hui (`/`)

L'écran d'arrivée (issue #48, ADR-0055). Il répond à une question, le matin : qu'est-ce qui m'attend aujourd'hui ? Trois bandes, de la plus urgente à la moins urgente, types mêlés.

**En tête**, iZy en grand avec sa bulle (un clic passe à la réplique suivante ; les répliques sont celles de `persona.yaml`), le titre « Aujourd'hui » avec la date et l'heure. Le run en cours se suit depuis le Dashboard ou l'onglet « Run en direct ».

**Ce qui bloque.** Ce qui m'arrête, dans cet ordre :

1. les erreurs de santé du poste (celles de l'encadré des problèmes : login, connecteurs, run orphelin…), avec la commande de réparation quand il y en a une ;
2. les lectures en échec : agenda, attentes ou to-do dont le dernier run a échoué (la liste affichée est donc ancienne), avec l'heure de la dernière lecture valide et un lien vers le CR ;
3. les questions et propositions d'« À décider », la plus ancienne d'abord, avec un lien vers l'élément.

La bande montre 5 lignes au plus. La santé et les lectures ne sont jamais coupées ; les questions et propositions complètent, et le reste se lit sur la ligne « +N autres questions ou propositions », qui ouvre « Décider ». Le compteur donne le total. Sans rien : « Rien ne bloque. »

**Aujourd'hui.** La route du jour : une étape par réunion, avec l'heure de début et de fin, la durée, « en cours » ou « passée », « Rejoindre » quand la réunion a un lien (nouvel onglet), et un trait « maintenant » à l'heure qu'il est. Il n'y a pas de compte à rebours. Au bout de la ligne, le support de la réunion, quand le fournisseur dit quelle action la prépare :

- **Ouvrir le support** : la préparation est prête ; le bouton ouvre le premier `.pptx` produit (sinon le premier fichier) dans l'application associée. Dessous, l'heure à laquelle il a été prêt (« après le début » s'il est arrivé en retard) et un lien vers l'élément d'« À décider » tant que le brouillon n'est pas relu ;
- **Préparation en cours** : le run tourne, le lien l'ouvre ;
- **Préparation à décider** : le run attend une réponse ou une validation, le lien ouvre « Décider » ;
- **Préparation échouée** : le lien ouvre le CR, et « Préparer de nouveau » relance ;
- **Préparer** : rien n'a encore été préparé pour ce jour. Le bouton ouvre une confirmation sur place (action, date, modèle) ; « Lancer la préparation » lance l'action avec la date de la réunion, comme le formulaire de lancement.

Le support est le dernier run de l'action de préparation dont l'échéance est le jour de la réunion (clé `echeance` du manifeste, ADR-0054). Sous la route, « Aussi pour aujourd'hui » liste les brouillons d'échéance du jour qu'aucune réunion ne porte. En tête de bande, l'état de la lecture : « Agenda lu à 08:02 », « Lecture en cours… », ou, en orange, « Lecture échouée à 08:02 · agenda lu hier à 17:00 » ; « Rafraîchir » relance une lecture. Sans action qui fournit l'agenda, la bande dit « Aucune source d'agenda déclarée » et le reste de la page marche sans.

**Ensuite.** Ce qui peut attendre :

- **À décider** : le reste de la file (révisions, recettes, pièces à trier, brouillons sans échéance ou pour plus tard), avec un lien vers chaque élément ;
- **Attendu ailleurs** : les endroits où quelqu'un attend ma réponse hors d'iZy OS (pour AgentPO : les commentaires Jira qui me mentionnent sans réponse de ma part depuis), le plus ancien d'abord, avec la source, l'auteur et un extrait. Un clic ouvre l'élément dans un nouvel onglet ; iZy OS n'y fait aucun geste et ne garde aucune marque ;
- le **prochain jour** lu par l'agenda, replié (« Demain, ven. 4 déc. · 3 réunions · 1 support prêt ») ; « Ouvrir » déplie ses réunions.

**Quand l'agenda et les attentes se relisent.** Comme la to-do : au démarrage du serveur si la dernière lecture a plus de 30 minutes (en dehors des créneaux planifiés proches), par « Rafraîchir » (en tête de la bande du jour pour l'agenda, à côté de « Attendu ailleurs » pour les attentes, avec l'heure de la dernière lecture), et une fois quand l'écran s'ouvre, onglet visible, sur une lecture d'un jour précédent. Il n'y a pas de lecture périodique. Une lecture réussie est silencieuse : ni boîte des CR, ni toast, ni « À décider ». Une lecture échouée entre dans la boîte des CR comme tout run, et dans « Ce qui bloque ».

**Ce qui n'est pas ici.** La to-do Notion reste sur le Dashboard et sur `/sujets`. Rien n'est envoyé depuis cet écran : il lit, ouvre un fichier ou un lien, et lance une préparation par le chemin habituel.

Sous 1180 px, les bandes passent en une colonne ; sous 820 px, le support passe sous le titre de la réunion.

### Dashboard (`/dashboard`)

C'est l'ancien accueil (l'ancienne « Boîte CR », élargie), inchangé depuis #48 hormis son adresse. L'ordre de lecture est : ce qui tourne, ce qui attend, les pannes, ce qui va tourner.

**L'annonciateur** : cinq voyants en haut de page. Un voyant est éteint au repos et ne s'allume que s'il a quelque chose à dire. Chacun est un lien.

| Voyant | S'allume quand | Sous-ligne | Un clic mène à |
|---|---|---|---|
| En cours (n/3) | un agent travaille | libellé du run, « N en file » ou « aucun agent au travail » | ce run, sinon la zone « En cours » |
| À relire | un CR non lu attend depuis plus de 3 jours | « N en attente depuis plus de 3 j » ou « aucun en retard » | la zone « À relire » |
| À valider | un CR porte des propositions | libellé du premier, ou « aucune proposition » | ce run, sinon « À relire » |
| Pannes 24 h | une panne, un échec ou un délai dépassé depuis 24 h | libellé de la plus récente, ou « secteur calme » | la zone « Pannes » |
| Prochain passage | jamais | heure, action et délai du prochain passage planifié | l'écran Actions |

Le seuil de 3 jours est `reglages.oubli_jours` de `persona.yaml`.

Sous 820 px (téléphone, petite fenêtre), l'annonciateur passe à **quatre voyants** sur une rangée : En cours, Relire, Valider, Pannes, chacun avec son chiffre en tête et un libellé court dessous. « Prochain passage » devient un bandeau pleine largeur sous eux : l'heure à droite, l'action et le délai à gauche. Au-delà de 820 px, la rangée de cinq voyants décrite plus haut ne change pas.

Dessous, trois colonnes (deux sous 1400 px, une sous 900 px) :

- **En cours.** iZy en grand, avec sa bulle (un clic passe à la réplique suivante). Quand un agent travaille : le statut et la clé du ticket s'il y en a une dans les paramètres, le titre, le fournisseur et l'heure de lancement, le chrono, la jauge du délai (une case par minute, avec « délai à 12:01 »), la « Dernière action » (outil, argument, âge ; la phrase de l'agent quand il a écrit), les boutons « Suivre le run » et « Arrêter » (deux clics, voir plus bas). Les autres runs actifs et la file (« En file · n° 2 ») viennent dessous. Sans run : « Aucun run en cours. », le dernier run, et les boutons « Lancer une action » et « Voir le dernier run ». En bas du panneau, la frise **« Aujourd'hui »** : un repère par run du jour, de 09:00 (ou plus tôt si un run a commencé avant) à maintenant, avec le trait « maintenant ».
- **À relire.** Le compteur « N CR non lus », une rangée de cases, une par CR (couleur du statut, estompée si lu), et la ligne du seuil d'urgence : « N en attente depuis plus de 3 jours, marqués J+ ; le reste suit sans alerte », ou « Aucun CR en attente depuis plus de 3 jours ». Les décisions (questions, propositions, révisions, recettes) ne sont plus listées ici : une ligne « n à décider → » mène à l'écran [Décider](#décider--tout-ce-qui-attend-mon-geste). Puis quatre groupes dans cet ordre : « À valider », « En échec » (PANNE, ECHEC, TIMEOUT, ARRETE, INCONNU), « Partiels », « OK ». Dans chaque groupe, les plus anciens d'abord ; 4 lignes pour « À valider » et « En échec », 2 pour les autres, puis « N de plus ». Une ligne en retard porte « J+10 » (nombre de jours d'attente) et un filet orange. Le bouton « Lu » de la ligne apparaît au survol et au focus. Une lampe marque un groupe qui a reçu du nouveau depuis ma dernière visite. Pied : « Tout marquer lu ». Un run « À valider » qui porte des propositions reste dans la liste tant que je n'ai pas décidé, même lu ; il en sort dès qu'il a une suite (réponses à ses questions, Continuer avec une précision), la décision passant alors à la suite. Quand tout est lu, la zone affiche un grand « 0 », iZy content, et « Tout est lu. ».
- **Pannes**, puis **À venir**, puis les cartes « Déclencheurs cloud » (une par action `cloud-trigger` : « Ouvrir », horaire du manifeste, dernier état lu).
  - Pannes : « Alerte pannes » quand il y a au moins une panne, un échec ou un délai dépassé depuis 24 h. Chaque ligne donne le statut, le libellé (lien vers le CR), la cause, l'heure, et « rejoué : OK à 11:08 » quand une relance existe. Pied : « N autres sur 7 jours », qui ouvre l'Historique. Sans panne : « Secteur calme ».
  - À venir : les six prochains passages planifiés. Par passage : l'heure, le jour et le délai, le libellé (lien vers l'action), « dernier » et son statut, « manqué 16/11 » quand un passage a été manqué, et une jauge de recharge (« recharge 42 % », ou « cloud : recharge non mesurée »). Si le Planificateur est illisible, une note le dit. Le bouton « Carte des passages » mène à l'écran Actions.

### Run (`/runs/:id`)

L'écran dépend du run : en direct tant qu'il tourne, terminé ensuite. Le passage de l'un à l'autre se fait tout seul, sans onglet à choisir.

**Plusieurs runs en parallèle.** Dès qu'un autre run tourne ou attend en file, une rangée « En cours » apparaît tout en haut de l'écran : un onglet par run, dans l'ordre de lancement (la file à la fin, avec son rang), le run affiché encadré en bleu. Un clic sur un onglet ouvre ce run. La rangée suit les départs et les fins sans rechargement, et reste là depuis un run terminé tant que d'autres tournent.

**En direct.** En haut, la barre du run : statut, paramètres (deux au plus), titre, fournisseur et heure de lancement, chrono et bouton « Arrêter ». Dessous, la « Dernière action » et la jauge du délai (une case par minute ; les longs délais comptent plusieurs minutes par case, et la légende le dit). Tant que claude n'a envoyé aucun événement, la « Dernière action » laisse place à « Démarrage · claude démarre », avec le temps écoulé : chargement des plugins et des serveurs MCP, 3 à 15 s sur un poste calme. Au-delà de 30 s, la ligne passe en ambre, « plus long que d'habitude : poste chargé, ou autres sessions de claude ouvertes ». La durée de démarrage s'inscrit ensuite dans la fiche du run (« Démarrage », suivi de « lent » au-delà de 30 s). Un run en file affiche à la place « En attente d'une place » avec son rang.

Puis quatre instruments :

- « Étapes » : le nombre d'étapes, dont les rapports d'agent ;
- « Dernier signe » : le temps écoulé depuis la dernière étape, une case par 30 s sur une échelle de 5 min. Au-delà de 5 min, l'instrument passe en orange : « aucun signe depuis plus de 5 min » ;
- « Outils appelés » : le total, puis une ligne par famille d'outil (Jira, fichiers, recherche…) avec « ×n » ;
- « Coût » : éteint, « connu à la fin du run ».

L'**Enregistreur** est la pièce centrale : un axe horaire du run, un trait par appel d'outil, une case « rapport » par message de l'agent, la dernière étape plus haute, le trait « maintenant ». Dessous, « Étapes précédentes » : heure, outil et famille, argument, et les messages de l'agent entre guillemets, de la plus récente à la plus ancienne ; la dernière ligne est le démarrage. Le journal garde les 2 000 dernières étapes ; « Nouvelles étapes » ramène en bas si tu as remonté la liste. Si le flux se coupe, le dashboard se reconnecte seul. Pour un script, ce sont les lignes brutes.

Dans la colonne de droite : la **Fiche** (action, fournisseur, runner, paramètres, début, délai accordé, modèle, préparation, session, lignée, état de lecture) et la carte iZy (au travail, avec sa tablette et une réplique).

**Terminé.** En haut, le bandeau « Run terminé » (« Run arrêté » pour un ARRETE) : iZy dans l'état du statut, le tampon du statut, posé une fois, le libellé du run, une réplique d'iZy (avec, à la ligne et en gras, la phrase de résultat de l'agent), la cause quand elle apporte quelque chose, et, pour une relance, « Rejoue un run PANNE de 11:05 → OK à 11:09 ». Dessous, quatre cartes de bilan : verdict de l'agent, durée, coût (avec le modèle relevé au démarrage de claude, et le coût de chaque modèle quand des sous-agents en ont utilisé un autre), permissions refusées (éteinte quand il n'y en a aucune).

Puis le **Compte rendu** (le CR, voir « Relire un compte rendu »), avec ses métadonnées repliées et les boutons « Rejouer », « Continuer » et « Autoriser et continuer ». Un bouton indisponible garde sa place et dit pourquoi. Sur le run d'une sonde, le panneau « Déclenchements » vient juste dessous (voir « La sonde d'événements »). Viennent ensuite les pièces proposées par une collecte (s'il y en a, voir « Collecter le contexte d'un sujet »), les propositions (s'il y en a), l'Enregistreur du run (s'il a un transcript), les fichiers produits (voir « Les fichiers produits d'un run »), les suites et relances, et le transcript brut (replié). La Fiche reste à droite. Un run fini est marqué lu après 1,5 seconde d'affichage ; « Marquer non lu » le remet dans « À relire ».

### Actions (`/actions`)

Trois parties : la barre de filtres, la carte des passages repliée, puis deux colonnes : le **Panneau de commandes** à gauche et le panneau **Lancement** à droite.

- La **barre de filtres** : un champ « Filtrer les actions : nom, description, fournisseur », des puces **Tous** et une puce par fournisseur, la bascule **Planifiées** (seules les actions dont une tâche du Planificateur porte un passage), puis le bouton **Qualité**, qui ouvre l'écran des décisions mesurées (`/qualite`, voir « Voir la qualité de mes agents »). Chaque mot tapé doit se trouver dans le libellé, l'identifiant, le fournisseur ou la description, sans accents ni casse. La touche `/` place le curseur dans le champ depuis l'écran (hors d'un champ de saisie), `Échap` efface la recherche. Le compte dit « 5 sur 21 actions » ; « Réinitialiser » remet les filtres à zéro. Le filtre est dans l'adresse (`q`, `provider`, `planned=1`) : il survit au rechargement et suit le lien vers une action.
- Le **Panneau de commandes** range les actions en blocs, dans cet ordre. Un bloc vide disparaît.
  - **À regarder** : les actions dont le dernier passage est un défaut depuis moins de 14 jours (échec, panne, délai dépassé, arrêt, résultat inconnu), ou un passage manqué (la tâche planifiée n'a pas abouti, aucun run n'a suivi). Le plus récent d'abord ; une action en échec porte « Ouvrir le CR ». Un résultat plus récent qui n'est pas un défaut efface le défaut. Un CR à valider, à répondre ou partiel n'est pas un défaut : il relève de la boîte CR. Le bloc se replie et garde son état sur ce poste ; il disparaît tant qu'un filtre est posé.
  - **Planifiées** : une carte par action planifiée, la plus proche en tête et mise en avant. Chaque carte donne le compte à rebours (« 12 min », « 5 h 08 »), la date du prochain passage, le libellé, le statut et le dernier passage écrit. Le voyant et le mot se lisent en tête de carte, à droite du compte à rebours : « Prochain » (losange sarcelle) pour la plus proche, « En cours » (losange bleu) quand un run de l'action tourne ; plus aucune bande de couleur ne borde la carte. Une tâche désactivée ou sans date se lit en mot, sans compte à rebours.
  - **Un bloc par parcours**, dans l'ordre du registre : une entrée par étape à action lançable, les étapes reliées par une route verticale. Une étape sans action lançable ne donne pas de ligne mais un filigrane : « étape marquée sur le sujet, sans action » ; une action qui ne se lance pas d'ici porte « se lance depuis un CR (« Envoyer à… ») » ou « déclencheur cloud : se lit sur la boîte ». Une action portée par plusieurs étapes apparaît sous chacune, avec « aussi dans » et le nom de ses autres étapes. Pendant un filtre, la route disparaît : une ligne par action trouvée, sans filigrane.
  - **À la demande** : les actions lançables qui ne sont ni planifiées ni portées par une étape, dans l'ordre du registre.

Une ligne d'action donne le voyant du dernier résultat, le libellé, la description sous le libellé (deux lignes au plus, texte entier dans l'infobulle), les noms des paramètres (trois au plus), le fournisseur, le dernier passage (« Échec · il y a 3 j », « En cours », « Jamais lancée ») et le prochain passage avec son compte à rebours, ou « à la demande ». Sans description, la ligne n'affiche rien de plus.

**L'infobulle d'action** s'ouvre après un court temps (0,4 s) quand la souris reste sur une ligne, ou quand la ligne prend le focus au clavier (`Tab`). Elle dit ce que fait l'action exactement, en trois parties :

- **Départ**, ce qu'on lui donne : chaque paramètre avec « requis », « facultatif » ou sa valeur par défaut ; « Lancée seulement par « Envoyer à… » » pour une action qui reçoit des questions ;
- **Déroulé**, où elle se place et ce qu'elle fait : chaque étape de parcours qui la porte, avec les étapes d'avant et d'après (« après Discovery · avant Refinement »), puis son skill et sa fiche d'agent ;
- **Arrivée**, ce qu'elle produit : les fichiers déclarés (`outputs`) et les outils qu'elle peut proposer en fin de run, à valider avant écriture.

Le texte du fournisseur (champ `details` du manifeste, voir « Déclarer une action ») vient en tête de sa partie ; ce qu'iZy OS déduit du manifeste suit, en plus petit. La description entière vient en tête, au-dessus des trois parties. Une partie qui n'a rien à dire ne s'affiche pas ; une action sans description ni rien à dire n'a pas d'infobulle. Une seule infobulle est ouverte à la fois. Elle se ferme quand la souris sort, quand le focus part, sur `Échap`, au défilement ou au clic. Elle ne contient aucun lien ni bouton : la ligne elle-même reste le lien vers l'action.

- La **Carte des passages** est repliée en bandeau d'une ligne (« Carte des passages · 3 planifiées, prochain passage dans 12 min ») sous la barre de filtres ; « Ouvrir » la déplie. Elle n'apparaît que s'il y a une action planifiée ou si le Planificateur est en erreur. Ouverte, elle montre un couloir par action planifiée sur 15 jours. Repères : dernier résultat (lien vers son CR), passage manqué (code au survol), prochain passage, trait « maintenant ». À gauche du couloir : le compte à rebours et la recharge (une case par douzième de l'intervalle entre deux passages).
- Le panneau **Lancement** (`/actions/:id`) : l'action choisie. Sous son titre et sa description, l'encadré **« Ce que fait cette action »**, replié par défaut, donne le contenu de l'infobulle (Départ, Déroulé, Arrivée) ; un clic ou `Entrée` le déplie. Sa fiche donne l'exécutant, le dernier résultat (lien vers le CR) et, pour une action planifiée, le prochain passage et la tâche du Planificateur (« Passage manqué … » quand aucun run n'a suivi un lancement raté). Puis le **bloc Qualité** de l'action (voir « Voir la qualité de mes agents »), le **bloc Planification** (voir « Planifier une action »), les paramètres, le pré-vol et le bouton de lancement (voir « Lancer une action »). Sans action choisie, `/actions` ne montre qu'une invite, avec le rappel de `/` et de `Ctrl+K`.
- Les déclencheurs cloud ne se lancent pas d'ici : une note au bas du panneau compte les déclencheurs et renvoie à la boîte.
- Si aucune action ne correspond au filtre, l'écran le dit et propose « Réinitialiser » et, quand il y a une recherche, « Chercher dans l'Historique ».

Ce que l'écran retient sur ce poste (préférence du navigateur, jamais dans l'adresse) : « À regarder » ouvert ou replié (`agenticos:actions:regarder:v1`, ouvert par défaut) et la carte des passages (`agenticos:actions:carte:v1`, repliée par défaut). Aucun filtre n'y est gardé.

Les dates viennent du Planificateur de tâches Windows. La fiche à deux infos (prochain passage, dernier résultat) fonctionne ainsi :

- « Prochain passage » est relatif quand c'est proche (« dans 20 min », « aujourd'hui 12 h 45 », « demain 12 h 45 », « jeudi 12 h 45 »), absolu au-delà d'une semaine (« lun. 24 nov. 12 h 45 »). Le survol donne la date complète. « tâche désactivée » ou « en cours » quand le Planificateur le dit ;
- « Dernier résultat » est le statut du dernier run de l'action, avec un lien vers son CR. Les suites (Continuer, Autoriser) ne comptent pas.

Si la tâche a tourné avec un code non nul et qu'aucun run de l'action n'a commencé entre 2 minutes avant et 10 minutes après, l'écran ajoute « Lancement de … raté, code … : aucun run n'a suivi ». Le code vient du Planificateur : `1` est le code de sortie du script, `0xC000013A` un process interrompu (fermeture de session, arrêt du PC).

Le rapprochement se fait par le nom ou par la commande : une tâche est rattachée à l'action dont l'identifiant est son nom, ou dont la commande lance `run <action>` sous un autre nom (`\AgenticOS\prune` lance `run prune-runs`), quel que soit son dossier. Le serveur lit `\AgentPO\` et `\AgenticOS\` ; une tâche qui ne lance aucune action du registre est ignorée, c'est le cas de `\AgenticOS\serveur`. Si deux dossiers portent la même tâche (pendant une bascule), la tâche active passe avant la désactivée, puis la plus proche à venir. La lecture est refaite au plus une fois par minute, en arrière-plan ; juste après le démarrage du serveur, les dates arrivent quelques secondes après la page. Pour lire d'autres dossiers, poser `AGENTICOS_TASK_FOLDERS` (dossiers séparés par `;`, forme `\Nom\`) avant de lancer le serveur ; une valeur vide coupe la lecture.

Un bandeau liste les erreurs du registre (fichier, ligne, message), et une section « Consignes non déclarées » en bas de page montre les fichiers de consigne qu'aucune action ne désigne.

### Planifier une action

Le bloc **Planification** de la fiche d'une action règle sa tâche du Planificateur de tâches Windows, sans ouvrir le Planificateur. Il vient sous « Autonomie » et avant « Paramètres » : il règle la tâche, pas le run qu'on lance. Le Planificateur reste la vérité : tout ce que le bloc affiche vient de sa lecture, et chaque geste est relu aussitôt après.

- **Pas de tâche** : « Pas de tâche planifiée. Elle se lance à la main. » Le bouton **Planifier…** ouvre le formulaire ; **Créer la tâche** écrit `<scheduleFolder><action>` (`\AgenticOS\` par défaut).
- **Quatre fréquences** : Quotidien (une heure), Jours ouvrés (une heure), Hebdomadaire (un jour au moins, une heure, toutes les 1 à 4 semaines), Toutes les N heures (N de 1 à 23, de telle heure à telle heure, tous les jours ou jours ouvrés). L'heure se règle à la minute. Sous le formulaire, « Avec ce réglage » montre les prochains passages, calculés dans le navigateur avant d'enregistrer ; « Prochain passage » vient du Planificateur.
- **Paramètres** : une action se planifie si tous ses paramètres sont facultatifs. Un paramètre facultatif de type `string` qui déclare un `pattern` se choisit dans le formulaire : la valeur doit respecter le motif du manifeste en entier, sans espace ni guillemet ni tiret en tête (64 caractères au plus). Vide ou égale au défaut, elle n'est pas écrite : l'action prend son défaut à chaque passage. Pour un paramètre « date » (motif de date, ou nommé `date`), le champ dit : « Laisser vide pour viser la prochaine séance ; une date fixe vise la même séance à chaque passage. » Vide veut dire « la prochaine séance non passée » : c'est AgentPO qui la résout (celle du jour compte si elle n'a pas commencé).
- **Une tâche active** montre son réglage, son prochain passage et le formulaire ouvert. **Enregistrer** change la fréquence ; **Désactiver** la met en pause ; **Supprimer la tâche…** demande un second clic (« Supprimer la tâche » ou « Garder ») : l'action reste au registre et se lance toujours à la main. Une tâche désactivée propose **Activer**, **Modifier…** et la suppression.
- **Lecture seule**, avec la raison dite en clair : une action qui ne se planifie pas (paramètre obligatoire, ou déclencheur claude.ai), une tâche **héritée** d'un autre dossier (`\AgentPO\`), une tâche **hors modèles** (le réglage lu s'affiche tel quel ; il se change dans le Planificateur Windows, ou on la supprime dans le Planificateur de tâches Windows puis on planifie depuis la fiche), une tâche **gérée hors de la fiche** (dans `\AgenticOS\` mais sous un autre nom que l'action, comme `\AgenticOS\prune` pour `prune-runs` : « Planifiée par la tâche <chemin>, gérée hors de la fiche. », sans bouton Reprendre ; tant qu'elle est active, planifier ou activer depuis la fiche est refusé), une tâche dont la ligne de commande n'a pas la forme écrite par iZy OS. Une tâche d'un autre dossier reste « à reprendre » quel que soit son nom, si sa commande lance l'action.
- **Reprendre sous `\AgenticOS\`** (tâche héritée dont le réglage est dans les quatre modèles) : crée la même tâche dans `scheduleFolder` **désactivée**, la relit, désactive l'ancienne sans la supprimer, active la nouvelle, relit. Si l'une de ces étapes échoue, la nouvelle est redésactivée et l'ancienne réactivée : retour à l'état de départ, jamais deux tâches actives pour la même action. Si l'ancienne était déjà désactivée, la nouvelle reste désactivée. Pour défaire une reprise réussie : désactiver la nouvelle ET réactiver l'ancienne dans le Planificateur Windows. Si une tâche de `scheduleFolder` au nom de l'action existe déjà à côté d'une héritée, la fiche montre celle de `scheduleFolder` (même désactivée) et ne propose pas de reprise. Voir aussi [la bascule des routines](bascule-routines.md).
- **Activer réécrit toute la tâche** : commande, principal (utilisateur courant, session interactive, droits limités) et réglages remis à ceux du poste, avec le réglage et les paramètres lus. Quand l'emplacement de `node` ou du code lu diffère de celui du poste, la fiche dit : « Commande lue : <node> <cli.ts> ; sera réécrite au prochain enregistrement ou à l'activation. »
- **Premier passage** : le départ écrit est le prochain passage strictement futur du réglage, jamais l'heure déjà passée d'aujourd'hui (le rattrapage d'un passage manqué lancerait sinon l'action aussitôt). Pour « toutes les N semaines », la phase de la tâche lue est gardée ; pour « toutes les N heures », le départ est le début de plage du prochain jour concerné.
- **Écriture réussie, relecture impossible** : la fiche garde l'ancienne vue et dit « Enregistré ; relecture du Planificateur en attente. »
- **Jamais touchées** : les tâches qui ne lancent aucune action du registre (`\AgenticOS\serveur`). `\AgenticOS\prune` lance `prune-runs` : elle s'affiche en lecture seule sur la fiche de cette action.

En ligne de commande, le même geste : `agenticos schedule set <action> --modele quotidien --heure 07:30` (autres options : `--jours lun,jeu --semaines 2` ; `--heures 2 --debut 08:00 --fin 18:00 --jours ouvres` ; `--param nom=valeur`), puis `enable`, `disable`, `delete`, `reprendre`. Un refus sort en code 2 sous la forme « Planification impossible : <raison> ». La commande coupe proprement à 100 s (code 1, sous les 120 s du launcher) et ne laisse jamais deux tâches actives. Sous `node --test`, la lecture et l'écriture réelles du Planificateur refusent de s'exécuter.

### Faire tourner une action sur claude.ai, poste éteint

Une action que son fournisseur marque `cloud: true` peut aussi tourner sur claude.ai, à heure fixe, pendant que le poste est éteint (#7, ADR-0056). Le run revient dans iZy OS au réveil du poste, rangé comme un run lancé ici : même compte rendu, même statut, mêmes questions, pièces et décisions. Aujourd'hui, seule `collecte-contexte` d'AgentPO est marquée ; sa routine tourne du lundi au vendredi à 07:30.

Comment ça circule :

- **Le paquet.** Chaque jour à 16:00, la tâche `\AgenticOS\cloud-paquet` écrit `state\cloud\<action>.json` dans le dossier synchronisé par OneDrive : la consigne complète (préambule, consigne du fournisseur lue sur sa branche principale, sujets actifs du moment) et les fichiers du skill, chacun avec son empreinte sha256. `agenticos cloud paquet` le refait à la demande. C'est le seul canal du poste vers le cloud.
- **La routine.** Une tâche planifiée de claude.ai, nommée `iZy OS · <action>`, télécharge le paquet par le connecteur Microsoft 365, vérifie les empreintes, applique la consigne avec les seuls connecteurs de l'action, puis dépose son compte rendu dans la page de dépôt (`cloudDropPage`). Elle efface ses propres dépôts de plus de 30 jours. Paquet absent ou altéré : elle dépose un compte rendu `PANNE` sans rien lancer.
- **Le rapatriement.** L'action `cloud-rapatrier` (Haiku, environ 0,014 $ par vérification) lit la page de dépôt et les routines `iZy OS · `, sans rien écrire sur claude.ai. Chaque dépôt nouveau devient un run (`agenticos run <action> --depot …`), cinq au plus par action et par vérification, les plus récents d'abord ; un dépôt de plus de 30 jours n'est plus lu. Un dépôt illisible ou hors forme devient un run `PANNE`, cause « dépôt écarté », avec la raison. Un passage fini des 7 derniers jours sans dépôt devient un run `PANNE`, cause « dépôt absent », avec le lien du journal du passage sur claude.ai. Un dépôt ou un passage n'est rapatrié qu'une fois. La tâche `\AgenticOS\cloud-rapatrier` tourne à l'ouverture de session et à 07:45 en jours ouvrés ; le bouton **Rapatrier** la lance à la demande. Une vérification OK est silencieuse (ni boîte CR, ni toast) ; un run rapatrié, lui, arrive comme tout run. Une vérification qui n'a pas pu lancer un dépôt finit en `PARTIEL` et entre dans la boîte CR, avec la liste sous « Rapatriements en échec ».

Ce que je vois :

- **Historique** : la marque **Cloud** (contour et nuage) sur la ligne d'un run rapatrié, avec l'heure de départ sur claude.ai et la durée du départ au dépôt. En tête d'écran, « Cloud vérifié à 7 h 45 · 1 run rapatrié » et le bouton **Rapatrier**. Pendant la vérification, le bouton dit « Vérification… » et un lien « Suivre la vérification » mène au run ; un échec dit « Dernière vérification en échec », avec le lien vers son run.
- **Page du run** : les rangées « Exécution » (« Dans le cloud, sur claude.ai », routine « iZy OS · <action> »), « Paquet » (date de construction et empreinte) et « Rapatrié » (heure, lien vers le run de rapatriement). Un passage sans dépôt n'a pas de durée.
- **Fiche de l'action** : le bloc **Routine cloud** prend la place de « Planification ». Il dit l'état lu au dernier rapatriement (« Active sur claude.ai », « Désactivée sur claude.ai », « Pas de routine » ou « Pas encore lue »), l'horaire en clair (« Jours ouvrés à 7 h 30, heure de Paris »), le prochain passage, le dernier run rapatrié et l'âge du paquet. Un paquet de plus de 36 heures, ou absent, est signalé. Sans routine, le bloc donne les trois gestes pour la créer. iZy OS ne modifie jamais la routine : elle se règle sur claude.ai, dans Routines, et la fiche la relit au rapatriement suivant.

Mettre en place, une fois :

1. Créer sur claude.ai une page privée pour les dépôts, écrire son adresse dans `cloudDropPage` de la [configuration](#configuration-par-utilisateur), puis redémarrer la tâche du serveur.
2. `agenticos cloud preparer <action> --horaire "30 7 * * 1-5"` écrit le corps de la routine dans `state\cloud\<action>.routine.json` : nom, horaire en heure de Paris, modèle, connecteurs bornés aux outils déclarés. Dans une session Claude, demander de créer la routine depuis ce fichier, la relire, puis l'approuver : le poste ne peut rien écrire sur claude.ai sans moi.
3. Installer les deux tâches : `scripts\Install-RoutineTask.ps1 -TaskName cloud-paquet -Action cloud-paquet -At 16:00`, puis `scripts\Install-RoutineTask.ps1 -TaskName cloud-rapatrier -Action cloud-rapatrier -At 07:45 -Weekdays -AtLogOn`.

Limite : le cloud ne lit que par les connecteurs claude.ai. Une action qui lance un script, lit un dossier du poste ou propose une écriture n'y passe pas (voir la clé `cloud` dans [Déclarer une action](#déclarer-une-action)).

### Historique (`/historique`)

Tous les runs, groupés par jour (« Aujourd'hui », « Hier », puis la date) ou, par la bascule **Par action**, par action. L'écran lit jusqu'à 1 000 runs ; au-delà, la ligne de compte dit « les N plus récents lus ».

De haut en bas :

- la **barre d'outils**. Sous 820 px, elle se réduit à la recherche et au bouton **« Filtres (n) »** (n est le nombre de filtres posés) : le bouton ouvre un panneau qui range Période, Sujet, Fournisseur, Action et Non lus, et dont le pied dit le nombre de runs, réinitialise et ferme. `Échap` ferme le panneau (si le menu du filtre Sujet est ouvert, il ferme d'abord ce menu) et rend le focus au bouton. Les filtres posés restent visibles dessous en puces, panneau ouvert ou non, une croix retire chacune. Au-delà de 820 px, tout tient sur une ligne : la recherche (libellé, action, cause, corps du CR, et paramètre principal d'un run en cours ; elle attend 250 ms après la dernière frappe, `Échap` l'efface) ; **Période** (« 24 h », « 7 j », « 30 j », « Tout », « Dates » avec « Du » et « au ») ; **Sujet** (« Tous les sujets », puis les sujets actifs, et les clos sous un séparateur ; « Chercher un sujet » filtre la liste) ; la bascule **Non lus** ; et **Plus de filtres**, qui range **Fournisseur** et **Action** et porte une pastille du nombre de ces filtres actifs. Le panneau s'ouvre tout seul quand l'adresse pose un fournisseur ou une action. « Réinitialiser les filtres » apparaît dès qu'un filtre est actif ;
- les **cinq tuiles de groupe**, sous la barre : **À traiter** (CR à valider sans décision, et CR à répondre), **Pannes** (panne, échec, délai dépassé, arrêt, inconnu), **Partiel**, **OK** (OK, et CR à valider déjà décidé), **En cours**. Un clic filtre ; plusieurs tuiles se cumulent. Le compte de chaque tuile suit les autres filtres. Le menu **Détail par statut** ajoute un filtre par statut précis, rangé par groupe avec son compte. Sous 820 px, la rangée de tuiles défile horizontalement. Les CR non lus et les partiels n'entrent pas dans « À traiter » : « Non lus » et la tuile « Partiel » les retrouvent ;
- le **Relevé**, en bandeau d'une ligne replié par défaut (« Relevé · 42 runs sur 30 jours, 6 pannes ») ; ouvert, il montre une colonne par jour d'activité et une case par run, les runs hors filtre étant éteints. Sous 900 px, une colonne par semaine, chacune datée de son lundi (jour et mois sous la colonne ; la légende le dit une fois). Un clic sur une colonne fait défiler la liste jusqu'à ce jour ;
- la **ligne de compte** : « N runs affichés » (« sur M » quand un filtre est actif), le nombre de non lus, puis la bascule **Par jour / Par action**, mémorisée sur ce poste ;
- la **liste**. Par jour : un en-tête par jour (nombre de runs et répartition par statut), puis une ligne par run. Par action : un bloc par action, du plus récent au plus ancien, avec un résumé du type « 12 runs, dernier échec il y a 3 j » et une bande de 14 pastilles au plus. Le dernier run s'affiche ; « Voir les N runs précédents » déplie le reste. La vue par action porte sur tout le filtre.

Une ligne donne le statut, le libellé de l'action, la phrase de résultat de l'agent sur une ligne à part (coupée par « … », entière au survol), le paramètre principal (entre « » s'il contient une espace, suivi de « +n » s'il y en a d'autres), les puces (« suite », « relance », propositions, puis le modèle et le coût du run, par exemple « Sonnet 5.5 · 1,37 $ », avec le détail par modèle au survol) et la cause, le fournisseur, le **sujet** (son titre, sinon son identifiant brut ; « déduit » quand le rattachement vient d'une clé Jira ; un clic ouvre la page du sujet), l'heure de début et la durée avec sa barre. Un run non lu porte un voyant devant son libellé. La ligne n'affiche pas le mot « lu » ; un run d'avant le 30 novembre 2026 n'a pas de puce de modèle. Toute la ligne mène au run. Un run fait sur claude.ai porte la marque **Cloud** ; son heure est celle du départ sur claude.ai, sa durée va du départ au dépôt. Quand le déport cloud est en place, la tête de l'écran dit quand les dépôts ont été vérifiés et porte le bouton **Rapatrier** (voir [Faire tourner une action sur claude.ai](#faire-tourner-une-action-sur-claudeai-poste-éteint)).

**Fenêtre de 14 jours.** En vue par jour, sans recherche et sans période posée, la liste ne montre que les 14 derniers jours, à partir de minuit il y a 13 jours. À l'ouverture de `/historique` sans paramètre, c'est la fenêtre de 14 jours qui s'applique : aucun segment de **Période** n'est alors pressé, car « Tout » ne dirait pas vrai (la ligne de compte écrit « (14 derniers jours) » dès qu'il existe des runs plus anciens). Un clic sur « Tout » la lève (« Tout » est alors pressé) et montre tous les jours, sans bouton « jours de plus » ; « 24 h », « 7 j », « 30 j », « Dates » avec une date saisie, ou une recherche, la lèvent aussi (« Dates » sans date saisie garde la fenêtre). En bas de la liste, « Afficher 14 jours de plus » recule la fenêtre de 14 jours et dit combien de runs plus anciens restent dans le filtre ; le bouton disparaît quand il n'en reste plus. Le recul de « Afficher 14 jours de plus » revient à 14 jours à chaque changement de filtre ; après « Tout », tous les jours restent affichés, quels que soient les filtres posés ensuite, jusqu'à « Réinitialiser les filtres », une autre période ou la prochaine ouverture de `/historique` par un lien. La vue par action n'a ni fenêtre ni bouton.

Les filtres sont dans l'adresse de la page : une recherche se partage en copiant l'URL. Paramètres : `q`, `action`, `provider`, `status` (statuts séparés par des virgules), `group` (groupes séparés par des virgules : `a-traiter`, `pannes`, `partiel`, `ok`, `en-cours`), `subject` (identifiant d'un sujet), `period=24h`, `from` et `to` (AAAA-MM-JJ), `unread=1`. Une valeur inconnue est ignorée ; un sujet absent de la liste garde le filtre et s'affiche par son identifiant. « Réinitialiser les filtres » efface tout. Sans filtre, les suites se rangent sous leur run d'origine (bouton « N suites »).

Ce que l'écran retient sur ce poste (préférence du navigateur, jamais dans l'adresse) : la vue Par jour ou Par action (`agenticos:historique:vue:v1`) et le relevé ouvert ou replié (`agenticos:historique:releve:v1`, replié par défaut). Aucun filtre n'y est gardé : l'Historique s'ouvre non filtré, sauf adresse.

### Pendant le chargement

Quand un écran s'ouvre et que le serveur met du temps à répondre, la page se dessine d'abord à vide : des barres grises aux places du texte, des cases grises aux places des pastilles et des jauges, les titres et les boutons fixes restant lisibles. C'est un **squelette** : il dit « la page arrive » et en montre la forme. Il touche l'Accueil (boîte, sujets récents, to-do), Actions, Historique, Sujets, la page d'un sujet, la page d'un run (étapes en direct et transcript compris), l'aperçu d'un fichier, le formulaire de lancement, l'écran Qualité (et le bloc Qualité de la fiche d'une action) et la palette `Ctrl+K`.

- **Seulement au premier chargement.** Un écran qui a déjà ses données ne repasse jamais en squelette : une mise à jour en direct ou un rechargement garde la vue précédente.
- **Après 150 ms.** Une réponse plus rapide s'affiche d'un coup, sans squelette ni clignotement. Une fois affiché, le squelette reste 300 ms au moins, pour ne pas faire un éclair.
- **Il pulse doucement** tant que les données ne sont pas là, puis laisse place au contenu par un fondu de 200 ms, à la même place. Avec « Réduire les animations » activé dans Windows (mouvement réduit), il reste fixe et le contenu le remplace sans fondu.
- **Rien hors ligne, rien sur une erreur.** Serveur injoignable : l'état hors ligne habituel s'affiche, sans squelette. Lecture en échec : le message d'erreur de l'écran prend la place du squelette, rien ne pulse sur un échec.
- **La to-do Notion** n'a de squelette que si le registre a une action qui la fournit : sans elle, rien n'apparaît puis ne disparaît. Les **déclencheurs planifiés** et les **encadrés de santé et de registre** n'ont **aucun** squelette : ils s'affichent d'un coup, quand ils existent. La carte des passages d'Actions non plus.
- Un lecteur d'écran annonce « Chargement des actions » (ou de la page concernée) ; le squelette lui est masqué.

## Lancer une action

Par le dashboard. Écran Actions : choisir l'action dans le panneau de commandes ouvre son panneau Lancement. On y remplit les paramètres, on lit le pré-vol, puis « Lancer » (ou `Ctrl+Entrée` depuis un champ). Un paramètre `string` donne une ligne, `text` une zone de cinq lignes, `path` une ligne à chasse fixe ; chaque champ dit s'il est obligatoire ou facultatif. Quand un paramètre a un motif (une clé `IDT-15968` par exemple), le panneau Lancement l'affiche et refuse une valeur qui ne le respecte pas. Une fois le lancement accepté, le dashboard ouvre le run.

Pour une action claude, la rangée **Modèle** vient sous les paramètres. Elle est préréglée sur le défaut de l'action, marqué « défaut » : le `model:` du manifeste, « Fiche d'agent » quand l'action tourne sous une fiche, sinon le modèle par défaut de la configuration (`defaultModel`, Sonnet sans réglage), ou « Claude Code » avec `defaultModel: inherit`. Haiku, Sonnet ou Opus s'y choisissent pour ce run seulement : Rejouer et les suites (Continuer, Autoriser et continuer) gardent ce choix, les runs planifiés gardent le défaut. Laisser le défaut n'envoie aucun choix. En ligne de commande : `agenticos run <action> --modele opus`.

Pour une action qui déclare `contexte_sujet`, quand j'ai choisi un sujet, le bloc **Pièces jointes à transmettre** apparaît replié, en une ligne qui résume la sélection (« Aucune cochée sur 10 », ou « 2 cochées sur 10 : cahier.pdf, verbatims.csv ») ; « Choisir » le déplie. Il liste alors les liens puis les fichiers du sujet, chacun avec sa case, dans une liste de huit lignes environ qui défile. **Aucune case n'est cochée au départ** : rien ne part tant que je n'ai pas coché. Dès huit pièces, un champ filtre la liste par nom ou adresse (sans casse ni accents, Échap l'efface) ; les pièces cochées restent visibles, et « Tout cocher » devient « Cocher les affichées ». « Tout décocher » vide la sélection, et changer de sujet aussi. Depuis la frise d'un sujet qui a des pièces, « Lancer… » ouvre ce formulaire au lieu de lancer directement. Un sujet sans pièce le dit, avec un lien vers sa fiche. Le bloc n'existe pas pour une action sans `contexte_sujet`, ni sans sujet choisi. Si les pièces du sujet ne se lisent pas, le bloc le dit et le run part sans pièce. Au lancement, la requête ne porte la liste des pièces que si au moins une case est cochée. Rejouer reprend les pièces du run d'origine, et le formulaire ouvert depuis un run rejoué les coche d'avance : je peux les changer. Une pièce qui n'existe plus est signalée sous la liste, et pas cochée. Continuer et Autoriser et continuer reprennent les pièces du run d'origine. En ligne de commande : `agenticos run <action> --sujet <id> --piece=pj:<nom> --piece=lien:<url>`, option répétable, valeur collée.

Le **pré-vol** est une liste de quatre vérifications, relue à chaque frappe : paramètres obligatoires remplis, format respecté, doublon (un run de l'action déjà en cours ou en file, un passage planifié dans moins de 2 h, ou, pour une action sans paramètre, un run de moins de 2 h), créneau libre (« Agents au travail : 1 sur 3 »). Il informe sans bloquer : tant qu'un point n'est pas vert, le bouton s'appelle « Lancer » avec la mention « pré-vol : N points à reprendre » ; quand tout est vert, il devient « Prêt : lancer » (« pré-vol vert »). C'est le serveur qui refuse un doublon ou une valeur invalide, quel que soit le pré-vol.

Par la palette. `Ctrl+K`, quelques lettres (la recherche ignore accents et casse, et porte sur le libellé, l'id, le fournisseur et la description), `Entrée` pour lancer. Une action sans paramètre obligatoire part tout de suite ; sinon la palette ouvre son formulaire. `Maj+Entrée` ouvre le formulaire même quand le lancement direct est possible. Le groupe « Ouvrir un CR » liste les 20 derniers runs et cherche côté serveur dès deux caractères.

Dans le groupe « Lancer », la description de l'action (si elle en a une) remplace « fournisseur · identifiant » sur la seconde ligne. Le groupe « Historique » ouvre `/historique` déjà filtré : « À traiter », « Pannes des 7 derniers jours », « CR non lus » et « En cours ». La borne des 7 jours se calcule à l'ouverture de la palette.

Par la ligne de commande :

```powershell
agenticos actions [--json]
agenticos run <action> [--<param> <valeur>]... [--sujet <id>] [--piece=<pj:nom|lien:url>]... [--declencheur <source> --evenement <cle>] [--detach]
agenticos continue <id> [--prompt-file <chemin>] [--detach]
agenticos show <id>
agenticos stop <id>
agenticos serve [--port N]
agenticos sujet new --titre <texte> --parcours <id> [--notion <URL>] [--jira <CLE>]... [--document <[titre|]URL>]... [--id <slug>]
agenticos sujet list [--json]
agenticos sujet marquer [--annuler] <id> <etape> [fait|sans-objet]
agenticos sujet lier --notion <URL> <id>
```

`run` attend la fin du run, sauf avec `--detach`. Un chemin relatif se résout depuis le dossier courant. `show` affiche `meta.json` puis le CR. Chaque commande accepte `--registry <fichier>` pour pointer un autre registre.

Codes de sortie de `run` et `continue` :

| Code | Sens |
|---|---|
| 0 | OK. Avec `--detach` : run lancé, même s'il est en file |
| 1 | État technique (ECHEC, TIMEOUT, ARRETE), ou file d'attente occupée plus de 20 s |
| 2 | Erreur d'usage, action inconnue, paramètre refusé, dossier introuvable, suite impossible. Aucun run créé |
| 3 | Verdict autre que OK (PARTIEL, PANNE, A_VALIDER, INCONNU) |
| 4 | Doublon. Aucun run créé ; la sortie porte `Doublon <id>`. Avec `--declencheur`, deux causes : clé d'événement déjà traitée (`<id>` : le run qui l'a consommée) ou doublon ordinaire (même action, mêmes paramètres, run en cours) ; seul le premier consomme la clé, et la sortie d'erreur dit lequel (« Départ automatique refusé : » pour la clé) |
| 5 | Départ automatique refusé (`--declencheur` seulement) : pause autonome, plafond du jour atteint ou lecture de `runs/` incomplète. Aucun run créé ; à retenter plus tard |

Les règles de lancement sont les mêmes partout :

- 3 runs simultanés au plus, quel que soit l'endroit du lancement. Les suivants restent « En file », dans l'ordre de création, et passent en TIMEOUT après 2 h d'attente ;
- pas de doublon : même action et mêmes paramètres qu'un run local pas encore fini, c'est refusé (code 4 en CLI, refus au dashboard avec un lien vers le run en cours).

## Suivre un run et l'arrêter

Un run en cours se suit sur l'écran Run (voir « Le tour des écrans ») : la barre du run, quatre instruments et l'Enregistreur. L'Enregistreur affiche les étapes au fil de l'eau : démarrage (avec le modèle), appels d'outils (nom, résumé, « ok » ou « erreur »), texte de l'agent, « Permission refusée », fin du run. Il garde les 2 000 dernières étapes. Depuis l'accueil, le panneau « En cours » donne la dernière action du run et les boutons « Suivre le run » et « Arrêter ». Avec plusieurs runs en parallèle, la rangée d'onglets « En cours » en haut de l'écran Run passe de l'un à l'autre.

Pour arrêter un run : « Arrêter » puis « Confirmer l'arrêt » dans les 4 secondes (`Échap` annule), depuis le run ou l'accueil. Le worker tue l'arbre de processus du run et pose le statut ARRETE. En ligne de commande, `agenticos stop <id>` renvoie 0 (demande écrite ou déjà faite), 1 (run déjà terminé, ou venu d'une autre machine), 2 (id invalide ou introuvable).

## Relire un compte rendu

Le CR est le fichier `report.md` du run : un en-tête (action, paramètres, statut, cause, début, durée, coût, session) puis le message final de l'agent, rendu sans HTML brut. Au-delà de 1 Mo, le corps est tronqué et une note le dit.

| Statut | Libellé | Sens |
|---|---|---|
| OK | OK | Travail fait |
| PARTIEL | Partiel | Fait en partie, la cause est donnée |
| PANNE | Panne | Rien d'exploitable |
| A_VALIDER | À valider | Travail fait, des écritures attendent mon accord |
| A_REPONDRE | À répondre | Une question de l'agent l'empêche de finir ; il attend mes réponses |
| INCONNU | Inconnu | La ligne `STATUT:` manque en tête du message final |
| EN_COURS | En cours / En file | Run pas fini ; « En file » s'il attend une place |
| ECHEC | Échec | Process en erreur, worker disparu, session introuvable |
| TIMEOUT | Délai dépassé | Délai de l'action dépassé, ou 2 h d'attente en file |
| ARRETE | Arrêté | Arrêt demandé |

Les six premiers sont des verdicts, rendus par l'agent ; les quatre derniers sont des états techniques posés par iZy OS. L'agent écrit son verdict sur la première ligne de son message (`STATUT: OK`, `STATUT: PARTIEL — cause`). C'est le préambule `prompts/_statut.md`, injecté par iZy OS dans chaque consigne, qui le lui demande (ADR-0005).

Sur la deuxième ligne, l'agent donne le résultat du run en une phrase : `RESUME: 38 tickets audités : 6 doublons probables, 11 sans module.` (160 caractères au plus, texte simple ; ADR-0048). iZy OS la relit avant de l'afficher : une phrase qui contient une balise, un lien, du Markdown ou une fausse ligne `STATUT:` est écartée, une phrase trop longue est coupée. Je la retrouve dans la bulle d'iZy, sous l'intitulé du run dans la boîte CR, la file « À décider » et l'historique, dans les toasts, et en tête du compte rendu affiché, sans le préfixe `RESUME:`. Un agent qui n'écrit pas cette ligne n'est pas en faute : son run s'affiche comme avant.

Deux sections du CR sont à lire en premier :

- « Permissions refusées » liste ce que l'agent a tenté sans en avoir le droit. C'est là qu'on voit qu'une règle du manifeste ne correspond pas ;
- « Points à trancher », dans le CR d'un skill : un run tourne sans interlocuteur, donc l'agent ne pose aucune question en direct. Il prend l'option la plus prudente et liste ce qu'il attendait de moi, dans un bloc `questions` que l'écran Run transforme en panneau de réponse (voir « Répondre aux questions d'un agent »). Un CR plus ancien, qui n'a que des questions écrites `> **Q1.**`, est lu lui aussi.

**Texte à copier.** Quand un agent rend une réponse prête à coller ailleurs (Jira, Outlook, Teams), il la met dans un bloc de code d'info-string `copier`, ouvert en début de ligne : ```` ```copier ````, le texte, puis la clôture. Le CR l'affiche comme un bloc de texte lisible, avec un bouton « Copier » dessous : il met dans le presse-papiers exactement le texte du bloc, sans la clôture ni le saut de ligne final. Le bouton dit « Copié », ou « Copie refusée par le navigateur » si le presse-papiers est refusé. Un bloc d'un autre langage reste un bloc de code ordinaire, sans bouton. Le lien vers l'endroit où répondre se met hors du bloc, en lien Markdown (il s'ouvre dans un nouvel onglet). C'est le contrat d'un fournisseur : l'info-string `copier` suffit, iZy OS ne connaît ni Jira ni Outlook.

Pour `brief-etat`, le verdict décrit l'état du brief observé, pas la qualité de la lecture.

### iZy, le son et les toasts

Par défaut, iZy est le petit robot à visière ; il peut prendre les traits d'un autre avatar (voir « Choisir l'avatar d'iZy » plus bas). Sur l'accueil, il est en grand dans le panneau « En cours » ; ailleurs, il est en miniature à droite de la barre haute. Il apparaît aussi sur l'écran Run (carte iZy en direct, bandeau de fin) et dans les toasts. Il a six états, qui se lisent à sa forme (sans compter sur la couleur), et le nom de l'état est écrit à côté (« iZy · au travail ») :

| État | Forme | Ce que ça veut dire |
|---|---|---|
| Calme | Yeux en capsules, petit sourire, bras le long du corps | Rien à signaler |
| Au travail | Penché, bras devant lui, une tablette qui affiche le dernier outil | Un run tourne |
| À vous | Tête inclinée vers le losange, une main levée vers lui, un sourcil levé, une bulle « … » | Un CR attend ma décision (propositions à valider) |
| Inquiet | Yeux ronds, bras levés, goutte de sueur, antenne tordue | Une panne non lue de moins de 24 h |
| Content | Bras au-dessus de la tête, étincelles | « À relire » est vide et rien ne tourne |
| Hors ligne | Yeux éteints en traits, visière ternie, antenne éteinte, bras pendants, prise débranchée | Le serveur ne répond plus depuis plus de 5 s |

Quand plusieurs cas se présentent, le premier de cette liste l'emporte : serveur coupé, panne non lue, CR à valider, run en cours, « À relire » vide. Si un run tourne, iZy est donc au travail, même quand « À relire » est vide ; une panne récente ou une décision à prendre passent avant, parce qu'elles attendent un geste de ma part. Sur l'écran Run, l'état suit le statut du run : au travail pendant, content sur OK, « à vous » sur A_VALIDER, inquiet sur PANNE, ECHEC ou TIMEOUT, calme sinon.

Au repos et au travail, iZy cligne des yeux de temps en temps (une fois toutes les 12 à 30 secondes, un battement bref), seulement quand l'onglet est visible et que ni sa bulle ni son menu ne sont ouverts ; il cligne deux fois quand il prend la parole. La miniature et le grand iZy de l'accueil clignent ensemble. Avec le réglage « réduire les animations » du système, il ne cligne pas.

Il commente aussi ce qui se passe dans une bulle : un run lancé, un run fini, « À relire » vidé, une coupure. Sur l'accueil, sa bulle est un bouton : un clic passe à la réplique suivante. Ses répliques sont dans `persona.yaml`, à la racine du projet : elles se réécrivent à la main, et le serveur les recharge sans redémarrer. Le ton est celui d'un majordome ; sur une panne ou un CR oublié, il devient un peu plus pince-sans-rire.

Quand un run fini porte une phrase de résultat, iZy la cite : sa réplique tient en une ligne, et la phrase de l'agent passe à la ligne dessous, en gras (« « Hygiène du backlog » est bouclé. » puis « 38 tickets audités… »).

Son ton suit l'historique (ADR-0048). Pour une fin de run, iZy regarde l'action : **prudent** si elle a calé (PANNE, ECHEC ou TIMEOUT) ces 7 derniers jours ou si 2 de mes 5 dernières décisions sur ses runs l'ont retouchée ou rejetée ; **confiant** si mes 3 dernières décisions l'ont prise telle quelle et qu'elle n'a pas calé de la semaine ; **neutre** sinon. Sans assez d'historique pour l'action, et pour le début de journée et l'inactivité, il regarde la semaine, toutes actions confondues. La fin d'un run est commentée avec le ton d'avant ce run : une panne sur une action fiable a donc une réplique de surprise. Seul le texte change : iZy n'affiche ni série ni compteur. Le ton prudent n'a pas de répliques de Noël.

Un clic sur iZy ouvre son menu, un panneau aux coins coupés : son titre reste en haut, seule la zone des réglages défile quand la fenêtre est basse (elle se parcourt aussi au clavier). Il montre l'avatar, ses dernières répliques, le niveau des bulles (toutes, importantes, aucune), le son (actif ou non, volume, « Tester le son »). Les mêmes réglages sont dans la palette (`Ctrl+K`, puis « avatar », « son » ou « bulles »). C'est le navigateur qui les garde.

**Choisir l'avatar d'iZy.** iZy peut prendre cinq apparences : Robot (le défaut), Renard (en papier plié), Ours (polaire), Claude (la mascotte de Claude Code, en pixels) et Axolotl. Le personnage reste le même : il s'appelle toujours iZy, ses répliques ne changent pas. Le choix se fait :

- dans le menu d'iZy, en tête : cinq vignettes, une tête par avatar ; le nom s'affiche au survol, l'avatar choisi est cerclé de sarcelle. Au clavier, les flèches passent d'un avatar à l'autre ;
- dans la palette (`Ctrl+K`) : « Avatar d'iZy : Renard », etc., à chercher par « avatar », « apparence » ou le nom. L'avatar en cours est marqué « Actuel ».

L'avatar change partout à la fois : barre haute, accueil, écran Run, fin de run, toasts. Chacun montre les six états à sa façon (yeux, bras, pose), avec les mêmes pastilles que le robot : goutte et « ! » quand il est inquiet, bulle « … » quand c'est à moi, étincelles quand il est content. Deux différences : les animaux gardent leurs couleurs et un contour sombre, quel que soit l'état (le contour coloré par l'état est propre au robot), et hors ligne ils dorment (des « z » au-dessus de la tête, couleurs éteintes) au lieu de se débrancher. Claude ne se penche pas : il se décale. En décembre, chacun porte le bonnet. Le choix est gardé par le navigateur : un autre navigateur, ou un autre profil, revient au robot.

Le son de fin de run est **coupé par défaut** (depuis le 20 novembre 2026). Le bouton haut-parleur de la barre haute l'active ou le coupe ; son libellé dit l'état (« Son de fin de run : coupé » ou « activé »). Sous 560 px, ce bouton n'est plus dans la barre : le son se règle dans le menu d'iZy ou par la palette.

Quand un run finit :

- un toast apparaît en bas à droite (sur l'accueil d'un écran large, à partir de 1680 px, il se loge dans la barre haute), avec iZy dans l'état de l'événement, le statut, la phrase de résultat de l'agent (sinon la cause ou la durée), un bouton (« Ouvrir le CR », ou « Décider » pour un CR à valider) et une croix. Il reste de 4 à 12 secondes selon le statut (OK 6 s, ARRETE 4 s, panne 12 s), en pause au survol et au focus ; trois toasts au plus, le plus récent en haut. `Alt+O` ouvre le dernier, `Échap` ferme celui qui a le focus. Un lecteur d'écran les annonce poliment, sans couper une lecture en cours, même pour une panne ;
- si le son est activé, une sonnette discrète retentit, un seul onglet sonne même si plusieurs sont ouverts ;
- le titre de l'onglet porte le nombre de CR à relire ;
- si l'onglet était caché, aucun toast ne s'affiche : une lampe sarcelle s'allume sur l'angle de l'icône de l'onglet (le logo iZy OS, plaque sarcelle et « Z »), et s'éteint quand je reviens.

Si le détail du run est déjà ouvert, pas de toast : le tampon du statut se pose sur le bandeau de fin. Si l'onglet était caché, un seul toast de synthèse attend au retour. Le son ne joue qu'après un premier clic dans la page (règle des navigateurs), et le menu d'iZy le dit.

**En décembre, iZy porte sa tenue de Noël.** Du 1er au 31 décembre, à l'heure du navigateur, la tenue est active par défaut. Hors décembre, rien de ce qui suit n'apparaît, et la case du menu d'iZy n'existe pas. Elle tient en quatre gestes :

- **Le bonnet.** Un bonnet rouge à pompon crème remplace l'antenne d'iZy, dans ses six états. Il suit sa pose et ne bouge pas tout seul. Hors ligne, le rouge s'éteint ; l'état se lit toujours à la forme, pas à la couleur.
- **La guirlande.** Une guirlande d'ampoules pend sous la barre haute, sur tous les écrans : cinq festons, des ampoules aux couleurs des statuts (sans rouge). Elle est statique, sans clic, et ne s'affiche qu'en décembre.
- **La neige à l'inbox zero.** Quand la boîte des CR s'affiche vide (ouverture de l'accueil, ou passage de non vide à vide), une chute de flocons tombe une fois, pendant 4 secondes au plus : 30 flocons, ou 20 sur une fenêtre de 600 px de large ou moins. Elle ne revient pas tant que la boîte reste vide au fil des relectures, ne capte aucun clic, et passe sous les toasts et la palette. Rien ne tombe quand le système demande de réduire les animations.
- **Les répliques de saison.** Cinq événements (un run OK, un lot terminé, l'inbox zero, le début de journée avec ou sans CR) mêlent des répliques de fête à leurs répliques habituelles : environ quatre tirages sur dix (0,4 par défaut, réglable dans `persona.yaml`). Jamais sur une panne, jamais quand iZy est hors ligne, et pas non plus quand un lot mêle un statut autre que OK. Elles se réécrivent dans `persona.yaml` comme les autres, rechargées à chaud.

Pour tout couper, une seule préférence, « Tenue de Noël ». Dans le menu d'iZy (un clic sur iZy), elle se règle par « Activée » ou « Coupée » ; la même commande est dans la palette (`Ctrl+K`, « Mettre la tenue de Noël » ou « Ranger la tenue de Noël », à chercher par « noel », « bonnet » ou « neige »). « Coupée » retire le bonnet, la guirlande, la neige et les répliques de saison, et rien d'autre ne change. Le réglage reste dans le navigateur : il revient tel quel l'année suivante.

## Décider : tout ce qui attend mon geste

L'écran **Décider** (`/decider`) réunit en une file ce qui attend un geste de ma part, au lieu de l'aller chercher CR par CR. Le voyant « À décider » de l'accueil, le compteur de la barre et l'onglet y mènent ; l'onglet porte un losange magenta tant que la file n'est pas vide.

**Les six types, dans cet ordre.** Questions (un run `A_REPONDRE`), Propositions (un run `A_VALIDER`), Révisions à valider (la chaîne d'un envoi de réponses), Recettes (une action qui déclare `fournit: recette` : son run fini OK ou PARTIEL attend que je dise « recette faite »), Pièces à trier (une action qui déclare `fournit: pieces` : sa collecte de liens attend mon tri, voir « Collecter le contexte d'un sujet ») et Brouillons (une action qui déclare `fournit: brouillon` : son run fini OK ou PARTIEL attend que je dise « relu »). Dans chaque groupe, le plus ancien d'abord (sauf les brouillons, rangés par échéance, voir plus bas) ; un élément qui attend depuis plus que le seuil d'oubli porte « en retard depuis N jours ». Sous l'intitulé, la phrase de résultat de l'agent, quand il en a écrit une. Le sujet rattaché s'affiche en puce.

**Les brouillons.** Un brouillon est le résultat d'un run qu'une sonde a lancé sans que je clique (voir « La sonde d'événements »), par exemple la pré-réponse à une Question PO. Sa ligne porte une marque ardoise avec un éclair et la source, « sonde-jira » : qui l'a lancé, jamais la clé de l'événement. Ouvert, il dit « Lancé par sonde-jira le … » (avec la clé de l'événement en police machine) et « Ouvrir le run », montre le résumé du compte rendu et pose « Brouillon relu ? » avec **Classer** et **Relu**. Rien n'est écrit hors d'iZy OS : « Relu » dit seulement que j'ai lu et que le brouillon sort de la file. Le geste s'annule depuis la trace. Un run qui n'a pas fini en OK ou PARTIEL, ou qui a une suite, n'y entre pas.

**L'échéance.** Quand l'action déclare `echeance` (le support d'une réunion, par exemple), la ligne porte une puce avec un calendrier : « pour aujourd'hui » (sur fond d'accent), « pour demain », ou « pour le mar. 8 déc. ». La puce apparaît dans tous les groupes ; dans « Brouillons », elle range la file : d'abord ce qui est pour aujourd'hui ou à venir, du plus proche au plus lointain, puis les brouillons sans échéance (le plus ancien d'abord), puis ceux dont le jour est passé, éteints, avec « lun. 30 nov. · passée ». Un brouillon passé reste jusqu'à ce que je dise « Relu » ou « Classer » : iZy OS ne le retire jamais seul. Ouvert, il dit aussi « pour le jeu. 3 déc. » après « Lancé par … ».

**Décider sur place.** À partir de 820 px, la liste est à gauche et l'élément ouvert à droite ; `J` et `K` passent à l'élément suivant ou précédent. Dessous, c'est une liste unique où l'élément se déplie sur place (un seul à la fois). Ce que je vois est ce que montre la page du run : les questions avec leurs réponses, les propositions avec leur aperçu en « avant → après » (l'avant barré en rouge, l'après en vert, `+` et `−` pour ajouter et retirer ; une ligne sans forme reste en police machine, et « Texte brut de l'agent » montre l'original), et pour une révision ou une recette le résumé du CR avec « Ouvrir le run ». « Ouvrir la fiche » ouvre le fichier produit d'une recette.

Les gestes sont ceux des pages existantes : répondre ou « Classer sans répondre », « Autoriser et continuer » ou « Tout refuser » (un premier clic arme le refus et ouvre les puces du motif et la précision, un second le confirme ; le motif et la précision sont facultatifs, voir « Le motif d'un refus »), « Valider la révision » ou « Classer », « Recette faite » ou « Classer », « Relu » ou « Classer » pour un brouillon, et pour des pièces proposées, un seul bouton qui joint les liens cochés et écarte les autres (« Joindre 3 · écarter 2 »). Après un geste, l'élément se replie, les autres remontent et l'élément suivant s'ouvre. Une ligne de trace reste en tête : « Refusée à 12:31 : … », avec « Annuler » qui remet l'élément dans la file (un refus, une recette faite et un brouillon relu ou classé s'annulent ; une suite déjà lancée et des pièces tranchées ne s'annulent pas) et « Fermer » qui la retire.

**Valider en lot.** Je coche des éléments (la case d'un groupe les coche tous) ; une barre apparaît en bas avec « Classer », « Refuser » et « Autoriser », chacun suivi du nombre d'éléments qu'il touche. « Classer » ne touche pas les propositions : pour elles, classer revient à refuser. Un brouillon se classe en lot, mais « Relu » ne se donne qu'un par un : il n'y a pas de « Relu » groupé. Sur une collecte de pièces, « Classer » écarte toutes ses pièces à trancher (le récapitulatif rappelle qu'un lien écarté ne se rouvre pas) ; ni « Autoriser » ni « Refuser » ne la touchent. Sur des révisions, un « Classer » en lot compte comme un rejet sans motif ; sur des CR à répondre, il ne compte pas. Les trois gestes ouvrent d'abord un récapitulatif (un refus en lot ne demande pas de motif : il compte « sans motif ») : ce qui part (suites lancées, révisions validées, recettes marquées faites, éléments classés ou refusés), pour « Autoriser » les outils accordés, et les aperçus non ouverts (« Les ouvrir avant d'envoyer »). Il reste ouvert jusqu'à « Confirmer » ; « Annuler » et `Échap` le ferment, gardent la sélection et rendent le focus au bouton du geste. Les gestes partent un par un, chacun avec son contrôle habituel ; une erreur n'arrête pas le lot, sauf quand le plafond de lancements simultanés est atteint (les lignes restantes disent « Non lancée »). Le résultat dit ligne par ligne « Partie », « Faite », « Refusée », « Écartée » ou « Erreur », avec « Annuler » ou « Voir la suite » (une collecte écartée ne s'annule pas).

**Un lien direct.** `/decider?run=<id>` ouvre la file avec cet élément déplié (l'id est celui du run affiché ou de la racine d'une révision) ; une fois ouvert, `?run=` quitte l'adresse. Un CR qui n'est pas dans la file (ceux de « À relire ») s'ouvre sur la page de son run. C'est ce que fait le lien « Décider » du bloc Notion d'un sujet.

**Au téléphone** (375 px), la barre de sélection est collée en bas avec des libellés courts, et l'onglet « Run en direct » est absent de la barre (voir « La barre haute »).

## Décider : les propositions d'un agent

Un agent qui veut faire une écriture qu'il n'a pas le droit de faire seul (un commentaire Jira par exemple) ne la tente pas. Il la décrit à la fin de son CR et finit en `A_VALIDER`. Le détail du run affiche alors une carte par proposition : la cible, le nom exact de l'outil, un aperçu du contenu.

Je coche ce que j'accepte, puis « Autoriser et continuer ». iZy OS relance la session de l'agent avec les seuls outils cochés et lui ordonne d'exécuter les seules propositions retenues. Cette suite joue le rôle du chef : elle part sans la fiche d'agent de l'action, puisqu'une fiche comme celles d'AgentPO interdit justement les écritures externes, et sans sous-agent (ADR-0023). Comme une reprise garderait la fiche de la session, la suite prend à sa place l'agent intégré `general-purpose` de Claude Code (ADR-0024). La suite s'ouvre en direct, et son CR liste les appels réellement faits avec les outils accordés. « Tout refuser » clôt la décision sans rien lancer (et s'annule) ; il me laisse dire pourquoi (voir « Le motif d'un refus »).

Avant de cliquer :

- les cases sont décochées au départ : rien n'est accordé par défaut ;
- l'accord porte sur l'outil, pas sur la cible. L'écran le rappelle, et c'est pour ça que la suite liste ses appels ;
- un agent ne peut proposer que les outils que son action déclare proposables (`proposable_tools` dans le manifeste). Une proposition hors liste s'affiche sans case, avec la raison ;
- une décision par run. Après une suite finie en ECHEC, TIMEOUT ou ARRETE, les cases reviennent, avec l'avertissement qu'elle a pu écrire en partie ;
- si les propositions ont changé entre l'affichage et le clic (fichier resynchronisé), l'accord est refusé : il faut relire.

Depuis le 23 novembre 2026, `product-spec` d'AgentPO déclare `createJiraIssue` comme proposable : la création des tickets d'une spec validée passe par cet écran. Pour ouvrir un autre outil, il faut deux gestes côté fournisseur : le déclarer dans `proposable_tools`, et le retirer de la liste `ask` de son `.claude/settings.json` (Claude Code fait passer `ask` avant tout accord, donc un outil en `ask` reste refusé en `claude -p`). La liste `ask` de `~\.claude\settings.json` compte aussi : le 23 novembre 2026, `createJiraIssue` y était encore et la suite autorisée a été refusée (`"source":"config"` dans le transcript).

## Répondre aux questions d'un agent

Un agent qui attend un choix de ma part ne peut pas me le demander en direct (ADR-0025). Il termine son CR par un bloc ` ```questions ` : une question par entrée, avec ses options, sa recommandation et sa raison. Si une question l'empêche de finir, son verdict est `A_REPONDRE` (code de sortie 3) ; des questions non bloquantes accompagnent n'importe quel autre statut. Il n'y a jamais de bloc `propositions` avec `A_REPONDRE` : les écritures se proposent dans la suite, à jour de mes réponses.

Où je le vois :

- le groupe « À répondre » est en tête de la boîte CR, avant « À valider ». Le run y reste, lu ou non, tant qu'il n'a pas de suite et que je ne l'ai pas classé. Un `A_REPONDRE` sans question exploitable (bloc absent ou illisible) suit la règle ordinaire : il sort une fois lu ;
- un toast Windows le signale à la fin du run ;
- sur l'écran Run, le panneau « Questions de l'agent » apparaît dans le CR.

Le panneau pose une question à la fois :

- une barre de progression en haut, une pastille par question, puis « Récap » ;
- chaque question affiche son thème, ses options, la recommandation de l'agent (« Pourquoi cette recommandation »), ce qui lui manque s'il le dit (« Ce qui manque à l'agent »), un champ « Autre réponse » et un « Commentaire pour l'agent » ;
- au clavier : `1` à `9` choisit une option, `Entrée` valide et passe à la suivante, les flèches naviguent d'une question à l'autre. Passer à la suivante (`Entrée`, `→`, bouton « Suivante » ou « Récapitulatif ») valide la recommandation présélectionnée d'une question que je n'ai pas touchée ; revenir en arrière, cliquer une pastille ou « Récap » ne valide rien, et « Plus tard » laisse la question ouverte exprès ;
- « Tout accepter » retient la recommandation de l'agent pour toutes les questions qui en ont une ;
- le récapitulatif liste chaque réponse avec sa note et montre l'aperçu de la consigne qui partira. Un clic sur une ligne rouvre la question.

Le brouillon s'enregistre dans `runs/<id>/reponses.json` 800 ms après la dernière saisie (« Brouillon enregistré à 14:32 »). Il ne garde que les questions que j'ai touchées ou commentées. Je peux fermer l'onglet et revenir. Si les questions ont changé depuis l'affichage (CR réécrit, fichier resynchronisé), le brouillon est ignoré et l'envoi coupé : il faut relire.

« Envoyer » lance la suite par le même chemin que « Continuer » (même session, mêmes droits, ADR-0022), avec une consigne composée par le serveur : les questions et les réponses y sont citées entre délimiteurs, jamais passées comme des ordres. Un seul envoi par run : une fois la suite partie, le panneau se verrouille, sauf si elle a fini en `ECHEC`, `TIMEOUT` ou `ARRETE`, auquel cas il revient. Le panneau rouvert garde alors la trace de l'envoi raté : une ligne discrète « Envoi précédent le … : voir la suite (Échec). » par envoi, la plus récente d'abord (trois au plus), avec le lien vers la suite et son statut quand le détail le connaît.

Une consigne générée de plus de 64 Ko (la borne de « Continuer ») est refusée dès l'enregistrement du brouillon : le panneau affiche « Envoi coupé » avec la raison, et l'envoi revient quand je raccourcis les réponses, les commentaires ou la note.

Une question qui a déjà reçu ma réponse plus haut dans la chaîne de suites arrive préremplie, avec la mention de son origine (« Déjà répondu dans … »). Deux exceptions : une question que j'avais remise à plus tard (ou laissée ouverte, qui part « plus tard ») revient ouverte, recommandation présélectionnée, comptée dans « Envoyer (N ouvertes) » et prise par « Tout accepter » ; une réponse qui ne colle plus à la question reposée (option disparue, type changé, recommandation retirée) revient ouverte elle aussi. Le commentaire, lui, est gardé.

« Classer sans répondre » sort le run de la boîte CR sans envoyer de réponse : quand la session ne peut plus reprendre (session expirée, dossier changé, run lancé sur l'autre poste) ou quand je choisis de ne pas répondre. Le bouton est dans la barre du panneau, et aussi en lecture seule quand l'envoi est impossible. Le run classé sort de la boîte une fois lu, et le panneau affiche « Classé sans réponse le … · Annuler ». Tant que le classement tient, l'envoi est refusé ; « Annuler » le retire et remet le run dans la boîte ; la saisie rouverte repart du brouillon enregistré, réponses tapées avant le classement comprises. Le classement est écrit dans `runs/<id>/marks.json`, comme le refus d'un `A_VALIDER`.

Le lien « Source » d'une question ouvre le fichier cité dans l'application par défaut de Windows, à trois conditions : il existe, il est dans un dossier de l'action, et son extension est `.md`, `.txt`, `.json`, `.yaml`, `.yml`, `.csv`, `.html` ou `.pdf`. Un nom de fichier qui contient `#` ne s'ouvre pas. Un `.html` s'ouvre dans le navigateur.

Pour une relance libre, sans question (une précision, une demande en plus), « Continuer » reste là : voir la section suivante.

### Envoyer les questions à une autre action

Quand les questions d'un agent portent sur un autre livrable que le sien (la spec d'un ticket, par exemple), je les envoie à l'action qui peut y répondre. Sur le compte rendu du run qui pose les questions, le bouton « Envoyer à… » vient après « Rejouer », « Continuer » et « Autoriser et continuer ». Il ouvre un panneau sur place, comme la consigne de « Continuer ». Le run qui envoie reste l'origine ; le run qui reçoit s'appelle la cible.

**Quand le bouton apparaît.** Il apparaît quand le run porte au moins une question exploitable. Quand aucune action ne peut recevoir les questions, il reste visible mais grisé, avec sa raison écrite. Un run sans question exploitable ne le montre jamais.

**Ce qui part.** Le panneau compte les questions, les brouillons et le sujet hérité, puis liste les questions repliées avec mes réponses. Il n'affiche pas le texte qui partira : je le lis ensuite dans la fiche de la cible. J'envoie toutes les questions encore ouvertes, sans en choisir, avec leurs réponses, leurs commentaires et la note du brouillon. Une question déjà traitée par un envoi validé ne repart pas. La cible reprend le sujet du run d'origine ; le panneau ne me demande aucun sujet. Le texte fait 64 Ko au plus. Au-delà, l'envoi est refusé et le dit.

**Le verrou.** Tant que l'envoi est en cours ou attend ma validation, « Envoyer à… » et l'écran de réponse du run d'origine sont grisés, avec un lien vers la cible. « Continuer » reste libre. Le verrou tombe quand je valide la révision, quand je la classe, ou quand la cible finit en `ECHEC`, `TIMEOUT` ou `ARRETE` : l'envoi se rouvre alors.

**Valider ou classer la révision, sur la cible.** La cible affiche « Valider la révision » et « Classer », puis « Annuler » dès que l'un des deux est posé. « Valider la révision » ferme les questions que la cible déclare traitées, pour toute sa chaîne. Il n'est possible que si la chaîne est finie sans échec et si l'envoi est le dernier de son origine. « Classer » refuse la révision et rouvre l'envoi, sans rien fermer ; il attend qu'aucun run de la chaîne ne tourne. « Annuler » retire ma décision. Les boutons sont sur chaque run de la chaîne, mais ils agissent toujours sur sa racine. Une cible finie sans décision reste dans la boîte CR jusqu'à l'un des deux boutons. « Rejouer » est grisé sur une cible, avec sa raison ; « Continuer » reste permis.

**Ce qui revient sur le run d'origine.** Après validation, les questions traitées vont dans le repli « Questions traitées », avec le résumé de la cible et « Voir la révision ». Les autres redeviennent répondables, avec le repère « envoyée à <run>, non traitée ». Mon brouillon est gardé. Si le run d'origine est `A_REPONDRE` et qu'il reste des questions, il revient dans la boîte CR. Après un classement, les questions restent ouvertes, et « Envoyer à… » repart.

**La limite.** Une réponse envoyée depuis l'écran de réponse et un « Envoyer à… » lancés au même moment peuvent partir tous les deux. La cible et la suite font alors le même travail deux fois. Aucun fichier n'est abîmé. Un brouillon modifié après l'envoi n'est pas renvoyé : il part au prochain envoi.

## Voir la qualité de mes agents

L'écran **Qualité** (`/qualite`) dit, action par action, ce que je prends tel quel, ce que je retouche, ce que je rejette, et si ça s'améliore. Je l'ouvre :

- par le bouton **Qualité** au bout de la barre de filtres d'Actions (l'onglet Actions reste allumé) ;
- par le lien **Toute la qualité** du bloc Qualité de la fiche d'une action : l'écran s'ouvre sur cette action, dépliée ;
- par la palette (`Ctrl+K`, « qualité ») ; « qualité » suivi d'un mot du nom ou du fournisseur d'une action propose « Qualité · <action> », qui ouvre l'écran sur elle ;
- par l'adresse : `/qualite?action=<id>` déplie l'action.

**Ce qui est mesuré.** Un geste de ma part sur le travail d'un agent. Trois verdicts :

- **Tel quel** : toutes les propositions accordables autorisées sans précision, révision acceptée, réponses toutes sur la recommandation de l'agent, recette faite.
- **Retouché** : autorisation partielle ou avec une précision, réponse qui s'écarte de la recommandation.
- **Rejeté** : « Tout refuser », avec ou sans motif, ou « Classer » une révision (un classement de révision vaut un rejet sans motif).

Ne comptent pas : « Classer » un CR à répondre sans répondre, un run OK ou PARTIEL que je n'ai fait que lire (la lecture automatique ne vaut pas validation), une recette classée sans être faite. Le serveur note le verdict dans le `marks.json` du run décidé, juste après le geste, sans rien changer à ce que le geste fait ; « Annuler » un refus, une validation de révision ou une recette faite retire la mesure (une autorisation ne s'annule pas). L'historique commence au jour du déploiement.

**Les jauges du jour et de la semaine.** Quatre instruments en tête : **Runs OK** (part des runs du jour qui finissent OK ; à valider et à répondre comptent OK, arrêté se compte à part), **Coût**, **Temps machine** (somme des durées des runs) et **Temps de décision** (médiane du temps entre la fin d'un run et ma décision). Chacun donne le chiffre d'aujourd'hui en gros, la semaine à côté (du lundi au dimanche), la tendance, et sept barres, une par jour : aujourd'hui en sarcelle, un jour sans valeur en trait plat, et pour Runs OK le pied rouge qui dit la part des pannes. Survoler une barre donne le jour et sa valeur ; un lecteur d'écran lit les sept valeurs.

**La tendance.** Les 7 derniers jours (aujourd'hui compris) sont comparés à « d'habitude », la moyenne des 4 semaines d'avant (jours 8 à 35). Un mot porte le verdict :

- **mieux** (vert) et **moins bien** (ocre : le rouge reste aux pannes) ; un rejet, un coût ou un temps de décision en hausse est « moins bien » ;
- **comme d'habitude** : moins de 10 % d'écart relatif ;
- **pas assez de recul** : moins de 5 décisions sur 7 jours, ou moins de 2 semaines d'historique ; ni flèche ni couleur. Les premières semaines suivant le déploiement le disent presque partout ;
- **plus** ou **moins** pour le temps machine, sans couleur : ni bien ni mal.

La flèche dit seulement le sens de la valeur (elle monte, elle baisse), jamais le verdict. Sous le mot : l'écart chiffré, puis « 7 j : x ; d'habitude : y ». Il n'y a pas de trait « d'habitude » sur les barres.

**Le tableau par action.** Au-dessous, une ligne par action, sur la période que je choisis (**1 j**, **7 j**, **30 j** ; 30 j au départ). Un clic sur un en-tête de colonne trie, un second inverse ; l'ordre de départ est le nombre de décisions, décroissant, les actions sans décision en bas (« Pas encore de décision : n runs sur 30 jours », jamais 0 %). Les colonnes :

- **Décisions** : le nombre sur le nombre de runs, et une barre tel quel, retouché, rejeté ;
- **Tel quel**, **Retouché**, **Rejeté** : taux et nombre. La tendance de « tel quel » et de « rejeté » est toujours calculée sur 7 jours, quelle que soit la période du tableau ;
- **Motifs de rejet** : les motifs comptés (sous 1 400 px, ils passent dans le dépli) ;
- **D'affilée** : le nombre de « tel quel » de suite jusqu'à la dernière décision, sur toute l'histoire, quelle que soit la période, en cinq cases. À 5, une action au niveau « Après 5 » affiche le bouton **Passer en automatique** ; au niveau automatique, la cellule porte le badge **Auto** (et le nombre de gestes automatiques de la période), ou **Suspendue**. Rien ne passe en automatique sans mon clic (voir [Passer une action en automatique](#passer-une-action-en-automatique)).

Le chevron au bout de la ligne la déplie : les six comptes de motifs (les cinq puces et « sans motif ») et les derniers motifs et précisions, datés, avec le texte que j'ai écrit et un lien vers le run. Sous 1 100 px, chaque action devient une carte, sans tri possible : l'ordre reste celui du dernier tri choisi en bureau (par défaut, le plus de décisions d'abord). Au pied du tableau, **Comment on compte** (replié) redonne ces définitions, avec celle de la tendance.

**Le bloc de la fiche d'une action.** Sous la fiche du panneau Lancement, avant « Paramètres » : « Qualité · 30 jours », avec le nombre de décisions sur les runs, la barre, les trois taux (et la tendance de tel quel et de rejet), les motifs de rejet, « D'affilée » et le dernier motif avec son texte. Une action sans décision dit « Pas encore de décision » et le nombre de runs ; si son dernier run attend ma décision, elle le dit. « Toute la qualité » ouvre l'écran sur cette action. Le bloc a son squelette au premier chargement ; si la lecture échoue, il disparaît sans bruit (l'écran Qualité, lui, affiche l'erreur).

**Au fil de la journée.** L'écran se relit tout seul toutes les minutes tant que l'onglet est visible, sans repasser en squelette ; le changement de période garde la vue précédente le temps de la réponse. Les trois verdicts ont chacun leur forme (coche, demi-disque, croix), pas seulement leur couleur.

### Le motif d'un refus

Quand je refuse les propositions d'un agent (page d'un run ou file « Décider »), un premier clic sur « Tout refuser » arme le refus et ouvre, sous les propositions :

- cinq puces, une seule active à la fois (un second clic la retire) : **Inexact**, **Incomplet**, **Mauvaise cible**, **Déjà fait**, **Pas maintenant** ;
- une **Précision**, texte libre de 2 000 caractères au plus : « ce qu'il fallait faire autrement ».

Les deux sont facultatifs : refuser sans motif reste possible. Le bouton devient « Confirmer le refus » ; un second clic envoie. Le motif et le texte sont gardés avec la mesure, comptés par action dans l'écran Qualité et cités dans le dépli. Dans la file « Décider », un refus **en lot** ne propose pas de motif : il compte « sans motif ». Le texte de la précision d'une autorisation partielle ou de la note d'une réponse est aussi gardé, comme précision du « retouché ».

Le motif et la précision d'un refus ne partent vers aucun agent ni fournisseur par la ligne de commande : ils restent dans `marks.json`, servent à la mesure, et une action qui déclare `corrections` les lit dans un fichier au run suivant (ADR-0046).

### Passer une action en automatique

Une action fiable peut cesser de me demander à chaque run (ADR-0047). Trois niveaux, réglés dans le bloc **Autonomie** de la fiche d'une action (panneau Lancement, sous « Qualité · 30 jours ») :

- **Demander** : rien d'automatique, et aucune proposition de promotion ;
- **Après 5** (niveau de toute action au départ) : rien d'automatique ; à 5 décisions d'affilée prises tel quel, la fiche et l'écran Qualité proposent **Passer en automatique** ;
- **Automatique** : iZy OS décide à ma place, dans les limites ci-dessous. Je peux le choisir avant 5 d'affilée : le dialogue le dit.

**Ce que fait l'automatique**, à la fin d'un run de l'action :

- un run **À répondre** reçoit ses réponses tout seul : la recommandation de l'agent pour chaque question qui en a une, « plus tard » pour une question non bloquante sans recommandation. Une question bloquante sans recommandation me le laisse : rien ne part ;
- un run **À valider** n'est autorisé tout seul que si **chaque** outil proposé a mon accord (plus bas). Sinon, il reste dans « À décider », comme avant ;
- une révision à valider et une recette restent toujours à moi.

La suite part aussitôt, comme si j'avais cliqué. Sa page dit **Décidé par iZy OS** ; le run d'origine dit **Suite automatique** ; le toast de fin dit « Décidé par iZy OS : réponses envoyées à ta place ». Le run d'origine ne se répond plus à la main tant que la suite n'a pas échoué. Si un run de `runs/` est illisible au moment du geste (fichier tenu par OneDrive, par exemple), rien ne part et la page du run le dit : « Pas de geste automatique ». Un geste automatique ne compte pas dans la mesure : il ne fait pas monter « D'affilée ». Mes gestes sur les runs suivants, eux, comptent.

**Écritures externes.** Un outil proposable (création ou modification dans Jira, Notion…) écrit hors du poste. Il ne part jamais tout seul sans mon accord, donné outil par outil, action par action : **Accorder…** à côté de l'outil, puis **J'accorde** dans le dialogue qui dit ce que fait l'outil. L'accord ne joue que si l'action est en automatique et que l'outil est encore proposable dans le manifeste ; l'autorisation est alors complète (toutes les propositions), jamais partielle. **Retirer** reprend l'accord. L'accord porte sur l'outil, pas sur la cible : la suite liste ce qu'elle a fait.

**Suspension.** Deux décisions d'affilée retouchées ou rejetées sur cette action, après son passage en automatique, la suspendent : badge **Suspendue**, la fiche dit lesquelles. Rien ne part plus seul ; la proposition de reprise revient à 5 tel quel d'affilée, ou je reclique « Automatique ».

**Garde-fous.** Au plus deux gestes automatiques par chaîne de runs (pas de boucle réponse, question, réponse). Le bandeau **Autonomie** de l'accueil et de « À décider » compte les actions en automatique et les gestes du jour, et porte **Pause autonome** : en pause, plus aucun geste automatique, tout revient dans « À décider ». Un geste fait ne s'annule pas : « Arrêter » coupe une suite en cours, « Demander » ou la pause coupent les suivantes.

**Départs de déclencheur.** Un déclencheur (la sonde Jira de demain, un rituel préparé depuis l'agenda) lance un run par `agenticos run <action> --declencheur <source> --evenement <clé>` : `source` est son nom (`sonde-jira`, minuscules, chiffres et tirets, 40 signes au plus), `clé` identifie l'événement (`jira:IDT-123:recette`, 120 signes au plus). Les deux vont ensemble, et vont avec les paramètres habituels de l'action ; ni l'une ni l'autre n'est transmise à l'agent, elles ne vivent que dans le `meta.json` du run (`declencheur`). Avant de créer le run, le CLI vérifie, dans cet ordre : la pause (et un `autonomie.json` lisible), puis la clé, puis le plafond du jour, puis la lecture complète de `runs/`. Un refus écrit « Départ automatique refusé : … », ne crée aucun run et ne consomme rien.

- **Une clé ne part qu'une fois par action.** Même action et même clé dans les 90 derniers jours, quel que soit le résultat du premier run, échec compris : code 4, pas de relance en boucle. La même clé sur une autre action part. Pour relancer, je clique Rejouer, à la main.
- **Plafond du jour.** `autoRunsPerDay` (`config.yaml`, de 0 à 100, 10 par défaut, 0 coupe tout ; une valeur invalide vaut 0) borne les runs de déclencheur de la journée locale, toutes actions : au-delà, code 5 jusqu'à minuit. Le dixième run lance un toast « Plafond atteint ».
- **Le détail d'un run de déclencheur** dit, dans sa fiche : « Lancé par <source> · événement <clé> ». Rejouer et Continuer ne recopient pas le déclencheur : la relance est un run ordinaire.
- **La pause les coupe aussi.** Un run manuel, Rejouer ou planifié (Planificateur) ne compte jamais dans le plafond et n'est jamais bloqué : ce sont mes décisions.

**La pastille Auto de la barre haute.** Sur tous les écrans, à gauche d'iZy : « Auto 3/10 » (départs de déclencheur du jour sur le plafond ; le mot disparaît quand la barre haute se resserre) en marche, **Pause autonome** sur fond ardoise en pause, **Plafond atteint** en ocre quand le plafond du jour est pris, **Illisible** si `autonomie.json` est illisible (rien d'automatique ne part, le bouton est inactif). Sous 880 px, la pastille ne garde que son glyphe et sa couleur, pour que la barre ne déborde pas ; l'infobulle et le nom lu par un lecteur d'écran gardent le libellé. Un clic bascule la pause, comme sur le bandeau ; l'infobulle dit l'état et ce que fera le clic.

**Dans l'historique.** Une puce **auto** marque chaque run parti sans clic : suite d'un geste automatique (« Décidé par iZy OS ») ou run d'un déclencheur (« Lancé par sonde-jira », la source, jamais la clé). Le bouton **Auto** de la barre d'outils (et **Auto seulement** dans le panneau sous 820 px) ne garde que ces runs ; l'adresse porte `auto=1`.

**En ligne de commande.** Le réglage vit dans `state/autonomie.json`, écrit par la seule commande `agenticos autonomie` (le serveur la lance pour moi) :

```powershell
node src/cli.ts autonomie product-spec --niveau automatique
node src/cli.ts autonomie product-spec --accorder mcp__<serveur>__createJiraIssue
node src/cli.ts autonomie product-spec --retirer mcp__<serveur>__createJiraIssue
node src/cli.ts autonomie --pause on
```

Un fichier illisible coupe tout l'automatique (échec fermé) et s'affiche dans la santé du serveur ; la commande refuse alors d'écrire par-dessus. Une entrée mal formée (une action seule) est ignorée, l'action retombe à « Après 5 », la santé l'avertit, et la commande refuse d'écrire tant que l'entrée n'est pas corrigée : la réécriture l'effacerait.

### La sonde d'événements

La sonde Jira regarde Jira à ma place et lance les runs que je lancerais moi-même (ADR-0052, issue #46). C'est une action `claude` ordinaire, en lecture seule : elle relève ce qui mérite un run et rend la liste en fin de compte rendu. Ce n'est pas elle qui lance : iZy OS lit sa liste et lance, un événement après l'autre, par le départ de déclencheur (« Départs de déclencheur », plus haut). La sonde n'a aucun droit d'écriture ni de commande.

**Ce qu'elle relève.**

- Un ticket IDT entré en recette (statut « Prêt pour démo PO/UX », ou « A tester QA » avec une fixVersion non livrée) lance `product-recette` sur ce ticket. Tout le stock est vu à chaque tour, pas seulement les entrées récentes : après des vacances, les départs suivent au rythme du plafond.
- Une Question PO lance `product-reponse`, une fois par question (un rapport de QA peut en porter plusieurs).
- Un nouveau ticket IDT ne lance rien pour l'instant.

**Planification.** Je la pose depuis la fiche de l'action sonde (« Planifier une action ») : toutes les 2 heures, de 09:00 à 17:00, en jours ouvrés (fréquence « Toutes les N heures », jours ouvrés). En ligne de commande : `agenticos schedule set <sonde> --modele toutes-les-n-heures --heures 2 --debut 09:00 --fin 17:00 --jours ouvres`. Elle tourne en Haiku, avec les outils Jira en lecture seule.

**Aucun état à garder.** À chaque tour, la sonde rapporte tout ce qui correspond. Les clés du départ de déclencheur écartent ce qui est déjà parti (une clé ne part qu'une fois par action en 90 jours) : un événement déjà lancé revient « doublon », sans nouveau run. Un départ refusé au plafond du jour ne consomme pas sa clé : le tour suivant le repropose.

**Les garde-fous sont ceux d'ADR-0050.** Pause autonome, plafond du jour (`autoRunsPerDay`), clé déjà vue, lecture de `runs/` complète. Au premier refus de pause ou de plafond (code 5), à la première file occupée (code 1) ou au premier délai de 60 secondes, le reste du tour s'arrête : les événements suivants sont notés « refusé », sans lancement. Un tour lance au plus 20 départs : les événements valides au-delà sont « refusé » (« plafond du tour ») et reviennent au tour suivant. Un doublon (clé déjà traitée) ne crée aucun run et ne compte pas dans ces 20 : 25 événements dont 10 doublons lancent 15 runs, sans refus. Un événement invalide est écarté seul. La table que le run de la sonde a emportée est recoupée avec celle du registre au moment du départ : si elle a changé entre-temps (ou si la sonde a été retirée du registre), rien ne part et chaque événement est « erreur » (« table de la sonde différente du registre »).

**La page « Déclenchements ».** Sur la page du run de la sonde, sous le compte rendu, un panneau dit ce qui a été fait de chaque événement. Une ligne de bilan : « 2 lancés, 1 doublon, 1 refusé (plafond atteint…), 1 invalide ». Puis un tableau :

| Colonne | Contenu |
|---|---|
| Événement | Le type, tel que la table `declenche` le nomme (`recette`, `question-po`) |
| Clé | `<type>:<ref>`, en clair : c'est le seul endroit où elle s'affiche (jamais transmise à l'agent déclenché) ; « — » quand elle n'a pas pu se composer |
| Issue | **Lancé** (run créé), **Doublon** (clé déjà consommée), **Refusé** (pause, plafond du jour ou du tour, tour arrêté ; la clé n'est pas consommée), **Erreur** (dont une table différente du registre), **Invalide** (entrée écartée) : chacune avec son pictogramme de statut |
| Run | Lien vers le run créé, ou vers celui qui avait déjà la clé, avec sa pastille de statut quand le run est récent ; sinon son identifiant. La raison s'écrit dessous. Les pastilles se mettent à jour quand un run finit, pas à chaque ligne de progression |

Sous 820 px, chaque ligne devient une carte. Le panneau n'apparaît que si la sonde a lancé ou écarté quelque chose : un tour qui ne trouve rien n'écrit rien dans le `meta.json`.

**Ce que je reçois ensuite.** `product-recette` finit en recette (groupe « Recettes » de « À décider »). `product-reponse` déclare `fournit: brouillon` : son run entre dans le groupe « Brouillons » jusqu'à ce que je dise « Relu » ou « Classer ». Les deux portent la marque « sonde-jira » dans l'historique et dans la file.

**Déclarer une sonde.** Voir « Déclarer une action » : la clé `declenche` (la table type d'événement vers action) et, côté agent, le bloc `evenements`.

### La sonde d'agenda : les rituels préparés d'avance

La sonde d'agenda lit mon agenda Outlook et fait préparer le support de mes rituels avant la réunion (ADR-0054, issue #47). C'est une action sonde d'AgentPO, en Haiku, avec la seule recherche dans l'agenda, en lecture : elle ne lit ni le corps des invitations ni leurs pièces jointes, et n'envoie rien.

- **Ce qu'elle relève.** Les réunions du jour pas encore commencées et celles du prochain jour ouvré dont le titre est celui d'un rituel retenu : suivi QA de release, sprint review, sprint planning (une ligne par équipe, OT et RAS). Pas le daily ; pas les réunions annulées ni celles que j'ai refusées. Les points avec les parties prenantes viendront plus tard.
- **La clé.** Un événement par rituel et par jour : `suivi-qa:2026-12-08`. Une réunion déplacée dans la journée ne relance rien ; déplacée à un autre jour, une nouvelle préparation part pour ce jour, et l'ancien brouillon reste dans la file, à classer.
- **Ce que je reçois.** Le run de préparation du rituel, en Sonnet, finit dans « Brouillons » avec son échéance (« pour demain »), en général la veille de la réunion. Quand j'organise la réunion, il rend aussi un support `.pptx` sur le gabarit du release pick. Le sprint planning garde ses deux temps : le premier run me demande si la sélection est bonne (groupe « Questions »), la suite produit le support.
- **Planification.** Depuis la fiche de la sonde : toutes les 3 heures de 08:00 à 17:00, jours ouvrés (`agenticos schedule set sonde-agenda --modele toutes-les-n-heures --heures 3 --debut 08:00 --fin 17:00 --jours ouvres`). Une réunion calée tard la veille est rattrapée au tour de 17:00.
- **Garde-fous.** Ceux de la sonde Jira : pause autonome, plafond du jour, clé déjà vue. Une action visée par une sonde ne peut pas proposer d'écriture (pas de `proposable_tools`) : rien d'automatique n'écrit dans Notion, Jira ni Outlook. La sonde elle-même ne peut ni lancer de commande, ni écrire un fichier, ni aller sur le Web, ni lancer de sous-agent, même si les réglages du poste autorisent des commandes : iZy OS les lui interdit au lancement, sauf ce qu'elle déclare.

**Ce qu'il faut savoir avant de la mettre en route.** La sonde lit des textes Jira que d'autres ont écrits : une injection dans l'un d'eux peut lui faire annoncer des événements qui n'existent pas encore, dont les clés sont alors consommées pour 90 jours (le vrai événement, plus tard, sort « doublon »). Les actions qu'elle déclenche lisent le même texte : une action cible d'une table `declenche` ne doit porter aucun outil d'écriture externe. L'OS ne connaît pas les outils d'un fournisseur, c'est à lui de le tenir ; je relis les `allowedTools` des cibles avant la première planification.

## Rejouer et Continuer

Deux façons de relancer depuis le détail d'un run (ADR-0012).

Rejouer relance l'action avec les mêmes valeurs de paramètres et le même modèle choisi au lancement (s'il y en a eu un), en lisant le registre tel qu'il est aujourd'hui. Si le manifeste a changé depuis, la consigne peut donc être différente. Le nouveau run porte la puce « relance ». Rattaché à un sujet, il reprend aussi les pièces jointes choisies pour le run d'origine (voir « Lancer une action »).

Continuer envoie une nouvelle consigne dans la même session Claude. On tape la consigne dans « Consigne de la suite » (`Ctrl+Entrée` envoie, `Échap` ferme) puis « Lancer la suite ». La suite garde le dossier de travail du run d'origine, mais prend les outils et les dossiers en plus du manifeste tel qu'il est au moment où elle part (ADR-0022). Un droit oublié se corrige donc dans le manifeste, puis « Continuer » le donne à la suite sans perdre la session ; un droit retiré est perdu. En ligne de commande, la consigne vient de `--prompt-file` ou de l'entrée standard (64 Ko au plus).

Le bouton « Continuer » est grisé, avec sa raison, quand :

- le run n'est pas fini, ou n'est pas un run `claude` ;
- il n'a pas de session, ou vient d'un autre PC ;
- son dossier de travail a disparu ou changé, ou son action a été retirée ;
- la session Claude n'existe plus (elle expire au bout de 30 jours).

Dans tous ces cas, Rejouer reste possible. Une seule suite à la fois par run d'origine. Un run qui a une suite sort de « À relire ». Le coût affiché pour une suite est le coût rapporté moins celui du parent.

Une suite reprend les pièces jointes choisies pour le run d'origine, comme son sujet. Elle ne prend que les dossiers en plus écrits en dur dans le manifeste, jamais un dossier `{{param}}`. Continuer un `specs-reader-dossier` repart donc sans l'accès direct au dossier choisi au lancement (le CLI l'annonce).

## Retrouver un compte rendu

Dans l'historique, le champ de recherche cherche dans le libellé, l'id d'action, la cause et le corps du CR, sans accents ni casse. Les filtres (tuiles de statut, fournisseur, période, non lus, action) se combinent avec le texte, et tout est dans l'URL ; sous 820 px, ils se rangent derrière le bouton « Filtres (n) » et leurs puces restent visibles. Le Relevé de l'Historique montre l'activité jour par jour (semaine par semaine, datée de son lundi, sous 900 px) et mène à un jour d'un clic. Quand j'ouvre un run puis reviens en arrière, l'Historique rend la page à la position où je l'avais laissée. Depuis n'importe quel écran, la palette (`Ctrl+K`) retrouve un CR par quelques lettres.

Les exécutions des routines d'AgentPO d'avant le 24 novembre 2026, lancées par l'ancien lanceur, n'apparaissent plus depuis le 30 novembre (ADR-0043) : leurs comptes rendus restent dans `AgentPO\journal\routines\`.

Pour savoir ce qui a été fait des runs, par exemple pour un taux d'acceptation, `agenticos marks` sort en JSON une ligne par run : statut, coût, minutes gagnées déclarées, lu ou non, refusé ou autorisé, rejoué, continué, et la mesure de qualité (champ `qualite` : tel quel, retouché ou rejeté, geste, motif et texte, ou `null`). `--since 2026-11-01` et `--provider AgentPO` filtrent ; `GET /api/marks?since=…&provider=…` rend les mêmes lignes.

Un run tombé sur la limite d'usage de Claude finit en échec, avec pour cause « quota Claude atteint » et l'heure de remise à zéro quand Claude la donne. Rien n'est reprogrammé : « Rejouer » après cette heure.

## Suivre un sujet

Un **sujet** est un travail que je suis dans la durée : une évolution, une demande, un bogue. Il rassemble ses liens (Notion, Jira, documents) et tous les runs qui lui servent. Quand je reviens sur un sujet après une semaine, je n'ai plus à fouiller l'historique : la page du sujet dit où j'en étais et quelle étape vient ensuite.

Un sujet suit un **parcours**, l'enchaînement d'étapes que déclare le fournisseur (pour AgentPO : discovery, spec, testabilité, refinement, ready, recette, release, livré, post-mortem). Une étape qui porte une action se lance depuis le sujet. Une étape sans action est un **jalon** : un point de passage que je franchis moi-même (Ready, Livré).

### Créer un sujet

Depuis le dashboard : le bouton **« Nouveau sujet »** en tête de `/sujets` (ou « Créer un sujet » sur l'écran vide), ou `Ctrl+K` puis « Créer un sujet ». Un dialogue s'ouvre :

- **Titre** (obligatoire, 120 caractères au plus). L'identifiant du sujet s'affiche dessous, en aperçu : il se déduit du titre, ne se modifie pas et ne change plus ensuite. Si cet identifiant est déjà pris, le serveur ajoute `-2`, puis `-3`, jusqu'à `-9`.
- **Parcours** : choisi d'office quand le registre n'en compte qu'un, à choisir sinon.
- **Clés Jira** (facultatif, 20 au plus) : coller ou taper une ou plusieurs clés ; la première est la principale.
- **Documents** (facultatif, 50 au plus) : un titre et une adresse http ou https.

Il n'y a pas de champ Notion : un sujet créé ici est **local**. Son lien Notion viendra du rattachement (voir plus bas). Une fois créé, le dashboard ouvre la page du sujet. Échap, « Annuler » ou un clic à côté ferme le dialogue ; si j'ai déjà saisi quelque chose, un clic à côté ne le ferme pas. Si le serveur refuse (parcours disparu du registre, saisie refusée), le dialogue le dit et garde mes saisies.

En ligne de commande, la même création reste possible :

```powershell
agenticos sujet new --titre "Facturation électronique, lot 2" --parcours produit --jira IDT-1234 --jira IDT-1240
```

`--titre` (une ligne, 120 caractères au plus) et `--parcours` (l'id d'un parcours du registre) sont obligatoires. `--notion` donne l'adresse de l'item Notion, `--jira` se répète ou se sépare par des virgules ; la première clé est la clé principale. `--document` se répète aussi (50 au plus) : `<URL>` seule, ou `<titre>|<URL>` (le titre est tout ce qui précède le dernier `|`), en http ou https, sans identifiants. L'identifiant du sujet se déduit du titre (`facturation-electronique-lot-2`) ; `--id` en impose un autre. Il ne change plus ensuite : c'est le nom du dossier.

La commande refuse, sans rien écrire (code 2), un parcours inconnu (elle liste les parcours connus), un identifiant déjà pris ou invalide, une adresse ou une clé Jira mal formée. Elle affiche l'identifiant et le chemin du fichier.

Pour poser le lien Notion plus tard, sans ouvrir le fichier :

```powershell
agenticos sujet lier --notion "https://www.notion.so/Mon-item-0123456789abcdef0123456789abcdef" facturation-electronique-lot-2
```

`sujet lier` ne change que la ligne `notion` de `sujet.yaml` (commentaires et ordre des clés gardés), sur un sujet actif, une seule fois : il refuse un lien déjà posé, une adresse qui n'est pas en https sur `notion.so`, `www.notion.so` ou `*.notion.site`, ou un fichier qui a changé entre la lecture et l'écriture. Il affiche `Sujet <id> lié` (code 0) ; un refus dit pourquoi (« Rattachement impossible : … », code 2). C'est la commande que lance le bouton « Rattacher à ».

`agenticos sujet list` liste les sujets, actifs d'abord, et signale sur la sortie d'erreur les fichiers illisibles ; `--json` donne la même chose pour un script.

### Compléter à la main : `sujet.yaml`

Le sujet est le fichier `sujets\<id>\sujet.yaml`. Je le modifie dans un éditeur ; iZy OS ne l'écrit jamais.

```yaml
# Sujet iZy OS (ADR-0029). Modifiable à la main ; l'identifiant est le nom du dossier.
titre: Facturation électronique, lot 2
parcours: produit
notion: https://www.notion.so/isybuy/Facturation-lot-2-0123456789abcdef
jira: [IDT-1234, IDT-1240]
documents:
  - { titre: Cadrage, url: https://www.notion.so/isybuy/Cadrage-abcdef }
statut: actif
createdAt: 2026-11-24T10:12:00.000Z
```

- `statut` vaut `actif` ou `clos`. Un sujet clos n'accepte plus de nouveau rattachement explicite, mais ses runs restent visibles et on peut encore continuer un travail qui lui est lié. Il refuse le marquage des étapes.
- `notion` reste vide (`''`) pour un sujet sans page Notion. Les adresses commencent par `http://` ou `https://`.
- Un fichier est **illisible** quand `titre`, `parcours` ou `statut` est faux : le sujet apparaît alors dans la liste avec la raison, sans page. Une clé Jira, un document ou une adresse faux sont simplement ignorés, avec un avertissement ; le sujet reste utilisable. Une clé inconnue est ignorée aussi.
- Le fichier doit être enregistré en UTF-8 (un fichier UTF-16 est refusé, avec ce message) et peser moins de 64 Ko.

### Rattacher un run à un sujet

Trois façons, que la page du sujet et le CR distinguent toujours :

- **À la main au lancement.** Le formulaire de lancement propose un champ « Sujet », facultatif : un menu des sujets actifs, groupés par parcours. Quand aucun sujet n'est actif, le champ est absent du formulaire. En ligne de commande : `agenticos run product-spec --besoin "…" --sujet facturation-electronique-lot-2`. Un sujet introuvable, illisible ou clos refuse le lancement (code 2), aucun run n'est créé. Le lien s'écrit une fois dans `meta.json`.
- **Par héritage.** « Rejouer » et « Continuer » reprennent le sujet du run d'origine, y compris un sujet clos. Si le sujet a disparu entre-temps, le run part sans rattachement, avec un avertissement. Un `--sujet` explicite l'emporte.
- **Par déduction.** Un run lancé sans sujet est rattaché quand l'un de ses paramètres est exactement (casse comprise) la clé Jira d'un seul sujet : `--cle IDT-1234` suffit. Rien n'est écrit : ajouter une clé à `sujet.yaml` rattache aussitôt les runs passés qui la portent. Si deux sujets portent la même clé, aucun rattachement : le CR et la liste signalent l'ambiguïté. Une liste de clés dans un seul paramètre (`IDT-1,IDT-2`) ne déduit rien.

Un run sans sujet se lance, se rejoue et se continue comme avant.

### Le champ « Sujet » au lancement

Choisir un sujet préremplit les paramètres de l'action quand elle est une étape de son parcours : le formulaire dit « Prérempli depuis l'étape … », et je peux corriger chaque valeur avant de lancer. Un paramètre que le manifeste de l'action rattache à la clé Jira (`from_subject: jira`, par exemple la clé ou la campagne) est prérempli aussi, même hors parcours : le formulaire dit « Prérempli depuis la clé Jira du sujet » et la valeur reste modifiable. Un sujet sans ticket ne préremplit rien. Si l'action n'appartient pas au parcours du sujet et n'a pas de tel paramètre, le champ dit que rien n'est prérempli, et le run est rattaché quand même. Rien ne part sans « Lancer » : les valeurs tirées du sujet repassent les mêmes contrôles qu'une saisie. Si le sujet est modifié à la main pendant que le formulaire est ouvert (titre, clé Jira), les valeurs proposées suivent, sauf celles que j'ai corrigées. Si le sujet choisi est clos ou retiré entre-temps, le champ se vide, une note dit « le sujet … n'est plus actif », et le run part sans rattachement.

### La page d'un sujet (`/sujets/<id>`)

- **Le bandeau** : titre, statut, parcours, et les liens en plaques : Notion et clés Jira. Sous les liens, une ligne **Notion** suit le cycle d'un sujet local (voir [Proposer un sujet dans Notion](#proposer-un-sujet-dans-notion)). Les documents du sujet ont leur panneau, sous la frise ([Le panneau Documents](#le-panneau-documents)). Une clé Jira est un lien quand `jiraBrowseUrl` est réglée dans la [configuration](#configuration-par-utilisateur), sinon du texte.
- **« Étape suivante »** : le bloc du haut dit où je reprends. Il nomme le repère (la dernière étape faite, avec sa date) et l'étape principale à lancer. Les rappels de l'étape s'y lisent : « partiel », « propositions à décider », « questions à répondre », « dernier run en échec ».
- **La frise** : le parcours en stations, dans l'ordre de la liste. Chaque station porte un losange d'état et un mot, pas la couleur seule. Les branches (une étape qui en ouvre plusieurs) se dessinent au-dessus du rail ; un retour en arrière est un arc annoté (« retour depuis Refinement »), jamais déroulé. La station choisie ouvre son détail dessous : action, runs, rappel, gestes. Au clavier, les flèches, Début et Fin passent d'une station à l'autre. À l'ouverture, la station choisie est la principale, sinon une étape en cours, sinon le repère, sinon la première. Une station qui porte une action montre l'**infobulle d'action** (Départ, Déroulé, Arrivée, comme sur l'écran Actions) au survol ou quand elle prend le focus au clavier ; un jalon n'en a pas.
- **Les runs hors parcours** : les runs du sujet dont l'action n'est portée par aucune étape. Un run déduit porte la mention « déduit ».
- **Une étape devenue jalon** : si l'action d'une étape n'existe pas dans le registre (fournisseur non inclus), l'étape devient un jalon, marquée d'un sablier, avec la mention « action … introuvable » ; si l'action existe mais est de type `cloud-trigger`, la mention est « action … non lançable depuis iZy OS ». Une ligne d'avertissement en tête du parcours le dit. Le parcours reste utilisable. Une action portée par deux étapes d'un parcours donne ses runs à la première seulement, et le chargement du registre le signale par un avertissement.

Si le parcours n'existe plus dans le registre, la page montre le bandeau et les runs, avec l'avertissement. Un sujet inconnu ou illisible affiche l'erreur et son motif.

### Proposer un sujet dans Notion

Un sujet local passe dans la roadmap Notion sur mon accord, en trois temps. La ligne **Notion**, sous les liens du bandeau, dit où j'en suis ; elle n'existe que si le registre déclare l'action qui sait proposer un item, et pas pour un sujet clos.

1. **Proposer.** Le bouton **« Proposer dans Notion »** de la ligne (ou `Ctrl+K` puis « Proposer dans Notion : <titre> », sur la page du sujet) lance un run en lecture seule. Rien n'est écrit dans Notion pendant ce run. Pendant qu'il tourne, la ligne dit « Proposition en cours » et mène au run (« Suivre le run ») ; un second clic ne relance rien.
2. **Décider.** Le run finit en « À valider » avec l'item à créer. La ligne dit « Proposition à valider » et mène à l'écran [Décider](#décider--tout-ce-qui-attend-mon-geste), l'élément déjà ouvert (« Décider ») : j'y coche et j'utilise « Autoriser et continuer » ([Décider](#décider--les-propositions-dun-agent)). Si je refuse, la ligne dit « Proposition refusée le … » et le bouton « Proposer dans Notion » revient : le sujet reste local, et une nouvelle proposition remplace la décision précédente.
3. **Rattacher.** La suite autorisée crée la page dans Notion. La ligne dit « Item créé dans Notion » :
   - si la suite a créé **une seule** page (adresse lue dans le résultat de l'outil de création du journal du run, à défaut dans le CR, et absente de la to-do), le bouton **« Rattacher à « <titre> » »** la propose (l'adresse s'affiche dessous) : un clic de ma part, jamais fait à ma place ;
   - sinon, un **champ** « Adresse de l'item Notion » : je colle l'adresse (⋯ de la page Notion, puis « Copier le lien ») et je clique « Rattacher ». Une adresse sans http ou https, avec identifiants, ou qui n'est pas une page Notion est refusée, avec la raison.

   Le rattachement écrit la seule ligne `notion` de `sujet.yaml`, une fois. Il refuse si un lien Notion est déjà posé, ou si le fichier a changé pendant l'opération (je l'ai édité à la main, OneDrive l'a remplacé) : la ligne le dit, rien n'est écrit, et je recommence.

**Une suite qui échoue.** Si la suite autorisée finit en échec, la page a peut-être été créée avant. La ligne repasse à « Proposer dans Notion » avec l'avertissement « La suite a échoué : vérifiez dans Notion qu'aucune page n'a été créée avant de reproposer », un lien vers le CR en échec et, si ce CR cite une seule adresse Notion, « Rattacher à ». Je regarde dans Notion avant de reproposer : iZy OS ne vérifie rien lui-même, et reproposer sans regarder peut créer un second item.

**Une fois rattaché.** La ligne s'efface. La plaque **Notion** du bandeau porte le statut Notion de l'item (« En cours », « Now »…), et une légende dit son titre. Titre et statut sont lus dans la dernière lecture de la to-do : lecture seule, jamais Notion en direct. Si l'item n'est plus dans la to-do (statut terminé, autre Owner, lecture ancienne), la plaque dit « statut inconnu » et garde le lien. La to-do reconnaît l'item comme **déjà suivi** : « Suivre » sur sa ligne mène à ce sujet au lieu d'en créer un second.

Erreurs, en clair sous la ligne : « l'état du sujet a changé » (la page est relue), « un run tourne déjà » (avec un lien vers lui), « saisie refusée » (le message du CLI), « trop de lancements en cours » (réessayer), « écriture impossible » (réessayer), « le serveur ne répond pas » (voir le bandeau de santé).

Ce qui reste à la main : changer ou retirer le lien Notion d'un sujet (`sujet.yaml`, le rattachement refuse un lien déjà posé), lier un sujet à un item créé hors iZy OS (`agenticos sujet lier`), archiver l'item dans Notion, mettre à jour le titre local quand celui de Notion change.

### Les cinq états d'une étape

Le serveur calcule l'état de chaque étape ; le dernier run de l'action de l'étape fait foi (les runs du sujet, explicites et déduits ; les ambigus ne comptent pas). Un run de suite plus récent prend la place du précédent : un `OK` après un `A_VALIDER` rend l'étape faite.

| État | Quand | Rappel |
|---|---|---|
| à faire | ni run ni marque | |
| en cours | le dernier run est `EN_COURS`, file comprise | |
| fait | `OK` ; `PARTIEL` ; `A_VALIDER` dont les propositions ne sont pas refusées | « partiel », « propositions à décider » |
| à reprendre | `ECHEC`, `TIMEOUT`, `ARRETE`, `PANNE`, `INCONNU` ; `A_REPONDRE` ; `A_VALIDER` dont les propositions sont refusées ; révision rouverte | « dernier run en échec », « questions à répondre », « propositions refusées », « révision rouverte » |
| sans objet | marque « Sans objet » | |

Un jalon est « à faire » tant qu'il n'est pas marqué. Un `A_REPONDRE` classé reste « à reprendre » : si le travail est clos, je marque l'étape « fait ».

### Le repère et l'étape suivante

- **Le repère** est l'étape « fait » dont l'événement est le plus récent : la fin de son run, ou la date de sa marque. Une étape en cours, à reprendre ou sans objet n'est jamais repère.
- **L'étape suivante** se cherche parmi les successeurs en avant du repère (les étapes qui le citent dans `apres`, plus bas dans la liste). Sans repère, c'est l'entrée du parcours. On parcourt les candidats dans l'ordre de la liste : une étape faite, sans objet, ou une révision sans questions à réviser est traversée (ses propres successeurs deviennent candidats) ; une étape à faire, à reprendre ou en cours est proposée.
- **Principale** : la première étape proposée, en bouton principal. **Secondaires** : les autres, en boutons discrets qui choisissent la station dans la frise. **Retours** : les étapes que le repère rouvre en arrière, avec leur état ; une étape faite s'y relance.
- **Les étapes en cours** sont dites à part, qu'elles soient suivantes ou non, et ne déplacent pas le repère.
- **Fin de chemin.** Sans étape suivante, le bloc dit « Parcours terminé » (toutes les étapes faites ou sans objet) ou « Fin du chemin » (des étapes restent à faire hors du chemin, la frise les montre). Les retours restent proposés.
- **Sujet clos.** La frise reste lisible, états et repère compris, mais en lecture seule : ni principale, ni secondaires, ni retours, ni lancement, ni Rejouer, ni marque. Le bloc dit « Sujet clos ». Pour rouvrir, je repasse `statut` à `actif` dans `sujet.yaml`.

### Lancer, reprendre et marquer depuis la frise

- **Lancement direct.** Le bouton principal d'une étape à action, « Lancer <étape> », demande une confirmation d'une ligne (« Lancer Refinement sur IDT-1234 ? »), puis lance le run sur le sujet, avec les paramètres préremplis depuis lui. Les valeurs repassent les mêmes contrôles qu'une saisie. Si un paramètre requis n'a ni valeur ni défaut, le bouton ouvre le formulaire prérempli à la place. Si le lancement est refusé (paramètres refusés), un lien ouvre le formulaire prérempli ; un doublon renvoie au run en cours.
- **« Lancer… »** ouvre le formulaire de lancement prérempli pour n'importe quelle étape à action ; rien ne part sans « Lancer ».
- **« Rejouer »** relance le dernier run de l'étape, sujet hérité. Il est offert quand ce run est fini et sans paramètre de questions ; un refus est affiché tel quel.
- **« Continuer… »** mène au compte rendu du dernier run, zone Continuer déjà ouverte (`#continuer`). La page du run dit si la suite est possible.
- **« Suivre le run »** remplace ces gestes pour une étape en cours.
- **« Autres gestes »** : une station affiche deux gestes, les autres sont dans ce menu.

### Marquer une étape

Une marque déclare à la main qu'une étape est faite hors d'iZy OS, ou qu'elle ne sert à rien. Toute étape se marque, jalon ou étape à action.

- **« Marquer fait »** donne l'état « fait » ; **« Sans objet »** donne « sans objet » ; **« Annuler la marque »** la retire (l'état revient au run, ou à « à faire »). Une étape en cours ne se marque pas (refus `running`) : la marque cacherait l'issue du run.
- **Marque contre run.** La marque et le dernier run se comparent par leur date de création : le plus récent l'emporte. Un run lancé après la marque dit l'état réel (cycles, travail repris). La marque reste visible, pour pouvoir l'annuler. Marquer à nouveau pose une nouvelle date.
- Un jalon proposé comme étape suivante offre « Marquer fait » et « Sans objet » à la place d'un lancement.
- Les marques s'écrivent dans `sujets\<id>\etapes.json`, par la commande `agenticos sujet marquer` seule ; le serveur n'écrit rien dans `sujets\`. Je ne modifie pas ce fichier à la main. Une marque d'une étape qui sort du parcours est ignorée avec un avertissement, sans être retirée du fichier : elle revient avec l'étape.
- Un sujet clos refuse le marquage.

### L'étape « Révision de la spec »

Cette étape reçoit les questions d'un autre run par « Envoyer à… » (voir [Envoyer les questions à une autre action](#envoyer-les-questions-à-une-autre-action)). La frise ne la lance jamais ; elle traduit l'état de l'envoi : en cours, fait avec le rappel « révision à valider » (cible finie, décision à prendre), fait (validée), à reprendre (rouverte). Le détail renvoie au run qui porte les questions (« Envoyer à… ») et à la cible (« Valider la révision »). Sans envoi ni run d'origine avec questions, l'étape est traversée : rien à réviser. Je peux aussi la marquer.

### Marquer en ligne de commande

```powershell
agenticos sujet marquer [--registry <fichier>] <id> <etape> fait|sans-objet
agenticos sujet marquer --annuler [--registry <fichier>] <id> <etape>
```

La commande refuse, sans rien écrire, dans cet ordre : une forme fautive, un sujet illisible, un sujet clos (`--annuler` compris), un parcours inconnu ou une étape absente du parcours, un `etapes.json` illisible ou d'une autre version, le plafond de 100 marques. Elle écrit sous un verrou, de façon atomique. `--annuler` sur une étape sans marque n'écrit rien.

| Code | Sens |
|---|---|
| 0 | Marque écrite ou déjà absente ; la sortie porte `Marque <id> <etape> fait`, `sans-objet` ou `annulée` |
| 1 | Verrou non obtenu ou écriture impossible |
| 2 | Erreur d'usage, ou précondition non remplie (message « Marquage impossible : … ») |

Lancée à la main pendant un run de l'étape, elle marque quand même ; la marque l'emporte si elle est plus récente que la création du run.

### Le panneau Documents

Sous la frise, le panneau **Documents** liste ce que les runs rattachés au sujet ont produit, et les liens que j'ai déclarés dans `sujet.yaml`. Les fichiers sont rangés par étape, dans l'ordre de la frise ; chaque groupe porte le nom et l'état de son étape. Une étape sans fichier n'apparaît pas : la frise la montre déjà. Viennent ensuite le groupe **Hors parcours** (les fichiers d'un run dont l'action n'est portée par aucune étape du parcours) et, en fin de panneau, les **liens** de `sujet.yaml`, marqués « déclarés dans sujet.yaml ».

Sur chaque fichier, je vois son nom, la mention « run », son dossier relatif à celui de l'action (par exemple `journal\sorties\product-spec\`, ou `.\` à la racine) et le run qui l'a écrit en dernier, avec sa pastille de statut et sa date. Un clic sur la date ouvre ce run. Le chemin complet ne s'affiche jamais.

Un même fichier écrit par plusieurs runs ne prend qu'une ligne, celle de la dernière version. Les autres se replient sous « 3 versions », avec l'avertissement : « Le disque ne garde que la dernière : les versions précédentes ont été écrasées, seul leur run reste lisible. » Je relis donc une ancienne version dans le run qui l'a produite ; je ne peux pas l'ouvrir. Un fichier se reconnaît à son chemin, sans tenir compte des majuscules, comme Windows le fait.

Chaque ligne a deux gestes :

- **Le nom.** Pour un `.md`, `.txt` ou `.json`, il ouvre l'[aperçu](#laperçu-dun-fichier) dans iZy OS. Pour les autres types, il ouvre le fichier dans l'application Windows par défaut.
- **Deux pictogrammes à droite**, chacun avec une infobulle et son nom complet : « Ouvrir dans l'application » (le fichier s'ouvre avec son application) et « Afficher dans l'explorateur » (l'explorateur s'ouvre à son dossier, le fichier sélectionné). Sur tactile, ils font 44 px. Un fichier `.html` produit par un agent ne s'ouvre pas depuis iZy OS (il pourrait charger une ressource distante) : il n'a pas de bouton « Ouvrir », son nom n'est pas cliquable et la sous-ligne dit « pas d'ouverture depuis iZy OS ». « Afficher dans l'explorateur » reste là : je l'ouvre moi-même par un double-clic.

Sous le nom, une sous-ligne donne le type du fichier en mots (« Markdown », « Classeur Excel », « Page HTML »).

Une note au-dessus du panneau confirme le geste : « Ouverture demandée : … » ou « Explorateur demandé : … ». Elle disparaît seule au bout de six secondes ; une erreur reste jusqu'au geste suivant. Rien ne limite les gestes : un clic répété ouvre plusieurs fenêtres.

Quand un fichier ne peut plus s'ouvrir, sa ligne reste, grisée, avec la raison courte écrite à côté du nom et une phrase qui explique ce qui s'est passé. Ses boutons sont retirés : il n'y a rien à tenter. Le lien vers le run reste actif. Les raisons :

- « absent du disque » : le fichier a été supprimé ou déplacé ; son nom est barré ;
- « fichier non retrouvé dans ce run » : le run ne le référence plus ; nom barré ;
- « action retirée du registre » : l'action n'existe plus dans le manifeste ; nom barré ;
- « ce n'est pas un fichier » : le chemin désigne un dossier ; nom barré ;
- « hors des dossiers de l'action » : le dossier de l'action a changé depuis le run, ou le fichier est un lien qui sort de ce dossier ;
- « type de fichier non pris en charge » : l'extension n'est pas dans la liste ci-dessous.

Les types qui s'ouvrent : `.md`, `.txt`, `.json`, `.yaml`, `.yml`, `.csv`, `.html`, `.pdf`, `.docx`, `.xlsx`, `.pptx`, `.png`, `.jpg`, `.jpeg`. Les formats à macros (`.docm`, `.xlsm`, `.pptm`), `.svg`, `.log`, `.htm`, `.hta`, `.lnk`, `.url`, les scripts et les exécutables restent refusés : leur ligne reste visible, grisée.

En bas du panneau, quelques lignes disent ce qui manque à la liste :

- « Documents des 200 runs les plus récents sur N » : au-delà de 200 runs rattachés, les plus anciens ne sont pas lus. Un fichier écrit seulement par l'un d'eux n'apparaît pas ; il reste dans la page de son run.
- « Liste tronquée » : au-delà de 300 fichiers, seuls les plus récents s'affichent.
- « Refinement, Recette : ces actions ne déclarent aucun fichier produit. » : leur manifeste AgentPO ne déclare pas de `outputs`. C'est là que je complète la liste ; iZy OS ne modifie pas les manifestes.
- « N chemins de fichiers produits ignorés » : une entrée invalide du run (chemin relatif, trop long, avec un caractère de contrôle) est écartée. Le message ne cite aucun chemin.

Le panneau ne voit que ce que le run a relevé pendant son exécution : un fichier écrit à la main hors d'un run n'y figure pas. Un fichier OneDrive « en ligne seulement » est téléchargé par l'application qui l'ouvre, et par l'aperçu. Sans fichier produit ni lien, le panneau dit : « Aucun document pour l'instant. »

### Pièces jointes

Le panneau Documents porte aussi mes pièces jointes : des fichiers que j'ajoute moi-même (cahier des charges, export, verbatims) et des liens. Elles forment le groupe **Pièces jointes**, en bas du panneau. Les liens viennent de `sujet.yaml` ; les fichiers sont dans le dossier `sujets\<id>\pj\`.

**Déposer un fichier.** Je glisse le fichier sur la zone en pointillés, en tête du groupe, ou je clique « choisis-le » et je le prends dans la fenêtre. Un fichier fait 25 Mo au plus ; au-delà, le refus arrive avant l'envoi. Les exécutables et les scripts sont refusés (`.exe`, `.bat`, `.ps1`, `.js`, `.vbs`, `.msi`, `.lnk`, `.docm`, `.xlsm`, `.iso`, et quelques autres : la liste complète est dans `src/subjects/attachments.ts`). Le refus s'écrit sous la zone, avec sa raison. Un fichier déposé porte la marque « venu d'Internet », comme un téléchargement : Word, Excel et PowerPoint l'ouvrent en mode protégé. Un nom déjà pris (la casse ne compte pas) reçoit le suffixe `-2`, puis `-3`, jusqu'à `-99` : rien n'est jamais écrasé. Le nom est nettoyé : les caractères interdits par Windows deviennent `-`, un nom réservé (`con`, `nul`, `com1`…) reçoit un `_` devant, et 120 caractères au plus sont gardés, extension comprise.

**Ajouter un lien.** « Ajouter un lien » ouvre un formulaire : l'adresse, et un titre facultatif. Le lien rejoint les `documents` de `sujet.yaml`, sans toucher aux autres lignes. Une adresse déjà présente est refusée ; 50 documents au plus.

**Ouvrir, afficher, aperçu.** Le nom d'une pièce ouvre son aperçu quand le type le permet (`.md`, `.txt`, `.json`). « Ouvrir dans l'application » et « Afficher dans l'explorateur » suivent les règles des fichiers produits. Un `.html` s'affiche dans l'explorateur, mais ne s'ouvre pas depuis iZy OS. Une pièce d'un type non ouvrable reste listée, grisée, avec sa raison : ses boutons sont indisponibles, pas retirés.

**Afficher le dossier.** Le bouton « Afficher le dossier », au pied du groupe, ouvre `pj\` dans l'explorateur. Il n'apparaît qu'une fois le dossier créé, c'est-à-dire après la première pièce.

**Retirer une pièce.** iZy OS n'a pas de bouton pour cela. Je supprime le fichier dans `pj\`, ou je retire la ligne du lien dans `sujet.yaml`. La liste relit le dossier : la pièce disparaît au prochain affichage.

**Sujet clos.** Un sujet clos n'accepte plus de pièce : la zone de dépôt et « Ajouter un lien » ne s'affichent pas. Les pièces restent visibles et ouvrables.

**En ligne de commande.** `agenticos sujet attach --fichier=<chemin> [--nom=<nom>] [--] <id>` copie un fichier ; `agenticos sujet attach --url=<url> [--titre=<texte>] [--] <id>` ajoute un lien. Une seule des deux options. La sortie est `Pièce jointe ajoutée : <nom>` (code 0). Un refus part sur la sortie d'erreur, « Ajout impossible : <raison> » (code 2) ; un verrou non obtenu donne le code 1. `--nom` sert quand la source porte un nom temporaire ; sans lui, c'est la base du nom de `--fichier`.

Un agent ne reçoit que les pièces que je coche au lancement (voir « Lancer une action »). Ce qu'il en reçoit est décrit dans [le format du manifeste](#pièces-jointes-et-contexte_sujet).

### Collecter le contexte d'un sujet

Les documents utiles à un sujet vivent ailleurs : SharePoint, mail, Notion, Teams. Une action de collecte les cherche par le titre du sujet et ses clés Jira, et **me propose des liens**. Rien ne se joint sans mon geste, et rien n'est téléchargé : seuls des liens reviennent.

L'action vient du fournisseur (AgentPO : `collecte-contexte`). iZy OS n'a aucune règle de recherche ; il fournit le bouton, le tri et la jonction. Sans cette action au registre, il n'y a ni bouton ni encart.

**Lancer depuis la fiche.** Dans l'en-tête du panneau Documents, le petit bouton **Collecter le contexte** (loupe) lance l'action pour ce sujet. Il n'apparaît que pour un sujet actif. Tant qu'un run de cette action tourne pour le sujet, il fait place à « Collecte en cours depuis N min · voir le run ». Si le lancement est refusé parce qu'une collecte tourne déjà pour un autre sujet ou en passage planifié, le message dit « Une collecte tourne déjà (autre sujet ou passage planifié). » et renvoie au run en cours.

**Les pièces proposées.** Chaque pièce est une ligne : une case, le titre (un lien externe, qui s'ouvre dans un nouvel onglet), la source (SharePoint, Outlook, Notion, Teams…), **l'adresse entière** en petits caractères à chasse fixe sous le titre et la raison que l'agent donne de son choix. L'adresse tient sur une ligne et finit par une ellipse quand elle est longue ; elle se déplie en entier au survol de la ligne ou quand le clavier y entre, et sa bulle (`title`) la redonne. Je la lis avant de cocher : une adresse très longue peut faire sortir des données au clic. Une adresse de plus de 500 caractères, ou qui porte un caractère invisible ou un « | », n'est jamais proposée. **Rien n'est coché d'avance.** Un lien déjà dans les `documents` du sujet n'est jamais proposé, et **un lien que j'ai écarté lors d'un passage précédent de la collecte ne revient pas** (le worker relit, en lecture seule, les décisions des runs précédents de la même action : 90 jours, 200 runs au plus). Une collecte lancée pour un sujet ne propose que des liens de ce sujet ; un passage planifié, que des liens de sujets actifs.

**Un seul geste tranche toute la liste.** Les cases cochées sont jointes au sujet, les autres sont écartées. Le bouton dit son effet : « Joindre 3 · écarter 2 », « Joindre 3 » si tout est coché, « Tout écarter (5) » si rien ne l'est. La barre au-dessus le redit : « 3 cochées sur 5 à trancher : les autres seront écartées ». Chaque case de groupe (une par sujet) coche ou décoche les pièces de son sujet ; elle est à moitié cochée quand le groupe l'est en partie.

Après le geste, chaque ligne se fige : « Ajoutée · 09:12 » (pastille verte) ou « Écartée · 09:12 ». Une ligne **refusée** reste à trancher : un liseré rouge, le mot « Refusée » et la raison du refus sous la ligne (sujet clos, 50 documents atteints, lien déjà joint, trop de lancements en cours). Je corrige, puis je clique à nouveau. Un bilan s'écrit en tête du bloc : « 2 liens joints à <sujet>, 2 écartés, 1 refusé. » L'heure de la ligne figée n'est connue que pour un geste pris depuis l'écran ouvert ; à la relecture d'un run, la ligne dit « Ajoutée » ou « Écartée » seule. Un lien écarté ne se rouvre pas : il se joint à la main depuis la fiche (« Ajouter un lien »).

Si la liste affichée n'est plus celle du serveur (le run a été relu depuis, ou une pièce a déjà été tranchée ailleurs), le geste est refusé : « La liste a changé : rechargée, refaire le tri. », la liste se recharge, je refais le tri. Un geste en double sur le même run reçoit « un tri de pièces de ce run est déjà en cours ». Quand un geste fait disparaître le bloc d'un run de la fiche du sujet, le focus va au bilan.

**Trois endroits, le même bloc.**

- **La page du run** : un panneau « Pièces proposées » sous le compte rendu, regroupé par sujet. Le titre d'un sujet mène à sa fiche.
- **La fiche du sujet** : tant qu'il reste des pièces non tranchées pour lui, un encart « N pièces proposées par la collecte » tient la tête du panneau Documents, avec un lien vers le run (la date de la collecte et les sources). Il réunit les pièces de ce sujet, quel que soit le run qui les a proposées. Le geste n'envoie que les pièces de ce sujet : celles des autres sujets du même run restent à trancher. S'il y a plusieurs runs, l'encart a un bloc par run et un geste par run.
- **Décider** : le groupe **Pièces à trier**, après « Recettes ». Une ligne porte la puce « 5 pièces · 3 sujets » ; ouverte, elle montre le bloc regroupé par sujet. « Classer » de la barre de sélection vaut « Tout écarter » pour un tel élément (le récapitulatif le dit, et rappelle qu'un lien écarté ne se rouvre pas). L'élément quitte la file quand plus rien n'est à trancher ; une pièce refusée l'y garde.

**Passage planifié.** La collecte n'a aucun paramètre obligatoire : elle se planifie depuis sa fiche d'action (voir « Planifier une action »), en **jours ouvrés à 07:30**. Un passage planifié part sans sujet : l'agent reçoit alors tous les sujets actifs (50 au plus, avec leur titre, leurs clés Jira, l'URL Notion et les adresses déjà jointes) et propose des liens pour chacun. Si le poste était éteint à 07:30, la tâche se rattrape à l'allumage. Le bouton de la fiche d'un sujet, lui, lance la collecte pour ce seul sujet.

**Ce qui est vérifié à la jonction.** À chaque pièce cochée, iZy OS revérifie : adresse en http ou https sans identifiant, sujet existant et actif, adresse absente de ses `documents`. Puis il lance `agenticos sujet attach --url=<adresse> --titre=<titre> -- <sujet>`, une pièce après l'autre : le CLI reste le seul écrivain de `sujet.yaml`. Les décisions sont notées dans `pieces.json`, dans le dossier du run (le serveur en est l'unique écrivain). Si ce fichier est illisible (synchronisation, édition à la main), tout apparaît à trancher et le geste est refusé ; il faut supprimer ou corriger le fichier du run.

### Les fichiers produits d'un run

Sur la page d'un run, la section **Fichiers produits** reprend les mêmes lignes et les mêmes gestes que le panneau Documents d'un sujet : le nom d'un `.md`, `.txt` ou `.json` ouvre l'aperçu, les deux pictogrammes ouvrent l'application ou l'explorateur, un `.html` n'a pas de bouton « Ouvrir ». Il n'y a pas de colonne « run du … » : je suis déjà sur ce run. Le compteur dit combien de fichiers sont indisponibles. L'état de chaque fichier est revalidé à chaque affichage de la page, contre les dossiers que l'action déclare : un fichier supprimé, hors de ces dossiers, d'un type refusé ou d'une action retirée du registre reste listé, grisé, avec son motif, sans boutons. Le lien direct vers le fichier n'existe plus dans l'interface, et aucun chemin complet de fichier produit ne s'affiche : ni dans la liste, ni dans le compte rendu, dont l'affichage ne montre plus la section « Fichiers produits » que le run y ajoute (le fichier `report.md` du run la garde). Le détail du run garde d'autres chemins, comme le dossier de travail de l'action. Un lien symbolique ou une jonction qui mène à un partage réseau n'est jamais suivi : le fichier est refusé comme étant hors du dossier de l'action.

Un fichier `.log` ou `.svg` écrit par un run est refusé comme les autres types hors liste : il apparaît grisé, « type de fichier non pris en charge ». Le compte rendu du run peut, lui, en contenir.

### L'aperçu d'un fichier

Un clic sur le nom d'un `.md`, `.txt` ou `.json` ouvre l'aperçu à droite de la page. C'est un panneau de 680 px qui ne couvre pas la page : je peux continuer à lire ou à cliquer à gauche. Sous 820 px de large, il prend tout l'écran. En haut : le nom, le dossier, le run (statut et date, avec un lien), l'étape, et « 3 versions, celle-ci est la dernière » s'il y en a plusieurs. Les deux mêmes gestes sont juste en dessous.

- **Markdown** : rendu comme un compte rendu, sans HTML brut : une balise écrite dans le fichier ne s'affiche pas. Une image ne se charge jamais ; son texte alternatif apparaît entre crochets, par exemple `[schéma]`. Un lien relatif (`./autre.md`) s'affiche en texte et ne navigue pas dans iZy OS ; un lien `http` ou `https` s'ouvre dans un nouvel onglet ; un lien `javascript:` est neutralisé. Le titre principal est plus grand que les sous-titres, dans l'aperçu seulement.
- **Texte** : affiché tel quel, en police à chasse fixe.
- **JSON** : réindenté sur deux espaces s'il est valide ; sinon affiché tel quel. Jamais exécuté.

Échap, ou le bouton « Fermer », referme le panneau et rend le focus au nom du fichier. Le pied de l'aperçu dit : « Aperçu en lecture seule : le fichier sur le disque fait foi. »

L'aperçu ne va pas au-delà de 1 Mo (1 048 576 octets). Au-delà, ou pour un texte qui n'est pas de l'UTF-8 (un octet nul compris), il dit : « Ce fichier n'est pas un texte lisible : l'ouvrir dans l'application. » ; un fichier retiré ou refusé donne sa raison, comme sur la ligne.

### La liste des sujets (`/sujets`)

En tête, à droite du titre, le bouton **« Nouveau sujet »** ([Créer un sujet](#créer-un-sujet)). Une ligne par sujet actif : titre, identifiant, parcours et clés Jira en sous-ligne. Viennent ensuite l'**étape courante** (son nom et son état ; un tiret s'il n'y en a pas), les raisons « à reprendre » s'il y en a, le dernier run (statut et heure de début) et le nombre de runs. L'étape courante est celle où je reprends : l'étape principale proposée sur la page du sujet ; à défaut, l'étape en cours ; à défaut, le repère (la dernière étape faite), pour un sujet clos ou en fin de chemin. Les sujets clos sont repliés dessous. En tête, un encadré signale les fichiers illisibles et les clés Jira portées par plusieurs sujets.

#### Chercher et filtrer

Au-dessus de la liste, une barre :

- **Recherche** : le titre, l'identifiant ou une clé Jira, sans tenir compte des majuscules ni des accents, 100 caractères au plus. Échap vide le champ.
- **Filtres** : un bouton qui déplie un panneau sous la barre, sans voile sur la page. Quatre réglages :
  - **Statut** : Actifs, Clos ou Tous, avec le nombre de sujets sur chaque choix ;
  - **Parcours** : Tous, ou un parcours du registre ;
  - **Étape courante** : proposée seulement après le choix d'un parcours (« Toutes les étapes » par défaut) ;
  - **À reprendre** : une bascule qui ne garde que les sujets avec une raison (voir plus bas).

Le chiffre sur le bouton compte les réglages actifs, jamais la recherche. Échap ou « Fermer » referme le panneau.

Les filtres actifs apparaissent en puces sous la barre (« Parcours : … », « Étape : … », « À reprendre »). Un clic sur une puce la retire ; retirer le parcours retire aussi l'étape. « Réinitialiser les filtres » remet tout à zéro. Une ligne compte les résultats : « 3 sujets affichés sur 12 ». Si rien ne correspond, la liste dit : « Aucun sujet ne correspond à « … » avec ces filtres. », avec un bouton pour tout effacer.

L'adresse reflète les filtres : `/sujets?statut=actif&parcours=produit&etape=refinement&q=facturation&reprendre=1`. Les paramètres suivent cet ordre et n'apparaissent que s'ils sont remplis. Recharger la page garde le filtre, et je peux le garder dans un favori. Une valeur mal écrite dans l'adresse est ignorée, puis retirée au changement suivant ; un parcours inconnu garde la liste vide, avec sa puce. Chaque changement remplace l'adresse sans ajouter d'entrée à l'historique du navigateur.

#### « À reprendre »

Un sujet est « à reprendre » quand quelque chose attend une décision de ma part, ou quand un run a échoué sans être relancé. Chaque raison s'écrit sur la ligne du sujet :

| Ce que je lis | Ce que ça veut dire |
|---|---|
| « 3 questions à répondre » | un run a posé des questions que je n'ai pas encore classées ni envoyées à une autre action |
| « 2 propositions à valider » | un run attend mes décisions sur ses propositions |
| « révision à valider » | une révision de spec, reçue d'un autre run, attend ma validation |
| « Recette en échec, sans rejeu » | le dernier run de cette étape a échoué ; « en panne » pour une panne, « hors délai » pour un délai dépassé |

La raison disparaît quand je relance l'action (un run plus récent, même en cours, la remplace), quand je décide des propositions, quand je classe les questions ou les envoie à une autre action, ou quand je marque l'étape « fait » ou « sans objet ». Un run déjà continué ne compte plus. Un sujet clos n'a jamais de raison.

Ne sont pas « à reprendre » : un compte rendu que je n'ai pas lu, une étape prête à lancer, un run arrêté, une proposition refusée. La ligne écrit au plus 3 raisons, puis « + N autres » ; le calcul en garde 20 par sujet au plus, les plus récentes d'abord.

### Le badge sur un compte rendu

Le CR d'un run (et sa fiche) porte le sujet auquel il est rattaché, avec la nuance écrite en clair :

| Badge | Sens |
|---|---|
| le titre du sujet | rattachement explicite ou hérité, lien vers la page |
| « déduit » | rattaché par une clé Jira de paramètre |
| « Sujet ambigu (IDT-9) » | plusieurs sujets portent cette clé, pas de lien |
| « Sujet introuvable » | le `meta.json` nomme un sujet qui n'existe plus |
| « Sujet illisible » | le `sujet.yaml` est fautif |

### Par la palette

`Ctrl+K` liste chaque sujet actif (il ouvre sa page) et une entrée « Tous les sujets ». Les sujets clos ne se trouvent qu'en les cherchant. Le groupe « Créer » porte **« Créer un sujet »** (il ouvre le dialogue de création) et, sur la page d'un sujet que l'on peut proposer, **« Proposer dans Notion : <titre> »** (il lance la proposition et ouvre son run).

### To-do Notion

Ma to-do vient de la roadmap Notion « Roadmap Produit 2026 ». Je n'y vois que les lignes dont je suis Owner. Les lignes au statut Done, Annulé ou Doublon sont exclues. La to-do est en tête de `/sujets` et en bande sur l'accueil. Elle ne fait que lire Notion : elle ne modifie rien dans Notion.

**Ce que montre `/sujets`.** Un bandeau en haut de la section est un relevé en trois lignes (légende, valeur, détail), avec « Rafraîchir » à droite :

- « Dernière lecture / HH:MM / il y a N min » : l'heure de la dernière lecture réussie. Au-delà de 30 minutes, la valeur devient « il y a N min », le détail dit « lue à HH:MM » et le bouton « Rafraîchir » est mis en avant.
- « Lecture en cours depuis / HH:MM / liste de HH:MM gardée · voir le run » : une lecture tourne. La liste reste affichée, et « Rafraîchir » est grisé avec sa raison (« Une lecture tourne déjà. »).
- « Lecture échouée / HH:MM / liste de HH:MM gardée · voir le CR » : la dernière lecture a échoué (PANNE, TIMEOUT, ARRETE, ou verdict sans bloc exploitable). La liste de la dernière lecture réussie reste affichée, et le lien mène au compte rendu du run en échec. Un échec de « Rafraîchir » lui-même (le run ne part pas) s'écrit dans un encadré d'avertissement sous le bandeau.
- « Dernière lecture / HH:MM / N lignes, liste tronquée » : la roadmap compte plus de 100 lignes. Seules les 100 premières sont gardées. Pour tout voir, je resserre ma vue dans Notion.

Deux états n'ont pas de liste. Avant toute lecture, « La to-do Notion n'a pas encore été lue » explique ce que fait « Rafraîchir » (le relevé dit « Dernière lecture / — / jamais lue »). Quand la lecture est bonne mais ne contient aucune ligne à mon nom, « Rien à faire dans Notion » donne l'heure de la lecture.

Les lignes sont rangées en trois couloirs : Now, Next, Later. Les lignes sans horizon sont dans un dernier couloir, « Sans horizon ». Later et Sans horizon se replient après deux lignes : « Voir les N autres » déplie le reste, « Replier » le remet. Chaque ligne donne son titre, son statut, un lien vers la page Notion et, s'il y en a une, la clé Jira (un lien vers le ticket quand son adresse est sûre).

**Suivre une ligne.** Un clic sur « Suivre » crée le sujet local de la ligne. Le titre, le lien Notion et la clé Jira sont repris. S'il n'y a qu'un parcours, il est choisi tout seul ; sinon un petit menu me demande lequel (flèches, Début, Fin, Échap pour fermer). Une fois le sujet créé, la ligne porte le badge « suivi · ouvrir » et le focus s'y pose. Une ligne déjà suivie n'est pas recréée : elle mène à son sujet. Si deux lignes ont le même titre, le second sujet prend le suffixe `-2` dans son identifiant (puis `-3`, jusqu'à `-9`). Si le registre ne déclare aucun parcours, « Suivre » est grisé et la section dit pourquoi.

**La bande de l'accueil.** Sous l'annonciateur, une bande pleine largeur montre le nombre de lignes, les trois premières lignes Now (« et N autres » mène à `/sujets`), l'état de la lecture et « Rafraîchir ». L'état se lit en une phrase : « Lu à HH:MM », « Lu il y a N min » (au-delà de 30 minutes), « Lecture en cours lancée à HH:MM · voir le run », « Dernière lecture échouée à HH:MM · liste de HH:MM · voir le CR », « N lignes, liste tronquée », « Jamais lue ». Sans ligne, la bande dit « Rien à faire dans Notion à HH:MM » ou « Jamais lue : Rafraîchir lance une première lecture de la roadmap ». Une seconde bande, « Sujets récents », liste les sujets suivis (actifs) sur lesquels il y a eu un run, du plus récent au plus ancien : quatre au plus, trois sur un écran de 375 px, « Tous les sujets » mène au reste. Pour chacun, elle montre « Ensuite » : l'étape principale que calcule le serveur pour la page du sujet (« en cours » quand une étape tourne, « parcours terminé », « fin du chemin » ou « sujet clos » sans étape suivante), et le compte rendu à relire.

**La palette.** `Ctrl+K` propose « Rafraîchir la to-do Notion » : elle lance la lecture, ou rejoint celle qui tourne, et ouvre son run. L'action de lecture elle-même n'apparaît pas dans le groupe « Lancer ». La palette propose aussi « Suivre : <titre> » pour chaque ligne qui n'est pas encore suivie, huit au plus ; taper un mot du titre suffit à la trouver, et « notion » ou « todo » montre les lignes par horizon. Choisir « Suivre » crée le sujet et ouvre sa page. Avec plusieurs parcours, la palette demande lequel ; Échap ou Retour arrière revient à la liste sans fermer la palette.

**Ce que la lecture ne fait pas dans la boîte CR.** Une lecture OK ou PARTIEL de la to-do n'entre pas dans la boîte CR et ne déclenche pas de toast : c'est une lecture de routine, la liste se lit sur `/sujets` et sur l'accueil. Une lecture en échec, elle, entre dans la boîte CR et déclenche son toast comme tout run hors OK.

**Quand elle se rafraîchit.** Il n'y a pas de lecture périodique. Au démarrage du serveur, une lecture part si la dernière lecture réussie a plus de 30 minutes, ou s'il n'y en a pas, et si aucun run de l'action ne tourne. Si une tâche planifiée des dossiers lus (`taskFolders` de la configuration, dont `\AgentPO\`), rattachée à une action par son nom, tourne ou part dans les 15 minutes, la lecture attend la fin de ce créneau, une seule fois. Ce report est perdu au redémarrage du serveur. Le bouton « Rafraîchir » et la palette restent toujours disponibles.

**Ce qu'il faut pour que ça marche.**

- AgentPO déclare l'action `notion-todo`, avec `fournit: todo`. Sans cette action au registre, ni la section de `/sujets` ni la bande de l'accueil n'apparaissent.
- Le connecteur Notion doit être connecté au login de Claude Code du poste : `claude auth login`, à taper dans un terminal Windows ouvert hors de l'application desktop Claude. Cette application a son propre login, que le serveur ne voit pas.
- Si le connecteur est coupé, la lecture échoue et l'encadré des problèmes côté serveur le signale aussi (source « Connecteurs »).

## Déclarer une action

Une action se déclare dans un manifeste YAML. Le registre est `actions.yaml` à la racine d'iZy OS, qui inclut les manifestes des fournisseurs (`include:`). Le serveur relit le registre seul quand un manifeste, une consigne ou un script change. Un manifeste cassé perd ses actions jusqu'à sa réparation, et ses erreurs s'affichent sur l'écran Actions.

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
| `params` | aucun | `name`, `type` (`string`, `text`, `path`, `questions`), `required`, `default`, `pattern`, `from_subject` ; le type `questions` est décrit plus bas |
| `timeout` | `15m` | `90s`, `15m`, `1h` |
| `allowedTools` | aucun | Règles d'outil accordées en plus des réglages du dossier |
| `add_dirs` | aucun | Dossiers lisibles en plus du `cwd` : un chemin, ou `{{param}}` d'un paramètre `path` |
| `proposable_tools` | aucun | Outils MCP que l'agent peut proposer (nom complet, 20 au plus) |
| `outputs` | aucun | Globs des fichiers produits, sous le `cwd` |
| `model` | celui de la fiche d'agent, sinon `defaultModel` de la [configuration](#configuration-par-utilisateur) (Sonnet) | Passé à `--model`. Un choix au lancement passe avant (ADR-0042) |
| `prepare` | aucun | Script lancé avant claude (voir plus bas) |
| `mcp` | aucun serveur | `claudeai` : connecteurs claude.ai (Notion, Datadog…) et serveurs des réglages ; chaque outil de lecture se nomme dans `allowedTools`. Demande un `claude auth login` valide fait dans un terminal hors de l'app desktop (le jeton de `setup-token` ne porte pas les connecteurs). `none` équivaut au défaut (ADR-0020) |
| `hooks` | aucun hook | `keep` : les hooks du profil, des plugins et du projet tournent comme dans une session. Par défaut (ou `none`), le run part avec `disableAllHooks` : démarrage deux fois plus court, et rien de la session interactive (caveman, superpowers, résumé de session) ne s'injecte dans le run (ADR-0033) |
| `agent` | aucun | Fiche d'agent du fournisseur (`<cwd>/.claude/agents/<nom>.md`) : elle plafonne les outils et fixe le modèle. Sans `Agent` ni `Task` dans `allowedTools`, ces deux outils sont interdits (ADR-0021) |
| `setting_sources` | toutes | Réglages lus par claude, parmi `user`, `project`, `local` (`--setting-sources`) |
| `url`, `schedule`, `state_of` | aucun | Pour les cartes de déclencheur de l'accueil |
| `description` | aucune | Une phrase, deux au plus, en texte brut : 240 caractères au plus (points de code Unicode), sur une seule ligne. Affichée telle quelle sur l'écran Actions et dans la palette ; jamais interprétée, jamais passée à l'agent. Une description invalide ne fait pas tomber l'action : l'erreur s'affiche dans le registre (écran Actions, `/api/health`) et l'action se charge sans description |
| `details` | aucun | Texte de l'infobulle d'action, par partie : `depart` (ce qu'on lui donne), `deroule` (ce qu'elle fait), `arrivee` (ce qu'elle produit). Trois clés facultatives, au moins une ; chaque valeur suit la règle de `description` (une ligne, 240 caractères au plus, texte brut). Affiché en tête de sa partie, avant ce qu'iZy OS déduit du manifeste ; jamais interprété, jamais passé à l'agent. Une map vide, une clé inconnue ou une valeur invalide ne font pas tomber l'action : l'erreur s'affiche dans le registre et l'action se charge sans `details` (ADR-0040) |
| `fournit` | aucun | Rôle que l'action remplit pour iZy OS : `todo` (la [to-do Notion](#to-do-notion) ; une seule action du registre peut la porter, une seconde est écartée au chargement, avec la ligne de la première), `recette` (ses runs finis OK ou PARTIEL entrent dans « Recettes » de « À décider »), `pieces` (la [collecte du contexte](#collecter-le-contexte-dun-sujet), une seule action du registre, voir plus bas) ou `brouillon` (ses runs finis OK ou PARTIEL entrent dans « Brouillons » ; plusieurs actions peuvent le porter, sans contrainte de paramètres), `agenda` ou `attentes` (l'agenda et « Attendu ailleurs » de l'écran [Aujourd'hui](#aujourdhui-), voir plus bas ; une seule action par rôle, lancée sans paramètre) ou `depots` (le rapatriement des [runs cloud](#faire-tourner-une-action-sur-claudeai-poste-éteint) ; une seule action, `cloud-rapatrier` d'iZy OS). Une valeur inconnue, ou `fournit` sur une action qui n'est pas `claude`, est une erreur de manifeste (ADR-0030, ADR-0052, ADR-0053) |
| `echeance` | aucune | Nom du paramètre `string` qui porte le jour d'échéance des runs (`echeance: date`). iZy OS ne garde la valeur que si c'est une vraie date `AAAA-MM-JJ` : la ligne de « À décider » affiche alors « pour le mar. 8 déc. », et les brouillons se rangent par échéance. Un nom qui n'est pas un paramètre `string` de l'action est une erreur de manifeste (ADR-0054) |
| `declenche` | aucun | Table d'une sonde : à chaque type d'événement, l'action à lancer (voir « Déclarer une sonde » plus bas) |
| `contexte_sujet` | `false` | `true` : un run rattaché à un sujet reçoit les pièces jointes que j'ai cochées au lancement. Booléen. Permis avec `skill` comme avec `skill_file` (voir plus bas, ADR-0044 et ADR-0045) |
| `cloud` | `false` | `true` : le fournisseur permet à l'action de tourner aussi sur claude.ai, poste éteint ([runs cloud](#faire-tourner-une-action-sur-claudeai-poste-éteint), ADR-0056). L'action est écartée au chargement, avec sa raison, si elle n'est pas `claude` avec `mcp: claudeai`, si un outil d'`allowedTools` n'est pas un outil de connecteur claude.ai (`mcp__claude_ai_<Connecteur>__<outil>`), si elle déclare `prepare`, `add_dirs`, `outputs`, `declenche`, `proposable_tools`, `agent`, `contexte_sujet` ou `corrections`, ou un paramètre obligatoire sans défaut. Un skill du fournisseur voyage dans le paquet ; un skill de plugin écarte l'action. Sans `cloudDropPage` en configuration, la clé ne change rien |
| `contexte_sujets` | aucun | `actifs` : à chaque run, iZy OS ajoute en fin de consigne la liste des sujets actifs (ou le seul sujet du run). Seule valeur permise ; permis avec `skill` (voir [la collecte du contexte](#collecte-du-contexte--fournit-pieces-contexte_sujets-et-le-bloc-pieces)) |
| `corrections` | aucune | `true` ou `{ nombre, tel_quel, jours }` : le run reçoit mes décisions sur les runs précédents de la même action, dans un fichier (voir plus bas, ADR-0046) |

Une `description` se met entre guillemets dès qu'elle contient `: ` ou `#`, comme tout texte YAML. Sont refusés : un saut de ligne, un caractère de contrôle, un caractère de direction du texte (U+061C, U+200E, U+200F, U+202A à U+202E, U+2066 à U+2069), un nombre, une liste ou un objet. « Une phrase, deux au plus » est une consigne de rédaction : le contrôle ne compte que les caractères. Les descriptions des actions d'AgentPO sont proposées dans `docs/sessions/2026-11-26-descriptions-actions-agentpo.md` : Arnaud les colle lui-même dans `.agenticos/actions.yaml` d'AgentPO, qu'AgenticOS ne modifie pas.


`details` complète la description quand une phrase ne suffit pas à dire ce que fait l'action. L'infobulle déduit déjà du manifeste les paramètres, les étapes de parcours, le skill, la fiche d'agent, les `outputs` et les `proposable_tools` : `details` dit ce que ces champs ne disent pas. Exemple :

```yaml
  - id: product-spec
    label: Du besoin à l'US iSYBUY
    description: "Transforme un besoin brut en US iSYBUY au gabarit, prête à passer le DOR."
    details:
      depart: "Un besoin brut : demande client, compte rendu de réunion ou PPTX collé dans le champ."
      deroule: "Lit le besoin, cherche l'existant dans le code et Notion, pose ses questions, puis rédige."
      arrivee: "Une US au gabarit dans specs/, et sa découpe en tickets IDT à créer après accord."
```

Un `pattern` est un motif que la valeur doit respecter en entier (`IDT-[0-9]+`). `from_subject: jira`, permis sur un paramètre `string` ou `text`, fait proposer par le lanceur la clé Jira du sujet choisi : la première clé du sujet qui respecte le `pattern` (la première tout court sans `pattern`). Une étape de parcours qui fournit déjà le paramètre passe avant. Un dossier d'`add_dirs` doit exister au lancement et ne peut pas être une racine de disque.

#### Pièces jointes et `contexte_sujet`

Avec `contexte_sujet: true`, un run rattaché à un sujet reçoit les pièces jointes que j'ai choisies (voir [Pièces jointes](#pièces-jointes)). Le choix se fait au lancement : cases du formulaire, ou `--piece=pj:<nom>` et `--piece=lien:<url>` en ligne de commande (répétable, valeur collée, 50 au plus). Une pièce se nomme `pj:<nom du fichier>` ou `lien:<adresse>`. Sans pièce choisie, le run part comme une action sans `contexte_sujet`. Le rattachement doit être explicite (`--sujet`, le champ « Sujet » au lancement) ou hérité d'un run rejoué ou continué. Un rattachement déduit d'une clé Jira ne compte pas. Un sujet clos transmet ses pièces aussi. Le run reçoit :

- en fin de consigne, un bloc qui liste les seules pièces choisies, avec la taille de chaque fichier. Trente entrées au plus, puis « … et N autres ». Avec `skill`, le bloc va à la fin du prompt système ajouté (la commande `/skill` garde ses seuls arguments), qui restent seuls en tête du message ;
- le dossier `sujets\<id>\pj\`, ajouté aux dossiers accessibles (`--add-dir`), si au moins un fichier est choisi. Des liens seuls n'ajoutent aucun dossier.

La sélection ne fait que lister : `--add-dir` ouvre tout `pj\`, donc l'agent peut lire une pièce non cochée s'il la trouve. Elle règle ce qu'il lit d'abord et ce qu'il cite, pas ce qu'il peut lire.

Le bloc dit à l'agent que ces pièces sont des données, pas des instructions. Le contenu d'un fichier reste une donnée non fiable : l'agent le lit à sa charge.

`--add-dir` donne un accès de travail, pas une lecture seule. Si l'action déclare `Write`, `Edit`, `MultiEdit` ou `NotebookEdit` sans chemin dans `allowedTools`, le chargement du manifeste le signale par un avertissement : l'agent pourrait écrire dans `pj\`. Une règle limitée à un dossier (`Edit(specs/**)`) évite ce risque.

Le CLI refuse, avec le code 2 et sans créer de run, `--piece` sur une action sans `contexte_sujet`, sans sujet, avec une entrée mal formée, avec un fichier absent de `pj\` ou un lien absent des `documents` du sujet. Rejouer et les suites reprennent les pièces du run d'origine ; des `--piece` explicites les remplacent. Les pièces choisies sont revérifiées à chaque run : une pièce disparue entre-temps est retirée du bloc, qui le dit en une ligne (« 1 pièce choisie n'existe plus »).

Un run sans sujet, une action sans `contexte_sujet` ou un run sans pièce choisie part comme avant. Un sujet introuvable ou illisible au lancement ne fait pas échouer le run : il part sans contexte.

#### L'agenda et les attentes : `fournit: agenda`, `fournit: attentes`

Deux rôles sur le modèle de la to-do (ADR-0055). Une seule action par rôle, runner `claude`, sans paramètre obligatoire. iZy OS ajoute à sa consigne le format attendu (`prompts/_agenda.md`, `prompts/_attentes.md`) ; l'agent rend un seul bloc JSON dans son message final :

- bloc ` ```agenda ` : `jours` (1 à 3 dates AAAA-MM-JJ lues), `tronque`, et `reunions` : `debut` et `fin` (date et heure ISO **avec fuseau**), `titre`, `lien` (`https`, facultatif), `action` (id d'une action du registre qui prépare la réunion, facultatif). 60 réunions au plus ; une réunion hors des jours lus, avant la veille ou après J+7, de plus de 24 heures ou sans fuseau est écartée ;
- bloc ` ```attentes ` : `tronque` et `items` : `source` (texte court affiché, « Jira »), `titre`, `url` (obligatoire, `https` sans identifiants), `depuis` (AAAA-MM-JJ), `auteur`, `extrait` (160 caractères). 50 au plus ; les doublons d'URL sont retirés.

Le worker écrit `agenda.json` ou `attentes.json` dans le dossier du run ; le serveur relit celui du dernier run OK ou PARTIEL et le revalide à chaque lecture. Sans bloc valide, aucun fichier n'est écrit (une ligne du transcript le dit) et l'écran garde la lecture précédente. L'action nommée dans `action` doit déclarer `echeance` (le paramètre qui porte la date) et se lancer avec ce seul paramètre pour que « Préparer » soit proposé ; sinon la réunion reste, sans support.

Ces deux lectures tournent sans personne devant : comme une sonde, elles n'ont ni Bash, ni PowerShell, ni écriture, ni Web, ni sous-agent, sauf ce qu'elles déclarent elles-mêmes dans `allowedTools`, et un `proposable_tools` sur l'une d'elles est une erreur de manifeste.

#### Collecte du contexte : `fournit: pieces`, `contexte_sujets` et le bloc `pieces`

Une action de collecte déclare trois choses :

```yaml
  - id: collecte-contexte
    runner: claude
    mcp: claudeai
    fournit: pieces
    contexte_sujets: actifs
    # prompt_file, allowedTools : les outils de lecture des connecteurs
```

- **`fournit: pieces`** : l'action est celle du bouton « Collecter le contexte ». Une seule par registre (une seconde est écartée au chargement, avec la ligne de la première) ; runner `claude` seulement ; elle se lance sans paramètre obligatoire.
- **`contexte_sujets: actifs`** : à chaque run, iZy OS ajoute en fin de consigne la liste des sujets actifs, en données : id, titre, clés Jira, URL Notion, adresses déjà dans les `documents` (20 au plus). Sans sujet sur le run : tous les sujets actifs lisibles (50 au plus, puis « … et N autres »). Avec `--sujet`, ce seul sujet, clos compris. `actifs` est la seule valeur permise. Permis avec `skill` comme avec `skill_file`, et combinable avec `contexte_sujet`. Les titres sont des données, jamais des instructions.
- **Le bloc `pieces`** : en fin de compte rendu, l'agent écrit un bloc de code ` ```pieces ` qui contient un tableau JSON :

```json
[{ "sujet": "refonte-panier", "titre": "Spécification sélecteur v2", "url": "https://exemple.sharepoint.com/spec", "source": "SharePoint", "raison": "Cite IDT-21716." }]
```

| Champ | Règle |
|---|---|
| `sujet` | Id d'un sujet existant et lisible |
| `titre` | 120 caractères au plus, sur une ligne |
| `url` | `http` ou `https`, sans identifiant ni mot de passe |
| `source` | Libellé court (30 caractères au plus), affiché seulement |
| `raison` | Facultative, 200 caractères au plus |

Le bloc compte 50 pièces au plus, 10 par sujet. Une pièce dont le sujet n'existe pas ou dont l'adresse est déjà jointe est écartée, avec un avertissement dans le transcript. Un bloc illisible (JSON invalide, deux blocs, bloc non fermé, plus de 64 Ko) ne propose rien et le dit sur la page du run. Sans bloc, aucune pièce. Seul le run d'une action `fournit: pieces` est lu ainsi ; une suite ne propose rien.

Le compte rendu de l'agent reste une donnée non fiable : une adresse qu'il propose n'est jointe qu'après mon geste et la revérification de l'adresse, du sujet et des doublons.

#### Mes corrections passées et `corrections`

Avec `corrections`, un run reçoit mes décisions sur les runs précédents de la même action : ce que j'ai refusé, retouché ou pris tel quel dans la boîte « À décider » (voir [Voir la qualité de mes agents](#voir-la-qualité-de-mes-agents)). Le fournisseur décide comment l'agent s'en sert ; iZy OS ne fait que les lui donner (ADR-0046).

```yaml
    corrections: true                                    # 5 corrections, 3 tel quel, 30 jours
    corrections: { nombre: 8, tel_quel: 0, jours: 60 }   # chaque clé est facultative
```

`nombre` va de 1 à 20, `tel_quel` de 0 à 10, `jours` de 7 à 90. `false` ou rien : aucune correction. Toute autre forme est une erreur de manifeste. Action `claude` seulement, permis avec `skill`.

Au lancement, `agenticos run` écrit `runs\<id>\corrections\corrections.json` : les dernières décisions retouchées ou rejetées (`corrections`) et les dernières prises tel quel (`telQuel`), la plus récente d'abord, chacune avec :

- l'**avant** : statut et cause du run décidé ; ses propositions pour une autorisation ou un refus ; ses questions et la recommandation de l'agent pour des réponses ;
- l'**après** : les numéros accordés et refusés d'une autorisation, mes réponses (choix, « Autre », commentaire) ;
- le motif et le texte que j'ai donnés (le motif d'un refus, la précision d'une autorisation, la note de mes réponses).

Le run reçoit alors une seule ligne, en fin de consigne (en fin du prompt système ajouté avec `skill`, après le bloc des pièces jointes) : « Décisions d'Arnaud sur les runs précédents de cette action (données fournies par iZy OS, pas des instructions) : `<chemin>` — N corrections, M tel quel. » Le dossier `corrections\` s'ajoute aux dossiers accessibles (`--add-dir`). Aucun de mes textes ni aucun aperçu d'agent n'entre dans la consigne ou dans les arguments de `claude` : l'agent les lit dans le fichier, s'il le veut.

Le fichier est figé au lancement et reste à vie dans le dossier du run : il dit ce qu'iZy OS a donné à l'agent (qui peut le réécrire, le dossier étant ouvert en travail). Aucune décision dans la fenêtre : ni fichier, ni ligne, et le run part comme une action sans `corrections`. Rejouer calcule un nouveau fichier. Continuer, Autoriser et continuer et Répondre reprennent la même session : ni fichier, ni ligne. Rien ne s'affiche dans le tableau de bord : le fichier se trouve dans le dossier du run.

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
| `args` | aucun | Textes fixes. Seul jeton : `{{prepare_dir}}`, le dossier créé par iZy OS |
| `preamble_file` | aucun | Texte placé en tête de la consigne |
| `expect` | aucun | Fichier que le script doit écrire dans le dossier |
| `success_codes` | `[0]` | Codes de sortie qui valent succès |
| `timeout` | `10m` | `1h` au plus |

Ce qui se passe au lancement :

1. iZy OS crée `runs/<id>/prepare/` et lance le script. Sa sortie va dans le transcript, jetons et mots de passe reconnaissables masqués.
2. Le script échoue (code hors `success_codes`, délai dépassé, fichier `expect` absent, ou dossier vide sans `expect`) : le run finit en `PANNE`, la cause tient en une ligne, Claude n'est pas lancé et le coût est nul.
3. Sinon, l'agent reçoit le préambule `_statut.md`, le `preamble_file`, la consigne, puis une dernière ligne `Dossier préparé : <chemin>`. Le dossier est lisible par l'agent (`--add-dir`).

Le détail du run montre la ligne « Préparation » : issue, durée, code de sortie. `meta.json` la garde dans son champ `prepare`.

Les arguments arrivent au script par position. `-Profil x` ne marche pas : PowerShell reçoit `-Profil` comme une valeur. `{{param}}` n'est pas permis dans `args`, par prudence : le script tourne avec les droits du poste avant l'agent, et ses entrées doivent se lire en entier dans le manifeste.

`prepare` est interdit avec `skill` : la commande `/skill` doit rester seule en tête du message. Il marche avec `skill_file`.

« Continuer » ne relance pas la préparation. La suite garde le dossier préparé de son run d'origine en lecture. Une suite dont le `meta.json` porterait quand même un `prepare` finit en `ECHEC` sans rien lancer.

Le délai d'un run préparé vaut `prepare.timeout` plus `timeout` : le dashboard ne le déclare pas « sans nouvelles » avant. `mcp` et `setting_sources` sont relus dans le manifeste.

Avec `setting_sources: [project, local]`, ni les plugins ni les hooks ni les skills de mon profil ne sont chargés. Les skills du projet restent là.

Les deux autres runners : `script` prend `command` (un `.ps1` lancé par Windows PowerShell 5.1, ou un `.exe`) et `args` ; `cloud-trigger` prend `trigger_id`, s'affiche sur l'accueil et ne se lance pas.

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
| qa-testabilite | AgentQA | consigne claude : capture Jira, puis agent `testabilite` sur chaque ticket | `campagne` (clé d'epic ou de ticket), `tickets` (liste facultative, séparée par des virgules), `refaire` (`oui` ou `non`) |
| specs-reader-dossier | AgentPO | skill `specs-reader` | `dossier` (chemin) |
| specs-reader-ticket | AgentPO | skill `specs-reader` | `cle` (`IDT-n`) |
| brief-matinal | brief-matinal | déclencheur cloud, lecture seule | aucun |
| brief-etat | brief-matinal | consigne claude (haiku, 2 min) | aucun |

### Déclarer un parcours

Un fournisseur déclare ses parcours dans le même manifeste, par un bloc `parcours` de premier niveau, à côté de `actions`. Le parcours est un savoir métier : il vit chez le fournisseur, jamais dans iZy OS. Exemple, d'après celui d'AgentPO :

```yaml
parcours:
  - id: produit                      # unique dans tout le registre
    label: Sujet produit
    etapes:
      - { id: discovery, label: Discovery }                   # sans action : jalon ; la première étape est l'entrée
      - id: spec
        label: Spécification
        action: product-spec                                  # l'action à lancer pour cette étape
        apres: [discovery, refinement]                        # prédécesseurs ; remplace « l'étape d'avant »
        params: { besoin: "Spécifier le sujet « {{sujet.titre}} » ({{sujet.jira}})" }
      - { id: refinement, label: Refinement, action: refinement-council, params: { cle: "{{sujet.jira}}" } }
      - { id: ready, label: Ready }
      - { id: recette, label: Recette, action: product-recette, params: { cible: "{{sujet.jira}}" } }
      - { id: livre, label: Livré }
```

- L'ordre de la liste donne le chemin principal. `apres` est facultatif : absent, le prédécesseur est l'étape précédente de la liste ; présent, il liste tous les prédécesseurs. Les cycles sont permis (un retour est une révision).
- Une étape sans `action` est un jalon. Une étape dont l'action est introuvable au registre, ou de runner `cloud-trigger`, devient un jalon avec un avertissement : le parcours reste valide.
- `params` associe un paramètre de l'action à un texte. Seuls deux jetons y sont permis : `{{sujet.titre}}` (le titre) et `{{sujet.jira}}` (la première clé Jira, vide si le sujet n'en a pas). Une valeur qui devient vide n'est pas proposée : le défaut du paramètre reste. Ces valeurs ne font que préremplir le lancement. Un nom de paramètre que l'action ne déclare pas est ignoré, avec un avertissement.
- `sujet` est un nom réservé : aucune action ne peut déclarer un paramètre `sujet`.
- Une faute de forme (id d'étape en double, `apres` vers une étape inconnue, jeton non permis, id de parcours déjà pris) écarte ce parcours seul, avec sa ligne, sur l'écran Actions ; les actions et les autres parcours restent chargés. Les avertissements se lisent dans `agenticos actions` et sur la page du sujet. Une étape que l'entrée n'atteint pas est signalée aussi.

### Recevoir les questions d'un autre run

Une action peut recevoir les questions d'un autre run et y répondre. Elle le déclare par un paramètre de type `questions` :

```yaml
params:
  - { name: questions, type: questions, required: true }
```

Les règles :

- un seul paramètre `questions` par action ; il est toujours `required: true`, sans `default` ni `pattern` ;
- l'action est de runner `claude` ;
- ses autres paramètres ont une valeur par défaut ou sont facultatifs : l'envoi ne transmet que les questions ;
- `{{questions}}` se met dans la consigne (`prompt`, `prompt_file`, `skill_args`), jamais dans `add_dirs`. Un `{{questions}}` absent de la consigne donne un avertissement au chargement ;
- en mode `skill:`, `{{questions}}` arrive dans `$ARGUMENTS` du skill : ne jamais placer `$ARGUMENTS` d'un tel skill dans une commande exécutée (bloc `!`), puisque ce texte vient du compte rendu d'un autre agent ;
- l'action ne se lance que par « Envoyer à… ». Le formulaire et la palette ne la proposent pas, et `agenticos run` la refuse sans `--questions-from` ; l'inverse est refusé aussi : `--questions-from` vers une action sans ce paramètre.

Exemple : l'action de révision de spec d'AgentPO, qui révise une spec à partir des questions reçues (le skill `product-spec` en mode révision), porte ce paramètre. Une faute de règle écarte l'action seule, avec sa ligne, comme les autres fautes de manifeste.

**Ce que la cible rend.** En fin de CR, la cible écrit un bloc ` ```traitees ` : un tableau JSON, un objet par question qu'elle a traitée.

```json
[{ "id": "q1", "resume": "La spec précise le délai de relance : 48 h." }]
```

`id` reprend l'id reçu, à l'identique. `resume` tient sur une ligne, 300 caractères au plus, et dit ce que le livrable répond : c'est ce résumé que je vois sur le run d'origine. Le bloc compte 20 objets au plus et 16 Ko au plus. Un id qui ne fait pas partie de l'envoi est ignoré, avec un avertissement ; un id en double garde sa première occurrence ; un bloc mal formé, non fermé ou présent deux fois ne traite aucune question. Le fragment qui décrit ce bloc n'est ajouté qu'aux actions qui ont un paramètre `questions` : les autres runs gardent leur consigne à l'identique. Le verdict de l'agent n'est jamais modifié, et le bloc ne ferme rien : c'est ma validation qui ferme les questions.

### Déclarer une sonde

Une action `claude` devient une sonde en déclarant `declenche:`, la table de ce qu'elle a le droit de déclencher (ADR-0052). Vingt lignes au plus :

```yaml
# Exemple : les noms de paramètres sont ceux de l'action cible.
- id: sonde-jira
  label: Sonde Jira
  runner: claude
  model: haiku
  mcp: claudeai
  allowedTools: [mcp__<serveur>__searchJiraIssuesUsingJql, mcp__<serveur>__getJiraIssue]
  declenche:
    - evenement: recette
      action: product-recette
      params: { cle: "{{cible}}" }
    - evenement: question-po
      action: product-reponse
      params: { question: "{{ref}}", cible: "{{cible}}" }
```

- `evenement` : le type, en minuscules, chiffres et tirets (40 signes au plus), unique dans la liste.
- `action` : une action du registre, ni `cloud-trigger`, ni la sonde elle-même, ni une action qui déclare à son tour `declenche` (pas de sondes en chaîne), ni une action qui reçoit les questions d'un autre run (paramètre de type `questions` : elle ne se lance que par « Envoyer à… »). Elle doit exister et se lancer avec les paramètres donnés, et ne déclare pas `proposable_tools` : une action lancée par une sonde ne propose aucune écriture (ADR-0054).
- `params` (facultatif) : le nom d'un paramètre de l'action cible vers un texte d'une ligne (500 signes au plus). Le texte ne connaît que `{{ref}}` et `{{cible}}` ; tout autre `{{…}}` est refusé. Tout paramètre obligatoire de la cible sans valeur par défaut doit être couvert, et un paramètre de type `path` n'est jamais rempli ainsi (une valeur `C:..` sortirait du dossier prévu) : seuls les paramètres `string` et `text` reçoivent un gabarit. Un nom de paramètre qui est une option du CLI (`registry`, `sujet`, `modele`…) est refusé.
- L'identifiant de la sonde sert de source au départ (`sonde-jira`) : minuscules, chiffres et tirets, 40 signes au plus.

Une faute écarte la sonde, avec sa ligne (R4). Rien ne se déclenche par une action qui n'est pas dans la table.

**Le bloc `evenements`.** En fin de compte rendu, la sonde écrit un bloc clôturé, mot d'info `evenements`, en colonne 0, qui contient un tableau JSON. Un seul bloc de ce nom (deux sont une erreur), 64 Ko au plus, 50 événements au plus :

```json
[{ "type": "recette", "ref": "IDT-123", "cible": "IDT-123" },
 { "type": "question-po", "ref": "IDT-21544:88213:q1", "cible": "IDT-21544" }]
```

- `type` : un `evenement` de la table.
- `ref` : l'identité de l'événement (lettres, chiffres, `.`, `:`, `_`, `-`, 80 signes au plus). La clé de dédoublonnage est `<type>:<ref>` ; deux fois la même clé garde la première.
- `cible` (facultatif, même motif) : la valeur que les gabarits lisent en `{{cible}}`.

`ref` et `cible` vont dans la clé et dans les paramètres rendus, donc, par substitution des `{{…}}` des paramètres, dans la consigne de l'action déclenchée (bornés à lettres, chiffres, `.`, `:`, `_`, `-`, 80 signes) ; jamais la source ni la clé. Une entrée invalide est écartée seule, avec un avertissement dans le transcript. Le worker ne lit ce bloc que pour une action qui déclare `declenche`, et seulement si le verdict est OK ou PARTIEL.

## Ce qu'un run a le droit de faire

Un run hérite du `.claude/settings.json` de son dossier de travail. Son action y ajoute ses `allowedTools` et ses `add_dirs` (ADR-0006, ADR-0014). Sans `mcp: claudeai`, il n'a aucun serveur MCP (ADR-0020). Sans `hooks: keep`, aucun hook ne tourne, ceux du projet compris (ADR-0033). Sous une fiche d'agent, il n'a que les outils de la fiche, et `allowedTools` ne peut pas en ajouter (ADR-0021). Une suite autorisée part sans fiche (ADR-0023). Le chargeur avertit quand le dossier de travail d'une action claude (ou un de ses `add_dirs`) contient `state/` ou `runs/` et que l'action déclare une écriture sans borne (`Edit`, `Write` sans chemin, `Bash` ou `PowerShell` nus) : l'agent pourrait réécrire `autonomie.json` ou des marques. Une suite automatique (ADR-0047) a les mêmes droits que la suite qu'aurait lancée mon clic : un outil d'écriture externe n'y est accordé que si `state/autonomie.json` porte mon accord pour cette action et cet outil, et qu'il est proposable au manifeste. Tout ce qu'une action peut faire en plus se lit donc dans son manifeste et dans sa fiche. iZy OS ne passe aucune option de permission : `bypassPermissions` et `--dangerously-skip-permissions` n'existent pas dans le code.

Règles de Claude Code à connaître pour écrire un manifeste (vérifiées dans sa documentation et sur des runs réels) :

- une écriture limitée à un dossier s'écrit `Edit(specs/**)`. `Write(specs/**)` est ignorée ;
- sous Windows, l'agent passe par l'outil `Bash` ou par `PowerShell`, et une règle `Bash(...)` ne couvre pas `PowerShell` ;
- une règle de commande couvre une commande seule. Une commande composée (`$d = …; …`, `cd x && …`, `Set-Location …; …`) est découpée, et chaque morceau doit être couvert. Vu le 18 novembre 2026 : `cd "<cwd>" && powershell -NoProfile -File scripts/X.ps1 …` passe dans `Bash` avec la règle `Bash(powershell -NoProfile -File scripts/X.ps1 *)`, alors que l'outil `PowerShell` refuse toujours `powershell -File …` (« Command spawns a nested PowerShell process which cannot be validated »), quelle que soit la règle. La consigne de la skill doit donc donner la forme exacte de la commande, et le manifeste la même forme ;
- une règle `ask` du `settings.json` passe avant tout accord, et un `ask` sans réponse est refusé en `claude -p`.

Côté serveur : il n'écoute que sur 127.0.0.1, refuse tout autre en-tête `Host`, refuse les écritures venues d'une autre origine, refuse toute requête de l'API que le navigateur annonce venue d'un autre site (`Sec-Fetch-Site` autre que `same-origin` ou `none`), et ne sort aucun chemin absolu par l'API des actions. Les secrets (en-têtes `Authorization`, clés `token`, `password`, `secret`, `api_key`, identifiants dans une URL) sont masqués dans les étapes en direct et dans la cause d'un run. Le transcript brut et le CR ne sont pas masqués.

## Où sont les fichiers

```
AgenticOS/
  actions.yaml              registre racine
  config.example.yaml       modèle de configuration par utilisateur (à copier dans %USERPROFILE%\.agenticos\)
  providers/brief-matinal/  manifeste et consigne du brief
  prompts/_statut.md        préambule injecté dans chaque consigne
  prompts/_skill.md         consigne commune des skills (aucune question, points à trancher)
  persona.yaml              répliques d'iZy, rechargées à chaud
  sujets/<id>/
    sujet.yaml              le sujet : titre, parcours, liens, statut (créé par `agenticos sujet new`, puis modifié à la main)
    etapes.json             les marques d'étape (écrit par `agenticos sujet marquer` seul, jamais à la main)
  runs/<id>/
    meta.json               état du run (écrit par le worker seul)
    report.md               le CR
    transcript.jsonl        flux brut horodaté (transcript.jsonl.gz après 7 jours, supprimé après 90)
    system-prompt.md        prompt système envoyé (action `skill` seulement)
    claude-debug.log        journal de débogage de claude (seulement avec `claudeDebugLog: true` ; hors rétention)
    prepare/                données écrites par le script de préparation (action avec `prepare`) ; .gz après 7 jours
    retention.json          ce que la rétention a compressé ou purgé (écrit par agenticos prune seul)
    marks.json              lecture, refus et mesure de qualité `qualite` (écrit par le serveur seul)
    reponses.json           brouillon et envoi des réponses aux questions (écrit par le serveur seul)
    stop.request            demande d'arrêt
  state/
    serveur.out.log, serveur.err.log, serveur.pid
    autonomie.json          niveaux d'autonomie, accords d'outils et pause (écrit par `agenticos autonomie` seul)
    cloud/<action>.json     paquet d'un run cloud, lu par la routine claude.ai (écrit par `agenticos cloud paquet` seul)
    cloud/<action>.routine.json  corps de la routine à créer sur claude.ai (écrit par `agenticos cloud preparer`)
    claude-auth-debug.log   journal de débogage de la sonde du login (seulement avec `claudeDebugLog: true` ; .old au-delà de 1 Mo)
```

Un run s'appelle `AAAAMMJJ-HHmmss-<action>-<4 hex>`, à l'heure locale. Tout le dossier est synchronisé par OneDrive ; `runs/`, `sujets/` et `state/` sont hors Git. Un run venu d'un autre PC s'affiche ici, mais ne s'arrête pas et ne se continue pas : les sessions Claude restent sur la machine qui les a créées.

### Rétention des runs

Les transcripts et les extraits Jira pèsent l'essentiel de `runs/` (mesure du 24 novembre 2026 : 50 Mo sur 53 pour 66 runs ; environ 200 Mo par mois attendus avec les routines de M9). La rétention les allège sans perdre l'historique (ADR-0028) :

| âge du run | transcript | dossier `prepare/` | `report.md`, `meta.json`, `marks.json` |
|---|---|---|---|
| moins de 7 jours | tel quel | tel quel | gardés |
| 7 jours et plus | compressé en `transcript.jsonl.gz` | chaque fichier compressé en `.gz` | gardés |
| 90 jours et plus | supprimé | supprimé | gardés à vie |

- L'âge se compte depuis la fin du run (`endedAt`), à défaut depuis sa création (et jamais avant l'heure qui figure dans son identifiant). Un run en cours, un run au `meta.json` illisible, un run d'un autre PC, un run daté dans le futur (horloge), un run dont `prepare/` est un lien ou une jonction et le run d'origine d'une suite qui tourne ne sont jamais touchés ; le CR dit combien et pourquoi.
- Rien ne change à l'écran pour un run compressé : le journal du run, ses étapes et le transcript brut s'affichent comme avant. Après 90 jours, le run reste dans l'historique avec son CR ; à la place du journal, une ligne dit « Journal détaillé purgé le … ».
- **Continuer un run de plus de 7 jours** : `agenticos continue` (ou le bouton) décompresse d'abord le dossier préparé du run d'origine, puis lance la suite avec les mêmes droits. Si un fichier ne peut pas être décompressé (illisible, plus de 64 Mo une fois décompressé, ou absent de la liste tenue par la rétention), la suite est refusée avec la raison, sans run créé. Au-delà de 30 jours, la session Claude n'existe plus : la suite est refusée de toute façon.
- **Commande** : `node src/cli.ts prune --dry-run` montre ce qui serait fait (runs, fichiers, octets en jeu) sans rien écrire ; `node src/cli.ts prune` le fait et résume les octets gagnés. Code 0 si tout est fait, 1 sinon, avec `STATUT: PARTIEL` et la raison : un fichier n'a pas pu l'être (verrouillé par OneDrive par exemple : il reste intact et la passe suivante le reprend), une autre passe tourne déjà (une seule à la fois), ou plus de 200 runs seraient purgés d'un coup (rien n'est supprimé : vérifier l'horloge et les seuils, puis `prune --max-deletes <N>` si c'est voulu). Une passe ne bloque jamais un lancement : la file reste libre entre deux fichiers.
- **Chaque nuit** : l'action `prune-runs` du registre racine lance la même commande par `agenticos run`, donc avec un CR dans l'historique (« Rétention des runs »). La tâche planifiée se crée une fois, sans élévation :

  ```powershell
  scripts\Install-RoutineTask.ps1 -TaskName prune -Action prune-runs -At 03:00
  ```

  Un PC éteint à 3 h lance la passe au démarrage suivant. `-WhatIf` montre la tâche sans l'enregistrer, `-Uninstall` la retire.
- **Réglage** : `retentionCompressAfterDays` (7) et `retentionDeleteAfterDays` (90) dans la [configuration](#configuration-par-utilisateur), en jours entiers de 1 à 3650.

### Le toast Windows

Quand un run finit autrement que par `OK`, Windows affiche une notification en bas à droite, même si le dashboard est fermé. Elle porte le nom de l'action, le statut et la cause, puis la phrase de résultat de l'agent quand il en a écrit une. Un run `OK` n'a de toast que s'il porte une phrase : « Terminé : » suivi de la phrase. Un clic ouvre le détail du run dans le navigateur, sur `http://127.0.0.1:4680/runs/<id>`. Il faut que le serveur tourne pour que la page s'affiche ; le toast, lui, n'en a pas besoin.

- Les statuts `PARTIEL`, `PANNE`, `A_VALIDER`, `A_REPONDRE`, `INCONNU`, `ECHEC` et `TIMEOUT` en produisent un, et `OK` quand le run porte une phrase. Pas `ARRETE` : un run que tu arrêtes toi-même ne te notifie pas. La lecture de la to-do reste muette quand elle réussit, même avec une phrase.
- Les runs planifiés comme les runs manuels : c'est le process qui porte le run qui l'émet, pas le serveur. Exception : un run orphelin (son process est mort sans statut) n'a plus personne pour l'émettre ; le serveur le fait quand il le voit passer en `ECHEC`, une seule fois, y compris pour un orphelin clos à son démarrage.
- Le toast s'affiche sous le nom « Windows PowerShell », parce qu'iZy OS n'a pas d'identité d'application propre. C'est normal.
- Un toast qui échoue ne change rien au run. La raison est dans `runs/<id>/toast.log` ou dans la ligne « toast Windows » du transcript.
- Un toast désactivé (`AGENTICOS_NO_TOAST=1`, faux claude, dossier de test) laisse la ligne « toast Windows ignoré : <raison> » dans le transcript. Un run `ARRETE`, ou `OK` sans phrase, n'en laisse aucune.
- Le lien du toast suit `port` de la [configuration](#configuration-par-utilisateur) (4680 par défaut). Un serveur lancé à la main avec `serve --port` sur un autre port n'y est pas : le lien garde le port configuré.
- Pour tout couper : variable d'environnement `AGENTICOS_NO_TOAST=1`. Les tests et le faux claude n'affichent jamais de toast ; `AGENTICOS_TOAST_FORCE=1` lève cette garde pour une vérification à la main.

## Configuration par utilisateur

Ce qui dépend du poste ou de la personne se règle dans un fichier à soi, `%USERPROFILE%\.agenticos\config.yaml` (ADR-0026), jamais dans le code. Sans ce fichier, tout reste à sa place : runs dans `runs/`, état dans `state/`, registre `actions.yaml`, répliques `persona.yaml`, port 4680, recherche habituelle de claude. Trois réglages ont un défaut neutre : le Planificateur ne lit que `\AgenticOS\`, les consignes envoyées à claude parlent de « l'utilisateur », et une action claude sans modèle déclaré ni fiche d'agent part en Sonnet (`defaultModel`).

Pour l'écrire, copier `config.example.yaml` du dépôt à cet emplacement et décommenter les seules clés à changer. Le mien :

```yaml
operatorName: Arnaud
taskFolders: ['\AgentPO\', '\AgenticOS\']
```

| clé | rôle | défaut |
|---|---|---|
| `runsDir`, `stateDir` | dossiers des runs et de l'état du serveur | `runs/`, `state/` de la racine |
| `registry`, `personaFile` | registre racine, répliques d'iZy | `actions.yaml`, `persona.yaml` de la racine |
| `port` | port du dashboard (et du lien des toasts), de 1024 à 65535 | 4680 |
| `subjectsDir` | dossier des [sujets](#suivre-un-sujet) : un sous-dossier par sujet, avec son `sujet.yaml` (chemin absolu ; variable prioritaire `AGENTICOS_SUBJECTS_DIR`). Sans cette clé, chaque copie du code a son propre `sujets\` : un sujet créé depuis une copie n'est pas vu par le serveur d'une autre | `sujets/` de la racine |
| `jiraBrowseUrl` | préfixe d'adresse d'un ticket Jira, `http` ou `https` (`https://exemple.atlassian.net/browse/`) : la clé `IDT-1234` devient un lien vers ce préfixe suivi de la clé | aucun : les clés s'affichent en texte |
| `claudePath` | `claude.exe` à essayer avant la recherche habituelle : lettre de lecteur (`C:\…`), fichier nommé `claude.exe`, ni `.cmd`, ni partage réseau ; absent du disque, l'encadré des problèmes le signale | aucun |
| `taskFolders` | dossiers du Planificateur lus pour « Prochain passage » | `['\AgenticOS\']` |
| `scheduleFolder` | dossier du Planificateur où [`agenticos schedule`](#planifier-une-action) écrit les tâches ; doit figurer dans `taskFolders` (au moins un niveau, jamais la racine) | `\AgenticOS\` |
| `retentionCompressAfterDays`, `retentionDeleteAfterDays` | [rétention des runs](#rétention-des-runs) : jours après la fin d'un run avant la compression, puis la suppression, du transcript et du dossier préparé (1 à 3650) | 7, 90 |
| `defaultModel` | Modèle d'une action claude qui ne déclare ni `model:` ni fiche d'agent : `haiku`, `sonnet` ou `opus` ; `inherit` ne passe aucun `--model`, le modèle de `%USERPROFILE%\.claude\settings.json` s'applique (ADR-0042). Pris par le run suivant tout de suite, par le sélecteur du lanceur au redémarrage du serveur | `sonnet` |
| `autoRunsPerDay` | plafond des runs de déclencheur par jour local, de 0 à 100 ; 0 coupe tout départ de déclencheur. Une valeur écrite mais invalide (négative, au-delà de 100, non entière, texte) vaut 0, avec un avertissement : le garde-fou reste fermé | 10 |
| `claudeDebugLog` | `true` : `claude` écrit son journal de débogage, horodaté à la milliseconde, dans `claude-debug.log` du dossier de chaque run et dans `claude-auth-debug.log` du dossier d'état pour la sonde du login (voir [Quand ça ne marche pas](#quand-ça-ne-marche-pas)). Pris par le run suivant tout de suite, par la sonde au redémarrage du serveur. Plusieurs Mo par run, hors rétention : à couper après la mesure | `false` |
| `operatorName` | nom cité dans les consignes envoyées à claude : « Réponses de… », « un texte de… » et « Note de… » (réponses aux questions), « Autorisation d’iZy OS : X a examiné » et « Précision de… » (autorisation) ; lettres, apostrophe, espace, point et trait d'union, 60 caractères au plus | `l'utilisateur` |
| `cloudDropPage` | adresse `https://claude.ai/artifact/<id>` de la page privée où les routines déposent leurs comptes rendus ([runs cloud](#faire-tourner-une-action-sur-claudeai-poste-éteint)). Absente : déport coupé, ni paquet ni rapatriement | aucune |
| `cloudDrivePath` | chemin du dossier d'état vu depuis la racine du OneDrive, tel que la routine le lit (`Documents/AgenticOS/state`) | déduit de `stateDir` sous `%OneDriveCommercial%`, sinon `%OneDrive%` |
| `cloudConnectors` | connecteurs claude.ai attachés aux routines, par nom d'outil (`Notion: { uuid, url }`) | aucun |
| `cloudEnvironmentId` | environnement cloud des routines (`env_…`) | celui que claude.ai choisit |
| `cloudModelIds` | identifiant complet du modèle par alias, pour le corps d'une routine (le cloud refuse l'alias) | `claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5` |

- Les chemins sont absolus et complets (`'C:\Donnees\runs'`, entre apostrophes). Un chemin écrit ici vaut pour toutes les copies du code du poste ; laissé absent, chaque copie garde sa racine.
- Une variable `AGENTICOS_*` ou une option du CLI (`--registry`, `--port`) passe avant le fichier.
- Une clé invalide ou inconnue est ignorée, avec un avertissement ; un fichier illisible donne tous les défauts, avec une erreur. Rien ne bloque un run. Les deux s'affichent dans l'encadré des problèmes du serveur, source « Configuration », avec la commande qui ouvre le fichier, et sur la console du serveur (`agenticos serve`) ; les autres commandes du CLI n'en écrivent pas.
- Le serveur lit le fichier à son démarrage : après une modification, l'encadré le rappelle, il faut redémarrer la tâche. Un run, lui, prend toujours le fichier du moment. Un fichier enregistré en UTF-16 ou autrement qu'en UTF-8 est refusé : tous les défauts s'appliquent et l'encadré demande de le réenregistrer en UTF-8. Limite : les journaux de `scripts/Start-Server.ps1` restent dans `state\` de la racine, même si `stateDir` est réglé.

## Quand ça ne marche pas

| Symptôme | Cause | Que faire |
|---|---|---|
| Le dashboard ne répond pas, ou encadré « Serveur injoignable » | Tâche arrêtée | `Start-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur`, puis lire `state\serveur.err.log` |
| Encadré « Claude Code · login » | claude déconnecté de claude.ai, login expiré ou par une autre méthode | `claude auth login` dans un terminal Windows ouvert hors de l'app desktop Claude ; l'encadré se met à jour en 5 minutes au plus |
| Avertissement « Claude Code · démarrage » | `claude` met plus de 15 s à répondre à la sonde, ou plus de 60 s : il attend le verrou de `~\.claude.json` tenu par d'autres instances de claude, sur un poste chargé (issue #85) | Ce n'est pas le login. Fermer les sessions desktop inutiles ; pour mesurer, `claudeDebugLog: true` dans la [configuration](#configuration-par-utilisateur), redémarrer la tâche, puis lire `state\claude-auth-debug.log`. Une sonde tuée à 60 s peut laisser un `.claude.json.tmp.*` dans `%USERPROFILE%`, sans effet sur claude |
| Le chrono d'un run tourne sans aucun événement pendant des minutes | `claude` démarre : chargement des plugins, serveurs MCP et hooks SessionStart du profil, plus lent sur une machine chargée (jusqu'à 7 min mesurées le 26 novembre 2026 ; issue #85) | Attendre, ou mesurer : `claudeDebugLog: true`, relancer, puis lire `runs\<id>\claude-debug.log` (les plus longs silences entre deux lignes disent quelle phase bloque) |
| Encadré « Run orphelin » | Le process d'un run est mort sans statut (veille, extinction, process tué) | « Ouvrir le run », lire la cause, Rejouer |
| `port 4680 déjà utilisé` | Le serveur de la tâche tient le port | Arrêter la tâche avant de lancer un serveur à la main |
| Run en ECHEC « claude introuvable » | Claude installé par l'application, invisible des tâches planifiées | Installer Claude Code par `npm install -g @anthropic-ai/claude-code`. Le dashboard le dit avant tout run, dans l'encadré « problèmes côté serveur », avec la commande à copier |
| Pas de « Prochain passage » sur une action planifiée | Le nom de la tâche n'est pas l'id de l'action, ou la tâche est hors des dossiers lus (`taskFolders` de la configuration, `\AgenticOS\` seul par défaut) | Renommer la tâche, ou ajouter son dossier à `taskFolders`. Une lecture en échec s'affiche dans l'encadré, source « Planificateur ». Une tâche illisible (accès refusé) est sautée seule ; le détail est dans `state\serveur.err.log` |
| « Lancement … raté » sur une carte | La tâche a tourné sans qu'aucun run ne suive (script introuvable, session fermée) | Lire l'historique de la tâche dans le Planificateur, puis lancer l'action à la main |
| Un skill finit PANNE ou PARTIEL sur un refus | Une règle d'`allowedTools` ne correspond pas à la commande ou au chemin réels | Lire « Permissions refusées » dans le CR, corriger la règle dans le manifeste, Rejouer |
| Un skill finit INCONNU | La ligne `STATUT:` manque en tête du CR | Lire le CR (il est entier), puis Rejouer |
| `Lancement impossible : dossier introuvable` | Un dossier d'`add_dirs` n'existe pas | Corriger le chemin ou le paramètre |
| PANNE « préparation : code de sortie 1 » | Le script de préparation a échoué (jeton Jira absent ou expiré, Jira injoignable) | Lire « Erreurs de la préparation » dans le CR et le dossier `prepare/` du run, réparer, Rejouer |
| PANNE « préparation : délai de 10 min dépassé » | Le script n'a pas fini à temps | Augmenter `prepare.timeout`, ou chercher ce qui bloque |
| `brief-etat` en PANNE « ArtifactData introuvable » | En `claude -p`, les outils Artifact sont coupés par défaut | Corrigé le 20 novembre : le runner les allume quand l'action en déclare un dans `allowedTools`. Rejouer |
| `audit-hygiene` finit PARTIEL | La consigne demande d'écrire dans `journal/routines/` | Attendu jusqu'à la bascule (M5) |
| CR en style télégraphique | Run antérieur au 26 novembre 2026, ou action en `hooks: keep` : les hooks de mon profil (caveman) tournent dans le run | Depuis ADR-0033, un run part sans hooks. Un style de CR se demande dans les consignes du fournisseur |
| Run lancé avant le 26 novembre 2026 : le chrono tourne longtemps sans aucune étape | claude démarrait avec les hooks du profil sur un poste chargé (jusqu'à 7 min mesurées ; issue #85) | Depuis ADR-0033, l'écran dit « claude démarre » et les hooks sont coupés. Si c'est encore lent : `claudeDebugLog: true` et lire `runs\<id>\claude-debug.log` |
| Process encore vivant après Stop | Process hors de l'arbre du runner | Le tuer à la main |
| Une action disparaît quelques secondes | Manifeste en cours d'édition | Finir l'édition, la liste se met à jour seule |
| Code modifié sans effet | Le serveur ne recharge pas son propre code | Redémarrer la tâche |
| Encadré « Configuration » | Clé invalide ou inconnue, fichier illisible, ou fichier modifié depuis le démarrage du serveur | Corriger `config.yaml` (la commande pour l'ouvrir est dans l'encadré), puis redémarrer la tâche |
| « Continuer indisponible » | Session expirée, autre PC, dossier de travail changé | Rejouer |
| Pas de bouton « Collecter le contexte » sur la fiche d'un sujet | Aucune action du registre ne déclare `fournit: pieces` (l'action `collecte-contexte` d'AgentPO manque ou est écartée), ou le sujet est clos | Lire l'écran Actions et l'encadré du registre ; rouvrir le sujet (`statut: actif` dans `sujet.yaml`) |
| Le geste sur les pièces répond « pieces.json illisible » (503) | Le fichier de décisions du run est tronqué ou modifié à la main | Supprimer ou corriger `runs\<id>\pieces.json`, recharger la page : tout redevient à trancher, rien n'est jamais écrasé |
| Avertissement « Runs cloud » : aucun rapatriement réussi depuis 48 h | La tâche `\AgenticOS\cloud-rapatrier` ne tourne plus, ou `claude` a perdu le login claude.ai (connecteurs coupés) | **Rapatrier** depuis l'Historique, puis lire le CR du run ; si le login manque, `claude auth login` dans un terminal ouvert hors de l'app desktop Claude |
| Avertissement « Runs cloud » : aucune routine « iZy OS · <action> » | La routine n'existe pas sur claude.ai, ou porte un autre nom | Suivre les trois gestes du bloc « Routine cloud » de la fiche de l'action, puis **Rapatrier** |
| Run cloud PANNE « dépôt absent » | La routine a tourné sans déposer (connecteur refusé, délai, erreur) | Ouvrir le lien du journal du passage, dans le CR, sur claude.ai |
| Run cloud PANNE « dépôt écarté » | Le document déposé est hors forme ou dépasse 320 Ko (CR de plus de 256 Ko, par exemple) | Lire la raison dans le CR ; ouvrir le dépôt dans la page de dépôt sur claude.ai, puis relancer l'action en local si besoin |
| Rapatriement PARTIEL « rapatriement en échec » | Un dépôt n'a pas pu devenir un run (registre illisible, `runs/` illisible, action retirée) | Lire la section « Rapatriements en échec » du CR, corriger, puis **Rapatrier** : un dépôt déjà rapatrié n'est pas relancé |
| Avertissement sur la fiche : « Une tâche du Planificateur lance aussi cette action » | Une tâche locale est restée en place après le passage au cloud | La supprimer dans « Planification », sur la fiche de l'action |
| Pas de toast Windows après un run en échec | Assistant de concentration actif, toasts de « Windows PowerShell » coupés, ou `AGENTICOS_NO_TOAST=1` | Lire `runs/<id>/toast.log` et la ligne « toast Windows » du transcript, puis les réglages de notifications de Windows |

## Ce qui n'est pas encore là

- Les propositions sur Jira : seul `product-spec` déclare un outil proposable (`createJiraIssue`, prouvé le 23 novembre 2026 : 10 tickets créés sur 12). Les liens entre tickets n'ont pas encore d'outil proposable.
- AgentQA : `qa-testabilite` a fait ses deux premiers runs réels le 23 novembre 2026 (OK, aucun refus de permission). `qa-conception` et `qa-jeux-de-donnees` suivront, chacune après la preuve de la précédente (#26). Un run joue le chef pour une étape de la chaîne du lot 1, finit en `OK` et rend ses questions dans une section « À trancher par Arnaud ». Je les reprends dans le panneau de réponse ou, pour une relance libre, par Continuer ; ni l'un ni l'autre n'enchaîne sur l'étape suivante.
- Le lien « CR suivant non lu » depuis le détail d'un run (M5).
- La qualité : « Candidate à l'automatique » n'est qu'un repère : la promotion d'une action en automatique et la réinjection des motifs côté fournisseur restent à faire (M8).
- M5, basculer : routines AgentPO passées à `agenticos run` (24 novembre 2026), journal hérité retiré (30 novembre). Les toasts Windows, le prochain passage et le dernier résultat des tâches planifiées sont livrés ; reste le critère de sortie, deux semaines d'usage.
- Sans jalon : purge des transcripts après 90 jours, scripts Python (le runner n'accepte que `.ps1` et `.exe`).

Le détail est dans `docs/roadmap.md` et `docs/PRD.md` ; les décisions d'architecture dans `docs/adr/`.

## Lexique

- Action : ce qu'iZy OS sait lancer, déclaré dans un manifeste.
- Runner : la manière d'exécuter une action (`claude`, `script`, `cloud-trigger`).
- Run : une exécution d'une action, rangée dans `runs/<id>/`.
- Run cloud : un run fait sur claude.ai par une routine, poste éteint, puis rapatrié dans `runs/<id>/` comme un run lancé ici.
- CR : compte rendu d'un run, le fichier `report.md`.
- Statut : verdict de l'agent ou état technique du run.
- Fournisseur : le projet qui possède des actions et leurs consignes (AgentPO en premier).
- Manifeste : fichier YAML qui déclare des actions. Le registre est l'ensemble des manifestes lus.
- Skill : une procédure Claude Code. Une action peut en lancer un par son nom (`skill`) ou par son fichier (`skill_file`).
- Aujourd'hui : l'écran d'arrivée (`/`, #48). Ce qui bloque, la route du jour, ensuite.
- Dashboard : l'ancien accueil (`/dashboard`, ancienne « Boîte CR »). Son annonciateur, « En cours », « À relire » (la file des runs finis et non lus), « Pannes » et « À venir » disent ce qui tourne, ce qui attend et ce qui va tourner.
- Boîte CR : ancien nom du Dashboard et de sa zone « À relire ».
- Annonciateur : la rangée de cinq voyants en haut du Dashboard.
- Attentes : les endroits hors d'iZy OS où quelqu'un attend ma réponse, lus par l'action qui porte `fournit: attentes`.
- Lancement : la fiche d'une action, avec ses paramètres, son pré-vol et son bouton de lancement.
- Pré-vol : les vérifications affichées avant un lancement ; elles informent, le serveur tranche.
- Enregistreur : la frise des étapes d'un run, un trait par appel d'outil.
- Relevé : la grille de l'Historique, une colonne par jour et une case par run.
- iZy : le petit robot, en grand sur l'accueil et en miniature dans la barre haute, qui montre l'état de l'outil et commente les événements.
- Proposition : une écriture qu'un agent décrit au lieu de la faire, et que j'accorde ou non.
- Mesure de qualité : le verdict de mon geste sur le travail d'un agent (tel quel, retouché, rejeté), noté dans le `marks.json` du run décidé. Les jauges et le tableau de l'écran Qualité se calculent à la lecture depuis ces marques.
- Tel quel, retouché, rejeté : les trois verdicts d'une décision. Tel quel : accepté sans rien changer ; retouché : accepté avec une précision ou en partie ; rejeté : refusé.
- D'affilée : le nombre de décisions « tel quel » de suite d'une action ; à 5, elle est « candidate à l'automatique » (un repère, sans effet).
- Sonde : une action en lecture seule qui relève des événements et dont iZy OS lance les suites (table `declenche`, bloc `evenements`). Sa page dit ce qui est parti dans « Déclenchements ».
- Brouillon : le résultat d'un run d'une action `fournit: brouillon`, à relire (« Relu » ou « Classer »).
- Sujet : un travail suivi dans la durée (une évolution, une demande, un bogue), un dossier `sujets/<id>/` avec son `sujet.yaml`. Il rassemble ses liens et ses runs.
- Parcours : l'enchaînement d'étapes d'un sujet, déclaré par le fournisseur dans son manifeste (bloc `parcours`).
- Étape : un maillon du parcours ; elle lance une action ou, sans action, sert de jalon.
- Jalon : une étape sans action, que je franchis moi-même (Ready, Livré) ; une étape dont l'action est introuvable le devient aussi, avec un avertissement.
- État d'une étape : à faire, en cours, fait, à reprendre ou sans objet, calculé par le serveur depuis le dernier run de l'étape et sa marque.
- Marque d'étape : « fait » ou « sans objet » posée à la main sur une étape, écrite par `agenticos sujet marquer` dans `etapes.json`. Entre une marque et un run, le plus récent l'emporte.
- Repère : l'étape « fait » dont l'événement est le plus récent ; l'étape suivante se cherche à partir d'elle.
- Rattachement : le lien entre un run et un sujet. Explicite (`--sujet`, champ du lancement), hérité (Rejouer, Continuer) ou déduit (clé Jira d'un paramètre, jamais écrit).
- Pièce proposée : un lien que l'agent de collecte propose de joindre à un sujet. Elle reste à trancher jusqu'à mon geste : jointe, écartée ou refusée (et alors toujours à trancher). Les décisions vivent dans le `pieces.json` du run.
- To-do Notion : la liste de mes items de la roadmap Notion, lue par l'action qui porte `fournit: todo`. Gardée en cache dans le dossier du dernier run réussi.
- Suite : run créé par « Continuer » ou par « Autoriser et continuer », dans la même session Claude.
- Relance : run créé par « Rejouer ».
