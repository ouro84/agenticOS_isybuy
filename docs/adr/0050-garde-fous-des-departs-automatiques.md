# ADR-0050 — Garde-fous des départs automatiques : run de déclencheur par `--declencheur` et `--evenement`, plafond et clés recalculés depuis `runs/` sous le verrou, pause dans la barre haute

Statut : Acceptée · 2 décembre 2026 · Précisée par ADR-0052 (sonde d'événements : le worker d'une sonde est le premier appelant de `--declencheur`, trace `declenchements`)

Issue #45 (M9), design du grilling du 24 novembre 2026 (corps de l'issue) et décisions D271 à D278 du grilling du 2 décembre 2026 (commun avec #75). Précise ADR-0047 (pause, trace d'un départ automatique), ADR-0009 (codes de sortie de `agenticos run`), ADR-0012 (doublons) et ADR-0026 (une clé de configuration) sans les remplacer. Plan : `.paul/phases/10-autonomie/45-garde-fous-PLAN.md`.

## Contexte

M9 veut des runs que personne ne lance : la sonde Jira (#46) et les rituels préparés depuis l'agenda (#47) partiront seuls. Un déclencheur peut boucler (ticket qui change en continu) et brûler des tokens. Il faut des limites avant d'en brancher un.

Ce qui existe depuis #44 (ADR-0047) : la pause globale dans `state/autonomie.json` (seul écrivain `agenticos autonomie`), les gestes automatiques lancés par `continue --auto`, au plus 2 par chaîne, la trace `auto` sur la suite, `gestesToday` dans `GET /api/autonomy`, l'interrupteur de pause sur l'accueil et « À décider ». Aucun run n'est lancé par un événement : aucun point d'entrée, aucune clé d'événement, aucun plafond.

Contraintes : un seul chemin d'exécution, le CLI (ADR-0002, ADR-0009) ; le serveur ne garde aucun état ; fichiers = vérité (ADR-0003) ; un seul écrivain par fichier (ADR-0010) ; rien de non fiable dans une ligne de commande (ADR-0015) ; un run sans déclencheur garde `meta.json`, consigne, `system-prompt.md` et arguments identiques à l'octet (`test/fixtures/m5/`).

## Décision

### Ce qui est automatique (D271, D272)

- **Automatique** = tout départ sans clic d'Arnaud ni planning posé par lui : la suite d'un geste automatique (ADR-0047, champ `auto`) et le run d'un déclencheur d'événement (champ `declencheur`, plus bas).
- **Un run planifié n'est pas automatique.** Une tâche du Planificateur est une décision d'Arnaud prise à l'avance (#75, ADR-0051) : elle n'est ni comptée, ni dédoublonnée par clé, ni coupée par la pause. Un run manuel non plus, Rejouer compris.
- **Le plafond ne compte que les runs de déclencheur.** Les gestes de #44 gardent leurs bornes : 2 par chaîne et la pause.

### Le point d'entrée : `agenticos run <action> --declencheur <source> --evenement <clé>`

- Les deux options vont ensemble ; l'une sans l'autre est une erreur d'usage (code 2). Elles excluent `--replay-of` et `--questions-from` ; `--sujet`, `--modele`, `--piece` et les paramètres restent permis.
- `source` : `^[a-z0-9][a-z0-9-]{0,39}$`, le nom du déclencheur (`sonde-jira`). `clé` : `^[A-Za-z0-9][A-Za-z0-9:._-]{0,119}$` (`jira:IDT-123:recette`). Validées avant tout. Ni l'une ni l'autre n'entre dans la consigne, le `system-prompt.md` ni les arguments de `claude` : elles ne vivent que dans `meta.json`.
- `declencheur` et `evenement` rejoignent `CLI_FLAG_NAMES` : refusés comme noms de paramètre au chargement du registre (`--cle` est écarté : `cle` est déjà un paramètre d'AgentPO).
- **Contrôles, sous le verrou de la file, avant `createRun`**, dans cet ordre :
  1. **Pause** : `autonomie.json` relu ; pause active, ou fichier illisible ou mal formé (échec fermé, comme ADR-0047) : refus, code 5.
  2. **Lecture incomplète de `runs/`** (mêmes règles qu'ADR-0047 : dossier illisible, `meta.json` présent mais illisible ou mal formé, plus de 5 000 runs dans la fenêtre) : refus, code 5. Elle passe avant la clé et le plafond : une clé ou un compte lus sur une lecture partielle ne prouveraient rien, et la lecture rend alors aucun run.
  3. **Clé déjà vue** : un run de la même action, créé dans les 90 jours, dont `declencheur.cle` est la même clé, quel que soit son statut : refus, code 4 (doublon, aucun run créé).
  4. **Plafond** : nombre de runs portant `declencheur` (toutes actions) créés dans la journée locale du poste (minuit à minuit), au moins égal à `autoRunsPerDay` : refus, code 5.
- Code 4 avec `--declencheur` : clé déjà traitée (garde ci-dessus) ou doublon d'ADR-0011 (même action, mêmes paramètres, run en cours). Seul le premier consomme la clé. La sortie standard porte `Doublon <id>` dans les deux cas (`<id>` : le run qui a consommé la clé, ou le run en cours) ; la sortie d'erreur dit lequel : « Départ automatique refusé : » pour la clé, « Doublon : » pour ADR-0011.
- Message de refus : « Départ automatique refusé : <raison> » sur la sortie d'erreur. Un refus n'écrit rien : ni run, ni fichier, ni clé consommée.
- Le comptage et la création se font sous le même verrou : des départs concurrents ne dépassent jamais le plafond.
- **Sans `--declencheur`, `agenticos run` ne change pas** : il ne lit pas `autonomie.json`, n'écrit pas `declencheur`, et `meta.json` reste identique à l'octet.

### La trace

- `declencheur: { source, cle, at, rang }` dans `meta.json`, écrit une fois par `createRun` (ADR-0012), jamais modifié. `rang` : numéro du départ dans la journée (1 à `autoRunsPerDay`), calculé sous le verrou.
- Relu et revalidé à la lecture. Un champ présent mais mal formé compte dans le plafond (échec fermé) et ne correspond à aucune clé.
- Rejouer un run de déclencheur est un clic d'Arnaud : le nouveau run ne porte pas `declencheur`. Une suite (Continuer, réponses, autorisation) ne le porte pas non plus ; les gestes automatiques sur un run de déclencheur suivent ADR-0047.

### La clé d'événement (D276, D277)

- **Unique par couple action et clé**, sur une fenêtre de **90 jours** (`createdAt`). Un ticket ne relance pas la même action ; il peut en lancer une autre.
- La fenêtre est explicite : la rétention (ADR-0028) garde `meta.json` à vie, la clé ne s'oublierait jamais sans elle. Elle borne aussi la lecture de `runs/` : seuls les dossiers dont l'id est daté dans la fenêtre sont lus.
- **Consommée dès la création du run**, quel que soit son statut final : pas de relance en boucle sur un ticket qui fait planter l'agent. Le run en échec arrive dans la boîte CR ; Arnaud relance à la main s'il veut (Rejouer, manuel).

### Le plafond (D278)

- `autoRunsPerDay` dans `config.yaml` (ADR-0026), entier de 0 à 100, **10 par défaut**. 0 coupe tout départ de déclencheur. Une valeur écrite mais invalide (négative, au-delà de 100, non entière, texte) vaut 0, avec l'avertissement habituel : garde-fou fermé, jamais le défaut. `config.example.yaml` le documente.
- Au plafond : refus (code 5), aucun run, clé non consommée, le déclencheur pourra la reproposer le lendemain (c'est à lui, #46, de ne pas avancer son état sur un refus).
- **Signal** : le run de `rang` égal au plafond émet, par son worker au démarrage, un toast Windows « Plafond atteint » (« 10 départs automatiques aujourd'hui ; les suivants attendront demain »). Un refus n'écrit rien, donc aucun « premier refus » ne se repère sans un écrivain de plus : le toast part quand le plafond est atteint, une fois par jour, sans état nouveau. La barre haute affiche « Plafond atteint » jusqu'à minuit (et « Illisible », bouton inactif, quand `autonomie.json` est illisible : la pause passe avant, puis l'illisible, puis le plafond).

### La pause dans la barre haute (D274)

- Le fichier et son écrivain ne changent pas (ADR-0047). La pause coupe désormais aussi les départs de déclencheur (contrôle 1).
- **Pastille dans la barre haute de tous les écrans** : discrète en marche (« Auto » et le compte du jour, « 3/10 »), bien visible en pause (« Pause autonome »), ocre au plafond (« Plafond atteint »). Un clic bascule la pause, par la route existante `POST /api/autonomy/pause`. Le bandeau `AutonomyStrip` de l'accueil et d'« À décider » reste pour le détail (gestes du jour).
- `GET /api/autonomy` ajoute `declenches: { today, cap }` (runs de déclencheur du jour, plafond de la configuration).

### L'historique (D273)

- Marque « Auto » sur chaque ligne dont le run porte `auto` (geste) ou `declencheur` ; l'infobulle dit lequel (« Décidé par iZy OS » ou « Lancé par <source> »).
- Filtre « Auto » dans la barre d'outils de l'historique, dans l'URL (`auto=1`), comme les filtres existants (R96).
- L'index expose `automatic: 'geste' | 'declencheur' | null` dans le résumé d'un run, et `automaticSource` (la source revalidée du déclencheur, jamais la clé) pour l'infobulle « Lancé par <source> ». L'infobulle d'un geste dit « Décidé par iZy OS » sans détailler le geste. Les runs planifiés n'ont pas de marque : le bloc Routines les montre déjà.

### Ce qui reste à #46 et #47

La sonde, sa table événement vers action, son état précédent et sa tâche planifiée. #45 livre le point d'entrée, les garde-fous et l'affichage ; la preuve passe par le CLI.

### Écarté

- **Un run planifié compté comme automatique** (D271) : la tâche est une décision d'Arnaud ; la couper par la pause surprendrait.
- **Fichier `state/declencheurs.json`** (D275) : un écrivain et un fichier synchronisé de plus, quand `runs/` sait déjà tout.
- **Clé globale** : un événement peut légitimement lancer deux actions.
- **Relance permise après un échec** (D277) : une boucle sur un ticket qui fait planter l'agent est le risque visé.
- **Mise en file pour demain** (D278) : un état en attente et un réveil, pour un cas rare.
- **Toast au premier refus du jour** : demanderait d'écrire chaque refus quelque part ; remplacé par le toast au plafond atteint.

## Conséquences

- Un run sans `--declencheur` est inchangé à l'octet : empreintes `test/fixtures/m5/` intactes.
- **Coût** : un départ de déclencheur relit `autonomie.json` et les `meta.json` des 90 derniers jours, sous le verrou de la file. Au-delà de 5 000 runs dans la fenêtre, rien ne part.
- `meta.json` est synchronisé, donc modifiable : un `declencheur` effacé à la main libère une clé et une place du jour ; un `declencheur` ajouté en prend une. C'est le poids d'un geste d'Arnaud sur ses fichiers, comme ADR-0047.
- Le code 5 est nouveau pour `agenticos run` : refus d'un départ automatique (pause, plafond, lecture incomplète), à retenter plus tard. Le code 4 garde son sens : doublon, rien à refaire.
- Les tâches planifiées et les runs manuels ne sont jamais bloqués par un garde-fou de #45.
