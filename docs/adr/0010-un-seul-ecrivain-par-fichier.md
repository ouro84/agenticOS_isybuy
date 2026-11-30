# ADR-0010 — Un seul écrivain par fichier de run ; les marques du serveur à part

Statut : Acceptée · 15 octobre 2026

Précise ADR-0003 (état lu / non lu) et ADR-0009 (détection des orphelins) sans les remplacer.

## Contexte

`meta.json` est écrit par lecture-modification-écriture atomique, sans numéro de version. En M0, deux process l'écrivent déjà pendant le lancement (le lanceur et le worker), et une écriture croisée perd un champ. ADR-0003 prévoit que l'état « lu / non lu » soit un champ de `meta.json`, écrit par le serveur : un troisième écrivain. M2 (`ARRETE` sur Stop), M3 (décision sur les propositions) et M5 (run déjà notifié) en ajouteraient d'autres. Chaque écriture sur le fichier chaud d'un run allonge aussi la fenêtre pendant laquelle OneDrive le tient ouvert, et une écriture finale qui échoue transforme un run réussi en `ECHEC — worker disparu`.

Par ailleurs, après un redémarrage du PC, le pid d'un worker mort peut être réattribué : `isAlive` répond vrai et le run reste `EN_COURS` à vie.

## Décision

- **`meta.json` a un seul écrivain : le worker du run.** Le lanceur n'y écrit plus le pid ; le worker écrit son pid et `startedAt` dès son démarrage. Le marqueur d'orphelins (`markOrphan`, partagé par le CLI et le serveur) est le seul autre écrivain, et seulement quand le worker est mort.
- **Toute intention extérieure au worker est un fichier à part dans `runs/<id>/`** :
  - `marks.json` : marques posées par le serveur, `{ "readAt": ISO | null }` en M1, `notifiedAt` en M5. Le serveur en est le seul écrivain.
  - `stop.request` (M2) : demande d'arrêt lue par le worker, qui écrit lui-même `ARRETE`.
- Les entrées héritées du journal AgentPO, que l'OS ne doit pas modifier, portent leurs marques dans `state/legacy-marks.json` côté AgenticOS, sous une clé stable `at|routine|état brut du journal` (l'id `legacy:` privé de son préfixe). Retiré le 30 novembre 2026 (ADR-0043). Le fichier n'est plus lu.
- **Un run est orphelin aussi quand il a commencé avant le démarrage du système** (`startedAt` ou `createdAt` antérieur à `Date.now() - os.uptime() * 1000`, marge de 5 s) : le pid ne prouve plus rien.
- `meta.json` porte `schemaVersion: 1`. Un lecteur tolère les champs absents des runs antérieurs.
- L'écriture atomique réessaie pendant 5 s (20 tentatives espacées de 250 ms) sur `EPERM`, `EBUSY` et `EACCES` avant d'abandonner.

## Conséquences

- Plus aucune perte de mise à jour entre serveur et worker ; une seule écriture OneDrive sur `meta.json` à la fin du run.
- Un lecteur reconstruit l'état complet d'un run depuis `meta.json` + `marks.json` : l'index du serveur reste reconstructible au démarrage (ADR-0002, ADR-0003).
- Le dossier d'un run gagne un fichier de plus, facultatif : un run sans `marks.json` est non lu.
- ADR-0003 reste valable sauf sa phrase « L'état “lu / non lu” d'un CR est un champ de `meta.json` », remplacée par la présente décision.
- Un run EN_COURS qui a réellement survécu à un redémarrage n'existe pas : le Planificateur et le serveur démarrent avec la session, donc après le worker.
