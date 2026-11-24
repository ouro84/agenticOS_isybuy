# ADR-0003 — Les fichiers sont la source de vérité, sans base de données

Statut : Acceptée · 8 octobre 2026 · Précisée par ADR-0010 (état lu / non lu dans `marks.json`, un seul écrivain par fichier) et ADR-0028 (rétention : compression à 7 jours, purge à 90)

## Contexte

Le projet vit dans OneDrive. Une base SQLite synchronisée par OneDrive se corrompt (verrous, synchro de fichiers ouverts, conflits). Le volume reste faible : quelques runs par jour, un seul utilisateur. Les CR doivent rester lisibles sans le dashboard.

## Décision

Chaque run est un dossier `runs/<id>/` contenant `report.md` (markdown avec frontmatter), `meta.json` et `transcript.jsonl`. Il n'existe aucune base de données. Le serveur reconstruit un index en mémoire au démarrage et le met à jour en surveillant `runs/`. Les sources externes (journal AgentPO, état du brief) sont lues sur place, sans copie. L'état « lu / non lu » d'un CR est un champ de `meta.json`.

## Conséquences

- Un CR se lit dans n'importe quel éditeur et se sauvegarde avec OneDrive.
- La recherche plein texte se fait en mémoire ; à réévaluer au-delà de quelques milliers de runs.
- Écrire `meta.json` de façon atomique (fichier temporaire puis renommage) pour éviter qu'OneDrive synchronise un fichier à moitié écrit.
- Les transcripts sont purgés après 90 jours pour contenir le volume synchronisé.
