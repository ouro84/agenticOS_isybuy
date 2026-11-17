# Product

<!-- impeccable:product-schema 1 -->

Écrit le 17 novembre 2026 pendant une session autonome, sans entretien : chaque fait vient du PRD (8 octobre 2026, rédigé avec Arnaud), des ADR ou du code. Ce qui est déduit porte la mention « inféré » ; à confirmer par Arnaud.

## Platform

web

## Users

Arnaud Solente, Product Owner S2P chez iSYBUY, seul utilisateur, sur son PC Windows 11, en local. Profil TDAH : un outil qui ne donne pas envie d'y revenir est abandonné, quelle que soit sa valeur fonctionnelle (PRD §2). Il ouvre le dashboard entre deux tâches de PO pour voir ce que ses agents ont produit, relire un compte rendu, en lancer un autre.

## Product Purpose

AgenticOS est le cockpit local d'où Arnaud lance, suit et relit ses agents Claude. Le produit tient en une boucle : lancer → suivre en direct → relire le CR → valider ou relancer. Il répond à deux douleurs : personne ne voyait qu'un run avait échoué, et les comptes rendus étaient dispersés sans dire lequel restait à lire (PRD §1).

Succès (PRD §3) : deux semaines sans ouvrir PowerShell pour lancer un agent ; tout CR des 30 derniers jours retrouvé en moins de 10 secondes ; tout run hors OK signalé dans la minute ; une proposition d'agent validée sans ouvrir Claude Code ; le dashboard ouvert spontanément chaque jour ouvré.

## Positioning

Une coquille neutre : l'OS porte la plomberie (exécution, statuts, permissions, stockage en fichiers), jamais le savoir métier, qui reste chez les fournisseurs d'actions (ADR-0001). Les fichiers sont la vérité : pas de base, pas de compte, pas de cloud. L'agent propose, Arnaud décide.

## Operating Context

- Un seul écran de bureau, navigateur local sur `http://127.0.0.1:4680`, serveur lancé à l'ouverture de session.
- Les runs durent de quelques secondes à 45 minutes ; trois tournent au plus en même temps.
- Les fournisseurs : AgentPO (routines Jira et reporting), specsReader, le brief matinal de claude.ai.
- Vocabulaire fixe : action, runner, run, CR, statut, fournisseur, proposition, boîte CR, suite, chaîne (PRD §5).
- Statuts (ADR-0005) : verdicts `OK`, `PARTIEL`, `PANNE`, `A_VALIDER`, `INCONNU` ; états techniques `EN_COURS`, `ECHEC`, `TIMEOUT`, `ARRETE`.

## Capabilities and Constraints

- Écrans livrés : Boîte CR, Actions (formulaires générés depuis le manifeste), Historique (recherche et filtres), détail d'un run avec suivi en direct, palette `Ctrl+K`.
- Stack fixée par ADR-0007 : React, Vite, Motion, cmdk, Radix. Markdown rendu par react-markdown, jamais de HTML brut.
- Pas de séries (streaks) ni de mécanique qui culpabilise une interruption (PRD §4).
- Pas de voix pour iZy (ADR-0008).
- Son de fin de run : une sonnette synthétisée par Web Audio, active par défaut à volume 0,25, qui se coupe depuis le menu d'iZy ou la palette (ADR-0016). Inféré, à confirmer par Arnaud (décision D8 du plan de M4).

## Brand Commitments

- Nom : AgenticOS. Compagnon : **iZy**, entité animée qui reflète l'état du système et commente les événements dans une bulle (PRD R30).
- Ton d'iZy : Jarvis par défaut (majordome compétent, flegme, légère ironie) ; une veine GLaDOS perce sur les pannes et les CR non lus depuis longtemps. Répliques scriptées dans `persona.yaml`, au moins 5 variantes par événement (ADR-0008).
- Interface en français.
- Inféré : l'identité visuelle actuelle (fond clair lavande, accent bleu-violet, pastilles de statut colorées) est un premier jet technique des jalons M1 et M2, pas un choix de marque arrêté. PRD §6.8 dit que la direction se fixe avec impeccable avant M4.

## Evidence on Hand

- Données réelles : `runs/` (runs AgenticOS), journal hérité d'AgentPO depuis le 30 septembre 2026, état du brief matinal.
- Aucun logo, aucune illustration, aucune charte. Ne rien inventer qui se présenterait comme la charte iSYBUY.

## Product Principles

1. Voir l'échec avant tout : un run qui a mal fini se remarque sans chercher.
2. Donner envie de revenir : un outil terne est un défaut produit, pas un détail (CLAUDE.md, PRD §6.8).
3. Gratifier sans culpabiliser : l'inbox zero se fête, l'absence ne se compte pas.
4. L'agent propose, Arnaud décide : rien d'irréversible sans son geste.
5. La vérité du fichier : l'interface montre ce qui est sur le disque, jamais un état qu'elle serait seule à connaître.

## Accessibility & Inclusion

Profil TDAH : hiérarchie nette, une chose importante par écran, mouvement utile et bref, rien qui clignote en continu. Inféré : respecter `prefers-reduced-motion` et un contraste AA, clavier complet (la palette est déjà le chemin principal).
