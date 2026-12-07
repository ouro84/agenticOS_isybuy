# ADR-0060 — Contrat client/serveur partagé et faits du run projetés

Statut : Acceptée · 7 décembre 2026

Issue #201 (W4, sous-issue de #132), décision d'Arnaud du 7 décembre 2026. Précise ADR-0034 (« le front n'importe rien de `src/` ») et généralise l'exception d'ADR-0051 (`src/schedule/models.ts`) ; dans le cadre d'ADR-0003 (fichiers = vérité) et d'ADR-0007 (stack).

## Contexte

Les types de réponse de l'API sont écrits deux fois : dans `src/server/view.ts` et, « recopiés du contrat », dans `web/src/api.ts` (ADR-0034). Ils ont déjà divergé : `RunSummary.runner` est `string | null` côté serveur et une union fermée côté client ; `queued`, `queuePosition`, `stopRequestedAt` sont facultatifs d'un côté, obligatoires de l'autre. Le motif d'un id de sujet est recopié trois fois dans le front. `tsc` ne voit aucune de ces dérives.

`RunDetail.meta` est servi brut (`Record<string, unknown>`) et lu par une dizaine de modules du front : le front dépend du format de `meta.json`, qui est un fichier d'écriture du worker et une donnée non fiable relue (ADR-0015).

ADR-0051 a déjà fait importer au front les modèles purs de `src/schedule/models.ts` ; le build Vite et le typecheck de `web/` le supportent.

## Décision

1. **Un module de contrat pur, `src/contract/`.** Il porte les types de réponse de l'API et les motifs partagés (id de run, id de sujet). Il est pur : aucun import de `node:*`, aucun import hors de `src/contract/` (sauf `import type`), aucun effet de bord au chargement. `src/server/view.ts` et les routes en importent leurs types de réponse ; le front les importe en `import type`, et les motifs (valeurs) par import ordinaire.
2. **Ce que le front peut importer de `src/`** : `src/contract/**` et les modèles purs déjà ouverts par ADR-0051 (`src/schedule/models.ts`). Rien d'autre. Un test le vérifie (imports de `web/src` vers `src/`, pureté de `src/contract/`).
3. **Faits du run projetés.** Le serveur sert au client une projection typée des faits d'un run, calculée côté serveur à partir du meta normalisé (`normalizeMeta`), à la place du `meta` brut de `RunDetail`. Chaque champ que le front lisait dans `meta` existe dans la projection, avec le même sens. Le front ne lit plus le format de `meta.json`.
4. Le front et le serveur se livrent ensemble (un seul dépôt, un seul poste) : pas de période de double format.

## Conséquences

- `tsc` attrape les dérives de contrat ; les copies de types de `web/src/api.ts` disparaissent au profit d'imports.
- La lecture de `meta` côté client se fait en un lieu, côté serveur ; un changement de format de `meta.json` ne touche plus le front.
- La phrase d'ADR-0034 « le front n'importe rien de `src/` » se lit désormais « le front n'importe de `src/` que le contrat (`src/contract/`) et les modèles purs ouverts par une ADR ».
- Ouvrir un autre module de `src/` au front demande une ADR.
