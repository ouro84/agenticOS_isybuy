# ADR-0020 — Connecteurs MCP coupés par défaut, `mcp: claudeai` pour les ouvrir

Statut : Proposée · 18 novembre 2026

Précise ADR-0006 et ADR-0019 sans les remplacer.

## Contexte

ADR-0019 a introduit `mcp: none` : sans ce champ, un run chargeait tout ce que la session de l'utilisateur charge. Un essai du 18 novembre 2026 (issue #23), `claude -p` lancé dans le dossier d'AgentPO, l'a mesuré :

- les connecteurs claude.ai répondent en mode non interactif : Notion, Datadog, Atlassian (MCP et Rovo), Microsoft 365, Claude Data, Claude Docs, Meetings. Une recherche Notion a rendu la base « Roadmap Produit 2026 », sans refus ;
- l'événement `system/init` compte 721 outils, dont 685 MCP. Les outils d'écriture de Notion et de Datadog en font partie, et aucune règle `ask` ne les couvre dans `.claude/settings.json` d'AgentPO. Seul le mode non interactif les refuse, parce que personne n'est là pour approuver ;
- en `-p`, les outils s'appellent `mcp__claude_ai_<Serveur>__<outil>`. Les noms en UUID n'existent que dans une session interactive.

Le défaut donnait donc à toute action le plus large accès possible, et une action sans besoin de connecteur payait quand même 721 outils dans son contexte. Arnaud veut ouvrir les connecteurs à `product-reponse`, `product-roadmap` et `product-usage` (lecture Notion et Datadog), et seulement à elles.

## Décision

- **Défaut inversé** : une action `claude` sans `mcp`, ou avec `mcp: none`, tourne sans aucun serveur MCP : `--strict-mcp-config` et `ENABLE_CLAUDEAI_MCP_SERVERS=false`.
- **`mcp: claudeai`** ouvre les connecteurs claude.ai et les serveurs déclarés dans les réglages, comme dans une session. L'action nomme dans `allowedTools` chaque outil de lecture dont elle a besoin (`mcp__claude_ai_Notion__notion-search`, `mcp__claude_ai_Datadog__ddsql_run_query`…). Un outil qu'elle ne nomme pas reste refusé en `-p`, écritures comprises, et « Autoriser et continuer » ne peut proposer que ses `proposable_tools` (ADR-0015).
- **Liste fermée** : `MCP_MODES = [none, claudeai]`, validée au chargement et revalidée dans `claudeArgs`. Une valeur inconnue relue d'un `meta.json` lève une erreur de lancement.
- **Instantané ancien** : un run créé avant cette ADR, dont l'instantané n'a pas de `mcp`, part lui aussi sans MCP. Le défaut se décide dans le runner, pas au chargement.
- **Suite (ADR-0012)** : `mcp` vient toujours du registre, comme le prévoyait ADR-0019.

## Conséquences

- Les actions qui comptaient sur le défaut doivent déclarer `mcp: claudeai` : `product-spec` et `refinement-council` côté AgentPO. Le manifeste d'AgentPO change dans le même lot.
- `mcp: none` devient redondant. On le garde valide pour ne casser aucun manifeste ; le guide dit qu'il équivaut au défaut.
- Un run sans connecteur démarre plus vite et coûte moins de contexte.
- Un connecteur claude.ai peut demander une nouvelle authentification. Le run voit alors le serveur en `needs-auth` et l'outil manque. Ce cas se lit dans le CR, pas au lancement.
## Amendement du 20 novembre 2026 : authentification hors de l'app desktop

Le premier run `mcp: claudeai` lancé par le dashboard (`product-usage`, 18 novembre) n'a eu aucun connecteur. L'enquête (#23) a établi :

- **Deux mondes de fichiers.** L'app desktop Claude est un paquet MSIX : ses processus enfants voient un `AppData` virtualisé. Le même chemin `%APPDATA%\npm\…\claude.exe` y donne la 2.1.318, alors que le serveur de la tâche `\AgenticOS\serveur` voit le vrai fichier, en 2.1.319. Un essai lancé depuis une session de l'app desktop ne dit donc rien de ce que vit le serveur. Pour reproduire, passer par une tâche planifiée.
- **Jeton longue durée.** La variable utilisateur `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`, posée pour les routines d'AgentPO) n'a que la portée `user:inference`. Claude coupe alors les connecteurs claude.ai et les plugins du compte (journal de débogage : « [claudeai-mcp] Disabled: API-key auth precedence active »).
- **Login à durée limitée.** Sans ce jeton, claude prend le login du poste, qui expire sans renouvellement possible (« this login reached its time limit and cannot be renewed. Run `claude auth login` »).

Décision : pour une action `mcp: claudeai`, le runner retire `CLAUDE_CODE_OAUTH_TOKEN` de l'environnement de claude (`claudeEnv`). Le run prend le login du poste, seul à porter les connecteurs. Les autres runs, et les routines, gardent le jeton.

Conséquences :

- Les actions `mcp: claudeai` lancées par le serveur demandent un login valide hors de l'app desktop : `claude auth login` dans un terminal ouvert depuis le menu Démarrer, pas dans le panneau Terminal de l'app. Quand ce login expire, ces runs finissent en `ECHEC` avec le message de claude pour cause.
- Une routine planifiée qui aurait besoin d'un connecteur n'a pas de solution sans surveillance : `setup-token` ne porte pas les connecteurs.
