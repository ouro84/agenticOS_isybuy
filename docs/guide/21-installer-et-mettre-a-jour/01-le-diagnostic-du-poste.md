# Le diagnostic du poste

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\Test-Station.ps1
```

Le script tourne sous Windows PowerShell 5.1, avant même que Node soit installé. Il ne modifie rien : ni fichier, ni tâche, ni configuration. Il écrit un objet JSON sur la sortie standard, en ASCII pur (les accents passent en `\uXXXX`), et sort avec :

- 0 : aucun écart bloquant ;
- 1 : au moins un écart bloquant ;
- 2 : le diagnostic n'a pas pu se faire (racine introuvable, erreur imprévue) ; le JSON porte alors `erreur` et ce qui a déjà été contrôlé.

`-Root <dossier>` vise un autre clone que celui du script.

## Deux étages

Le script fait lui-même les contrôles qui n'ont pas besoin de Node. Dès que Node 24 et `node_modules` sont là, il appelle `node src\cli.ts diagnostic --json`, qui réutilise le code du serveur pour le reste, puis il fusionne. Il appelle enfin le diagnostic de chaque fournisseur chargé (voir [La procédure d'un fournisseur](02-la-procedure-d-un-fournisseur.md)).

`izy-os diagnostic` (sans `--json`) affiche l'étage Node seul, une ligne par contrôle.

## Ce qu'il contrôle

Dans l'ordre de la sortie :

| Contrôle | Ce qui est vérifié |
|---|---|
| `app-desktop` | Lancé depuis l'app desktop (un processus parent sous `\WindowsApps\Claude_`) ; copies virtuelles de `claude.exe` ou d'`izy-os.cmd` présentes |
| `node` | `node.exe` dans le `PATH`, version 24 ou plus |
| `npm` | `npm.cmd` à côté de `node.exe` |
| `git` | `git` dans le `PATH` |
| `dossier` | Installation hors OneDrive (`%OneDrive%`, `%OneDriveCommercial%`, `%OneDriveConsumer%`) |
| `clone` | `.git` et `package.json` présents ; fichiers modifiés localement |
| `node-modules` | `npm ci` fait après le dernier `package-lock.json` (à travers une jonction s'il y en a une) |
| `npm-link` | Commande `izy-os` liée à ce clone (facultatif) |
| `tache-serveur` | `scripts\Install-StartupTask.ps1 -Verify` passe |
| `etage-node` | N'apparaît que si l'étage Node n'a pas pu tourner |
| `config` | `config.yaml` lisible, sans clé refusée |
| `build` | `dist\index.html` présent et plus récent que `web\` |
| `fournisseurs`, `fournisseur:<nom>` | Fichier des accords lisible ; état de chaque fournisseur (chargé, en attente, refusé, absent, invalide) ; copies écartées (`fournisseur:<nom>:copies`) |
| `valeurs-poste` | Valeurs de poste réglées et valides (ADR-0065) ; une facultative non réglée est citée, sans écart (#231). Une valeur citée par une action mais pas encore en place (requise non réglée, dossier pas créé, clone pas fait) est un écart facultatif, comptée une fois par fournisseur : les actions qui la citent sont retirées, et le diagnostic du fournisseur dit si elle bloque (#227). Une erreur du bloc `poste:` est bloquante ; une valeur refusée (forme, genre) reste une erreur du registre |
| `registre` | Autres erreurs de manifeste (hors valeurs de poste) |
| `taches` | Tâches planifiées qui lancent une action inconnue, ou dont `node.exe` ou `cli.ts` a disparu |
| `serveur` | Le serveur répond sur `http://127.0.0.1:<port>/api/health` et sert le commit du clone (#50) |
| `claude` | `claude.exe` trouvé par le serveur, sinon par la recherche du runner |
| `login` | Login claude.ai valide pour les runs, d'après le serveur |
| `<fournisseur>:…` | Contrôles du diagnostic du fournisseur ; `fournisseur-non-diagnostique` pour un fournisseur dont le nom ne peut pas préfixer des ids |
| `jeton-oauth` | Variable utilisateur `CLAUDE_CODE_OAUTH_TOKEN` posée (vue par son seul nom) |

