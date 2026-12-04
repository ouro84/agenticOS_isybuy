# 6.5 Validation et relance

- R18. Un agent qui veut écrire hors de ses droits liste ses propositions dans un bloc `propositions` (format défini dans `_statut.md`) et termine en `A_VALIDER`.
- R19. Le CR affiche chaque proposition (outil, cible, aperçu) et un bouton « Autoriser et continuer » : relance par `claude -p --resume <session_id>` avec `--allowedTools` élargi aux seuls outils proposés et cochés (ADR-0006).
- R20. « Rejouer » relance l'action avec les mêmes paramètres dans une nouvelle session.
- R21. « Continuer » relance par `--resume` avec une consigne saisie par Arnaud.
- R22. Les runs liés par `--resume` s'affichent comme une chaîne dans l'historique.

---
[Sommaire](../PRD.md)
