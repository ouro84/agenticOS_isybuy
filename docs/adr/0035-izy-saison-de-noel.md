# ADR-0035 — iZy en tenue de Noël : fenêtre de saison, date simulée, banque saisonnière

Statut : Acceptée · 26 novembre 2026

Issue #82 (M7), décisions D86 à D90 et D102 à D105 du grilling du 26 novembre 2026, complétées par D108 à D112 et D123 après les maquettes (section finale), qui ne se rouvrent pas ici. Précise ADR-0008 (répliques scriptées) et ADR-0016 (direction visuelle, préférences du navigateur, interdit des boucles) sans les remplacer. Livraison avant le 15 décembre 2026, sans run réel (D90).

## Contexte

En décembre, iZy porte une tenue de Noël : un bonnet sur la tête (D86, D105), quelques répliques de saison mêlées aux autres (D87, D104), une neige brève à l'inbox zero (D88, D103) et une guirlande fine sous la barre haute (D102). Arnaud peut tout couper par une préférence visible seulement en décembre (D89).

Il faut trancher ce que le grilling a laissé à l'ADR : comment le navigateur sait qu'on est en décembre et comment on le simule pour vérifier, où vit la préférence, comment le bonnet se pose sur six dessins sans les refaire, comment la banque `noel` entre dans le schéma strict de `persona.yaml`, comment la neige reste un geste unique sous l'interdit des boucles, et ce qui ne bouge pas.

Contraintes : tout se passe dans le navigateur (ADR-0016 : signaux et préférences côté client, le serveur ne garde aucun état) ; `persona.yaml` porte la personnalité, jamais le code (ADR-0008) ; aucune animation en boucle, mouvement réduit respecté (`PRODUCT.md`, `DESIGN.md`, « Motion ») ; aucun statut porté par la seule couleur (`DESIGN.md`, « La règle de la forme ») ; `run`, `continue`, le worker, le runner et les permissions ne changent pas.

## Décision

### 1. La fenêtre de saison

- **Module pur `web/src/izy/season.ts`**, sans DOM ni React à l'import (importé par les tests du `tsc` racine, comme `prefs.ts`). Il porte la fenêtre, la date simulée, l'état de saison et la table des flocons.
- **`estSaisonNoel(date)`** vaut `date.getMonth() === 11` : du 1er décembre 00:00 au 31 décembre 23:59:59,999, **heure locale du navigateur**. Le fuseau est celui de Windows ; le serveur et son horloge n'y sont pour rien. Le nom en français suit l'issue ; les autres identifiants restent en anglais (convention du dépôt).
- **Date simulée** : clé `localStorage` cachée `agenticos:izy:date` (`SEASON_DATE_KEY`), au format `AAAA-MM-JJ`.
  - Lecture défensive par `parseSeasonDate(raw)` : motif `^\d{4}-\d{2}-\d{2}$` sur la chaîne brute (pas de `trim`, pas d'heure, pas d'espace), mois de 1 à 12, jour existant (aller-retour par `new Date(a, m - 1, j, 12)` : `2026-02-30` est refusé). Valeur invalide, absente ou `localStorage` qui lève : clé ignorée, date réelle.
  - Une date simulée valide remplace **le jour seulement** : `seasonDate()` rend ce jour à 12:00 locales (midi, loin des changements d'heure). Elle ne touche à rien d'autre : ni l'horloge des runs, ni « début de journée », ni la frise, ni les dates affichées.
  - **Active en production**, pas seulement en développement : la vérification de #82 (circuit de #40) se fait sur le build servi par le serveur, où `import.meta.env.DEV` est faux. Un drapeau de développement rendrait la vérification impossible là où elle compte.
  - Risques acceptés : une clé oubliée garde la tenue toute l'année (date de décembre) ou la cache en décembre (autre mois). Parade : à la première lecture d'une date simulée valide, `seasonDate` écrit une fois par chargement de page `console.info('iZy : date simulée AAAA-MM-JJ (agenticos:izy:date)')`. La clé ne vaut que pour ce navigateur ; elle est notée ici et pas dans le guide utilisateur (D89). Rien n'est envoyé au serveur.
- **Bascule à minuit, sans minuterie** : l'état de saison se recalcule à chaque rendu qui le lit (`useSeason()` appelle `seasonDate()` à chaque rendu). Un onglet ouvert du 31 décembre au 1er janvier perd bonnet, guirlande et interrupteur au prochain rendu (rafraîchissement des runs, événement SSE, tick de l'accueil, préférence, navigation), pas à minuit pile. Une neige en cours finit ses 4 s. La préférence n'est pas touchée : elle resservira l'année suivante. Aucun `setTimeout` ni `setInterval` n'est posé pour la date.

### 2. La préférence « Tenue de Noël »

- **Clé `saison` dans `web/src/prefs.ts`**, booléen à la racine de `agenticos:prefs:v1` : `{ "son": {…}, "bulles": "toutes", "saison": true }`. Défaut `true` (D89 : active par défaut).
  - `parsePrefs` : `saison` booléen gardé, sinon `true` ; un JSON enregistré avant #82 (sans `saison`) donne `true`, sans perdre `son` ni `bulles`.
  - `sameValue` compare aussi `saison` (un autre onglet qui ne change que `saison` prévient les abonnés).
  - `set` : `patch.saison` booléen appliqué, sinon valeur courante. Nouvelle fonction `setSeason(saison)`.
  - Le nom de clé reste `agenticos:prefs:v1` : l'ajout est rétrocompatible, un ancien bundle ignore le champ (il le perd à sa prochaine écriture, puis la valeur retombe sur `true` : accepté, un seul utilisateur, un seul bundle servi).
- **Interrupteur visible seulement pendant la saison** (`readSeason(...).inSeason`, date simulée comprise) :
  - **Menu d'iZy** (`IzyMenu.tsx`) : un `fieldset` « Tenue de Noël » placé après « Son » et avant « Ce que j'ai dit », sur le motif de « Son » : groupe de radios natifs `izy-seg`, « Activée » / « Coupée », `name={`${name}-saison`}`, `onChange` → `setSeason`. Une seule case commande bonnet, guirlande, neige et répliques de saison (D111). Aide sous le groupe : activée, « Bonnet, guirlande, neige à l'inbox zero et répliques de saison, jusqu'au 31 décembre. » ; coupée, « iZy reprend sa tenue habituelle. Rien d'autre ne change. ». Le focus d'ouverture reste sur « Bulles ».
  - **Palette** (`palette.ts`, `buildCommands`) : commande `cmd:saison` du groupe « Réglages », ajoutée après `cmd:son` seulement en saison. Libellé « Ranger la tenue de Noël » (active) ou « Mettre la tenue de Noël » (rangée) ; méta « iZy porte sa tenue de Noël · jusqu'au 31 décembre » ou « La tenue de Noël est rangée » ; mots-clés `noel bonnet neige saison tenue fetes` ; `current: false` ; icône bonnet (`HatIcon` dans `Icons.tsx`). Les deux appels de `buildCommands` de `CommandPalette.tsx` (liste et premier résultat sur Entrée) passent les mêmes arguments.
  - Hors saison : ni fieldset ni commande ; la valeur stockée est gardée.
