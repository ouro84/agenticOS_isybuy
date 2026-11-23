# État des lieux — refonte de l'IHM, du 20 au 23 novembre 2026

Session ouverte le 20 novembre sur un constat d'Arnaud : « on a quelque chose de pas mal, mais une IHM pas hyper sexy ». Elle a mené le produit d'une direction visuelle rouverte à une nouvelle interface en production, puis à trois tours de corrections le 23 novembre. Trace : issue #24, fermée en « Done ».

## 1. Le cadre

- Méthode voulue par Arnaud : `impeccable init`, séance de grilling sur l'IHM, maquettes en artefacts, itérations.
- Le 20 novembre, deux heures d'autonomie, avec carte blanche pour commiter et merger si les tests sont verts. Push autorisé ensuite, à chaque étape.
- Demande permanente : un CR toutes les quinze minutes dès que des sous-agents tournent (tableau, une ligne par agent). Notée en mémoire.
- Sous-agents sur Opus pour la conception, le design et le portage ; Sonnet pour le guide utilisateur.

## 2. Où en est le projet

| Sujet | État | Où |
|---|---|---|
| Refonte « Le QG d'iZy » | en production | `main` (`0848947`), poussé |
| DESIGN.md | réécrit d'après la maquette validée | `DESIGN.md`, sidecar `.impeccable/design.json` |
| PRODUCT.md | revu avec Arnaud | `PRODUCT.md` |
| Jalons | inchangés : M2 et M3 attendent leur recette, M5 attend la bascule des routines (`docs/bascule-routines.md`) | issues #3, #4, #6 |

Le dashboard servi sur `127.0.0.1:4680` affiche la nouvelle interface : `dist/` a été reconstruit à chaque merge.

Tests : 1 087 sur 1 087 sur `main` (1 049 avant la session). Build vert, plus d'avertissement de taille de Vite.

## 3. Ce qui a été fait

### 20 novembre : de la direction à la maquette validée

1. **PRODUCT.md revu** (`impeccable init`) : l'onglet reste ouvert toute la journée et se lit de loin ; son de fin de run coupé par défaut ; accessibilité confirmée (mouvement réduit, contraste AA, clavier) ; direction visuelle rouverte.
2. **Grilling** en questions interactives. Diagnostic : les écrans ne donnent pas l'information de l'instant T, manquent de vie et de caractère, portent trop de texte. Décisions : refonte complète ; accueil dans l'ordre « ce qui tourne, ce qui attend, les pannes, ce qui va tourner » ; iZy cœur vivant de l'accueil et discret ailleurs ; thème qui suit le système ; de 700 à 1 920 px. Brief : `docs/design/concours-ihm/brief.md`.
3. **Concours de maquettes**, sur données réelles (`docs/design/concours-ihm/donnees/`) : trois artistes (Cockpit, Immersif, Jeu vidéo), un jury et sa grille à neuf axes (`grille-jury.md`), trois itérations avec les retours du jury transmis à chaque artiste.

   | Direction | v1 | v2 | v3 |
   |---|---|---|---|
   | B Immersif | 80,2 | 88,0 | 89,2 |
   | C Jeu vidéo | 79,4 | 82,8 | 88,0 |
   | A Cockpit | 76,0 | 84,0 | 87,4 |

4. **Synthèse choisie par Arnaud** : le monde de C (mascotte iZy, interactions, design global) posé sur l'agencement des pages de A (graphes, lignes de temps), avec trois emprunts de A (seuil d'urgence de 3 jours, pré-vol du lancement, relevé de l'historique). Construite par l'artiste C, notée 86,0 par le jury, corrigée en v2, validée (`docs/design/concours-ihm/synthese/v2.html`).

### 20 novembre : portage en production

5. **DESIGN.md** réécrit par l'agent documenteur d'impeccable, avec une table de correspondance des jetons pour le portage.
6. **Fondations** : jetons, polices Oxanium, Barlow et JetBrains Mono hébergées en local (CSP inchangée), barre haute, iZy en robot, toasts, palette `Ctrl+K`, son coupé par défaut (note datée dans ADR-0016).
7. **Quatre écrans portés en parallèle**, chacun sur ses fichiers (`docs/design/portage/regles-paralleles.md`) :
   - accueil : annonciateur à cinq voyants, iZy en grand, frise « Aujourd'hui », À relire, Pannes, À venir ;
   - run : dernière action, instruments, enregistreur, fin de run ;
   - actions : panneau de commandes, pré-vol, carte des passages sur 15 jours ;
   - historique : tuiles de statut, relevé.

   S'y ajoutent 36 tests, le guide utilisateur réécrit et un titre d'onglet « (N) AgenticOS ». Mergé : `afabeab`.

### 23 novembre : les corrections d'Arnaud

