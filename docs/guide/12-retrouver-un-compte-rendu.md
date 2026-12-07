# Retrouver un compte rendu

Sur l'écran Runs, le champ de recherche cherche dans le libellé, l'id d'action, la cause et le corps du CR, sans accents ni casse. Les filtres (Non lus, Pannes, période, sujet, et sous « Plus de filtres » les tuiles de statut, le fournisseur, l'action et la maintenance) se combinent avec le texte, et tout est dans l'URL ; sous 820 px, ils se rangent derrière le bouton « Filtres (n) » et leurs puces restent visibles. Les runs de maintenance d'iZy OS sont masqués par défaut : « les afficher », sur la ligne de compte, les remet. Quand j'ouvre un run puis reviens en arrière, Runs rend la page à la position où je l'avais laissée. Depuis n'importe quel écran, la palette (`Ctrl+K`) retrouve un CR par quelques lettres.

Les exécutions des routines d'AgentPO d'avant le 24 novembre 2026, lancées par l'ancien lanceur, n'apparaissent plus depuis le 30 novembre (ADR-0043) : leurs comptes rendus restent dans `AgentPO\journal\routines\`.

Pour savoir ce qui a été fait des runs, par exemple pour un taux d'acceptation, `agenticos marks` sort en JSON une ligne par run : statut, coût, minutes gagnées déclarées, lu ou non, refusé ou autorisé, rejoué, continué, et la mesure de qualité (champ `qualite` : tel quel, retouché ou rejeté, geste, motif et texte, ou `null`). `--since 2026-11-01` et `--provider AgentPO` filtrent ; `GET /api/marks?since=…&provider=…` rend les mêmes lignes.

Un run tombé sur la limite d'usage de Claude finit en échec, avec pour cause « quota Claude atteint » et l'heure de remise à zéro quand Claude la donne. Rien n'est reprogrammé : « Rejouer » après cette heure.

---
[Sommaire](../guide-utilisateur.md)
