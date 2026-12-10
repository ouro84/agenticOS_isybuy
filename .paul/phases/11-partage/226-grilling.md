# Grilling du 10 décembre 2026 — tour guidé du premier lancement (#226)

Trois rounds de questions interactives, réponses d'Arnaud. Numéros pris : D520 à D529, R270. Aucune ADR : le tour vit dans le seul front et garde son état dans le navigateur, comme les préférences (D7, ADR-0003). Prolonge D433 (`49-50-grilling.md`) : la procédure d'installation s'arrête en ouvrant le dashboard, qui propose le tour.

## Faits relevés avant les questions

- **Fin de l'installation** (`INSTALL.md`, étape 12) : la session ouvre `http://127.0.0.1:<port>/`. À ce moment, le poste a déjà quelques comptes rendus : `sante-connecteurs`, l'action légère lancée depuis le dashboard, chaque routine posée lancée une fois (D426, D500).
- **Ce qui existe** (code du 10 décembre 2026) : préférences du navigateur sous des clés `izy-os:*` de `localStorage` (`prefs.ts`, `theme.ts`, `viewPrefs.ts`) ; bulle d'iZy en grand sur l'Accueil, la seule de l'écran ; menu d'iZy dans la barre haute ; palette `Ctrl K`. Aucun tour, aucune visite guidée.
- **Écrans** (ADR-0059) : barre haute à quatre onglets (Accueil, Lancer, Runs, Sujets) ; l'Accueil se lit en blocs (Ce qui bloque, En cours, À relire, Sujets récents, Agenda, Ensuite) ; Qualité s'ouvre depuis Lancer.

## Décisions

### Round 1

- **D520** — **Tous les écrans, sauf Qualité : neuf arrêts.** 1 Bienvenue d'iZy ; 2 barre haute et quatre onglets ; 3 Accueil · Ce qui bloque ; 4 Accueil · À relire ; 5 Accueil · Agenda et Ensuite ; 6 Lancer : les actions, leur fiche, planifier ; 7 Runs : les pastilles et « À décider » ; 8 Sujets ; 9 `Ctrl K` et le menu d'iZy, où se rejoue le tour. Qualité n'a de sens qu'après quelques jours d'usage ; le guide la couvre.
- **D521** — **Repères sur les vrais éléments.** L'élément visé est détouré, le reste de la page assombri ; une carte à côté porte le texte, le compteur (« 3 / 9 »), « Précédent », « Suivant » et « Passer ». Le tour change lui-même d'onglet quand l'arrêt l'exige, puis revient à l'Accueil à la fin. La page sous le calque ne reçoit pas de clic pendant le tour.
- **D522** — **Proposé, jamais imposé.** Au chargement de l'Accueil, tant que le tour n'est ni vu ni refusé, la bulle d'iZy le propose avec trois boutons : « Visiter », « Plus tard », « Non merci ». La proposition s'affiche quel que soit le réglage des bulles : c'est un choix, pas une remarque. « Plus tard » la repropose au prochain chargement du dashboard, trois fois au plus ; après le troisième, iZy ne propose plus et dit où retrouver le tour. Le tour se rejoue à la demande par la commande « Tour guidé » de la palette et par une ligne du menu d'iZy.
- **D523** — **« Vu » dans le navigateur.** Une clé `izy-os:tour:v1` de `localStorage` garde l'état (proposé, vu, refusé) et le nombre de « Plus tard ». Aucune route, aucun fichier (ADR-0003) ; un autre navigateur, ou un nettoyage, repropose le tour une fois. Lecture défensive comme `prefs.ts` : une valeur illisible vaut « jamais proposé ».

### Round 2

- **D524** — **Élément absent : carte centrée.** Quand l'élément visé manque (aucun sujet, pas d'agenda chez le fournisseur, rien à décider), l'arrêt reste : la carte s'affiche au centre, sans détourage, et dit ce qui apparaîtra là. Le tour garde ses neuf arrêts partout.
- **D525** — **iZy parle, sobre.** Chaque carte porte une phrase d'iZy (majordome, flegme, légère ironie, R30), puis une ligne neutre qui dit le geste. Jamais de veine GLaDOS dans le tour : c'est un accueil.

### Round 3

- **D526** — **Proposé partout.** Tout navigateur sans la clé `izy-os:tour:v1` voit la proposition, celui d'Arnaud compris après la livraison : aucune déduction depuis les autres clés `izy-os:*`.
- **D527** — **« Passer » vaut « vu ».** « Passer le tour », `Échap` ou le retour arrière du navigateur au milieu du tour le marquent vu : il n'est plus proposé. Pas de croix : « Passer le tour » en tient lieu (revue du 10 décembre). La carte de fin et la dernière bulle rappellent où le rejouer.
- **D528** — **Fenêtre étroite : même tour, carte en bas.** Sous 820 px, le détourage reste, la carte se colle en bas de l'écran et la page défile jusqu'à l'élément.
- **D529** — **Textes dans le code du front.** Un module de modèle sous `web/src/tour/`, testé, à côté des éléments qu'il vise : le texte suit l'écran qu'il décrit. Relus par humanizer avant la PR. Le tour n'est pas du savoir métier : il décrit la coquille (ADR-0001). Exception notée dans DESIGN.md, validée par Arnaud au brief de design : la phrase d'iZy de chaque carte est un texte d'interface fixe et ordonné, pas une réplique tirée au sort sur un événement ; ADR-0008 (répliques dans `persona.yaml`) reste entière pour tout le reste.

## Brief de design (impeccable, validé le 10 décembre 2026)

Voile `scrim` découpé autour de la cible, quatre crochets d'angle `accent` qui se resserrent une fois (350 ms, fondu de 200 ms en mouvement réduit) ; carte à coins coupés de 14 px avec iZy 36 px, sa phrase, le geste en clair, le compteur et une jauge segmentée de neuf cases ; à côté de la cible au-delà de 820 px, en bas de l'écran en deçà ; proposition en variante de la bulle d'Accueil, qui porte ses trois boutons. Dialogue modal, focus piégé, `←` `→` `Entrée` `Échap`.

## Exigence

- **R270** — Tour guidé du premier lancement, dans `docs/prd/06-08-experience.md` (D520 à D529).
