# État des lieux — runs cloud rapatriés (#7), 4 décembre 2026

## Fait

- **Code** :
  - livré par la PR #166 (fusionnée, merge b4c867e) et ouro84/agentpo#209 (`cloud: true` sur `collecte-contexte`) ;
  - ADR-0056, PRD § 6.23 (R191 à R200) ;
  - guide : chapitre « Faire tourner une action sur claude.ai, poste éteint ».
  - En production depuis 14 h 21 : actions `cloud-paquet` et `cloud-rapatrier` chargées, registre sans erreur.
- **Mise en place cloud** (accord d'Arnaud à chaque geste) :
  - page de dépôt privée « iZy OS — retours cloud » : https://claude.ai/artifact/LKGi5S2yUpyxPXzyfVN7kB ; base `db` en lecture et écriture `owner` seulement, collection `depots` ;
  - configuration du poste : `cloudDropPage`, `cloudConnectors` (Notion et Microsoft_365, uuid relevés sur la routine du spike) et `cloudEnvironmentId` (`env_01VkBJpx9hfovJBskTd8qZeF`, celui du spike) ;
  - routine `iZy OS · collecte-contexte` (`trig_01GX9dKdBgLzT61qkS94G7f1`) : Sonnet, jours ouvrés à 7 h 30 heure de Paris, connecteurs bornés aux outils déclarés ; créée depuis la session après relecture par Arnaud ;
  - tâches `\AgenticOS\cloud-paquet` (16:00) et `\AgenticOS\cloud-rapatrier` (07:45 en jours ouvrés et à l'ouverture de session).
- **Preuve en production**, serveur arrêté pendant chaque passage :
  - 1er passage (14 h 32) : paquet pas encore envoyé par OneDrive, donc dépôt `PANNE` « paquet introuvable » ; rapatrié par `cloud-rapatrier` en run `20261204-143432-collecte-contexte-e448` `PANNE` ; `meta.cloud` rempli ; aucun refus de permission ; avertissement de santé levé ;
  - 2e passage (15 h 39) : paquet lu et vérifié (sha256 conforme), consigne appliquée en 43 s, dépôt `OK` ; rapatrié en run `20261204-154132-collecte-contexte-dbd7` `OK`, 31 liens pour 6 sujets ; page du run « sur claude.ai, de 15:39:56 à 15:40:39 » ; les liens sont à décider dans « À décider ».
- **Correctif** (PR de cette fin de session) : claude.ai refuse une routine sans `environment_id`, contrairement à ce que disait le guide. `agenticos cloud preparer` refuse donc sans `cloudEnvironmentId` ; guide et exemple de configuration corrigés ; test ajouté.
- **OneDrive** :
  - la livraison avait réinstallé `node_modules` dans la copie OneDrive (environ 4 800 fichiers) ; la synchro est restée bloquée plus d'une heure et retenait le paquet ;
  - `node_modules` de la production est maintenant une jonction vers `C:\dev\agenticos-prod\node_modules` (serveur arrêté une minute, renommage instantané) ;
  - l'état d'un fichier dans l'Explorateur peut rester « en cours d'envoi » alors que le fichier est déjà en ligne : le second passage a lu le paquet malgré cet état.

## Où en est le projet

- #7 est livrée et prouvée : un run fait sur claude.ai pendant que le serveur était arrêté est revenu au réveil, rangé comme un run local (CR, statut, pièces, « À décider »).
- M9 a toutes ses issues livrées. Son critère de sortie (un ticket entrant ou une réunion à venir produit un brouillon dans « À décider » sans que personne lance rien) attend encore la preuve de bout en bout de #47, prévue le 14 décembre.
- Premier passage planifié : lundi 7 décembre vers 7 h 33, paquet reconstruit vendredi à 16:00, rapatrié à 7 h 45.

## Ce qui reste

- **Lundi 7 décembre** : vérifier le passage planifié de 7 h 30 et son rapatriement de 7 h 45 (run `collecte-contexte` marqué Cloud dans l'historique).
- **Environnement sans réseau** : la routine a Bash et le réseau de l'environnement par défaut. Créer sur claude.ai un environnement sans accès réseau, puis mettre son `env_…` dans `cloudEnvironmentId` et la routine à jour (ADR-0056, conséquences).
- **Qualité de la collecte** (côté AgentPO) : 9 liens sur 31 pointent vers des comptes rendus de runs d'iZy OS ou des sorties d'AgentPO trouvés par la recherche SharePoint. La consigne de `collecte-contexte` devrait écarter `Documents/Claude/Projets/`.
- **Notification du cloud** : le 1er passage a envoyé une notification mobile (`PushNotification`), absente des outils autorisés de la routine. À surveiller ; elle ne sort rien du poste.
- **OneDrive** : sortir aussi `dist/` et les dépôts git des copies de production (AgenticOS, AgentPO) de la synchro, ou écrire `state\cloud` ailleurs. `node_modules` est déjà sorti.
- **Nettoyage du spike** : routines `trig_01TChs9xTUiRvu48hGsqxWUF` et `trig_01HkNdjBbPyvd3KvCatfh2W6` (désactivées) et page « iZy OS — retours cloud (spike) » (https://claude.ai/artifact/A9qVgMRhrkviYpDPRf4AXq), à supprimer par Arnaud.
- **Hors #7** : le registre écarte une action d'AgentPO (ouro84/agentpo#218, `actions.yaml:968`) dont le paramètre `sujet` est un nom réservé par le CLI.
