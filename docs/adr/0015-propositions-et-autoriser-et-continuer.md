# ADR-0015 — Propositions bornées par le manifeste, accord par numéro, décision portée par la suite

Statut : Acceptée · 17 novembre 2026

Précise ADR-0005, ADR-0006, ADR-0010 et ADR-0012 sans les remplacer. Plan détaillé : `.paul/phases/04-decider/04-plan-m3.md`.

Amendée par ADR-0022 (23 novembre 2026) : une suite prend les outils et les dossiers littéraux du registre au moment où elle part, plus les outils cochés, et non plus ceux du parent encore déclarés.

## Contexte

ADR-0006 pose le principe : un agent décrit l'écriture qu'il n'a pas le droit de faire, finit en `A_VALIDER`, et « Autoriser et continuer » relance sa session avec les outils cochés. Elle ne dit pas ce qui borne un outil proposé. Or le compte rendu d'un agent est une donnée non fiable : une page lue, un ticket ou un fichier peut y avoir glissé une proposition. Sans borne, un CR piégé pourrait faire accorder `Bash(*)` sous un aperçu anodin.

D'après la documentation de Claude Code, les règles s'évaluent dans l'ordre deny, ask, allow : une règle `ask` du `.claude/settings.json` du `cwd` l'emporte sur un `--allowedTools`, et un `ask` sans réponse est refusé en `-p`.

## Décision

- **Les outils proposables se déclarent dans le manifeste** : champ `proposable_tools` d'une action claude, noms MCP complets (`mcp__<serveur>__<outil>`), sans joker ni spécificateur, 20 au plus. Un agent ne peut proposer que ces outils ; le préambule les lui liste. Écarté : lire la liste `ask` du `settings.json` (les droits d'une action ne se liraient plus dans son manifeste, contre ADR-0014, et l'OS dépendrait du format de réglages d'un fournisseur). Écarté : outil libre soumis à la seule vigilance d'Arnaud.
- **Format** : un seul bloc clôturé ` ```propositions ` en fin de rapport, tableau JSON d'objets `{ outil, cible, apercu }`, 20 items et 32 Ko au plus. Plusieurs blocs ou aucun : rien n'est autorisable. Un item invalide reste affiché, jamais cochable. Le verdict `A_VALIDER` reste celui de l'agent même si le bloc est illisible.
- **L'accord passe par des numéros** : `agenticos continue <id> --allow 1,3`. Aucun texte venu du CR n'arrive en argument ; la règle d'outil passée à claude est la chaîne du registre. La consigne de la suite est générée par le CLI ; Arnaud peut y joindre une précision.
- **L'accord est lié à ce qui était affiché** : le serveur sert une empreinte des propositions (sha256 de leur forme canonique), le dashboard la renvoie avec les numéros cochés, et le CLI refuse (`--expect`) si les propositions relues du `meta.json` ne donnent plus la même. Un fichier réécrit entre l'affichage et le clic, par un tiers ou par un conflit de synchronisation, ne fait donc pas accorder autre chose que ce qui a été lu.
- **Les textes de l'agent restent des citations** : dans la consigne de la suite, la cible et l'aperçu de chaque proposition sont encadrés par un délimiteur aléatoire, et la liste des numéros retenus est rappelée en dernière ligne, après la précision d'Arnaud.
- **Une décision par run** : les propositions non cochées sont refusées. L'autorisation est un fait porté par la suite (`authorization` dans son `meta.json`) ; le refus est une marque du serveur dans `marks.json`, annulable. Un `A_VALIDER` qui porte des propositions reste dans la boîte CR jusqu'à sa décision, lu ou non, ou jusqu'à sa première suite (réponses à ses questions, ADR-0025, ou Continuer) : comme tout run qui a une suite (ADR-0012), il en sort et la décision passe à la suite (précision du 25 novembre 2026).
- **Le droit accordé ne vit que dans cette suite** : une suite autorisée ne propose pas à son tour, et une suite de cette suite perd l'outil.
- **Modèle et délai d'une suite viennent du registre**, plus de l'instantané du parent (amende ADR-0012) : un `meta.json` modifié ne change ni l'un ni l'autre.
- Bash et PowerShell ne sont pas proposables : il faudrait une règle à spécificateur, donc du texte d'agent dans une règle.

## Conséquences

- Un outil non déclaré proposable ne se propose pas : l'agent finit en `PARTIEL` et décrit ce qu'il n'a pas fait.
- L'accord porte sur l'outil, pas sur la cible (risque déjà accepté par ADR-0006). L'écran le dit, et la suite liste les appels réellement faits avec les outils accordés.
- Un outil proposable ne doit pas figurer en `ask` dans le `settings.json` du `cwd` : il y resterait refusé malgré l'accord. Non listé, il est refusé en `-p` et demandé en session interactive, ce qui garde la protection.
- Ré-autoriser est possible après une suite finie en `ECHEC`, `TIMEOUT` ou `ARRETE`, avec l'avertissement qu'elle a pu écrire en partie.
- Le runner refuse un instantané dont un outil ou le modèle a la forme d'une option : l'instantané d'un run en file est relu d'un `meta.json` synchronisé (revue de sécurité du 17 novembre).
- La preuve de M3 passe par le faux claude des tests. L'écriture réelle validée depuis le dashboard reste la recette d'Arnaud.
