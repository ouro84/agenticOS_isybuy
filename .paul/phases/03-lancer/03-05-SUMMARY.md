# 03-05 — Actions-skills : SUMMARY

17 novembre 2026 · issue #15 · commits `44ef7b3`, `677474c` (AgenticOS), `073f6b7` (AgentPO)

Livré hors cérémonie PAUL (carte blanche d'Arnaud) : pas de PLAN ni d'audit formels. La conception est dans ADR-0014, la revue indépendante a été faite par un sous-agent avant le commit.

## Ce qui est livré

- **Mode skill du runner claude** (ADR-0014) : champs `skill`, `skill_file`, `skill_args` ; consigne commune `prompts/_skill.md` ; préambule en prompt système (`runs/<id>/system-prompt.md`, `--append-system-prompt-file`) pour `skill`, en tête de consigne pour `skill_file`.
- **`add_dirs`** : dossiers passés à `--add-dir`, chemin littéral ou `{{param}}` de type `path`, vérifiés au lancement ; racine de volume et préfixes `\\?\`, `\\.\` refusés.
- **`pattern`** sur un paramètre `string` ou `text`, vérifié par le CLI, le serveur et le formulaire.
- **Suites** : le mode est gardé si le registre le déclare encore ; seuls les dossiers littéraux du registre sont reconduits.
- **Interface** : puce « Skill : … » et motif attendu dans le formulaire de lancement.
- **Actions déclarées** : `specs-reader-dossier`, `specs-reader-ticket` (`providers/specs-reader/`), `product-spec`, `refinement-council` (manifeste d'AgentPO). Le registre porte 10 actions.

## Preuves

- Tests : 667, un échec de délai sous charge qui passe seul. `npm run typecheck` vert.
- Revue indépendante (Opus) : 5 constats, tous corrigés avant commit (dossier d'une suite issu d'un paramètre, contournement de la racine par `\\?\`, contrôle de racine absent de `claudeArgs`, défaut relatif d'un paramètre `path`, motif qui sort de son ancrage).
- Trois runs de fumée réels sur Haiku, 0,46 $ :

| Run | Statut | Enseignement |
|---|---|---|
| `20261117-094836-specs-reader-ticket-6bb4` | PANNE | skill chargé par `/skill` ; règle `node` sur le mauvais dossier du plugin |
| `20261117-094837-refinement-council-c84b` | INCONNU | `skill_file` et `--add-dir` passent ; ligne `STATUT:` absente |
| `20261117-094839-product-spec-f08d` | PARTIEL | `graphify query` accepté ; écriture dans `specs/` refusée malgré `Edit(specs/**)` |

Les trois CR portent une section « Points à trancher » : la consigne commune tient. Aucune écriture Jira.

## Écarts et suites

- Les trois défauts ont un correctif (règles de specs-reader, disposition de `skill_file`, variantes de la règle d'écriture) ; **aucun n'a été rejoué en réel**, le budget de trois runs étant consommé. Recette à faire par Arnaud : rejouer les trois actions depuis le dashboard.
- Le `system/init` du 17 novembre liste `Artifact` et `anthropic-skills:product-refinement-council`, absents le 9 novembre : la visibilité d'un skill synchronisé en `-p` varie. `skill_file` est gardé pour le council.
- Différés : `graphify query` non accordé au council ; `python -c` refusé aux agents (constat déjà ouvert) ; ReDoS d'un `pattern` de manifeste (source de confiance, borne de 200 caractères).
