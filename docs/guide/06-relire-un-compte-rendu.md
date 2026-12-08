# Relire un compte rendu

Le CR est le fichier `report.md` du run : un en-tête (action, paramètres, statut, cause, début, durée, coût, session) puis le message final de l'agent, rendu sans HTML brut. Au-delà de 1 Mo, le corps est tronqué et une note le dit. À l'écran, le panneau « Compte rendu » ne montre que le message : l'en-tête est dans le repli « Détails techniques », sous « Métadonnées du compte rendu », et le statut est sur le tampon du bandeau. Un bloc de code de plus de six lignes s'affiche replié, en une ligne (« Bloc de code, 24 lignes (json) ») qui s'ouvre au clic ou au clavier ; un bloc `copier` ne se replie jamais.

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

## Les runs lus d'office

Certains runs n'apprennent rien quand tout va bien. iZy OS les compte lus dès leur fin, sans que j'aie à les ouvrir (ADR-0061) :

- les lectures de routine réussies : to-do, agenda, attentes (OK ou PARTIEL) et rapatriements cloud (OK) ;
- en `OK` seulement : les sondes (`sonde-agenda`, `sonde-jira`…) dont aucun départ n'a échoué, la maintenance d'iZy OS (`sante-connecteurs`, `prune-runs`, `cloud-paquet`…) et les relevés de suivi.

Ils n'entrent pas dans « À relire », ne font ni toast ni son, et ne comptent pas parmi les non-lus. Dans l'historique, ils s'affichent lus ; au survol du libellé, l'infobulle dit « Lu d'office » et la raison. Sur la page du run, la barre de lecture affiche « Lu d'office ».

Tout le reste reste visible : une sonde ou une maintenance en PARTIEL, en panne ou en échec, et une sonde dont un départ est en erreur ou refusé (plafond, pause). Les runs lancés par une sonde et les gestes automatiques se lisent comme tout run.

Pour revoir un tel run dans « À relire », j'ouvre sa page et je clique « Marquer non lu » : ma marque l'emporte sur la règle, jusqu'à ce que je le marque lu.

## iZy, le son et les toasts

Par défaut, iZy est le petit robot à visière ; il peut prendre les traits d'un autre avatar (voir « Choisir l'avatar d'iZy » plus bas). Sur l'Accueil, il est en grand en tête de page, avec sa bulle ; ailleurs, il est en miniature à droite de la barre haute. Il apparaît aussi sur l'écran Run (carte iZy en direct, bandeau de fin) et dans les toasts. Il a six états, qui se lisent à sa forme (sans compter sur la couleur), et le nom de l'état est écrit à côté (« iZy · au travail ») :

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

- un toast apparaît en bas à droite, avec iZy dans l'état de l'événement, le statut, la phrase de résultat de l'agent (sinon la cause ou la durée), un bouton (« Ouvrir le CR », ou « Décider » pour un CR à valider) et une croix. Il reste de 4 à 12 secondes selon le statut (OK 6 s, ARRETE 4 s, panne 12 s), en pause au survol et au focus ; trois toasts au plus, le plus récent en haut. `Alt+O` ouvre le dernier, `Échap` ferme celui qui a le focus. Un lecteur d'écran les annonce poliment, sans couper une lecture en cours, même pour une panne ;
- si le son est activé, une sonnette discrète retentit, un seul onglet sonne même si plusieurs sont ouverts ;
- le titre de l'onglet porte le nombre de CR à relire ;
- si l'onglet était caché, aucun toast ne s'affiche : une lampe sarcelle s'allume sur l'angle de l'icône de l'onglet (le logo iZy OS, plaque sarcelle et « Z »), et s'éteint quand je reviens.

Si le détail du run est déjà ouvert, pas de toast : le tampon du statut se pose sur le bandeau de fin. Si l'onglet était caché, un seul toast de synthèse attend au retour. Le son ne joue qu'après un premier clic dans la page (règle des navigateurs), et le menu d'iZy le dit.

**En décembre, iZy porte sa tenue de Noël.** Du 1er au 31 décembre, à l'heure du navigateur, la tenue est active par défaut. Hors décembre, rien de ce qui suit n'apparaît, et la case du menu d'iZy n'existe pas. Elle tient en quatre gestes :

- **Le bonnet.** Un bonnet rouge à pompon crème remplace l'antenne d'iZy, dans ses six états. Il suit sa pose et ne bouge pas tout seul. Hors ligne, le rouge s'éteint ; l'état se lit toujours à la forme, pas à la couleur.
- **La guirlande.** Une guirlande d'ampoules pend sous la barre haute, sur tous les écrans : cinq festons, des ampoules aux couleurs des statuts (sans rouge). Elle est statique, sans clic, et ne s'affiche qu'en décembre.
- **La neige à l'inbox zero.** Quand « À relire » s'affiche vide (ouverture de l'Accueil, ou passage de non vide à vide), une chute de flocons tombe une fois, pendant 4 secondes au plus : 30 flocons, ou 20 sur une fenêtre de 600 px de large ou moins. Elle ne revient pas tant que la boîte reste vide au fil des relectures, ne capte aucun clic, et passe sous les toasts et la palette. Rien ne tombe quand le système demande de réduire les animations.
- **Les répliques de saison.** Cinq événements (un run OK, un lot terminé, l'inbox zero, le début de journée avec ou sans CR) mêlent des répliques de fête à leurs répliques habituelles : environ quatre tirages sur dix (0,4 par défaut, réglable dans `persona.yaml`). Jamais sur une panne, jamais quand iZy est hors ligne, et pas non plus quand un lot mêle un statut autre que OK. Elles se réécrivent dans `persona.yaml` comme les autres, rechargées à chaud.

Pour tout couper, une seule préférence, « Tenue de Noël ». Dans le menu d'iZy (un clic sur iZy), elle se règle par « Activée » ou « Coupée » ; la même commande est dans la palette (`Ctrl+K`, « Mettre la tenue de Noël » ou « Ranger la tenue de Noël », à chercher par « noel », « bonnet » ou « neige »). « Coupée » retire le bonnet, la guirlande, la neige et les répliques de saison, et rien d'autre ne change. Le réglage reste dans le navigateur : il revient tel quel l'année suivante.

---
[Sommaire](../guide-utilisateur.md)
