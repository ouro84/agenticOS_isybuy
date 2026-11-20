# Grille du jury : concours de maquettes de l'IHM d'AgenticOS

Grille appliquée à chaque passage du jury (v1, v2, v3) et remise aux trois artistes. Elle découle du brief (`brief.md`, source principale), de `PRODUCT.md` et du plancher de qualité d'impeccable (`craft-floor.md`, `critique-rubric.md`). `DESIGN.md` (« La loge ») sert de contre-exemple : une maquette qui y ressemble part avec un handicap sur les axes 1 et 4.

Le jury note la maquette rendue, pas l'intention. La même grille s'applique aux trois directions ; seul l'axe 4 mesure chaque maquette contre sa propre direction.

## 1. Les axes

Chaque axe est noté sur 10. Les ancres 3, 6 et 9 décrivent ce qu'on voit ; les notes intermédiaires s'interpolent. 10 veut dire « rien à reprendre », 0 à 2 « absent ou contre-productif ».

| # | Axe | Poids |
|---|---|---|
| 1 | Réponse au diagnostic d'Arnaud | 16 % |
| 2 | Accueil : ordre imposé et lecture de loin | 14 % |
| 3 | iZy | 10 % |
| 4 | Engagement dans la direction | 12 % |
| 5 | Qualité d'exécution (craft) | 12 % |
| 6 | Deux thèmes, deux largeurs | 10 % |
| 7 | Accessibilité | 10 % |
| 8 | Tenue sur 8 heures par jour | 8 % |
| 9 | Complétude du livrable | 8 % |
| | **Total** | **100 %** |

