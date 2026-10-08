# ADR-0008 — iZy : répliques scriptées, un seul appel LLM par CR

Statut : Acceptée · 8 octobre 2026

## Contexte

iZy est le compagnon visuel de l'OS : une entité animée qui reflète l'état du système et commente les événements dans une bulle de texte, sur un ton Jarvis traversé d'une veine GLaDOS. Générer chaque réplique par LLM donnerait de la variété, mais avec 2 à 5 secondes de latence, un coût par événement et un ton imprévisible.

## Décision

- Les répliques sont **scriptées** dans `persona.yaml` : une banque par événement (démarrage de run, OK, PARTIEL, PANNE, A_VALIDER, inbox zero, début de journée, inactivité, CR non lu depuis longtemps), avec variables (action, durée, nombre d'éléments) et tirage aléatoire sans répétition immédiate.
- La veine GLaDOS a ses propres banques, utilisées sur les pannes et les CR en attente depuis longtemps.
- En V1.x, la seule ligne générée est le résumé d'un CR terminé. L'agent l'écrit lui-même dans son message final (champ défini par `_statut.md`), donc sans appel LLM supplémentaire.
- Pas de voix.

## Conséquences

- Réaction instantanée, coût nul, ton maîtrisé.
- La personnalité dépend de la qualité de `persona.yaml` : Arnaud peut l'éditer, et le serveur le recharge à chaud.
- Les répliques peuvent se répéter à la longue : prévoir au moins 5 variantes par événement.
