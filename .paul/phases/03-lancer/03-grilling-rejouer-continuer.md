# Grilling : Rejouer, Continuer par `--resume`, chaîne de runs (plan 03-03)

Séance du 16 octobre 2026, session autonome. Interrogateur : subagent Opus en effort élevé (31 questions). Il a lu les
ADR, le code, `claude --help` (2.1.278) et la documentation de Claude Code (sessions, headless, agent-sdk/sessions,
model-config). Réponses et décisions : session principale. Décisions structurantes dans ADR-0012.

## Erreurs factuelles relevées dans l'ébauche

1. Un `cwd` différent ne fait plus échouer `--resume` : depuis Claude Code 2.1.223, la recherche couvre les autres projets
   de la machine. L'emplacement des sessions est documenté (`~/.claude/projects/<projet>/<id>.jsonl`) ; seul le format
   est interne.
2. La cause d'un échec ne se lit pas sur stderr aujourd'hui : sans `result`, `claudeOutcome` écrit « claude sorti en code
   N sans résultat » (`worker.ts`) et stderr ne va qu'au CR.
3. Le coût rapporté d'une reprise inclut les runs précédents (doc headless) : le stocker tel quel compte deux fois.
4. `launchByCli` lance le CLI avec `stdin: 'ignore'` : il faut un second chemin pour la consigne.
5. Rejouer par `meta.params` repasse les valeurs résolues, défauts compris : un défaut changé dans le manifeste n'est
   pas repris.
6. `--replay-of` serait lu comme un paramètre par `parseRunArgs`, et `fillMeta` perd tout champ non déclaré.
7. Sans `--fork-session`, le parent et ses suites partagent le même `session_id` : une clé de doublon sur `parentRunId`
   laisse deux reprises concurrentes mêler leurs messages dans un même transcript.
8. La preuve prévue (« STATUT: OK — reprise ») ne prouve pas la reprise du contexte et fausse l'état du brief
   (`state_of`).

## Questions et réponses

### Problème et options

**Q. `--resume`, ou une nouvelle session qui reçoit le CR du parent ?** `--resume`. R21 et ADR-0006 le demandent, et c'est
ce qui donnera à « Autoriser et continuer » (M3) le contexte complet sans recalcul. La rétention de 30 jours et la
limite « même machine » sont traitées par un pré-contrôle : le bouton se grise avec la raison, plutôt qu'un run payant
qui échoue.

**Q. Fork systématique ?** Oui, `--fork-session` à chaque Continuer. Chaque suite a sa propre session : Continuer depuis
n'importe quel run de la chaîne reprend exactement la fin de ce run ; un Stop sur une suite (`taskkill /F`) n'abîme pas la
session du parent ; deux reprises du même parent ne se mêlent jamais. C'était la question au plus fort enjeu.

### Rejouer

**Q. Registre actuel ou instantané du parent ?** Registre actuel, avec les valeurs de paramètres du run. Rejouer, c'est
relancer l'action ; le nouveau run prend son propre instantané au lancement, donc ADR-0009 tient (ce qui tourne est ce qui
est validé maintenant) et la consigne exécutée reste lisible dans son `meta.json`. Les valeurs repassées sont les valeurs
résolues : « les mêmes paramètres » au sens de R20, défauts compris. Consigné.

**Q. Paramètre devenu invalide, action retirée ?** Le refus du CLI (400) s'affiche, avec un lien « Ouvrir le formulaire »
prérempli des valeurs du run. Action absente du registre : 409 « action retirée du registre », sans spawn.

**Q. Trace de la relance ?** Flag réservé `--replay-of <id>` traité par une branche dédiée de `parseRunArgs` (comme
`--detach`), champ `replayOf` déclaré dans `RunMeta` et repris par `fillMeta`. Un nom de paramètre `replay-of` ou
`continue-of` devient réservé.

