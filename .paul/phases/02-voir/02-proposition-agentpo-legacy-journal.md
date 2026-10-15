# Proposition à appliquer côté AgentPO — bloc `legacy_journal` dans son manifeste

État : **proposition, non appliquée** (AgentPO en lecture seule pendant la session autonome du 15 octobre 2026). Décision d'origine : grilling `02-grilling-architecture-m1.md`, sujet D.

## Pourquoi

Le dashboard AgenticOS lit en lecture seule `journal/routines/_execution.log` tant que les routines tournent par `Invoke-Routine.ps1` (PRD R17, ADR-0001 : adaptateur de transition). Ce journal utilise ses propres noms de routines (`hygiene`, `reporting`, `sprint`, `graphe`) et ses propres états (`PANNE-MOTCLE`, `A-COMPLETER`, `DEBUT`…). Le mapping vers les actions et les statuts ADR-0005 est du savoir AgentPO : il doit vivre dans le manifeste AgentPO, pas dans le code ni dans la configuration d'AgenticOS.

Pendant la transition, ce bloc est déclaré dans `AgenticOS/actions.yaml` (racine). La proposition consiste à le déplacer.

## À appliquer dans `AgentPO/.agenticos/actions.yaml`

Ajouter, au niveau du manifeste (à côté de `provider:` et `actions:`) :

```yaml
# Transition (AgenticOS ADR-0001, ADR-0010) : journal des routines encore lancées par Invoke-Routine.ps1.
# AgenticOS le lit en lecture seule pour afficher l'historique. À retirer à la bascule M5.
legacy_journal:
  file: ../journal/routines/_execution.log
  format: agentpo-execution-log
  actions:
    hygiene: audit-hygiene
    reporting: collecte-reporting
    sprint: fin-de-sprint
    graphe: rafraichissement-graphe
  statuses:
    OK: OK
    PARTIEL: PARTIEL
    PANNE: PANNE
    PANNE-MOTCLE: PANNE
    INCONNU: INCONNU
    ECHEC: ECHEC
    A-COMPLETER: PARTIEL
```

Puis retirer le bloc équivalent de `AgenticOS/actions.yaml`. Le chargeur d'AgenticOS accepte `legacy_journal` dans tout manifeste (racine ou inclus) ; `provider` est pris du manifeste qui le déclare.

## Point ouvert pour Arnaud

- `A-COMPLETER` (graphe à compléter, 2 documents modifiés) est mappé sur `PARTIEL`. Si ce cas doit plutôt déclencher une action d'Arnaud, le mapper sur `A_VALIDER` quand M3 existera.
- `Update-Graph.ps1` écrit dans le journal même quand c'est AgenticOS qui le lance : AgenticOS masque le doublon par chevauchement d'intervalle. À la bascule M5, retirer l'écriture dans `_execution.log` du script, ou garder le journal comme trace côté AgentPO.
