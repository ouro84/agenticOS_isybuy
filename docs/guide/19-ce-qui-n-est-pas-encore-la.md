# Ce qui n'est pas encore là

- Les propositions sur Jira : seul `product-spec` déclare un outil proposable (`createJiraIssue`, prouvé le 23 novembre 2026 : 10 tickets créés sur 12). Les liens entre tickets n'ont pas encore d'outil proposable.
- AgentQA : `qa-testabilite` a fait ses deux premiers runs réels le 23 novembre 2026 (OK, aucun refus de permission). `qa-conception` et `qa-jeux-de-donnees` suivront, chacune après la preuve de la précédente (#26). Un run joue le chef pour une étape de la chaîne du lot 1, finit en `OK` et rend ses questions dans une section « À trancher par Arnaud ». Je les reprends dans le panneau de réponse ou, pour une relance libre, par Continuer ; ni l'un ni l'autre n'enchaîne sur l'étape suivante.
- Le lien « CR suivant non lu » depuis le détail d'un run (M5).
- La qualité : « Candidate à l'automatique » n'est qu'un repère : la promotion d'une action en automatique et la réinjection des motifs côté fournisseur restent à faire (M8).
- M5, basculer : routines AgentPO passées à `agenticos run` (24 novembre 2026), journal hérité retiré (30 novembre). Les toasts Windows, le prochain passage et le dernier résultat des tâches planifiées sont livrés ; reste le critère de sortie, deux semaines d'usage.
- Sans jalon : purge des transcripts après 90 jours, scripts Python (le runner n'accepte que `.ps1` et `.exe`).

Le détail est dans `docs/roadmap.md` et `docs/PRD.md` ; les décisions d'architecture dans `docs/adr/`.

---
[Sommaire](../guide-utilisateur.md)
