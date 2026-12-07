# Quand ça ne marche pas

| Symptôme | Cause | Que faire |
|---|---|---|
| Le dashboard ne répond pas, ou encadré « Serveur injoignable » | Tâche arrêtée | `Start-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur`, puis lire `state\serveur.err.log` |
| Encadré « Claude Code · login » | claude déconnecté de claude.ai, login expiré ou par une autre méthode | `claude auth login` dans un terminal Windows ouvert hors de l'app desktop Claude ; l'encadré se met à jour en 5 minutes au plus |
| Avertissement « Claude Code · démarrage » | `claude` met plus de 15 s à répondre à la sonde, ou plus de 60 s : il attend le verrou de `~\.claude.json` tenu par d'autres instances de claude, sur un poste chargé (issue #85) | Ce n'est pas le login. Fermer les sessions desktop inutiles ; pour mesurer, `claudeDebugLog: true` dans la [configuration](17-configuration-par-utilisateur.md#configuration-par-utilisateur), redémarrer la tâche, puis lire `state\claude-auth-debug.log`. Une sonde tuée à 60 s peut laisser un `.claude.json.tmp.*` dans `%USERPROFILE%`, sans effet sur claude |
| Le chrono d'un run tourne sans aucun événement pendant des minutes | `claude` démarre : chargement des plugins, serveurs MCP et hooks SessionStart du profil, plus lent sur une machine chargée (jusqu'à 7 min mesurées le 26 novembre 2026 ; issue #85) | Attendre, ou mesurer : `claudeDebugLog: true`, relancer, puis lire `runs\<id>\claude-debug.log` (les plus longs silences entre deux lignes disent quelle phase bloque) |
| Encadré « Run orphelin » | Le process d'un run est mort sans statut (veille, extinction, process tué) | « Ouvrir le run », lire la cause, Rejouer |
| `port 4680 déjà utilisé` | Le serveur de la tâche tient le port | Arrêter la tâche avant de lancer un serveur à la main |
| Run en ECHEC « claude introuvable » | Claude installé par l'application, invisible des tâches planifiées | Installer Claude Code par `npm install -g @anthropic-ai/claude-code`. Le dashboard le dit avant tout run, dans l'encadré « problèmes côté serveur », avec la commande à copier |
| Pas de « Prochain passage » sur une action planifiée | Le nom de la tâche n'est pas l'id de l'action, ou la tâche est hors des dossiers lus (`taskFolders` de la configuration, `\AgenticOS\` seul par défaut) | Renommer la tâche, ou ajouter son dossier à `taskFolders`. Une lecture en échec s'affiche dans l'encadré, source « Planificateur ». Une tâche illisible (accès refusé) est sautée seule ; le détail est dans `state\serveur.err.log` |
| « Lancement … raté » sur une carte | La tâche a tourné sans qu'aucun run ne suive (script introuvable, session fermée) | Lire l'historique de la tâche dans le Planificateur, puis lancer l'action à la main |
| Un skill finit PANNE ou PARTIEL sur un refus | Une règle d'`allowedTools` ne correspond pas à la commande ou au chemin réels | Lire « Permissions refusées » dans le CR, corriger la règle dans le manifeste, Rejouer |
| Un skill finit INCONNU | La ligne `STATUT:` manque en tête du CR | Lire le CR (il est entier), puis Rejouer |
| `Lancement impossible : dossier introuvable` | Un dossier d'`add_dirs` n'existe pas | Corriger le chemin ou le paramètre |
| PANNE « préparation : code de sortie 1 » | Le script de préparation a échoué (jeton Jira absent ou expiré, Jira injoignable) | Lire « Erreurs de la préparation » dans le CR et le dossier `prepare/` du run, réparer, Rejouer |
| PANNE « préparation : délai de 10 min dépassé » | Le script n'a pas fini à temps | Augmenter `prepare.timeout`, ou chercher ce qui bloque |
| `brief-etat` en PANNE « ArtifactData introuvable » | En `claude -p`, les outils Artifact sont coupés par défaut | Corrigé le 20 novembre : le runner les allume quand l'action en déclare un dans `allowedTools`. Rejouer |
| `audit-hygiene` finit PARTIEL | La consigne demande d'écrire dans `journal/routines/` | Attendu jusqu'à la bascule (M5) |
| CR en style télégraphique | Run antérieur au 26 novembre 2026, ou action en `hooks: keep` : les hooks de mon profil (caveman) tournent dans le run | Depuis ADR-0058, un run part sans hooks. Un style de CR se demande dans les consignes du fournisseur |
| Run lancé avant le 26 novembre 2026 : le chrono tourne longtemps sans aucune étape | claude démarrait avec les hooks du profil sur un poste chargé (jusqu'à 7 min mesurées ; issue #85) | Depuis ADR-0058, l'écran dit « claude démarre » et les hooks sont coupés. Si c'est encore lent : `claudeDebugLog: true` et lire `runs\<id>\claude-debug.log` |
| Process encore vivant après Stop | Process hors de l'arbre du runner | Le tuer à la main |
| Une action disparaît quelques secondes | Manifeste en cours d'édition | Finir l'édition, la liste se met à jour seule |
| Code modifié sans effet | Le serveur ne recharge pas son propre code | Redémarrer la tâche |
| Encadré « Configuration » | Clé invalide ou inconnue, fichier illisible, ou fichier modifié depuis le démarrage du serveur | Corriger `config.yaml` (la commande pour l'ouvrir est dans l'encadré), puis redémarrer la tâche |
| « Continuer indisponible » | Session expirée, autre PC, dossier de travail changé | Rejouer |
| Pas de bouton « Collecter le contexte » sur la fiche d'un sujet | Aucune action du registre ne déclare `fournit: pieces` (l'action `collecte-contexte` d'AgentPO manque ou est écartée), ou le sujet est clos | Lire l'écran Actions et l'encadré du registre ; rouvrir le sujet (`statut: actif` dans `sujet.yaml`) |
| Le geste sur les pièces répond « pieces.json illisible » (503) | Le fichier de décisions du run est tronqué ou modifié à la main | Supprimer ou corriger `runs\<id>\pieces.json`, recharger la page : tout redevient à trancher, rien n'est jamais écrasé |
| Avertissement « Runs cloud » : aucun rapatriement réussi depuis 48 h | La tâche `\AgenticOS\cloud-rapatrier` ne tourne plus, ou `claude` a perdu le login claude.ai (connecteurs coupés) | **Rapatrier** depuis l'Historique, puis lire le CR du run ; si le login manque, `claude auth login` dans un terminal ouvert hors de l'app desktop Claude |
| Avertissement « Runs cloud » : aucune routine « iZy OS · <action> » | La routine n'existe pas sur claude.ai, ou porte un autre nom | Suivre les trois gestes du bloc « Routine cloud » de la fiche de l'action, puis **Rapatrier** |
| Run cloud PANNE « dépôt absent » | La routine a tourné sans déposer (connecteur refusé, délai, erreur) | Ouvrir le lien du journal du passage, dans le CR, sur claude.ai |
| Run cloud PANNE « dépôt écarté » | Le document déposé est hors forme ou dépasse 320 Ko (CR de plus de 256 Ko, par exemple) | Lire la raison dans le CR ; ouvrir le dépôt dans la page de dépôt sur claude.ai, puis relancer l'action en local si besoin |
| Rapatriement PARTIEL « rapatriement en échec » | Un dépôt n'a pas pu devenir un run (registre illisible, `runs/` illisible, action retirée) | Lire la section « Rapatriements en échec » du CR, corriger, puis **Rapatrier** : un dépôt déjà rapatrié n'est pas relancé |
| Avertissement sur la fiche : « Une tâche du Planificateur lance aussi cette action » | Une tâche locale est restée en place après le passage au cloud | La supprimer dans « Planification », sur la fiche de l'action |
| Pas de toast Windows après un run en échec | Assistant de concentration actif, toasts de « Windows PowerShell » coupés, ou `AGENTICOS_NO_TOAST=1` | Lire `runs/<id>/toast.log` et la ligne « toast Windows » du transcript, puis les réglages de notifications de Windows |

---
[Sommaire](../guide-utilisateur.md)
