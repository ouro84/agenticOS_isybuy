# ADR-0070 — Pièces produites hors du `cwd` et héritées par les suites

Statut : Acceptée · 11 décembre 2026

Issue #250 (suite de #248), grilling du 11 décembre 2026 (plan `docs/superpowers/plans/2026-12-11-pieces-produites-et-icone-agenda.md`, section « Décisions du grilling »). Complète ADR-0033 (documents d'un sujet, garde d'ouverture des fichiers produits) et ADR-0065 (valeurs de poste dans le manifeste), sans les remplacer. ADR-0015 tient : un chemin ouvert vient du registre courant, jamais d'un `meta.json` ni d'un compte rendu. Respecte ADR-0003 (fichiers = vérité) et ADR-0026 (rien en dur).

## Contexte

L'encart « Fichiers produits » existe depuis #98 : le worker relève en fin de run les fichiers qui correspondent aux globs `outputs` de l'action, modifiés pendant le run, et les range dans `meta.outputs` (50 au plus). La collecte ne cherchait que sous le `cwd` de l'action (R14). Trois choses manquaient :

- un agent qui écrit hors de son `cwd` (le support d'une réunion préparée, rangé dans un dossier de travail du poste) ne montrait aucune pièce ;
- une suite (« Continuer », rejeu en chaîne) n'affichait que ses propres fichiers : la pièce produite par le run d'origine disparaissait de la vue de la suite ;
- l'encart n'apparaissait pas dans « À décider », là où je relis un brouillon ou une recette.

Un run terminé avant la mise en place de la déclaration restait sans pièce.

## Décision

### Un glob d'`outputs` peut citer une valeur de poste

- Forme admise : `{{poste.nom}}/<glob>`, la référence en tête et seule, suivie d'un glob relatif. La valeur est de type `dossier`, obligatoire (pas de valeur facultative), réglée comme toute valeur de poste (ADR-0065). Elle passe les contrôles de `add_dirs` : lettre de lecteur, sans `"*?<>|{}[](),`, pas de racine de volume ni de UNC.
- Refusés au chargement, avec la clé nommée : une valeur facultative, une référence `{{os.…}}`, une valeur de type `fichier`, un `:` dans le glob, une référence au milieu d'une chaîne, un segment `..`, un glob vide.
- Le registre sépare ces entrées de la liste `outputs` : elles alimentent `Action.outputRoots` (`{ root, glob }[]`, `[]` sans référence). Une action avec racines est inéligible au cloud, comme avec `outputs`.
- Un dossier absent (OneDrive pas synchronisé, valeur pas encore créée) n'invalide pas l'action : le run part, la racine ne donne aucune pièce.
- Un manifeste sans `{{poste.…}}` dans `outputs` reste identique à l'octet.

### La collecte et les gardes lisent le registre courant

- `collectOutputs(action, startedAt, endedAt?)` parcourt le `cwd` d'abord, puis chaque racine dans l'ordre. Fenêtre : `mtime >= startedAt - 2 s` (marge d'horloge) et, si `endedAt` est donné, `mtime <= endedAt + 2 s`. Le worker garde ses deux arguments et la règle d'avant. 50 pièces au plus par run, doublons retirés. Un fichier doit rester sous le `realpath` de sa racine : un lien ou une jonction qui en sort n'est pas suivi.
- `rootsOf(action)` (`src/server/open.ts`) rend `[cwd, ...racines]`. L'ouverture, l'affichage dans l'explorateur, l'aperçu, la lecture et l'état de chaque pièce passent par `resolveRunOutput` sur ces racines, avec les gardes déjà posées par ADR-0033 : refus UNC et appareils avant tout accès disque, flux alterné, liens et jonctions, liste blanche d'extensions, `.html` jamais ouvert. `folder` (le dossier affiché) est relatif à la première racine réelle qui contient le fichier.
- Les racines viennent de l'action du **registre courant**. L'instantané d'action de `meta.json` ne les stocke ni ne les fournit : `readActionSnapshot` remet `outputRoots` à `[]`. Le chemin d'un fichier ne vient donc jamais d'une donnée modifiable.
- La collecte de fin de run suit la même règle : le worker, qui n'a que l'instantané, relit à la fin du run le registre de la configuration (`loadPosteRegistry(currentConfig().values.registry)`, une lecture par fin de run) et prend les `outputRoots` de l'action du même id. Registre illisible ou action absente : aucune racine, donc aucune pièce hors `cwd`, et le run finit normalement. Un run lancé par `izy-os run --registry <f>` voit donc ici le registre configuré, pas `<f>`.
- Conséquence voulue : si la valeur de poste change après le run, les chemins déjà stockés ne sont plus sous aucune racine déclarée ; les pièces passent en `outside` (ligne grisée, sans gestes), jamais ouvertes. Une entrée UNC ou d'appareil trouvée dans `meta.outputs` est refusée plus tôt, en `unknown`.

### Les suites montrent les pièces de leurs ancêtres

- `GET /api/runs/:id` rend `ancestorOutputs` : les pièces des ancêtres, groupées par run d'origine (`runId`, `actionId`, `createdAt`, `outputs`), du plus proche au plus lointain. Les pièces propres du run restent dans `outputs`, en tête de l'encart. Seuls les ancêtres comptent, ni les frères ni les descendants.
- Plafonds : 10 groupes au plus, 50 pièces héritées au plus au total, remontée bornée par `MAX_CHAIN_STEPS` (1 000). La remontée s'arrête sur une boucle (un run déjà vu, le run lui-même compris) et sur un parent absent de l'index.
- Dédoublonnage : une pièce est identifiée par son chemin normalisé en minuscules, **quel que soit son état**. Les pièces propres passent d'abord, puis l'ancêtre le plus proche : un fichier écrit par plusieurs runs de la lignée n'apparaît qu'une fois, sous le run le plus proche. Une pièce écartée par un plafond ne masque pas la même pièce chez un ancêtre plus lointain.
- L'état de chaque pièce héritée se calcule contre la racine et l'action **actuelles de son ancêtre** (registre courant), pas contre celles de la suite. Un ancêtre dont l'action a quitté le registre donne `action-absente`. Aucun chemin absolu dans la réponse ; l'API adresse `(runId, n)` avec le run d'origine.
- L'encart est groupé par run d'origine sur la page du run, dans le panneau en direct et dans l'item « À décider » (brouillon, révision, recette, dès qu'il y a au moins une pièce). L'en-tête de groupe n'apparaît que s'il y a plusieurs groupes ou un groupe hérité ; un run sans ancêtre garde l'aspect d'avant.

### Le rattrapage d'un run terminé

`izy-os pieces rattraper [--registry <f>] [--] <id>` relève les pièces d'un run fini qui n'en a pas, dans la fenêtre fermée `startedAt` → `endedAt` (marge de 2 s de chaque côté), sur l'action du registre courant, puis écrit `meta.outputs` en une fois. Il refuse (code 2, rien d'écrit) un run non fini, un id mal formé, une action absente du registre, une date illisible, ou un run qui a déjà des pièces. Zéro fichier trouvé : succès, rien n'est écrit. Pas de rattrapage automatique.

