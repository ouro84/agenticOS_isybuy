# ADR-0036 — Squelettes de chargement : premier chargement lent seulement, une pulsation permise

Statut : Acceptée · 26 novembre 2026

Issue #78 (M7), décisions D137 à D144 du grilling du 26 novembre 2026, complétées par D171 à D173 après validation des maquettes, puis par D174 (squelette de la to-do selon le registre) (`C:\dev\maquettes-m7\78\`). Précise ADR-0016 (direction visuelle, interdit des boucles) sans la remplacer : ADR-0016 reste en vigueur pour tout le reste. Plan : `.paul/phases/08-sujets/78-squelettes-PLAN.md`.

## Contexte

Tout écran qui attend l'API affiche aujourd'hui une phrase seule, `Chargement des actions…`, `Chargement du run…`, ou rien du tout (accueil, to-do). Quand les données arrivent, la page saute : les panneaux poussent la phrase, la grille se construit d'un coup. Sur un poste chargé (démarrages lents de claude, OneDrive, #85), l'attente dure parfois plusieurs secondes, et l'onglet reste ouvert toute la journée : Arnaud tombe souvent sur un écran qui charge.

Un squelette règle le saut : il dessine la page avant ses données, aux mêmes places. Mais un squelette immobile se lit comme un écran figé ou cassé, et l'interdit d'ADR-0016 (« aucune animation d'opacité en boucle », reprise de `PRODUCT.md` et `DESIGN.md`) ne laisse aucune façon de dire « ça vient ». Il faut donc trancher l'exception, et ses bornes.

Ce que le grilling a écarté : garder la phrase seule (le saut reste) ; un squelette fixe (lu comme une panne) ; un reflet qui balaie le squelette (un mouvement qui traverse l'écran, plus agressif qu'une variation d'opacité) ; un indicateur qui tourne (rotation continue, retirée en M4). Les maquettes ont comparé trois pulsations et trois teintes, dans les deux thèmes et en mouvement réduit.

## Décision

### Le composant

- **`web/src/components/Skeleton.tsx`** porte des primitives et des gabarits (D137).
  - Primitives : ligne de texte, bloc, pastille, cercle. Elles portent la classe `skeleton` et `aria-hidden="true"`. La ligne de texte prend la hauteur de ligne de son hôte (police et interligne), avec une barre de 0,62 em centrée dedans : aucune hauteur codée en dur. Coins coupés comme le reste du monde ; le cercle est le seul arrondi (iZy, avatar).
  - Gabarits : un par écran, composé des primitives posées dans les **vraies classes de mise en page** de l'écran (mêmes grilles, mêmes hauteurs). Ce qui ne dépend pas de l'API (titre de zone, libellé fixe, bouton de structure) s'affiche tel quel. Un test vérifie que chaque classe citée par un gabarit existe dans le CSS : le gabarit ne dérive pas de la page. Écart mesuré sur les maquettes entre squelette et page chargée : 3 px au plus, à 1440 et à 375 px.
- **`SkeletonZone`** enveloppe la zone qui attend : `aria-busy="true"` sur l'enveloppe intérieure pendant l'attente, texte `Chargement de …` en `visually-hidden` avec `role="status"` hors de cette enveloppe (une région `aria-busy` n'est pas annoncée), squelette masqué aux technologies d'assistance. L'enveloppe du contenu est toujours le même élément : seule sa classe change (`skeleton-fade`). Un élément qui changerait de type autour de `children` monterait le contenu deux fois (éclair net, effets de montage rejoués, focus du titre perdu). La sortie du squelette se décide pendant le rendu (`fadesOnExit`), jamais dans un effet.
- **Teinte** (D172) : jeton `--color-border`, le filet des panneaux et des lignes (contraste 1,66 en clair, 1,57 en sombre, mesuré au rendu). Sur une plaque foncée (`plate`, en-têtes de baie), la primitive prend l'encre de la plaque : `--color-on-plate` mêlée de transparence (`color-mix`). Aucune couleur en dur dans `skeleton.css`.

### Quand le squelette paraît

- **Premier chargement seulement** (D139) : la zone n'a aucune donnée. La condition est `loading && !data && !error && link !== 'offline'` (`isWaiting`). Un rechargement (événement SSE, `reload`) garde l'ancienne vue, comme `useLiveQuery` le fait déjà : jamais de squelette sur des données présentes.
- **150 ms puis 300 ms** (D139) : le squelette paraît après 150 ms d'attente, pas avant. Un chargement plus court ne montre rien. Une fois visible, il reste 300 ms au moins, pour qu'il ne passe pas en éclair. La règle vit dans une machine pure (`web/src/skeletonGate.ts`, minuteurs injectés, testée sous `node --test`), sous un hook mince (`useDelayedSkeleton`). Démonter l'écran annule les minuteurs.
- **Erreur** (D140) : le message d'erreur actuel de l'écran remplace le squelette, dans le même cadre. Une erreur pendant les 150 ms annule le minuteur et s'affiche directement. Rien ne pulse sur un échec. La bannière de santé ne change pas.
- **Hors ligne** (D141) : pas de squelette, l'état hors ligne existant suffit. Si le lien tombe pendant l'attente, le squelette s'efface.
- **Zones conditionnelles** (D173, D174) : aucune zone ne doit paraître puis disparaître.
  - **To-do Notion** : squelette seulement si le registre a une action `fournit: todo` (ADR-0030). Le serveur l'annonce par le champ `providesTodo` de `/api/actions` (booléen, le seul changement côté serveur de #78). Sans lui (registre pas encore lu, aucune action, ancien serveur), pas de squelette : la zone arrive d'un coup quand elle existe, et ne rend rien quand elle n'existe pas. L'accueil lit déjà les actions et les passe en prop à la bande ; `/sujets` ne lit le registre que pendant l'attente de la to-do : aucune requête de plus au régime établi.
  - **Carte des passages d'Actions** : pas de squelette, on ne sait pas avant la réponse si une action est planifiée.
  - **Déclencheurs planifiés, encadrés santé et registre** : AUCUN squelette. Ils apparaissent d'un coup, quand ils existent.
- **Portée** (D142) : tout ce qui attend l'API. L'inventaire exact, écran par écran, est dans le plan.

### Le mouvement : l'exception

- **Pulsation d'opacité en boucle tant que la zone charge** (D138, D171) : opacité 1 → 0,55 → 1 sur 1,8 s, `ease-in-out`, `infinite`. Toutes les primitives naissent ensemble et pulsent en phase. Rien ne bouge, rien ne change de couleur : seule l'opacité varie.
- **C'est la seule animation infinie permise** dans iZy OS. Elle est limitée à la classe du squelette (`.skeleton`, dans `web/src/skeleton.css`). Aucune autre feuille, aucun composant ne peut s'en servir pour autre chose.
- **Mouvement réduit** : sous `prefers-reduced-motion: reduce`, `.skeleton` passe à `animation: none`. Le squelette est fixe dès le départ, à pleine teinte.
- **Pourquoi l'exception tient** : elle est bornée dans le temps. Elle ne commence qu'après 150 ms d'un premier chargement, et s'arrête dès que les données, une erreur ou la perte du lien arrivent. Sur un écran qui a déjà ses données, elle n'existe pas. L'interdit d'ADR-0016 vise un écran ouvert toute la journée qui clignote sans raison ; une attente qui dit « ça vient » en est l'inverse, et elle finit.
- **La règle devient un test.** ADR-0016 disait les boucles « vérifiables par recherche dans `web/src` ». Ce test n'existait pas. `test/skeleton-css.test.ts` le pose : toute occurrence de `infinite` dans `web/src/**/*.css` est dans `skeleton.css`, sur le sélecteur `.skeleton` seulement ; aucun `.tsx` ne contient `infinite` ; `skeleton.css` a son bloc de mouvement réduit avec `animation: none` et aucune couleur en dur.

### L'arrivée des données

- **Fondu croisé de 200 ms** (`--motion-base`, D143) : le contenu prend la place exacte du squelette, une fois. En mouvement réduit, le remplacement est sec.
- **iZy inchangé** (D144) : aucune pose nouvelle pendant un chargement. Sa mine se déduit de l'état du dashboard, comme avant.

## Conséquences

- La règle « rien d'infini » de `PRODUCT.md` et `DESIGN.md` cite l'exception et renvoie ici. Une deuxième boucle demanderait une nouvelle ADR ; le test la refuse d'ici là.
- Un nouvel écran qui attend l'API doit passer par `SkeletonZone` et un gabarit aux vraies classes, sinon il retombe sur une phrase qui saute.
- Un gabarit suit sa page : si une classe de mise en page change de nom, le test des gabarits échoue. Changer une page oblige à revoir son squelette dans le même lot.
- Le squelette ne dit rien d'une attente anormale. Une attente longue reste signalée par les mécanismes existants : santé, lien hors ligne, démarrage lent d'un run (ADR-0033).
- `RunDetailView.tsx` et `SubjectDocuments.tsx` ont leur gabarit (#98 est fusionné, D136).
- Limites connues, acceptées : le gabarit d'un run est dessiné « terminé » (la forme la plus fréquente à l'ouverture) ; un run en direct se recompose à l'arrivée des données. Les écarts de hauteur dépendent du volume réel (nombre de lignes, longueur des textes), que le gabarit ne connaît pas : il dessine un volume moyen. La boîte « À relire » vide, et la bande « Sujets récents » en cas vide, sont dessinées pleines puis se réduisent. Aucun de ces écarts n'est un saut de mise en page au sens de D139 (les grilles et les gabarits de colonne sont les vrais) ; ils se voient à l'usage.
- Ce que seul Arnaud peut juger : si la pulsation reste douce à l'usage, sur un écran lu de loin.
