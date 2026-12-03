# Basculer les routines AgentPO vers `agenticos run`

Procédure du jalon M5 (R23), écrite le 17 novembre 2026, revue le 18 après la journée carte blanche d'AgentPO (#23). Rien ici n'a été exécuté : chaque étape lance un run claude réel ou modifie une tâche planifiée, c'est donc ton geste. Une routine à la fois, dans l'ordre : `audit-hygiene`, `collecte-reporting`, `fin-de-sprint`, `veille`.

Ce qui a changé le 18 novembre : `collecte-reporting` et `fin-de-sprint` calculent leurs chiffres par script entre l'extraction et claude (`routine_faits.py`, fichier `_faits.json`), et `veille` est devenue une quatrième routine planifiée. `audit-hygiene` passe tel quel.

État au 24 novembre (#52) : l'étape 1 est écrite pour les trois routines Jira, sur la branche `feat/bascule-routines-agenticos` d'AgentPO. Le script enveloppe s'appelle `scripts/Invoke-Preparation.ps1` et sert aux trois (`audit-hygiene` n'a pas de calcul, il ne fait que l'extraction). Il a tourné contre le vrai Jira pour `collecte-reporting` (extraction et `_faits.json` en 15 s) et `audit-hygiene` (20 s). Les consignes marchent avec les deux lanceurs : la bascule peut se faire routine par routine. `audit-hygiene` est basculée le même jour : trois runs de recette depuis le dashboard (le dernier, `20261124-140347-audit-hygiene-004c`, en OK après ouro84/agentpo#85), puis un passage lancé par le Planificateur, `20261124-141518-audit-hygiene-7bf0`, en OK (code de tâche `0x0`, 5 min 34, 2,70 $). Durée maximale de la tâche : 1 h 30. `collecte-reporting` suit : run de recette `20261124-142221-collecte-reporting-ef92` en OK au premier essai (préparation et `_faits.json` en 23 s, 1 min 48, 0,57 $), tâche basculée le même jour, premier passage par le Planificateur le 25 novembre à 12 h 45. `fin-de-sprint` : run de recette `20261124-142633-fin-de-sprint-418a` en OK au premier essai (préparation 36 s, 1 min 54, 0,66 $), tâche basculée le même jour, premier passage par le Planificateur le 30 novembre à 12 h 45.

## Pourquoi maintenant

Deux raisons, en plus de la roadmap :

- `collecte-reporting` (jeudi 12 novembre) et `fin-de-sprint` (lundi 16 novembre) ne sont pas parties. Le Planificateur note le code `0xC000013A` et aucun run n'a suivi. C'est la panne déjà vue sur le serveur les 15 et 16 octobre : `powershell.exe` lancé sans `conhost.exe --headless` s'ouvre dans Windows Terminal et meurt avec lui. L'écran Actions le montre depuis aujourd'hui.
- Une routine lancée par AgenticOS sait maintenant faire ce que faisait `Invoke-Routine.ps1` : extraire Jira avant claude, s'arrêter en PANNE si l'extraction échoue, tourner sans serveur MCP ni plugin (ADR-0019).

## Étape 1 : le manifeste d'AgentPO

Dans `AgentPO/.agenticos/actions.yaml`, remplacer l'action de la routine. Pour `audit-hygiene` :

```yaml
  - id: audit-hygiene
    label: Audit d'hygiène du backlog
    runner: claude
    cwd: ..
    prompt_file: ../scripts/consignes/audit-hygiene.md
    timeout: 45m
    mcp: none
    setting_sources: [project, local]
    prepare:
      command: ../scripts/Invoke-Preparation.ps1
      args: [audit-hygiene, "{{prepare_dir}}"]
      preamble_file: ../scripts/consignes/_extraction.md
      expect: _manifeste.json
      success_codes: [0, 2]
      timeout: 15m
    allowedTools: []
    outputs: []
```

`mcp: none` est désormais le défaut (ADR-0020) ; le garder écrit ne coûte rien. Pas d'`agent` sur une routine : c'est une consigne, pas une skill du périmètre d'une fiche (ADR-0021).

### `collecte-reporting` et `fin-de-sprint` : l'étape de calcul

`prepare` ne lance qu'une commande, `.ps1` ou `.exe`, sans jeton de date (ADR-0019). L'enchaînement extraction puis calcul vit donc côté AgentPO, dans un script enveloppe (décision d'Arnaud du 18 novembre 2026). Il fait, dans l'ordre :

1. `Get-JiraExtract.ps1 -Profil <profil> -Sortie <dossier>`, et garde son code de sortie ;
2. si ce code vaut 0 ou 2 : `python -I scripts/routine_faits.py --profil <profil> --date <aujourd'hui> --dossier <dossier>`, la date calculée par le script, sortie validée comme JSON et écrite dans `<dossier>\_faits.json`. Un calcul en échec écrit le `_faits.json` d'échec d'`Invoke-Routine.ps1` (`etat: ECHEC`, « aucun chiffre calculé ») sans changer le code ;
3. sort avec le code de l'extraction.

Le manifeste pointe `command` vers ce script, `args: [<profil>, "{{prepare_dir}}"]`, et le `timeout` de `prepare` compte le calcul (le lanceur lui donnait 60 s). Les deux consignes lisent `_faits.json` dans le dossier préparé, au lieu du chemin que le lanceur ajoutait à la fin de la consigne ; `_extraction.md` dit « Dossier préparé » comme la ligne d'AgenticOS. Le premier run doit prouver que `Read` passe sur le dossier préparé sans règle : lire « Permissions refusées ».

### `veille`

Pas d'extraction, donc pas de `prepare`. L'action existe déjà dans le manifeste, avec la liste fermée de `veille.outils` en `allowedTools`. Seule la tâche planifiée change (étape 3).

`veille.md` relit la dernière veille pour ne signaler que le nouveau. Basculée, la routine n'écrit plus dans `journal/routines/`. Décision d'Arnaud du 24 novembre : une étape `prepare`, `scripts/Get-DerniereVeille.ps1` d'AgentPO, copie dans le dossier préparé la plus récente des sorties de veille (CR AgenticOS en `OK` ou `PARTIEL`, `journal/routines/veille-*.md`, `journal/sorties/product-veille/`). La routine la lit sans accès aux autres runs et sans droit d'écriture. Run de recette `20261124-143153-veille-d55c` : préparation OK en 0,6 s, la veille du 20 novembre est relue, statut `PARTIEL` pour les mêmes causes web que le 20 novembre (pages en 403, `senat.fr` hors liste), 2 min 56, 2,23 $. Tâche basculée le 24 novembre (durée maximale 1 h), premier passage par le Planificateur le 27 novembre.

`rafraichissement-graphe` : run de recette `20261124-143807-rafraichissement-graphe-81c5` en OK (5 min 43, graphe publié), tâche basculée le 24 novembre, premier passage par le Planificateur le 26 novembre. Les cinq tâches de `\AgentPO\` passent toutes par `conhost.exe --headless` et `agenticos run`.

Points à vérifier dans AgentPO avant de lancer :

- Les arguments de `prepare` arrivent par position. `Get-JiraExtract.ps1` déclare `Profil` puis `Sortie` dans cet ordre (vérifié à la lecture, pas à l'exécution) : ne pas les inverser.
- `audit-hygiene.md` cite le CR AgenticOS (`runs/<date>-*-audit-hygiene-*/report.md`) pour reprendre un lot, et `journal/routines/` en repli (fait le 24 novembre).
- `Stop-Panne` de `Get-JiraExtract.ps1` écrit sa cause sur la sortie d'erreur : le CR d'une panne d'extraction la garde (fait le 24 novembre).

## Étape 2 : la recette depuis le dashboard

1. Écran Actions, lancer la routine.
2. Dans le détail du run, lire la ligne « Préparation » (issue, durée, code), puis le CR.
3. Lire « Permissions refusées » dans le CR. Une règle manquante se corrige dans le manifeste, puis « Rejouer ».
4. Comparer avec le dernier rapport de `journal/routines/` : même périmètre, même statut attendu.

La routine est bonne quand un run finit sur le statut que tu attends, avec des données Jira datées du jour.

## Étape 3 : la tâche planifiée

Le nom de la tâche ne change pas : l'écran Actions rattache une tâche à l'action du même nom. Seule l'action de la tâche change. En PowerShell :

```powershell
$cli = 'C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Projets\AgenticOS\src\cli.ts'
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" -Argument "--headless `"C:\Program Files\nodejs\node.exe`" `"$cli`" run audit-hygiene"
Set-ScheduledTask -TaskPath '\AgentPO\' -TaskName 'audit-hygiene' -Action $action
```

Puis régler la durée maximale de la tâche à 1 h 30 (45 minutes de claude, 15 d'extraction, de la marge). Elle est à 1 h aujourd'hui.

Pour revenir en arrière, remettre l'ancienne action :

```powershell
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -File "C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Projets\AgentPO\scripts\Invoke-Routine.ps1" -Name hygiene -PromptFile audit-hygiene.md' -WorkingDirectory 'C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Projets\AgentPO\scripts'
Set-ScheduledTask -TaskPath '\AgentPO\' -TaskName 'audit-hygiene' -Action $action
```

Vérifier le lendemain du premier passage : la carte de l'action montre le prochain passage, le dernier résultat et aucun « lancement raté ». Un run hors `OK` t'envoie un toast Windows.

### Depuis la fiche : « Reprendre sous \AgenticOS\ »

Depuis le #75, le geste se fait aussi depuis la fiche de l'action (écran Actions, bloc Planification) ou en ligne de commande : `agenticos schedule reprendre <action>`. Il crée `\AgenticOS\<action>` avec le même réglage et la ligne de commande `agenticos run <action>`, la relit, puis **désactive** l'ancienne tâche de `\AgentPO\` sans la supprimer. Il ne s'applique qu'à une tâche dont le réglage est dans les quatre modèles (quotidien, jours ouvrés, hebdomadaire, toutes les N heures) et dont la commande est déjà `run <action>` ; une routine encore sous `Invoke-Routine.ps1` se bascule d'abord par les commandes ci-dessus. Pour revenir en arrière : réactiver l'ancienne tâche dans le Planificateur, désactiver ou supprimer la nouvelle depuis la fiche.

## Ce qui change par rapport à `Invoke-Routine.ps1`

| Sujet | Avant | Après |
|---|---|---|
| Rapport | `journal/routines/<nom>-<date>.md` | `runs/<id>/report.md`, visible dans la Boîte CR |
| Extraits Jira | `journal/routines/extraits/` | `runs/<id>/prepare/` |
| Journal hérité | une ligne par passage dans `_execution.log` | plus rien : l'historique est dans `runs/` |
| Statut | cherché dans les 5 premières lignes, repli par mot-clé | lu en première ligne ; sinon INCONNU |
| Délai | 45 minutes, extraction sans limite | 45 minutes pour claude, 15 pour l'extraction |
| Code de sortie de la tâche | 0 OK, 2 hors OK | 0 OK, 1 technique, 3 verdict hors OK |
| Mise à jour automatique de claude | coupée (`DISABLE_AUTOUPDATER=1`) | non coupée |
| Console | `powershell.exe` nu, tué avec Windows Terminal | `conhost.exe --headless` |
| Calcul des chiffres | `Invoke-Calcul`, chemin de `_faits.json` ajouté à la consigne | script enveloppe dans `prepare`, `_faits.json` dans le dossier préparé |
| Limite d'usage | reconnue, une reprise programmée à la remise à zéro | reconnue, `ECHEC` avec l'heure de remise à zéro, pas de reprise : « Rejouer » (décision du 18 novembre 2026) |
| Processus disparu | ligne `INTERROMPU` au lancement suivant | le run passe en `ECHEC` à la relecture (worker mort) |
| Toast | à chaque passage, `OK` compris | hors `OK` seulement (ADR-0017) |

## Quand les quatre routines sont basculées

- Retirer `Invoke-Routine.ps1` d'AgentPO et le champ `legacy_journal` du registre. Fait : `Invoke-Routine.ps1` le 27 novembre 2026 (ouro84/agentpo#94), `legacy_journal` et son adaptateur le 30 novembre (ADR-0043), après le passage réussi de `fin-de-sprint` par le Planificateur (`20261130-124502-fin-de-sprint-9817`, OK).
- `rafraichissement-graphe` lance `Update-Graph.ps1` sans claude : même bascule, action `run rafraichissement-graphe`, sans l'étape 1.
- Compter deux semaines d'usage : c'est le critère de sortie de M5.
