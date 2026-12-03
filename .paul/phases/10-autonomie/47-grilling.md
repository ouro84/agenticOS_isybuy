# Grilling du 3 décembre 2026 — rituels préparés depuis l'agenda Outlook (#47)

Questions interactives, réponses d'Arnaud. Numéros réservés : D315 à D329, ADR-0054, R173 à R180. Design du 24 novembre 2026 tenu (corps de #47) : agenda lu par un run Haiku ; rituels retenus : point release et suivi QA, planning ou revue de sprint, points parties prenantes ; pas le daily ; support déposé dans « À décider » avant la réunion ; rien n'est envoyé.

#47 réutilise la mécanique de #46 (ADR-0052) : une action sonde chez AgentPO, une table `declenche:` vers les actions de rituel, les départs par le worker sous les garde-fous d'ADR-0050 (pause, clé, plafond), le support rendu en brouillon (`fournit: brouillon`).

## La sonde d'agenda

- **D315** — **Action `sonde-agenda` chez AgentPO** (ADR-0001) : runner `claude`, Haiku, `mcp: claudeai`, un seul outil, `outlook_calendar_search`, en lecture ; aucun droit Bash, aucun outil d'envoi, `outputs: []`. Elle rend un bloc `evenements` ; le worker lance la table `declenche`.
- **D316** — **Clé d'événement** : `type` = le rituel (ligne de la table), `ref` = `cible` = le jour de l'occurrence, `AAAA-MM-JJ` (clé `suivi-qa:2026-12-08`). L'id d'occurrence Outlook est écarté : plus de 150 caractères, avec `+`, `/` et `=`, hors du motif de `ref` (D289, 80 caractères). Une réunion déplacée dans la journée ne relance rien ; déplacée à un autre jour, une nouvelle préparation part sur la nouvelle date, l'ancien brouillon reste à classer. Aucun code nouveau dans l'OS pour la clé.
- **D317** — **Détection** : motifs de titre tenus dans la consigne d'AgentPO, et réunion ni annulée ni refusée par Arnaud. Ni récurrence ni organisateur exigés : un point ponctuel bien nommé compte. Le daily n'a pas de motif.
- **D318** — **Fenêtre** : réunions du jour pas encore commencées et réunions du prochain jour ouvré. Le premier tour qui voit une réunion la prépare : en général la veille, données de la veille.
- **D319** — **Planification** : toutes les 3 heures de 08:00 à 17:00, jours ouvrés (modèle « toutes les N heures dans une plage », ADR-0051), posée par Arnaud depuis la fiche. Tours à 8 h, 11 h, 14 h, 17 h ; une réunion calée tard la veille est rattrapée à 17 h.

## Les actions de rituel

- **D320** — **Table `declenche` de `sonde-agenda`** :
  - `suivi-qa` → nouvelle action `rituel-suivi-qa` (`date: "{{cible}}"`) ;
  - `sprint-review` → nouvelle action `rituel-sprint-review` (`date: "{{cible}}"`) ;
  - `sprint-planning-ot` et `sprint-planning-ras` → `rituel-sprint-planning` existante (`equipe: OT` ou `RAS`, `date: "{{cible}}"`), une ligne par équipe : un gabarit ne connaît que `{{ref}}` et `{{cible}}`, l'équipe se fixe dans la ligne.

  Les deux nouvelles actions : Sonnet, skill `product-rituels`, paramètre `date` facultatif (même motif que les rituels existants), `fournit: brouillon`, aucun `proposable_tools`. `rituel-sprint-planning` gagne `fournit: brouillon` : son premier run finit en `A_REPONDRE` (file des questions), la suite qui produit le support entre dans « Brouillons ». Un run manuel de ces actions entre aussi dans « À décider » (le run porte son rôle, D293).
