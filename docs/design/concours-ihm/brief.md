# Concours de maquettes : refonte de l'IHM d'AgenticOS

Brief commun aux trois artistes et au jury. Issu du grilling du 20 novembre 2026 avec Arnaud (issue #24).

## Le produit en bref

Lire d'abord `PRODUCT.md` à la racine du dépôt : qui est Arnaud, la boucle du produit (lancer → suivre en direct → relire le CR → valider ou relancer), le vocabulaire, les statuts, les principes, l'accessibilité.

`DESIGN.md` décrit le monde actuel, « La loge ». Arnaud le juge peu attirant : c'est un **contre-exemple**, pas une base. L'interface actuelle tourne sur `http://127.0.0.1:4680` si le serveur est lancé ; la regarder pour savoir ce qu'il ne faut plus faire.

## Le diagnostic d'Arnaud

- Les écrans ne donnent pas l'information utile **à l'instant T**.
- L'interface manque de **vie** : rien ne dit que des agents travaillent pour lui en ce moment.
- **Trop dense, trop de texte.**
- **Pas assez de caractère** : on la confondrait avec n'importe quel back-office.

## Ce qui est décidé

- **Refonte complète** : nouvelle direction visuelle, DESIGN.md sera réécrit d'après la direction gagnante.
- **On garde** : le fonctionnel (écrans, actions, statuts), les **familles de couleur des statuts** que l'œil d'Arnaud a apprises (vert OK, ocre PARTIEL, rouge PANNE et ECHEC, magenta A_VALIDER, bleu EN_COURS, orange TIMEOUT, ardoise ARRETE, gris INCONNU), la palette `Ctrl+K`, iZy (nom, persona, états), l'accessibilité.
- **Usage réel** : l'onglet reste ouvert **toute la journée**. On le lit souvent **de loin** et par fragments, quand un run finit ou entre deux tâches.
- **Thème** : suit le réglage du système. Clair et sombre soignés **à égalité**.
- **Largeur** : de la moitié d'un écran de portable (environ 700 px) au plein écran externe (1920 px). Les deux doivent être beaux.
- **Accessibilité** : `prefers-reduced-motion` respecté, contraste AA, tout faisable au clavier. Un statut ne se lit jamais à la seule couleur. Rien ne clignote en continu (profil TDAH).
- **Polices** : libres. Elles seront hébergées en local ensuite ; dans la maquette, Google Fonts est permis.

## L'accueil

Ordre de lecture imposé, de haut en bas ou par poids visuel :

1. **Ce qui tourne maintenant** : quels agents travaillent, où ils en sont, depuis combien de temps.
2. **Ce qui m'attend** : CR non lus et propositions à valider, par urgence.
3. **Les pannes** : une zone dédiée aux runs PANNE, ECHEC et TIMEOUT récents, cause en une ligne. Une panne déclenche aussi une **alerte ponctuelle** à son arrivée (toast, iZy inquiet), puis se range.
4. **Ce qui va tourner** : prochains passages planifiés.

## iZy

- **Cœur vivant de l'accueil** : assez grand pour qu'on lise l'état du système rien qu'en le regardant (calme, au travail, inquiet, content). Il parle dans une bulle, en une phrase.
- **Compagnon discret** sur les autres pages, mais **toujours visible**.
- **Apparence libre** : chaque direction dessine son iZy. Restent le nom, la persona (Jarvis par défaut : majordome compétent, flegme, légère ironie ; une veine GLaDOS sur les pannes et les CR oubliés) et les états. Répliques réelles dans `donnees/persona.json`.
- Pas de voix. Le son de fin de run est **coupé par défaut**.

## Les trois directions

Chaque artiste tire **franchement** dans sa direction. Le jury pénalise la tiédeur et le compromis entre directions.

- **A, Cockpit** : un tableau d'instruments lisible à deux mètres. États lumineux, jauges et voyants, hiérarchie de pilotage. Précis, technique, calme quand tout va bien.
- **B, Immersif** : façon Spotify. Grand visuel, contenu qui mène, iZy au centre, des cartes riches, de la profondeur et de la couleur. On a envie d'y rester.
- **C, Jeu vidéo** : un HUD assumé. Jauges, personnage, quêtes, retours visuels, effets. Quitte à sortir du registre de l'outil pro, tant que ça reste utilisable huit heures par jour.

La **densité** d'une ligne de run est libre : elle fait partie de la direction.

## Le livrable de chaque version

Un seul fichier HTML autonome : `docs/design/concours-ihm/<a-cockpit|b-immersif|c-jeu>/v<N>.html`.

- **Quatre écrans** navigables dans le fichier (onglets ou ancres `#accueil`, `#run`, `#actions`, `#historique`) :
  1. **Accueil**, avec l'ordre ci-dessus et iZy en grand.
  2. **Run en direct** : un run EN_COURS qui déroule ses étapes (outil appelé, texte de l'agent), durée qui avance, bouton Arrêter ; puis le même run terminé, statut posé et CR rendu (Rejouer, Continuer, Autoriser et continuer quand des permissions ont été refusées).
  3. **Actions** : le catalogue par fournisseur, le lancement d'une action avec ses paramètres, la planification (prochain passage, dernier résultat, passage manqué).
  4. **Historique** : recherche, filtres (statut, fournisseur, période), liste des runs.
- La palette `Ctrl+K` doit exister (au moins ouverte par `Ctrl+K` dans la maquette).
- **Clair et sombre** : `prefers-color-scheme` par défaut, plus un bouton pour basculer, afin que le jury et Arnaud voient les deux.
- **Données réelles** tirées de `donnees/` (voir plus bas). Pas de lorem ipsum, pas de client ni de chiffre inventés.
- Mouvement : utile, bref, une fois par événement. Simuler au moins un événement (fin de run, arrivée d'une panne) pour montrer le comportement d'iZy et du toast.
- Contraintes d'artefact : CSS et JS en ligne. Scripts externes seulement depuis cdnjs.cloudflare.com, cdn.jsdelivr.net/npm, unpkg.com, avec une version exacte. Feuilles de style externes seulement depuis Google Fonts. Pas d'image distante : SVG en ligne ou CSS.

## Les données

Instantané de l'API locale du 20 novembre 2026, dans `docs/design/concours-ihm/donnees/` :

| Fichier | Contenu |
|---|---|
| `runs.json` | 65 runs (`items`) : statut, action, fournisseur, dates, durée, coût, lu ou non |
| `inbox.json` | la boîte CR telle que le serveur la calcule |
| `actions.json` | le catalogue d'actions, avec planification (`planned.nextRunAt`, `lastRun`, `missed`) |
| `run-detail.json` | le détail d'un run EN_COURS (refinement d'un ticket) |
| `etapes-run-en-cours.json` | ses 18 premières étapes : outils appelés et textes de l'agent |
| `run-termine.json` | le détail d'un run OK avec son compte rendu (`report`) |
| `persona.json` | les répliques d'iZy par événement |

## Méthode

Avant d'écrire, lire dans `C:/Users/Arnaud/.claude/plugins/cache/impeccable/impeccable/4.9.2/skills/impeccable/reference/` : `new-work-world.md` (créer un monde visuel), `operate.md` (surfaces d'outil) et `craft-floor.md` (plancher de qualité et interdits). Les appliquer.

Vérifier le rendu en le regardant : ouvrir le fichier dans un navigateur, en clair et en sombre, à 700 px et à 1920 px de large, et corriger ce qu'on voit avant de livrer.