`meta.outputs` a donc deux écrivains : le worker en fin de run, et `izy-os pieces rattraper`. Le serveur n'y écrit rien.

## Conséquences

- Fichiers nouveaux : `src/server/run-outputs.ts`, `src/runs/rattraper.ts`, `web/src/runOutputsModel.ts` et leurs tests. `Action` gagne `outputRoots`, `RunDetail` gagne `ancestorOutputs`, `DocumentVersion.status` du front peut être `null` (pièce héritée : le détail ne donne pas le statut de l'ancêtre, la pastille n'est pas affichée).
- **Un exemplaire grisé masque une copie valide.** Le dédoublonnage ignore l'état : si une pièce propre est `outside` ou `absent` et que le même chemin est `ok` chez un ancêtre, seule la ligne grisée s'affiche. Le cas est rare (même chemin, deux états) ; il est accepté plutôt qu'un dédoublonnage par état, qui ferait réapparaître des doublons dès qu'un fichier est déplacé.
- **Deux runs vraiment simultanés sur un même dossier partagé** : le rattrapage et la collecte attribuent à chacun les fichiers modifiés pendant sa fenêtre, donc un fichier écrit par l'autre peut apparaître dans les deux. Limite connue, écrite dans le guide ; aucune détection des écritures du transcript.
- **Valeur de poste changée** : les anciennes pièces passent en `outside` (grisées) ; `izy-os pieces rattraper` ne rattrape pas un run qui a déjà des pièces.
- **Hors Windows**, rien ne change : les gestes (ouvrir, afficher dans l'explorateur) restent absents, les routes rendent 503.
- Un fournisseur qui écrit hors de son `cwd` doit déclarer `outputs: ['{{poste.nom}}/*.ext']` ; sans cette ligne, rien ne change pour lui.
- `meta.json` ne porte jamais `outputRoots` : l'instantané d'action ne l'écrit pas, et un `meta.json` d'un run sans racine reste identique à l'octet.
