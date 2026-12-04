# ADR-0057 — Suivi post-livraison d'un sujet : rôle `fournit: releves`, bloc `releves`, sujets en suivi injectés, historique dans `suivi.json`, écran `/sujets/<id>/suivi`

Statut : Acceptée · 4 décembre 2026

Issue #159 (M9), décisions D370 à D386 du grilling du 4 décembre 2026 (`.paul/phases/10-autonomie/159-grilling.md`). S'appuie sur ADR-0029 et ADR-0032 (le serveur n'écrit rien dans `sujets/`), ADR-0050 et ADR-0052 (départs de déclencheur, sonde), ADR-0053 (sujets actifs injectés), ADR-0051 (planification depuis la fiche), ADR-0015 (rien de non fiable dans une ligne de commande), sans les remplacer ; dans le cadre d'ADR-0001 (coquille neutre) et d'ADR-0026 (rien en dur).

## Contexte

Quand une fonctionnalité d'un sujet est mise en production, Arnaud veut savoir, semaine après semaine pendant trois mois, si elle est adoptée et comment elle est utilisée : sessions, utilisateurs, part de l'écran, gestes principaux, comparés à la période d'avant. La mesure lit Datadog Product Analytics, que seul le connecteur MCP de claude.ai atteint ; AgentPO sait déjà requêter (`product-usage`) et calculer par script (`usage_calc.py`). L'OS ne doit rien savoir de Datadog ni des pages (ADR-0001).

Contraintes : aucun écrivain nouveau dans `sujets/` côté serveur ; les runs sont purgés à 90 jours alors qu'un suivi couvre 8 semaines de référence et 12 semaines de suivi ; le compte rendu d'un agent est une donnée non fiable (ADR-0015) ; une action sans ces clés reste identique à l'octet (`test/fixtures/m5/`) ; la mesure appelle Python sur le poste, elle ne peut pas tourner dans le cloud (ADR-0056).

## Décision

### Le partage des rôles (D370, D386)

- **AgentPO** porte l'action de suivi (mode « suivi » de `product-usage`) : lecture de la spec du sujet, requêtes Datadog, calcul par script, bloc `releves`. Il porte aussi l'événement `livraison` de `sonde-jira`.
- **L'OS** déclare le rôle, injecte l'état des suivis dans la consigne, valide le bloc, range les relevés dans `suivi.json` et les affiche. Il ne calcule que des écarts d'affichage (contre la référence, contre la semaine précédente), par code, depuis les chiffres rangés.

### Manifeste : `fournit: releves` et `contexte_sujets: suivis` (D372, D373)

- `fournit: releves` (liste fermée `PROVIDES_KINDS`) : une seule action par registre, runner `claude`. Ses runs, avec ou sans parent, verdict `OK`, `PARTIEL` ou `A_REPONDRE`, voient leur bloc `releves` lu par le worker. L'OS ajoute en fin de consigne le préambule `prompts/_releves.md`, seule définition du format du bloc (comme `_statut.md` pour le statut).
- `contexte_sujets` accepte une seconde valeur, `suivis` : le bloc des sujets actifs d'ADR-0053 (même format, mêmes bornes), suivi pour chaque sujet de ses suivis **ouverts** : version (id, nom, date de MEP), périmètre figé, bornes de la référence, semaines déjà relevées, prochaine semaine attendue, demande de clôture. Avec un sujet de run, ce seul sujet. La valeur `actifs` garde son bloc à l'octet.
- `fournit: releves` exige `contexte_sujets: suivis` (sinon erreur de chargement), et refuse `cloud: true` (raison au chargement, R191).

### Le bloc `releves` (D371, D377, D381, D382, D385)

Forme d'ADR-0052 (D285) : clôturé en colonne 0, tableau JSON, un seul bloc, 128 Ko au plus, 20 entrées au plus, champ inconnu ignoré avec avertissement, entrée invalide écartée seule (avertissements au transcript, 20 au plus).

Une entrée = un sujet × une livraison :

```
{
  "sujet": "refonte-panier",
  "version": { "id": "10234", "nom": "IDT 2026.12", "mep": "2026-12-02" },
  "perimetre": { "pages": ["app/temps/previsionnel_v2.php"], "gestes": ["Supprimer"], "source": "IDT-19681, rubrique Écrans" },
  "reference": [ <semaine> ×8 ],
  "semaines": [ <semaine> … ],
  "autres_livraisons": [ { "nom": "IDT 2026.13", "mep": "2026-12-16" } ],
  "resume": "Adoption en hausse, la suppression groupée prend.",
  "bilan": { "verdict": "succes", "texte": "…" }
}
<semaine> = { "debut": "2026-12-07", "sessions": 412, "utilisateurs": 96, "part": 3.4, "clients": 7,
              "gestes": [ { "nom": "Supprimer", "sessions": 58 } ],
              "qualite": { "erreurs": 1.2, "frustration": 4.5, "chargement_p75_ms": 1830 } }
```