- **D321** — **Points parties prenantes reportés** : hors de ce lot. Ni action ni motif ; à reprendre avec les titres de réunion réels.
- **D329** — **Support en PPTX quand Arnaud organise** (retour d'Arnaud sur la maquette) : pour chaque rituel dont Arnaud est l'organisateur, le support est un `.pptx` sur le gabarit du release pick, comme le sprint planning. C'est l'action de rituel qui en décide : elle relit déjà la réunion dans l'agenda (étape 1 de `product-rituels`) ; organisateur, elle rend fiche et PPTX, sinon la fiche seule. Même règle pour un run lancé à la main. Suivi QA et sprint review rendent le PPTX d'un coup, sans temps de validation ; le sprint planning garde ses deux temps. Rien ne change dans l'OS ni dans la clé ; côté AgentPO : script de support (sur le modèle de `support_sprint.py`), lecture du gabarit en `add_dirs`, `outputs` en `.pptx`.
- **D322** — **Garde contre l'écriture** : le chargeur refuse une ligne `declenche` dont l'action cible déclare `proposable_tools`. La sonde est alors retirée avec une erreur du registre, comme pour une cible inconnue (ADR-0052). Aucune suite automatique d'un run de déclencheur ne peut donc proposer d'écriture. Compatible avec `sonde-jira` (`product-recette` et `product-reponse` n'en ont pas) ; `rituel-sync-po` et `rituel-refinement-pm` restent hors table. Ferme pour l'OS une part du risque « les cibles lisent le même texte non fiable » d'ADR-0052.
  - **Complément (revue de sécurité du 3 décembre 2026, choix d'Arnaud)** : la sonde héritait des règles `allow` de `~\.claude\settings.json` (jokers `scripts/*`, `skills/*`, `Get-*`) et de celles du projet du fournisseur : « lecture seule » était faux dans les faits. Le runner passe à toute action qui déclare `declenche` `--disallowedTools` pour Bash, PowerShell, Edit, Write, NotebookEdit, WebFetch, WebSearch, Agent et Task, sauf ceux qu'elle déclare elle-même ; une interdiction l'emporte sur toute règle héritée. Côté AgentPO, les règles Bash des cibles sont resserrées (script exact, garde du dossier de sortie) et la date part de `{{ref}}`. Les jokers du poste restent à retirer par Arnaud.

## L'affichage

- **D323** — **Échéance** : nouvelle clé de manifeste neutre `echeance: <param>` sur une action. Le paramètre nommé existe, de type `string`. L'OS relit sa valeur sur le run et ne la garde que si c'est une date réelle `AAAA-MM-JJ` (sinon aucune échéance). Un item d'« À décider » dont le run en a une affiche « pour le mar. 8 déc. » ; les brouillons se trient par échéance la plus proche, puis ceux sans échéance par date. L'OS ne sait pas ce qu'est une réunion : le libellé reste neutre.
- **D324** — **Échéance passée** : une échéance antérieure au jour local du poste fait afficher « passée » et range l'item en fin de son groupe. Il reste jusqu'à « Relu » ou « Classer » : aucun geste automatique, aucune marque écrite par l'OS.
- **D325** — **Page du run de la sonde** : panneau « Déclenchements » de #46 inchangé. La `ref` dit déjà le rituel et le jour ; le CR de la sonde liste les réunions vues et écartées.

## Preuve, suites et ménage

- **D326** — **Preuve réelle** : un tour de `sonde-agenda` sur une vraie réunion à venir ; le support déposé dans « À décider » ; aucun envoi, aucune écriture Notion, Jira ni Outlook.
- **D327** — **Ce que #47 laisse à #48** (écran « Aujourd'hui ») : le champ `echeance` dans les items de `GET /api/decide`, qui permet de ranger les supports par jour de réunion ; les supports datés sont les « supports préparés » de l'agenda du jour. #48 reste hors périmètre.
- **D328** — **Sujets de jalons passés en Stand by** : #6 (M5) et #81 (M7, après la mesure de coût). Arnaud les clôt la semaine prochaine ; rien n'est fermé dans cette session.
