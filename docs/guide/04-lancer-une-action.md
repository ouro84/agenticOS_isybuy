# Lancer une action

Par le dashboard. Écran Lancer (`/actions`) : choisir l'action dans la liste ouvre son panneau Lancement. Il se lit de haut en bas : le titre et la première phrase de ce que fait l'action (« Plus » déplie le reste), l'exécutant en clair (« Skill : `product-spec` », « Script », « Consigne ») et le dernier résultat, lien vers son CR ; puis les paramètres, le sujet (facultatif) et les pièces jointes, « Avant de lancer », le bouton **Lancer** et enfin les **Options**, repliées. On remplit les paramètres, puis « Lancer » (ou `Ctrl+Entrée` depuis un champ). Un paramètre `string` donne une ligne, `text` une zone de cinq lignes, `path` une ligne à chasse fixe ; chaque champ dit s'il est obligatoire ou facultatif ; une action sans paramètre le dit (« Aucun paramètre à remplir »). Quand un paramètre a un motif (une clé `IDT-15968` par exemple), le panneau Lancement l'affiche et refuse une valeur qui ne le respecte pas. Une fois le lancement accepté, le dashboard ouvre le run.

Le bouton **Lancer** est toujours plein, même quand « Avant de lancer » signale un point. À côté, une ligne dit ce qui tournera et la place libre : « modèle Sonnet · 1 agent sur 3 au travail ». Le modèle est le choix du lancement s'il y en a un, sinon le défaut de l'action (« modèle de la fiche d'agent », « modèle de Claude Code »).

Les **Options**, repliées, disent dans leur ligne ce qu'elles tiennent : modèle, autonomie, planification (ou routine cloud), qualité sur 30 jours, identifiant. Ouvertes, elles donnent dans cet ordre la rangée **Modèle**, le bloc Autonomie, le bloc Planification (voir « Planifier une action ») ou la routine cloud, le bloc Qualité de l'action (voir « Voir la qualité de mes agents »), puis l'identifiant de l'action en chasse fixe, son fournisseur et sa fiche d'agent.

Pour une action claude, la rangée **Modèle** est préréglée sur le défaut de l'action, marqué « défaut » : le `model:` du manifeste, « Fiche d'agent » quand l'action tourne sous une fiche, sinon le modèle par défaut de la configuration (`defaultModel`, Sonnet sans réglage), ou « Claude Code » avec `defaultModel: inherit`. Haiku, Sonnet ou Opus s'y choisissent pour ce run seulement : Rejouer et les suites (Continuer, Autoriser et continuer) gardent ce choix, les runs planifiés gardent le défaut. Laisser le défaut n'envoie aucun choix. En ligne de commande : `agenticos run <action> --modele opus`.

Pour une action qui déclare `contexte_sujet`, quand j'ai choisi un sujet, le bloc **Pièces jointes à transmettre** apparaît replié, en une ligne qui résume la sélection (« Aucune cochée sur 10 », ou « 2 cochées sur 10 : cahier.pdf, verbatims.csv ») ; « Choisir » le déplie. Il liste alors les liens puis les fichiers du sujet, chacun avec sa case, dans une liste de huit lignes environ qui défile. **Aucune case n'est cochée au départ** : rien ne part tant que je n'ai pas coché. Dès huit pièces, un champ filtre la liste par nom ou adresse (sans casse ni accents, Échap l'efface) ; les pièces cochées restent visibles, et « Tout cocher » devient « Cocher les affichées ». « Tout décocher » vide la sélection, et changer de sujet aussi. Depuis la frise d'un sujet qui a des pièces, « Lancer… » ouvre ce formulaire au lieu de lancer directement. Un sujet sans pièce le dit, avec un lien vers sa fiche. Le bloc n'existe pas pour une action sans `contexte_sujet`, ni sans sujet choisi. Si les pièces du sujet ne se lisent pas, le bloc le dit et le run part sans pièce. Au lancement, la requête ne porte la liste des pièces que si au moins une case est cochée. Rejouer reprend les pièces du run d'origine, et le formulaire ouvert depuis un run rejoué les coche d'avance : je peux les changer. Une pièce qui n'existe plus est signalée sous la liste, et pas cochée. Continuer et Autoriser et continuer reprennent les pièces du run d'origine. En ligne de commande : `agenticos run <action> --sujet <id> --piece=pj:<nom> --piece=lien:<url>`, option répétable, valeur collée.

**Avant de lancer** (l'ancien pré-vol) relit la saisie à chaque frappe et ne montre que ce qui mérite attention ; quand tout va bien, la section n'apparaît pas. Il signale : un paramètre obligatoire vide, une valeur hors de son motif, un doublon (un run de l'action déjà en cours ou en file, un passage planifié dans moins de 2 h, ou, pour une action sans paramètre, un run de moins de 2 h), aucun créneau libre (« le run attendra en file ») et un passage planifié manqué (code du Planificateur, aucun run n'a suivi). Il informe sans bloquer : c'est le serveur qui refuse un doublon ou une valeur invalide.

Par la palette. `Ctrl+K`, quelques lettres (la recherche ignore accents et casse, et porte sur le libellé, l'id, le fournisseur et la description), `Entrée` pour lancer. Une action sans paramètre obligatoire part tout de suite ; sinon la palette ouvre son formulaire. `Maj+Entrée` ouvre le formulaire même quand le lancement direct est possible. Le groupe « Ouvrir un CR » liste les 20 derniers runs et cherche côté serveur dès deux caractères.

Dans le groupe « Lancer », la description de l'action (si elle en a une) remplace « fournisseur · identifiant » sur la seconde ligne. Le groupe « Runs » ouvre `/runs` déjà filtré : « Pannes des 7 derniers jours », « CR non lus » et « En cours ». Les décisions en attente ont leur entrée « À décider », dans le groupe « Écran », qui ouvre la vue À décider. La borne des 7 jours se calcule à l'ouverture de la palette.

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

---
[Sommaire](../guide-utilisateur.md)
