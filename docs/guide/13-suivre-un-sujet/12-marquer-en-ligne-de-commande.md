# Marquer en ligne de commande

```powershell
agenticos sujet marquer [--registry <fichier>] <id> <etape> fait|sans-objet
agenticos sujet marquer --annuler [--registry <fichier>] <id> <etape>
```

La commande refuse, sans rien écrire, dans cet ordre : une forme fautive, un sujet illisible, un sujet clos (`--annuler` compris), un parcours inconnu ou une étape absente du parcours, un `etapes.json` illisible ou d'une autre version, le plafond de 100 marques. Elle écrit sous un verrou, de façon atomique. `--annuler` sur une étape sans marque n'écrit rien.

| Code | Sens |
|---|---|
| 0 | Marque écrite ou déjà absente ; la sortie porte `Marque <id> <etape> fait`, `sans-objet` ou `annulée` |
| 1 | Verrou non obtenu ou écriture impossible |
| 2 | Erreur d'usage, ou précondition non remplie (message « Marquage impossible : … ») |

Lancée à la main pendant un run de l'étape, elle marque quand même ; la marque l'emporte si elle est plus récente que la création du run.

---
[Sommaire](../../guide-utilisateur.md)
