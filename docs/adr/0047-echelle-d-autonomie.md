# ADR-0047 — Échelle d'autonomie par action : niveau écrit par `agenticos autonomie`, geste automatique lancé par le worker et revérifié par `agenticos continue --auto`

Statut : Acceptée · 1er décembre 2026 · Précisée par ADR-0050 (garde-fous des départs automatiques : plafond, clé d'événement, pause dans la barre haute)

Issue #44 (M8), design du grilling du 24 novembre 2026 (corps de l'issue) et décisions D238 à D246 du grilling du 1er décembre 2026. S'appuie sur ADR-0039 (marque `qualite`, série « d'affilée ») et ADR-0038 (file « À décider »). Précise ADR-0002, ADR-0006, ADR-0009, ADR-0010, ADR-0011, ADR-0012, ADR-0015, ADR-0022, ADR-0023, ADR-0025 et ADR-0026 sans les remplacer. Plan : `.paul/phases/09-decider/44-autonomie-PLAN.md`.

## Contexte

Pour viser 90 % du travail fait par iZy OS, une action fiable doit cesser de demander à chaque run. Depuis #42, `/api/quality` calcule pour chaque action la série « d'affilée » (décisions d'Arnaud prises tel quel de suite) et la dit « candidate » à 5, sans effet (R126). Depuis #43, les corrections d'Arnaud se lisent dans le run suivant.

Constats du 1er décembre au soir :

- tous les `proposable_tools` d'AgentPO sont des écritures Jira ou Notion. Une proposition est donc toujours une écriture hors du poste ;
- la seule candidate, `product-spec` (5 d'affilée), décide surtout par « Répondre » : ses runs finissent en `A_REPONDRE`.

Contraintes : un seul chemin d'exécution, le CLI (ADR-0002, ADR-0009) ; le serveur ne garde aucun état ; fichiers = vérité (ADR-0003) ; un seul écrivain par fichier (ADR-0010) ; rien de non fiable dans une ligne de commande, et toute règle d'outil passée à `claude` vient du registre (ADR-0015) ; rien ne s'élargit tout seul : un outil accordé est toujours un `proposable_tools` du manifeste (ADR-0015, ADR-0022) ; une action sans niveau garde consigne, `system-prompt.md`, `meta.json` et arguments identiques à l'octet (`test/fixtures/m5/`).

## Décision

### Trois niveaux, défaut « après 5 » (D238)

| Niveau | Clé | Effet |
|---|---|---|
| Toujours demander | `demander` | Rien d'automatique. Aucune proposition de promotion, même à 5 d'affilée. |
| Après 5 | `apres-5` | Défaut de toute action absente du fichier. Rien d'automatique ; à 5 d'affilée, l'écran propose « Passer en automatique ». |
| Automatique | `automatique` | Le geste automatique joue (voir plus bas), tant que l'action n'est pas suspendue. |

- **La promotion est validée par Arnaud** : rien ne passe en automatique sans son clic. Il peut forcer « automatique » avant 5 d'affilée ; le dialogue le dit (« seulement n d'affilée »).
- **Suspension calculée** (D240) : une action `automatique` est suspendue dès que deux décisions mesurées d'Arnaud sur cette action, consécutives et postérieures à la date de passage en automatique (`depuis`), sont retouchées ou rejetées. Rien ne s'écrit : la suspension se lit des marques `qualite` (ADR-0039, relues par `parseQualityMark`). Une action suspendue se comporte comme « après 5 » : la proposition de promotion revient quand la série remonte à 5, et repasser en automatique pose un nouveau `depuis`.

### Ce que fait le geste automatique (D241, D242)

| Décision | Geste automatique |
|---|---|
| `A_REPONDRE` (questions, ADR-0025) | Répondre : chaque question exploitable recommandée part en `reco` ; une question non bloquante sans recommandation part en `plus-tard` ; une question bloquante sans recommandation empêche tout geste (le run reste à Arnaud). Aucune note. |
| `A_VALIDER` (propositions, ADR-0015) | Autoriser toutes les propositions accordables, sans précision, **seulement si chaque outil retenu a un accord explicite** (voir plus bas). Tout ou rien : un seul outil sans accord, et le run reste à Arnaud. |
| Révision à valider (ADR-0031), recette (ADR-0038) | Jamais. Toujours à Arnaud. |
| Tout autre verdict | Rien. |

- **Écriture externe** : tout outil proposable. Le code n'a pas de liste de serveurs « externes » : `proposable_tools` n'accepte que des outils MCP complets (ADR-0015), qui écrivent hors du poste. Une proposition n'est donc jamais autorisée automatiquement sans accord, quel que soit le niveau.
- **Accord explicite** (D242), action par action, outil par outil : une entrée `accords` d'`autonomie.json`. Il ne joue que si l'action est effectivement automatique (niveau `automatique`, non suspendue, pas de pause) et si l'outil figure encore dans les `proposable_tools` du registre au moment du geste et dans l'instantané du run qui propose (même double contrôle qu'ADR-0022). Un accord sur un outil retiré du manifeste est ignoré, sans erreur, et signalé sur la fiche.

### Le fichier `autonomie.json` et son écrivain (D239)

- **Chemin** : `<stateDir>/autonomie.json` (`stateDir` de la configuration, ADR-0026 : `state/` à la racine par défaut, synchronisé par OneDrive comme `runs/`). Aucune clé de configuration nouvelle.
- **Forme** (JSON, clés françaises comme la marque `qualite`) :

```json
{
  "schemaVersion": 1,
  "pause": { "active": false, "at": "2026-12-02T08:00:00.000Z" },
  "actions": {
    "product-spec": {
      "niveau": "automatique",
      "depuis": "2026-12-02T08:05:00.000Z",
      "accords": [{ "outil": "mcp__…__createJiraIssue", "at": "2026-12-02T08:06:00.000Z" }]
    }
  }
}
```

  `niveau` parmi `demander`, `apres-5`, `automatique` ; `depuis` présent pour `automatique` seulement ; `accords` : 20 au plus, outils au format de `proposable_tools`, sans doublon. Fichier absent : aucune pause, toute action « après 5 ». Fichier illisible ou mal formé : **rien d'automatique** (échec fermé), erreur `autonomie` dans `/api/health`, et la CLI refuse d'écrire par-dessus (comme `marks.json`). Une entrée d'action mal formée est ignorée seule (l'action retombe à « après 5 », sans geste) ; elle donne un avertissement `autonomie:<n>` dans `/api/health`, et la CLI refuse d'écrire tant qu'elle reste : la réécriture l'effacerait, accords compris.
- **Seul écrivain : `agenticos autonomie`**, écriture atomique sous le verrou de la file (ADR-0011) :
  - `agenticos autonomie <action> --niveau demander|apres-5|automatique` ;
  - `agenticos autonomie <action> --accorder <outil>` et `--retirer <outil>` ;
  - `agenticos autonomie --pause on|off`.

  L'action doit exister au registre ; `--accorder` exige un outil de ses `proposable_tools`. Le niveau `automatique` pose `depuis` à chaque écriture de ce niveau (même s'il l'était déjà : c'est la remise à zéro d'une suspension). Retirer un niveau ne retire pas les accords. Le serveur n'écrit pas le fichier : il lance la commande par le launcher (comme `sujet marquer`, ADR-0032) et le relit à chaque requête.

### Qui déclenche, qui fait foi (D243)

- **Le worker, en fin de run** : après avoir écrit le statut final, il lit `autonomie.json`, le registre et les marques de l'action, et calcule le geste par une fonction pure (`autoGesture`). S'il y en a un, il lance `agenticos continue <id> --auto --expect <empreinte> --detach` (process `node` détaché, comme le serveur : jamais `powershell.exe`), attend sa sortie (60 s au plus) et écrit dans son propre `meta.json` le champ `autoFollowUp: { at, outcome: 'lance' | 'refuse' | 'erreur', childRunId?, reason? }`. Sans niveau `automatique` pour l'action, le worker n'écrit rien de plus : `meta.json` reste identique à l'octet. Les runs planifiés en profitent, serveur arrêté compris.
- **`agenticos continue --auto` fait foi** : il refait tout le calcul lui-même, sous le verrou de la file, avant `createRun` : fichier relu, pause, niveau, suspension (marques relues dans `runs/`), accords contre registre et instantané, borne de la chaîne, empreinte (`--expect` : propositions, `proposalsFingerprint` ; questions, `questionsFingerprint`), run non refusé, non classé, sans suite. Un `--auto` tapé à la main n'accorde donc rien de plus que le fichier. Refus : code 2, message « Automatique impossible : … ». `--auto` exclut `--allow`, un prompt sur l'entrée standard et `--note`.
  - `A_VALIDER` : même chemin que « Autoriser et continuer » (`prepareAuthorization`, suite `chief`, outils du registre), avec `allow` = toutes les propositions accordables.
  - `A_REPONDRE` : consigne composée par `answersPrompt` (ADR-0025) à partir des questions du `meta.json` et des réponses calculées. `reponses.json` n'est pas écrit : le serveur en reste le seul écrivain (ADR-0010).
- **Trace** : la suite porte `auto: { geste: 'repondre' | 'autoriser', niveau: 'automatique', fingerprint, ids?, allowed?, at }` dans son `meta.json`, écrit une fois par `createRun` (ADR-0012), revalidé à la lecture. Pour une autorisation, `authorization` est écrit comme pour un clic.
- **Borne de la chaîne** : au plus **2 gestes automatiques** sur la lignée d'un run (le run à continuer, ses ancêtres par `parentRunId`, et la suite à créer). Évite la boucle réponse → `A_REPONDRE` → réponse.
- **Pause** : `pause.active` coupe tout geste automatique, tout de suite (relue par le worker et par le CLI).
- **Anti-doublon** : clé `continue:<parent>` d'ADR-0012, inchangée ; un geste n'a lieu que sur un run sans suite.
- **Toast** : quand un geste part, le toast de fin du run dit « Décidé par iZy OS : réponses envoyées à ta place » (ou « propositions autorisées à ta place ») au lieu de « À répondre » ou « À valider ». Le worker passe `AGENTICOS_TOAST_AUTO=1` au script, et seulement dans ce cas : l'environnement des autres toasts ne change pas.
- **Consigne** : une réponse ou une autorisation automatique dit à l'agent que personne n'a relu ses questions ou ses propositions ; elle ne prête pas à l'opérateur un examen qu'il n'a pas fait.
- **Échec fermé de la lecture de `runs/`** (revue de sécurité du 1er décembre 2026) : le dossier des runs illisible, un `meta.json` présent mais illisible ou mal formé, un `marks.json` illisible d'un run de l'action, un ancêtre de la lignée introuvable, ou plus de 5 000 runs : aucun geste. Un fichier tenu (OneDrive, antivirus) est relu trois fois à 50 ms. Un dossier sans `meta.json` (run en création) est sauté.
- **Trace après le délai** : si `continue --auto` ne rend pas la main en 60 s, le worker cherche une suite de son run qui porte `auto` avant de conclure à une erreur.
- **Page du run d'origine** : une suite `auto` de geste `repondre`, non finie en `ECHEC`, `TIMEOUT` ou `ARRETE`, rend le run non répondable (409 `already-answered`), comme un `reponses.json` envoyé.

### Mesure (D244)

- Un geste automatique **ne laisse aucune marque `qualite`** : ce n'est pas un jugement d'Arnaud. Il ne nourrit donc pas la série et ne s'auto-entretient pas.
- Les gestes d'Arnaud sur les runs suivants (la suite d'une réponse automatique qui propose une écriture, par exemple) comptent normalement, et peuvent suspendre l'action.
- `GET /api/autonomy` (route à part ; `/api/quality` ne change pas) sert, calculé à la lecture : `readable`, `error`, `pause: { active, at }`, et par action claude du registre `{ niveau, depuis, effectif, suspendue: { at, runIds } | null, accords: [{ outil, at, accorde, proposable }], streak, gestes30 }`, plus `gestesToday` et `activeCount`. `streak` suit les règles de `/api/quality`. Un geste automatique est compté par la suite qui porte `auto`, daté par son `createdAt`.
- `corrections.json` (ADR-0046) ne change pas : sans marque, un geste automatique n'y entre pas.

