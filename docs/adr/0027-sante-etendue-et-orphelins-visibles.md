# ADR-0027 — Santé étendue : login, connecteurs, orphelins visibles

Statut : Acceptée · 24 novembre 2026

Issue #34, décisions D6, D7, D9, D12 et D13 du grilling du 24 novembre 2026. Précise ADR-0010 et ADR-0018. Amende ADR-0017 sur un point : le serveur émet désormais un toast, pour un run qu'il clôt orphelin.

## Contexte

`/api/health` signale l'absence de `claude`, mais d'autres pannes restent muettes. Un login `claude` expiré ou fait dans l'app desktop (AppData virtualisé, ADR-0020) coupe les connecteurs claude.ai (`mcp: claudeai`) sans que rien ne le dise avant le prochain run en échec. Un connecteur Notion, Jira ou Outlook déconnecté côté claude.ai donne des CR partiels sans cause claire. Un run dont le worker meurt est bien clos en ECHEC par `markOrphan` (ADR-0010), mais ADR-0017 n'émet aucun toast pour lui et le dashboard ne le montre qu'à la relecture. Enfin, un serveur tombé laisse le dashboard figé sur ses dernières données. Les routines Haiku de M7 à M9 dépendent toutes de ces connecteurs.

## Décision

- **Login** : `claude auth status --json`, qui ne consomme aucune inférence. Le serveur la lance en arrière-plan, sans `CLAUDE_CODE_OAUTH_TOKEN` (c'est le login dont dépend `mcp: claudeai`), avec un délai de 15 s, une seule sonde en vol et un cache de 5 minutes. `/api/health` rend le dernier résultat sans attendre. Seuls `loggedIn`, `authMethod` et `loginExpiresAt` sont gardés ; aucune identité ne sort par l'API. Erreur si non connecté, méthode autre que `claude.ai` ou login expiré ; avertissement à moins de 3 jours de l'expiration. Le `fix` dit de lancer `claude auth login` dans un terminal ouvert hors de l'app desktop.
- **Connecteurs** : une action de plomberie de l'OS, `sante-connecteurs`, dans le registre racine (comme `brief-etat`, ADR-0001 tenue : aucun savoir métier, seulement « répond / ne répond pas »). Modèle Haiku, `mcp: claudeai`, un appel de lecture par connecteur, `allowedTools` limités à ces trois outils. Elle passe une fois par jour par la tâche `\AgenticOS\sante-connecteurs` (7 h 30), créée par `scripts/Install-RoutineTask.ps1`. Son CR finit par un bloc ` ```connecteurs ` ; le serveur lit le CR du dernier run final, le traite comme une donnée non fiable (ADR-0015 : bloc borné, JSON validé champ par champ, message tronqué et nettoyé, aucun chemin ni contenu métier renvoyé) et met chaque connecteur KO dans le bandeau. Sonde jamais passée ou vieille de plus de 36 h : avertissement.
- **Orphelins visibles** : un run en ECHEC avec une cause d'orphelin (`ORPHAN_CAUSES` de `src/runs/store.ts`), non lu, sur cette machine, terminé depuis moins de 24 h, donne une entrée de santé avec un lien vers le run. L'entrée se déduit des fichiers (ADR-0003) : elle survit à un redémarrage et disparaît dès la lecture du run. Le serveur émet un toast (`notifyRunEnd`, mêmes règles et mêmes coupures de test qu'ADR-0017) quand son index voit un run passer d'EN_COURS à ECHEC orphelin ; une seule fois, jamais pour un run fini par son worker.
- **Serveur injoignable** : le dashboard affiche une entrée dans le bandeau quand `/api/health` ne répond pas (réseau ou 5xx), avec la commande qui relance la tâche `\AgenticOS\serveur`.
- **Tests** : la sonde de login ne tourne pas sous `AGENTICOS_NO_LOGIN_PROBE=1`, ni quand `AGENTICOS_RUNS_DIR` est posé sans `AGENTICOS_CLAUDE` ; un test n'interroge jamais le vrai login du poste.

## Conséquences

- Deux runs Haiku réels prouvent la sonde à la livraison (budget arrêté au grilling : 0,20 $ au plus) ; ensuite, un run Haiku par jour.
- `connecteurs:jamais` s'affiche jusqu'au premier passage de la sonde.
- Le nom des outils des connecteurs dépend du compte claude.ai (`Atlassian_MCP` ou `Atlassian_Rovo`) : il vit dans le registre de l'utilisateur, pas dans le code.
- Le bouton « Relire » ne force pas une nouvelle sonde de login : le cache de 5 minutes tient.
- ADR-0017 reste vraie pour les runs finis par leur worker ; sa conséquence « un orphelin n'a pas de toast » est remplacée par la décision ci-dessus.
- La sonde des connecteurs ne lit aucun contenu : Notion par `notion-get-self` (compte connecté seul), Jira par les métadonnées du site, Outlook par un terme qui ne ramène rien. La recherche Notion, sémantique, ramenait une page même sur un terme improbable : remplacée le 24 novembre 2026 après le premier run réel. Aucun texte externe n'entre ainsi dans le contexte d'un agent qui tourne sans surveillance (revue du 24 novembre 2026). Un CR incohérent (statut et bloc qui se contredisent, refus de permission) compte comme sonde en échec.
- `claude auth status` ne touche pas `~\.claude\.credentials.json` (aucun rafraîchissement du jeton, vérifié le 24 novembre 2026), mais réécrit `~\.claude.json`, comme tout process claude. La sonde ajoute un écrivain toutes les 5 minutes à un fichier que chaque run réécrit déjà.
- Deux serveurs sur le même dossier de runs (production et worktree de développement) tiennent deux index : un orphelin y donne deux toasts. Limite acceptée, propre au développement.
