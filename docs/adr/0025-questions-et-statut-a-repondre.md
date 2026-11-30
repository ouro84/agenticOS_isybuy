# ADR-0025 — Questions de l'agent et verdict `A_REPONDRE`

Statut : Acceptée · 23 novembre 2026

Complète ADR-0005 (contrat de CR et statuts). Issue #29. Précisée le 25 novembre 2026 par ADR-0031 (champ `ref`, issue #30).

## Contexte

Un agent en `claude -p` n'a pas d'interlocuteur : quand le skill attend un choix, il prend l'option la plus prudente et liste des « Points à trancher » dans le rapport. Arnaud doit alors relire le CR, répondre dans un message libre et cliquer « Continuer ». Les questions n'ont aucune forme lisible par l'outil, aucune réponse n'est tracée, et un CR bloqué par une question finit en `PARTIEL`, indiscernable d'un CR où une source manque.

## Décision

- **Bloc `questions`.** Le CR peut se terminer par un seul bloc ` ```questions ` contenant un tableau JSON. Champs d'une question : `id`, `question`, `type` (`unique`, `multiple` ou `libre`), `options` (`id`, `libelle`), `recommandation` (ids d'options), `raison`, `source_manquante`, `source`, `theme`, `bloquante`, `ref` (facultatif, voir la précision du 25 novembre 2026). `id` : lettres, chiffres, `-` ou `_`, 40 caractères au plus, stable d'un run à l'autre pour une même question.
- **Plafonds.** 20 questions au plus par bloc ; bloc de 64 Ko au plus.
- **Analyse de secours.** Le motif `> **Q.**` n'est cherché dans le CR que s'il n'y a aucun bloc `questions`. Un bloc présent l'emporte toujours, même invalide : il donne alors une erreur, et le motif est ignoré.
- **Verdict `A_REPONDRE`.** Nouveau verdict (`STATUT: A_REPONDRE — <n> question(s) bloquante(s)`), code de sortie 3, toast, groupe `a-repondre` en tête de la boîte CR. Il s'emploie seulement quand une question empêche de finir, jamais avec un bloc `propositions` : les écritures se proposent dans la suite, à jour des réponses. Des questions non bloquantes accompagnent n'importe quel autre statut.
- **Boîte CR.** Un `A_REPONDRE` qui porte au moins une question exploitable (sans `issue`), sans suite ni classement, reste dans la boîte, lu ou non, comme `A_VALIDER` avec propositions (ADR-0015). Dès qu'il a une suite, il en sort. Sans question exploitable (bloc absent ou invalide), il suit la règle ordinaire : il sort une fois lu.
- **Classer sans répondre.** Arnaud peut sortir un `A_REPONDRE` de la boîte sans répondre (session expirée, `cwd` changé, run de l'autre poste, ou simple choix) : même marque `decision: { outcome: 'refused', at }` du `marks.json` que le refus d'un `A_VALIDER`, par la même route `POST`/`DELETE /api/runs/:id/decision` et `MarksStore`. Classé, le run sort de la boîte une fois lu ; l'envoi des réponses est refusé (409 `refused`) tant que le classement tient. « Annuler » retire la marque et le remet dans la boîte. Sans question exploitable, la décision est refusée (409 `no-question`).
- **`reponses.json`.** Les réponses d'Arnaud sont écrites par le serveur seul (ADR-0010), par `writeJsonAtomic`, dans le dossier du run, et relues à chaque requête (ADR-0003). Chaque brouillon porte l'empreinte des questions affichées ; un brouillon d'empreinte différente est ignoré, et un envoi sur des questions changées est refusé (409 `questions-changed`). Le champ facultatif `previousSends` (`{ sentAt, childRunId }`, 20 au plus, le plus récent en dernier, `schemaVersion` inchangé) garde la trace des envois dont la suite a fini en `ECHEC`, `TIMEOUT` ou `ARRETE` : un brouillon ou un renvoi y range l'envoi courant avant de remettre `sentAt` et `childRunId` à null ou de les remplacer. Un fichier sans ce champ reste valide ; une liste mal formée rend tout le fichier invalide.
- **Consigne générée par le serveur.** La suite qui porte les réponses reçoit une consigne composée par le serveur, jamais par l'agent. Le texte des questions et des réponses y est cité entre délimiteurs aléatoires, comme `authorizationPrompt` (ADR-0015).
- **Lien source borné.** `source` ne s'ouvre que si le fichier existe, reste dans le `cwd` ou l'un des `add_dirs` littéraux de l'action du registre après `realpath` (ni `..` ni lien symbolique sortant) et porte l'une des extensions `.md .txt .json .yaml .yml .csv .html .pdf`.
- **Contrat agent.** `prompts/_statut.md` définit le format ; `prompts/_skill.md` demande de reprendre les « Points à trancher » dans le bloc, et des points qui empêchent de finir donnent `A_REPONDRE` (et non plus `PARTIEL`).

## Conséquences

- Ajouter un verdict touche les agents de tous les fournisseurs (ADR-0005) : le préambule change, les fournisseurs n'ont rien à adapter.
- Le contenu du CR, de `meta.json` et de `reponses.json` reste une donnée non fiable (ADR-0015) : relu champ par champ, jamais passé dans une ligne de commande.
- Un double envoi se heurte à 409 `already-answered` ou au refus doublon du CLI (ADR-0011) : jamais deux suites.
- Un CR ancien qui finit en `PARTIEL` avec des « Points à trancher » reste lisible ; seule l'analyse de secours peut en tirer des questions.
- `RunSummary.questionsCount` expose le nombre de questions exploitables (sans `issue`) rangées dans `meta.json`, quel que soit le verdict ; il vaut 0 pour un run antérieur à #29, dont les questions ne sont relues que dans le CR.
- Limites acceptées, relevées en relecture :
  - le lien « Ouvrir » vérifie le confinement lexicalement avant tout accès disque (chemins UNC, chemins de périphérique et flux de données alternatifs refusés), puis par `realpath`. Un lien symbolique placé dans le dossier et pointant vers un partage réseau reste suivi : le créer demande un privilège ;
  - le script d'ouverture ne revérifie pas le confinement (fenêtre TOCTOU acceptée) : le programme ouvrant vient de la liste d'extensions autorisées ;
  - un `.html` s'ouvre dans le navigateur par défaut (`file://`) ;
  - un nom de fichier contenant `#` ne s'ouvre pas (le fragment est coupé) ;
  - un `reponses.json` envoyé bloque tout nouvel envoi, sauf si la suite a fini en `ECHEC`, `TIMEOUT` ou `ARRETE` ;
  - le brouillon ne garde que les questions touchées ou commentées ;
  - une réponse héritée d'un ancêtre est reprise seulement si elle n'est pas « plus tard » et colle encore à la question (options, type, recommandation) ; sinon la question repart ouverte, son commentaire gardé ;
  - la consigne générée est bornée à 64 Ko comme celle de Continuer : au-delà, brouillon et envoi rendent 413 `prompt-too-long`.

