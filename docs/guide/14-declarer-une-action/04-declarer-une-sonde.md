# Déclarer une sonde

Une action `claude` devient une sonde en déclarant `declenche:`, la table de ce qu'elle a le droit de déclencher (ADR-0052). Vingt lignes au plus :

```yaml
# Exemple : les noms de paramètres sont ceux de l'action cible.
- id: sonde-jira
  label: Sonde Jira
  runner: claude
  model: haiku
  mcp: claudeai
  allowedTools: [mcp__<serveur>__searchJiraIssuesUsingJql, mcp__<serveur>__getJiraIssue]
  declenche:
    - evenement: recette
      action: product-recette
      params: { cle: "{{cible}}" }
    - evenement: question-po
      action: product-reponse
      params: { question: "{{ref}}", cible: "{{cible}}" }
```

- `evenement` : le type, en minuscules, chiffres et tirets (40 signes au plus), unique dans la liste.
- `action` : une action du registre, ni `cloud-trigger`, ni la sonde elle-même, ni une action qui déclare à son tour `declenche` (pas de sondes en chaîne), ni une action qui reçoit les questions d'un autre run (paramètre de type `questions` : elle ne se lance que par « Envoyer à… »). Elle doit exister et se lancer avec les paramètres donnés, et ne déclare pas `proposable_tools` : une action lancée par une sonde ne propose aucune écriture (ADR-0054).
- `params` (facultatif) : le nom d'un paramètre de l'action cible vers un texte d'une ligne (500 signes au plus). Le texte ne connaît que `{{ref}}` et `{{cible}}` ; tout autre `{{…}}` est refusé. Tout paramètre obligatoire de la cible sans valeur par défaut doit être couvert, et un paramètre de type `path` n'est jamais rempli ainsi (une valeur `C:..` sortirait du dossier prévu) : seuls les paramètres `string` et `text` reçoivent un gabarit. Un nom de paramètre qui est une option du CLI (`registry`, `sujet`, `modele`…) est refusé.
- L'identifiant de la sonde sert de source au départ (`sonde-jira`) : minuscules, chiffres et tirets, 40 signes au plus.

Une faute écarte la sonde, avec sa ligne (R4). Rien ne se déclenche par une action qui n'est pas dans la table.

**Le bloc `evenements`.** En fin de compte rendu, la sonde écrit un bloc clôturé, mot d'info `evenements`, en colonne 0, qui contient un tableau JSON. Un seul bloc de ce nom (deux sont une erreur), 64 Ko au plus, 50 événements au plus :

```json
[{ "type": "recette", "ref": "IDT-123", "cible": "IDT-123" },
 { "type": "question-po", "ref": "IDT-21544:88213:q1", "cible": "IDT-21544" }]
```

- `type` : un `evenement` de la table.
- `ref` : l'identité de l'événement (lettres, chiffres, `.`, `:`, `_`, `-`, 80 signes au plus). La clé de dédoublonnage est `<type>:<ref>` ; deux fois la même clé garde la première.
- `cible` (facultatif, même motif) : la valeur que les gabarits lisent en `{{cible}}`.

`ref` et `cible` vont dans la clé et dans les paramètres rendus, donc, par substitution des `{{…}}` des paramètres, dans la consigne de l'action déclenchée (bornés à lettres, chiffres, `.`, `:`, `_`, `-`, 80 signes) ; jamais la source ni la clé. Une entrée invalide est écartée seule, avec un avertissement dans le transcript. Le worker ne lit ce bloc que pour une action qui déclare `declenche`, et seulement si le verdict est OK ou PARTIEL.

---
[Sommaire](../../guide-utilisateur.md)