- **Préférence coupée en saison** : bonnet, guirlande, neige et répliques `noel` sont tous coupés. Les confettis d'iZy et les répliques ordinaires restent : ils ne sont pas de la saison.
- **État dérivé** : `readSeason(saison, date)` rend `{ inSeason: estSaisonNoel(date), active: inSeason && saison }`. Le hook `useSeason()` (`web/src/izy/useSeason.ts`) le calcule depuis `useSyncExternalStore(subscribePrefs, getPrefs)` et `seasonDate()`. `seasonFestive()` (même module) donne `active` hors React, pour le tirage des répliques.

### 3. Le bonnet

- **Composant SVG autonome `IzyHat`** (`web/src/izy/IzyHat.tsx`, D105) : un `<g className="iz-hat" aria-hidden="true">` à poser dans un SVG hôte. Il ne connaît pas iZy : il reçoit une ancre `{ x, y, angle, scale? }` (unités de la boîte 200×210, degrés) qu'il passe au CSS par les variables `--hat-x` et `--hat-y` (en `px`), `--hat-a` (en `deg`) et `--hat-s`. Dans `figure.css`, `.iz-hat { transform-box: view-box; transform-origin: 0 0; transform: translate(var(--hat-x), var(--hat-y)) rotate(var(--hat-a)) scale(var(--hat-s, 1)); transition: transform var(--motion-slow) var(--ease-out); }` pose le bonnet ; le jeton de mouvement réduit ramène la transition à 0,01 ms et un `@media (prefers-reduced-motion: reduce)` pose `transition: none`. Repère propre du dessin : origine au milieu du bas du liseré, haut vers les `y` négatifs. `HatAnchor`, `HAT_ANCHORS` et `hatPompomPoint` vivent dans le module pur `web/src/izy/hat.ts` (testable sous `node --test`, qui ne charge pas de `.tsx`) ; `IzyHat.tsx` les ré-exporte.
- **Dessin, variante B « Pointe »** (D108, D123), repère propre :
  - cône `<path className="iz-hat__cone" d="M46 -4 C47 -28 36 -48 14 -57 C-4 -64 -22 -65 -34 -60 C-40 -57 -41 -51 -36 -49 C-27 -46 -21 -41 -24 -35 C-36 -26 -44 -16 -44 -4 Z" />` : plus haut qu'une calotte, la pointe retombe en arrière, vers la gauche ;
  - liseré `<path className="iz-hat__brim" d="M-56 -7 Q0 -29 56 -7 Q62 1 56 8 Q0 -13 -56 8 Q-62 1 -56 -7 Z" />` : fin, il épouse le haut de la tête ;
  - pompon `<circle className="iz-hat__pompom" cx="-38" cy="-55" r="9.5" />`, au-dessus de l'œil gauche.
  Ordre interne : cône, liseré, pompon. Contour `stroke: var(--iz-rim)`, `stroke-width: 3`, `stroke-linejoin: round`, comme la tête : le bonnet prend la couleur de l'état sans la porter. Remplissage : cône `var(--hat-red)`, liseré et pompon `var(--color-noel-fur)`. Pas de pli sur le cône. Les tracés sont ceux de la maquette `maquettes-82`, décalés de (-100, -66) pour placer l'origine au milieu du bas du liseré.
- **Ancres par état** (`HAT_ANCHORS`, repère du corps `.iz-body`, avant la pose du corps ; ancres définitives, D123) :

  | État | x | y | angle | scale | Angle à l'écran (corps + bonnet) |
  |---|---|---|---|---|---|
  | `calme` | 100 | 66 | 4 | 1 | +4° |
  | `travail` | 100 | 66 | 4 | 1 | 0° |
  | `a_valider` | 100 | 66 | 4 | 1 | -4° |
  | `inquiet` | 100 | 68 | 4 | 1 | +10° ; 2 unités plus enfoncé (D86) |
  | `content` | 100 | 66 | 4 | 1 | +4° |
  | `hors_ligne` | 100 | 66 | 0 | 1 | 0° (droit hors ligne, D86) |

  Le bonnet est dans `iz-body` : il suit la pose du corps de `figure.css` (travail -4°, à valider -8°, inquiet +6° et 4 px à droite, content 8 px plus haut, hors ligne 6 px plus bas). Il tourne avec la tête, jamais contre elle ; l'ancre reste donc presque la même partout. Même échelle (1) dans les six états. Assise : le bas du liseré recouvre le haut de la tête de la même façon dans les six états, sans jour entre bonnet et tête. L'ancre ne sert qu'à asseoir le bonnet, jamais à le décaler pour fuir une pastille : l'essai précédent (décalage jusqu'à 14 unités, échelle 0,85 et 0,92) donnait un bonnet qui flotte ou glisse, et trop petit en « inquiet » (retour d'Arnaud).
  `hatPompomPoint(anchor)` rend le centre du pompon dans le repère du corps : l'ancre appliquée au point (-38, -55) (en (62, 11) pour l'ancre `calme` sans l'angle).
