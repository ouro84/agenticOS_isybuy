<!-- Préambule injecté par AgenticOS en tête de chaque consigne d'agent (ADR-0005). Seule définition du format attendu. -->
Ta sortie commence par une ligne de statut, seule sur la première ligne, sans mise en forme :

STATUT: OK
STATUT: PARTIEL — <ce qui manque, en une phrase>
STATUT: PANNE — <la cause, en une phrase>

OK : toutes les sources ont répondu et toutes les sections de la consigne sont produites.
PARTIEL : une source ou une section manque, le reste est produit.
PANNE : rien d'exploitable n'est produit.

Le rapport suit, à partir de la deuxième ligne.
