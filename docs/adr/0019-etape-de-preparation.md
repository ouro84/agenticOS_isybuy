# ADR-0019 — Étape de préparation : un script du fournisseur avant claude, dans un dossier de l'OS

Statut : Proposée · 17 novembre 2026

Précise ADR-0001, ADR-0002, ADR-0005, ADR-0012, ADR-0014 et ADR-0015 sans les remplacer.

## Contexte

R23 bascule les routines d'AgentPO (`audit-hygiene`, `collecte-reporting`, `fin-de-sprint`) de `Invoke-Routine.ps1` vers `agenticos run`. L'ancien lanceur fait trois choses qu'AgenticOS ne savait pas faire :

1. avant Claude, il lance `Get-JiraExtract.ps1 -Profil <nom> -Sortie <dossier>`, qui lit Jira par l'API REST avec un jeton en lecture seule. Extraction en échec ou sans manifeste : il écrit `STATUT: PANNE - extraction Jira : <cause>` et ne lance pas Claude ;
2. il compose la consigne : `_statut.md`, `_extraction.md`, la consigne de la routine, puis `Dossier d'extraction Jira : <dossier>` ;
3. il lance claude avec `--strict-mcp-config --setting-sources project,local` : aucun serveur MCP, ni les plugins ni les hooks de l'utilisateur.

Sans cela, une routine lancée par AgenticOS n'a pas ses données Jira. Or l'OS ne doit rien savoir de Jira (ADR-0001).

## Décision

