# ADR-0013 — Registre relu à la demande, sans version conservée ; dérive en données

Statut : Acceptée · 16 octobre 2026

Précise ADR-0001 et ADR-0002 sans les remplacer. Séance de grilling : `.paul/phases/03-lancer/03-grilling-registre-et-actions-v1.md`.

## Contexte

R2 demande que le serveur recharge le registre quand un manifeste change, R3 qu'une consigne d'AgentPO sans action déclarée se voie, R4 qu'une action invalide n'empêche pas les autres de charger et que l'erreur s'affiche avec sa ligne. Aujourd'hui le serveur charge le registre une fois au démarrage, alors que le CLI relit le fichier à chaque run : les deux peuvent diverger. `fs.watch` est peu fiable sur un dossier OneDrive. AgentPO ne peut pas être modifié depuis AgenticOS pour le moment.

## Décision

- Le serveur relit le registre **à la demande** : il garde la signature `stat` (mtime, taille) de chaque fichier lu (racine, inclus, `prompt_file`) et recharge quand une requête qui en dépend trouve une signature changée. Aucun minuteur dédié ; le hub, qui sonde déjà le journal hérité, diffuse `rescan` quand l'empreinte du registre rechargé change.
- **Aucune version conservée** : le serveur montre ce que le CLI verrait. Un manifeste illisible perd ses actions jusqu'à sa réparation ; ses erreurs (fichier:ligne) s'affichent dans l'écran des actions et dans `/api/health`.
- `legacy_journal` n'est pas rechargé (redémarrage nécessaire, signalé ; clé retirée le 30 novembre 2026, ADR-0043) ; `.claude/settings.json`, skills, `state/` et `runs/` ne déclenchent jamais de rechargement.
- **Dérive** : une liste `drift` (dossier, glob, motifs ignorés) dans `actions.yaml` racine. Une consigne est déclarée si un `prompt_file` d'une action, valide ou non, la désigne (chemins résolus, sans casse). Les consignes non déclarées sont un champ séparé de `/api/actions`, jamais lançable.

## Conséquences

- Plus besoin de redémarrer la tâche serveur après une modification de manifeste.
- Pendant l'édition d'un manifeste, ses actions peuvent disparaître quelques secondes du dashboard ; c'est la vérité du CLI.
- La configuration de dérive encode l'arborescence d'AgentPO côté AgenticOS, comme `legacy_journal` : une proposition à AgentPO la déplacera dans son manifeste.
