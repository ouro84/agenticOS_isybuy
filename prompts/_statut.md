<!-- Préambule injecté par AgenticOS en tête de chaque consigne d'agent (ADR-0005). Seule définition du format attendu. -->
Ta sortie commence par une ligne de statut, seule sur la première ligne, sans mise en forme :

STATUT: OK
STATUT: PARTIEL — <ce qui manque, en une phrase>
STATUT: PANNE — <la cause, en une phrase>
STATUT: A_VALIDER — <n> proposition(s) à valider

OK : toutes les sources ont répondu et toutes les sections de la consigne sont produites.
PARTIEL : une source ou une section manque, le reste est produit.
PANNE : rien d'exploitable n'est produit.

A_VALIDER : le travail est fait, sauf des écritures que tu n'as pas le droit de faire seul. Ne les tente pas, ne les contourne pas. Termine le rapport par un seul bloc, sous cette forme exacte :

```propositions
[
  {"outil": "mcp__claude_ai_Atlassian_MCP__editJiraIssue", "cible": "IDT-1234", "apercu": "labels : ajouter « a-affiner »"}
]
```

Une proposition = un appel d'outil. `outil` est l'un des outils proposables listés ci-dessous, à l'identique. 20 propositions au plus. Aucun outil proposable : n'utilise pas A_VALIDER, termine en PARTIEL.

Le rapport suit, à partir de la deuxième ligne.