- **Place dans `IzyFigure.tsx`** : `<IzyHat anchor={HAT_ANCHORS[state]} />` est le **dernier enfant de `<g className="iz-body">`**, après la tablette. Il hérite donc de la pose du corps (rotation, soulèvement, sursaut) sans calcul, et il passe **sous** les pastilles `iz-sweat`, `iz-alert`, `iz-ask`, `iz-plug`, `iz-spark` et `iz-mark`, dessinées après `iz-body` : elles restent lisibles (D86).
- **Antenne masquée** : `IzyFigure` pose `data-hat` sur sa racine quand le bonnet est dessiné ; `figure.css` ajoute `.izy-figure[data-hat][data-izy] .iz-ant, .izy-figure[data-hat][data-izy] .iz-ant-ball { display: none; }` (le sélecteur d'état passe devant les règles d'état de `figure.css`), ce qui couvre l'antenne droite et la tordue.
- **Qui décide** : nouvelle prop `hat?: boolean` de `IzyFigure`. Absente : `useSeason().active`. `true` ou `false` : forcé (tests, futur avatar). Aucun appelant existant ne change : les dix `<IzyFigure>` (miniature 44 px, accueil 236 px, carte du run 88 px, fin de run 190 px, toasts 40 px…) portent le bonnet en saison. Un seul SVG pour toutes les tailles (D86).
- **Couleurs** : jetons nouveaux de `web/src/tokens.css`, en `light-dark()` comme les autres :
  - `--color-noel-red: light-dark(oklch(55% 0.2 25), oklch(62% 0.19 25))` ;
  - `--color-noel-red-off: light-dark(oklch(52% 0.07 25), oklch(48% 0.06 25))`, rouge éteint de « hors ligne » (D112), qui suit la visière ternie ;
  - `--color-noel-fur: light-dark(oklch(97.5% 0.018 85), oklch(97% 0.014 85))` : crème et non blanche, car en clair la tête est déjà blanche.
  `figure.css` pose `.izy-figure[data-hat] { --hat-red: var(--color-noel-red); }` et `.izy-figure[data-hat][data-izy='hors_ligne'] { --hat-red: var(--color-noel-red-off); }`. Le bonnet ne porte jamais de statut : l'état d'iZy se lit toujours à son contour, ses yeux, ses bras, sa pose et ses pastilles. Le rouge (teinte 25) est voisin de celui de la panne (teinte 28) ; si les deux se confondent à deux mètres, c'est à Arnaud de le dire à la relecture, la parade est la teinte, pas la forme.
- **Filet du « ! »** (D123) : quand iZy porte le bonnet, `figure.css` ajoute `.izy-figure[data-hat] .iz-alert { stroke: var(--color-surface); stroke-width: 3; paint-order: stroke; }`, qui détache le « ! » du cône rouge en clair et en sombre.
- **Recouvrements acceptés** (D123) : les pastilles sont dessinées devant le bonnet et restent lisibles.
  - `a_valider` : le disque du losange cache la pointe et le pompon (le corps penche de -8° vers lui) ; le losange reste entier, le bonnet se lit au liseré et au cône.
  - `inquiet` : le « ! » passe sur le cône (d'où le filet) ; la goutte mord le bout droit du liseré.
  - `hors_ligne` : le cordon de la prise passe sur le cône, gris sur rouge éteint, lisible.
- **Lisibilité** : à 40 px (échelle 0,2), le liseré fait 124 unités de large soit 24,8 px et le pompon 3,8 px de diamètre : lisibles ; le contour de 3 unités tombe à 0,6 px, comme celui de la tête. À 236 px, rien à reprendre.
- **Accessibilité** : le bonnet est décoratif. `IzyHat` rend `aria-hidden="true"` sur son `<g>` ; le SVG hôte l'est déjà. Les `aria-label` d'iZy ne changent pas (aucune mention du bonnet).
- **Mouvement** : le bonnet n'a pas de mouvement propre ; il suit le corps, et son ancre change d'un état à l'autre avec la même transition que la pose (`--motion-slow`). Sous mouvement réduit, il change de pose sans transition, comme le corps.

### 4. Les répliques de saison

- **Forme dans `persona.yaml`** : une sous-banque `noel` dans l'événement, avec les deux voix, et un réglage global `part_noel` :

  ```yaml
  reglages:
    part_noel: 0.4           # en décembre, part des tirages pris dans la banque noel de l'événement (0 à 1)

  evenements:
    run_ok:
      jarvis: [...]
      noel:
        jarvis:              # 5 répliques, mêmes variables que l'événement
          - "..."
        glados:              # 5 répliques, facultative
          - "..."
  ```

  - **Événements qui l'acceptent** : `run_ok`, `lot_termine`, `inbox_zero`, `debut_journee`, `debut_journee_vide`. Nulle part ailleurs : c'est le schéma qui tient la règle de ton (aucun ton festif sur pannes, échecs, à valider, à répondre, lien coupé, CR oublié).
  - **`part_noel` global seulement**, pas par événement : une seule valeur à régler, D87 fixe 40 % partout. Défaut `0.4`, borne 0 à 1.
  - **Voix** : dans `noel`, la banque `glados` est permise pour les cinq événements, même ceux qui n'ont pas de glados ordinaire (D87, D104) ; elle est tirée avec la probabilité `reglages.part_glados` (0,35).
  - **Taille** : 5 répliques par voix (le seuil `MIN_BANK_LINES` d'avertissement), soit 50 répliques. Aucune réplique `noel` n'emploie `{cout}` ni `{cause}` : elles restent tirables quand la variable manque.
  - **Écriture** : les règles de l'en-tête (vouvoiement, 18 mots au plus, ni émoji, ni point d'exclamation, ni tiret cadratin, aucune ironie sur Arnaud) valent aussi pour `noel`. Jarvis reste sobre et courtois, glados sec et cynique, même en décembre (D104). Les textes sont rédigés par l'implémentation ; la PR porte leur tableau, qu'Arnaud relit et corrige avant la fusion. L'en-tête de `persona.yaml` gagne un paragraphe sur `noel` et `part_noel`.
- **Validation stricte dans `src/server/persona.ts`** :
  - `PERSONA_EVENTS` : chaque entrée gagne `noel: boolean`, vrai pour les cinq événements ci-dessus.
  - `EVENT_KEYS` gagne `noel`. `SETTING_RANGES` et `DEFAULT_SETTINGS` gagnent `part_noel` (`[0, 1]`, `0.4`).
  - `noel` sur un autre événement : erreur « pas de banque noel pour cet événement, ignorée » (`evenements.<e>.noel`), le reste de l'événement garde ses répliques.
  - `noel` qui n'est pas un objet : erreur « doit être un objet avec une banque jarvis », ignoré. Clé inconnue dans `noel` : avertissement « champ inconnu, ignoré » (`evenements.<e>.noel.<clé>`). `noel.jarvis` absente ou sans réplique valide : erreur « aucune réplique jarvis valide : banque noel ignorée », `noel.glados` est alors ignorée aussi.
  - Chaque réplique passe par `sanitizeLine` et `checkLine` avec les variables de l'événement ; doublon écarté avec avertissement (dans chaque banque, comme aujourd'hui) ; banque de moins de 5 répliques : avertissement. Champs `evenements.<e>.noel.jarvis` et `evenements.<e>.noel.glados`.
  - `countLines` compte aussi les répliques `noel` (variable `{n}` de `persona_rechargee`).
  - `GET /api/persona` sert `reglages.part_noel` et `evenements.<e>.noel` ; aucune route nouvelle, l'empreinte change comme pour toute modification.
