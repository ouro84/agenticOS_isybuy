# Compléter à la main : `sujet.yaml`

Le sujet est le fichier `sujets\<id>\sujet.yaml`. Je le modifie dans un éditeur ; iZy OS ne l'écrit jamais.

```yaml
# Sujet iZy OS (ADR-0029). Modifiable à la main ; l'identifiant est le nom du dossier.
titre: Facturation électronique, lot 2
parcours: produit
notion: https://www.notion.so/isybuy/Facturation-lot-2-0123456789abcdef
jira: [IDT-1234, IDT-1240]
documents:
  - { titre: Cadrage, url: https://www.notion.so/isybuy/Cadrage-abcdef }
statut: actif
createdAt: 2026-11-24T10:12:00.000Z
```

- `statut` vaut `actif` ou `clos`. Un sujet clos n'accepte plus de nouveau rattachement explicite, mais ses runs restent visibles et on peut encore continuer un travail qui lui est lié. Il refuse le marquage des étapes.
- `notion` reste vide (`''`) pour un sujet sans page Notion. Les adresses commencent par `http://` ou `https://`.
- Un fichier est **illisible** quand `titre`, `parcours` ou `statut` est faux : le sujet apparaît alors dans la liste avec la raison, sans page. Une clé Jira, un document ou une adresse faux sont simplement ignorés, avec un avertissement ; le sujet reste utilisable. Une clé inconnue est ignorée aussi.
- Le fichier doit être enregistré en UTF-8 (un fichier UTF-16 est refusé, avec ce message) et peser moins de 64 Ko.

---
[Sommaire](../../guide-utilisateur.md)
