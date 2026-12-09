# ADR-0018 — Lecture du Planificateur : commande fixe, cache d'une minute, rapprochement par le nom

Statut : Acceptée · 17 novembre 2026 · Précise ADR-0004 · Précisée par ADR-0026 (dossiers lus par défaut : `taskFolders` de la configuration, `\AgenticOS\` seul sans elle) · Précisée par ADR-0051 (déclencheur et commande lus, tâches modifiables)

Noms techniques renommés par ADR-0066 (#51) : `agenticos` → `izy-os`.

## Contexte

R24 demande, pour chaque action planifiée, son prochain passage et le résultat du dernier. ADR-0004 garde le Planificateur de tâches Windows comme ordonnanceur et dit que l'OS « lit les tâches », sans dire comment. Quatre tâches sous `\AgentPO\` lancent encore `Invoke-Routine.ps1` ; elles basculeront une par une vers `agenticos run`. `\AgenticOS\serveur` lance le serveur lui-même. Lire une tâche coûte un PowerShell : 1 à 5 secondes, plus au premier lancement. ADR-0015 interdit toute donnée non fiable dans une ligne de commande.

## Décision

1. **Lecture seule, commande fixe.** Le serveur lance `powershell.exe` par son chemin absolu avec un script constant (`-EncodedCommand`) : `Get-ScheduledTask` puis `Get-ScheduledTaskInfo`. Les dossiers à lire passent par l'entrée standard, en JSON, après validation (forme `\Nom\`, 8 au plus). Dossiers par défaut : `\AgentPO\` et `\AgenticOS\` ; `AGENTICOS_TASK_FOLDERS` les remplace.
2. **Jamais bloquant, cache d'une minute.** `/api/actions` sert le dernier instantané et relance une lecture en arrière-plan quand il a plus de 60 s (jamais deux à la fois, délai de 30 s). Une lecture qui change la liste émet `rescan` sur le flux : les écrans relisent. Le cache se perd au redémarrage et se refait à la première requête : rien qui ne se relise.
3. **Échec = erreur de santé.** Une lecture ratée garde la liste précédente et pose l'erreur `planificateur` dans `/api/health`, sans chemin ni ligne de commande dans le message.
4. **Rapprochement par le nom.** Une tâche est rattachée à l'action dont l'identifiant est son nom, quel que soit son dossier. Le nom ne change pas à la bascule (même tâche modifiée, ou remplaçante sous `\AgenticOS\`), donc le rapprochement tient avant et après. Deux tâches du même nom : l'active passe avant la désactivée, puis la plus proche à venir. Une tâche sans action est ignorée (`serveur`).
5. **Le dernier résultat vient de l'index.** C'est le statut du dernier run de l'action, suites exclues (journal hérité compris jusqu'à son retrait, ADR-0043). Le code du Planificateur ne sert qu'à signaler un lancement raté : code non nul (hors en cours, jamais lancée, en file, arrêtée par l'utilisateur) et aucun run de l'action commencé entre 2 minutes avant et 10 minutes après ce passage.

## Conséquences

- Un écart de convention (tâche nommée autrement que l'action) se voit : la carte n'a pas de fiche. Le guide le dit.
- Le premier affichage après un démarrage du serveur arrive sans fiche, puis se complète quelques secondes après.
- `agenticos schedule sync` (V1.x, ADR-0004) devra nommer ses tâches par l'identifiant de l'action.
- Les tests qui démarrent un vrai serveur lisent le Planificateur de la machine (lecture seule) ; `AGENTICOS_TASK_FOLDERS` vide la coupe.
