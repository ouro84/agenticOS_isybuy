# Suggérer une cadence et des accords

Un fournisseur sait à quelle heure ses routines ont du sens et quelles écritures il juge sûres de laisser partir seules. Il le dit dans son manifeste, sous `suggestion:`. Rien n'est posé pour autant : la procédure d'installation et la mise à jour présentent chaque suggestion en case à cocher, et c'est l'utilisateur qui décide (ADR-0064).

## Dans le manifeste

```yaml
  - id: rituel-sync-po
    label: Préparation de la Sync PO
    runner: claude
    params:
      - { name: equipe, type: string, default: OT, pattern: "OT|RAS" }
    proposable_tools:
      - mcp__claude_ai_Notion__notion-create-pages
    suggestion:
      cadence:
        modele: hebdomadaire
        jours: [jeu]
        heure: "14:30"
        params: { equipe: RAS }
      autonomie:
        niveau: automatique
        accords:
          - mcp__claude_ai_Notion__notion-create-pages
```

`cadence` prend les mêmes réglages que [la planification d'une action](../03-le-tour-des-ecrans/06-planifier-une-action.md) :

| Clé | Modèles | Règle |
|---|---|---|
| `modele` | tous | `quotidien`, `jours-ouvres`, `hebdomadaire` ou `toutes-les-n-heures` |
| `heure` | quotidien, jours ouvrés, hebdomadaire | `"HH:MM"`, de `"00:00"` à `"23:59"`, entre guillemets |
| `jours` | hebdomadaire | liste de `lun` à `dim` |
| `semaines` | hebdomadaire | de 1 à 4, 1 par défaut |
| `heures`, `debut`, `fin` | toutes les N heures | N de 1 à 23, plage `"HH:MM"` d'au moins N heures |
| `jours` | toutes les N heures | `tous` (défaut) ou `ouvres` |
| `params` | tous | valeurs de paramètres facultatifs de type `string` avec un `pattern`, dans ce motif, en lettres, chiffres, `.`, `:`, `-` et `_` |
| `si` | tous | `cloud` : la cadence n'est proposée que si le registre a une action `cloud: true` |

Une heure s'écrit entre guillemets : sans eux, YAML peut lire `07:30` comme un nombre.

`autonomie` ne vaut que sur une action `claude` :

- `niveau` : `demander`, `apres-5` ou `automatique` ([les trois niveaux](../10-voir-la-qualite-de-mes-agents/02-passer-une-action-en-automatique.md)) ;
- `accords` : outils des `proposable_tools` de l'action, 20 au plus. Un accord ne joue qu'au niveau `automatique`.

Une suggestion fautive (heure invalide, action à paramètre obligatoire, paramètre sans motif, outil hors `proposable_tools`, clé inconnue) ne fait pas tomber l'action : la partie fautive est ignorée, avec un avertissement dans le registre qui nomme `suggestion.cadence` ou `suggestion.autonomie`.

## Ce que voit l'utilisateur

`agenticos suggestions` liste les suggestions des fournisseurs acceptés, face à ce qui est déjà en place sur le poste :

```text
sante-connecteurs — Santé des connecteurs claude.ai (AgenticOS)
  [x] Cadence : Quotidien à 07:30 — à poser
        agenticos schedule set sante-connecteurs --modele quotidien --heure 07:30
rituel-sync-po — Préparation de la Sync PO (AgentPO)
      Cadence : Hebdomadaire, jeudi à 14:30 (equipe=RAS) — déjà posée (\AgenticOS\rituel-sync-po : Hebdomadaire, jeudi à 14:30)
  [ ] Niveau automatique — à poser
        iZy OS répond seul aux questions de cette action et autorise ses propositions accordées, sans te demander, tant qu’elle n’est pas suspendue ni en pause.
        agenticos autonomie rituel-sync-po --niveau automatique
```

- `[x]` : cochée par défaut. Seule une cadence sans tâche existante l'est.
- `[ ]` : décochée. Toute case d'autonomie, une tâche réglée autrement (autre heure, désactivée), une tâche héritée à reprendre.
- Sans case : rien à poser (déjà posée, déjà accordée, niveau choisi autrement, tâche gérée à la main, sans objet, état inconnu).

Rien ne remplace ce que l'utilisateur a réglé : une tâche à une autre heure garde son heure tant qu'il ne coche pas la case. `--json` donne la même liste à la procédure d'installation, avec pour chaque case les arguments exacts de la commande. La commande n'écrit rien : seuls `agenticos schedule` et `agenticos autonomie` posent une tâche ou un accord.

## Les suggestions d'iZy OS

Le manifeste d'iZy OS suggère ses propres routines : la santé des connecteurs chaque jour à 07:30, la rétention des runs chaque nuit à 03:00, et, sur un poste qui a une action cloud, les paquets cloud à 16:00 et leur rapatriement les jours ouvrés à 07:45.
