# Rattacher un run à un sujet

Trois façons, que la page du sujet et le CR distinguent toujours :

- **À la main au lancement.** Le formulaire de lancement propose un champ « Sujet », facultatif : un menu des sujets actifs, groupés par parcours. Quand aucun sujet n'est actif, le champ est absent du formulaire. En ligne de commande : `agenticos run product-spec --besoin "…" --sujet facturation-electronique-lot-2`. Un sujet introuvable, illisible ou clos refuse le lancement (code 2), aucun run n'est créé. Le lien s'écrit une fois dans `meta.json`.
- **Par héritage.** « Rejouer » et « Continuer » reprennent le sujet du run d'origine, y compris un sujet clos. Si le sujet a disparu entre-temps, le run part sans rattachement, avec un avertissement. Un `--sujet` explicite l'emporte.
- **Par déduction.** Un run lancé sans sujet est rattaché quand l'un de ses paramètres est exactement (casse comprise) la clé Jira d'un seul sujet : `--cle IDT-1234` suffit. Rien n'est écrit : ajouter une clé à `sujet.yaml` rattache aussitôt les runs passés qui la portent. Si deux sujets portent la même clé, aucun rattachement : le CR et la liste signalent l'ambiguïté. Une liste de clés dans un seul paramètre (`IDT-1,IDT-2`) ne déduit rien.

Un run sans sujet se lance, se rejoue et se continue comme avant.

---
[Sommaire](../../guide-utilisateur.md)
