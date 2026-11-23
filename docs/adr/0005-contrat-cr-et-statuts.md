# ADR-0005 — Contrat de compte rendu et statuts

Statut : Acceptée · 8 octobre 2026 · Complétée par 0025

## Contexte

AgentPO a déjà un contrat qui fonctionne : la consigne commune `_statut.md` impose une première ligne `STATUT: OK|PARTIEL|PANNE — cause`, que le lanceur lit pour journaliser. Il faut un contrat unique pour tous les fournisseurs, qui distingue le verdict de l'agent de l'état technique du process.

## Décision

- Le CR est le message final de l'agent (champ `result` du flux `stream-json`). Le CLI le précède d'un frontmatter : action, paramètres, statut, début, durée, coût, `session_id`, run parent.
- L'OS injecte en tête de chaque consigne son propre préambule `_statut.md`. Ce fichier est la seule définition du format attendu des agents.
- **Verdicts de l'agent**, lus sur la première ligne `STATUT: <valeur> — <cause>` :
  - `OK` : travail fait.
  - `PARTIEL` : travail fait en partie, cause donnée.
  - `PANNE` : travail non fait.
  - `A_VALIDER` : travail fait, des propositions attendent une décision (ADR-0006).
  - `INCONNU` : ligne absente ou illisible.
- **États techniques**, posés par le CLI : `EN_COURS`, `ECHEC` (process sorti en erreur ou orphelin), `TIMEOUT`, `ARRETE` (Stop).
- Le CLI sort en code 0 seulement sur `OK` ; tout autre statut donne un code non nul, comme le lanceur actuel d'AgentPO.

## Conséquences

- Le préambule d'AgentPO (`scripts\consignes\_statut.md`) est remplacé par celui de l'OS lors de la bascule (roadmap M5).
- Le runner `script` produit un CR à partir de sa sortie standard et de son code de sortie ; un script peut aussi écrire une ligne `STATUT:` en tête.
- Ajouter un verdict passe par une nouvelle ADR, car il touche les agents de tous les fournisseurs.
- Précision du 15 octobre 2026 (M1, action `brief-etat`) : une action dont le travail est de rapporter l'état d'un autre système porte en verdict l'état observé, pas le travail de lecture. `PANNE` signifie alors que le système observé est en panne ; la cause distingue les deux cas (« brief : … » contre « lecture : … »). Sans cela, le dashboard ne verrait jamais un brief en échec.
- Précision du 17 novembre 2026 (M2, ADR-0014) : pour une action en mode skill, le préambule n'est plus en tête de la consigne mais dans le prompt système ajouté (`--append-system-prompt-file`), parce qu'une commande `/skill` ne s'étend qu'en tête de message. L'OS injecte toujours son préambule, et `_statut.md` reste la seule définition du format.
