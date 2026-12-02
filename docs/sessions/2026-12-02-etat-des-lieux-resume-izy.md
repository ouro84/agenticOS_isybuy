# État des lieux — résumé d'un CR et ton d'iZy (#9), 2 décembre 2026

## Fait

- **#9 livrée** : PR #145 (AgenticOS, fusion `dd098bc`) et ouro84/agentpo#152 (fusion `ea8d982`). ADR-0048, PRD R25 précisé et R136 à R140.
- Ligne `RESUME:` sous `STATUT:` dans le CR, gardée par `src/runs/resume.ts` (160 caractères, lecture bornée à 1 000), écrite dans `meta.json` par le worker seul.
- Phrase affichée dans la bulle de l'accueil, la carte iZy du run, la boîte CR, la file « À décider », l'historique, le toast Windows et le toast web.
- Ton d'iZy confiant, neutre ou prudent calculé sur l'historique (`src/izy/tone.ts`) ; `GET /api/izy/ton`, `?avant=<id>` pour le ton d'avant un run.
- `persona.yaml` : 166 répliques passées par ecrire-comme-arnaud et validées par Arnaud ; `part_glados` reste à 0,35.
- Côté AgentPO : `_statut.md`, `_extraction.md`, `Update-Graph.ps1`, `connaissance/` et les fiches de rituels.
- Revue opus : aucune faille de garde ; dix constats corrigés (regex bornées, ton d'avant le run, relecture du ton coalescée, `{resume}` retirée de `run_inconnu`, coupe d'émoji du toast, `fake-claude.mjs` en LF).
- CI locale 4 091 tests (4 084 passés, 0 échec) ; CI GitHub verte. Livrée à 14 h 35 (build, `\AgenticOS\serveur` relancé sans run en cours).

## Preuve réelle

- `20261202-143845-rituel-sync-po-eb99` (`A_VALIDER`, 1,22 $) : phrase de 150 caractères lue, affichée dans la carte iZy, « À décider » et l'historique ; action en ton prudent avant le run, deux tirages venus du sous-bloc `prudent` de `run_a_valider`.
- Toast Windows et toast web vus par Arnaud (toast Windows rejoué à la main avec les variables du worker).
- Bulle de l'accueil : run `20261202-145246-sante-connecteurs-b576` (`OK`), réplique puis phrase de l'agent captées à la fin du run.

## Reste

- Un refus de permission dans le run sync-po : commande `cd … ; grep … ; cat …` composée de l'agent, sans lien avec #9.
- M8 achevé ; jalon suivant : M9.
