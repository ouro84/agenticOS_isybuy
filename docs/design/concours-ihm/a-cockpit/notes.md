# Artiste A, Cockpit : partis pris

## v1 (20 novembre 2026)

### Principe directeur

**Cockpit sombre** (le « dark cockpit » des avions de ligne) : un voyant ne s'allume que s'il a quelque chose à dire. Quand tout va bien, la planche est éteinte et calme ; une panne, un agent au travail, un CR à relire allument chacun leur voyant. C'est la réponse à « calme quand tout va bien » et à la tenue sur 8 heures.

### Signature

- **L'annonciateur** en tête de l'accueil : cinq voyants rectangulaires dans l'ordre imposé (Au travail 1/3, À relire, À valider, Pannes 24 h, Prochain passage). Allumé = aplat de la couleur de statut, chiffre condensé de 52 à 64 px ; éteint = vitre sombre, chiffre gris. C'est le test des deux mètres.
- **La bande « Aujourd'hui »** (enregistreur de vol) sous le run en cours : axe 09:00 → maintenant, un repère à pictogramme par run du jour, barre de durée, trait « maintenant ».
- **La route des prochains passages** : waypoints verticaux, le prochain en cyan.
- **Le pré-vol** dans le formulaire de lancement : trois voyants (paramètres valides, créneau libre sur 3, planification).
- Arrêter = interrupteur gardé : premier clic arme (« Confirmer l'arrêt »), second clic coupe.

### Palette

- Jour : peinture de planche gris-bleu (`oklch(93.6% 0.009 250)`), panneaux presque blancs, encre marine. Voyant « info » (À relire) = plaque marine allumée.
- Nuit : bleu-graphite profond (`oklch(16.5% 0.02 256)`), jamais noir pur. Voyants allumés clairs avec chiffres sombres.
- Accent cyan (`oklch(46% 0.1 218)` / `oklch(82% 0.11 205)`) réservé à l'interactif, au focus, au « maintenant » et au prochain passage ; il reste distinct du bleu EN_COURS (teinte 258-260).
- Statuts : familles gardées (vert OK, ocre PARTIEL, rouge PANNE, rouge-carmin ECHEC, magenta A_VALIDER, bleu EN_COURS, orange TIMEOUT, ardoise ARRETE, gris INCONNU), réglées par thème. Chaque statut a un pictogramme de forme propre (cercle coché, demi-disque, triangle, octogone barré, sablier, losange, anneau-lecture, carré, point d'interrogation) + libellé : lisible en niveaux de gris.
- Contrastes mesurés au rendu (canvas) : tous les couples texte/fond ≥ 4,6:1 dans les deux thèmes, y compris chiffres sur voyants allumés.

### Typographie

- **Archivo** variable (axes largeur 62-125 et graisse) : condensé 70-80 % pour les chiffres d'instrument et les légendes en capitales espacées (gravure de panneau), largeur normale pour le texte courant, élargi 118 % pour la marque. Chiffres tabulaires partout.
- **IBM Plex Mono** seulement pour ce qui est du code ou de la mesure brute : arguments d'outils, identifiants, horodatages du déroulé.
- Pas de surtitre au-dessus des titres : les légendes de voyants sont sur l'instrument lui-même.

### iZy

Un instrument rond à un œil, cadran gradué de 60 traits.
- Calme : paupière baissée (deux courbes), gris.
- Au travail : œil en amande ouvert, pupille bleue ; **une graduation s'allume par étape** du run (données, pas décor) ; la pupille jette un coup d'œil à chaque nouvelle étape.
- Inquiet : œil rond, petite pupille, sourcils relevés, secteur d'alarme rouge en haut du cadran, légère inclinaison.
- Content : œil en arc vers le haut, cadran plein vert.
- Grand (170-290 px) à l'accueil avec bulle d'une phrase ; ailleurs, pastille de 34 px dans la barre haute avec la réplique (texte masqué sous 1100 px), et petit cadran dans la fiche du run.
- Répliques tirées de `persona.json`, variables remplies (action, durée, coût). Panne : veine GLaDOS (« … a rencontré un obstacle. L'obstacle a gagné. »).

### Densité

Ligne de run : statut (puce picto + libellé), action, âge, cause sur une ligne tronquée. Le détail est à un clic (historique dépliable). Accueil : 3 colonnes à partir de 1360 px (Au travail + iZy | À relire | Pannes puis Prochains passages), 2 colonnes jusqu'à 900, 1 colonne en dessous ; l'ordre reste 1-2-3-4.

### Mouvement

Une fois par événement : allumage d'un voyant (0,9 s), arrivée d'une panne dans sa zone (1,6 s), étape qui entre dans le déroulé, toast (part seul après 7 s, pause au survol ou au focus). Aucune animation infinie. Au repos ne bougent que la durée et l'horloge. `prefers-reduced-motion` : tout devient instantané, le toast en fondu.

### Données et simulation

Horloge de maquette partant de 11:20:00 (Paris) le 20 novembre, en temps réel ; vitesse ×10 sur l'écran Run. Les étapes du run en cours apparaissent à leur heure réelle. Événements rejoués (runs réels) : la panne « État du brief matinal » de 11:05 (jouée d'office 4 s après l'ouverture) et sa relance OK de 11:09. Le brief matinal n'a pas de `nextRunAt` : prochain passage déduit de « lun, mer, ven 6h52 » (lundi 23 novembre 6:52).

Écran Run « terminé » : `run-termine.json` est un autre run que celui en cours (État du brief matinal, OK). Je ne fabrique pas de CR pour le refinement : l'onglet « Terminé, avec son CR » montre ce run réel ; le run en cours, lui, se termine par Arrêter (statut ARRETE). « Autoriser et continuer » est grisé avec la raison réelle (`authorizable.reason`).

### Fabrication

Gabarit et script d'injection des données (v1 : bloc-notes de session ; depuis v2 : `_src/`). Le livrable est autonome.

### Points faibles connus (à reprendre en v2)

- Actions : le catalogue reste une grille de modules assez classique ; la langue cockpit y passe surtout par les voyants de dernier résultat et le pré-vol.
- Le run terminé n'est pas « le même run » que l'en-cours (limite des données).
- À 700 px, la zone Pannes arrive loin sous la pliure (l'annonciateur la résume en haut).
- À 1920×1080, le dernier waypoint frôle la pliure.
- Vérifié au rendu dans l'aperçu (instantané `data:`), pas dans un vrai onglet `file://` ; émulation `prefers-color-scheme` et `prefers-reduced-motion` non testées au rendu (aperçu forcé en clair), seulement le bouton et le code.

## v2 (20 novembre 2026), après le passage 1 du jury (76,0/100)

Fabrication : tout est dans `a-cockpit/_src/`. `make.py` repart de `v1.base.html` (gabarit de la v1), applique `patch_v2a.py`, `patch_v2b.py` et `patch_v2c.py`, puis `build.py` injecte les données et écrit `v2.html`. `v1.html` n'est pas touché.

Réponse aux axes d'amélioration du jury, par ordre de gain :

1. **Run, Actions et Historique retombaient dans le générique** : fait.
   - Run : une rangée de quatre instruments sous l'en-tête. Étapes : barre de 24 segments, un par étape. Dernier signe : chrono depuis la dernière étape, avec une jauge graduée sur 5 min. Outils appelés : barres par famille d'outil. Coût : voyant éteint jusqu'à la fin. Le déroulé devient un « Enregistreur » : axe horaire du run avec un trait par appel d'outil, un repère par message de l'agent et le trait « maintenant ». Le run terminé a sa propre rangée : verdict de l'agent, durée, coût, et « Permissions refusées » en voyant éteint à 0.
   - Actions : le catalogue devient un panneau de commandes. Une baie par fournisseur, avec une plaque d'en-tête. Chaque ligne porte un voyant de dernier résultat (picto), le libellé, une plaque de runner (CLAUDE, SCRIPT, CLOUD), le nombre de paramètres et le prochain passage ou « à la demande ». Le tableau de planification devient une carte des passages : un couloir par tâche sur 15 jours, du 16 au 30 novembre, avec le dernier résultat, le passage manqué (drapeau, code 0xC000013A), le prochain passage et le trait « maintenant ». Bouton Lancer « armé » quand le pré-vol est vert.
   - Historique : les filtres de statut deviennent des voyants qui s'allument quand ils sont actifs. Fournisseur et période passent en sélecteurs segmentés. Nouveau « Relevé » : une colonne par jour d'activité (21 jours), une case à pictogramme par run, empilée du plus ancien au plus récent. Les cases hors filtre s'éteignent, un clic ouvre la ligne. La liste prend un en-tête de colonnes gravé et des chiffres condensés.
2. **iZy ne disait son état que par la couleur** : fait. Le visage porte maintenant sourcil, œil et bouche, et les trois changent de forme selon l'état. Calme : paupière mi-close, bouche détendue. Au travail : œil ouvert, pupille tournée vers le travail, sourcil droit, bouche plate. Inquiet : œil rond, petite pupille, sourcil haut, bouche tremblée, tête inclinée. Content : œil en arc, grand sourire. Traits plus épais dans la pastille de 36 px de la barre, pour rester lisible. L'arc d'alarme rouge est retiré : l'expression suffit.
3. **« À relire » alignait 13 lignes avec leur cause** : fait. Au repos, chaque ligne garde statut, titre et âge ; la cause n'apparaît qu'au survol ou au focus.
4. **Craft** : fait.
   - Le filet sous le run terminé disparaît : le pied de CR est refait dans le panneau.
   - Dans le déroulé, le nom d'outil passe en proportionnel. L'argument reste en mono dans une colonne bornée (62 caractères) : chemins réduits à leurs deux derniers segments, commandes réduites au nom de l'exécutable.
   - Le catalogue n'est plus une grille de cartes identiques.
   - Contrôle impeccable « border-accent-on-rounded » : plus aucune bordure d'accent sur un élément arrondi. Le prochain passage est une pastille pleine, le repère de la carte un disque plein, la sélection un fond seul, l'onglet courant a son bas droit, et les règles v1 inutilisées sont retirées.
5. **Voyants allumés en régime normal** : fait. « À relire » ne s'allume plus au simple fait d'avoir des CR non lus. Il faut un CR en attente depuis plus de `oubli_jours` (3 j, `persona.json`) ou une proposition. Sinon : chiffre gris, « aucun en retard ». Dans l'instantané, deux CR ont J+3 et J+10 : le voyant reste donc allumé, à juste titre, avec « 2 en attente depuis plus de 3 j ». En sombre, ce voyant n'est plus un aplat presque blanc mais une plaque acier (`oklch(76% 0.045 240)`).

Vérifié au rendu (onglet dédié, instantané `data:`) : Run en direct et terminé à 1920 en sombre et en clair ; Actions (panneau, carte des passages) à 1920 en clair ; Historique à 1920 en clair et à 700 en sombre ; accueil à 1920 en sombre ; les quatre états d'iZy côte à côte, grand et petit. Aucun défilement horizontal à 700 sur les quatre écrans. Filtre PANNE : 12 runs, 52 cases éteintes. Aucune erreur de console.

Reste faible :
- À 700 px, les cases du relevé sont petites (environ 11 px) : le pictogramme y est à peine lisible, la liste dessous prend le relais.
- Le run terminé reste un autre run que celui en cours (limite des données).
- L'émulation `prefers-reduced-motion` et le parcours clavier réel n'ont pas été rejoués au rendu.

## v3 (20 novembre 2026), après le passage 2 du jury (84,0/100)

Fabrication : `_src/make3.py` repart de `v1.base.html`, applique les passes v2 (`patch_v2a/b/c.py`), puis `patch_v3.py`, et écrit `v3.html`. `v1.html` et `v2.html` ne sont pas touchés (empreintes md5 vérifiées avant et après). `_src/dark.css` porte désormais les réglages de nuit de la v3 : relancer `make.py` donnerait une v2 avec ces couleurs.

Réponse aux axes du jury, par ordre de gain :

1. **Trait pleine largeur sous les écrans courts (anneau de focus de `main#main`)** : fait. `main` reçoit toujours le focus à chaque changement d'écran (accessibilité), mais `main:focus` et `main:focus-visible` n'ont plus d'anneau. Vérifié au rendu : focus actif sur `main`, `outline: none`, plus de trait sous « Terminé, avec son CR » à 1920 en sombre.
2. **Étape mise en avant répétée en tête de liste, liste restée journal** : fait. La dernière étape devient un instrument : voyant bleu, numéro d'étape, nom d'outil en grand chiffre condensé, « via » le connecteur, argument court, heure exacte en grand et âge qui avance. La liste « Étapes précédentes » ne la répète plus : elle commence à l'étape d'avant, sur une ligne compacte par étape, avec un en-tête gravé (« 8 + démarrage »). Vérifié à 1920 en sombre et à 700 en clair.
3. **iZy « inquiet » remplaçait l'œil par une cible rouge** : fait. L'œil reste une amande, grande ouverte, avec une pupille rétrécie. Le sourcil haut, la bouche tremblée et l'inclinaison portent l'inquiétude. Vérifié au rendu en grand (160 px) et à 36 px, à côté des trois autres états.
4. **Plaques de nuit éblouissantes** : fait. En sombre, le bleu EN_COURS passe de L 76 à L 70 (voyant « Au travail », grand voyant du run, segments). Le voyant « À relire » passe à une plaque acier L 70. Les en-têtes de baie d'Actions deviennent une plaque sombre (`--plate`, L 30) à texte clair. Contrastes mesurés au rendu, en sombre : bleu sur panneau 6,65:1, texte sur voyant bleu 7,11:1, À relire 7,07:1, en-tête de baie 10,73:1.
5. **Cases du relevé illisibles à 700 px** : fait. Sous 900 px, le relevé regroupe par semaine (colonne datée du lundi) : 8 colonnes au lieu de 21, cases de 20 px, trois par rangée. Il repasse par jour au-dessus de 900 px (écoute de `matchMedia`). Vérifié à 700 en sombre, sans défilement horizontal.

Reste faible :
- Le run terminé reste un autre run que celui en cours (limite des données).
- Le grand voyant OK du run terminé reste la plaque la plus claire de la nuit (vert L 80) : je ne l'ai pas baissé.
- `prefers-reduced-motion` n'a pas été rejoué au rendu pour les ajouts de la v3. La nouvelle entrée de l'instrument « dernière étape » utilise l'animation `stepin`, déjà couverte par le bloc `reduce` global.
