# ADR-0012 — Rejouer et Continuer : relance par le registre, reprise par `--resume --fork-session`

Statut : Acceptée · 16 octobre 2026

Précise ADR-0002, ADR-0006, ADR-0009 et ADR-0011 sans les remplacer. Séance de grilling : `.paul/phases/03-lancer/03-grilling-rejouer-continuer.md`.

Amendée par ADR-0015 (modèle et délai pris au registre) et ADR-0022 (outils et dossiers pris au registre au départ de la suite : une suite peut avoir plus de droits que son parent).

## Contexte

R20 demande de relancer une action avec les mêmes paramètres, R21 de reprendre un run par `--resume` avec une consigne saisie par Arnaud, R22 d'afficher les runs liés comme une chaîne. M3 réutilisera la reprise pour « Autoriser et continuer » avec des outils en plus (ADR-0006). D'après la documentation de Claude Code (2.1.278) : une session se reprend sur la même machine seulement, elle est conservée 30 jours par défaut, `--resume` sans `--fork-session` réutilise le même identifiant (deux reprises simultanées mêlent leurs messages), un `-p --resume` démarre dans le mode de permission d'un nouveau `-p`, et le coût rapporté d'une reprise inclut les runs précédents.

## Décision

- **Rejouer** relance l'action du registre actuel avec les valeurs de paramètres du run (`meta.params`, défauts compris) par le chemin habituel (`agenticos run … --replay-of <id>`). Le nouveau run prend son propre instantané. Il porte `replayOf`. Une entrée héritée du journal AgentPO se rejoue si son action est déclarée.
- **Continuer** est la commande `agenticos continue <id>` ; elle partage `launchRun`, la file, le verrou et l'anti-doublon d'ADR-0011, et les codes de sortie 0 à 4. La consigne arrive par `--prompt-file` ou par l'entrée standard quand ce n'est pas un terminal (64 Ko au plus).
- Le CLI refuse (code 2, aucun run créé) un parent non final, d'un autre runner que `claude`, sans `sessionId`, d'une autre machine, dont le `cwd` n'existe plus, dont le fichier de session est absent, ou dont l'action n'est plus déclarée.
- La suite exécute l'instantané du parent (même `cwd`, même modèle, même timeout), consigne remplacée et préambule réinjecté, avec `claude -p --resume <sessionId> --fork-session`. Ses `allowedTools` sont ceux du parent encore déclarés dans le registre. Aucun `--permission-mode`, aucun outil ajouté : une suite n'a jamais plus de droits que son parent. M3 ajoutera des outils par une liste interne `extraTools`, vide d'ici là.
- `meta.json` d'une suite porte `parentRunId`, `rootRunId` et `resumeSessionId`. Les runs forment un arbre ; un run qui a une suite sort de la boîte CR.
- Clé d'anti-doublon d'une suite : `continue:<parentRunId>`.

## Conséquences

- Continuer depuis n'importe quel run d'une chaîne reprend exactement la fin de ce run, et un Stop sur une suite n'abîme pas la session de son parent.
- Continuer est indisponible au-delà de la rétention des sessions de Claude Code et sur un run synchronisé depuis un autre PC ; l'interface le dit avant tout lancement.
- Rejouer peut exécuter une consigne différente de celle du run d'origine si le manifeste a changé ; chaque run garde la sienne dans son instantané.
- `--replay-of` et `continue-of` deviennent des noms réservés du CLI.
- « Autoriser et continuer » (M3) se construit sur `continue` en ajoutant des outils vérifiés par le CLI.
