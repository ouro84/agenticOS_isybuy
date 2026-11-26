# ADR-0016 — Direction visuelle « la loge », iZy dans le bandeau, fin de run marquée côté navigateur

Statut : Acceptée · 17 novembre 2026 · relue par Arnaud, pull request #19 fusionnée dans `main` (`5286cc9`)

Précisée par ADR-0036 (26 novembre 2026) : la pulsation du squelette de chargement est la seule animation en boucle permise ; le reste de cette ADR est inchangé.

Précise ADR-0007 et ADR-0008 sans les remplacer. Direction : `DESIGN.md`. Plan et décisions à confirmer (D1 à D17) : `.paul/phases/05-donner-envie/05-plan-m4.md`.

## Contexte

M4 demande que l'outil donne envie d'être ouvert (PRD 6.8) : une direction visuelle, une fin de run marquée (R29), iZy (R30). L'interface de M1 à M3 était un premier jet technique : fond lavande, accent bleu-violet, cartes à ombre, pastilles qui pulsent. La direction a été fixée le 17 novembre avec le skill impeccable, pendant une session autonome : Arnaud était absent, il n'y a donc eu ni entretien ni page de décision. Le contexte produit (`PRODUCT.md`) vient du PRD et des ADR.

## Décision

- **Un monde visuel, « la loge du concierge »** : bandeau laque pétrole, fond porcelaine, laiton réservé à ce qui attend Arnaud, plaques de statut à glyphe, registre réglé à filets, tableau des casiers en tête de la Boîte CR. Les jetons sont en OKLCH pour les deux thèmes ; tous les noms de jetons antérieurs sont gardés.
- **Rien d'externe** : polices installées sous Windows (Bahnschrift pour les titres et les plaques, Segoe pour le texte), aucune ressource chargée du réseau. La CSP du serveur ne change pas.
- **iZy est le logo vivant du bandeau**, pas un personnage flottant : il ne couvre jamais le contenu. Sa mine se déduit de l'état du dashboard (repos, run en cours, à valider, panne récente non lue, inbox zero, hors ligne) ; un anneau compte les runs actifs.
- **Les répliques vivent dans `persona.yaml`**, à la racine, versionné. Le serveur le valide, le relit à la demande, le sert par `GET /api/persona` et annonce un changement par l'événement SSE `persona`. Un fichier cassé garde la dernière version valide et remonte dans `/api/health`. Le tirage (banque jarvis ou glados, sans répétition immédiate) se fait dans le navigateur.
- **Les signaux sont calculés dans le navigateur** (`web/src/signals.ts`) à partir des événements que le serveur émet déjà : run lancé, run fini, rattrapage après une coupure, inbox zero, début de journée, CR oublié. iZy, les toasts et le son s'y abonnent ; le serveur ne garde aucun état de plus.
- **La fin de run se marque dans le dashboard** : toast, tampon sur le détail ouvert, son synthétisé par Web Audio (aucun fichier audio), titre et favicon de l'onglet. Un seul onglet sonne (verrou Web Locks). Les toasts Windows restent pour M5 (R25).
- **Les préférences sont celles d'un navigateur** : son, volume, niveau des bulles et dernière ouverture de la Boîte sont en `localStorage`, pas dans un fichier du serveur.
- **Le flux SSE reste ouvert en arrière-plan quand le son est actif** ; sinon il se ferme 30 secondes après que l'onglet est caché, comme avant.
- **L'interface parle à l'infinitif et à l'impersonnel ; iZy vouvoie.**

## Conséquences

- La direction est un tirage d'impeccable qu'Arnaud n'a pas choisi : la fusion de la branche est son geste, et D1 (le monde visuel) est la première décision à confirmer.
- `persona.yaml` porte la personnalité de l'OS, pas un savoir métier : il reste dans AgenticOS (ADR-0001).
- Un navigateur qui bloque la lecture automatique reste muet jusqu'au premier clic ; le menu d'iZy le dit.
- Pas de séries, pas de compteur d'absence, aucune animation d'opacité en boucle : ce sont des interdits de `PRODUCT.md`, vérifiables par recherche dans `web/src`.
- Ce que seul Arnaud peut juger : si l'outil est beau, le charme et la fréquence d'iZy, le ton des répliques, l'agrément du son.

## Note du 20 novembre 2026 : son coupé par défaut

Décision d'Arnaud du 20 novembre 2026, prise avec la nouvelle direction « Le QG d'iZy » (`DESIGN.md`) : le son de fin de run est **coupé par défaut**. La préférence `son.actif` vaut `false` dans `DEFAULT_PREFS` (`web/src/prefs.ts`) ; un navigateur qui a déjà enregistré un choix le garde. Arnaud active le son par le bouton de la barre haute (`aria-pressed`) ou par la palette Ctrl+K. Le reste de la décision ne change pas : synthèse Web Audio, un seul onglet sonne, flux SSE gardé ouvert en arrière-plan seulement quand le son est actif.
