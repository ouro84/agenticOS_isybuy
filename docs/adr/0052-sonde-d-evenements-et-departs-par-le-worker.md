# ADR-0052 — Sonde d'événements : table `declenche` sur l'action sonde, bloc `evenements` lu par le worker, départs un à un par `agenticos run --declencheur`, trace `declenchements`, rôle `fournit: brouillon` et groupe « Brouillon » d'« À décider »

Statut : Acceptée · 3 décembre 2026 · Précisée par ADR-0054 (une cible de `declenche` ne déclare pas `proposable_tools` ; sonde d'agenda chez le fournisseur)

Issue #46 (M9), décisions D285 à D295 du grilling du 3 décembre 2026 (`.paul/phases/10-autonomie/46-77-grilling.md`, commun avec #77). Précise ADR-0050 (le point d'entrée `--declencheur` y existe ; ici, qui l'appelle), ADR-0047 (lancement détaché par le worker en fin de run), ADR-0038 (file « À décider », nouveau groupe), ADR-0025 (forme d'un bloc structuré), ADR-0015 (rien de non fiable dans une ligne de commande) sans les remplacer. Lot A : le côté OS (manifeste, worker, API, marque). L'écran (panneau « Déclenchements », groupe « Brouillons »), le guide et le PRD sont livrés ; le contenu côté AgentPO suit. Amendé le 3 décembre 2026 après deux revues du lot (corrections de revue, ci-dessous et section « Risques assumés »).

## Contexte

ADR-0050 a livré le point d'entrée d'un départ automatique : `agenticos run <action> --declencheur <source> --evenement <clé>`, ses gardes (pause, clé vue dans les 90 jours, plafond du jour, lecture complète de `runs/`) et sa trace. Rien ne l'appelle encore. La sonde Jira (#46) doit le faire : une action `claude` planifiée relève, dans Jira, ce qui mérite un run (une fixVersion passée en recette, une Question PO), et l'OS lance le run correspondant.

Contraintes : l'agent n'a aucun droit Bash (il lit Jira, c'est tout) ; ce qu'il écrit est une donnée non fiable (ADR-0015) ; aucun état de plus (ADR-0003, D287) ; un seul écrivain par fichier (ADR-0010) ; un run sans ces clés garde `meta.json`, consigne et arguments identiques à l'octet (`test/fixtures/m5/`).

## Décision

### Une forme de bloc commune (D285)

Les blocs `evenements` (#46) et `pieces` (#77) suivent la forme du bloc `questions` : clôturé en colonne 0, mot d'info = nom du bloc, tableau JSON, un seul bloc de ce nom (deux = erreur), 64 Ko au plus, chaînes sur une ligne et bornées, champ inconnu ignoré avec avertissement, entrée invalide écartée seule. `src/runs/blocks.ts` (analyseur générique) et `src/runs/events.ts` (`parseEvents`, `eventKey`) sont livrés avec le lot 0. Le worker n'analyse le bloc que pour une action qui déclare `declenche:`.

### La table `declenche:` sur l'action sonde (D288)

Clé de manifeste d'une action `claude` : liste de 20 lignes au plus `{ evenement, action, params? }`.

- `evenement` : `^[a-z0-9][a-z0-9-]{0,39}$`, unique dans la liste.
- `action` : une action du registre, ni `cloud-trigger`, ni la sonde elle-même, ni une action qui déclare elle-même `declenche` (pas de sondes en chaîne : un événement ne déclenche qu'un run ordinaire), ni une action qui reçoit les questions d'un autre run (`questionsParamOf` non nul : le CLI la refuse au départ, elle ne se lance que par « Envoyer à… »).
- `params` : objet nom → gabarit texte. Un gabarit tient sur une ligne (500 caractères) et ne connaît que `{{ref}}` et `{{cible}}` (espaces tolérés dans les accolades) ; tout autre `{{…}}`, ou une accolade isolée, est refusé. Les noms sont des paramètres déclarés de la cible, jamais de type `path` (une valeur `C:..` sortirait de la base : le gabarit n'alimente que des `string` et des `text`) ni de type `questions` ; tout paramètre obligatoire de la cible (sans `default`) est couvert.
- L'id de la sonde respecte `^[a-z0-9][a-z0-9-]{0,39}$` : il sert de `source` au départ (ADR-0050). Sinon, erreur au chargement.

Les erreurs se signalent comme celles des autres champs du registre (`registry.errors`, avec fichier et ligne) et l'action fautive n'est pas chargée. La forme se contrôle à la lecture de l'action ; l'existence de la cible et la couverture de ses paramètres, une fois tout le registre chargé (la cible peut venir d'un autre manifeste) : une sonde fautive est alors retirée, et ce retrait peut en retirer une autre qui la visait. Ces contrôles passent avant ceux de `state_of`, et le retrait d'une sonde retire aussi ses lectures d'état : aucun `state_of` ne reste pendant. L'instantané du run garde la table (posée depuis le registre au lancement, comme `subjectContext`) ; `buildContinuation` ne la reprend jamais : une suite ne déclenche rien.

### Le bloc rendu par l'agent (D289)

L'agent donne par événement `type` (doit figurer dans la table), `ref` (identité de l'événement) et `cible` facultative (valeur pour les gabarits). Clé = `<type>:<ref>`, revérifiée au motif d'ADR-0050 (120 caractères). `ref` et `cible` vont dans la clé et dans les params rendus, donc, par substitution des `{{…}}` des params, dans la consigne de la cible, bornés au motif d'un `ref` (lettres, chiffres, `.`, `:`, `_`, `-`, 80 caractères) ; jamais la source ni la clé, ni dans la consigne de la sonde. Événements retenus (D290) : un ticket IDT en recette → `product-recette` **sur le ticket** (`ref` = `cible` = clé du ticket ; statut « Prêt pour démo PO/UX », ou « A tester QA » avec une fixVersion non livrée ; tout le stock est relevé à chaque tour) ; Question PO → `product-reponse`, une par question (`ref` = `<ticket>:<id du commentaire>:q<N>`). Un nouveau ticket IDT ne déclenche rien pour l'instant.

### Le worker lance, un départ à la fois (D286)

En fin de run d'une action dont l'instantané porte `declenche`, run sans parent, verdict OK ou PARTIEL écrit par ce worker, le worker lit le bloc `evenements` du message final. La table de l'instantané est une donnée modifiable, deux fois contrôlée. D'abord `readTriggerTable` la revérifie ligne à ligne (motifs, jetons) et refuse la table entière à la moindre ligne hors forme, y compris : un nom de paramètre qui est une option du CLI (`CLI_FLAG_NAMES` : `registry`, `sujet`, `expect`, `modele`, `piece`, `declencheur`, `evenement`, `detach`, et les options `continue-of`, `replay-of`, `questions-from` de `parseRunArgs`), et une ligne dont l'action est la sonde elle-même. Ensuite, comme `planAuto` le fait pour `proposableTools`, elle est recoupée avec la table de l'action courante du registre de la configuration (mêmes `evenement`, mêmes `action`, mêmes gabarits) : une différence, ou une sonde retirée du registre, ne laisse partir aucun événement, et chacun est tracé `erreur`, raison « table de la sonde différente du registre ». Pour chaque événement, dans l'ordre :

1. ligne de la table au `type`, sinon `invalide` (« type absent de la table ») ;
2. clé `eventKey(type, ref)`, sinon `invalide` ;
3. params rendus ; un gabarit qui veut `{{cible}}` quand l'événement n'en a pas : `invalide` ;
4. lancement de `agenticos run <action> --declencheur <id de l'action sonde> --evenement <clé> --detach [--nom=valeur…]` par un process `node` détaché du shell (`spawnCli` d'`auto.ts`, le même que `continue --auto` : chemin de `node` et du CLI absolus, sans shell, arguments en tableau, jamais `powershell.exe`), attente bornée à 60 s par départ. `--detach` rend la main dès que le worker de l'action déclenchée est parti ; les valeurs de params sont collées (`--nom=valeur`), jamais lues dans l'argument suivant.

Rien ne part si la clé, l'action ou un param est invalide : l'événement est tracé `invalide` et les suivants continuent. L'action ou les params qu'un `meta.json` forgé nommerait sont revalidés par le CLI contre le registre (code 2, issue `erreur`).

Codes de sortie (ADR-0050, ADR-0009) : 0 → `lance` (+ `runId` lu sur `Run <id>`) ; 4 → `doublon` (+ `runId` du `Doublon <id>`) ; 5 (pause, plafond, lecture incomplète) → `refuse` (raison = sortie d'erreur bornée) et **arrêt** ; 1 (file occupée) et délai de 60 s → `erreur` et **arrêt** aussi (un CLI qui ne passe pas ou ne répond pas ne passera pas mieux pour l'événement suivant) ; autre code → `erreur`, sans arrêt. À l'arrêt, les événements valides suivants sont notés `refuse` sans lancement, raison « départs suspendus pour ce tour » (les invalides gardent `invalide`). Le `runId` d'une ligne `Run <id>` valide est gardé quelle que soit l'issue ; sur délai sans telle ligne, le worker cherche le run créé par la clé (premier run de l'action dont le `declencheur` porte la source et la clé, à la manière de `findAutoChild`) et note son `runId`. Au plus 20 départs sont réellement tentés par tour : les événements valides au-delà sont `refuse`, raison « plafond du tour » (les invalides et les doublons ne comptent pas : un doublon ne crée aucun run, précision de #164). Un refus au plafond ne consomme pas la clé : le tour suivant la repropose (D287).

Le worker lance après avoir écrit l'issue de la sonde et lancé son éventuel geste automatique, juste après le toast de fin : la sonde ne tient plus sa place dans la file pendant que les départs attendent la leur.

### Aucun état de plus (D287)

La sonde rapporte tout ce qui correspond sur une fenêtre fixe ; les clés d'ADR-0050 écartent le déjà-lancé ; aucun fichier d'état, aucun écrivain nouveau. Le tour suivant revoit ce qui a été refusé ou n'a pas été lancé.

### Trace : `declenchements` dans le `meta.json` de la sonde (D292)

`declenchements: [{ evenement, ref, cle, issue, runId?, raison? }]`, 50 au plus, `issue` parmi `lance`, `doublon`, `refuse`, `erreur`, `invalide`, `cle` nulle quand elle n'a pas pu se composer. Écrit par le worker de la sonde par `updateMeta`, comme `autoFollowUp`, après chaque départ (une panne en cours de tour garde ce qui est fait). `normalizeMeta` relit et revalide : une entrée mal formée, une liste trop longue ou un autre type donnent `null` pour le champ entier. Une sonde sans `declenche`, sans bloc, avec un bloc vide ou invalide, ou dont le verdict n'est pas OK ou PARTIEL : rien n'est écrit dans `meta.json`. La `raison` passe par le nettoyage et le masquage des secrets de `boundedText` (toast.ts) à l'écriture, dans le worker ; la relecture la borne à 300 caractères. Les avertissements du bloc (« evenements : … ») et chaque départ vont au transcript. `GET /api/runs/:id` expose `declenchements` tel que relu (`null` sinon).

### `fournit: brouillon` et le groupe « Brouillon » d'« À décider » (D293)

Nouvelle valeur de `fournit` : un run d'une action qui la déclare, fini OK ou PARTIEL, entre dans « À décider » jusqu'à « Relu » ou « Classer ». Contrairement à `todo`, `proposition-notion` et `recette`, plusieurs actions peuvent la fournir (aucune lecture de l'OS ne cherche « l'action du rôle » : le run porte le rôle) ; aucune contrainte de paramètres (la sonde les fournit). AgentPO l'ajoute à `product-reponse` (`product-recette` a déjà `fournit: recette`).

- Groupe `brouillon`, après `recette` dans `DECIDE_ORDER`. Entre : instantané du run portant `provides: 'brouillon'`, ou, pour une suite, la racine de sa chaîne de même action ; statut OK ou PARTIEL ; aucune suite ; aucune marque `brouillon` lisible. Ni lecture des étapes d'un sujet ni file « suite à décider » à part : « Relu » et « Classer » sont les seuls gestes.
- Marque `brouillon: { outcome: 'relu' | 'classe', at }` dans `marks.json`, écrite par `MarksStore.brouillon` seul (un seul écrivain), relue strictement (`brouillonMarkOf` : ces deux clés, issue en liste fermée, date ISO). `POST /api/runs/:id/brouillon` `{ outcome }` la pose, `DELETE` l'annule : même garde et mêmes codes que la route recette (404, 503, 409 `not-a-brouillon` et `not-final`, 400, 413, 415, 403). Aucune mesure de qualité n'en découle (la série d'ADR-0039 mesure un geste sur un CR, pas la relecture d'un brouillon).
- Le résumé de l'item porte `automatic: 'declencheur'` et `automaticSource` (source revalidée, jamais la clé d'événement) : l'écran dira « Lancé par sonde-jira ».
- `byKind` de `GET /api/decide` gagne la clé `brouillon`.

### Planification et preuve (D291, D294)

Toutes les 2 heures de 09:00 à 17:00, jours ouvrés (modèle « toutes les N heures dans une plage », ADR-0051), posée depuis la fiche par Arnaud. Sonde en Haiku, `mcp: claudeai`, outils Jira en lecture seule. Preuve réelle sur une fixVersion en recette ou une Question PO existante, sans aucune écriture Jira.

### Écarté

- **Un état précédent de la sonde** (fichier des événements déjà vus) : les clés d'ADR-0050 sur 90 jours le font déjà ; un écrivain de plus pour rien (D287).
- **Un départ lancé par le serveur ou par la sonde (Bash)** : la sonde n'a aucun droit Bash ; le serveur ne garde aucun état et ne lance que ce qu'un clic lui demande (ADR-0002).
- **Tout run de déclencheur dans « À décider »** : trop large (choix d'Arnaud, D293) ; `fournit: brouillon` désigne ce qui se relit.
- **Un rôle brouillon unique par registre**, comme la recette : rien ne le justifie, le run porte son rôle.
- **Des départs en parallèle** : le plafond et la clé se comptent sous le verrou du CLI ; un à la fois garde une trace ordonnée et l'arrêt au premier code 5.
- **Une trace qui dit l'erreur d'un bloc inexploitable dans `meta.json`** : le transcript la porte ; un champ de plus pour un cas rare.
- **Une mesure de qualité sur « Relu »** : un geste de lecture n'est pas un jugement sur le CR.

## Conséquences

- Une action sans `declenche` ni `fournit: brouillon` : instantané, consigne, `meta.json` et arguments inchangés à l'octet (empreintes `test/fixtures/m5/`).
- Le CLI a un second appelant d'`agenticos run --declencheur` : le worker d'une sonde. Il lui faut `--detach` (sinon le worker attendrait la fin de chaque run déclenché et le délai de 60 s trancherait).
- Le worker d'une sonde vit plus longtemps après son statut final (un CLI de 1 à 3 s par départ, 60 s au plus) ; le toast de fin part d'abord.
- `meta.json` étant synchronisé, donc modifiable : une table `declenche` d'instantané forgée ne peut lancer que ce que le registre et le CLI acceptent (action existante, params valides), sous les gardes d'ADR-0050 (pause, clé, plafond).
- La file « À décider » affiche le groupe « Brouillons » ; un client plus ancien ignore les types qu'il ne connaît pas. Le panneau « Déclenchements » du run de la sonde ne relit la liste des runs (pastilles des runs lancés) qu'à la fin d'un run, jamais à chaque événement de progression.
- À brancher côté AgentPO : l'action sonde (Haiku, `mcp: claudeai`, `declenche:`), `fournit: brouillon` sur `product-reponse`, la tâche planifiée.

## Risques assumés

Ce que cette ADR ne ferme pas, et pourquoi on le garde pour l'instant.

- **Clés brûlées.** L'agent de la sonde lit des textes Jira (descriptions, commentaires) : une injection dans l'un d'eux, ou une hallucination, peut lui faire écrire des événements sur des `ref` à venir (les ids de commentaire sont prévisibles). Chaque départ consomme alors sa clé pour 90 jours, et le vrai événement, le jour où il existe, sort `doublon`. Parades actuelles : la consigne de la sonde tire les `ref` des seuls champs structurés de Jira (clé de ticket, id de commentaire, rang de la question), jamais d'un texte libre ; les cibles revérifient l'éligibilité avant d'agir ; la trace « Déclenchements » rend chaque départ visible ; le plafond du jour (ADR-0050) et le plafond de 20 départs par tour bornent le dégât. Parade écartée pour l'instant : ne consommer la clé que si le run déclenché finit OK ou PARTIEL, ce qui toucherait la clé d'ADR-0050 (chaque départ y consomme la sienne dès la création du run).
- **Les cibles lisent le même texte non fiable.** Une cible déclenchée lit à son tour du texte Jira écrit par d'autres (le ticket, ses commentaires) : une cible d'une table `declenche` ne doit porter aucun outil d'écriture externe. L'OS ne connaît pas les outils d'un fournisseur (ADR-0001) : il ne peut pas le vérifier, c'est au fournisseur de le tenir. La revue des `allowedTools` des cibles se fait avant la mise en route de la sonde.
