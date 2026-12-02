# ADR-0049 — Avatars d'iZy au choix : préférence `avatar`, corps dessiné par avatar, coquille commune

Statut : Acceptée · 2 décembre 2026

Issue #83 (M10). Décisions du grilling du 26 novembre 2026 (corps de l'issue), D259 à D264 du grilling du 2 décembre 2026 et D265 à D270 prises sur les maquettes le même jour (`docs/design/avatars-83/`). Précise ADR-0016 (iZy dessiné, préférences du navigateur) et ADR-0035 § 3 et § 9 (bonnet posé par une table d'ancres par avatar) sans les remplacer. Ne touche ni aux répliques (ADR-0008, `persona.yaml`), ni au serveur.

## Contexte

iZy n'a qu'un dessin : le robot à visière d'`IzyFigure.tsx`, six états lisibles à la forme (DESIGN.md, « iZy »), bonnet de Noël en décembre (ADR-0035). L'issue #83 demande que chacun choisisse l'apparence d'iZy. Le choix est une préférence du navigateur, comme le son et les bulles (ADR-0016) : aucune route, aucun fichier.

Il faut trancher : quels avatars, ce qui change de l'un à l'autre, où le choix se fait, comment le dessin se découpe pour que les six états, le bonnet et les effets tiennent pour chaque avatar, et comment le tester sous `node --test`, qui ne charge pas de `.tsx`.

Constats du 2 décembre 2026 :

