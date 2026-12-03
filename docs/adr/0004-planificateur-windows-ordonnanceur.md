# ADR-0004 — Le Planificateur de tâches Windows reste l'ordonnanceur

Statut : Acceptée · 8 octobre 2026 · Précisée par ADR-0018 (lecture des tâches) et ADR-0051 (écriture par `agenticos schedule`, qui remplace `schedule sync`)

## Contexte

Les routines d'AgentPO tournent déjà dans le Planificateur de tâches Windows (dossier `\AgentPO\`). Un ordonnanceur propre à l'OS imposerait un service toujours actif, la gestion des réveils, des rattrapages après veille et des fuseaux, sans gain identifié aujourd'hui.

## Décision

Le Planificateur de tâches Windows reste le moteur de planification. Les tâches appellent `agenticos run <action>` (ADR-0002). L'OS lit les tâches pour afficher prochain passage et dernier résultat. En V1.x, `agenticos schedule sync` configure les tâches à partir d'un champ `schedule` du manifeste, sous `\AgenticOS\`, sans devenir un ordonnanceur.

## Conséquences

- Rien à réécrire, robustesse éprouvée.
- Rien ne tourne quand le PC est éteint ; c'est accepté en V1.
- Les tâches s'exécutent sans le `PATH` interactif : le CLI résout `claude.cmd` par chemin absolu.
- Cette ADR sera revue seulement si un besoin concret (dépendances entre runs, déclenchement sur événement) dépasse le coût d'un ordonnanceur propre.
