# ADR-0039 — Mesure de qualité par action : une marque `qualite` posée après le geste, agrégats calculés à la lecture

Statut : Acceptée · 27 novembre 2026

Issue #42 (M8), décisions D195 à D202 du grilling du 27 novembre 2026, D210 à D215 de la maquette et D220 à D223 de la relecture du plan. Précise ADR-0003, ADR-0005, ADR-0010, ADR-0015, ADR-0025, ADR-0028 et ADR-0031 sans les remplacer. S'appuie sur ADR-0038 (file « À décider », marque `recette`, issue #41). Plan : `.paul/phases/09-decider/42-qualite-PLAN.md`.

## Contexte

Arnaud décide chaque jour sur le travail de ses agents : il autorise des propositions, en refuse, répond à des questions, valide des révisions, marque des recettes faites. Rien ne garde la trace de ce qu'il a pensé du travail : une autorisation n'est qu'un fait porté par la suite (`authorization` de son `meta.json`, ADR-0015), sans la précision qui part sur l'entrée standard ; un refus n'est qu'une date dans `marks.json`. Il ne peut donc pas dire quelle action rend un travail qu'il prend tel quel, laquelle il retouche toujours, ni pourquoi il rejette. #43 (apprendre des refus) et #44 (passer une action en automatique) ont besoin de cette mémoire.

L'issue #8 demandait aussi des jauges du jour et de la semaine. Elle lisait `gain_minutes`, un chiffre déclaré par 6 actions seulement, affiché nulle part.

Contraintes : fichiers = vérité, pas de base (ADR-0003) ; un seul écrivain par fichier, le serveur seul pour `marks.json` (ADR-0010) ; données relues non fiables (ADR-0015) ; marques gardées à vie (ADR-0028) ; pendant l'observation de M5, ni `run`, ni `continue`, ni le worker, ni le runner, ni les permissions, ni le préambule ne changent.

## Décision

### Ce qu'on mesure (D195)

Une **décision mesurée** a un verdict parmi trois :

- **Tel quel** : toutes les propositions accordables autorisées sans précision ; révision acceptée (« Valider la révision », ADR-0031) ; réponses toutes sur la recommandation ; recette faite (ADR-0038).
- **Retouché** : autorisation partielle ou avec précision ; réponses qui s'écartent de la recommandation.
- **Rejeté** : Refuser, avec ou sans motif.

Ne comptent pas : classer un `A_REPONDRE` sans répondre ; un run OK ou PARTIEL sans geste (la lecture automatique après 1,5 s ne vaut pas validation) ; une recette classée sans être faite (« Classer » pose `recette: { classedAt }`, ADR-0038) ; une recette sortie de la file parce que l'étape de son sujet a été marquée faite (aucun geste sur le run). Précisions (D221) :

- « Classer » la racine d'une chaîne cible (ADR-0031) rejette la révision : **rejeté**.
- « Recette faite » (`recette: { doneAt }`, ADR-0038) : **tel quel**.
- Réponses : seules les questions qui portent une recommandation sont jugées. `reco`, ou `answered` sur exactement les options recommandées sans « Autre », est sur la recommandation ; `hypothese` ou `plus-tard` sur une question recommandée s'en écarte ; une note ou un commentaire non vide est une précision, donc **retouché**. Sans aucune question recommandée, rien n'est mesuré.

### La marque (D196, D197, D201)

Le serveur ajoute au `marks.json` du **run décidé** :

```json
"qualite": { "verdict": "tel-quel | retouche | rejete", "geste": "autoriser | refuser | repondre | valider-revision | recette",
             "motif": "inexact | incomplet | mauvaise-cible | deja-fait | pas-maintenant", "texte": "…", "at": "ISO" }
```

- `motif` (cinq puces, un seul) et `texte` sont facultatifs. Le refus garde le texte saisi ; l'autorisation et les réponses retouchées gardent la précision (la note), qui n'était écrite nulle part. Texte coupé à 2 000 caractères.
- `geste` (ajouté au schéma de D197 par D221) dit d'où vient la mesure : « Annuler » ne retire que ce que le geste annulé a posé.
- `at` : date du refus, de la validation ou de la recette telle que la marque du geste la porte ; date de l'envoi pour une autorisation ou des réponses.
- Run décidé : le parent `A_VALIDER` pour une autorisation ou un refus ; le run `A_REPONDRE` pour des réponses ; la racine de la chaîne cible pour une révision ; le run de recette pour « Recette faite ».
- Une seule mesure par run : un nouveau geste la remplace (ré-autoriser après une suite en `ECHEC`, refuser de nouveau avec un autre motif). Un refus répété garde son `at`.