Un id déjà vu reçoit un suffixe (`#2`, `#3`…) : les ids de la sortie sont uniques.

Quand le serveur répond, `claude` et `login` prennent sa réponse : il tourne hors de l'app desktop, comme les runs. Le diagnostic ne lance jamais `claude` : toute instance réécrit `~\.claude.json`. Sans serveur, le login est donc « à vérifier » par `claude auth status`. Le serveur date son dernier verdict sur le login (`claude.loginCheckedAt` de `/api/health`) : tant qu'il n'en a pas (sonde en vol, ou `claude` installé après son démarrage), le diagnostic le dit et il suffit de le relancer une minute plus tard. Un login absent est relu toutes les 30 secondes pendant 15 minutes : après `claude auth login`, le diagnostic le voit dans la minute (#227).

Le diagnostic ne lit aucun secret : ni le login (seulement le verdict du serveur), ni la ligne de commande des processus, ni la valeur d'une variable.

## Le format

```json
{
  "format": 1,
  "outil": "izy-os",
  "contexte": { "racine": "C:\\Users\\l\\izy\\izy-os", "commit": "a653cff…", "appDesktop": true, "port": 4680, "scheduleFolder": "\\izy-os\\" },
  "controles": [
    { "id": "node", "etat": "ok", "gravite": "bloquant", "constat": "node v24.19.0 (C:\\Program Files\\nodejs\\node.exe)" },
    { "id": "node-modules", "etat": "ecart", "gravite": "bloquant", "constat": "dependances non installees",
      "correction": { "code": "lancer-npm-ci", "mode": "commande", "commande": "powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\\Users\\l\\izy\\izy-os\\scripts\\Install-Dependencies.ps1'", "dossier": "C:\\Users\\l\\izy\\izy-os" } }
  ],
  "resume": { "ok": 17, "ecart": 1, "avertissement": 3, "ignore": 0, "bloquants": 1 }
}
```

- `etat` : `ok`, `ecart`, `avertissement` (rien d'obligatoire à faire), `ignore` (un préalable manque, le contrôle n'a pas pu se faire).
- `gravite` : `bloquant` ou `facultatif`. Seul un écart bloquant fait sortir en 1.
- `correction.mode` : `commande` (la session la lance après accord, dans `dossier` s'il est donné), `terminal` (geste humain dans un terminal Windows ouvert depuis le menu Démarrer, hors de l'app), `info` (rien à lancer : la session explique).
- `commande` est une commande PowerShell. Les chemins y sont entre apostrophes ; une apostrophe d'un chemin, droite ou typographique (U+2018 à U+201B, que PowerShell lit aussi comme apostrophe), y est doublée.

## Les codes de correction

