# Artiste C, Jeu vidéo : partis pris

## v1 (20 novembre 2026)

**Monde** : le QG d'iZy. Un HUD de jeu d'action ou de RPG, posé sur une grille de carte. iZy est le personnage, les runs sont des missions, la boîte CR est le butin à rendre. Le vocabulaire produit reste visible (run, CR, action, statut) ; le jeu passe par la forme : panneaux à coins coupés, jauges segmentées, compteurs de ressources, retours visuels ponctuels.

**Signature** : la jauge segmentée. Une jauge de 45 segments (1 par minute du délai réel `timeoutMs`) pour le run en cours, une barre de butin (un segment par CR non lu, couleur du statut), des barres de répartition par jour dans l'historique, une jauge de recharge (dernier déclenchement → prochain passage) dans la planification. Toutes viennent des données.

**Palette** : sol indigo de nuit (sombre) ou bleu-gris de jour (clair), grille fixe à 40 px. Marque sarcelle (teinte 192-198), choisie hors des familles de statut. Familles de statut conservées (vert, ocre, rouge, rouge-rose pour ÉCHEC, magenta, bleu, orange, ardoise, gris), réglées séparément par thème. Contrastes mesurés AA dans les deux thèmes (libellés de statut sur leur pastille : 5,3 à 8).

**Typo** : Oxanium (titres, compteurs, libellés de HUD en capitales), Barlow (texte courant, chiffres tabulaires), JetBrains Mono (outils, arguments, minuteur, codes : seulement pour des données).

**Statuts** : pastille à coin coupé, pictogramme dessiné propre à chaque statut (coche, demi-disque, triangle, octogone, losange, lecture, sablier, carré, cercle pointillé) et libellé. Lisible en niveaux de gris.

**iZy** : un petit robot volant en SVG, visière d'écran. Quatre états lisibles par la forme, pas seulement la couleur :
- calme : yeux en pilules, bras le long du corps ;
- au travail : yeux carrés, bras qui tiennent une tablette où s'affiche le dernier outil appelé (donnée réelle), corps penché ;
- inquiet : yeux ronds, sourcils relevés, goutte, antenne tordue, « ! », bras vers le visage ;
- content : yeux en accents circonflexes, bras levés, étincelles.
Grand sur l'accueil avec bulle (cliquer pour enchaîner les répliques), petit dans la barre du haut ailleurs, et dans chaque toast. Répliques tirées de `persona.json`, variables remplies (action, durée, coût, n CR). Aucune animation en boucle : rebond, anneau ou confettis une seule fois par événement.

**Densité** : accueil à quatre zones avec un gros compteur chacune (1 en mission, 14 à relire, 2 pannes, 12:45 prochain passage) pour la lecture de loin ; compteurs repris dans la barre du haut sur tous les écrans à partir de 1120 px. Ligne de run : statut, action, une ligne de cause, âge.

