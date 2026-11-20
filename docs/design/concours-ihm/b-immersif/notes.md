# Artiste B, Immersif : partis pris

## Monde

Un lecteur de musique. Coquille en trois panneaux arrondis posés sur un fond plus sombre : bibliothèque à gauche (les actions comme des playlists), scène au centre, **lecteur en bas** qui tient le run en cours comme un morceau qui joue (iZy en pochette, étape courante en sous-titre, bouton Arrêter rond, barre de temps écoulé sur temps alloué). Le lecteur reste sur les quatre écrans : c'est là qu'iZy reste visible et parle hors de l'accueil.

- Chaque action a sa **pochette** générée (SVG, graine = identifiant de l'action, palette = fournisseur : AgentPO violet, rose, sable ; specsReader sarcelle ; brief-matinal or, rose, prune). Rien d'inventé : c'est un visuel d'identité, pas une donnée.
- **Teinte d'ambiance** (`--mood-h`) qui colore le haut de chaque écran : bleu quand un agent travaille, violet au calme, rouge à l'arrivée d'une panne, vert quand iZy est content. Sur l'écran Run terminé, la teinte suit le statut du run.
- Écran Run en direct = vue « paroles » : les étapes réelles défilent à leur heure réelle, l'étape courante en surbrillance, les textes de l'agent en grand.
- Historique = liste de morceaux (pochette, titre, statut, cause, date, durée, coût, point non lu).

## Palette

Clair : papier chaud `oklch(98.2% .005 75)`, panneaux blancs, ombres teintées violet. Sombre : encre violette `oklch(16.5% .024 280)`, pas de noir pur. Accent iZy : violet 292 (49 % en clair, 74 % en sombre). Statuts repris de DESIGN.md (familles imposées, contrastes AA vérifiés au script dans les deux thèmes, tous ≥ 5,5:1 pastille sur fond doux).

## Typographie

Bricolage Grotesque (titres, compteurs, gros chiffres statiques) + Instrument Sans (interface). Bricolage n'a **pas** de chiffres tabulaires : les durées qui défilent et les heures sont en Instrument Sans 700 (`.big-time`, `.up .t`, `.sch-next`). Cascadia Mono seulement pour les clés, paramètres et arguments d'outils.

## iZy

Boule violette à halo. Quatre silhouettes distinctes sans couleur : calme (yeux clos, sourire), au travail (casque audio, yeux ouverts tournés vers le run, égaliseur de trois barres qui bouge seulement s'il y a un run), inquiet (couronne de pointes, yeux ronds, sourcils, goutte), content (yeux en arcs, grand sourire, joues, étincelles). 280 px à l'accueil (156 px à 700 px), 56 px dans le lecteur, 30 px dans la marque. Répliques de `persona.json` uniquement, variables remplies.

## Densité

Accueil : une carte par run en cours (6 informations), étagère de pochettes pour « À relire » (titre, statut, âge, fournisseur), lignes de panne avec cause sur une ligne. Ordre : scène (iZy + au travail + prochain passage) → À relire → Pannes (à droite de l'étagère dès 1500 px) → À venir.

## Choix d'honnêteté sur les données

- Horloge de la maquette : 20 nov. 2026, 10:21:00 UTC, puis temps réel. Les étapes du run en cours apparaissent à leur horodatage réel (les 8 dernières arrivent dans les deux premières minutes).
- Run terminé avec CR complet = `run-termine.json` (État du brief matinal) ; les autres runs terminés montrent leur cause et disent que le CR n'est pas dans l'instantané.
- « Autoriser et continuer » actif seulement si la cause du run dit qu'une permission a été refusée (ex. product-spec, specs-reader-ticket, product-recette) ; sinon désactivé avec la raison des données.
- Simulations (panne, fin de run, lancement) construites sur des runs réels et marquées « simulé ».

## Pistes pour v2

- Deux runs en cours : la seconde carte pourrait être compacte pour garder « À relire » au-dessus de la ligne de flottaison à 1080 px.
- À 1920 × 1080, « À venir » reste sous la ligne de flottaison (le prochain passage est rappelé dans l'en-tête de la scène).
- Pochettes : varier davantage les motifs (beaucoup de grands disques).
- Historique : regroupement par jour façon album, et vue « réécouter » d'un run terminé.
- Source et scripts de reconstruction : `_build/v1.src.html`, `_build/inject.py`, `_build/patch.py`.

## v2 (retour du jury, passage 1 : 80,2/100)

Construite par `_build/patch_v2.py` (v1.src.html + remplacements, rejouable) ; `v1.html` inchangé.

1. **Égaliseur en boucle (axe 8)** : fait. Plus aucune animation `infinite` dans le fichier. Les trois barres restent immobiles et battent une fois (0,9 s) quand une étape arrive ; la carte « étape courante » reçoit en même temps un liseré bleu qui s'efface en 1,1 s. Au repos, `document.getAnimations()` ne contient plus que la transition de largeur de la barre de temps (information). Rien sous `prefers-reduced-motion`.
2. **Pochettes trop lourdes, « À venir » sous la ligne (axe 2)** : fait. « À relire » passe d'une étagère de grandes pochettes à des tuiles compactes (pochette 64 px, titre, statut, âge) : 8 CR visibles à 1920 au lieu de 4,5, 6 à 700 px, lien « Voir les 14 CR non lus » qui ouvre l'historique filtré. Scène resserrée (iZy 236 px à 1920). Zone Pannes alourdie : fond plus teinté, bord 1,5 px, triangle de 30 px devant le titre, compteur à 52 px ; vert calme quand il n'y a aucune panne ; 3 lignes à 1920 avec « Tout voir ». À 1920 × 1080, les quatre zones tiennent désormais dans le premier écran, « À venir » sur une rangée de 5.
3. **Couleur saturée partout (axes 8 et 1)** : fait. Pochettes à 40 % de saturation dans la bibliothèque, l'historique, la file du direct, la palette, « À venir » et « Planifié » ; 60 % dans les tuiles et le catalogue, pleines au survol ; pleines sur la scène, le direct et la page d'album.
4. **Passage manqué caché, code brut (axe 5)** : fait. Bandeau en tête de « Planifié » : « Passage manqué : Préparation de la fin de sprint, lun. 16 nov. à 12:45 », la cause en mots (tâche interrompue en cours de route, arrêt par Ctrl+C ou fermeture de sa console) et le prochain passage. Le code `0xC000013A` ne reste qu'en info-bulle, partout.
5. **Panne simulée sans marque (axe 9)** : fait. Étiquette « simulé » dans la zone Pannes et sur la tuile « À relire ».

Reste faible : titres des tuiles coupés à deux lignes à 1920 (4 colonnes) ; la rangée « À venir » est serrée à 1920 ; deux runs en cours repoussent encore les zones 2 à 4.

## v3 (retour du jury, passage 2 : 88,0/100)

Décision : pousser une v3 courte. Les quatre retouches demandées sont locales (CSS et quelques lignes de gabarit) et ne touchent ni au lecteur, ni à iZy, ni à l'ordre de l'accueil. Construite par `_build/patch_v3.py` (v2.src.html + remplacements, rejouable) ; v1 et v2 inchangées.

1. **Grille « À relire » cassée par la tuile simulée, titres coupés (axe 5)** : fait. « simulé » remplace l'âge sur la ligne du statut (ligne sans retour). Les titres ont trois lignes à 14 px, la colonne de « À relire » est élargie à 1920 (2,25 fr contre 1 fr pour Pannes) et la pochette des tuiles passe à 52 px. Mesuré au rendu à 1920 : 8 tuiles visibles, aucun titre tronqué.
2. **Toute la page vire au rouge (axe 8)** : fait. La page garde la teinte de l'état de fond (au travail ou calme) ; seule la scène (iZy et en-tête) prend la teinte d'une réaction. La carte du run en cours garde aussi la teinte de fond. La teinte inquiète passe par le magenta (245 vers 388) au lieu de traverser le vert.
3. **Catalogue dominé par les pochettes (axes 8 et 1)** : fait. Le catalogue de #actions passe en tuiles compactes (pochette 64 px, dernier statut, runner, paramètres, planifiée). La grande pochette reste réservée à la page d'album.
4. **Toast qui recouvre « À venir » (axe 5)** : fait. Dès 1024 px, le toast se pose sur la partie droite du lecteur, sur une seule ligne avec son bouton. À 700 px, il reste au-dessus du lecteur, la seule place libre.
En plus : la note du Planificateur monte dans l'en-tête de « À venir » à 1920, pour que la zone tienne dans le premier écran.

Vérifié au rendu : accueil à 1920 en sombre et en clair pendant la panne simulée (teintes mesurées : page 245, scène 388, carte 245 ; bas de « À venir » au bord du premier écran), catalogue à 1920 en sombre, accueil et toast à 700 en clair. La console est restée sans erreur.
Reste faible : les deux rangées de tuiles n'ont pas la même hauteur quand un titre prend trois lignes, et deux runs en cours repoussent encore les zones 2 à 4.
