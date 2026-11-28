# ADR-0040 — Un paramètre peut prendre la clé Jira du sujet choisi : `from_subject` dans le manifeste, repli de l'étape de parcours

Statut : Acceptée · 28 novembre 2026

Issue #119 (M7), décisions du grilling du 28 novembre 2026. Complète ADR-0029 (sujets et parcours, préremplissage par les étapes) sans le remplacer.

## Contexte

Dans le lanceur d'une action, choisir un sujet (champ facultatif) préremplit les paramètres que l'étape de son parcours déclare par `params: { cle: "{{sujet.jira}}" }` (ADR-0029). Une action qui n'a pas d'étape dans le parcours du sujet, ou dont l'étape ne déclare pas le jeton, n'est pas préremplie, même si le sujet porte une clé Jira. Arnaud ressaisit alors une clé (`cle`, `campagne`) que l'OS connaît déjà.

Contraintes : coquille neutre (ADR-0001) : l'OS ne contient aucun savoir métier, donc aucun nom de paramètre en dur ; rien en dur (ADR-0026) ; une valeur préremplie reste une saisie, contrôlée comme telle (`pattern`, ADR-0029).

## Décision

### Un champ `from_subject` sur le paramètre du manifeste

Un paramètre de type `string` ou `text` peut déclarer `from_subject: jira`. Valeur unique permise aujourd'hui ; toute autre valeur, ou un type `path` ou `questions`, écarte l'action avec sa ligne (R4). Le champ ne s'applique qu'au lanceur : il ne change ni `run`, ni le worker, ni les valeurs par défaut.

### Quelle clé

La première clé de `subject.jira` qui respecte le `pattern` du paramètre, valeur entière comparée ; sans `pattern`, la première. Aucune clé qui convienne : le paramètre n'est pas prérempli, comme un sujet sans ticket. On ne propose jamais une valeur que le formulaire refuserait.

### Priorité

L'étape du parcours passe avant, paramètre par paramètre : si l'étape fournit une valeur pour `cle`, le manifeste n'y touche pas. Il complète ce que l'étape ne dit pas, et fournit seul les valeurs des actions hors parcours.

### Ce que voit le lanceur

`GET /api/subjects` rend, par sujet, une entrée `prefill` pour chaque action qui reçoit au moins une valeur. `stepId` vaut `null` quand aucune étape n'est en jeu ; `declared` liste les paramètres fournis par le manifeste seul. Le formulaire garde le comportement de l'ADR-0029 : mention « du sujet », « Valeur modifiée : c'est elle qui partira », « Reprendre la valeur du sujet », retour au défaut quand on retire le sujet. Seul le texte change : « Valeur proposée par la clé Jira du sujet » au lieu de « par l'étape … ».

## Conséquences

- Un fournisseur active la règle dans son manifeste (`from_subject: jira` sur `cle` ou `campagne`) ; l'OS n'en sait rien d'autre.
- Le contrat de `prefill` s'élargit (`stepId` nullable, `declared` facultatif) : le client web est mis à jour dans le même changement.
- Les « lancements directs » de la frise (`timeline.ts`) restent calculés sur l'étape seule : une étape qui ne fournit pas un paramètre obligatoire ouvre toujours le formulaire, où le manifeste le préremplit.
- Hors périmètre : d'autres sources (`titre`, clé Notion), plusieurs clés dans un même paramètre.
