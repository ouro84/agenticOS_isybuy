# ADR-0054 — Rituels préparés depuis l'agenda : une sonde du fournisseur, clé par jour, clé de manifeste `echeance`, cibles de sonde sans `proposable_tools`

Statut : Acceptée · 3 décembre 2026 · complétée le 11 décembre 2026 par ADR-0071 (échéance au jour et à l'heure)

Issue #47 (M9), design du grilling du 24 novembre 2026 (corps de l'issue) et décisions D315 à D329 du grilling du 3 décembre 2026 (`.paul/phases/10-autonomie/47-grilling.md`). Précise ADR-0052 (sonde d'événements) et ADR-0038 (file « À décider ») sans les remplacer ; dans le cadre d'ADR-0001 (coquille neutre), ADR-0050 (garde-fous des départs) et ADR-0051 (planification). Maquette validée : `docs/design/agenda-rituels-47/`.

## Contexte

Avant une réunion, Arnaud prépare son support à la main. M9 veut qu'une réunion à venir produise un brouillon dans « À décider » sans que personne lance rien. La mécanique existe depuis #46 : une action sonde rend un bloc `evenements`, le worker lance l'action de sa table `declenche` sous les garde-fous d'ADR-0050, le run lancé entre dans « Brouillons » s'il déclare `fournit: brouillon`. Il manque : une sonde qui lit l'agenda, des actions de rituel qui puissent être ses cibles, une clé d'événement qui tienne dans le motif de `ref`, et une façon de dire, dans la file, pour quel jour est un support.

## Décision

### La sonde d'agenda vit chez le fournisseur (D315 à D320)

AgentPO déclare `sonde-agenda` : action `claude`, Haiku, `mcp: claudeai`, un seul outil, la recherche dans l'agenda Outlook, en lecture ; ni Bash ni outil d'envoi. La consigne tient les motifs de titre des rituels retenus (suivi QA de release, sprint review, sprint planning OT et RAS ; pas le daily ; les points parties prenantes sont reportés) : une réunion ni annulée ni refusée par Arnaud, du jour (pas encore commencée) ou du prochain jour ouvré. Elle se planifie toutes les 3 heures de 08:00 à 17:00, jours ouvrés (ADR-0051). L'OS ne sait rien des rituels : sa seule part est la mécanique d'ADR-0052.

### Clé : le rituel et le jour (D316)

`type` = la ligne de la table (le rituel), `ref` = `cible` = le jour de la réunion, `AAAA-MM-JJ`. Clé : `suivi-qa:2026-12-08`. L'identifiant d'occurrence d'Outlook dépasse 150 caractères et porte `+`, `/` et `=` : il ne passe pas le motif de `ref` (80 caractères, ADR-0052). Conséquences voulues : une réunion déplacée dans la journée ne relance rien ; déplacée à un autre jour, une nouvelle préparation part et l'ancien brouillon reste à classer. Aucun code de plus dans l'OS.

### Cibles de sonde sans `proposable_tools` (D322)

Le chargeur refuse une ligne `declenche` dont l'action cible déclare `proposable_tools` : la sonde est retirée avec une erreur du registre, comme pour une cible inconnue. Un run de déclencheur ne peut donc pas, même par une suite automatique (ADR-0047), proposer d'écriture externe. Cela ferme pour l'OS la part qu'il peut vérifier du risque « les cibles lisent le même texte non fiable » d'ADR-0052 ; les `allowedTools` d'une cible restent l'affaire du fournisseur. `sonde-jira` n'est pas touchée (`product-recette` et `product-reponse` n'en déclarent pas).

### Une sonde n'exécute ni n'écrit rien qu'elle ne déclare (complément de D322)

La revue de sécurité du 3 décembre 2026 a montré que « lecture seule » n'était vrai que dans le manifeste : sans `setting_sources`, claude charge les réglages du poste et du projet, et une sonde héritait des règles `allow` de `~\.claude\settings.json` (jokers `…/scripts/*`, `…/skills/*`, `Get-*` : un `*` après un chemin accepte `..`). Une invitation piégée, lue toutes les 3 heures sans personne devant, pouvait donc mener à une commande. Décision d'Arnaud : le runner passe à toute action qui déclare `declenche` l'option `--disallowedTools` avec Bash, PowerShell, Edit, Write, NotebookEdit, WebFetch, WebSearch, Agent et Task, sauf ceux que la sonde déclare elle-même dans `allowedTools` (nom exact ou règle `Outil(…)`) ; une interdiction l'emporte sur toute règle `allow` héritée. Une seule option quand une fiche d'agent interdit déjà Agent et Task. Une action sans `declenche` garde ses arguments à l'octet. La garde lit l'instantané du run, comme `mcp` et `setting_sources` (risque accepté d'ADR-0019). Prouvée le 3 décembre 2026 par deux runs réels en Haiku sur un poste factice, même consigne (lancer `commandes.py --verifier` d'AgentPO par Bash), `allowedTools: [Read]` : sans `declenche`, `system/init` expose Bash, Edit, Write, PowerShell et Task, et la commande tourne par la règle héritée du poste ; avec `declenche`, aucun de ces outils dans `system/init`, et le run finit en `PANNE` sans avoir rien lancé.

Les cibles d'une sonde ont besoin de Bash : leurs règles restent l'affaire du fournisseur. AgentPO les resserre (une règle par script, aucun `*` collé à un nom de fichier, garde du dossier de sortie dans les scripts) et prend la date de `{{ref}}`, pour que la clé d'événement et le paramètre lisent le même champ. Les jokers de `~\.claude\settings.json` restent hérités par les cibles : les retirer est un geste d'Arnaud.

### Clé de manifeste `echeance` (D323, D324)

`echeance: <paramètre>` sur une action : le paramètre nommé est déclaré et de type `string`, sinon erreur du registre (fichier et ligne) et l'action n'est pas chargée. L'OS n'en fait qu'une lecture :

- l'échéance d'un run est la valeur de ce paramètre dans son `meta.json`, gardée seulement si c'est une date réelle `AAAA-MM-JJ` (donnée non fiable, ADR-0015) ; sinon le run n'a pas d'échéance ;
- l'action est lue dans le registre courant au moment de la lecture : rien n'entre dans l'instantané ni dans `meta.json` ; une action sans `echeance` garde ses runs identiques à l'octet (`test/fixtures/m5/`) ;
- chaque item de `GET /api/decide` porte `echeance` (date ou `null`) ;
- dans le groupe « Brouillons », l'ordre devient : échéances du jour ou à venir, de la plus proche à la plus lointaine ; puis les items sans échéance, dans l'ordre habituel (attente la plus ancienne d'abord) ; puis les échéances passées. Les autres groupes gardent leur ordre ;
- la ligne affiche une puce neutre (« pour aujourd'hui », « pour demain », « pour le mar. 8 déc. ») ; une échéance antérieure au jour du poste affiche « passée » et range l'élément en fin de groupe. Il reste jusqu'à « Relu » ou « Classer » : l'OS n'écrit aucune marque et ne fait aucun geste.

L'OS ne sait pas ce qu'est une réunion : le libellé dit « pour le … », jamais « réunion ».

### Le support en PPTX est une affaire de fournisseur (D329)

Quand Arnaud organise la réunion, le support est un `.pptx` sur le gabarit du release pick, d'un coup pour le suivi QA et la sprint review, en deux temps pour le sprint planning. C'est l'action de rituel qui le décide en relisant la réunion dans l'agenda. Rien ne change dans l'OS.

## Écarté

- **L'identifiant d'occurrence Outlook comme `ref`**, ou son empreinte calculée par le worker : hors motif pour le premier ; code nouveau et amendement de D289 pour le second, pour un gain nul en pratique (D316).
- **Une échéance posée dans l'instantané du run** : une donnée de plus dans `meta.json`, à revalider, et des runs anciens à migrer ; le registre courant suffit pour une lecture d'affichage.
- **Classer seul un brouillon passé** : un écrivain de marque automatique, contre ADR-0052 (« Relu » et « Classer » sont les seuls gestes) (D324).
- **Le titre de la réunion dans la file** : texte non fiable à faire transiter et à borner, pour une information que l'action et la date disent déjà.
- **Des cibles de sonde avec `proposable_tools`, sans geste automatique** : la garde au chargement est plus simple et se voit dans `registry.errors`.
- **`setting_sources: [project, local]` imposé à une sonde** : coupe aussi les skills du profil et les plugins (ADR-0019), et laisse les règles du projet du fournisseur ; l'interdiction par outil tient quelle que soit la source des règles.

## Conséquences

- AgentPO branche `sonde-agenda`, `rituel-suivi-qa` et `rituel-sprint-review` (Sonnet, `fournit: brouillon`, `echeance: date`, sans `proposable_tools`), ajoute `fournit: brouillon` et `echeance: date` à `rituel-sprint-planning`, et `echeance: date` aux autres rituels. Un run manuel de ces actions entre aussi dans « Brouillons ».
- #48 (écran « Aujourd'hui ») dispose de l'échéance des items d'« À décider » pour ranger les supports préparés par jour.
- La preuve réelle est un tour de `sonde-agenda` sur une vraie réunion à venir, support déposé dans « À décider », sans aucun envoi (D326).