### Où Arnaud voit et change l'autonomie (D245)

- **Fiche d'action** : niveau (trois choix), état (actif, suspendu et pourquoi, en pause), accords outil par outil. Accorder ouvre un dialogue qui nomme l'outil et ce qu'il fait hors du poste ; second clic « J'accorde » (D242).
- **Écran Qualité** : badge « Auto » ou « Suspendue » sur la ligne de l'action ; « Passer en automatique » sur une candidate au niveau « après 5 ».
- **Trace** : page du run (« Décidé par iZy OS » sur la suite, « Suite automatique » sur le parent) et accueil (gestes automatiques du jour).
- **Pause autonome** : interrupteur visible sur l'accueil et la file « À décider ».
- Routes : `POST /api/autonomy/:actionId` (`{ niveau }`, `{ accorder }` ou `{ retirer }`) et `POST /api/autonomy/pause` (`{ active }`), qui lancent `agenticos autonomie` par le launcher et la porte `LaunchGate`. Lecture : `GET /api/autonomy`.

### Ce qui revient à #44, ce qui attend M9

- **#44** : niveaux, promotion validée, suspension, réponses et autorisations automatiques, accords, verrou des écritures externes, borne de chaîne, pause globale, trace.
- **M9** : plafond de 10 runs automatiques par jour, sonde d'événements Jira et son anti-doublon, écran « Aujourd'hui ». La pause de #44 est l'interrupteur que M9 reprendra.