**Événements simulés** (bas de l'accueil et palette) : arrivée d'une panne (run réel Datadog du 18/11, vignette rouge unique, toast `role=alert`, iZy inquiet 9 s puis retour) et fin de run OK (run-termine.json, iZy content). Arrêter (double clic de confirmation), Lancer (validation du motif), Tout marquer lu (inbox zero fêtée une fois) sont opérants.

**Choix discutables à surveiller** : le run terminé montré est celui de `run-termine.json` (brief matinal), pas le refinement en cours, faute de données ; « Autoriser et continuer » est affiché indisponible avec la raison réelle (`seul un run A_VALIDER s'autorise`). Grille de fond fixe : à revoir si le jury la juge fatigante.

**Pistes v2** : pousser le personnage (iZy plus expressif, états intermédiaires), donner à Actions un vrai « tableau de missions » (difficulté ? non : rien d'inventé), un écran de fin de mission plus marqué, vérifier la lecture à 25 %.

## v2 (20 novembre 2026), après le passage 1 du jury (79,4/100)

Livrable : `v2.html` (v1 inchangée). Fichiers de travail dans `travail/` (source, script de construction, captures).

1. **Le HUD sort de l'accueil (axes 4 et 1)**. Fait.
   - #run en direct : barre de mission pleine largeur (statut, ticket, minuteur 64 px, Arrêter, jauge d'une case par minute, compteurs étapes, appels d'outil, rapports d'agent, heure du délai). Le déroulé devient un **journal de mission** : chaque appel d'outil a une case d'objet (pictogramme) et une famille factuelle déduite du nom de l'outil (Lecture Jira, Exploration, Commande, Lecture, Écriture, Équipement, Sous-agent) ; le texte de l'agent est une boîte de dialogue « Agent · rapport ». La dernière entrée porte « dernière action ». À droite, un **inventaire** en cases d'objet avec quantités, et la répartition par famille ; la case de l'outil qui vient d'être appelé s'allume une fois.
   - Run terminé : **écran de fin de mission**. Titre « Mission terminée », tampon du verdict posé une fois à l'ouverture, iZy content en grand, réplique `run_ok`, ligne de rejeu PANNE 11:05 → OK 11:09 (données réelles), quatre cartes de bilan (durée, coût, modèle, permissions refusées), « Rapport de mission » et « Et ensuite » (Rejouer, Continuer, Autoriser et continuer avec sa raison).
   - #historique : **tableau des missions**. Sept tuiles de statut cliquables servent de filtres ; leur compteur suit la recherche, le fournisseur et la période. Lignes groupées par jour (barre de répartition par jour), fournisseur en pastille, durée en barre relative à la mission la plus longue de la liste.
2. **Zone Pannes (axe 2)**. Fait. Non vide : titre « Alerte pannes » avec pictogramme, bord et liseré rouges, fond teinté, bande de danger hachurée fixe (aucune animation). Vide : état « Secteur calme » vert, explicite. Les données du 20/11 contiennent 2 pannes : l'état calme existe dans le code mais ne s'affiche pas avec elles.
3. **Toast (axe 5)**. Fait. Déplacé en bas à gauche ; vérifié par script à 1920×1080 et 1600×900 : il ne couvre plus ni minuteur ni compteur.
4. **Finitions (axe 5)**. Fait. Champ de recherche avec icône visible et bordure entière (coins coupés retirés des champs) ; colonne Fournisseur alignée ; bloc « STATUT: OK » en monospace remplacé par une pastille de verdict ; boutons et unités en casse normale, capitales espacées réservées aux libellés courts (pastilles, titres de zone, onglets). Grille de fond adoucie (fondu vers le bas).
5. **Lignes « À relire » (axe 1)**. Fait. Au repos : statut, titre, âge. La cause passe en info-bulle et reste lue par les lecteurs d'écran ; le bouton « Lu » apparaît au survol ou au focus clavier (toujours visible sur écran tactile).

Non traité : l'écran Actions garde sa forme v1 (tuiles de missions et panneau Lancer), faute de retour du jury qui le vise.

## v3 (20 novembre 2026), après le passage 2 du jury (82,8/100)

Livrable : `v3.html` (v1 et v2 inchangées). Source et captures dans `travail/`.

1. **#run : la dernière action en haut (axe 1)**. Fait, vu au rendu à 1920 et 700. La barre de mission porte désormais une ligne « Dernière action » : case d'objet, famille, outil en grand, argument court et âge qui avance à la seconde (« il y a 6 s ») ; elle s'allume une fois à chaque nouvel appel. Le journal de mission est inversé : plus récent en haut, avec la mention « Plus récent en haut ». Vérifié par script : de nouvelles étapes arrivent en tête et la ligne « Dernière action » suit.
2. **#actions repris en tableau des missions (axe 4)**. Fait, vu au rendu à 1920 et 700.
   - **Minuteurs de recharge** en tête de page : une carte par mission planifiée, compte à rebours en grand (1 h 24, 3 j…), jauge de recharge à 12 cases (temps écoulé depuis le dernier déclenchement de la tâche, `lastTaskRunAt`), dernier résultat, passage manqué en plaque orange avec son code. Six cartes sur une ligne à 1920, deux colonnes à 700. Quand la recharge n'est pas mesurable, la carte le dit (cloud, ou aucun déclenchement relevé).
   - **Cartes de mission** : case d'objet selon le runner, exécutant (agent ou skill), paramètres, compte à rebours si planifiée, dernier rapport.
   - **Ordre de mission** à la place du panneau Lancer : plaque d'en-tête, exécutant, dernier rapport, recharge, « Paramètres de mission », bouton « Lancer la mission ».
3. **Zone Pannes lisible à 25 % (axe 2)**. Fait, vu au rendu. En alerte, l'en-tête devient une plaque rouge pleine (« Alerte pannes » et le chiffre en clair), suivie de la bande hachurée ; le fond du panneau prend la teinte de panne du thème. Le mélange de couleurs qui virait au violet en clair est remplacé par la teinte de panne. Rien n'est animé.
4. **Finitions (axe 5)**. Fait. La pastille Fournisseur de #historique était décalée par une collision de classe (`.prov` des Actions lui ajoutait une marge basse de 22 px) ; corrigé et mesuré : centrée dans sa ligne. Les arguments du journal sont abrégés : chemins réduits à leurs deux derniers segments (y compris avec espaces), noms d'outils MCP réduits à leur nom ; l'argument complet reste en info-bulle. Les lignes « À relire » à 700 px ont une colonne de statut fixe : les titres s'alignent.
