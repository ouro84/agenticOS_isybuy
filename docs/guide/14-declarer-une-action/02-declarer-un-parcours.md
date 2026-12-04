# Déclarer un parcours

Un fournisseur déclare ses parcours dans le même manifeste, par un bloc `parcours` de premier niveau, à côté de `actions`. Le parcours est un savoir métier : il vit chez le fournisseur, jamais dans iZy OS. Exemple, d'après celui d'AgentPO :

```yaml
parcours:
  - id: produit                      # unique dans tout le registre
    label: Sujet produit
    etapes:
      - { id: discovery, label: Discovery }                   # sans action : jalon ; la première étape est l'entrée
      - id: spec
        label: Spécification
        action: product-spec                                  # l'action à lancer pour cette étape
        apres: [discovery, refinement]                        # prédécesseurs ; remplace « l'étape d'avant »
        params: { besoin: "Spécifier le sujet « {{sujet.titre}} » ({{sujet.jira}})" }
      - { id: refinement, label: Refinement, action: refinement-council, params: { cle: "{{sujet.jira}}" } }
      - { id: ready, label: Ready }
      - { id: recette, label: Recette, action: product-recette, params: { cible: "{{sujet.jira}}" } }
      - { id: livre, label: Livré }
```

- L'ordre de la liste donne le chemin principal. `apres` est facultatif : absent, le prédécesseur est l'étape précédente de la liste ; présent, il liste tous les prédécesseurs. Les cycles sont permis (un retour est une révision).
- Une étape sans `action` est un jalon. Une étape dont l'action est introuvable au registre, ou de runner `cloud-trigger`, devient un jalon avec un avertissement : le parcours reste valide.
- `params` associe un paramètre de l'action à un texte. Seuls deux jetons y sont permis : `{{sujet.titre}}` (le titre) et `{{sujet.jira}}` (la première clé Jira, vide si le sujet n'en a pas). Une valeur qui devient vide n'est pas proposée : le défaut du paramètre reste. Ces valeurs ne font que préremplir le lancement. Un nom de paramètre que l'action ne déclare pas est ignoré, avec un avertissement.
- `sujet` est un nom réservé : aucune action ne peut déclarer un paramètre `sujet`.
- Une faute de forme (id d'étape en double, `apres` vers une étape inconnue, jeton non permis, id de parcours déjà pris) écarte ce parcours seul, avec sa ligne, sur l'écran Actions ; les actions et les autres parcours restent chargés. Les avertissements se lisent dans `agenticos actions` et sur la page du sujet. Une étape que l'entrée n'atteint pas est signalée aussi.

---
[Sommaire](../../guide-utilisateur.md)
