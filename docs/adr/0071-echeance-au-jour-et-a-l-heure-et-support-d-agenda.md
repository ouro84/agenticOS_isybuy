# ADR-0071 — Échéance au jour et à l'heure, support d'agenda lu dans la lignée du run

Statut : Acceptée · 11 décembre 2026

Issue #250 (suite de #248), grilling du 11 décembre 2026 (plan `docs/superpowers/plans/2026-12-11-pieces-produites-et-icone-agenda.md`, deuxième lot). Complète ADR-0054 (clé de manifeste `echeance`) et ADR-0055 (support d'une réunion lu à l'ouverture de l'Accueil), sans les remplacer. S'appuie sur ADR-0070 (pièces héritées par les suites, `ancestorsOf`). ADR-0015 tient : la valeur d'échéance est relue d'un `meta.params` modifiable, validée, jamais passée à une ligne de commande.

## Contexte

L'agenda reliait une réunion à son run par le **jour** seul (ADR-0055) : le dernier run de l'action de préparation dont l'échéance valait le jour de la réunion. Deux réunions le même jour avec la même action partageaient donc le même support : la préparation de la seconde écrasait celle de la première. Le support ne s'ouvrait en outre que depuis la ligne de support, et une suite sans fichier propre (révision) n'avait plus de pièce à ouvrir : le fichier était resté chez son parent.

## Décision

### L'échéance peut porter une heure

- Forme admise dans le paramètre désigné par `echeance` : `AAAA-MM-JJ` (comme avant) ou `AAAA-MM-JJ_HHMM` (heure locale du poste, `0000` à `2359`). Le jour doit exister au calendrier, l'heure aussi : `2026-12-14_2561`, `2026-12-14_10`, `2026-02-30_1000`, un suffixe ou un saut de ligne final donnent « pas d'échéance ».
- `echeanceOf` rend **toujours le jour seul** : le tri de « À décider », les bandes et `DecideItem.echeance` ne changent pas. `echeanceTimeOf(action, params)` (nouveau, `src/server/decide.ts`) rend `HHMM`, ou `null` pour un jour seul ou une valeur fausse.
- Le chargeur ne change pas de règle (le paramètre reste de type `string`) ; son commentaire dit que la valeur est un jour ou un jour + heure.

### Le support d'une réunion est le run de son heure

- `prepOf` retient les runs de l'action dont le jour vaut celui de la réunion **et**, quand leur échéance porte une heure, dont l'heure vaut l'heure locale du début de la réunion. Une échéance au jour seul garde la règle d'avant : le dernier run du jour sert toutes les réunions du jour. Le plus récent des runs retenus gagne.
- `MeetingPrep.value` est la valeur que « Préparer » envoie dans le paramètre d'échéance : `AAAA-MM-JJ_HHMM` du début local de la réunion si le motif (`pattern`) du paramètre accepte cette forme, sinon le jour. Un paramètre sans motif reçoit le jour : seul un motif déclaré dit que l'action sait lire une heure. L'écran n'envoie plus `meeting.day`.
- L'heure locale vient d'une fonction injectable (`timeOf`, comme `dayOf`), à l'heure du poste par défaut.

### Le support suit la lignée du run

- `Support.output` (état `ready`) devient `{ runId, n, name }` : `runId` est celui du run qui **possède** le fichier, `n` sa position dans les `outputs` de ce run. C'est le dernier run de la réunion s'il a une pièce ouvrable, sinon son plus proche ancêtre qui en a une (`supportOutputOf`, `ancestorsOf` d'ADR-0070 : bornée par `MAX_CHAIN_STEPS`, arrêt sur boucle ou parent absent de l'index). Premier `.pptx`, sinon première pièce ouvrable, jamais un `.html` (règle de `supportOutput`, inchangée). Un index sans `get` ne remonte pas : seules les pièces propres comptent.
- `Support.runId` reste le dernier run (état, liens, « À décider ») ; `output.runId` ne sert qu'à adresser l'ouverture `(runId, n)` par la route existante, qui revalide tout (ADR-0033, ADR-0070). Aucun chemin ne sort du serveur.
- Le champ `pending` ne change pas ; `output` est rendu aussi en brouillon.

### L'écran

- Sur la ligne d'une réunion dont le support est prêt avec une pièce : un bouton-icône (PPT ou DOC selon l'extension), à côté du titre, **même quand l'item « À décider » est encore en brouillon**. Son nom accessible est « Ouvrir <nom du fichier> dans l'application associée » : l'application dépend du poste, elle n'est jamais nommée. Il ouvre `(output.runId, output.n)`.
- Un dépliant « Pièces » sur la même ligne charge `GET /api/runs/:id` du dernier run **à son ouverture seulement** (le composant n'existe qu'ouvert, la lecture se refait à chaque ouverture) et affiche `RunOutputs` : les pièces du run, puis celles de ses ancêtres, avec les deux gestes (ouvrir, afficher dans l'explorateur), les gardes et l'aperçu d'ADR-0033. Un seul dépliant est ouvert à la fois.
- Une erreur d'ouverture (503, 404, 403…) passe par `outputErrorText` : une phrase par code connu, jamais le texte reçu. Aucun chemin n'est affiché.
- La ligne de support garde son rôle (état, heure, liens) ; son bouton « Ouvrir le support » vise désormais `output.runId`.

## Conséquences

- **Un fournisseur qui prépare des réunions** déclare `echeance: <param>` sur un paramètre à motif qui accepte `AAAA-MM-JJ_HHMM` ; sinon rien ne change pour lui (jour seul, comportement d'avant, identique à l'octet).
- **Les runs anciens** dont le paramètre d'échéance porte déjà `AAAA-MM-JJ_HHMM` gardent leur échéance ; ceux qui n'ont que la date seule restent reliés au jour : ils serviront les deux réunions d'un même jour tant qu'aucun run plus récent ne porte une heure.
- **Une réunion déplacée** change d'heure : le run préparé à l'ancienne heure n'est plus relié, la réunion propose « Préparer » à nouveau. Limite acceptée plutôt qu'un lien par identifiant d'événement, que l'OS ne connaît pas.
- **Fuseau** : l'heure comparée est l'heure locale du poste (celle de `dayOf` pour le jour). Un fournisseur qui écrit l'heure dans un autre fuseau (le brief matinal : Paris) suppose un poste réglé sur le même fuseau ; sinon aucun run n'est relié à sa réunion et « Préparer » envoie une heure locale. Non géré par l'OS, qui ne connaît pas le fuseau du fournisseur.
- **Pièce disparue** : l'icône est posée d'après les noms de `meta.outputs`, sans lire le disque (comme « Ouvrir le support » avant elle). Un fichier déplacé ou supprimé garde son icône ; le clic dit « Fichier indisponible » et le dépliant le montre grisé. Accepté : lire l'état de chaque pièce à chaque lecture de l'agenda coûterait un accès disque par réunion.
- **Un seul fichier d'icône par réunion** : le premier `.pptx` de la lignée. Les autres pièces se lisent dans le dépliant.
- **Hors Windows**, rien ne change : les gestes d'ouverture rendent 503, l'icône montre la phrase « Ouverture indisponible sur ce poste ».
- Le serveur n'écrit toujours rien ; `agenda.json` et les runs sont lus, pas modifiés.
