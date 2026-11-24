# #35 — Configuration par utilisateur, rien en dur : plan

**But :** plus aucun chemin ni identité en dur dans le code ; tout passe par une configuration par utilisateur, sans rien déplacer avant M10.

**Spec :** issue [ouro84/agenticOS_isybuy#35](https://github.com/ouro84/agenticOS_isybuy/issues/35), décisions D5 et D11 du grilling du 24 novembre 2026. Audit : 17 occurrences bloquantes dans le code (Planificateur, « Arnaud » dans les consignes, port en double, racine du repo).

**Branche :** `feat/35-config-utilisateur`, worktree `C:\dev\agenticos-m6`.

## Contraintes

- Sans fichier de configuration, chemins et port identiques à aujourd'hui (M5 en observation).
- Deux défauts deviennent neutres (`operatorName`, `taskFolders`) : la configuration réelle d'Arnaud (`%USERPROFILE%\.agenticos\config.yaml`) est créée AVANT la livraison pour garder la production identique.
- Un fichier invalide ne casse jamais un run planifié ; l'erreur se voit dans `/api/health`.
- CI locale verte avant push ; revue indépendante ; accord d'Arnaud avant fusion si le CLI `run`, le worker ou les permissions sont touchés (D2).

## Tâches

| # | Modèle | Contenu |
|---|---|---|
| 1 | opus | ADR-0026, `src/config.ts`, branchement des occurrences « code », `config.example.yaml`, tests, invariant dans `CLAUDE.md`, section du guide |
| 2 | moi | Configuration réelle d'Arnaud, CI locale, revue (opus), PR, livraison |
