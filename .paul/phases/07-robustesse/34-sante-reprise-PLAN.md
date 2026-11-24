# #34 — Santé et reprise sur panne : plan

**But :** une panne muette (login `claude` perdu, connecteur claude.ai coupé, run orphelin, serveur tombé) se voit dans le bandeau avec un `fix` lisible.

**Spec :** issue [ouro84/agenticOS_isybuy#34](https://github.com/ouro84/agenticOS_isybuy/issues/34), décisions D6, D7, D9, D12, D13 du grilling du 24 novembre 2026.

**Branche :** `feat/34-sante-reprise`, worktree `C:\dev\agenticos-m6`.

## Faits

- `claude auth status --json` (aucune inférence) rend `loggedIn`, `authMethod` (`claude.ai`), `loginExpiresAt`.
- `markOrphan` (ADR-0010) clôt déjà en ECHEC un run dont le worker est mort ; il manque la visibilité.

## Lots

| Lot | Modèle | Fichiers possédés | Contenu |
|---|---|---|---|
| A | opus | `src/server/app.ts`, `src/server/index.ts`, `src/server/serve.ts`, nouveau `src/server/login.ts`, `web/src/**`, tests du serveur et du web touchés | Sonde de login (cache 5 min, asynchrone), orphelins dans le bandeau 24 h ou jusqu'à lecture + toast, bandeau « serveur injoignable », branchement de `src/server/connectors.ts` |
| B | sonnet | `actions.yaml` (racine), `prompts/sante-connecteurs.md`, nouveau `src/server/connectors.ts`, nouveau `scripts/Install-RoutineTask.ps1`, `test/connectors.test.ts` | Action `sante-connecteurs` (Haiku, lecture seule, `mcp: claudeai`), analyse de son dernier CR, script idempotent de tâche quotidienne |
| C | moi | — | Tâche `\AgenticOS\sante-connecteurs` (7 h 30), deux runs réels au plus (plafond 0,20 $), CI locale, revue, livraison, guide |

## Contrat entre A et B

```ts
// src/server/connectors.ts (lot B)
export const CONNECTORS_ACTION_ID = 'sante-connecteurs';
export interface ConnectorRun { id: string; status: string; finishedAt: string | null; report: string | null }
export interface ConnectorHealthError { id: string; message: string; fix: string; at: string; level?: 'error' | 'warning' }
export function connectorHealthErrors(latest: ConnectorRun | null, now: number): ConnectorHealthError[];
```

Le lot A trouve le dernier run final de l'action `sante-connecteurs` dans l'index, lit son `report.md` et appelle `connectorHealthErrors`.