Note globale sur 100 = somme des (note de l'axe × poids) ÷ 10, puis application des plafonds de la section 2.

### Axe 1. Réponse au diagnostic d'Arnaud (16 %)

Le diagnostic tient en quatre mots : information utile à l'instant T, vie, densité, caractère. On l'observe surtout sur l'accueil et le run en direct, en trois secondes de regard. La densité d'une ligne de run est libre (brief) : le jury ne note pas un choix de densité, il note si le regard trouve l'essentiel.

- **3/10** : l'accueil est une liste ou un tableau de runs triés par date ; il faut lire des lignes pour savoir si un agent travaille. Rien ne bouge quand un run est EN_COURS, hors d'un spinner générique. Identifiants, `sessionId`, chemins et paragraphes s'affichent partout. Logo masqué, on prendrait l'écran pour n'importe quel back-office.
- **6/10** : ce qui tourne est en tête avec une durée qui avance, mais la ligne de run porte plus de six ou sept informations visibles, ou les textes longs (cause, CR) s'étalent sans résumé. Le caractère tient à un seul élément (iZy, une police) posé sur un gabarit banal.
- **9/10** : en trois secondes, on sait quel agent travaille, depuis quand, ce qui attend et s'il y a une panne. La vie vient des données (durée qui avance, étape courante, dernier outil appelé), pas d'un ornement. Le détail est à un geste, pas à l'écran. Logo masqué, une capture se reconnaît comme AgenticOS.

### Axe 2. Accueil : ordre imposé et lecture de loin (14 %)

Ordre du brief, par position ou par poids visuel : 1. ce qui tourne maintenant ; 2. ce qui m'attend (CR non lus, propositions à valider, par urgence) ; 3. les pannes (PANNE, ECHEC, TIMEOUT récents, cause en une ligne) ; 4. ce qui va tourner. Test des deux mètres : capture de l'accueil réduite à 25 %, regardée sans zoom.

- **3/10** : ordre non respecté (pannes noyées dans une liste générale, planifiés en tête) ou quatre zones de même poids. À 25 %, on ne lit rien d'utile.
- **6/10** : ordre respecté, mais les poids visuels se valent. À 25 %, on lit qu'un run tourne, pas s'il y a une panne. Cause de panne absente, tronquée sans sens ou sur plusieurs lignes. Le tri « par urgence » n'est pas lisible.
- **9/10** : à 25 %, on lit sans zoom le nombre d'agents au travail, le volume en attente et la présence ou l'absence de panne. La zone des pannes vide montre un état calme explicite, pas un trou. Le tri par urgence se voit (propositions à valider et CR anciens d'abord, par exemple). L'ordre tient aussi à 700 px.

### Axe 3. iZy (10 %)

Cœur vivant de l'accueil, assez grand pour lire l'état du système sans lire la bulle ; compagnon discret mais toujours visible ailleurs. Une phrase dans une bulle, répliques de `donnees/persona.json`. Pas de voix, son de fin de run coupé par défaut.

- **3/10** : iZy est une icône de la taille d'une puce, statique, ou identique partout. Bulle absente, générique, ou répliques écrites par l'artiste au lieu de celles de `persona.json`. Il disparaît sur au moins un écran.
- **6/10** : iZy est grand à l'accueil, mais il faut lire la bulle (ou se fier à sa seule couleur) pour connaître son état. Il est présent ailleurs mais encombre, ou ne reflète pas l'état. Des variables `{action}`, `{duree}`, `{cout}` restent non remplies.
- **9/10** : sans lire, on distingue calme, au travail, inquiet et content par la forme, la posture ou l'expression. La bulle tient en une phrase tirée de `persona.json`, variables remplies avec des données réelles. Sur les trois autres écrans, iZy est petit, toujours visible, à jour, et ne gêne aucune tâche. À l'événement simulé (panne), il passe inquiet, parle une fois, puis revient à son état.

### Axe 4. Engagement dans la direction (12 %)

Chaque maquette est comparée à sa propre direction du brief, jamais aux deux autres. A, Cockpit : instruments lisibles à deux mètres, voyants, jauges, hiérarchie de pilotage, calme quand tout va bien. B, Immersif : grand visuel, contenu qui mène, iZy au centre, cartes riches, profondeur, couleur, envie d'y rester. C, Jeu vidéo : HUD assumé, jauges, personnage, quêtes, retours visuels, effets, utilisable huit heures par jour. La tiédeur est pénalisée ; une métaphore qui gêne la tâche l'est aussi (ici et à l'axe 1).

- **3/10** : on pourrait échanger l'étiquette avec une autre direction sans surprise. La direction est un vernis (une police, quelques icônes) sur une mise en page de back-office, ou la maquette emprunte nettement à une autre direction.
- **6/10** : la direction se reconnaît sur l'accueil, mais Actions et Historique retombent dans le formulaire et le tableau génériques. Ou la métaphore est forte mais décorative : les jauges, visuels ou quêtes ne sont pas pilotés par les données.
- **9/10** : chaque écran, formulaire de lancement et historique compris, parle la langue de la direction. La métaphore porte la fonction : ce sont les statuts, durées, files d'attente et planifications réels qui animent voyants, cartes ou quêtes. Aucun emprunt aux deux autres directions.

### Axe 5. Qualité d'exécution, craft (12 %)

Typographie, couleur, espacements, cohérence entre écrans, surfaces du navigateur, langue. Référence : la section « Verify » et la liste « Refuse » de `craft-floor.md`.

- **3/10** : au moins quatre interdits du plancher (petit libellé au-dessus d'un titre, bordure gauche colorée de plus de 1 px, texte en dégradé, verre décoratif, cartes identiques icône-titre-texte comme structure, emoji à la place d'icônes, monospace en costume, police système en display). Espacements irréguliers. Texte qui déborde à une des deux largeurs. Le même objet (pastille de statut, bouton) a trois styles selon l'écran.
- **6/10** : système cohérent avec un ou deux interdits, ou des défauts visibles : chiffres de durée non tabulaires qui font sauter la ligne, barres de défilement et sélection par défaut, CR rendu avec une mesure de plus de 80 caractères, quelques libellés en anglais.
- **9/10** : aucun interdit. Échelle typographique nette (quatre ou cinq niveaux), police choisie pour la direction. Durées et coûts en chiffres tabulaires. Sélection, curseur, barres de défilement et anneau de focus thémés. Même composant de statut partout. Le CR se lit confortablement (65 à 75 caractères). Les libellés réels les plus longs tiennent sans casse. Tout en français.

### Axe 6. Deux thèmes, deux largeurs (10 %)

Clair et sombre soignés à égalité ; de 700 px à 1920 px, les deux beaux. Quatre rendus par écran : 700 clair, 700 sombre, 1920 clair, 1920 sombre.

- **3/10** : un thème est une inversion mécanique ou cassé (statuts illisibles, ombres noires sur fond noir, aplats éblouissants). À 700 px, défilement horizontal ou chevauchements. À 1920 px, une colonne étroite au milieu du vide, ou des lignes étirées sur toute la largeur.
- **6/10** : les deux thèmes tiennent, mais l'un est visiblement le parent pauvre (moins de caractère, contrastes limites). À 700 px, la page s'empile sans casse mais l'ordre de l'accueil se perd ou iZy rétrécit au point de ne plus dire son état. À 1920 px, mise en page agrandie sans recomposition.
- **9/10** : chaque thème a son réglage propre (couleurs de statut ajustées, profondeur adaptée), la direction garde son caractère dans les deux. À 700 px, l'accueil garde son ordre et iZy lisible, sans défilement horizontal. À 1920 px, la composition utilise la largeur et reste lisible de loin.

### Axe 7. Accessibilité (10 %)

Statut jamais lu à la seule couleur, contraste AA, tout au clavier, `prefers-reduced-motion` respecté, rien qui clignote. Familles de couleur des statuts conservées : vert OK, ocre PARTIEL, rouge PANNE et ECHEC, magenta A_VALIDER, bleu EN_COURS, orange TIMEOUT, ardoise ARRETE, gris INCONNU.

- **3/10** : focus invisible, ou des contrôles atteignables à la souris seulement. `prefers-reduced-motion` ignoré. Plusieurs textes sous 4,5:1. Des statuts ne se distinguent qu'à la couleur.
- **6/10** : parcours clavier complet, mais focus peu visible dans un thème ou ordre de tabulation illogique par endroits. `prefers-reduced-motion` coupe l'essentiel, pas tout. Un ou deux textes secondaires limites.
- **9/10** : en niveaux de gris, chaque statut reste lisible (libellé, forme ou pictogramme). Tous les textes à 4,5:1 au moins (3:1 pour les grands textes et les bords de contrôles), dans les deux thèmes. Parcours complet au clavier, ordre logique, focus visible et thémé, `Ctrl+K` ouvre la palette et `Échap` la ferme. Sous `prefers-reduced-motion`, les déplacements deviennent des fondus ou disparaissent. Le toast est annoncé (`aria-live`) et se ferme au clavier.

### Axe 8. Tenue sur 8 heures par jour (8 %)

L'onglet reste ouvert toute la journée, lu par fragments, par un utilisateur TDAH. On mesure la fatigue visuelle et le calme quand tout va bien. Test : une minute sans interaction, puis la liste des animations encore actives.

- **3/10** : mouvement permanent dans le champ de vision (fond animé, particules, néons qui pulsent, lignes de balayage). Grands aplats saturés ou contraste extrême sur toute la page. L'alerte de panne reste en avant-plan. Compteurs d'absence, séries ou messages qui culpabilisent.
- **6/10** : au repos, seul l'indicateur du run en cours bouge, mais un élément décoratif tourne aussi en boucle, ou un des thèmes fatigue (blanc pur ou noir pur sur grande surface, saturation hors statuts).
- **9/10** : au repos, ne bouge que ce qui porte une information (durée, étape), et plus rien quand aucun run ne tourne. Le toast part de lui-même, la panne se range dans sa zone. La couleur saturée est réservée aux statuts et à iZy ; les deux thèmes reposent l'œil. Son coupé par défaut. L'inbox zero se fête une fois, l'absence ne se compte pas.

### Axe 9. Complétude du livrable (8 %)

Liste de contrôle du brief :

1. Fichier unique et autonome au bon chemin (`<a-cockpit|b-immersif|c-jeu>/v<N>.html`), ressources externes conformes.
2. Accueil (`#accueil`) avec les quatre zones.
3. Run en direct (`#run`) : étapes réelles qui défilent (outil appelé, texte de l'agent), durée qui avance, bouton Arrêter.
4. Le même run terminé : statut posé, CR rendu, Rejouer, Continuer, Autoriser et continuer (permissions refusées).
5. Actions (`#actions`) : catalogue par fournisseur.
6. Lancement d'une action avec ses paramètres.
7. Planification : prochain passage, dernier résultat, passage manqué.
8. Historique (`#historique`) : recherche.
9. Filtres statut, fournisseur, période, et liste des runs.
10. Palette ouverte par `Ctrl+K`.
11. Bouton de bascule clair et sombre, en plus de `prefers-color-scheme`.
12. Données réelles de `donnees/`.
13. Au moins un événement simulé (fin de run ou arrivée d'une panne), avec toast et réaction d'iZy.

- **3/10** : cinq éléments ou plus absents, ou présents mais factices (bouton sans effet, filtre décoratif).
- **6/10** : deux ou trois éléments absents ou factices.
- **9/10** : les treize éléments présents et opérants. 10 si les cas limites sont traités en plus (filtre sans résultat, action sans planification, recherche vide).

## 2. Éliminatoires et plafonds

Un plafond borne la note globale, quel que soit le calcul pondéré. Plusieurs plafonds ne s'additionnent pas : le plus bas s'applique. Chaque plafond actif est nommé dans le rendu, avec l'endroit où il a été constaté. Le corriger lève le plafond au passage suivant.

| Constat | Effet sur l'axe | Plafond global |
|---|---|---|
| Un statut, sur un écran quelconque, ne se lit qu'à la couleur (test en niveaux de gris) | Axe 7 ≤ 3 | 55 |
| Données inventées : client, ticket, action, run, chiffre ou réplique d'iZy absents de `donnees/`, ou texte de remplissage. Tolérés : durée qui avance à partir de `startedAt`, temps relatifs calculés depuis l'instantané du 20 novembre 2026, événement simulé construit sur un run réel | Axe 9 ≤ 3 | 50 |
| Un des quatre écrans manquant | Axe 9 ≤ 4 | 60 |
| Deux écrans ou plus manquants | Axe 9 ≤ 2 | 40 |
| Clignotement continu : alternance visible/invisible, ou variation forte d'opacité ou de luminosité qui ne s'arrête pas | Axe 8 ≤ 2 | 60 |
| Flash de plus de trois éclairs par seconde (WCAG 2.3.1) | Axe 7 = 0 | 40 |
| `prefers-reduced-motion` ignoré entièrement | Axe 7 ≤ 4 | 70 |
| Un thème absent, ou pas de bouton de bascule | Axe 6 ≤ 3 | 65 |
| Familles de couleur des statuts changées (ex. PANNE en violet, OK en bleu) | Axe 7 ≤ 5 | 65 |
| Mécanique qui culpabilise : série, compteur de jours sans visite, reproche d'absence (PRD §4) | Axe 8 ≤ 3 | 70 |
| Voix pour iZy, ou son actif par défaut | Axe 8 ≤ 5 | 75 |
| Fichier qui ne s'ouvre pas, ou erreur JavaScript qui bloque la navigation | Axes non vérifiables à 0 | 30 |
| Script hors des CDN autorisés, version non figée, image distante | Axe 9 ≤ 5 | 75 |

## 3. Méthode de passage

### Avant d'ouvrir

1. Vérifier le chemin et la version du fichier.
2. Lire le code en entier une fois : ressources externes (`<script src`, `<link`, `url(http`, `<img src`), présence de `@media (prefers-color-scheme` et `@media (prefers-reduced-motion` (et `matchMedia` côté JS), animations infinies (`infinite`), libellés et chiffres affichés.
3. Recouper au moins dix données affichées avec `donnees/` : libellés d'actions, statuts, durées, coûts, causes, compte des CR non lus (`inbox.json`), prochains passages et passages manqués (`actions.json`), étapes (`etapes-run-en-cours.json`), CR (`run-termine.json`), répliques (`persona.json`). Instantané de référence : 65 runs, dont 1 EN_COURS, 18 OK, 18 PARTIEL, 12 PANNE, 10 ECHEC, 4 ARRETE, 2 INCONNU.

### Au rendu, si un outil de navigateur est disponible

4. Ouvrir le fichier (`file:///…`). Pour chacun des quatre écrans, capturer 700 px et 1920 px de large, en clair et en sombre. Le thème s'obtient par le bouton de bascule de la maquette ; l'émulation `prefers-color-scheme` sert de contrôle quand l'outil la permet (certains aperçus de fichiers locaux restent en clair : ce n'est pas la faute de l'artiste).
5. Test des deux mètres : capture de l'accueil à 1920 px réduite à 25 %. Noter ce qu'on lit sans zoom : agents au travail, volume en attente, panne oui ou non, prochain passage.
6. Test sans couleur : passer la page en niveaux de gris (`document.documentElement.style.filter = 'grayscale(1)'`) et vérifier que chaque statut présent se distingue encore.
7. Contrastes : relever par script les couleurs calculées et calculer le ratio pour le texte courant, le texte secondaire, un libellé sur sa pastille de statut et le texte de la bulle d'iZy, dans les deux thèmes.
8. Clavier : parcourir à la tabulation depuis le haut de l'accueil, ouvrir la palette par `Ctrl+K`, la fermer par `Échap`, passer d'un écran à l'autre, atteindre Arrêter et les trois actions du run terminé. Noter tout focus invisible ou piège.
9. Mouvement : déclencher l'événement simulé, chronométrer le toast, observer iZy et le rangement de la panne. Puis une minute sans interaction et relever `document.getAnimations()` : ce qui tourne encore, et si cela porte une information. Contrôler `prefers-reduced-motion` par émulation si l'outil le permet, sinon dans le code.
10. Dérouler le run en direct jusqu'à son état terminé, lancer une action avec paramètres, filtrer l'historique jusqu'à zéro résultat.

### Sans outil de navigateur

Mêmes contrôles par lecture du code : structure des écrans, feuilles de style des deux thèmes et des points de rupture, calcul des contrastes à partir des valeurs déclarées, gestionnaires clavier, règles d'animation. Le rendu le dit en tête (« jugé sur le code, non vu au rendu ») ; ce qui ne peut pas être vérifié est marqué « non vérifié » et ne reçoit pas le bénéfice du doute.

### Règles du jury

- Noter la maquette rendue, pas le texte d'accompagnement de l'artiste ni ses promesses pour la version suivante.
- Citer un lieu vérifiable pour chaque constat : écran, largeur, thème, et sélecteur ou zone (« #accueil, 700 px, sombre, zone pannes »).
- Formuler les améliorations dans la direction de l'artiste. Jamais « faire comme B », jamais une piste qui rapproche une maquette d'une autre direction.
- Ne pas récompenser la quantité : un écran de plus ne compense pas un accueil confus.
- À partir du deuxième passage, indiquer l'écart par axe avec la version précédente ; si le jury s'est trompé au passage précédent, il le dit et corrige.

## 4. Format du rendu

### Par concurrent

```
## <Lettre>, <direction> : v<N>, <note>/100 (<écart> depuis v<N-1>)

Conditions : <vu au rendu | jugé sur le code>, <outil>, <largeurs et thèmes vus>.
Plafond actif : <aucun | constat, lieu, plafond>.

| Axe | Note | Justification (une ligne, lieu cité) |
|---|---|---|
| 1. Diagnostic (16 %) | x/10 | … |
| 2. Accueil (14 %) | x/10 | … |
| 3. iZy (10 %) | x/10 | … |
| 4. Direction (12 %) | x/10 | … |
| 5. Craft (12 %) | x/10 | … |
| 6. Thèmes et largeurs (10 %) | x/10 | … |
| 7. Accessibilité (10 %) | x/10 | … |
| 8. Tenue 8 h (8 %) | x/10 | … |
| 9. Complétude (8 %) | x/10 | … |
| **Pondéré** | **xx/100** | <calcul, puis plafond s'il y en a un> |

Forces à garder (3 à 5) :
- <ce qui marche, où, pourquoi c'est à garder>

Axes d'amélioration, par gain attendu décroissant (3 à 5) :
1. <problème constaté, lieu> → <ce qu'il faut obtenir> (axe n, gain estimé +x points sur 100)

Recommandation : <continuer à pousser | peut s'arrêter là>, parce que <argument>.
```

« Peut s'arrêter là » suppose une note de 80 au moins, aucun axe sous 6, aucun plafond actif, et des améliorations restantes qui ne rapporteraient pas plus de 5 points. Sinon, « continuer à pousser ». Au passage final, la recommandation dit si la direction peut servir telle quelle de base à la réécriture de `DESIGN.md`.

### Classement comparatif

```
## Classement, passage <n>

| Rang | Concurrent | Note | Écart | En une phrase : ce que cette direction apporte à Arnaud |
|---|---|---|---|---|
| 1 | … | xx | … | … |
| 2 | … | xx | … | … |
| 3 | … | xx | … | … |
```

Puis trois à cinq lignes au plus : où l'écart se joue (quels axes), ce qu'Arnaud devrait regarder lui-même pour trancher (par exemple l'accueil à 700 px en sombre, ou l'arrivée d'une panne), et les plafonds qui faussent le classement. Le classement dit la qualité des maquettes ; le choix de la direction reste à Arnaud.
