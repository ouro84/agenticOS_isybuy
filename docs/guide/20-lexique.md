# Lexique

- Action : ce qu'iZy OS sait lancer, déclaré dans un manifeste.
- Runner : la manière d'exécuter une action (`claude`, `script`, `cloud-trigger`).
- Run : une exécution d'une action, rangée dans `runs/<id>/`.
- Run cloud : un run fait sur claude.ai par une routine, poste éteint, puis rapatrié dans `runs/<id>/` comme un run lancé ici.
- CR : compte rendu d'un run, le fichier `report.md`.
- Statut : verdict de l'agent ou état technique du run.
- Fournisseur : le projet qui possède des actions et leurs consignes (AgentPO en premier).
- Manifeste : fichier YAML qui déclare des actions. Le registre est l'ensemble des manifestes lus.
- Skill : une procédure Claude Code. Une action peut en lancer un par son nom (`skill`) ou par son fichier (`skill_file`).
- Accueil : l'écran d'arrivée (`/`, ADR-0059). Ce qui bloque, ce qui tourne (« En cours »), ce qui est à relire, les sujets récents, l'agenda du jour et « Ensuite ». Il réunit les anciens écrans « Aujourd'hui » et Dashboard ; `/dashboard` y mène.
- À relire : les comptes rendus finis et non lus, hors des décisions et des pannes récentes. Ancien nom : « Boîte CR ».
- Attentes : les endroits hors d'iZy OS où quelqu'un attend ma réponse, lus par l'action qui porte `fournit: attentes`.
- Lancement : la fiche d'une action, avec ses paramètres, son « Avant de lancer » et son bouton de lancement.
- Avant de lancer : les vérifications affichées avant un lancement (ancien pré-vol) ; elles informent, le serveur tranche.
- Détails techniques : le repli, fermé par défaut, en bas de l'écran d'un run : compteurs, journal des appels d'outils, fiche technique, métadonnées du CR, relances, transcript. Il remplace l'Enregistreur, l'ancienne frise des étapes (#131).
- Barre de gestes : la barre collante au-dessus du CR d'un run fini ; son bouton principal suit le statut.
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

---
[Sommaire](../guide-utilisateur.md)
