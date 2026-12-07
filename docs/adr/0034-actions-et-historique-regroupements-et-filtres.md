# ADR-0034 — Actions et Historique : regroupements, filtres, description des actions et résumé de run enrichi

Statut : Acceptée · 26 novembre 2026

Issue #79 (M7), décisions D79 à D85, D98 à D101, D106 et D107 du grilling du 26 novembre 2026, sur la critique impeccable du même jour (Actions 26/40, Historique 28/40), complétées par D118 à D122 après les maquettes (section finale). Précise ADR-0001, ADR-0003, ADR-0005, ADR-0012, ADR-0013, ADR-0015, ADR-0016, ADR-0026 et ADR-0029 sans les remplacer. Ne rouvre aucune de ces décisions : cette ADR dit comment les exécuter.

## Contexte

Les deux écrans de parcours du dashboard ratent la tâche « retrouver vite ». Sur Actions, le dernier passage n'est qu'une couleur (date au survol), il n'y a ni recherche ni filtre, et les baies suivent l'ordre du registre par fournisseur : les 14 actions d'AgentPO arrivent en dernier. Une action n'affiche que son libellé : sans avoir travaillé sur le skill, on ne sait pas à quoi elle sert. Sur l'Historique, la liste commence sous le pli (vers 950 px en bureau, 2 433 px à 375 px) derrière la recherche, dix tuiles de statut, les filtres et le relevé ; une ligne ne dit ni le paramètre (ticket, epic) ni le sujet, et deux « Refinement d'un ticket » ne se distinguent que par l'heure. Tout l'historique (jusqu'à 1 000 runs) est rendu d'un coup.

Deux manques viennent du serveur : `RunSummary` ne porte ni sujet ni paramètre, et `/api/actions` n'expose ni les parcours ni de description. Le reste est du web.

Contraintes : coquille neutre (ADR-0001, aucun texte métier dans AgenticOS), fichiers = vérité (ADR-0003), rien de non fiable dans une ligne de commande (ADR-0015), rien en dur (ADR-0026). Pendant l'observation de M5 (jusqu'au 30 novembre), `run`, `continue`, le worker, le runner et les permissions ne changent pas. Aucun identifiant n'est renommé : ni `actionId`, ni `provider`, ni statut, ni route, ni clé d'URL.

## Décision

### 1. Résumé de run : sujet et paramètre principal (D83, D84)

Deux champs s'ajoutent à `RunSummary`, facultatifs dans le type (un ancien serveur ne les envoie pas, le web les lit comme `null`).

**`paramPreview` : paramètre principal, calculé par `runSummary(entry)`** (`src/server/view.ts`), donc présent partout où un résumé sort (Historique, boîte CR, palette, sujets). Fonction pure `paramPreviewOf(meta)` (`src/registry/view.ts`, appelée par `runSummary`), sans lecture de fichier ni du registre courant.

- **Source** : `meta.params` du `meta.json` du run, donnée modifiable et non fiable (ADR-0015). L'ordre de déclaration vient de `meta.action.params` (l'instantané : ce qui a réellement tourné), pas du registre courant.
- **Revalidation** : seuls comptent les noms au motif `PARAM_NAME_PATTERN` de 64 caractères au plus, dont la valeur est une chaîne non vide après nettoyage. `meta.params` qui n'est pas un objet : aucun aperçu. Une valeur non textuelle est ignorée.
- **Paramètres exclus** : le type `questions` (texte composé par le CLI, ADR-0031) et tout nom absent de l'instantané quand l'instantané déclare ses paramètres.
- **Règle du paramètre principal**, sur les paramètres retenus, dans l'ordre de `meta.action.params` :
  1. le premier `required: true` ;
  2. sinon, le premier dont la valeur diffère de son `default` ;
  3. sinon, le premier.
  Instantané sans tableau `params` lisible (ancien `meta.json`, instantané abîmé) : l'ordre des clés de `meta.params` remplace l'ordre de déclaration, et la règle 3 s'applique seule.
