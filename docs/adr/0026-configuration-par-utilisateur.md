# ADR-0026 — Configuration par utilisateur, rien en dur

Statut : Acceptée · 24 novembre 2026

Noms techniques renommés par ADR-0066 (#51) : `agenticos` → `izy-os`.

Issue #35, décisions D5 et D11 du grilling du 24 novembre 2026. Précise ADR-0003, ADR-0013 et ADR-0018 sans les remplacer.

## Contexte

Le code suppose un poste et une personne. L'audit du 24 novembre 2026 relève, dans `src/` seul, un nom propre dans les consignes envoyées à claude (« Réponses d'Arnaud », « Arnaud a examiné »), le dossier `\AgentPO\` du Planificateur figé comme défaut, le port 4680 recopié dans le serveur, le toast et le CLI, et des emplacements (runs, état, registre, persona, claude) qu'aucun réglage ne peut déplacer. Le partage du produit (M10) coûtera d'autant plus cher que ces suppositions se multiplient d'ici là.

Deux contraintes cadrent la réponse :

- l'app desktop Claude est un paquet MSIX (ADR-0020) : un process lancé depuis elle voit un `AppData` virtualisé. Un fichier rangé dans `AppData` ne serait pas le même selon que le serveur tourne depuis une session de l'app ou depuis la tâche planifiée ;
- pendant l'observation de M5, la production ne doit pas bouger : sans réglage, chaque chemin reste celui d'aujourd'hui, et rien n'est déplacé avant M10.

## Décision

- **Emplacement et format.** Un fichier YAML par utilisateur, `%USERPROFILE%\.agenticos\config.yaml` (`os.homedir()`, ni `AppData`, ni le dossier synchronisé). `AGENTICOS_CONFIG` le remplace (tests, autre emplacement). Absent : les défauts, sans message. Le dépôt porte `config.example.yaml`, toutes les clés en commentaire avec leur défaut.
- **Clés.** Chargement et validation dans `src/config.ts`.

  | clé | défaut | validation |
  |---|---|---|
  | `runsDir` | `<racine>\runs` | chemin absolu complet, hors racine de volume (`C:\`) |
  | `stateDir` | `<racine>\state` | chemin absolu complet, hors racine de volume (`C:\`) |
  | `registry` | `<racine>\actions.yaml` | chemin absolu complet d'un `.yaml` ou `.yml` |
  | `personaFile` | `<racine>\persona.yaml` | chemin absolu complet d'un `.yaml` ou `.yml` |
  | `port` | 4680 | entier de 1024 à 65535 |
  | `claudePath` | aucun (recherche habituelle) | chemin à lettre de lecteur (`X:\…`, ni partage réseau ni préfixe d'appareil) d'un fichier nommé `claude.exe` (casse libre) ; jamais `.cmd` ni `.bat` (un shell), ni un autre `.exe` (`cmd.exe` exécuterait la consigne reçue sur l'entrée standard) ; un UNC bloquerait `/api/health` hors réseau (`existsSync` synchrone) et enverrait NTLM |
  | `taskFolders` | `['\AgenticOS\']` | liste de 8 dossiers au plus, de forme `\Nom\` (celle d'ADR-0018) ; liste vide : aucune lecture |
  | `operatorName` | `l'utilisateur` | une ligne, 1 à 60 caractères, sans caractère de contrôle, de format ni bidi, et `^[\p{L}\p{M}'’ .-]+$` (lettres, marques, apostrophe, espace, point, trait d'union) |

  `<racine>` est la racine du code, déduite de l'emplacement de `src/config.ts` (ADR-0009). « Chemin absolu complet » : une lettre de lecteur ou un partage `\\serveur\partage` ; ni chemin relatif, ni `\dossier` relatif au lecteur courant, ni `C:dossier`, ni chemin de périphérique `\\?\`.
- **Deux défauts neutres.** `taskFolders` et `operatorName` ne reprennent pas la valeur d'aujourd'hui : ce sont des identités. `\AgentPO\` est le dossier d'un fournisseur, « Arnaud » une personne. Le nom entre dans une consigne envoyée à claude, d'où la borne de 60 caractères sur une ligne. L'élision suit le nom (« Note d'Arnaud », « Note de Laurent », « Note de l'utilisateur »).
- **Priorité, clé par clé.** Variable `AGENTICOS_*` existante, ou option du CLI, puis fichier, puis défaut : `AGENTICOS_RUNS_DIR`, `AGENTICOS_STATE_DIR`, `AGENTICOS_PERSONA_FILE`, `AGENTICOS_TASK_FOLDERS`, `AGENTICOS_CLAUDE`, `--registry`, `--port`. `claudePath` est essayé après `AGENTICOS_CLAUDE` et avant la recherche habituelle ; absent du disque, la recherche continue et `/api/health` signale `config:claudePath` (sans chemin). `operatorName` n'a pas de variable.
- **Fichier invalide : jamais d'exception.** Un run planifié n'a personne pour lire une pile d'erreur ; une faute de frappe ne doit pas faire tomber la routine du matin.
  - Clé invalide : ignorée, son défaut s'applique, avertissement `config:<clé>`. Les autres clés valent.
  - Clé inconnue : ignorée, avertissement `config:inconnue:<clé>` (une faute de frappe sur un nom de clé se voit).
  - Fichier illisible (YAML invalide, clé en double, racine qui n'est pas une table, plus de 64 Ko, erreur de lecture, fichier en UTF-16 ou octets qui ne sont pas de l'UTF-8 : le message demande de réenregistrer en UTF-8 ; le BOM UTF-8 du Bloc-notes est accepté) : tous les défauts, erreur `config`. Un YAML cassé ne dit pas quelles valeurs sont sûres ; en garder une partie mélangerait l'intention et l'accident.
  - Écarté : refuser de lancer un run (la routine tombe pour une virgule). Écarté : garder la dernière configuration valide (un état caché qui ne se relit pas, contre ADR-0003).
- **Messages.** Jamais de chemin absolu ni la valeur refusée : le fichier est nommé `%USERPROFILE%\.agenticos\config.yaml` (ou `AGENTICOS_CONFIG`), une clé inconnue n'est citée que si son nom est simple. Seule la commande `serve` les écrit sur la sortie d'erreur (console du serveur) ; les autres commandes du CLI restent muettes, car le launcher lit le premier paragraphe de leur stderr (`usageMessage`, `translateCliExit`) : un avertissement de configuration transformerait un refus 409 en 400. Le serveur les donne aussi, au démarrage puis dans le tableau `errors` de `/api/health` (`id`, `message`, `fix`, `at`), où `fix` ouvre le fichier dans le Bloc-notes. Le worker n'a pas de console : il n'écrit rien.
- **Qui lit, et quand.** Le CLI, le worker et le serveur lisent le fichier une fois par process, au premier besoin, et gardent le résultat. Un CLI ou un worker vit le temps d'un run : chaque run voit le fichier à jour. Le serveur garde la configuration de son démarrage : port, registre, dossier des runs et dossiers du Planificateur ne changent pas sous un serveur qui tourne. Une modification du fichier après son démarrage est signalée dans `/api/health` (`config:modifiee`, signature `stat` comme ADR-0013) : il faut redémarrer la tâche du serveur. Écarté : relire à chaud. Le CLI lancé par le serveur prendrait déjà le nouveau `runsDir` pendant que l'index suit l'ancien ; un rechargement partiel ferait diverger les deux sans le dire.
- **Tests.** Sous `node --test` (variable `NODE_TEST_CONTEXT`), sans `AGENTICOS_CONFIG`, le fichier du poste n'est jamais lu : les tests prennent les défauts, et ceux qui testent la configuration écrivent un fichier temporaire désigné par `AGENTICOS_CONFIG`. Limite : `NODE_TEST_CONTEXT` n'existe que sous `node --test` avec isolation ; un test lancé seul (`node test/x.test.ts`) ou avec `--test-isolation=none` lit la vraie configuration du poste. Les tests qui lancent un run posent donc `AGENTICOS_CONFIG` vers un fichier temporaire.
- **Rien en dur.** Tout nouveau code qui a besoin d'un chemin, d'un port, d'un nom de personne, d'un dossier de fournisseur ou d'un emplacement d'outil le lit dans la configuration : une clé dans `src/config.ts`, avec un défaut neutre ou déduit de la racine du code, documentée dans `config.example.yaml` et le guide. Restent permis : les chemins relatifs à la racine du code (`prompts/`, `scripts/`, `dist/`), `127.0.0.1` (invariant réseau), les dossiers système (`SystemRoot`), les noms de fournisseurs dans les manifestes et la prose datée des docs.

## Conséquences

- Sans fichier, tout reste en place sauf les deux défauts neutres : le Planificateur ne lit plus que `\AgenticOS\`, et les consignes de suite parlent de « l'utilisateur ». Le poste d'Arnaud doit avoir son fichier, avec `operatorName` et `taskFolders`, avant que ce code n'arrive en production.
- Plusieurs copies du code sur un poste (production dans OneDrive, worktree de développement) lisent le même fichier. Un chemin qui y est écrit vaut pour toutes ; une clé de chemin laissée absente garde chaque copie sur sa propre racine.
- `scripts/Show-Toast.ps1` garde 4680 en repli si la variable manque ; le worker lui passe toujours le port de la configuration. Un serveur lancé avec un `--port` différent de la configuration envoie encore les toasts vers le port configuré.
- Limite acceptée : si le fichier change entre le CLI et son worker, le worker lit la version nouvelle ; les deux process d'un même run peuvent voir deux configurations. La fenêtre dure quelques secondes ; elle n'est pas corrigée.
- Limite : `scripts/Start-Server.ps1` (en production) écrit ses journaux dans `<racine>\state` même si `stateDir` est configuré ; seul le serveur suit `stateDir`. Le script sera aligné avec M10.
- `persona.yaml` et les manifestes restent des données de l'utilisateur, hors de cette ADR : `personaFile` permet d'avoir les siennes.
- Restent pour M10 : le dossier `\AgenticOS\` et le nom `serveur` de `Install-StartupTask.ps1`, le verrou de file (`AGENTICOS_LOCK_DIR`), le format `agentpo-execution-log` du journal hérité (retiré avec lui le 30 novembre 2026, ADR-0043).
