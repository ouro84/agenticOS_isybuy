# ADR-0002 — Le CLI détaché porte le run, le serveur reste sans état

Statut : Acceptée · 8 octobre 2026

## Contexte

Les runs viennent de deux origines : le dashboard (manuel) et le Planificateur de tâches Windows (routines). Un run dure de quelques secondes à plusieurs minutes. Si le serveur web lançait `claude` comme process enfant, un redémarrage du serveur tuerait les runs en cours, et les routines planifiées suivraient un autre chemin, avec un autre format de sortie.

## Décision

Le CLI `agenticos run <action>` exécute chaque run, en process détaché qui écrit tout dans `runs/<id>/`. Le serveur se limite à lancer ce CLI et à observer les fichiers. Les tâches planifiées appellent le même CLI. Au démarrage, le serveur relit `runs/` pour reconstruire son index et retrouver les runs en cours (PID dans `meta.json`).

## Conséquences

- Un seul chemin d'exécution : même CR, mêmes alertes, que le run soit manuel ou planifié.
- Le serveur peut redémarrer ou planter sans perte.
- Le suivi en direct passe par la lecture incrémentale de `transcript.jsonl` plutôt que par un pipe direct ; latence de l'ordre de la seconde, acceptable.
- La limite de 3 runs simultanés et l'anti-doublon doivent tenir aussi pour les runs planifiés : le CLI les vérifie lui-même à partir de `runs/`, pas le serveur.
- Un process détaché orphelin (PID mort sans statut final) est détecté au démarrage et marqué `ECHEC`.