- **Versions mêlées** : un serveur d'avant #82 qui lit le nouveau fichier émet deux sortes d'**avertissements** (« réglage inconnu, ignoré » pour `part_noel`, « champ inconnu, ignoré » pour `noel`), pas d'erreur : rien dans `/api/health`, les banques ordinaires sont servies, iZy parle sans saison. Un bundle web d'avant #82 qui reçoit la nouvelle charge ignore les champs inconnus. Un bundle nouveau face à un serveur ancien ne reçoit ni `noel` ni `part_noel` : il prend `part_noel` par défaut et ne trouve aucune banque `noel`, donc ne tire rien de saisonnier. `version: 1` ne change pas.
- **Tirage dans `web/src/izy/persona.ts`** :
  - `createPersonaPicker(random, initial, options)` gagne un troisième paramètre `{ festive?: () => boolean }` ; défaut `() => false` (les tests et un appelant oublié restent hors saison). Les appelants passent `{ festive: seasonFestive }` : `Izy.tsx`, `HomeBubble.tsx`, `InboxZero.tsx`, `RunIzy.tsx`. La date est donc injectable par `festive` : un test passe `() => readSeason(true, new Date(2026, 11, 24)).active`.
  - `PickOptions` gagne `festive?: boolean` : `false` interdit `noel` pour ce tirage. Les appelants le calculent avec `festiveAllowed(expression, statuses)` : faux si la mine d'iZy est `panne` ou `hors_ligne`, ou si un lot (`lot_termine`) contient un statut autre que `OK`. Un lot mêlé d'un échec, ou un bonjour pendant une panne récente, ne prend jamais une réplique de fête.
  - Ordre du tirage dans `pick` : si l'événement a une banque `noel`, que `options.festive !== false` et que `festive()` est vrai, un tirage `random() < part_noel` ; s'il réussit, glados de `noel` (si non vide) avec `random() < part_glados`, puis jarvis de `noel` si glados n'a rien d'utilisable ; si `noel` n'a rien d'utilisable avec ces variables, on retombe sur le tirage ordinaire. Sans banque `noel`, ou hors saison, **aucun aléa n'est consommé** : les suites déterministes des tests existants ne bougent pas.
  - **Sans répétition immédiate** : les sacs de `noel` ont leurs clés propres (`<événement>:noel_jarvis`, `<événement>:noel_glados`), avec la même règle de permutation et de remise à zéro quand l'empreinte change.
  - `part_noel` est borné à 0..1 comme `part_glados` ; une valeur illisible vaut 0,4.

### 5. La guirlande « Ampoules » (D102, D109)

- **Composant `SeasonGarland`** (`web/src/izy/Garland.tsx`, styles dans `web/src/izy/season.css`) : rend `null` si `useSeason().active` est faux. `Header.tsx` le rend sans condition, **dernier enfant de `<header className="topbar">`**, après `.topbar__inner`.
- **Place** : `position: absolute; left: 0; right: 0; top: 100%; height: 14px; z-index: -1; overflow: visible; pointer-events: none`. La guirlande pend **sous le filet bas** de la barre, sur 14 px, et non dedans. `.topbar` est positionnée (`sticky`) et forme son propre contexte d'empilement (`z-index: var(--z-header)`) : le `z-index: -1` range la guirlande sous le contenu de la barre, donc les onglets, compteurs, iZy et boutons, et leurs anneaux de focus, restent devant. Elle recouvre les 14 premiers pixels de la page sous la barre sans prendre de place ni capter de clic. Aucune règle de `.topbar__inner` ni de `styles.css` ne change.
- **Dessin** : un `<svg width="100%" height="14" aria-hidden="true" focusable="false">` rempli par un `<pattern>` (id par `useId`, `patternUnits="userSpaceOnUse"`) de 240×14, soit cinq festons de 48 px. Pour k de 0 à 4 (`x = 48k`, `cx = x + 24`) : fil `M{x} 1 Q{cx} 9 {x+48} 1` (`stroke: var(--color-border-strong)`, 1,2, sans remplissage) ; culot `rect` de 3×2 en (`cx - 1.5`, 4,4), rempli `var(--color-border-strong)` ; ampoule en losange `M{cx} 5.8 l3.2 4 -3.2 4 -3.2 -4 z` (6,4 × 8). Les cinq ampoules prennent, de gauche à droite, `--color-status-ok`, `--color-accent` (sarcelle), `--color-status-partiel`, `--color-status-en-cours` et `--color-status-a-valider` : des jetons existants, **aucun rouge** (D102, D109). Le motif se répète : rien à recalculer à 375 px comme à 1920 px. Les ampoules sont décoratives : la couleur n'y porte aucun statut.
- **Aucune animation**, aucune transition, aucun clignotement. Les jetons `light-dark()` donnent le clair et le sombre. Pas d'accent rouge sur le thème, pas de titre saisonnier (D102). La variante « Jauge » (cases biaisées de -18°) est écartée.

### 6. La neige (D88, D103, D110, D112)