- `IzyFigure` est posé par sept écrans (miniature 44 px, accueil 236 px, carte du run 88 px, fin de run 190 px, toasts 40 px, page Sujets 120 px, `IzyFace`) ; aucun ne passe d'apparence.
- L'« anneau des runs actifs » de l'issue n'existe plus dans le code : `IzyFace` le garde comme prop sans effet, le compte des runs passe par l'annonciateur. Le seul anneau dessiné est l'onde de fin de run OK (`izy-figure__ring`), à côté des confettis d'inbox zero.
- Les règles de visibilité par état de `figure.css` lisent des classes génériques (`iz-eyes--<état>`, `iz-arms--<état>`, `iz-tablet`…) : un autre dessin qui reprend ce vocabulaire hérite des six états sans règle nouvelle.
- Sur la première planche, le contour à la couleur de l'état et les yeux lumineux sur bandeau sombre, repris du robot, ne vont qu'au robot (retour d'Arnaud).

## Décision

### Les avatars (D259, D265)

Cinq avatars, en SVG inline, rien d'externe (ADR-0016). L'issue en prévoyait trois ou quatre ; Arnaud en a retenu cinq sur deux planches de candidats (D265).

| Clé | Nom | Dessin |
|---|---|---|
| `robot` | Robot | l'iZy actuel, défaut, inchangé |
| `renard` | Renard | low poly façon papier plié : facettes ombrées sans contour, bavoir blanc, pattes brunes, queue à pointe blanche |
| `ours` | Ours | ourson polaire : pelage crème bleuté, museau clair, truffe d'encre |
| `claude` | Claude | la mascotte de Claude Code (Clawd), en pixels, redessinée de mémoire : corps terre cuite, yeux en barres, moignons de bras qui changent de place avec l'état, quatre pattes |
| `axolotl` | Axolotl | tête plate et large, branchies à plumes, yeux écartés, joues roses, queue à nageoire |

Écartés sur planche : pieuvre orange (remplacée par Claude), chouette, manchot, alien à crâne allongé.

### Ce qui varie, ce qui est commun (D260, D261, D266, D267, D268)

- **Varient, par avatar** : la silhouette, les yeux, les membres (bras, pattes, pinces) et, au besoin, la pose du corps par état. Chaque avatar exprime les six mines par la forme.
- **Communs à tous** : les pastilles (goutte, « ! », bulle « … », étincelles, pastille de statut `mark`), la tablette de l'outil en « au travail », l'onde de fin de run OK et les confettis d'inbox zero, le clignement, le sursaut, le bonnet.
- **Le contour d'état reste au robot** (D266) : les animaux ont un contour d'encre neutre (`--color-avatar-ink`, le renard n'en a pas) et des yeux naturels (pupilles d'encre à reflet ; blanc et pupille en « inquiet » ; arcs en « content » ; traits fermés hors ligne). Aucune couleur d'état sur leur dessin : l'état se lit aux yeux, à la bouche, aux membres, à la pose et aux pastilles. La bulle « … » et les « z » prennent un trait neutre (`--color-avatar-pip`, encre en clair, gris clair en sombre). L'encre ne remplace le contour d'état que dans le SVG : l'onde, posée à côté, garde la couleur de l'état.
- **Hors ligne des animaux** (D267) : des « zZz » de sommeil à la place de la prise débranchée, couleurs éteintes (`filter: saturate(0.25)` sur le corps) et yeux fermés. Le robot garde sa prise.
- **Claude reste droit** (D268) : un dessin en pixels penché a des bords en escalier. Sa pose passe par des décalages seuls (au travail 3 px plus bas, à vous 4 px à gauche, inquiet 4 px à droite, content 8 px plus haut, hors ligne 6 px plus bas).
- **Anneau** (D261) : l'exigence « garde l'anneau » se lit comme l'onde et les confettis, posés par la coquille commune pour chaque avatar. Le compte des runs actifs reste à l'annonciateur ; aucun anneau de comptage n'est recréé.
- **Couleurs** : un avatar ne porte aucune couleur en dur dans son module. Ses remplissages passent par des jetons nouveaux de `web/src/tokens.css` (`--color-avatar-*`), repris de la maquette. Aucune de ces couleurs ne porte un statut.

### La préférence `avatar`

- **Module pur `web/src/izy/avatar.ts`** (sans DOM ni React) : `AvatarId` (union des cinq clés), `AVATAR_IDS` (ordre d'affichage : robot, renard, ours, claude, axolotl), `DEFAULT_AVATAR = 'robot'`, `AVATAR_NAMES`, `isAvatarId(value)`.
- **Clé `avatar` dans `web/src/prefs.ts`**, chaîne à la racine de `agenticos:prefs:v1` : `{ "son": {…}, "bulles": "toutes", "saison": true, "avatar": "robot" }`. Défaut `robot`.
  - `parsePrefs` : `avatar` gardé s'il est une clé connue, sinon `robot` ; un JSON d'avant #83 (sans `avatar`), une valeur inconnue ou au mauvais type donnent `robot` sans perdre les autres champs. `localStorage` absent ou qui lève : `robot`.
  - `sameValue` compare `avatar` ; `set` applique `patch.avatar` s'il est une clé connue ; nouvelle fonction `setAvatar(avatar)`.
  - La clé reste `agenticos:prefs:v1` : l'ajout est rétrocompatible, comme `saison` (ADR-0035 § 2).

### Le dessin : un corps par avatar, une coquille commune

- **Corps par avatar** : `web/src/izy/avatars/<clé>.ts`, un module par avatar, écrit avec `createElement` et sans JSX, pour que `node --test` l'importe et le rende par `react-dom/server`. Chacun exporte un `AvatarDrawing` : `body({ tool })` rend le contenu de `<g className="iz-body">` (silhouette, yeux, membres, tablette) et `hat`, sa table `Record<HatState, HatAnchor>` (ADR-0035 § 9). `avatars/index.ts` les réunit dans `AVATAR_DRAWINGS`.
- **Kit des animaux, `web/src/izy/avatarKit.ts`** (pur) : le type `AvatarDrawing`, `el` et `frag` (enfants en arguments, donc sans `key`), les yeux naturels des six états, les bras des six états à partir des deux épaules (capsule d'encre ou facettes), la tablette. Hors du dossier `avatars/`, qui ne garde qu'un module par avatar.
- **Le robot déménage sans changer** : son corps passe d'`IzyFigure.tsx` à `avatars/robot.ts`, mêmes tracés, mêmes classes, même ordre ; sa table reste `HAT_ANCHORS` (hat.ts).
- **Coquille commune, `web/src/izy/figureView.ts`** (pure, `createElement`) : la racine `izy-figure` (`data-izy`, `data-avatar`, `data-hat`, `data-blink`, rôle et libellé), le SVG 200×210, l'ombre, `iz-body` avec le corps de l'avatar puis le bonnet en dernier enfant, les pastilles dessinées après le corps (goutte, « ! », bulle, prise, « z », étincelles), la pastille de statut (son glyphe est passé en nœud par `IzyFigure.tsx`, qui le tient de `StatusGlyph.tsx`), l'onde et les confettis. `IzyFigure.tsx` garde les crochets React (clignement, saison, préférence, sursaut, effets) et rend `figureView`.
- **Vocabulaire de classes partagé** : un corps reprend `iz-eyes iz-eyes--<état>`, `iz-arms iz-arms--<état>`, `iz-eye` (clignement), `iz-tablet` ; les règles d'état de `figure.css` s'appliquent sans copie.
- **Styles propres** : `web/src/izy/avatars.css`, règles sous `.izy-figure[data-avatar='<clé>']` ou `.izy-figure:not([data-avatar='robot'])` (encre, yeux naturels, « z », hors ligne éteint, pose de Claude). Mêmes durées et même mouvement réduit que `figure.css`.
- **Bonnet** : son dessin passe dans un module pur, `web/src/izy/hatView.ts` (`hatElement(anchor)`, mêmes tracés), que la coquille pose. Le composant `IzyHat.tsx` d'ADR-0035, qui n'a plus d'appelant, est retiré. Ancres de la maquette, échelle par avatar (renard 0,78, ours 0,95, Claude et axolotl 0,9) ; `inquiet` 2 unités plus bas, `hors_ligne` droit, comme le robot.
- **Qui décide** : nouvelle prop `avatar?: AvatarId` d'`IzyFigure`. Absente : la préférence (`useSyncExternalStore(subscribePrefs, getPrefs)`). Aucun appelant existant ne change : les sept écrans suivent la préférence ; les vignettes du menu passent l'avatar en dur.

### Le choix (D262, D263, D264, D269)

- **Noms** (D262, D269) : Robot, Renard, Ours, Claude, Axolotl. iZy reste le nom du personnage partout. Le mot de l'interface est « avatar ».
- **Menu d'iZy** (D263, D269) : un `fieldset` « Avatar » **en tête du menu**, avant « Bulles ». Cinq radios natifs `name={`${name}-avatar`}` (flèches pour changer), chacun dessiné en **vignette portrait** (tête de l'avatar, état calme, sans bonnet, cadrée comme une photo de profil, coins coupés) sans texte visible : le nom est le libellé accessible du radio et son infobulle. L'avatar choisi est cerclé de sarcelle (la règle de la sarcelle : c'est l'élément actif). `onChange` → `setAvatar`. Le focus d'ouverture reste sur « Bulles » (contrat du menu) : défaut retenu sans question, à contester dans la PR.
- **Palette** (D264, D269) : une commande par avatar dans le groupe « Réglages », `cmd:avatar:<clé>`, libellé « Avatar d'iZy : <nom> », étiquette « Actuel » sur l'avatar choisi (`current: true`), deuxième ligne « iZy a les traits du renard » pour lui et « iZy prend les traits du renard » pour les autres (« du robot », « de l'ours », « de Claude », « de l'axolotl ») ; mots-clés `avatar apparence izy reglages preferences <clé>`, icône de tête (`AvatarIcon`). `buildCommands` reçoit `setAvatar` dans ses actions ; les deux appels de `CommandPalette.tsx` passent les mêmes arguments.

### Ce qui ne bouge pas

- Les répliques et leur choix jarvis ou glados, `persona.ts`, `persona.yaml`, la bulle, `HomeBubble`, `RunIzy` (qui suit la préférence sans changer), les mines de `state.ts`, `hat.ts` et le tracé du bonnet (déplacé dans `hatView.ts`).
- Aucune route, aucun fichier côté serveur, rien d'envoyé au serveur.

### Tests attendus

- Préférence : `avatar` inconnu, au mauvais type, absent d'un JSON d'avant #83, stockage absent ou qui lève : `robot` ; une valeur connue gardée ; `setAvatar` écrit et prévient ; un autre onglet qui ne change que `avatar` prévient les abonnés.
- Rendu : chaque avatar, dans chacun des six états, rendu par `figureView` sous `react-dom/server` : `data-avatar` et `data-izy` posés, yeux et membres de l'état présents, onde (`izy-figure__ring`) et douze confettis présents, bonnet présent quand `hat` est vrai, aucune couleur en dur dans le corps.
- Bonnet : la table de chaque avatar a les six clés, des nombres finis et une échelle positive.
- Robot : son balisage, dans les six états, avec et sans bonnet, avec et sans outil, est celui d'avant #83 (`test/fixtures/izy/robot-avant-83.json`, tiré de l'ancien `IzyFigure.tsx`), à `data-avatar` et au groupe `iz-zzz` près.
- Choix : `buildCommands` donne une commande par avatar, marque l'avatar en cours et appelle `setAvatar` ; `IzyMenu.tsx` (lecture de la source) pose le groupe « Avatar » avant « Bulles », parcourt `AVATAR_IDS` et appelle `setAvatar`.

## Décisions sur les maquettes

| Réf. | Décision |
|---|---|
| D265 | Cinq avatars : robot, renard, ours, Claude, axolotl (au lieu de trois ou quatre). |
| D266 | Contour d'encre neutre et yeux naturels pour les animaux ; le contour et les yeux à la couleur de l'état restent au robot. Pas de bandeau sombre sur les yeux. |
| D267 | Hors ligne des animaux : « zZz » de sommeil au lieu de la prise, couleurs éteintes, yeux fermés. |
| D268 | Claude ne penche jamais : pose par décalages. |
| D269 | Noms Robot, Renard, Ours, Claude, Axolotl ; mot « Avatar » ; vignettes portrait sans texte visible dans le menu. |
| D270 | Renard en low poly façon papier plié, sans contour (références d'Arnaud). Ses pattes brunes à facettes sont visibles dans les six états : la maquette les masquait par erreur (le `fill: none` des bras du robot l'emportait sur la teinte), relevé à l'intégration. |

## Conséquences

- Changent : `prefs.ts` (`avatar`, `setAvatar`), `IzyFigure.tsx` (prop `avatar`, rendu par `figureView`), `IzyHat.tsx` (retiré, remplacé par `hatView.ts`), `IzyMenu.tsx` (groupe « Avatar »), `izy.css` (vignettes), `palette.ts` et `CommandPalette.tsx` (`cmd:avatar:<clé>`, icône), `tokens.css` (`--color-avatar-*`), `DESIGN.md`, `docs/guide-utilisateur.md`, `docs/PRD.md`. Nouveaux : `avatar.ts`, `avatarKit.ts`, `figureView.ts`, `hatView.ts`, `avatars/*.ts`, `avatars.css`, `test/izy-avatar.test.ts`.
- Un avatar de plus coûte un module de corps, sa table d'ancres et ses règles `[data-avatar]` : la coquille, les pastilles et les effets suivent.
- Le corps en `createElement` se lit moins bien que du JSX : c'est le prix d'un rendu testé sous `node --test`, sans outillage de test nouveau.
- Claude est la mascotte d'Anthropic, redessinée de mémoire pour un outil local à un seul utilisateur ; la ressemblance se juge à l'œil d'Arnaud. Le dépôt est privé.
- Limites acceptées : un bundle d'avant #83 perd `avatar` à sa prochaine écriture de préférences (retombe sur le robot) ; le choix vaut pour ce navigateur seulement ; ce qui se juge à l'œil (charme, lisibilité à 40 px) se juge à la relecture d'Arnaud, pas par un test.
