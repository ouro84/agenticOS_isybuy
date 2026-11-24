# ADR-0025 — Questions de l'agent et verdict `A_REPONDRE`

Statut : Acceptée · 23 novembre 2026

Complète ADR-0005 (contrat de CR et statuts). Issue #29.

## Contexte

Un agent en `claude -p` n'a pas d'interlocuteur : quand le skill attend un choix, il prend l'option la plus prudente et liste des « Points à trancher » dans le rapport. Arnaud doit alors relire le CR, répondre dans un message libre et cliquer « Continuer ». Les questions n'ont aucune forme lisible par l'outil, aucune réponse n'est tracée, et un CR bloqué par une question finit en `PARTIEL`, indiscernable d'un CR où une source manque.

## Décision

- **Bloc `questions`.** Le CR peut se terminer par un seul bloc ` ```questions ` contenant un tableau JSON. Champs d'une question : `id`, `question`, `type` (`unique`, `multiple` ou `libre`), `options` (`id`, `libelle`), `recommandation` (ids d'options), `raison`, `source_manquante`, `source`, `theme`, `bloquante`. `id` : lettres, chiffres, `-` ou `_`, 40 caractères au plus, stable d'un run à l'autre pour une même question.
- **Plafonds.** 20 questions au plus par bloc ; bloc de 64 Ko au plus.
- **Analyse de secours.** Sans bloc exploitable, le serveur cherche le motif `> **Q.**` dans le CR. Quand le bloc et le motif coexistent, le bloc gagne et le motif est ignoré.
- **Verdict `A_REPONDRE`.** Nouveau verdict (`STATUT: A_REPONDRE — <n> question(s) bloquante(s)`), code de sortie 3, toast, groupe `a-repondre` en tête de la boîte CR. Il s'emploie seulement quand une question empêche de finir, jamais avec un bloc `propositions` : les écritures se proposent dans la suite, à jour des réponses. Des questions non bloquantes accompagnent n'importe quel autre statut.
- **Boîte CR.** Un `A_REPONDRE` sans suite reste dans la boîte, lu ou non, comme `A_VALIDER` avec propositions (ADR-0015). Dès qu'il a une suite, il en sort.
- **`reponses.json`.** Les réponses d'Arnaud sont écrites par le serveur seul (ADR-0010), par `writeJsonAtomic`, dans le dossier du run, et relues à chaque requête (ADR-0003). Chaque brouillon porte l'empreinte des questions affichées ; un brouillon d'empreinte différente est ignoré, et un envoi sur des questions changées est refusé (409 `questions-changed`).
- **Consigne générée par le serveur.** La suite qui porte les réponses reçoit une consigne composée par le serveur, jamais par l'agent. Le texte des questions et des réponses y est cité entre délimiteurs aléatoires, comme `authorizationPrompt` (ADR-0015).
- **Lien source borné.** `source` ne s'ouvre que si le fichier existe, reste dans le `cwd` du run après `realpath` (ni `..` ni lien symbolique sortant) et porte l'une des extensions `.md .txt .json .yaml .yml .csv .html .pdf`.
- **Contrat agent.** `prompts/_statut.md` définit le format ; `prompts/_skill.md` demande de reprendre les « Points à trancher » dans le bloc, et des points qui empêchent de finir donnent `A_REPONDRE` (et non plus `PARTIEL`).

## Conséquences

- Ajouter un verdict touche les agents de tous les fournisseurs (ADR-0005) : le préambule change, les fournisseurs n'ont rien à adapter.
- Le contenu du CR, de `meta.json` et de `reponses.json` reste une donnée non fiable (ADR-0015) : relu champ par champ, jamais passé dans une ligne de commande.
- Un double envoi se heurte à 409 `already-answered` ou au refus doublon du CLI (ADR-0011) : jamais deux suites.
- Un CR ancien qui finit en `PARTIEL` avec des « Points à trancher » reste lisible ; seule l'analyse de secours peut en tirer des questions.
- `RunSummary.questionsCount` expose le nombre de questions ; il vaut 0 tant que l'analyse n'est pas branchée.
- Limites acceptées, relevées en relecture :
  - le lien « Ouvrir » vérifie le confinement lexicalement avant tout accès disque (chemins UNC, chemins de périphérique et flux de données alternatifs refusés), puis par `realpath`. Un lien symbolique placé dans le dossier et pointant vers un partage réseau reste suivi : le créer demande un privilège ;
  - le script d'ouverture ne revérifie pas le confinement (fenêtre TOCTOU acceptée) : le programme ouvrant vient de la liste d'extensions autorisées ;
  - un `.html` s'ouvre dans le navigateur par défaut (`file://`) ;
  - un nom de fichier contenant `#` ne s'ouvre pas (le fragment est coupé) ;
  - un `reponses.json` envoyé bloque tout nouvel envoi, sauf si la suite a fini en `ECHEC`, `TIMEOUT` ou `ARRETE` ;
  - le brouillon ne garde que les questions touchées ou commentées.
