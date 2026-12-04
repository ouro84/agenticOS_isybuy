# Cadre : problème, utilisateur, objectifs, périmètre, concepts

## 1. Problème

Arnaud multiplie les agents et les skills autour de son poste : AgentPO et ses routines, specsReader, product-refinement-council, product-spec, le brief matinal. Chacun se lance à sa façon (session Claude Code, script PowerShell, tâche planifiée, déclencheur claude.ai) et range ses sorties à sa façon (journal AgentPO, Artifact, Notion, dossiers de specs).

Deux douleurs dominent :

- **Suivre.** Personne ne voit qu'un run a échoué. Entre le 5 et le 8 octobre 2026, le journal d'AgentPO aligne PANNE, PANNE-MOTCLE, INCONNU et PARTIEL sans qu'aucune alerte ne parte ; la tâche `rafraichissement-graphe` est en erreur depuis le 2 octobre.
- **Retrouver.** Les comptes rendus sont dispersés entre plusieurs dossiers et services, et rien ne dit lequel reste à lire.

Lancer (ouvrir des fenêtres PowerShell, retrouver une commande) est une gêne secondaire qui se règle au passage.

## 2. Utilisateur

Arnaud seul, sur son PC Windows 11, en local. Profil TDAH : un outil qui ne donne pas envie d'y revenir est abandonné, quelle que soit sa valeur fonctionnelle. Le partage d'un CR vers l'équipe passe par un export (Teams, Jira, Notion), pas par un accès multi-utilisateur.

## 3. Objectifs et critères de succès

| Objectif | Critère de succès V1 |
|---|---|
| Ne plus lancer d'agent à la main | Deux semaines d'usage sans ouvrir PowerShell pour lancer un agent |
| Retrouver n'importe quel CR | Tout CR des 30 derniers jours retrouvé en moins de 10 secondes |
| Voir les échecs | Tout run hors OK signalé par badge et notification Windows dans la minute |
| Décider vite | Une proposition d'agent validée et exécutée sans ouvrir de session Claude Code |
| Donner envie de revenir | Le dashboard ouvert spontanément chaque jour ouvré (constat d'Arnaud) |

## 4. Hors périmètre V1

- Plusieurs utilisateurs, authentification, hébergement distant.
- Conversation interactive avec un agent dans le dashboard (la boucle d'itération passe par « Continuer » avec une consigne).
- Exécution dans le cloud ; les déclencheurs claude.ai sont lus, pas lancés (spike en V1.x).
- Ordonnanceur propre ; le Planificateur de tâches Windows reste le moteur (ADR-0004).
- Historique des sessions interactives Claude Code (`~\.claude\projects\*.jsonl`) : sans statut ni CR, c'est du bruit.
- Séries (streaks) et toute mécanique qui culpabilise une interruption.

## 5. Concepts

- **Action** : quelque chose que l'OS sait lancer. Déclarée dans un manifeste : nom, runner, consigne ou commande, paramètres, `cwd`, timeout, `allowedTools`, `outputs`, modèle, temps gagné estimé.
- **Fournisseur** : projet qui possède des actions et leurs consignes. AgentPO est le premier ; il déclare ses actions dans `AgentPO/.agenticos/actions.yaml`.
- **Runner** : manière d'exécuter une action. V1 : `claude` (`claude -p --output-format stream-json`), `script` (PowerShell ou Python), `cloud-trigger` (lecture seule).
- **Run** : une exécution d'une action. Un dossier `runs/<id>/`.
- **CR** (compte rendu) : `report.md` d'un run : message final de l'agent précédé d'un frontmatter.
- **Statut** : verdict d'un run (ADR-0005) : `OK`, `PARTIEL`, `PANNE`, `A_VALIDER`, `A_REPONDRE` (ADR-0025), `INCONNU`, plus les états techniques `EN_COURS`, `ECHEC`, `TIMEOUT`, `ARRETE`.
- **Proposition** : écriture qu'un agent n'a pas le droit de faire seul et qu'il soumet ; un run qui en contient finit en `A_VALIDER`.
- **Sujet** : un travail suivi dans la durée (une évolution, une demande, un bogue) qui rassemble ses liens (Notion, Jira, documents) et ses runs. Un dossier `sujets/<id>/` avec un `sujet.yaml` (ADR-0029).
- **Document d'un sujet** : un fichier que la page du sujet montre, rangé par étape. Deux sources : un lien déclaré dans `sujet.yaml` (`documents`), ou un fichier produit par un run rattaché, relevé dans `meta.outputs` (les globs `outputs` de l'action). Lu à son emplacement, jamais copié (ADR-0033).
- **Parcours** : l'enchaînement d'étapes que suit un sujet (spec, testabilité, refinement, recette, release…). Déclaré par le fournisseur dans son manifeste : c'est un savoir métier, l'OS ne fait que l'afficher.
- **Étape** : un maillon d'un parcours. Une étape qui porte une action se lance depuis le sujet ; une étape sans action est un **jalon**, que rien ne lance (Ready, Livré). Une étape dont l'action est introuvable au registre devient un jalon avec un avertissement.
- **État d'une étape** : `a-faire`, `en-cours`, `fait`, `a-reprendre` ou `sans-objet`. Calculé par le serveur depuis le run qui fait foi pour l'étape (ou le dernier envoi, pour une révision) et sa marque (ADR-0032).
- **Marque d'étape** : « fait » ou « sans objet » posée à la main sur une étape, datée, écrite dans `sujets/<id>/etapes.json` par `agenticos sujet marquer` seul. Entre une marque et un run de l'étape, le plus récent l'emporte.
- **iZy** : le compagnon visuel de l'OS.
- **Tenue de saison** : le décor de décembre d'iZy (bonnet, guirlande sous la barre haute, neige à l'inbox zero, répliques de saison). Active du 1er au 31 décembre, coupée par une préférence du navigateur ; hors décembre, rien ne s'affiche (R81).

---
[Sommaire](../PRD.md)