- **Nettoyage de la valeur** : chaque caractère de contrôle (C0, DEL, C1) ou séparateur de ligne (` `, ` `) devient une espace, de même que chaque caractère de direction du texte Unicode (U+200E, U+200F, U+202A à U+202E, U+2066 à U+2069), qui pourrait inverser l'affichage voisin ; les espaces se réduisent à une seule ; bords retirés. Un paramètre `text` multi-ligne s'affiche donc sur une ligne.
- **Secrets** : valeur entière remplacée par `••••` si le nom contient `token`, `password`, `passwd`, `pwd`, `secret`, `apikey`, `api_key`, `api-key`, `credential` (sans casse), ou si la valeur est un seul mot de 32 caractères ou plus fait de lettres, chiffres, `_` et `-` et qui mêle lettres et chiffres. Sinon, `maskSecrets(valeur, 80)` (`src/runs/secrets.ts`) masque les formes reconnaissables (identifiants dans une URL, `Bearer`, `clé=valeur`).
- **Longueur** : 80 caractères au plus, comptés en points de code (jamais une moitié de paire de substitution), coupure suivie de `…` et `truncated: true`.
- **Compte** : `others` = nombre d'autres paramètres retenus (le web écrit « +2 »).
- **Présentation** (règle du web, aucun champ de plus dans le contrat) : `paramText(preview)` (`web/src/historyRow.ts`) écrit `value` entre « » quand elle contient une espace, telle quelle sinon : une clé de ticket reste nue, un texte libre est cité. « +n » suit si `others > 0`.
- **Entrée héritée** (`legacySummary`) : `paramPreview: null`. Retiré le 30 novembre 2026 (ADR-0043).
- **Usage** : affiché en texte brut (nœud texte React, ni Markdown, ni HTML, ni lien), jamais renvoyé au serveur, jamais dans une ligne de commande, jamais utilisé pour Rejouer (Rejouer relit `meta.params` comme aujourd'hui, ADR-0012).

**`subjectId` et `subjectInferred` : rattachement au sujet, ajoutés par la route `GET /api/runs`** sur les items rendus, avec l'instantané de l'index des sujets. La règle est celle d'ADR-0029, par `attachmentOf(meta, snapshot)` (`src/server/subjects.ts`), dans la fonction pure `subjectFieldsOf(meta, snapshot)` de `src/registry/view.ts` que la route appelle : `explicite` → `subjectId` = l'id, `subjectInferred: false` ; `deduit` (clé Jira d'un paramètre) → l'id, `subjectInferred: true` ; `ambigu` ou aucun → `null`, `false`. Un `subjectId` explicite d'un sujet supprimé ou illisible reste l'id (le web affiche l'id brut). `meta.subjectId` est déjà revalidé au motif `SUBJECT_ID_PATTERN` par la lecture du `meta.json` ; un `meta.json` antérieur à ADR-0029 n'en a pas et ne compte que par déduction. Entrée héritée, ou index des sujets absent : `null`. `runSummary` reste pure ; les autres routes qui servent des résumés ne posent pas ces deux champs.

**`RunsResponse.subjects`** : la route ajoute la liste des sujets lisibles de l'instantané, `{ id, title, status }`, actifs d'abord puis par titre (`localeCompare` fr) ; `[]` sans index, par la fonction pure `subjectRefsOf(snapshot)` de `src/registry/view.ts`. Elle nourrit le filtre Sujet et le titre affiché sur la ligne, sans second appel à `/api/subjects` (qui calcule une frise par sujet).

**Recherche** : `search.ts` compare aussi la `value` de `paramPreview` (normalisée comme le libellé), pour qu'un run en cours ou sans CR se retrouve par son ticket. Le reste de la recherche plein texte ne change pas.

### 2. Manifeste : champ `description` (D106, D107)

- **Schéma** : `ActionBase` gagne `description?: string`, clé de manifeste `description` (ajoutée aux clés connues du chargeur, sinon « champ inconnu, ignoré »). Constante `MAX_DESCRIPTION_LENGTH = 240` dans `src/registry/schema.ts`.
- **Validation au chargement** : scalaire texte (un nombre, une liste ou un objet sont refusés), bords retirés, non vide, 240 caractères au plus (points de code), sans caractère de contrôle ni saut de ligne (`CONTROL_OR_SEPARATOR`). « Une phrase, deux au plus » est une consigne de rédaction, pas un contrôle.
- **Diagnostic non bloquant** : une description invalide ne fait pas tomber l'action. Le chargeur pousse une entrée dans `registry.errors` (`field: 'description'`, fichier et ligne, par exemple « 312 caractères, 240 au plus » ou « texte sur une ligne attendu ») comme il le fait pour les erreurs de parcours, et charge l'action sans description. L'erreur sort donc dans `/api/health` (`registryErrors`), sur l'écran Actions (`RegistryIssues`) et dans la vérification du registre du CLI. Un manifeste d'AgentPO correct donne un registre sans erreur.
- **Instantané** : la description voyage dans `meta.action` comme `schedule` ou `url`, sans lecteur. Aucun code de `run`, du worker ou du runner ne la lit ; elle n'entre ni dans une consigne, ni dans un argument, ni dans un préambule.
- **API** : `ActionSummary` (liste blanche de `actionSummary`) gagne `description: string | null`.
- **Affichage**, toujours en texte brut, jamais interprété (ni Markdown, ni HTML, ni lien) :
  - ligne de l'écran Actions : sous le libellé, deux lignes au plus (`line-clamp`), texte entier dans `title` ;
  - page de l'action (`/actions/:id`) : en tête, en entier ;
  - palette `Ctrl+K`, groupe « Lancer » : en seconde ligne à la place de « fournisseur · id » quand elle existe (une ligne, coupée par CSS) ; sans description, la seconde ligne actuelle reste ;
  - recherche de l'écran Actions et du groupe « Lancer » : la description entre dans le texte cherché.
- **Sans description**, la ligne n'affiche rien de plus.
- **Précisé par ADR-0040** (#120) : le texte entier de la description n'est plus dans `title` sur la ligne de l'écran Actions ; l'infobulle d'action (Départ, Déroulé, Arrivée) le remplace, complétée par le champ de manifeste `details`.
- **Les textes vivent chez le fournisseur** (ADR-0001) : AgenticOS ne livre aucune description. La proposition d'une phrase par action d'AgentPO est livrée dans `docs/sessions/` du dépôt AgenticOS (`2026-11-26-descriptions-actions-agentpo.md`) comme document à remettre à Arnaud : il la relit et l'applique lui-même dans le manifeste d'AgentPO, que ce lot ne modifie pas. Aucun code ne lit ce fichier.

### 3. Actions regroupées par étape de parcours (D79, D98, D99, D85)

- **Appartenance action → étapes** : les parcours résolus du registre (`resolveJourneys`, ADR-0029), exposés par `GET /api/actions` dans un champ `journeys`, construit par la fonction pure `journeysView` de `src/registry/view.ts` : pour chaque parcours, id, libellé, fournisseur et étapes dans l'ordre, chaque étape avec son id, son libellé et son action résolue (`actionId`, `null` pour un jalon). Rien d'autre : ni modèles de `params`, ni `after`. (Précisé par ADR-0040, #120 : les étapes portent aussi `after`, pour l'infobulle d'action.) Ordre des parcours : celui de `registry.journeys`.
- **Calcul côté web**, fonction pure `actionBlocks(input)` dans `web/src/actionsModel.ts`, testable sans DOM. `groupByJourney` (`subjectModel.ts`) regroupe des sujets, pas des actions : il n'est ni réutilisé ni modifié.
- **Actions prises en compte** : les actions lançables (`isLaunchable`) qui passent les filtres de l'écran. Les déclencheurs cloud et les actions `questionsOnly` restent hors liste avec leur note de pied, comme aujourd'hui. Une étape jalon, ou dont l'action n'est pas lançable, ne donne pas d'entrée mais un point de la route du bloc, en filigrane (D118, `route` plus bas) ; un parcours sans entrée ne donne pas de bloc.
- **Ordre des blocs** :
  1. **« À regarder »**, s'il y a au moins un défaut récent : les actions concernées, défaut le plus récent d'abord. Elles restent aussi à leur place habituelle (positions stables). Le bloc est repliable et son état mémorisé (D122, clé `agenticos:actions:regarder:v1`, ouvert par défaut). Il est absent tant qu'un filtre est posé (`filtering`).
  2. **« Planifiées »** : les actions dont `planned` n'est pas nul (une tâche du Planificateur porte leur id, ADR-0018), triées par `nextRunAt` croissant, sans date en dernier, puis par libellé. Le bloc se rend **en cartes** (D118), la plus proche à gauche et mise en avant : compte à rebours en tête, date du prochain passage, libellé, statut et dernier passage écrit. Les autres blocs se rendent en lignes.
  3. **Un bloc par parcours**, dans l'ordre du registre ; dans le bloc, une entrée par étape à action lançable, dans l'ordre des étapes, titrée par le libellé de l'étape.
  4. **« À la demande »** : les actions lançables qui ne sont ni planifiées ni portées par une étape, dans l'ordre du registre.
- **Plusieurs étapes (D98)** : une action portée par plusieurs étapes (d'un ou de plusieurs parcours) apparaît sous chacune, avec une puce « aussi dans … » qui nomme les autres étapes (« Refinement, parcours Évolution »). Une action planifiée et portée par une étape apparaît dans les deux blocs, sans puce pour le bloc « Planifiées ».
- **Défaut récent** : le dernier résultat (`lastResultOf`) est `PANNE`, `ECHEC`, `TIMEOUT`, `ARRETE` ou `INCONNU` et date de moins de 14 jours ; ou `planned.missed` date de moins de 14 jours. Un résultat plus récent qui n'est pas un défaut efface le défaut. `A_VALIDER`, `A_REPONDRE` et `PARTIEL` ne sont pas des défauts : la boîte CR les porte.
- **Fournisseur** en puce sur la ligne. La ligne écrit la date du dernier résultat (« Échec · il y a 3 j ») au lieu de la confier au survol.
- **Filtres de l'écran (D85)** : champ « Filtrer les actions » (libellé, id, fournisseur, libellé du fournisseur, description ; chaque mot, sans accents ni casse, comme la palette), raccourci `/` hors champ de saisie ; puces fournisseur ; puce « Planifiées ». État dans l'URL de `/actions` et `/actions/:id` : `q`, `provider`, `planned=1` ; les liens vers une action gardent la query string. L'écran ne possède que ces trois clés : il écrit l'URL par fusion (`mergeActionSearch`, `nextActionUrlSearch`), qui retire `q`, `provider` et `planned`, pose ceux des filtres et conserve toute autre clé (`?sujet=<id>` de « Lancer l'étape », `?from=<runId>` de « Ouvrir le formulaire », lues par le formulaire de lancement) ; elle n'écrit que si les filtres lus de l'URL diffèrent de ceux de l'écran. Inversement, l'écran relit ses filtres quand l'URL change hors de ses écritures (lien interne, précédent/suivant : `actionFiltersFromUrl`), comme l'Historique. Les blocs vides disparaissent ; aucun résultat donne une phrase et « Réinitialiser ».
- **Carte des passages** repliée en bandeau d'une ligne (D81), sous la barre de filtres et avant la liste (D120), ouverte au clic ; voir 4.
- **Panneau Lancement** : sans action choisie, `/actions` montre le panneau Lancement réduit à droite (colonne étroite, invite à choisir une action) ; avec une action choisie, il prend sa largeur actuelle (D122).
- **Parcours en lignes denses** (D118) : statut (glyphe et mot), libellé, description sous le libellé (D121), puce fournisseur, dernier passage écrit, prochain passage avec compte à rebours, route verticale entre les étapes, étapes sans action lançable en filigrane sur la route (« étape marquée sur le sujet, sans action » ; « se lance depuis un CR » pour une action non lançable). Les jalons n'apparaissent pas tant qu'un filtre est posé.

### 4. Historique (D80 à D84, D100, D101)

- **Groupes de statut (D82, D101)**, partition des 10 statuts d'ADR-0005, fonction pure `statusGroupOf(run)` :

  | Groupe (`group`) | Libellé | Runs |
  |---|---|---|
  | `a-traiter` | À traiter | `A_VALIDER` sans décision (`decision` nul ou absent), tout `A_REPONDRE` |
  | `pannes` | Pannes | `PANNE`, `ECHEC`, `TIMEOUT`, `ARRETE`, `INCONNU` |
  | `partiel` | Partiel | `PARTIEL` |
  | `ok` | OK | `OK`, `A_VALIDER` décidé (refusé ou autorisé) |
  | `en-cours` | En cours | `EN_COURS` (file comprise) |

  Les CR non lus et les partiels n'entrent pas dans « À traiter » (D101) ; « Non lus » garde son filtre. Un `A_REPONDRE` classé reste dans « À traiter », comme il reste `a-reprendre` dans la frise (ADR-0032). Une entrée héritée `A_VALIDER` (sans décision possible) est « À traiter ».
- **Une rangée de 5 tuiles**, dans l'ordre du tableau, chacune avec son compte ; un menu « Détail » garde le filtre par statut (`status`). Sélection multiple dans les deux. **Règle de filtre** : sans `group` ni `status`, tout passe ; sinon un run passe si son groupe est sélectionné **ou** si son statut l'est (union). À 375 px, les tuiles deviennent des puces qui défilent, sans troncature de libellé.
- **Barre d'outils (D119)** : une ligne (recherche, période, sujet, non lus, « Plus de filtres »), puis les cinq tuiles. Fournisseur et Action passent sous « Plus de filtres », dont le badge compte les filtres actifs qui y sont rangés (`provider`, `action`). Les clés d'URL ne changent pas.
- **Compteurs (D100)** : `groupCounts` compte sur tout le filtre courant, statut et groupe ignorés, fenêtre de 14 jours ignorée.
- **Fenêtre de 14 jours (D100)** : sans période posée (`period`, `from`, `to` absents) et sans recherche (`q` vide), la liste montre les runs depuis minuit local d'il y a 13 jours. « Afficher 14 jours de plus » recule la borne de 14 jours et dit combien de runs plus anciens restent ; il disparaît quand il n'en reste plus. Avec une période ou une recherche, tout ce qui passe le filtre s'affiche. Le recul de « jours de plus » vit en mémoire, revient à 14 jours à chaque changement de filtre, et n'entre pas dans l'URL. « Tout » (période) lève la fenêtre pour de bon : tous les jours restent affichés à travers les changements de filtre suivants, jusqu'à « Réinitialiser les filtres », une autre période ou la prochaine ouverture de `/historique` par un lien (`lifted` dans `HistoryView`, remis à zéro par l'URL → état). En vue par action, la fenêtre ne s'applique pas : ni fenêtre, ni bouton « jours de plus ». `HISTORY_LIMIT` (1 000) et la lecture `/api/runs` ne changent pas.
- **Bascule « par jour / par action » (D80)**, persistée. Par jour : l'affichage actuel (`byDay(groupRuns(...))`). Par action : fonction pure `groupByAction(runs)` sur tout ce qui passe le filtre, sans la fenêtre de 14 jours (D122) : un groupe par `actionId`, groupes triés par run le plus récent ; en tête de groupe « n runs, dernier <statut> il y a <durée> », où `n` compte tous les runs du groupe et « dernier » est le run fini le plus récent hors suites (même règle qu'`activityByAction`) ; dans le groupe, les runs passent par `groupRuns` (suites sous leur racine, ADR-0012).
- **Relevé et carte des passages repliés (D81)** : bandeau d'une ligne (Historique : « Relevé · n runs sur 30 jours, x pannes » ; Actions : « Carte des passages · n planifiées, prochain passage dans … »), bouton qui ouvre ; Ils se placent sous la barre de filtres et avant la liste (D120) ; ouverts, ils sont tels qu'aujourd'hui (colonnes du relevé = filtre de période) et poussent la liste.
- **Préférences d'affichage en `localStorage`** (ADR-0016) dans un module `web/src/viewPrefs.ts`, distinct de `prefs.ts` (que #82 touche) :

  | Clé | Valeurs | Défaut |
  |---|---|---|
  | `agenticos:historique:vue:v1` | `"jour"`, `"action"` | `"jour"` |
  | `agenticos:historique:releve:v1` | `"ouvert"`, `"replie"` | `"replie"` |
  | `agenticos:actions:carte:v1` | `"ouvert"`, `"replie"` | `"replie"` |
  | `agenticos:actions:regarder:v1` | `"ouvert"`, `"replie"` | `"ouvert"` |

  Valeur brute (pas de JSON). Lecture et écriture sous `try/catch` : stockage absent, qui lève, ou valeur hors liste donnent le défaut ; une écriture qui échoue garde la valeur en mémoire pour la session. Aucun filtre n'y vit : l'Historique s'ouvre non filtré, sauf URL.
- **Filtre Sujet visible en permanence (D84)** dans la barre : liste avec saisie des sujets de `RunsResponse.subjects` (actifs, puis clos sous un séparateur), plus « Tous les sujets ». Un run passe si son `subjectId` vaut le sujet choisi (explicite ou déduit). Une URL qui nomme un sujet absent de la liste garde le filtre et affiche l'id brut.
- **Ligne (D83)** : libellé de l'action, puis le paramètre principal (`value` écrite par `paramText`, entre « » si elle contient une espace, « +n » si `others > 0`, nom du paramètre dans `title` et en texte masqué), puis le sujet en puce (titre, sinon id ; « déduit » en texte masqué et en `title` si `subjectInferred`), lien vers la page du sujet. Colonne coût retirée et mot « lu » retiré : les deux restent dans la fiche du run. Un run non lu garde sa marque (point et texte masqué « non lu ») ; un run lu n'affiche rien.

### 5. URL et palette (D85)

- **Clés conservées, sens inchangé** : `q`, `action`, `provider`, `status`, `period`, `from`, `to`, `unread`. Liens existants, boîte CR et palette continuent de marcher.
- **Clés ajoutées à `/historique`** : `subject` (id au motif `SUBJECT_ID_PATTERN`, sinon ignorée) et `group` (liste séparée par des virgules de `a-traiter`, `pannes`, `partiel`, `ok`, `en-cours` ; valeur inconnue ignorée ; ordre canonique du tableau). Noms anglais, comme les clés existantes : `groupe` et `statut` sont écartés pour ne pas mêler deux langues dans une même URL. `toSearch` les écrit après `unread`, `isActive` et « Réinitialiser » les couvrent.
- **Clés de `/actions`** : `q`, `provider`, `planned=1`, par `parseActionFilters` et `toActionSearch`.
- **Palette** : un groupe « Historique » de raccourcis qui ouvrent `/historique` déjà filtré, construits par la même `toSearch` : « À traiter » (`group=a-traiter`), « Pannes des 7 derniers jours » (`group=pannes` et `periodPatch('7d')` calculé à l'ouverture de la palette), « CR non lus » (`unread=1`), « En cours » (`group=en-cours`). Fonction pure `historyShortcuts(now)` dans `web/src/palette.ts`. Le filtre du groupe « Lancer » (`matchActions`) quitte `CommandPalette.tsx` pour `palette.ts`, exporté, et cherche aussi la description.

### 6. Ce qui ne bouge pas

- `run`, `continue`, le worker, le runner, les permissions, la file, `POST /api/runs`, Rejouer et Continuer. Un run garde sa consigne, son `system-prompt.md` et son `report.md` ; seul l'instantané `meta.action` d'une action décrite porte une clé de plus, que rien ne lit.
- Routes (`/actions`, `/actions/:id`, `/historique`, `runPath`, `actionPath`, `historyPath`), identifiants, statuts d'ADR-0005, `screenTitleRef`.
- `groupRuns`, `preflight`, `preflightReady`, `isLaunchable`, `lastResultOf`, `activityByAction`, `ActionsScreen` et son `renderOrder`, `NextPassage`, `useMinuteClock`, `releveColumns`, `periodOf`, `periodPatch` : signatures et comportements inchangés. `matchesFilters` et `statusCounts` gardent leur signature ; `ignoreStatus: true` ignore désormais statut et groupe.
- Le serveur n'écrit rien de nouveau ; il n'écrit toujours rien dans `sujets/`.
- La carte des passages et le relevé (signatures de DESIGN.md) sont repliés, pas supprimés ; DESIGN.md et le guide utilisateur sont mis à jour dans le même commit.

### 7. Tests attendus

- `test/registry.test.ts` : description valide chargée ; 241 caractères, saut de ligne, nombre, liste, chaîne vide → erreur `field: 'description'` avec ligne, action chargée sans description ; description absente → `undefined`.
- `test/registry-server.test.ts` : `/api/actions` expose `description` (ou `null`) et `journeys` (ordre, `actionId` nul pour un jalon) ; une description invalide apparaît dans `registryErrors` de `/api/actions` et de `/api/health`.
- `test/runs.test.ts` (ou nouveau `test/run-summary.test.ts`) pour `paramPreviewOf` : premier `required` ; à défaut, premier différent du défaut ; `questions` ignoré ; texte multi-ligne aplati ; caractères de direction (U+202E, U+2066, U+200F) remplacés par une espace ; coupure à 80 points de code avec un emoji à la frontière ; nom sensible masqué ; jeton long masqué ; identifiant dans une URL masqué ; valeur non textuelle ignorée ; nom hors motif ignoré ; `meta.action.params` absent (ordre des clés) ; `meta.params` absent → `null` ; entrée héritée → `null` ; `others` juste.
- `test/server.test.ts` : `/api/runs` pose `subjectId` explicite, déduit (`subjectInferred: true`), `null` pour ambigu et sans sujet ; `subjects` trié, `[]` sans index des sujets ; les champs existants sont inchangés.
- `test/search.test.ts` : `q` trouve un run en cours par la valeur de son paramètre principal.
- `test/history-filters.test.ts` : `statusGroupOf` sur les 10 statuts, `A_VALIDER` décidé et non décidé, `A_REPONDRE` classé ; aller-retour `parseFilters`/`toSearch` avec `subject` et `group` ; anciennes URL (8 clés) lues à l'identique ; valeurs inconnues ignorées ; union `group`/`status` ; filtre Sujet ; `groupCounts` qui ignore groupe, statut et fenêtre ; `windowStart` et `inWindow` (bascule d'heure comprise) ; fenêtre ignorée avec période ou recherche ; `groupByAction` (ordre, compte, dernier hors suites, runs hors fenêtre compris).
- `test/actions-model.test.ts` : `actionBlocks` (ordre des blocs, « À regarder » absent sans défaut, défaut de plus de 14 jours ignoré et de 13 jours retenu, défaut effacé par un OK plus récent, passage manqué, tri des planifiées, action dans deux étapes avec `alsoIn`, planifiée et dans un parcours, jalon et `questionsOnly` exclus des entrées mais présents dans `route`, jalons et « À regarder » absents quand `filtering`, bloc vide omis) ; `lastPassageText` ; `passMapSummary` ; `matchesActionFilters` sur la description et le libellé du fournisseur ; aller-retour `parseActionFilters`/`toActionSearch` ; fusion d'URL (`?sujet=` et `?from=` survivent au montage et à un changement de filtre, filtre vidé, rien d'écrit quand l'URL est déjà juste, URL → filtres).
- Nouveau `test/palette.test.ts` : `historyShortcuts` produit des query strings que `parseFilters` relit ; `matchActions` trouve par la description.
- Nouveau `test/view-prefs.test.ts` : défauts des quatre clés, valeur hors liste, stockage qui lève à la lecture et à l'écriture.
- Nouveau `test/history-row.test.ts` : `paramText` (guillemets si espace, ticket nu, `others`), `subjectChip` (explicite, déduit, id brut), `releveSummary`.
- Les tests existants de `filters.ts`, `actionsModel.ts`, `/api/runs`, `/api/actions` et des sujets passent sans modification de leurs attentes, hors ajout des nouveaux champs.

### 8. Ordre de fusion avec #82 et #40 (D96)

#82 (iZy de saison : `prefs.ts`, menu d'iZy, palette) fusionne d'abord, puis #40 (vue par sujet : `api.ts`, `app.ts`, `CommandPalette.tsx`), puis #79. La branche de #79 se remet à jour de `main` après chaque fusion et avant sa revue finale. Pour réduire les conflits : préférences d'affichage dans `viewPrefs.ts` (pas dans `prefs.ts`), types nouveaux en fin de section dans `api.ts`, logique de palette dans `palette.ts` ; dans `CommandPalette.tsx`, seulement l'appel de `matchActions` déplacé, la seconde ligne de « Lancer » et le groupe « Historique ». Si #40 ajoute un résumé de sujet aux runs, `subjectId` de cette ADR s'aligne sur sa règle (ADR-0029) et ne crée pas de second calcul. La prop `hideSubject` de `HistoryRow` est posée dans le lot C1, après la fusion de #40 ; la page d'un sujet passe par `RunLine` (`SubjectTimeline.tsx`) et non par `HistoryRow`, donc la prop n'a aucun appelant aujourd'hui (réservée à une liste de runs d'un sujet qui reprendrait la ligne de l'Historique).

## Contrat d'implémentation

Les lots serveur et web partent en parallèle sur ces types. Côté web, ils se recopient dans `web/src/api.ts` (le front n'importe rien de `src/`, précisé par ADR-0060).

```ts
// ---- src/registry/schema.ts
export const MAX_DESCRIPTION_LENGTH = 240;
interface ActionBase {
  // … champs existants
  /** Texte brut d'une à deux phrases, 240 caractères au plus, sur une ligne : affiché, jamais interprété ni passé à claude. */
  description?: string;
}
/** Ce qui interdit une description, ou null. */
export function descriptionProblem(value: unknown): string | null;

// ---- src/server/view.ts (et recopie web)
export interface RunParamPreview {
  /** Nom du paramètre (PARAM_NAME_PATTERN, 64 au plus). */
  name: string;
  /** Valeur nettoyée, masquée, 80 points de code au plus (« … » compris si coupée). */
  value: string;
  truncated: boolean;
  /** Autres paramètres retenus, non affichés. */
  others: number;
}
export interface RunSummary {
  // … champs existants
  /** Paramètre principal (§1) ; null sans paramètre retenu et pour une entrée héritée. Absent d'un ancien serveur. */
  paramPreview?: RunParamPreview | null;
  /** Sujet rattaché (explicite ou déduit, ADR-0029) ; null sinon. Posé par GET /api/runs seulement. */
  subjectId?: string | null;
  /** true si le rattachement est déduit d'une clé Jira. Posé avec subjectId. */
  subjectInferred?: boolean;
}
// paramPreviewOf : voir src/registry/view.ts ci-dessous

export interface ActionSummary {
  // … champs existants
  description: string | null;          // web : description?: string | null
}

export interface ActionsJourneyStep { id: string; label: string; actionId: string | null }
export interface ActionsJourney { id: string; label: string; provider: string; steps: ActionsJourneyStep[] }

// GET /api/actions : réponse actuelle + journeys
//   { items, registryErrors, registryErrorsTruncated, undeclared, driftIncomplete, scheduler, journeys: ActionsJourney[] }

export interface RunsSubjectRef { id: string; title: string; status: 'actif' | 'clos' }
// GET /api/runs : réponse actuelle + subjects
//   { items, total, overall, indexed, actions, subjects: RunsSubjectRef[] }

// ---- src/registry/view.ts : fonctions pures (ni app.ts, ni server/view.ts ; testées dans test/run-summary.test.ts)
export function paramPreviewOf(meta: Pick<RunMeta, 'params' | 'action'>): RunParamPreview | null;   // appelée par runSummary
export function journeysView(journeys: readonly Journey[]): ActionsJourney[];                       // actionId nul pour un jalon, ordre du registre
export function subjectFieldsOf(meta: Pick<RunMeta, 'params' | 'subjectId'>, snapshot: SubjectSnapshot | null): { subjectId: string | null; subjectInferred: boolean };
export function subjectRefsOf(snapshot: SubjectSnapshot | null): RunsSubjectRef[];                  // actifs puis titre localeCompare('fr') ; [] sans index
// src/server/app.ts (route /api/runs) ne fait qu'appeler subjectFieldsOf et subjectRefsOf ; /api/actions appelle journeysView.

// ---- web/src/filters.ts
export type StatusGroup = 'a-traiter' | 'pannes' | 'partiel' | 'ok' | 'en-cours';
export const STATUS_GROUPS: readonly { key: StatusGroup; label: string }[];   // ordre du tableau §4
export const FAILURE_STATUSES: readonly RunStatus[];                          // PANNE, ECHEC, TIMEOUT, ARRETE, INCONNU
export function statusGroupOf(run: Pick<RunSummary, 'status' | 'decision'>): StatusGroup;
export interface FilterState {
  // … champs existants (q, action, provider, status, from, to, last24h, unread)
  /** Sujet (`subject=`), ou chaîne vide. */
  subject: string;
  /** Groupes de statut (`group=`), dans l'ordre de STATUS_GROUPS. */
  groups: StatusGroup[];
}
// EMPTY_FILTERS gagne subject: '' et groups: [] ; parseFilters, toSearch, isActive, matchesFilters, statusCounts : signatures inchangées.
export function groupCounts(runs: readonly RunSummary[], filters: FilterState, options: MatchOptions): Map<StatusGroup, number>;
export const HISTORY_WINDOW_DAYS = 14;
/** Minuit local du premier jour montré : aujourd'hui − 13 jours − 14 × extra. */
export function windowStart(now: number, extra: number): number;
/** La fenêtre s'applique : ni période, ni dates, ni recherche. */
export function windowApplies(filters: FilterState): boolean;
export function inWindow(run: RunSummary, start: number): boolean;
export interface ActionRunGroup {
  actionId: string;
  label: string;
  provider: string;
  /** Tous les runs du groupe, du plus récent au plus ancien. */
  runs: RunSummary[];
  /** Run fini le plus récent hors suites ; null s'il n'y en a pas. */
  last: { id: string; status: RunStatus; at: string } | null;
}
export function groupByAction(runs: readonly RunSummary[]): ActionRunGroup[];

// ---- web/src/actionsModel.ts
export const RECENT_DEFECT_MS = 14 * 86_400_000;
export interface Defect { at: string; reason: 'echec' | 'passage-manque'; runId: string | null }
export function recentDefect(action: ActionSummary, activity: ActionActivity, now: number): Defect | null;
export interface ActionFilters { q: string; provider: string; planned: boolean }
export const EMPTY_ACTION_FILTERS: ActionFilters;
export function parseActionFilters(search: string): ActionFilters;
export function toActionSearch(filters: ActionFilters): string;
export function matchesActionFilters(action: ActionSummary, filters: ActionFilters): boolean;
export type ActionBlockKind = 'a-regarder' | 'planifiees' | 'parcours' | 'a-la-demande';
export interface ActionBlockEntry {
  action: ActionSummary;
  /** Étape qui porte l'action dans ce bloc (bloc parcours seulement). */
  step: { id: string; label: string } | null;
  /** Autres étapes qui portent l'action (D98), libellé « Étape, parcours X ». */
  alsoIn: string[];
  /** Bloc « À regarder » seulement. */
  defect: Defect | null;
}
/** Point de la route d'un bloc parcours, dans l'ordre des étapes (D118). */
export interface ActionRouteStop {
  step: { id: string; label: string };
  /** `action` : au moins une entrée lançable ; `jalon` : étape sans action (ou dont l'action a quitté le registre) ; `hors-lancement` : action non lançable depuis cet écran (`questionsOnly`, déclencheur cloud). Les deux derniers se rendent en filigrane. */
  kind: 'action' | 'jalon' | 'hors-lancement';
  entries: ActionBlockEntry[];   // vide pour `jalon` et `hors-lancement`
}
export interface ActionBlock {
  /** `a-regarder`, `planifiees`, `parcours:<id>`, `a-la-demande`. */
  key: string;
  kind: ActionBlockKind;
  label: string;
  /** Bloc `planifiees` : se rend en cartes ; les entrées sont inchangées. */
  entries: ActionBlockEntry[];
  /** Bloc parcours seulement : toutes les étapes dans l'ordre, jalons compris ; `[]` quand `filtering`. `entries` reste la liste à plat des entrées lançables. */
  route?: ActionRouteStop[];
}
export interface ActionBlocksInput {
  /** Actions déjà filtrées ; les non lançables sont écartées par la fonction. */
  actions: readonly ActionSummary[];
  journeys: readonly ActionsJourney[];
  activity: Map<string, ActionActivity>;
  now: number;
  /** `q`, `provider` ou `planned` posé : ni bloc « À regarder », ni jalons dans `route`. */
  filtering: boolean;
}
/** « Échec · il y a 3 j », « Jamais lancée » : le dernier résultat, écrit. */
export function lastPassageText(result: LastResult | null, now: number): string;
/** « Carte des passages · n planifiées, prochain passage dans … » (bandeau replié). */
export function passMapSummary(actions: readonly ActionView[], now: number): string;
export function actionBlocks(input: ActionBlocksInput): ActionBlock[];   // blocs vides omis

// ---- web/src/palette.ts
export interface HistoryShortcut { id: string; label: string; meta: string; keywords: string; search: string }
export function historyShortcuts(now: Date): HistoryShortcut[];           // search = toSearch(...), sans « ? »
export function matchActions(actions: readonly ActionSummary[], query: string): ActionSummary[];

// ---- web/src/viewPrefs.ts
export type ViewPrefKey = 'agenticos:historique:vue:v1' | 'agenticos:historique:releve:v1' | 'agenticos:actions:carte:v1' | 'agenticos:actions:regarder:v1';
export function readViewPref<T extends string>(key: ViewPrefKey, allowed: readonly T[], fallback: T, storage?: StorageLike | null): T;
export function writeViewPref(key: ViewPrefKey, value: string, storage?: StorageLike | null): void;
export function useViewPref<T extends string>(key: ViewPrefKey, allowed: readonly T[], fallback: T): [T, (value: T) => void];

// ---- web/src/historyRow.ts (pur)
/** `value` entre « » si elle contient une espace, telle quelle sinon ; `more` = « +n » si others > 0. */
export function paramText(preview: RunParamPreview): { text: string; more: string | null };
/** Titre du sujet, sinon id brut ; null sans sujet. */
export function subjectChip(run: RunView, subjects: readonly RunsSubjectRef[]): { id: string; label: string; inferred: boolean } | null;
/** « Relevé · n runs sur 30 jours, x pannes ». */
export function releveSummary(runs: readonly RunView[], now: number): string;

// ---- web/src/components/HistoryRow.tsx : prop `hideSubject?: boolean` (défaut false), posée au lot C1 ; aucun appelant aujourd'hui (SubjectView passe par `RunLine`)
```

## Conséquences

- Non-régression de M5 : rien ne change dans l'exécution des runs, ni dans les tâches planifiées. Les nouveaux champs sont des lectures de fichiers déjà présents ; le serveur n'écrit rien de plus.
- Un ancien `meta.json` s'affiche : sans `action.params`, l'ordre des clés décide ; sans `subjectId`, seule la déduction rattache ; sans `params`, la ligne n'a pas de paramètre.
- Une donnée non fiable de plus s'affiche (la valeur d'un paramètre). Elle est bornée, nettoyée, masquée et servie en texte ; le masquage est une heuristique : un secret sans forme reconnaissable, passé en paramètre, s'afficherait comme il s'affiche déjà dans la fiche du run et dans le CR.
- AgentPO doit ajouter ses descriptions dans son manifeste ; tant qu'il ne l'a pas fait, l'écran est celui d'aujourd'hui plus les regroupements. Une description trop longue se voit dans `/api/health` sans faire tomber l'action.
- Une action dont l'étape change de parcours change de bloc au rechargement du registre (ADR-0013) ; une action planifiée change de rang avec son prochain passage. « À regarder » duplique au lieu de déplacer pour garder les positions stables.
- La fenêtre de 14 jours allège le rendu courant ; une recherche ou une période posée affichent encore jusqu'à 1 000 runs d'un coup. La virtualisation n'est pas décidée ici.
- Limites acceptées : la règle du paramètre principal peut choisir un paramètre peu parlant pour une action à plusieurs paramètres facultatifs ; le fournisseur la corrige en déclarant `required` ou en ordonnant ses paramètres. Un run rattaché de façon ambiguë n'a pas de sujet dans l'Historique, comme dans la frise.

## Compléments du 26 novembre 2026 (après maquettes)

Décisions D118 à D122 de l'issue #79, prises après les maquettes, et décisions du chef sur le plan d'implémentation. Le corps de l'ADR est aligné : rien ci-dessous ne le contredit.

| Réf. | Décision | Effet sur le contrat d'implémentation |
|---|---|---|
| D118 | Actions, variante A avec les routines planifiées en cartes comme `actions-b.html` : parcours en lignes denses (statut, nom, description, fournisseur, dernier passage écrit, prochain passage avec compte à rebours, route verticale entre les étapes, jalons en filigrane) ; routines en cartes, compte à rebours en tête. | Le bloc `planifiees` de `actionBlocks` garde ses entrées et son tri ; son rendu passe de lignes à cartes (compte à rebours, date, libellé, statut et dernier passage ; pas de description sur la carte, la ligne du parcours ou de « À la demande » la porte). `ActionBlock.route` (bloc parcours) porte les étapes dans l'ordre, jalons et actions non lançables compris, pour la route et le filigrane ; `entries` reste la liste à plat des entrées lançables. `lastPassageText` et `passMapSummary` (purs, `actionsModel.ts`) écrivent le dernier passage et le bandeau de la carte. |
| D119 | Historique, barre B : une ligne d'outils (recherche, période, sujet, non lus) et cinq tuiles ; fournisseur et action sous « Plus de filtres », avec un badge du nombre de filtres actifs. | Web seulement, clés d'URL inchangées. Le badge compte `provider` et `action` (pas `unread`, qui reste sur la ligne). Composants `HistoryMoreFilters`, `HistoryTiles`, `SubjectFilter`. |
| D120 | Carte des passages et relevé : bandeaux d'une ligne repliés, sous la barre de filtres, avant la liste. | `FoldBand` commun (bouton `aria-expanded`, corps rendu ouvert seulement). §4 corrigé (« la liste vient avant eux » est retiré). |
| D121 | Description sous chaque libellé (deux lignes au plus), pas seulement sur l'action choisie. | Déjà le comportement de §2 (`line-clamp`, texte entier dans `title`). |
| D122 | Défauts retenus sans question, à contester dans la PR : `A_VALIDER` décidé dans « OK » ; `A_REPONDRE` classé dans « À traiter » ; description invalide = erreur visible non bloquante ; panneau Lancement réduit à droite sans action choisie ; « À regarder » repliable et mémorisé, fenêtre de défaut récent de **14 jours** ; vue par action sur tout le filtre ; paramètre texte long entre guillemets et tronqué ; segments à 44 px au tactile seulement. | `RECENT_DEFECT_MS = 14 * 86_400_000`, passage manqué compris. Quatrième clé `agenticos:actions:regarder:v1` (`"ouvert"` ou `"replie"`, défaut `"ouvert"`) dans `ViewPrefKey`. `groupByAction` reçoit les runs après filtre, sans fenêtre ; en vue par action, ni fenêtre ni « jours de plus ». `paramText` met la valeur entre « » si elle contient une espace (coupure à 80 points de code côté serveur, inchangée). `filtering` (entrée d'`actionBlocks`) retire « À regarder » et les jalons pendant un filtre. Les autres défauts figuraient déjà au corps. |

Corrections de la revue finale :

- **« Tout » lève la fenêtre de 14 jours** à travers les changements de filtre (corps §4 aligné sur le code et le guide) : seul le recul de « Afficher 14 jours de plus » revient à 14 jours quand un filtre change.
- **URL d'Actions par fusion** : l'écran ne réécrit plus toute la query string. `mergeActionSearch(search, filters)` part de l'URL courante, retire `q`, `provider`, `planned`, pose ceux des filtres, garde le reste ; `nextActionUrlSearch` rend `null` quand l'URL dit déjà les filtres (aucun `replaceState`, donc `?sujet=` et `?from=` survivent au montage) ; `actionFiltersFromUrl` rend les filtres à relire quand l'URL change hors de nos écritures. `useLocationKey` ne porte la query string que sur l'Historique : l'écran s'abonne lui-même à `popstate` et `agenticos:navigate`.
- **Coût d'un `meta.json` forgé** : `paramPreviewOf` et `subjectFieldsOf` sont mémoïsés par objet `meta` (`WeakMap`), le second aussi par instantané des sujets (un nouvel instantané recalcule). L'index remplace l'objet `meta` à chaque relecture : le mémo ne périme jamais. Les résultats rendus sont des copies.

Corrections de la vérification à l'écran (2e vague) :

- **Valeur de paramètre sans espace** : la puce mono d'une valeur sans espace (long identifiant, liste de clés séparées par des virgules) se coupe en « … » au-delà de 14 rem (9 rem entre 821 et 1 200 px, pleine largeur sous 820 px où elle passe sur sa ligne) au lieu de déborder de la ligne (page de 618 px à 375 px) et d'écraser le libellé. Une clé de ticket reste entière.
- **« Tout » pressé à tort** : sans paramètre, la fenêtre de 14 jours borne la liste ; `pressedPeriod` (`filters.ts`) ne presse « Tout » qu'une fois la fenêtre levée (ou quand aucune fenêtre ne s'applique : vue par action, recherche), aucun segment sinon. Pas de segment « 14 j » : la ligne de compte écrit déjà la fenêtre, et un segment de plus changerait la barre.
- **Cibles tactiles** : sous 820 px ou au tactile, « 7 j », la colonne du relevé et la croix de la recherche montent à 44 px de large (ou de haut) ; la zone de toucher de la puce du sujet (22 px de haut, `::before` de 44 px) a été vérifiée au `elementFromPoint`.
- **Colonne de statut** : « DÉLAI DÉPASSÉ » (≈ 137 px) touchait le libellé dans la colonne de 118 px ; l'Historique a sa propre colonne (`--history-col-status`, 118 px + 24 px).

Décisions du chef sur le plan d'implémentation :

- **Direction du texte** : le nettoyage de `paramPreview` remplace aussi par une espace les caractères de direction Unicode (U+200E, U+200F, U+202A à U+202E, U+2066 à U+2069), pour qu'un paramètre hostile n'inverse pas l'affichage voisin. Test : `paramPreviewOf` avec U+202E.
- **Guillemets** : règle d'affichage du web (`paramText`), aucun champ de plus dans `RunParamPreview`.
- **Descriptions d'AgentPO** : fichier livré dans `docs/sessions/` du dépôt AgenticOS, document à remettre à Arnaud ; le manifeste d'AgentPO n'est pas modifié par ce lot (§2 corrigé : « hors du dépôt » est retiré).
- **Fonctions pures de vue** : `journeysView`, `subjectFieldsOf`, `subjectRefsOf` et `paramPreviewOf` vivent dans `src/registry/view.ts`, pas dans `app.ts` ; la route et `runSummary` ne font que les appeler, ce qui réduit le conflit de fusion avec #40.
- **`hideSubject`** : la prop de `HistoryRow` est posée au lot C1, après #40 (§8). Correction : `SubjectView` ne l'utilise pas (la page d'un sujet rend ses runs par `RunLine`, `SubjectTimeline.tsx`) ; la prop reste en place, sans appelant, documentée comme telle.

**Contrat mis à jour** : `RECENT_DEFECT_MS`, `ActionRouteStop`, `ActionBlock.route`, `ActionBlocksInput.filtering`, `lastPassageText`, `passMapSummary`, `ViewPrefKey` (quatre clés), bloc `src/registry/view.ts`, bloc `web/src/historyRow.ts` (`paramText`, `subjectChip`, `releveSummary`), prop `hideSubject`. Tests : `test/history-row.test.ts` ajouté ; `actions-model`, `history-filters`, `view-prefs` et `run-summary` mis à jour (section « Tests attendus »).
