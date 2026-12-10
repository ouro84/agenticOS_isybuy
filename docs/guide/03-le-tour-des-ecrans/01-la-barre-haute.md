# La barre haute

Elle reste en haut de chaque page. De gauche à droite :

- la marque « iZy OS » (retour à l'Accueil) ;
- quatre onglets, avec leur nom toujours écrit : **Accueil**, **Lancer**, **Runs** et **Sujets**.
  - « Accueil » (`/`) réunit l'ancien écran « Aujourd'hui » et l'ancien Dashboard.
  - « Lancer » (`/actions`) mène à la liste des actions ; il reste allumé sur la fiche d'une action et sur l'écran Qualité.
  - « Runs » (`/runs`) mène à la liste des runs. Il reste allumé sur le détail d'un run et sur la file des décisions ([À décider](../07-decider-tout-ce-qui-attend-mon-geste.md#décider--tout-ce-qui-attend-mon-geste), `/runs?view=a-decider`). Il porte deux pastilles chiffrées : les runs en cours (bleu, glyphe du statut EN_COURS) et les éléments à décider (magenta, losange). Une pastille à zéro ne s'affiche pas. Un lecteur d'écran lit l'onglet en entier, par exemple « Runs, 1 run en cours, 3 à décider ».
  - « Sujets » mène à la liste des [sujets](../13-suivre-un-sujet/00-suivre-un-sujet.md#suivre-un-sujet) ; il reste allumé sur la fiche d'un sujet et sur son suivi.
- le bouton « Commandes Ctrl K », qui ouvre la palette (`Ctrl+K` depuis n'importe où) ;
- la pastille « Mise à jour », seulement quand une nouvelle version d'iZy OS ou d'un fournisseur attend ; un clic ouvre son panneau ([L'avis de mise à jour](../21-installer-et-mettre-a-jour/04-l-avis-de-mise-a-jour.md)) ;
- iZy en miniature, avec son état écrit à côté (« iZy · au travail »). Un clic ouvre son menu : avatar, bulles, **son de fin de run** (coupé par défaut, volume, test), **thème** (Clair, Sombre ou Système), tenue de Noël en décembre, « Refaire le tour » ([le tour guidé](11-le-tour-guide.md)) et « Ce que j'ai dit ». Sur l'Accueil, la miniature reste dans la barre pour ce menu, mais sa bulle se tait : iZy y parle en grand dans la page.

Les anciennes adresses restent valides, pour les liens déjà écrits (toasts, CR, favoris) : `/historique` mène à `/runs` avec les mêmes filtres, `/decider` à la vue À décider de Runs et `/dashboard` à l'Accueil. Le retour arrière ne repasse pas par l'ancienne adresse.

Ce que la barre ne porte plus : les compteurs « à relire » et « pannes 24 h » (ils sont sur l'Accueil), l'onglet « Run en direct » (la palette garde « Run en cours »), la pastille d'autonomie (elle passe dans la vue À décider), les boutons du son et du thème (menu d'iZy, ou palette : « son », « thème »).

Quand la fenêtre se rétrécit ou que le zoom grossit, la barre se resserre sans déborder. Elle mesure ce qui dépasse et cède, dans cet ordre et seulement ce qu'il faut : la touche « Ctrl K » (le mot « Commandes » reste), les pictogrammes des onglets (leurs noms restent), le nom « iZy OS » (le logo reste), le mot « Commandes » et celui de la pastille « Mise à jour » (leurs pictogrammes restent), et en dernier recours les noms des onglets (le pictogramme reste ; le nom est lu par un lecteur d'écran et s'affiche en infobulle). À 1 440 px, rien ne cède. Sous 1 280 px, le nom de l'état d'iZy disparaît (le robot le montre, et le libellé lu par un lecteur d'écran le garde). Sous 420 px (téléphone), la marque sort de la barre : l'onglet Accueil mène au même endroit.

## Le bandeau des problèmes côté serveur

Quand un problème du serveur bloque un geste, une ligne rouge s'affiche juste sous la barre haute, sur tous les écrans sauf l'Accueil (là, le bloc « Ce qui bloque » porte les mêmes entrées). Elle dit en clair ce qui ne va pas et ce que ça empêche, par exemple « Outlook est déconnecté. Les actions qui passent par Outlook ne peuvent pas tourner. », puis « Et N autres problèmes » s'il y en a plusieurs. Un clic sur « Comment réparer » (ou Entrée au clavier sur la ligne) la déplie :

- la réparation : une commande à copier (bouton « Copier ») quand le serveur en connaît une, par exemple pour `claude` introuvable ou le login perdu, ou un geste en phrase (reconnecter un connecteur dans claude.ai, ouvrir un run orphelin) ;
- le détail technique : la source (Claude Code, Connecteurs, Lancement…), le message exact du serveur (nom d'outil, chemin) et son ancienneté ;
- les points **à surveiller**, qui ne bloquent rien et ne se lisent qu'une fois la ligne dépliée : démarrage lent de Claude, Planificateur illisible, sonde des connecteurs ancienne, répliques d'iZy écartées, run orphelin, réglage ignoré dans la configuration, etc. ;
- le bouton « Relire », qui relit l'état du serveur tout de suite.

Ce qui bloque un geste : le serveur injoignable, `claude` introuvable, le login de Claude Code perdu, un connecteur coupé, un lancement raté, des réponses non enregistrées. Un avertissement (login qui expire bientôt, par exemple) ne bloque jamais. Quand il n'y a que des points à surveiller, la ligne ne s'affiche pas : on les lit dans « Ce qui bloque » de l'Accueil, repliés en bas du bloc. La liste vient de `errors` dans `/api/health`, relue toutes les 20 secondes tant que l'onglet est visible, à chaque reconnexion du flux et par « Relire ». La ligne disparaît seule une fois le problème réglé. Au-delà de 4 entrées, elle dit « Et N autres », le reste est dans `/api/health`.

Ce que le serveur surveille en plus de ses fichiers (#34) :

- **Claude Code · login.** Le serveur demande à claude s'il est connecté (`claude auth status`, aucune requête au modèle), au démarrage puis au plus toutes les 5 minutes. Il lit le même login que les runs à connecteurs claude.ai (`mcp: claudeai`), c'est-à-dire sans le jeton `CLAUDE_CODE_OAUTH_TOKEN`. Erreur si claude n'est connecté à aucun compte, s'il l'est autrement que par claude.ai, si le login a expiré, ou si sa réponse est illisible deux fois de suite ; avertissement quand le login expire dans moins de 3 jours. La réparation est `claude auth login`, à taper dans un terminal Windows ouvert hors de l'app desktop Claude : l'app a son propre login, invisible du serveur. Aucune identité (adresse, organisation) ne sort de la sonde.
- **Claude Code · démarrage.** Avertissement, jamais erreur, quand claude met plus de 15 secondes à répondre à la sonde, ou ne répond pas en 60 secondes. Ce n'est pas le login : `claude auth status` réécrit `~\.claude.json` sous un verrou que toutes les instances de claude se partagent, et sur un poste chargé il attend (mesuré le 26 novembre 2026, issue #85). Les runs démarrent alors lentement eux aussi. Pas de commande de réparation : moins d'instances de claude ouvertes (sessions de l'app desktop), un poste moins chargé ; pour mesurer, `claudeDebugLog: true` dans la [configuration](../17-configuration-par-utilisateur.md#configuration-par-utilisateur).
- **Connecteurs.** Le serveur lit le dernier compte rendu de l'action `sante-connecteurs`, qui essaie Notion, Jira et Outlook chaque matin. Un connecteur coupé bloque ; une sonde jamais passée, trop ancienne ou illisible est à surveiller. Chacun a son geste de réparation.
- **Run orphelin.** Un run dont le process est mort sans écrire de statut (PC éteint, process tué) est clos en `ECHEC` par le serveur, avec la cause (« worker disparu sans statut final », « worker disparu avant le redémarrage »…). Il reste dans les points à surveiller 24 heures, ou jusqu'à ce que tu l'aies lu, avec un bouton « Ouvrir le run » pour le relire puis le rejouer. Un run fini en échec par son propre process n'y figure jamais : il a déjà son compte rendu et son toast.
- **Serveur injoignable.** Si `/api/health` ne répond plus (serveur arrêté, ou erreur 502, 503, 504), la ligne devient « iZy OS ne répond plus. L'écran peut être périmé, et rien ne se lance. » ; dépliée, elle donne la commande qui relance la tâche (`Start-ScheduledTask -TaskPath '\izy-os\' -TaskName serveur`) et l'heure du dernier contact avec le serveur quand la page en a eu un. Elle apparaît au bout de deux échecs d'affilée, à 1,5 s d'écart, pour ne pas clignoter au retour de veille, et la page retente seule. Tant qu'elle est affichée, c'est le seul message de panne : les écrans n'ajoutent pas leur propre encadré. Sur l'Accueil, où la ligne ne s'affiche pas, l'écran dit lui-même qu'il ne joint plus le serveur. Une autre erreur de lecture (un 500 sur une route, par exemple) reste dite par l'écran concerné. Les écrans gardent leur dernière lecture, et la ligne disparaît dès que le serveur répond de nouveau.

L'interface suit le thème clair ou sombre du système. Le menu d'iZy (« Thème ») ou la palette (« thème ») force le clair ou le sombre ; « Système » (menu) ou « Thème : suivre le système » (palette) rend la main à Windows. C'est le navigateur qui garde ce choix.

---
[Sommaire](../../guide-utilisateur.md)
