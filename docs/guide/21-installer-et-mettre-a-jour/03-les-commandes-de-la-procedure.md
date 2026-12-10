# Les commandes de la procédure

Deux sous-commandes servent la procédure d'installation (ADR-0067). On peut aussi les lancer à la main. Sans `npm link`, `izy-os` s'écrit `node '<racine>\src\cli.ts'`.

## `izy-os config ajouter`

```powershell
izy-os config ajouter operatorName 'Camille'
izy-os config ajouter poste.AgentPO.specs 'C:\Users\camille\izy\Specs'
izy-os config ajouter port 4681 --json
izy-os config ajouter cloudConnectors --fichier "$env:TEMP\connecteurs.json"
```

Ajoute une clé à `config.yaml` (`%USERPROFILE%\.izy-os\config.yaml`, ou le fichier de `IZY_OS_CONFIG`), le crée s'il manque.

- `<clé>` : une clé de la [configuration](../17-configuration-par-utilisateur.md), ou `poste.<fournisseur>.<valeur>` pour une [valeur de poste](../14-declarer-une-action/06-declarer-des-valeurs-de-poste.md). Le bloc `poste` entier ne s'écrit pas d'un coup.
- `<valeur>` : du texte, entre apostrophes (une apostrophe dans la valeur se double : `'N''Golo'`) ; avec `--json`, un entier ou un booléen.
- `--fichier <valeur.json>` : la valeur en JSON, lue dans un fichier UTF-8. C'est le chemin d'une liste ou d'une table qui contient des textes (`cloudConnectors`, `providerRoots`) : Windows PowerShell 5.1 retire les guillemets doubles d'un argument passé à un programme.
- La valeur passe la même règle qu'au chargement. Une valeur de poste doit en plus être un chemin à lettre de lecteur qui existe. Un nombre écrit sans `--json` est refusé, et le message le dit.
- Une clé déjà réglée n'est jamais changée : la commande dit sa valeur et sort en 3. La comparaison se fait après la même mise en forme qu'au chargement : `C:\izy\Specs\` et `C:\izy\Specs` sont la même valeur. Pour changer une clé, éditer le fichier à la main.
- Les commentaires et les autres clés restent tels quels. Un fichier illisible, en UTF-16 ou non UTF-8 n'est jamais écrasé.

Codes : 0 ajoutée (ou déjà à cette valeur), 3 déjà réglée à une autre valeur, 2 refus « Configuration impossible : … » ou erreur d'usage, 1 écriture impossible (le disque a refusé ; message sans ce préfixe). Le serveur prend la clé à son redémarrage.

## `izy-os installation verifier`

```powershell
izy-os installation verifier --depuis '2026-12-10T09:00:00+01:00' --action synchro-graphes --attendre 30
```

Dit si les vrais runs de la fin d'installation sont bons. Lecture seule : elle ne lance rien.

Depuis `--depuis` (horodatage ISO 8601, `Get-Date -Format o`), elle exige :

| Run | Doit finir sur | Se lance |
|---|---|---|
| `sante-connecteurs` | `OK` | par sa tâche du Planificateur, sinon depuis le dashboard |
| l'action légère (`--action`) | `OK` | depuis le dashboard, par moi |
| chaque routine posée (tâche active de `scheduleFolder` qui lance une action) | `OK`, `PARTIEL`, `A_VALIDER` ou `A_REPONDRE` | `Start-ScheduledTask` |

Pour chaque élément, elle dit : ok, en cours, à lancer, à reprendre (run fini sur un autre statut, avec sa cause, mise sur une ligne et raccourcie) ou inconnue (routine dont l'action n'est plus au registre). Un élément à lancer ou à reprendre porte son geste : la commande du Planificateur, que la session lance, ou l'adresse de sa fiche dans le dashboard, où je clique « Lancer ».

- `--attendre <minutes>` (0 à 120) : relit toutes les 15 secondes tant qu'un run tourne ou n'est pas encore apparu, jusqu'au délai. Un run raté arrête l'attente : il faut le relancer.
- `--json` : la même chose en JSON (format 1, ASCII), avec `valide` et `termine`.

Codes : 0 installation vérifiée ; 1 pas encore (run absent, en cours, raté, routine inconnue, Planificateur illisible, `scheduleFolder` absent de `taskFolders`) ; 2 erreur d'usage (horodatage, `--action` absent du registre).