### Côté fournisseurs (D246)

Aucun changement d'AgentPO : le niveau est un choix d'Arnaud, pas un savoir du fournisseur (ADR-0001). Preuve réelle sur `product-spec` : Arnaud la passe en automatique depuis l'écran Qualité, sans accord Jira ; le run suivant finit `A_REPONDRE` et ses réponses partent seules ; sa suite qui propose une création Jira reste dans « À décider ».

### Écarté

- **Serveur qui observe les runs finis** : rien ne part serveur arrêté (runs planifiés de nuit), et un redémarrage pourrait rejouer un geste.
- **Routine planifiée** : délai et une tâche de plus.
- **Niveau dans le manifeste du fournisseur** : chaque changement passerait par une PR AgentPO, et c'est un choix d'Arnaud (ADR-0001).
- **Niveau dans `config.yaml`** : aucun réglage depuis l'interface.
- **Promotion et rétrogradation automatiques écrites** : la promotion reste un clic d'Arnaud ; la rétrogradation se calcule, sans nouvel écrivain.
- **Marque `qualite` d'un geste automatique** : le worker deviendrait écrivain de `marks.json`, et la série s'auto-entretiendrait.
- **Délai de grâce avant le geste** : le worker vivrait 10 minutes de plus ; la trace, « Arrêter » et la pause suffisent.
- **Autorisation partielle** : une décision par run (ADR-0015).

