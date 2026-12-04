# 6.3 Exécution

- R5. Tout run passe par `agenticos run <action> [--param valeur]`, process détaché qui écrit dans `runs/<id>/` (ADR-0002).
- R6. Le runner `claude` passe la consigne par l'entrée standard, préfixée du préambule `_statut.md` de l'OS, et lit le flux `stream-json`. En mode skill, le préambule passe en prompt système (ADR-0014).
- R7. Au plus 3 runs simultanés ; au-delà, le run attend dans une file visible.
- R8. Une même action avec les mêmes paramètres ne tourne pas deux fois en même temps.
- R9. Timeout par action, 15 minutes par défaut ; le run passe en `TIMEOUT`.
- R10. Bouton Stop : le process est tué, le run passe en `ARRETE`.
- R11. Le serveur peut redémarrer sans tuer les runs en cours ; il les retrouve en relisant `runs/`.

---
[Sommaire](../PRD.md)