Règles de validation (le worker, puis la relecture de `suivi.json`, appliquent les mêmes) :

- `sujet` : sujet existant, lisible et actif ; avec un sujet de run, ce seul sujet. `version.id` : `^[0-9]{1,12}$` ; `version.nom` : une ligne, 60 caractères ; `version.mep` : date réelle `AAAA-MM-JJ`.
- `perimetre` et `reference` : **obligatoires** pour ouvrir un suivi, **ignorés** (avertissement) quand le suivi existe : le premier relevé fige le périmètre et la référence. `pages` : 1 à 10 chaînes d'une ligne, 200 caractères ; `gestes` : 0 à 10, 80 caractères ; `source` : 200.
- Semaine : `debut` est un lundi. La semaine qui contient la MEP est exclue : la référence est exactement les 8 lundis qui la précèdent, une semaine suivie est l'un des 12 lundis qui la suivent, close au moment du relevé (dimanche passé, heure de Paris). `sessions` : entier ≥ 0 ; `utilisateurs` et `clients` : entier ≥ 0 ou `null` (masqué sous 5, ou attribut absent) ; `part` : nombre de 0 à 100 ou `null` ; `gestes` : 15 au plus, noms d'une ligne de 80 caractères, `sessions` entier ≥ 0 ; `qualite` : `null` ou trois nombres ≥ 0 (pourcentages ≤ 100). Tout nombre est fini et borné (10⁹).
- `autres_livraisons` : 20 au plus, `nom` et `mep` comme `version`. `resume` : une ligne, 200 caractères. `bilan` : `verdict` parmi `succes`, `mitige`, `echec`, `indetermine`, `texte` de 1 500 caractères au plus ; accepté seulement si le suivi atteint 12 semaines avec ce relevé ou si sa clôture a été demandée ; sinon ignoré avec avertissement.
- Un suivi qui porte un bilan est clos : toute entrée suivante sur lui est écartée.
- `attente` (une ligne, 300 caractères) : à la place de `perimetre` et `reference`, quand l'agent n'a pas pu tirer d'écran de la spec et finit `A_REPONDRE`. L'OS range la livraison en état « en attente » (version, texte, run) sans semaine ; le relevé suivant qui apporte périmètre et référence l'ouvre. Ignoré sur un suivi déjà ouvert.

Aucune donnée par utilisateur : le format n'a pas de champ pour en porter ; un nom de geste reste un libellé de bouton.

### `suivi.json` : l'historique, un seul écrivain (D374, D378)

`<subjectsDir>/<id>/suivi.json` :

```
{ "schemaVersion": 1,
  "livraisons": { "<id de version>": {
      "version": {…}, "ouvertLe": "<ISO>", "perimetre": {…}, "reference": [ … ],
      "semaines": [ … ], "autresLivraisons": [ … ], "resume": "…", "dernierRelevé": "<ISO>",
      "runs": [ "<runId>", … ], "attente": { "texte", "runId" }?, "clotureDemandeeLe": "<ISO>"?, "bilan": { "verdict", "texte", "le", "runId" }? } } }
```

- Un suivi par livraison : 20 livraisons au plus par sujet, 512 Ko au plus. Une semaine déjà relevée est remplacée par la plus récente (un relevé de rattrapage corrige un chiffre provisoire) ; les semaines restent triées.
- **Seul écrivain : `src/subjects/followup.ts`**, sous le verrou `subjects`, par écriture atomique, appelé par le worker en fin de run de l'action `fournit: releves` et par `agenticos sujet suivi clore <sujet> <version>` (pose `clotureDemandeeLe`, refuse un suivi absent ou clos). Le serveur lance ce CLI par le launcher, comme `sujet marquer` ; il n'écrit rien dans `sujets/`.
- Relu et revalidé à chaque lecture (mêmes règles que le bloc) : une entrée fautive est écartée seule avec un avertissement, un fichier illisible rend le suivi « illisible » sans casser la fiche.
- `meta.json` du run garde `releves: { enregistres, ecartes, avertissements }` (comptes et 20 raisons au plus) : la page du run dit ce qui est entré.

### Ouverture par la sonde (D372)

`sonde-jira` (AgentPO) émet un événement `livraison` par fixVersion IDT passée `released` dans les 14 derniers jours, `ref` = `cible` = id de la version. Sa table `declenche` envoie `livraison` vers l'action de suivi, paramètre `version: "{{cible}}"`. L'agent cherche les sujets actifs injectés dont un ticket porte la version, et ouvre un suivi par sujet. Clé `livraison:<id>` (ADR-0050, 90 jours) : une version n'ouvre qu'une fois. Une version sans sujet suivi : le run finit `OK` sans entrée.