- **Composant `Snowfall`** (`web/src/izy/Snowfall.tsx`, styles dans `season.css`), props `{ playKey: number }`. Il joue une chute à chaque nouvelle valeur strictement positive de `playKey`, si `useSeason().active` est vrai et si `matchMedia('(prefers-reduced-motion: reduce)').matches` est faux **au moment du déclenchement**. Sinon il rend `null` : rien n'est monté (les durées de mouvement réduit valent 0,01 ms, pas 0 ; une animation à 0,01 ms montrerait quand même des flocons figés une frame).
- **Déclenchement** : `InboxView.tsx` (route `/`). L'écran Inbox et l'accueil sont aujourd'hui la même page : `InboxView` porte à la fois « En cours » (iZy en grand et ses confettis) et « À relire » (la zone `InboxZero`). Un compteur `snowKey` augmente chaque fois que la boîte **passe à l'affichage** de l'inbox zero : au montage de la page avec une boîte lue et vide, et à chaque passage de non vide à vide. Il ne bouge pas tant que la boîte reste vide (relecture toutes les 5 s). Revenir sur l'accueil remonte `InboxView` : la neige retombe. Pas de limite par jour (D103). Les confettis gardent leur règle (une fois par passage à zéro, `zeroKey`) et partent en même temps quand les deux coïncident. Si un écran Inbox distinct revient un jour, il monte le même `Snowfall` avec sa propre clé.
- **Rendu** : par `createPortal` dans `document.body`, un `<div className="snowfall" aria-hidden="true">` en `position: fixed; inset: 0; overflow: hidden; pointer-events: none; contain: strict; z-index: var(--z-snow)`, nouveau jeton `--z-snow: 45`. La neige passe **devant le contenu** (D110), la barre haute (30), sa guirlande et la vignette de panne (40), et **sous** les toasts (50) et la palette (60) : toasts et palette restent devant. Elle ne capte aucun clic (un clic sur la bulle d'iZy pendant la chute est reçu). Chaque flocon est un `<span className="snowfall__flake" style="--x --s --d --t --fall --drift --r --o"><i><svg …/></i></span>` ; deux formes, toutes deux en SVG inline :
  - étoile à six branches au trait : `viewBox="-10 -10 20 20"`, `<path d="M0-8V8M-6.9-4 6.9 4M-6.9 4 6.9-4M0-8l-2-2M0-8l2-2M0 8l-2 2M0 8l2 2" />`, `stroke: var(--color-noel-snow)`, 2, `stroke-linecap: round`, sans remplissage ;
  - point plein : `<circle r="8" />`, `fill: var(--color-noel-snow-dot)`.
  Jetons : `--color-noel-snow: light-dark(oklch(66% 0.09 236), oklch(96% 0.015 240))` et `--color-noel-snow-dot: light-dark(oklch(76% 0.07 232), oklch(90% 0.03 240))` (bleu glace en clair : une neige blanche disparaîtrait sur le fond).
- **Flocons (D112)** : `snowflakeCount(width)` rend **20 pour une largeur de 600 px ou moins, 30 au-delà** (`SNOW_FLAKES_NARROW`, `SNOW_FLAKES`, `SNOW_NARROW_MAX`, comme la maquette) ; la largeur est lue au déclenchement. Table **déterministe** `snowflakes(count)` de `season.ts`, par un générateur à graine (mulberry32, graine 82 ; aucun `Math.random`) : la même neige à chaque passage, comme les confettis. Pour chaque flocon `i` (de 0 à `count - 1`), dans cet ordre de tirage :
  - `shape` : étoile si `i % 2 === 0` ou `i % 5 === 0` (environ 60 %), sinon point ;
  - `near` : tirage < 0,35 (un tiers « près » : plus gros, plus rapide, plus opaque) ;
  - `size` : étoile 12 à 16 px (près) ou 8 à 11 px (loin) ; point 6 à 8 px (près) ou 3,5 à 5,5 px (loin) ;
  - `delay` : `round(((i × 7) mod count) / count × 1000 + tirage × 100)`, soit 0 à 1 100 ms (départs étalés, ordre mélangé) ;
  - `duration` : 2 500 à 2 700 ms (près) ou 2 700 à 2 900 ms (loin) ;
  - `x` : `(i / count) × 100 + (tirage − 0,5) × (100 / count)`, borné de 0 à 100 (% de la largeur) ;
  - `fall` : part de la hauteur de la fenêtre, 0,85 à 1,05 (près) ou 0,6 à 0,8 (loin) ; `Snowfall` la multiplie par `innerHeight` au déclenchement pour `--fall` ;
  - `drift` : 26 à 40 px (près) ou 14 à 28 px (loin), de signe tiré ; `rotate` : 60 à 150° ; `opacity` : 0,95 (près) ou 0,75 (loin).
  Pour chaque flocon, `delay + duration` reste sous 4 000 ms (`SNOW_MS`) ; la plus longue chute de la maquette finit à 3,92 s.
- **Animation** : le flocon est posé en `top: -24px; left: var(--x)`. `@keyframes izy-snow` : `0%` opacité 0, `translate3d(0, 0, 0)` ; `12%` et `62%` opacité `var(--o)` ; `100%` opacité 0, `translate3d(0, var(--fall), 0)`. `animation: izy-snow var(--t) cubic-bezier(0.3, 0.15, 0.55, 1) var(--d) 1 both` : **itération 1**, jamais `infinite`. Les flocons s'éteignent avant le bas de l'écran, rien ne s'entasse. Dérive sur l'enfant `<i>` : `@keyframes izy-sway` de `translateX(calc(var(--drift) * -0.5)) rotate(0deg)` à `translateX(calc(var(--drift) * 0.5)) rotate(var(--r))`, `animation: izy-sway calc(var(--t) / 2) ease-in-out var(--d) 2 alternate both` : un aller-retour (2 itérations alternées), pas une boucle. Aucune règle `infinite` dans les feuilles (ADR-0016, `DESIGN.md`).
- **Retrait du DOM** : un seul `setTimeout` par chute, de `min(plus longue chute, SNOW_MS) + 50` ms, remet l'état à « rien », annulé au démontage ou à une nouvelle chute (une nouvelle clé pendant une chute la relance depuis le début, sans empiler deux couches). Aucune minuterie récurrente.
- **Garde-fou CSS** : `@media (prefers-reduced-motion: reduce) { .snowfall { display: none; } }`, pour une préférence changée pendant la chute.
- **Nouveau jeton de mouvement** `--motion-snow: 4000ms` (documentaire, aligné sur `SNOW_MS`) ; `DESIGN.md` gagne une ligne « neige » dans la table de « Motion » et la guirlande dans « Barre haute ».

### 7. Ce qui ne bouge pas

- `agenticos run`, `continue`, le worker, le runner, le launcher, les permissions, les routes autres que `GET /api/persona` (qui gagne des champs), `meta.json`, `report.md`, le préambule `_statut.md` : inchangés. Les empreintes de `test/fixtures/m5/` ne changent pas ; aucun test de non-régression de M5 n'est touché.
- Identifiants inchangés : clé `agenticos:prefs:v1`, `IzyState`, `IzyExpression`, `PersonaEvent`, classes `iz-*` existantes, événements SSE. `persona.yaml` reste en `version: 1`.
- Le serveur n'écrit rien de plus, ne lit pas la date pour la saison et ne connaît pas la préférence.
- Le guide utilisateur décrit l'interrupteur de décembre, le bonnet, la guirlande et la neige, dans le même commit ; il ne cite pas la clé `agenticos:izy:date` (D89).

### 8. Tests attendus

- **`test/season.test.ts`** (nouveau) :
  - `estSaisonNoel` : 30 novembre 23:59 faux ; 1er décembre 00:00 vrai ; 31 décembre 23:59:59,999 vrai ; 1er janvier 00:00 faux ; juin faux.
  - `parseSeasonDate` : `2026-12-05` donne le 5 décembre 2026 à 12:00 locales ; refusés : `null`, `''`, `2026-12-5`, `2026-13-01`, `2026-00-10`, `2026-02-30`, ` 2026-12-01`, `2026-12-01 `, `2026-12-01\n`, `2026-12-01T10:00`, `05/12/2026`.
  - `seasonDate` avec faux stockage : clé valide → ce jour ; invalide → date réelle (`now` injecté) ; `getItem` qui lève → date réelle ; stockage `null` → date réelle.
  - `readSeason` : les quatre combinaisons saison × préférence.
  - `snowflakeCount` : 375 → 20, 600 → 20, 601 → 30, 1920 → 30.
  - `snowflakes(30)` : 30 éléments, bornes de chaque champ respectées (taille par forme, `delay` 0 à 1 100, `duration` 2 500 à 2 900, `x` de 0 à 100, `drift` de 14 à 40 en valeur absolue, `rotate` 60 à 150), `delay + duration ≤ 4000`, formes mêlées (étoiles et points), deux appels identiques ; `snowflakes(20)` rend 20 éléments.
- **`test/prefs.test.ts`** : `DEFAULT_PREFS` vaut `{ son: { actif: false, volume: 0.25 }, bulles: 'toutes', saison: true }` (assertions existantes mises à jour) ; JSON sans `saison` → `true` ; `saison` non booléen → `true` sans perdre `son` ni `bulles` ; `set({ saison: false })` écrit le champ et prévient une fois, une valeur identique ne fait rien ; un événement `storage` qui ne change que `saison` prévient.
- **`test/izy-persona.test.ts`** : `festive` absent ou faux → jamais `noel`, et la suite des tirages existants est identique ; `festive` vrai, `part_noel` 1 → toujours `noel`, 0 → jamais ; part observée proche de 0,4 sur 2 000 tirages à graine fixe ; glados de `noel` selon `part_glados`, jarvis de `noel` quand glados de `noel` est vide ; réplique `noel` à variable nulle écartée, repli sur la banque ordinaire ; `PickOptions.festive: false` → jamais `noel` ; pas de répétition immédiate dans un sac `noel` ; sacs vidés au changement d'empreinte ; `festiveAllowed` (panne, hors ligne, lot avec PANNE ou PARTIEL, lot tout OK, calme) ; date injectée par `readSeason(true, new Date(2026, 11, 24))` vrai, `new Date(2026, 10, 30)` faux ; `countLines` compte `noel`.
- **`test/persona.test.ts`** : `noel` valide chargé (jarvis et glados) ; `noel` sur `run_panne` → erreur, l'événement garde ses banques ; `noel` non objet, sans jarvis, avec clé inconnue (avertissement) ; variable hors de l'événement dans `noel` → réplique écartée ; doublon dans `noel` ; `part_noel` 0,4 chargé, 1,5 refusé (défaut 0,4) ; `countLines` avec `noel`. Bloc « persona.yaml du dépôt » : `noel` présent exactement sur les cinq événements, 5 répliques au moins par voix, aucune `{cout}` ni `{cause}` dans `noel`, règles d'écriture et absence de doublon étendues aux banques `noel`.
- **`test/izy-hat.test.ts`** (nouveau, `web/src/izy/hat.ts`) : `HAT_ANCHORS` a exactement les six clés de `IzyState` et les valeurs du tableau de D123 (échelle 1) ; `hatPompomPoint` de chaque état reste dans la boîte 200×210 ; `hors_ligne` a un angle nul et `inquiet` un `y` de 68. Aucune assertion d'évitement des pastilles : les recouvrements de D123 sont acceptés.
- **`test/palette-commands.test.ts`** (nouveau) : `buildCommands` hors saison sans `cmd:saison` ; en saison, libellé « Ranger la tenue de Noël » si `saison` vrai, « Mettre la tenue de Noël » sinon, et `run` appelle `setSeason` avec l'inverse ; `matchCommands(…, 'noel')` la retrouve.
- **Vérification à l'écran** (pas de test automatique, circuit de #40) : clé `agenticos:izy:date` à `2026-12-10` puis retirée ; les six états d'iZy aux tailles 40, 44, 88, 190 et 236 px, en clair et en sombre ; pastilles lisibles sous le bonnet, filet clair autour du « ! » en « inquiet » ; guirlande à 375, 700 et 1920 px, pendue sous le filet de la barre, focus clavier sur chaque bouton de la barre ; neige à l'inbox zero (accueil chargé vide, passage à zéro, retour sur l'accueil), 20 flocons à 375 px et 30 à 1440 px, devant le contenu et sous les toasts et la palette, clic sur la bulle d'iZy reçu pendant la chute, calque retiré du DOM après environ 4 s ; mouvement réduit : aucun `.snowfall` dans le DOM ; préférence coupée : ni bonnet, ni guirlande, ni neige, ni réplique `noel`.

