# 6.4 Compte rendu et stockage

- R12. Un run produit `report.md` (frontmatter + message final), `meta.json` (statut, durée, coût, `session_id`, paramètres, code de sortie), `transcript.jsonl` (flux brut).
- R13. Le statut se lit sur la première ligne du message final : `STATUT: <valeur> — <cause>`. Sans cette ligne, `INCONNU`.
- R14. Les fichiers produits, déclarés par `outputs` (glob), apparaissent dans la section « Fichiers produits » du run, avec les gestes du panneau Documents (R82) : aperçu, ouverture dans l'application, affichage dans l'explorateur. Ce ne sont plus des liens bruts : l'état de chaque fichier est revalidé contre le registre, et aucun chemin absolu de fichier produit ne sort du serveur vers le client, compte rendu compris : la section « Fichiers produits » que le run ajoute au CR est retirée de l'affichage (`report.md` sur disque la garde). Le `meta` du run renvoyé au client porte encore d'autres chemins, comme le `cwd` de l'action : #98 ne les traite pas (#98).
- R15. Le transcript s'affiche replié sous le CR.
- R16. Rétention : CR et `meta.json` sans limite ; `transcript.jsonl` purgé après 90 jours.
- R17. Pendant la transition, l'OS lit en lecture seule `AgentPO\journal\routines\_execution.log` et les rapports associés, et l'état `meta/state` de l'Artifact du brief. La lecture du journal est retirée le 30 novembre 2026, une fois les routines basculées (ADR-0043).

---
[Sommaire](../PRD.md)