**Q. Entrée héritée du journal AgentPO ?** Rejouer est permis quand son action est connue du registre (les quatre routines
n'ont pas de paramètre) : c'est le chemin qui évite PowerShell pour relancer une routine en échec. Continuer est
impossible (aucune session connue).

### Continuer

**Q. Commande `continue` ou `run --continue-of` ?** Commande `agenticos continue <id>`, qui partage `launchRun`, la file,
le verrou, l'anti-doublon et le worker. « Un seul chemin d'exécution » tient : CLI, worker détaché, `runs/<id>/`. Codes de
sortie 0 à 4 d'ADR-0009 et ADR-0011. ADR-0012 le consigne.

**Q. Consigne ?** Par `--prompt-file <chemin>` ou par l'entrée standard quand elle n'est pas un terminal ; refus (code 2) si
l'entrée est un terminal sans `--prompt-file`. 64 Ko au plus, UTF-8, non vide. Le serveur écrit la consigne sur le stdin du
CLI (Node vers Node : aucun passage par l'encodage de PowerShell).

**Q. Préconditions ?** Vérifiées par le CLI avant toute création (code 2) : parent final, runner `claude`, `sessionId`
présent, run de cette machine (`host`), `cwd` existant, fichier de session présent (`<config>/projects/*/<id>.jsonl`,
config = `CLAUDE_CONFIG_DIR` ou `~/.claude`), action encore déclarée au registre. Le serveur expose le résultat du
pré-contrôle dans la vue d'un run (`continuable: true | raison`) pour griser le bouton.

**Q. Identité de la suite ?** Instantané du parent : même `cwd`, même modèle (`--model` repassé), même timeout ; consigne
remplacée. `allowedTools` = outils du parent **présents encore** dans l'action du registre (intersection) : un outil retiré
du manifeste ne revit pas. Aucun `--permission-mode`, aucun outil ajouté : la suite n'a jamais plus de droits que le
parent avant M3. Un test d'arguments le prouve.

**Q. Préambule ?** Réinjecté en entier, comme pour tout run : le CR d'une suite doit finir sur `STATUT:`.

**Q. Parent `ARRETE` ou `TIMEOUT` ?** Accepté, avec un avertissement dans l'interface et une note de l'OS en tête de
consigne : « Note d'AgenticOS : le run précédent a été interrompu (<statut>) ; un appel d'outil a pu être coupé, vérifie son
effet avant de le refaire. » C'est de la plomberie, pas du savoir métier.

**Q. Coût cumulé ?** `meta.json` garde le coût rapporté (`reportedCostUsd`) ; `costUsd` d'une suite = rapporté moins le
rapporté du parent quand le rapporté est cumulé. Le vrai run de preuve dira si un fork rapporte un coût cumulé ; la
formule s'ajuste sur cette mesure.

**Q. Cause d'un échec de reprise ?** Sans `result`, la cause reprend la première ligne utile de stderr (bornée), et un motif
connu (« No conversation found ») donne « session introuvable ». Le format réel est relevé pendant le vrai run.

### Chaîne

**Q. `parentRunId` seul ?** Plus `rootRunId`, écrit à la création (racine du parent, ou le parent). Avec le fork, c'est un
arbre : le détail montre « Suite de … » et la liste des suites ; l'historique regroupe les runs sous leur racine avec le
nombre de suites. Parcours avec ensemble des runs visités ; parent absent ou d'une autre machine : la suite s'affiche seule
avec la mention « run d'origine introuvable ».

**Q. Boîte CR ?** Un run qui a une suite sort de la boîte : Arnaud y a donné suite. La suite suit les règles habituelles.

**Q. Recherche ?** Un run trouvé affiche « Suite de … » ; pas de regroupement dans les résultats.

### Anti-doublon et file

**Q. Clé ?** `continue:<parentRunId>` : deux clics sur Continuer du même parent donnent un seul run, même avec le fork. Une
suite ne bloque ni un Rejouer ni un `run` simple de la même action (clés distinctes). Une suite passe par la file ; si
elle y dépasse 2 h, elle finit en `TIMEOUT` et sa consigne reste lisible dans son instantané, pour la relancer.

### Vision long terme

**Q. M3 ?** Pas de flag `--allow-tool` maintenant : une fonction interne `extraTools = []`. M3 ajoutera le flag avec la
vérification, dans le CLI, que chaque outil figure dans les propositions du parent. ADR-0006 se lit « en plus des outils
du parent ».

**Q. M5 ?** Continuer est un geste manuel ; aucune routine planifiée ne l'appelle.

### Preuves

**Q. Quel vrai couple de runs ?** `brief-etat` (haiku, lecture ArtifactData), puis Continuer avec « Recopie mot pour mot ta
ligne STATUT précédente, puis rien d'autre » : la réponse dépend du contexte du parent, l'état du brief reste exact, et on
relève `session_id` (nouveau attendu avec le fork), `total_cost_usd` (cumulé ou non), le modèle de `init` et les
arguments. Tout le reste par fake-claude, qui enregistre déjà ses arguments et son stdin.

## Décisions

| Décision | Portée |
|---|---|
| Continuer = `agenticos continue <id>`, `--resume <sid> --fork-session`, consigne par `--prompt-file` ou stdin non TTY | ADR-0012 |
| Préconditions dans le CLI (final, claude, sessionId, host, cwd, fichier de session, action déclarée) ; `continuable` dans la vue | ADR-0012 |
| Suite = instantané du parent, `allowedTools` ∩ registre, aucun `--permission-mode` ; `extraTools` interne pour M3 | ADR-0012 |
| Rejouer = registre actuel + valeurs du run, `--replay-of`, `replayOf` ; héritées rejouables si l'action est connue | ADR-0012 |
| `parentRunId` + `rootRunId` ; arbre ; run avec suite hors de la boîte | ADR-0012 |
| Clé de doublon `continue:<parentRunId>` | ADR-0012 (précise ADR-0011) |
| `reportedCostUsd` et coût différentiel ; cause lue sur stderr sans `result` | Plan 03-03 |
| Note d'interruption en tête de consigne pour un parent ARRETE ou TIMEOUT | Plan 03-03 |
