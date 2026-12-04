# La sonde d'agenda : les rituels préparés d'avance

La sonde d'agenda lit mon agenda Outlook et fait préparer le support de mes rituels avant la réunion (ADR-0054, issue #47). C'est une action sonde d'AgentPO, en Haiku, avec la seule recherche dans l'agenda, en lecture : elle ne lit ni le corps des invitations ni leurs pièces jointes, et n'envoie rien.

- **Ce qu'elle relève.** Les réunions du jour pas encore commencées et celles du prochain jour ouvré dont le titre est celui d'un rituel retenu : suivi QA de release, sprint review, sprint planning (une ligne par équipe, OT et RAS). Pas le daily ; pas les réunions annulées ni celles que j'ai refusées. Les points avec les parties prenantes viendront plus tard.
- **La clé.** Un événement par rituel et par jour : `suivi-qa:2026-12-08`. Une réunion déplacée dans la journée ne relance rien ; déplacée à un autre jour, une nouvelle préparation part pour ce jour, et l'ancien brouillon reste dans la file, à classer.
- **Ce que je reçois.** Le run de préparation du rituel, en Sonnet, finit dans « Brouillons » avec son échéance (« pour demain »), en général la veille de la réunion. Quand j'organise la réunion, il rend aussi un support `.pptx` sur le gabarit du release pick. Le sprint planning garde ses deux temps : le premier run me demande si la sélection est bonne (groupe « Questions »), la suite produit le support.
- **Planification.** Depuis la fiche de la sonde : toutes les 3 heures de 08:00 à 17:00, jours ouvrés (`agenticos schedule set sonde-agenda --modele toutes-les-n-heures --heures 3 --debut 08:00 --fin 17:00 --jours ouvres`). Une réunion calée tard la veille est rattrapée au tour de 17:00.
- **Garde-fous.** Ceux de la sonde Jira : pause autonome, plafond du jour, clé déjà vue. Une action visée par une sonde ne peut pas proposer d'écriture (pas de `proposable_tools`) : rien d'automatique n'écrit dans Notion, Jira ni Outlook. La sonde elle-même ne peut ni lancer de commande, ni écrire un fichier, ni aller sur le Web, ni lancer de sous-agent, même si les réglages du poste autorisent des commandes : iZy OS les lui interdit au lancement, sauf ce qu'elle déclare.

**Ce qu'il faut savoir avant de la mettre en route.** La sonde lit des textes Jira que d'autres ont écrits : une injection dans l'un d'eux peut lui faire annoncer des événements qui n'existent pas encore, dont les clés sont alors consommées pour 90 jours (le vrai événement, plus tard, sort « doublon »). Les actions qu'elle déclenche lisent le même texte : une action cible d'une table `declenche` ne doit porter aucun outil d'écriture externe. L'OS ne connaît pas les outils d'un fournisseur, c'est à lui de le tenir ; je relis les `allowedTools` des cibles avant la première planification.

---
[Sommaire](../../guide-utilisateur.md)
