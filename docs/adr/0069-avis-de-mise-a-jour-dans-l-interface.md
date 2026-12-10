# ADR-0069 — Avis de mise à jour dans l'interface

Statut : Acceptée · 10 décembre 2026

Issue #225 (M10). Décisions D530 à D539 du grilling du 10 décembre 2026 (`.paul/phases/11-partage/225-grilling.md`), qui appliquent D430 et D408 (`49-50-grilling.md`). Complète ADR-0068 (mise à jour gardée, journal des versions et commit servi). Respecte ADR-0002 (le serveur ne garde aucun état qu'il ne puisse relire), ADR-0003 (fichiers = vérité), ADR-0015 (rien de non fiable en ligne de commande) et ADR-0026 (rien en dur).

## Contexte

Depuis #50, `izy-os mise-a-jour verifier` sait dire si iZy OS ou un fournisseur a des commits à tirer, avec les entrées nouvelles du journal des versions et leurs migrations. Mais il faut le lancer dans une session. Un PO installé ne doit pas dépendre d'Arnaud pour apprendre qu'une version est publiée (D408). D430 demande que le serveur le dise lui-même, en lecture seule, avec le résumé du journal et la phrase à coller dans Claude Code.

## Décision

### Le serveur lit, une fois par jour (D530, D532, D535)

- `src/server/updates.ts` (`UpdateWatcher`) lit l'avis 30 s après le démarrage du serveur, puis toutes les `updateCheckHours` heures (24 par défaut ; de 0 à 168 ; 0 coupe l'avis). Une seule lecture est en vol, et aucune requête ne l'attend. L'avis est aussi coupé sous `node --test` et par `IZY_OS_NO_UPDATE_CHECK=1`.
- La lecture réutilise les pièces de `verifier` : `readRepo` (fetch sans invite, délai de 60 s, `git status --no-optional-locks`) et `newEntries`. Elle porte sur iZy OS et sur chaque fournisseur chargé du registre courant. Elle ne lit ni la fenêtre ni le Planificateur : l'avis ne juge pas quand mettre à jour, la procédure le fait.
- **Écritures.** Le serveur n'écrit que ce que `git fetch` écrit dans `.git` : refs distantes, objets, `FETCH_HEAD`. Il ne touche jamais la copie de travail, ni `sujets\`, ni `state\`, ni `config.yaml`.
- **État relisible.** La mémoire ne garde que la dernière lecture, toujours recalculable. La date de la dernière vérification réussie est celle de `FETCH_HEAD`, relue à chaque lecture.
- **Hors ligne.** Un fetch en échec ne donne aucune alerte. L'avis se calcule sur les refs distantes du dernier fetch réussi, et le panneau dit la raison du dernier échec en une ligne.

### Ce qui allume l'avis (D537)

- Un dépôt est `disponible` s'il a des commits à tirer, sans avance locale. Des modifications locales n'éteignent pas l'avis : le panneau dit que la procédure s'arrêtera pour demander quoi en faire.
- iZy OS est en `redemarrage` quand une mise à jour est tirée mais pas encore servie : `izy-os-mise-a-jour.json` d'ADR-0068, ou commit servi différent de HEAD. Ses entrées se comptent depuis le commit d'avant (`avant` du fichier, sinon le commit servi) ; un journal d'avant illisible (commit absent, git en échec) ne donne aucune entrée, jamais tout le journal présenté comme nouveau. Le dépôt dit ce qui reste : `redemarrer` quand le serveur sert encore l'ancien commit, `finir` quand il sert déjà HEAD mais que le fichier reste (migrations ou procédures pas finies, que `redemarrer` clôt).
- Une branche en avance sur l'amont (worktree de développement), une branche sans amont, un dossier qui n'est pas un clone ou un dépôt illisible n'allument rien. Le panneau en donne le détail.

### L'API

- `GET /api/mise-a-jour` rend la dernière vue : `etat` (`coupe`, `inconnu`, `a-jour`, `disponible`, `redemarrage`), `migration`, `depots`, `verifieLe`, `essaiLe`, `enCours` et `phrase`. Chaque dépôt donne son nom, son état, ses commits installé et distant, son retard, son avance, son nombre de modifications locales, la raison d'un fetch en échec, ce qui reste d'une mise à jour tirée (`attente`), ses entrées (titre et phrase d'en-tête) et ses migrations (titre et texte).
- `POST /api/mise-a-jour/verifier` (garde X-Izy-Os) lance une lecture ou rejoint celle en vol : 202. Elle rend 429 dans la minute qui suit la précédente, et 409 quand l'avis est coupé. Le corps est toujours la vue.
- `/api/health` ne change pas. Le chemin de la racine n'apparaît que dans la phrase, sous la forme `%USERPROFILE%\…` quand la racine est sous le profil.

### L'interface (D531, D534, D536, D538, D539)

- Une pastille « Mise à jour » (« Redémarrage » en attente de redémarrage, « À finir » quand la nouvelle version est servie mais pas terminée) dans la barre haute, avant iZy, sur tous les écrans. Sobre et sans animation, elle ne prend l'accent PARTIEL que lorsqu'une migration est annoncée. Elle n'a pas de masquage : elle reste tant que la mise à jour n'est pas faite. Pas de toast.
- Un panneau (dialogue à coins coupés) : date de la dernière vérification, bouton « Vérifier maintenant ». Pour chaque dépôt à mettre à jour, le nombre de commits, les commits courts, le titre et la phrase d'en-tête de chaque entrée nouvelle, puis chaque rubrique « Migration » en entier, dans un encart PARTIEL. Une ligne par autre dépôt. En pied, la phrase de la porte « mise à jour » et un bouton Copier.
- La palette (Ctrl K) offre « Vérifier les mises à jour » : elle ouvre le panneau et lance une vérification, même pastille éteinte.
- Le front lit l'avis au chargement, puis toutes les 10 minutes. Il relit toutes les 30 s tant que la première lecture du serveur n'a pas eu lieu, et toutes les 3 s pendant une vérification.
- Titres, phrases et migrations sont des données des CHANGELOG distants (ADR-0015) : texte nettoyé et borné par `parseChangelog`. Les migrations passent par le rendu Markdown des comptes rendus (HTML brut jamais interprété), le reste en texte.

### Le geste (D533)

L'avis donne la phrase `Lis <racine>\INSTALL.md en entier, puis suis-le pas à pas.`. Le serveur ne lance jamais `appliquer` ni `redemarrer` : il s'arrêterait lui-même, et les migrations et les procédures des fournisseurs demandent une session et des accords.

## Conséquences

- Nouveaux fichiers : `src/server/updates.ts`, `web/src/updateModel.ts`, `web/src/updateState.ts`, `web/src/components/UpdateNotice.tsx`, `web/src/updates.css` et leurs tests. `fetchedAt` rejoint `src/station/update-git.ts`. La clé `updateCheckHours` rejoint `config.ts` et `config.example.yaml`.
- Un fetch par jour et par dépôt depuis le poste. Sur une copie OneDrive, `.git` gagne de petits fichiers à chaque fetch qui apporte des commits.
- Un `git pull` à la main dans la copie servie, au moment exact du fetch quotidien, peut échouer sur un verrou de ref (`cannot lock ref`) : il suffit de le relancer. `mise-a-jour appliquer` arrête le serveur avant de tirer et n'est donc pas concerné.
- Sur une tâche planifiée dont le PATH n'a pas git, le fetch échoue : l'avis reste silencieux, et le panneau dit la raison.
- Sur le poste d'Arnaud, la copie de production suit `origin/main` : la pastille s'allume après chaque fusion, jusqu'à la livraison.