### 9. Laissé à l'issue des avatars

- Les ancres des autres avatars : chaque avatar fournit sa table `Record<IzyState, HatAnchor>` (ancre au sommet de sa tête, et son `scale`) et pose `IzyHat` dans son propre SVG ; le bonnet suit la pose du corps de l'avatar, l'ancre ne sert qu'à l'asseoir. `IzyHat` ne change pas pour eux.
- Un bonnet redessiné par avatar, ou une autre tenue de saison (autres fêtes) : hors de #82. La préférence `saison` est générique, la fenêtre `estSaisonNoel` ne l'est pas.

## Contrat d'implémentation

Signatures exactes, pour que les lots (A : saison et préférences ; B : persona serveur, client et YAML ; C : bonnet ; D : guirlande et neige ; E : menu et palette) partent en parallèle.

```ts
// web/src/izy/season.ts — pur, sans DOM à l'import
import type { StorageLike } from '../prefs.ts';
export const SEASON_DATE_KEY = 'agenticos:izy:date';
export const SNOW_FLAKES = 30;                     // largeur de plus de 600 px
export const SNOW_FLAKES_NARROW = 20;              // 600 px ou moins
export const SNOW_NARROW_MAX = 600;
export const SNOW_MS = 4000;
export function estSaisonNoel(date: Date): boolean;
/** `AAAA-MM-JJ` strict → ce jour à 12:00 locales ; null sinon. */
export function parseSeasonDate(raw: string | null | undefined): Date | null;
export interface SeasonDateOptions {
  /** Défaut : `localStorage` s'il est lisible ; `null` : aucune date simulée. */
  storage?: Pick<StorageLike, 'getItem'> | null;
  /** Défaut : `Date.now`. */
  now?: () => number;
}
/** Date simulée valide, sinon la date réelle. Écrit un `console.info` une fois par chargement si simulée. */
export function seasonDate(options?: SeasonDateOptions): Date;
export interface SeasonView { inSeason: boolean; active: boolean }
export function readSeason(saison: boolean, date: Date): SeasonView;
export function snowflakeCount(width: number): number;   // width <= 600 ? 20 : 30
export interface Snowflake {
  shape: 'star' | 'dot';
  near: boolean;
  x: number;           // % de la largeur, 0 à 100
  size: number;        // px
  delay: number;       // ms, 0 à 1 100
  duration: number;    // ms, 2 500 à 2 900 ; delay + duration <= SNOW_MS
  fall: number;        // part de la hauteur de la fenêtre (0,6 à 1,05)
  drift: number;       // px signés, 14 à 40 en valeur absolue
  rotate: number;      // deg, 60 à 150
  opacity: number;     // 0,75 ou 0,95
}
/** Déterministe (mulberry32, graine 82), aucun Math.random. */
export function snowflakes(count?: number): Snowflake[];   // défaut SNOW_FLAKES

// web/src/izy/useSeason.ts
export function useSeason(): SeasonView;          // prefs (useSyncExternalStore) + seasonDate() à chaque rendu
export function seasonFestive(): boolean;          // readSeason(getPrefs().saison, seasonDate()).active

// web/src/prefs.ts
export interface Prefs { son: { actif: boolean; volume: number }; bulles: BubbleLevel; saison: boolean }
export type PrefsPatch = { son?: Partial<Prefs['son']>; bulles?: BubbleLevel; saison?: boolean };
// DEFAULT_PREFS = { son: { actif: false, volume: 0.25 }, bulles: 'toutes', saison: true }
export const setSeason: (saison: boolean) => void;

// web/src/izy/hat.ts — pur
import type { IzyState } from './IzyFigure.tsx';
export interface HatAnchor { x: number; y: number; angle: number; scale?: number }   // repère du corps ; scale défaut 1
/** D123 : calme, travail, a_valider, content 100/66/+4°, inquiet 100/68/+4°, hors_ligne 100/66/0°, scale 1 partout. */
export const HAT_ANCHORS: Readonly<Record<IzyState, HatAnchor>>;
/** Centre du pompon (-38, -55) après l'ancre, dans le repère du corps. */
export function hatPompomPoint(anchor: HatAnchor): { x: number; y: number };

// web/src/izy/IzyHat.tsx — ré-exporte HatAnchor et HAT_ANCHORS
export function IzyHat(props: { anchor: HatAnchor }): JSX.Element;   // <g className="iz-hat" aria-hidden="true" style={{ '--hat-x': 'Npx', '--hat-y': 'Npx', '--hat-a': 'Ndeg', '--hat-s': 'N' }}>

// web/src/izy/IzyFigure.tsx — prop ajoutée
export interface IzyFigureProps { /* …existantes… */ hat?: boolean }   // absente : useSeason().active

// web/src/izy/Garland.tsx
export function SeasonGarland(): JSX.Element | null;

// web/src/izy/Snowfall.tsx
export function Snowfall(props: { playKey: number }): JSX.Element | null;

// web/src/palette.ts
export function buildCommands(
  prefs: Prefs,
  actions: { setSound: (actif: boolean) => void; setBubbles: (level: BubbleLevel) => void; setSeason: (saison: boolean) => void },
  theme?: ThemeState,
  inSeason?: boolean,                                // défaut false : pas de cmd:saison
): PaletteCommand[];

// web/src/izy/persona.ts
export interface PersonaSettings { part_glados: number; part_noel: number; panne_heures: number; oubli_jours: number; inactivite_minutes: number }
export interface PersonaNoelBanks { jarvis: string[]; glados?: string[] }
export interface PersonaEventBanks { jarvis: string[]; glados?: string[]; part_glados?: number; noel?: PersonaNoelBanks }
// DEFAULT_PERSONA_SETTINGS.part_noel = 0.4
export interface PersonaPickerOptions { festive?: () => boolean }           // défaut () => false
export function createPersonaPicker(random?: () => number, initial?: PersonaPayload, options?: PersonaPickerOptions): PersonaPicker;
export interface PickOptions { jours?: number; festive?: boolean }          // false : pas de noel pour ce tirage
export function festiveAllowed(expression: IzyExpression, statuses?: readonly RunStatus[]): boolean;

// src/server/persona.ts
// PERSONA_EVENTS[e] : { vars: readonly string[]; glados: boolean; noel: boolean }
//   noel: true pour run_ok, lot_termine, inbox_zero, debut_journee, debut_journee_vide
export interface PersonaSettings { part_glados: number; part_noel: number; panne_heures: number; oubli_jours: number; inactivite_minutes: number }
export interface PersonaNoelBanks { jarvis: string[]; glados?: string[] }
export interface PersonaEventBanks { jarvis: string[]; glados?: string[]; part_glados?: number; noel?: PersonaNoelBanks }
// DEFAULT_SETTINGS.part_noel = 0.4 ; SETTING_RANGES.part_noel = [0, 1] ; EVENT_KEYS ∪ { 'noel' }
```