## Précision du 25 novembre 2026 (#30)

- **Champ `ref`** : texte neutre d'une ligne qui dit à quoi la question se rapporte (ticket, US, périmètre). Facultatif, 120 caractères au plus, nettoyé comme `theme` (une ligne, caractères invisibles ou de contrôle retirés et signalés). Un `ref` fautif (non textuel, trop long, caractères refusés) est ignoré avec un avertissement : la question reste exploitable, pour qu'un agent qui émettait déjà ce champ avant #30 ne perde pas ses questions. Il sert à la cible d'un envoi pour retrouver le livrable à réviser (ADR-0031).
- **Analysé dès #30** : l'analyse du bloc, la relecture de `meta.json` et le texte envoyé à une cible le prennent en compte. Une question sans `ref` garde la même empreinte qu'avant : le champ n'entre dans la forme canonique que s'il est présent, et les brouillons de `reponses.json` restent valides. De même, `meta.json` ne porte la clé `ref` que pour une question qui en a une : le `meta.json` d'un run sans `ref` reste identique à l'octet (M5).
- **Documenté plus tard** : `prompts/_statut.md` ne le décrit qu'après la fin de l'observation de M5 (30 novembre 2026), dans une PR à part qui régénère les empreintes de `test/fixtures/m5/`. Changer le préambule maintenant changerait la consigne de tous les runs. D'ici là, seules les consignes de fournisseur qui le demandent elles-mêmes l'émettent (`qa-testabilite`). Fait le 30 novembre 2026 (#123) : le préambule décrit `ref`, empreintes de `test/fixtures/m5/` régénérées.
