# État des lieux — rituels préparés depuis l'agenda (#47), barre haute (#158) et coût par action (#81), 3 décembre 2026

## Fait

- **#47 et #158 livrées ensemble** :
  - une seule PR (#160), fusion `02b2057` ;
  - grilling `.paul/phases/10-autonomie/47-grilling.md` (D315 à D329) ;
  - maquette validée `docs/design/agenda-rituels-47/` ;
  - ADR-0054 ;
  - PRD § 6.21 (R173 à R180) et guide utilisateur.
- **#47, échéance dans « À décider »** :
  - clé de manifeste `echeance: <param>`, qui pointe vers un paramètre `string` déclaré ;
  - la valeur n'est gardée que si c'est une vraie date `AAAA-MM-JJ` ; elle est lue dans le registre courant, jamais copiée dans l'instantané ni dans `meta.json` ;
  - `GET /api/decide` porte `echeance` ; le groupe « Brouillons » est rangé dans cet ordre : échéances à venir, puis sans échéance, puis échéances passées, sur le jour local du poste (horloge injectée) ;
  - puce « pour aujourd'hui », « pour demain », « pour le mar. 8 déc. », « passée ».
- **#47, garde des sondes** :
  - D322 : le chargeur refuse une sonde dont une cible déclare `proposable_tools`.
  - Complément, issu de la revue de sécurité et choisi par Arnaud : le runner passe à toute action qui déclare `declenche` l'option `--disallowedTools` pour Bash, PowerShell, Edit, Write, NotebookEdit, WebFetch, WebSearch, Agent et Task, sauf ce qu'elle déclare.
  - Sans cette garde, une sonde héritait des jokers `allow` de `~\.claude\settings.json`. La preuve tient en deux runs témoins.
- **Côté AgentPO** (ouro84/agentpo#178, fusionnée `7dd6bf8` après la livraison de l'OS et tirée dans la copie de production) :
  - `sonde-agenda` en Haiku, avec le seul outil `outlook_calendar_search` ;
  - actions `rituel-suivi-qa` et `rituel-sprint-review`, puis `fournit: brouillon` et `echeance: date` sur les rituels ;
  - un support PPTX quand Arnaud organise la réunion ;
  - règles Bash resserrées au script exact, gardes de sortie dans `Jira.ps1` et `release_*.py`, date prise de `{{ref}}`.
- **#158, barre haute** :
  - les seuils fixes sont remplacés par des paliers cumulatifs mesurés par `useTopbarFit` au-dessus de 880 px ;
  - les compteurs se masquent en dernier.
- **#81, coût par action** :
  - mesure par script sur `meta.json`, commentée dans l'issue : fenêtres A, B et C ;
  - la moitié du coût récent reste en Opus, presque tout sur `product-spec` et `consolidation-spec` ;
  - écart avec les 149 runs de l'issue non reproduit : `runs/` garde 91 runs avant le 26 novembre, pour 150,82 $.
- **Vérifications** :
  - revues opus de code et de sécurité, tous les constats corrigés ;
  - CI locale de 4 787 tests, 0 échec ;
  - écrans vérifiés à 1440 px, à 375 px et en mode sombre, sur des données factices ;
  - CI GitHub de #160 verte.
- **Livraison** :
  - build et redémarrage de `\AgenticOS\serveur` à 18 h 38, sans run en cours ;
  - `/api/health` et le registre sont sans erreur.
- **Preuves en production** :
  - Barre haute : aucun débordement à 1024, 1280, 1440, 1600, 1680, 1920, 1940 et 375 px. Compteurs, iZy et les 5 boutons restent en place, autonomie en marche. #158 est fermée.
  - Tour réel de la sonde, run `20261203-184438-sonde-agenda-4dbe`, lancé depuis le tableau de bord :
    - `OK` en 35 s, 0,019 $ en Haiku ;
    - seuls `outlook_calendar_search` et `ToolSearch` ont servi, sans aucun refus de permission ;
    - aucun des outils interdits n'était exposé dans `system/init` ;
    - 9 réunions vues, 0 retenue, donc aucun départ : aucune réunion de rituel le 3 ni le 4 décembre, et les suivis QA des 9 et 16 décembre sont annulés.

## Reste

- **Preuve de bout en bout de #47** : une réunion réelle qui produit un support dans « À décider » sans que personne lance rien.
  - La première cible est la `[SPRINT REVIEW]` du mardi 15 décembre. La sonde la verra le lundi 14, car sa fenêtre couvre le jour même et le jour ouvré suivant. Le sprint planning OT du mercredi 16 suit.
  - Il faut d'abord planifier la sonde depuis sa fiche : toutes les 3 heures, de 8 h à 17 h, les jours ouvrés. C'est un geste d'Arnaud.
  - #47 reste en Stand by jusque-là.
- **Motifs de titre** :
  - « sprint review » est confirmé par le titre réel `[SPRINT REVIEW]` ;
  - « sprint planning » avec « RAS » reste supposé : aucun titre RAS n'a été vu ;
  - la consigne d'AgentPO dit encore « Supposé » pour la sprint review.
- **Jokers du poste** :
  - Les règles `allow` `…/scripts/*`, `…/skills/*` et `Get-*` de `~\.claude\settings.json` restent héritées par les actions qui ne sont pas des sondes. Les retirer est un geste d'Arnaud.
  - Les sondes n'en héritent plus.
  - Les outils MCP d'écriture du calendrier Notion restent exposés à la sonde. Aucune règle `allow` ne les couvre : un appel serait refusé.
- **#81** est en Stand by, à clore la semaine prochaine avec les sujets de jalons passés (D328). Le coût par action sur une semaine pleine de la fenêtre C se lit le 7 décembre.
- **M9 reste ouvert** : écran « Aujourd'hui » (#48) et spike du trigger claude.ai (#7). Critère de sortie : un ticket entrant ou une réunion à venir produit un brouillon dans « À décider » sans que personne lance rien.
