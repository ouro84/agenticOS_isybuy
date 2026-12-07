# ADR-0058 — Démarrage des runs claude : hooks coupés par défaut, démarrage visible

Statut : Acceptée · 26 novembre 2026 · Numérotée 0033 jusqu'au 7 décembre 2026 (doublon avec ADR-0033, documents d'un sujet), renumérotée par #187

Issue #85 (M7). Précise ADR-0006, ADR-0015, ADR-0019 et ADR-0020 sans les remplacer.

## Contexte

Le 26 novembre 2026, des runs sont restés plusieurs minutes sans le moindre événement : entre `startedAt` et `system/init`, 14 s en médiane sur 81 runs, jusqu'à 431 s. Le chrono tournait, l'écran ne montrait rien.

Ce qu'un run `claude` charge au démarrage, relevé dans les transcripts et les journaux de débogage (`claudeDebugLog`) :

- les 19 plugins du profil et de l'organisation, et jusqu'à 68 serveurs MCP en `mcp: claudeai` ;
- les hooks des plugins du profil : ecc (8 événements, dont un observateur par session), impeccable, superpowers, suivi-projet, caveman. Leurs hooks SessionStart injectent dans le run des consignes qui ne le concernent pas (« CAVEMAN MODE ACTIVE », résumé de la session précédente) et lancent des process `node` et `sh`. Un hook Git Bash a échoué en manque de mémoire (`cygheap read copy failed`, Win32 error 299) ;
- un verrou sur `~\.claude.json`, partagé par toutes les instances de claude du poste.

Mesure du même jour, `claude -p` en haiku dans le dossier d'AgentPO, connecteurs ouverts, poste calme, deux passes de chaque :

| | prêt (`init`) | total |
|---|---|---|
| hooks du profil | 6,2 à 7,9 s | 10,9 à 14,1 s |
| `disableAllHooks` | 3,7 s | 7,1 à 7,3 s |

Les plugins ne peuvent pas être coupés : les skills d'AgentPO appellent des skills de plugins (product-management, design, ecc, impeccable, anthropic-skills). `--bare` ne lit pas le login OAuth, `--safe-mode` coupe les skills du projet : aucun des deux ne convient. claude ne sait couper les hooks que tous à la fois.

## Décision

- **Hooks coupés par défaut** : un run `claude` part avec `--settings {"disableAllHooks":true}`. Cela coupe les hooks du profil, des plugins et du projet du `cwd`, dont `graphify hook-guard` d'AgentPO (un rappel d'utiliser le graphe, sans rôle de garde). Décision d'Arnaud du 26 novembre 2026 : tout couper, caveman compris ; un style de compte rendu se demande dans les consignes du fournisseur.
- **`hooks: keep`** dans le manifeste rend les hooks à une action qui en a besoin. Liste fermée `HOOK_MODES = [none, keep]`, validée au chargement et revalidée dans `claudeArgs`, comme `mcp` (ADR-0020). Absent ou `none` : hooks coupés. Une suite (ADR-0012) prend `hooks` du registre, jamais de l'instantané.
- **Argument constant** : la chaîne JSON passée à `--settings` vient du code, jamais d'un `meta.json` ni d'un compte rendu (ADR-0015).
- **Démarrage visible** : tant que `system/init` n'est pas arrivé, l'écran Run dit que claude démarre, avec le temps écoulé, et signale un démarrage plus long que d'habitude. Le worker enregistre `bootMs`, du lancement de claude à `system/init`, dans `meta.json` ; la fiche du run l'affiche.

## Conséquences

- Un run démarre environ deux fois plus vite sur un poste calme, sans process de hook, et son compte rendu n'hérite plus du style ni de la mémoire de la session interactive d'Arnaud.
- Une action qui comptait sur un hook (garde, journal, injection de contexte) doit déclarer `hooks: keep`. Aucune action d'AgentPO n'en a besoin au 26 novembre 2026.
- La contention sur `~\.claude.json` et le nombre de serveurs MCP restent : ce sont les pistes suivantes si des démarrages lents persistent, à lire dans `claude-debug.log`.
- `bootMs` permet de suivre la durée de démarrage dans le temps, run par run.