```css
/* web/src/tokens.css — ajouts */
--color-noel-red: light-dark(oklch(55% 0.2 25), oklch(62% 0.19 25));
--color-noel-red-off: light-dark(oklch(52% 0.07 25), oklch(48% 0.06 25));   /* hors ligne */
--color-noel-fur: light-dark(oklch(97.5% 0.018 85), oklch(97% 0.014 85));
--color-noel-snow: light-dark(oklch(66% 0.09 236), oklch(96% 0.015 240));
--color-noel-snow-dot: light-dark(oklch(76% 0.07 232), oklch(90% 0.03 240));
--z-snow: 45;   /* devant le contenu, sous les toasts (50) et la palette (60) */
--motion-snow: 4000ms;
```

```yaml
# persona.yaml — ajouts (5 événements : run_ok, lot_termine, inbox_zero, debut_journee, debut_journee_vide)
reglages:
  part_noel: 0.4
evenements:
  <evenement>:
    jarvis: [...]          # inchangé
    noel:
      jarvis: [5 répliques, variables de l'événement, sans {cout} ni {cause}]
      glados: [5 répliques, mêmes règles]
```

## Conséquences

- En décembre, iZy porte son bonnet partout où il est dessiné, la barre haute sa guirlande, l'inbox zero sa neige, et environ 40 % des répliques joyeuses viennent de la saison ; Arnaud coupe le tout d'un geste, dans le menu d'iZy ou la palette. Le 1er janvier, tout disparaît au prochain rendu, sans code à retirer.
- Changent : `prefs.ts` (`saison`), `palette.ts` et `CommandPalette.tsx` (`cmd:saison`), `IzyMenu.tsx` (fieldset), `IzyFigure.tsx` et `figure.css` (bonnet, antenne masquée, filet du « ! »), `Header.tsx` (guirlande), `InboxView.tsx` (`snowKey`), `persona.ts` côté web et serveur, `persona.yaml`, `tokens.css`, `Icons.tsx`, `DESIGN.md` (neige et guirlande), `docs/guide-utilisateur.md`. Nouveaux : `season.ts`, `useSeason.ts`, `hat.ts`, `IzyHat.tsx`, `Garland.tsx`, `Snowfall.tsx`, `season.css`, `test/season.test.ts`, `test/izy-hat.test.ts`, `test/palette-commands.test.ts`.
- La neige est la première animation qui couvre la page entière. Elle reste conforme à l'interdit des boucles (une itération, retirée après 4 s), ne capte aucun clic et ne se monte pas en mouvement réduit. Elle passe devant le contenu et la barre haute, sous la palette et les toasts.
- La date simulée vit en production : c'est le prix d'une vérification sur le vrai build. Le `console.info` est le seul rappel ; une clé oubliée se voit à l'écran (bonnet hors saison) et se retire à la main dans les outils du navigateur.
- Limites acceptées : bascule de minuit au prochain rendu, pas à l'heure pile ; un bundle ancien perd `saison` à sa prochaine écriture de préférences ; un serveur ancien avertit sur `noel` et `part_noel` sans erreur ; le rouge du bonnet (teinte 25) est proche de celui de la panne (teinte 28) : l'état se lit au contour, aux yeux, à la pose et aux pastilles ; la guirlande recouvre sans gêner les 14 premiers pixels de la page sous la barre ; la qualité des 50 répliques de saison se juge à la relecture d'Arnaud, pas par un test.

