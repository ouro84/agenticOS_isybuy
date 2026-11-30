# ADR-0042 — Modèle par défaut de l'OS et choix du modèle au lancement

Statut : Acceptée · 30 novembre 2026

Issue #81 (M7), décisions des grillings du 25 et du 30 novembre 2026. Précise ADR-0021 (fiche d'agent), ADR-0026 (configuration) et ADR-0015 (rien de non fiable dans une ligne de commande) sans les remplacer : deux valeurs relues d'un `meta.json` peuvent désormais choisir le modèle d'un run, le choix au lancement (liste fermée) et, pour une suite autorisée sous fiche seulement, le modèle relevé sur le parent (motif `MODEL_PATTERN`).

## Contexte

Relevé du 25 novembre 2026 dans `runs/` : environ 150 $ sur 149 runs, dont environ 130 $ en Opus. `~\.claude\settings.json` fixe `"model": "opus"`, et toute action sans `model:` dans son manifeste et sans fiche d'agent en héritait (ADR-0021). Les sessions interactives d'Arnaud doivent rester en Opus : le réglage ne peut pas changer à cet endroit.

Le coût d'un run n'était connu qu'en total : rien ne disait quel modèle l'avait produit, ni ce qu'avaient coûté les sous-agents (les 9 rôles de refinement-council, par exemple).

## Décision

### Ordre de résolution

Le modèle d'un run `claude` se résout au lancement, dans cet ordre :

1. le choix fait au lancement (`agenticos run --modele <m>`) ;
2. le `model:` du manifeste ;
3. la fiche d'agent : aucun `--model`, la fiche décide (l'OS ne lit pas son en-tête, ADR-0021) ;
4. `defaultModel` de la configuration.

La valeur retenue s'écrit dans l'instantané (`meta.action.model`), que `claudeArgs` revalide comme avant (`MODEL_PATTERN`).

### `defaultModel` (ADR-0026)

Clé de `config.yaml` : `haiku`, `sonnet` ou `opus`, ou `inherit` pour ne passer aucun `--model` (le modèle de `~\.claude\settings.json` s'applique, comportement d'avant #81). Défaut neutre : `sonnet`. `inherit` plutôt que `null` : une clé YAML à `null` vaut absente, donc défaut.

### Choix au lancement

Liste fermée `haiku`, `sonnet`, `opus` (`MODEL_CHOICES`), jamais une valeur libre. Le formulaire propose un contrôle segmenté « Modèle », prérempli avec le défaut de l'action (`modelDefault` de `/api/actions` : nommé, fiche d'agent, ou Claude Code). Un choix égal au défaut n'envoie rien. Le serveur refuse en 400 un `model` hors liste ou sur une action non `claude` ; le CLI revérifie (`--modele`, code 2). `modele` est réservé : un paramètre de manifeste ne peut plus porter ce nom.

Le choix se garde dans `meta.modelChoice` (absent sans choix). Relu d'un `meta.json` synchronisé, il est revérifié contre la liste avant de repartir en `--modele` :

- **Rejouer** reprend le choix du run d'origine ;
- **une suite** (Continuer, Autoriser et continuer) prend le choix du parent, puis le `model:` du registre. Sans l'un ni l'autre : sous fiche d'agent, aucun `--model` (la reprise garde la fiche) ; une suite autorisée part sans la fiche (ADR-0023) et reprend le modèle relevé sur le parent (`meta.model`, forme revérifiée), que la fiche avait fixé ; sinon `defaultModel`. La suite recopie `modelChoice`. Suite d'un run d'avant #81 lancé sans `model:` : il tournait au modèle de `settings.json` (Opus), la suite part en `defaultModel` (Sonnet), transitoire ;
- **une tâche planifiée** n'a pas de choix : défaut de l'action.

### Modèle et coût relevés sur chaque run

Le worker écrit `meta.model` dès `system/init` (modèle de la session principale) et, à la fin, `meta.costByModel` tiré de `result.modelUsage[m].costUSD` (sous-agents compris). Pour une suite, `modelUsage` est cumulé sur la session reprise comme `total_cost_usd` : le coût par modèle est différentiel (`reportedCostByModel` garde la valeur rapportée), avec la règle de `differentialCost`. Relus, ces champs sont revalidés (clés au motif, valeurs finies et positives, 8 modèles au plus), sinon `null`.

Affichage : carte Coût du CR (modèle, détail par modèle quand il y en a plusieurs), puce modèle et coût dans l'historique (revient sur D83 à la demande d'Arnaud), colonnes `model` et `costByModel` dans l'export, ligne `modele:` dans l'en-tête de `report.md`.

### Grille posée dans les manifestes

Haiku pour la lecture et la collecte, Sonnet pour les skills, Opus pour product-spec, product-reponse, product-roadmap et qa-testabilite. Posée dans AgentPO et AgentQA le 25 novembre 2026 ; `specs-reader-dossier` et `specs-reader-ticket` déclarent `model: sonnet` ; `brief-matinal` reste en `haiku`.

## Conséquences

- Une action sans modèle déclaré passe de Opus à Sonnet : coût attendu en baisse, qualité à surveiller par la mesure de qualité (ADR-0039).
- Un sous-agent lancé par l'outil `Agent` hérite du modèle de la session sauf si sa définition en fixe un : refinement-council tourne en entier en Sonnet. À prouver par un run réel (`costByModel`).
- Les tests qui figent les arguments de `claude` voient `--model sonnet` (ou le modèle relevé du parent pour une suite).
- Comparaison du coût par action une semaine après la mise en production, contre le relevé du 25 novembre (issue #81).
