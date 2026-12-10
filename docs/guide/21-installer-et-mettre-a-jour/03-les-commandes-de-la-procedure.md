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

## `izy-os mise-a-jour`

Les garde-fous de la porte « mise à jour » (#50, ADR-0068). Trois sous-commandes, dans l'ordre où la procédure les lance.

### `mise-a-jour verifier`

```powershell
izy-os mise-a-jour verifier
```

L'avis, avant tout geste. Pour iZy OS et pour chaque fournisseur chargé, elle interroge le dépôt distant (`git fetch`, sans jamais demander de connexion) et dit :

- le commit installé, le commit distant et le nombre de commits à tirer ;
- les entrées du journal des versions (`CHANGELOG.md`) publiées depuis le commit installé, et à part chaque rubrique « Migration », dont les gestes se font un par un après mon accord ;
- les modifications locales, qui arrêtent la mise à jour : la procédure me demande quoi en faire et ne les écrase jamais ;
- pour iZy OS, le commit que le serveur sert : différent du clone, un redémarrage est en attente ;
- une mise à jour déjà tirée mais pas encore servie (« Mise à jour en cours ») : ses entrées et ses migrations restent affichées jusqu'au redémarrage, pour qu'une reprise après une coupure ne les perde pas ;
- la fenêtre : runs en cours, tâches qui tournent, prochain départ planifié.

Elle ne change rien d'autre que le dossier `.git` (ce que le fetch y range). `--json` : la même chose en JSON (format 1, ASCII). Codes : 0 tout est à jour ; 1 une mise à jour est disponible, ou en cours ; 3 mise à jour bloquée (des commits locaux que le dépôt distant n'a pas alors qu'il a avancé, ou une branche sans amont : `appliquer` la refuserait) ; 2 iZy OS illisible (pas un clone, commande git en échec, fetch impossible : réseau ou accès au dépôt).

### `mise-a-jour appliquer`

```powershell
izy-os mise-a-jour appliquer --attendre 30
```

Prépare la mise à jour dès qu'iZy OS ou un fournisseur en a une, et tire iZy OS seul : les fournisseurs se tirent ensuite, par leur propre procédure, serveur arrêté.

- Elle refuse, sans rien toucher, des modifications locales, une branche qui a des commits que le dépôt distant n'a pas, ou une branche sans amont.
- Elle attend une fenêtre libre : aucun run en cours, aucune tâche planifiée qui tourne ni qui part dans les 30 minutes. Les routines lancent iZy OS sans passer par le serveur ; une réinstallation des dépendances sous leurs pieds les ferait tomber.
- Puis elle arrête la tâche `serveur`, tire le dépôt distant en avance rapide, réinstalle les dépendances si `package-lock.json` a changé (`scripts\Install-Dependencies.ps1`, qui garde une jonction `node_modules`) et reconstruit le dashboard après tout pull ou toute réinstallation (le dashboard embarque aussi du code de `src\`).
- Le pull note la mise à jour en cours dans le dossier `.git` du clone (`izy-os-mise-a-jour.json`) ; `redemarrer` l'efface quand le serveur sert le nouveau commit.
- Le serveur reste arrêté : le dashboard ne répond plus jusqu'à `mise-a-jour redemarrer`. Les routines, elles, continuent de partir.

Relancée après une coupure, elle ne refait que ce qui reste, et reconstruit le dashboard tant qu'une mise à jour est en cours. Rien à tirer nulle part et tout construit : elle ne fait rien, et laisse le serveur tel quel. Codes : 0 fait (serveur arrêté) ou rien à faire (dit) ; 1 la fenêtre est restée occupée (la sortie dit par quoi) ; 3 refus ; 2 une étape a échoué, nommée. Après un pull en échec, le clone peut être à moitié mis à jour : la sortie renvoie à `git status`, et rien ne se relance avant que j'aie décidé quoi faire ; après un échec des dépendances ou du build, une relance reprend là.

### `mise-a-jour redemarrer`

```powershell
izy-os mise-a-jour redemarrer --attendre 30
```

Arrête la tâche `serveur` (même si le serveur ne répond pas : il peut être lent ou en train de démarrer), la démarre, puis attend au plus 2 minutes qu'il serve le commit du clone. Elle n'attend une fenêtre libre que si le serveur répond : démarrer un serveur arrêté ne gêne aucun run. Si le serveur de ce poste sert un autre clone (un dossier de développement, par exemple), elle ne touche à rien. Sert à la fin d'une mise à jour, à l'étape 7 de l'installation et à la correction `redemarrer-serveur` du diagnostic. Codes : 0 fait, 1 fenêtre occupée (le serveur n'est pas touché), 2 échec ou autre clone (relancer le diagnostic, qui dit la cause).

`--attendre <minutes>` (0 à 120, avec `appliquer` et `redemarrer`) relit la fenêtre toutes les 15 secondes jusqu'au délai.