- **Champ `prepare` d'une action `claude`** : un script du fournisseur que le worker lance avant claude. L'OS sait lancer un script et juger son issue ; il ne sait pas ce que le script prépare.
  - `command` : `.ps1` ou `.exe`, relatif au manifeste, signé et surveillé comme la `command` du runner `script` (ADR-0013), lancé par le même mécanisme (`runScript` : sans shell, arguments par l'environnement, arbre tué au délai et au Stop).
  - `args` : textes littéraux du manifeste. Seul jeton : `{{prepare_dir}}`, remplacé par le dossier créé par l'OS. Un `{{param}}` est refusé, par prudence et non à cause d'une injection : les arguments arrivent au script par position (vérifié : `-Profil` dans la liste devient une valeur, pas une option), donc une valeur saisie ne peut pas devenir une option. Le refus tient à autre chose : ce script tourne avec les droits du poste (le jeton Jira, par exemple), avant tout contrôle de claude, et ses entrées se lisent alors en entier dans le manifeste. Aucune routine n'en a besoin. Si un besoin vient, il passera par un paramètre à `pattern`, décidé par une nouvelle ADR.
  - `preamble_file` : texte du fournisseur placé en tête de la consigne, lu au lancement comme un `prompt_file`, jamais substitué. Il compte comme consigne déclarée pour la dérive (R3).
  - `expect` : fichier que le script doit avoir écrit dans le dossier (nom relatif). Sans `expect`, le dossier ne doit pas être vide.
  - `success_codes` : codes de sortie qui valent succès, `[0]` par défaut. Ajouté à la conception de départ : `Get-JiraExtract.ps1` sort en 2 sur une extraction partielle, que l'ancien lanceur laisse passer (l'agent conclut alors `PARTIEL` d'après le manifeste). Juger « code non nul = panne » aurait cassé ce cas.
  - `timeout` : 10 min par défaut, 1 h au plus, compté à part du délai de claude.
- **À l'exécution, dans le worker** (chemin unique, ADR-0002) : le dossier est `runs/<id>/prepare/`, calculé depuis l'identifiant du run reçu en argument (forme revérifiée), jamais lu dans `meta.json`. Sortie et erreur du script vont au transcript, secrets reconnaissables masqués ligne à ligne (comme la fin de sortie reprise dans le CR). Le worker écrit le champ `prepare` de `meta.json` (issue, cause, début, fin, durée, code de sortie, délai dépassé, dossier).
  - Échec (code hors `success_codes`, délai dépassé, `expect` absent, dossier vide) : le run finit en `PANNE`. La cause tient en une ligne (dernière ligne non vide de l'erreur, sinon de la sortie, secrets masqués). Le CR dit que Claude n'a pas été lancé et reprend la fin de la sortie. Coût : 0.
  - Stop pendant la préparation : `ARRETE`, Claude non lancé.
  - Succès : consigne = `_statut.md`, ligne des outils proposables, `preamble_file`, consigne de l'action, puis la ligne générique `Dossier préparé : <chemin absolu>`. Le dossier s'ajoute aux `--add-dir` du run, sans entrer dans l'instantané.
- **Mode skill** : `prepare` est interdit avec `skill` (au chargement, au lancement et dans le runner). La commande `/skill` doit rester seule en tête du message (ADR-0014) ; préambule et ligne finale n'y ont pas de place. Avec `skill_file`, le préambule précède le skill et la ligne finale vient avant le rappel du statut, qui reste la dernière ligne.
- **Isolement de claude** : `mcp: none` donne `--strict-mcp-config` et coupe les connecteurs claude.ai (`ENABLE_CLAUDEAI_MCP_SERVERS=false`). `setting_sources` donne `--setting-sources` avec des valeurs prises parmi `user`, `project`, `local`. Listes fermées, validées au chargement et revalidées dans `claudeArgs` : l'instantané relu est une donnée modifiable (ADR-0015).
- **Revalidation de l'étape relue** : avant de lancer le script, le worker revérifie l'étape de l'instantané (chemin absolu, extension, ni appareil ni réseau, arguments bornés sans contrôle ni autre jeton, délai, codes, `expect`). Le script lui-même vient de l'instantané, comme la `command` d'un runner `script` : même niveau de confiance, pas moins. Le worker refuse en plus toute étape de préparation dans l'instantané d'une suite (`parentRunId` posé) : `ECHEC`, ni script ni claude.
- **Risque résiduel accepté** : le worker exécute l'instantané, pas le registre (une action modifiée après le lancement ne change pas un run déjà créé). Un `meta.json` modifié pendant l'attente en file peut donc changer la commande de préparation ou retirer `mcp: none`, au même titre qu'il peut changer la consigne ou la `command` d'un runner `script`. Accepté parce que ce fichier n'est écrit que par AgenticOS, sur le poste d'Arnaud, dans un dossier qu'il est seul à synchroniser : qui peut le modifier peut déjà modifier les scripts du fournisseur eux-mêmes. Les valeurs qui ne passent qu'en arguments de claude (modèle, outils, dossiers, `mcp`, `setting_sources`) restent revalidées par leur forme.
- **Suite (ADR-0012)** : la préparation n'est jamais rejouée (`prepare` est retiré de l'instantané de la suite). Si l'action du registre déclare encore `prepare`, le dossier préparé reste lisible : celui du parent, dérivé de l'identifiant passé à `agenticos continue` (déjà validé), jamais de l'`id` du `meta.json`. Sans dossier à lui (suite d'une suite), c'est celui de la racine : son identifiant est lu dans le `meta.json` du parent, et n'est retenu que si la chaîne des `parentRunId`, relue run par run, y mène depuis le parent et que chaque maillon est un run de la même action. Identifiant de forme valide et dossier existant dans tous les cas. `mcp` et `setting_sources` viennent du registre.
- **Délai vu des lecteurs** : `startedAt` est posé avant la préparation. La règle « worker sans nouvelles » (`markOrphan`, place occupée dans la file) compte donc `timeout` plus `prepare.timeout`, ce dernier relu de l'instantané et borné à 1 h. Sans cela, un lecteur clôturait en `ECHEC` un run dont claude tournait encore.

## Conséquences

- Une routine AgentPO se déclare en entier dans son manifeste, avec son script d'extraction. La plomberie reste générique : un autre fournisseur peut préparer n'importe quelles données.
- Les données préparées vivent dans le dossier du run, synchronisé par OneDrive, et plus dans `journal/routines/extraits/` d'AgentPO.
- La cause d'une panne est moins précise qu'avec l'ancien lanceur, qui lisait la cause dans `_manifeste.json`. L'OS ne lit pas ce format. Pour retrouver la même précision, `Get-JiraExtract.ps1` doit écrire sa cause sur l'erreur standard en plus du manifeste.
- Le délai de préparation s'ajoute à celui de claude : une routine peut durer `prepare.timeout` + `timeout`.
- `setting_sources: [project, local]` retire aussi les skills du profil de l'utilisateur. Une action qui en dépend ne doit pas le déclarer.
- Le détail d'un run affiche une ligne « Préparation » (issue, durée, code de sortie).
- La preuve passe par le faux claude et un faux script de préparation (`test/prepare.test.ts`). Le premier run réel de `Get-JiraExtract.ps1` sous AgenticOS reste la recette d'Arnaud.