## Conséquences

- Une action sans entrée dans `autonomie.json` garde consigne, `system-prompt.md`, `meta.json` et arguments identiques à l'octet (`test/fixtures/m5/`) : le worker ne lit le fichier qu'en fin de run et n'écrit `autoFollowUp` que pour une action au niveau `automatique`.
- **Un droit sans clic** : une écriture Jira ou Notion peut partir sans geste d'Arnaud sur le run, après son accord explicite sur la fiche, pour cette action et cet outil. Les règles d'outil passées à `claude` restent les chaînes du registre (ADR-0015). Le risque d'ADR-0006 demeure : l'accord porte sur l'outil, pas sur la cible ; la suite liste les appels faits.
- `autonomie.json`, `marks.json` et `meta.json` sont des fichiers synchronisés, donc modifiables. Un `autonomie.json` réécrit à la main a le poids d'un clic d'Arnaud ; il ne peut accorder qu'un outil proposable du registre. Une marque `qualite` réécrite peut lever une suspension, jamais accorder un outil.
- Un geste automatique ne s'annule pas : « Arrêter » coupe la suite en cours, « Toujours demander » ou la pause coupent les suivants. Une écriture faite reste faite.
- **Coût** : le worker et `continue --auto` (deux fois : préparation, puis garde sous le verrou de la file) lisent tous les `meta.json` de `runs/` (une suite ou un envoi peut venir d'une autre action) et les `marks.json` de l'action, seulement pour une action au niveau `automatique` dont le run finit `A_REPONDRE` ou `A_VALIDER`. Au-delà de 5 000 runs, rien d'automatique : un filtre par date de l'id viendra avant.
- **Registre** : le worker et `continue --auto` sans `--registry` jugent le geste contre le registre de la configuration ; `agenticos autonomie` lancé par le serveur valide un accord contre le registre du serveur. Les deux sont le même fichier en production ; un serveur lancé sur un autre registre voit ses accords validés contre l'un et ses gestes jugés contre l'autre (échec fermé si l'action manque).
- **Le `cwd` d'une action contient `state/` et `runs/`** quand son manifeste est à la racine d'AgenticOS : une action claude de ce manifeste qui aurait `Edit`, `Write` ou `Bash` sans borne pourrait réécrire `autonomie.json` ou des marques. Aucune n'en a aujourd'hui ; le chargeur avertit (champ `allowedTools`) quand le `cwd` ou un `add_dirs` littéral contient `stateDir` ou `runsDir` et qu'une règle `Write`, `Edit`, `MultiEdit`, `NotebookEdit` sans chemin, `Bash` ou `PowerShell` nus est déclarée.
- Le code de sortie d'un run planifié ne change pas (3 pour `A_REPONDRE`, ADR-0009) : la suite automatique est un autre run, avec son propre CR.
- Une suite automatique part avec le modèle et les droits de toute suite (ADR-0022, ADR-0023, ADR-0042).
- Revue de sécurité exigée avant fusion : un droit peut s'accorder sans clic.