### Relevé hebdomadaire (D373)

L'action est planifiée depuis sa fiche (R150), modèle hebdomadaire, le jeudi à 10:00 ; elle part sans sujet et reçoit tous les sujets en suivi ouvert. Elle relève, pour chaque suivi, les semaines closes manquantes (rattrapage compris). Elle n'est pas éligible au cloud.

### Clôture et bilan (D380)

Au relevé qui atteint la semaine 12, l'agent rend le bilan. « Clore le suivi » sur l'écran : `POST /api/subjects/:id/suivi/:version/clore` lance `agenticos sujet suivi clore` puis l'action de suivi `--sujet <id>` (porte des lancements, comme la collecte) ; le relevé voit la demande de clôture et rend le bilan. Un run qui a enregistré un bilan entre dans le groupe « Brouillons » d'« À décider » (marques `brouillon` d'ADR-0052, « Relu », « Classer ») ; les relevés sans bilan n'y entrent pas (D376). Le sujet garde son statut.

### Interface (D375, D383, D384)

- **Fiche du sujet** : un encart « Suivi post-livraison » sous « Étape suivante », dès qu'un suivi existe : version, semaine N/12 ou « clos », phrase du dernier relevé, sessions de la dernière semaine et écart à la référence, mini-courbe, « Voir le suivi ».
- **Écran enfant `/sujets/<id>/suivi`** : sélecteur de livraison (suivi ouvert le plus récent par défaut) ; en tête la phrase et trois chiffres (sessions, utilisateurs, part) ; courbes sessions et utilisateurs (bande de référence, ligne de MEP, jalons d'autres livraisons, « corrélation n'est pas causalité ») ; part d'écran ; gestes avant et après ; petits multiples par geste ; carte de chaleur gestes × semaines ; qualité et clients ; bilan quand il existe ; « Clore le suivi » sur un suivi ouvert.
- Graphes en SVG maison (pas de bibliothèque), tokens de `web/src/tokens.css`, clavier, contraste AA, mouvement réduit, aucun débordement de 375 à 1920 px. Chaque graphe a son équivalent en tableau accessible.
- `GET /api/subjects/:id/suivi` rend les suivis relus et revalidés, plus les écarts calculés ; `GET /api/subjects/:id` porte un résumé pour l'encart.

## Écarté

- **Mesure par un script de l'OS** : pas de clé Datadog, et du savoir métier dans l'OS.
- **Correspondance fonctionnalité → pages validée chez AgentPO** : Arnaud préfère la spec et la maquette du sujet, lues une fois et figées.
- **Relevé par la sonde** : la sonde lit Jira et ne connaît pas les suivis ; une tâche hebdomadaire suffit.
- **Run cloud** : la mesure appelle Python sur le poste.
- **Historique dans `runs/`** : purge à 90 jours ; il aurait fallu exempter des runs.
- **Alertes** (adoption nulle, chute) : Arnaud veut la courbe seule.
- **Écarts calculés par le modèle** : seuls le script d'AgentPO et le code de l'OS produisent des chiffres.

## Conséquences

- Un rôle et une valeur de `contexte_sujets` de plus ; une action sans eux garde instantané, consigne et arguments identiques à l'octet.
- Un fichier de plus dans le dossier d'un sujet, avec son écrivain unique et une commande CLI.
- La première route enfant d'un sujet (`/sujets/<id>/suivi`) et les premiers graphes de l'interface.
- AgentPO livre l'action `suivi-livraison`, le mode « suivi » de `usage_calc.py` et l'événement `livraison` de `sonde-jira`, dans sa propre PR.
- La preuve est réelle : un suivi ouvert sur un sujet réel livré, son premier relevé affiché sur la fiche.
- Sécurité : l'action de suivi déclare Bash et Write (le script de calcul, le dépôt du compte rendu) ; elle déclare donc `setting_sources: [project, local]` pour ne pas hériter des règles `allow` Bash du poste, même risque que celui des sondes (ADR-0054). Le compromis est le même : les skills du profil et les plugins ne sont pas chargés.

## Risques assumés

- Un texte de spec ou de Jira forgé peut fausser le périmètre d'un suivi : il ne touche que l'affichage de ce suivi, jamais une ligne de commande ; la clôture reste possible.
- Une injection dans un ticket peut faire ouvrir un suivi sur un sujet actif qui n'a pas été livré : visible sur la fiche, sans effet hors de l'affichage.
