# Répondre aux questions d'un agent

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

## Envoyer les questions à une autre action

Quand les questions d'un agent portent sur un autre livrable que le sien (la spec d'un ticket, par exemple), je les envoie à l'action qui peut y répondre. Sur le compte rendu du run qui pose les questions, le bouton « Envoyer à… » vient après « Rejouer », « Continuer » et « Autoriser et continuer ». Il ouvre un panneau sur place, comme la consigne de « Continuer ». Le run qui envoie reste l'origine ; le run qui reçoit s'appelle la cible.

**Quand le bouton apparaît.** Il apparaît quand le run porte au moins une question exploitable. Quand aucune action ne peut recevoir les questions, il reste visible mais grisé, avec sa raison écrite. Un run sans question exploitable ne le montre jamais.

**Ce qui part.** Le panneau compte les questions, les brouillons et le sujet hérité, puis liste les questions repliées avec mes réponses. Il n'affiche pas le texte qui partira : je le lis ensuite dans la fiche de la cible. J'envoie toutes les questions encore ouvertes, sans en choisir, avec leurs réponses, leurs commentaires et la note du brouillon. Une question déjà traitée par un envoi validé ne repart pas. La cible reprend le sujet du run d'origine ; le panneau ne me demande aucun sujet. Le texte fait 64 Ko au plus. Au-delà, l'envoi est refusé et le dit.

**Le verrou.** Tant que l'envoi est en cours ou attend ma validation, « Envoyer à… » et l'écran de réponse du run d'origine sont grisés, avec un lien vers la cible. « Continuer » reste libre. Le verrou tombe quand je valide la révision, quand je la classe, ou quand la cible finit en `ECHEC`, `TIMEOUT` ou `ARRETE` : l'envoi se rouvre alors.

**Valider ou classer la révision, sur la cible.** La cible affiche « Valider la révision » et « Classer », puis « Annuler » dès que l'un des deux est posé. « Valider la révision » ferme les questions que la cible déclare traitées, pour toute sa chaîne. Il n'est possible que si la chaîne est finie sans échec et si l'envoi est le dernier de son origine. « Classer » refuse la révision et rouvre l'envoi, sans rien fermer ; il attend qu'aucun run de la chaîne ne tourne. « Annuler » retire ma décision. Les boutons sont sur chaque run de la chaîne, mais ils agissent toujours sur sa racine. Une cible finie sans décision reste dans la boîte CR jusqu'à l'un des deux boutons. « Rejouer » est grisé sur une cible, avec sa raison ; « Continuer » reste permis.

**Ce qui revient sur le run d'origine.** Après validation, les questions traitées vont dans le repli « Questions traitées », avec le résumé de la cible et « Voir la révision ». Les autres redeviennent répondables, avec le repère « envoyée à <run>, non traitée ». Mon brouillon est gardé. Si le run d'origine est `A_REPONDRE` et qu'il reste des questions, il revient dans la boîte CR. Après un classement, les questions restent ouvertes, et « Envoyer à… » repart.

**La limite.** Une réponse envoyée depuis l'écran de réponse et un « Envoyer à… » lancés au même moment peuvent partir tous les deux. La cible et la suite font alors le même travail deux fois. Aucun fichier n'est abîmé. Un brouillon modifié après l'envoi n'est pas renvoyé : il part au prochain envoi.

---
[Sommaire](../guide-utilisateur.md)
