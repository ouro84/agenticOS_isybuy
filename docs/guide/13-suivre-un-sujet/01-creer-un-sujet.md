# Créer un sujet

Depuis le dashboard : le bouton **« Nouveau sujet »** en tête de `/sujets` (ou « Créer un sujet » sur l'écran vide), ou `Ctrl+K` puis « Créer un sujet ». Un dialogue s'ouvre :

- **Titre** (obligatoire, 120 caractères au plus). L'identifiant du sujet s'affiche dessous, en aperçu : il se déduit du titre, ne se modifie pas et ne change plus ensuite. Si cet identifiant est déjà pris, le serveur ajoute `-2`, puis `-3`, jusqu'à `-9`.
- **Parcours** : choisi d'office quand le registre n'en compte qu'un, à choisir sinon.
- **Clés Jira** (facultatif, 20 au plus) : coller ou taper une ou plusieurs clés ; la première est la principale.
- **Documents** (facultatif, 50 au plus) : un titre et une adresse http ou https.

Il n'y a pas de champ Notion : un sujet créé ici est **local**. Son lien Notion viendra du rattachement (voir plus bas). Une fois créé, le dashboard ouvre la page du sujet. Échap, « Annuler » ou un clic à côté ferme le dialogue ; si j'ai déjà saisi quelque chose, un clic à côté ne le ferme pas. Si le serveur refuse (parcours disparu du registre, saisie refusée), le dialogue le dit et garde mes saisies.

En ligne de commande, la même création reste possible :

```powershell
agenticos sujet new --titre "Facturation électronique, lot 2" --parcours produit --jira IDT-1234 --jira IDT-1240
```

`--titre` (une ligne, 120 caractères au plus) et `--parcours` (l'id d'un parcours du registre) sont obligatoires. `--notion` donne l'adresse de l'item Notion, `--jira` se répète ou se sépare par des virgules ; la première clé est la clé principale. `--document` se répète aussi (50 au plus) : `<URL>` seule, ou `<titre>|<URL>` (le titre est tout ce qui précède le dernier `|`), en http ou https, sans identifiants. L'identifiant du sujet se déduit du titre (`facturation-electronique-lot-2`) ; `--id` en impose un autre. Il ne change plus ensuite : c'est le nom du dossier.

La commande refuse, sans rien écrire (code 2), un parcours inconnu (elle liste les parcours connus), un identifiant déjà pris ou invalide, une adresse ou une clé Jira mal formée. Elle affiche l'identifiant et le chemin du fichier.

Pour poser le lien Notion plus tard, sans ouvrir le fichier :

```powershell
agenticos sujet lier --notion "https://www.notion.so/Mon-item-0123456789abcdef0123456789abcdef" facturation-electronique-lot-2
```

`sujet lier` ne change que la ligne `notion` de `sujet.yaml` (commentaires et ordre des clés gardés), sur un sujet actif, une seule fois : il refuse un lien déjà posé, une adresse qui n'est pas en https sur `notion.so`, `www.notion.so` ou `*.notion.site`, ou un fichier qui a changé entre la lecture et l'écriture. Il affiche `Sujet <id> lié` (code 0) ; un refus dit pourquoi (« Rattachement impossible : … », code 2). C'est la commande que lance le bouton « Rattacher à ».

`agenticos sujet list` liste les sujets, actifs d'abord, et signale sur la sortie d'erreur les fichiers illisibles ; `--json` donne la même chose pour un script.

---
[Sommaire](../../guide-utilisateur.md)
