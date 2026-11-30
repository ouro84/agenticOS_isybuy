# ADR-0001 — L'OS est une coquille neutre, AgentPO est un fournisseur

Statut : Acceptée · 8 octobre 2026

## Contexte

AgentPO, en construction, couvre une grande partie du poste de PO et pourrait passer pour l'OS lui-même. D'autres agents n'en font pas partie : specsReader, le brief matinal (cloud), des skills partagées. La roadmap d'AgentPO ne prévoit ni dashboard ni orchestrateur.

## Décision

AgenticOS est une coquille sans intelligence métier : registre des actions, lanceur, historique, dashboard, alertes. AgentPO est un **fournisseur** d'actions parmi d'autres. Les consignes et les skills restent chez leur fournisseur ; le manifeste de l'OS pointe vers elles. AgentPO peut, à terme, lancer des runs via le CLI de l'OS comme n'importe quel client.

## Conséquences

- Une refonte d'AgentPO ne casse pas l'OS tant que son manifeste reste valide.
- Des agents sans lien avec le produit trouvent leur place.
- L'OS doit rester générique : aucun cas particulier « AgentPO » dans le code hors de l'adaptateur de transition qui lit `_execution.log`. Cet adaptateur est retiré le 30 novembre 2026 (ADR-0043) : il n'y a plus d'exception.
- AgentPO doit tenir son manifeste à jour ; une détection de dérive le rappelle (PRD R3).