| Code | Mode | Ce que fait la session |
|---|---|---|
| `app-desktop` | info | Rappelle que les gestes sous AppData se font dans un terminal |
| `installer-node` | commande ou info | `winget install --id OpenJS.NodeJS.LTS -e …` ; sans winget, explique comment l'obtenir (App Installer) |
| `mettre-a-jour-node` | commande | `winget upgrade --id OpenJS.NodeJS.LTS -e …` |
| `reinstaller-node` | info | Réinstaller Node : npm manque à côté de `node.exe` |
| `relancer-session` | info | L'outil vient d'être installé mais le `PATH` de la session est ancien : relancer la session |
| `installer-git` | commande | `winget install --id Git.Git -e …` |
| `deplacer-hors-onedrive` | info | Recloner dans un dossier hors OneDrive (`%USERPROFILE%\izy` par défaut) |
| `cloner-izy-os` | info | La racine n'est pas un clone : reprendre le prompt d'installation |
| `modifications-locales` | info | Fichiers modifiés : demander quoi en faire avant un `git pull` |
| `relancer-diagnostic` | info | Panne passagère (git, Planificateur, étage Node) : relancer |
| `lancer-npm-ci` | commande | `scripts\Install-Dependencies.ps1` : `npm ci` dans la racine, ou à côté de la cible si `node_modules` est une jonction, qui reste intacte (#50) |
| `lancer-npm-link` | commande ou terminal | `npm.cmd link` dans la racine ; dans un terminal depuis l'app |
| `corriger-config` | info | Lire le constat, corriger `config.yaml` (`%USERPROFILE%\.izy-os\config.yaml`) |
| `lancer-build` | commande | `npm.cmd run build` dans la racine |
| `corriger-fournisseurs-json` | info | `state\fournisseurs.json` illisible : le corriger ou le retirer |
| `installer-fournisseur` | info | Aucun fournisseur chargé : suivre la procédure du fournisseur choisi |
| `accepter-fournisseur` | commande | `node '<racine>\src\cli.ts' fournisseur accepter --dossier '<dossier>'`, après mon accord |
| `fournisseur-en-double` | info | Une autre copie du même fournisseur est écartée : rien à faire, ou la ranger |
| `corriger-manifeste` | info | Lire l'erreur du manifeste, chez son fournisseur |
| `regler-valeur-poste` | info | Écrire la valeur nommée dans `config.yaml`, sous `poste:` (ADR-0065) |
| `reparer-tache` | info | Réécrire la planification de l'action (écran Lancer, ou `izy-os schedule`) |
| `demarrer-serveur` | commande | `Start-ScheduledTask -TaskPath '<dossier>' -TaskName 'serveur'` |
| `redemarrer-serveur` | commande | Le serveur sert un autre commit que le clone (mise à jour pas encore redémarrée) : `node '<racine>\src\cli.ts' mise-a-jour redemarrer --attendre 30`, qui attend qu'aucun run ne tourne et qu'aucune tâche ne parte dans les 30 minutes (#50) |
| `installer-tache-serveur` | commande | `powershell -NoProfile -ExecutionPolicy Bypass -File '<racine>\scripts\Install-StartupTask.ps1'` |
| `installer-claude` | commande | `irm https://claude.ai/install.ps1 \| iex` (installeur natif, hors AppData) |
| `verifier-claude-hors-app` | terminal | Vérifier dans un terminal que `claude.exe` existe vraiment (la copie vue depuis l'app peut être virtuelle) |
| `login-claude` | terminal | `claude auth login` dans un terminal Windows hors de l'app |
| `verifier-login` | commande | `claude auth status`, après accord : le serveur ne répond pas |
| `verifier-login-hors-app` | terminal | `claude auth status` dans un terminal Windows hors de l'app |
| `retirer-jeton-oauth` | info | `CLAUDE_CODE_OAUTH_TOKEN` ne porte ni connecteurs ni plugins : la retirer des variables utilisateur |
| `procedure-fournisseur-absente` | info | Le fournisseur ne livre pas encore `INSTALL.md` ou son diagnostic, ou son nom ne peut pas préfixer des ids |
| `diagnostic-fournisseur-illisible` | info | Le diagnostic du fournisseur n'a pas rendu un JSON au format 1 : le signaler à son fournisseur |

Un fournisseur ajoute ses propres codes, préfixés dans la sortie par son nom (`AgentPO:python` avec le code `installer-python`, par exemple) : sa procédure les explique.

## Pour les tests

`IZY_OS_DIAG_APP` force le contexte : `non`, ou un nom de paquet de la forme `Claude_<version>_<archi>__<éditeur>`. Les tests posent aussi `APPDATA` et `LOCALAPPDATA` vers des dossiers temporaires et un faux `src\cli.ts` comme étage Node.