### Qui écrit, quand (D197)

- **Aucun nouvel écrivain** : `MarksStore`, déjà seul écrivain de `marks.json` (ADR-0010), gagne `recordQuality` et `clearQuality`, qui gardent tous les autres champs (`readAt`, `decision`, `notifiedAt`, `recette`, champs inconnus) et n'écrasent jamais un `marks.json` illisible.
- **Après le geste, sans le changer, par middleware (D220).** Le code des routes d'Autoriser, de Répondre, de Valider la révision et de Recette faite ne change pas. Un middleware Hono, déclaré (`app.use`) juste avant chaque route de geste, l'enveloppe : il la laisse répondre (`await next()`), puis, si le statut est celui du succès (202 pour Autoriser et Répondre, 200 pour une décision ou une recette), relit le corps de la requête (le cache de `HonoRequest`, sans copie préalable) et une copie de la réponse (`c.res.clone()`), calcule la marque, puis **diffère l'écriture** (`setImmediate`) : la réponse est partie avant que `MarksStore` n'écrive. Il ne modifie jamais `c.res` et ne lève jamais. Un geste refusé (4xx, 5xx, lanceur en refus) n'écrit rien. Si les propositions ont changé entre la route et le middleware (empreinte différente de `expect`), ou si les marques du run ne sont plus celles de la réponse au moment d'écrire (un geste plus récent est passé), rien n'est écrit et la perte est journalisée. Seule modification de route : le corps de `POST /api/runs/:id/decision` accepte deux champs facultatifs, `motif` et `texte` (refus seulement), et son plafond passe de 1 Ko à 12 Ko. Un corps accepté avant l'est encore, à l'identique.
- **L'écriture se fait en une seule tentative, sans attente** : `MarksStore` écrit `marks.json` par un fichier temporaire puis un renommage, sans les nouvelles tentatives d'OneDrive (EPERM, EBUSY) qui bloqueraient la boucle d'événements. Un `marks.json` illisible n'est jamais écrasé.
- **Un échec d'écriture se journalise, ne bloque pas** : ligne sur la sortie d'erreur du serveur, erreur `qualite:<id>` dans `/api/health` (elle s'efface quand une écriture suivante du même run réussit), réponse du geste inchangée. La mesure de ce geste est perdue ; aucun rattrapage.
- **Annuler** : retirer un refus ou une validation (`DELETE /api/runs/:id/decision`) retire la mesure si elle vient de `refuser` ou de `valider-revision` ; annuler une recette faite retire celle de `recette`. Une autorisation ne s'annule pas.

### Agrégats et tendance, à la lecture (D198, D212 à D215)

- `GET /api/quality?days=1|7|30` (30 par défaut) calcule tout depuis l'index en mémoire (`meta.json` et `marks.json` déjà lus), sans lire ni écrire de fichier. Aucun fichier d'agrégat. Fonctions pures dans `src/quality/`, horloge injectée.
- **Jour local** du poste, par arithmétique de calendrier (passages à l'heure d'été et d'hiver compris). **Semaine** du lundi au dimanche pour la jauge ; 1 jour (aujourd'hui), 7 et 30 jours glissants pour la bascule du tableau (D222).
- **Jauges** (aujourd'hui, semaine, 7 barres) : runs OK (`OK`, `A_VALIDER`, `A_REPONDRE` comptent OK ; `PARTIEL` partiel ; `ECHEC` et `TIMEOUT` panne ; `ARRETE` à part ; D222), coût (somme des `costUsd`, différentiel pour une suite, ADR-0012), temps machine (somme des `durationMs`), temps de décision (médiane de `at` moins la fin du run décidé ; pour une révision, la fin du dernier run de la chaîne). Un run compte le jour de sa fin, une décision le jour de son `at`.
- **Par action** : décisions, tel quel, retouché, rejeté, refus par motif (et sans motif), et **d'affilée** : nombre de « tel quel » de suite jusqu'à la dernière décision, toutes périodes ; à 5, l'action est « candidate à l'automatique », sans aucun effet.
- **Tendance** : les 7 derniers jours (aujourd'hui compris) contre « d'habitude », la moyenne des jours 8 à 35, sur les quatre jauges et sur les taux tel quel et rejet de chaque action, toujours sur 7 jours quelle que soit la période choisie. Moins de 10 % d'écart relatif : « comme d'habitude ». Moins de 5 décisions sur 7 jours, ou moins de 14 jours d'historique : « pas assez de recul ». Sens : un rejet, un coût ou un temps de décision en hausse est « moins bien » (ocre, famille PARTIEL ; le rouge reste aux pannes) ; le temps machine dit seulement « plus » ou « moins ». La référence s'écrit en texte (« 7 j : x ; d'habitude : y »), jamais en trait sur les barres.

### Ce qui n'est pas compté

- **Entrées héritées** du journal AgentPO : hors jauges et hors tableau (aucune décision possible, coût absent) (D222). Retiré le 30 novembre 2026 (ADR-0043).
- **Runs d'un autre poste** : comptés (D222). Leur `marks.json` est synchronisé par OneDrive et écrit par le serveur de ce poste-là ; la mesure décrit les décisions d'Arnaud, d'où qu'il les prenne.
- **Marque mal formée** (verdict, geste ou motif inconnu, `at` illisible ou à plus de 5 minutes dans le futur, texte trop long ou d'un autre type) : ignorée sans erreur, non comptée.

### Ce que #43 et #44 pourront lire (D201)

`/api/quality` expose par action la série d'affilée et les cinq derniers motifs et précisions (texte, date, run). Aucune promotion, aucun envoi au fournisseur, aucun changement de manifeste dans #42.

### `gain_minutes` (D199)

N'est pas affiché. Le temps machine et le temps de décision le remplacent. `gain_minutes` reste lu par le registre et exporté par `agenticos marks`, sans changement.

### Écarté

- Écrire la mesure dans le corps de chaque route (après le succès, avant la réponse) : plus direct, mais il faut toucher au code des gestes, que D220 garde intact.
- Écrire `qualite` dans la même écriture que `decision` : un geste et sa mesure resteraient liés, et un échec de la mesure ferait échouer le geste.

## Conséquences

- `marks.json` gagne un champ facultatif ; un lecteur antérieur l'ignore (champs inconnus conservés, ADR-0010). Un run décidé avant #42 n'a pas de mesure : l'historique commence au déploiement, d'où « pas assez de recul » pendant deux semaines.
- La mesure est une donnée modifiable à la main ou par un conflit de synchronisation : un `marks.json` réécrit fausse les chiffres d'une action, jamais un droit. Rien n'en sort vers une ligne de commande.
- Un geste réussi dont la mesure n'a pas pu s'écrire n'est pas compté ; l'erreur le dit dans `/api/health`.
- `agenticos marks` (`src/runs/export.ts`) n'exporte pas `qualite` dans #42 (D223) : `src/runs/` ne change pas pendant l'observation de M5. Fait le 30 novembre 2026 (#123) : chaque ligne porte `qualite`, revalidée par `parseQualityMark` (`null` sans marque ou si elle ne se relit pas), dans `agenticos marks` comme dans `GET /api/marks`.
- Un middleware relit le corps de la requête après la route : il dépend du cache de `HonoRequest`, et une montée de version de Hono qui le retirerait ferait perdre la mesure sans casser le geste ; le test « texte = note envoyée » le détecte. La mesure s'écrit après l'envoi de la réponse : un arrêt du serveur dans cet intervalle la perd, comme un échec d'écriture.
- Le détail d'un run (`GET /api/runs/:id`) ne sort pas la marque `qualite` : elle est une donnée relue du disque que rien n'y affiche ; seule `/api/quality` l'agrège, revalidée à chaque lecture.
- Les agrégats se recalculent à chaque appel sur tout l'index : quelques centaines de runs, en mémoire. Si le volume le demande un jour, un cache en mémoire suffit ; jamais un fichier d'agrégat.
- Preuve : `test/quality-*.test.ts` (verdicts, calendrier aux bords du jour et au changement d'heure, tendance, agrégats, route, marques forgées) et les suites existantes des gestes, inchangées, qui montrent que le geste n'a pas bougé.

Lue par ADR-0046 (1er décembre 2026) : les corrections réinjectées choisissent leurs décisions par cette marque, relue par `parseQualityMark`.