## Compléments du 26 novembre 2026 (après maquettes)

Décisions D108 à D112 et D123 de l'issue #82, prises après les maquettes. Le corps de l'ADR est aligné : rien ci-dessous ne le contredit. Valeurs reprises de `maquettes-82/NOTES.md` (section « Ancres définitives de B » comprise).

| Réf. | Décision | Effet sur le contrat d'implémentation |
|---|---|---|
| D108 | Bonnet variante B « Pointe » : cône plus haut dont la pointe retombe en arrière, pompon au-dessus de l'œil gauche, liseré fin sur le haut de la tête. Arnaud a vu la pose en « inquiet » mal placée : corrigée dans la maquette puis dans `IzyHat`. | §3 réécrit : tracés du cône, du liseré et du pompon en repère propre ; classes `iz-hat__cone`, `iz-hat__brim`, `iz-hat__pompom` ; contour de 3 ; jetons `--color-noel-red` et `--color-noel-fur` (les jetons `bonnet`, `fourrure`, `vert`, `or` et `neige` disparaissent) ; sélecteur d'antenne avec `[data-izy]`. `HAT_ANCHORS` passe dans `web/src/izy/hat.ts`, avec `hatPompomPoint`. |
| D109 | Guirlande « Ampoules » : fil en festons, ampoules en losange aux couleurs des statuts joyeux, sans rouge, statique, peinte sous la barre haute. | §5 réécrit : 14 px (et non 8) **sous** le filet bas (`top: 100%`), `z-index: -1` dans le contexte de la barre, motif de 240×14 à cinq festons, jetons de statut existants (`ok`, accent sarcelle, `partiel`, `en-cours`, `a-valider`). `.topbar__inner` et `styles.css` ne changent plus. |
| D110 | Neige devant le contenu (sous les toasts et la palette), `pointer-events: none`, `aria-hidden`. | `--z-snow: 45` (et non 25), `contain: strict` ; la neige passe devant la barre haute, sa guirlande et la vignette de panne, sous les toasts (50) et la palette (60). |
| D111 | Une seule case « Tenue de Noël » pour bonnet, guirlande, neige et répliques de saison. | Une préférence `saison`, un `fieldset` dans le menu (entre « Son » et « Ce que j'ai dit », avec son aide), une commande de palette « Ranger la tenue de Noël » / « Mettre la tenue de Noël » (méta, mots-clés `noel bonnet neige saison tenue fetes`). Interrupteur visible seulement en décembre. |
| D112 | Défauts retenus sans question, à contester dans la PR : 20 flocons sous 600 px de large et 30 au-delà ; aucun signe dans la bulle pour une réplique de saison ; rouge du bonnet éteint en « hors ligne ». | `snowflakeCount(width)`, `SNOW_FLAKES_NARROW`, `SNOW_NARROW_MAX` ; la bulle et `Bubble.tsx` ne changent pas ; jeton `--color-noel-red-off`. |
| D123 | Bonnet B « Pointe » validé avec les ancres définitives de la maquette : même échelle (1) et même assise dans les six états, le bonnet suit la pose du corps (ancre x 100, y 66, angle +4° ; inquiet y 68 ; hors ligne angle 0°). Le filet clair autour du « ! » quand iZy porte le bonnet est accepté, ainsi que le recouvrement du bonnet par le losange en « à valider ». | Table `HAT_ANCHORS` du §3 (six états, `scale: 1`) ; règle `.iz-alert` avec filet ; recouvrements acceptés listés au §3 ; `test/izy-hat.test.ts` sans assertion d'évitement des pastilles. |

**Contrat mis à jour** : `season.ts` (`SNOW_FLAKES_NARROW`, `SNOW_NARROW_MAX`, `snowflakeCount`, `Snowflake` et `snowflakes` à graine), `hat.ts` (`HatAnchor`, `HAT_ANCHORS`, `hatPompomPoint`), signature d'`IzyHat` (variables CSS), `Snowfall` (props inchangées : `{ playKey }`, `snowflakeCount` lu au déclenchement), `SeasonGarland` (sans props), jetons CSS (`--color-noel-red`, `--color-noel-red-off`, `--color-noel-fur`, `--color-noel-snow`, `--color-noel-snow-dot`, `--z-snow: 45`, `--motion-snow`).

**Écarts avec la maquette, tranchés par l'ADR** : l'aide du menu nomme aussi la guirlande (la maquette l'omettait, D111 la compte dans la case) ; le seuil étroit est « 600 px ou moins », comme le code de la maquette ; la neige en ligne SVG par flocon, sans `<symbol>` partagé ; l'option de calque « derrière les panneaux » de la maquette n'existe pas (D110).