8. **Décisions de portage** (`81a0a73`) : iZy garde ses six humeurs, chacune lisible à la forme (« à vous » et « hors ligne » ajoutés), et retrouve le clignement au repos ; un run en cours le met au travail même boîte vide ; « run » et « action » partout, « mission » retiré ; toasts gardés en `role="status"`.
9. **Barre haute** (`dcc3757`) : elle ne déborde plus entre 821 et 1 360 px. Elle se resserre par paliers (Commandes en pictogramme, nom de l'humeur d'iZy masqué, onglets compacts dès 880 px).
10. **Favicon** (`d67ea6c`) : le logo de la barre haute remplace l'ancien iZy laiton ; la lampe de fin de run, sarcelle, se lit à 16 px.
11. **Bundle** (`0848947`) : code mort retiré (`RunRow.tsx` et cinq exports) ; React et Motion en morceaux séparés ; rendu Markdown du CR chargé à la demande et préchargé à l'inactivité. Chargement initial : 650 Ko au lieu de 804.

## 4. Décisions prises, et pourquoi

| Décision | Qui | Pourquoi |
|---|---|---|
| Synthèse C sur A plutôt que le gagnant du jury (B) | Arnaud | il préfère la mascotte et les interactions de C, et l'agencement des pages de A |
| Clic sur iZy : ouvre son menu | Arnaud | c'est le seul accès aux réglages de bulles et de volume |
| Six humeurs, clignement au repos | Arnaud | le repos apporte de la vie |
| Ordre : hors ligne, panne, à valider, au travail, content, calme | Arnaud, précisé par moi | la panne et la décision à prendre attendent un geste et restent devant le run |
| Toasts en `role="status"`, panne comprise | Arnaud | aucun gain sans lecteur d'écran ; `alert` risquait la double annonce et les interruptions |
| « Run » et « action » partout | Arnaud | vocabulaire fixe du PRD §5 |
| Cartes de proposition à l'ancien style, « /3 » en dur | Arnaud | laissés en l'état |
| Pas de publication des maquettes en artefacts | moi | publier demande de relire en entier chaque fichier de 160 à 230 Ko ; aperçus locaux à la place |
| Polices par `@fontsource`, versions exactes | moi | hébergement local exigé par la CSP `font-src 'self'` |

## 5. Ce qui n'est pas fait ou pas prouvé

- Les cartes de proposition gardent le style d'avant la refonte (décision d'Arnaud).
- La limite de runs simultanés n'est pas exposée par l'API : le « /3 » de l'accueil et des actions copie la constante du serveur (décision d'Arnaud).
- Aucun run A_VALIDER réel pendant la session : le panneau des propositions n'a été vu qu'avec des données injectées.
- Aucun run n'a tourné pendant les vérifications : le run en direct a été vérifié en rejouant un run fini, horloge et requêtes simulées.
- Les toasts n'ont été vus qu'avec un balisage injecté, pas sur une vraie fin de run.
- Le mouvement réduit a été vérifié par un script injecté qui simule `prefers-reduced-motion`, l'outil de navigateur ne l'émulant pas.
- `HomeMission.tsx` garde son nom de fichier, alors que son contenu ne parle plus de mission.

## 6. Incidents

- Deux artistes partageaient le dossier de travail temporaire et se sont écrasé des fichiers. Ils ont tout repris dans leur propre dossier, et la règle est entrée dans les consignes suivantes.
- L'artiste C a laissé deux profils Chrome sans interface dans le dépôt (26 Mo, cookies et données de connexion d'un profil vierge). Ils ont été supprimés avant le commit, et `.gitignore` exclut désormais `chr/` et `shots/`.
- Le navigateur intégré est partagé entre sous-agents : un clic d'un artiste est une fois tombé dans l'onglet d'un autre, sans effet.
- En vérifiant, l'agent des décisions a ouvert un run non lu (`product-usage` du 20 novembre), qui est passé en lu. Il l'a remis en non lu.
- Une fois, Vite a servi `triggers.css` vide pendant une synchronisation OneDrive ; toucher le fichier a suffi.

## 7. Prochaines étapes

1. La recette des jalons, qui est le geste d'Arnaud : M2 (rejouer les trois skills), M3 (une écriture Jira validée depuis le dashboard), M5 (bascule des routines).
2. Fermer les issues de session restées ouvertes après vérification : #17 (M3), #22 (M5), #23 (mise à jour d'AgentPO).
3. Voir la nouvelle interface sur de vrais événements : une fin de run, une panne, une proposition à valider.

## 8. Fichiers de référence

- Concours : `docs/design/concours-ihm/` (brief, grille, maquettes, retours du jury, verdict final, synthèse).
- Portage : `docs/design/portage/` (socle des fondations, règles du travail en parallèle, suivi).
