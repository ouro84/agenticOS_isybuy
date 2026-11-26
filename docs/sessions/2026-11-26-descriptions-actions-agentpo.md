# Descriptions proposées des actions d'AgentPO (#79)

Date : 2026-11-26. Source : `.agenticos/actions.yaml` d'AgentPO (lecture seule), consignes de `scripts/consignes/` et `SKILL.md` des skills de `.claude/skills/`. 20 actions décrites.

Pour appliquer : dans le manifeste d'AgentPO (`.agenticos/actions.yaml`), ajouter à la main le champ `description:` sous chaque action, au même niveau que `label:`, en collant le bloc YAML de l'action. Le dépôt AgentPO n'a pas été modifié par ce travail. AgenticOS affiche ce texte tel quel, en texte brut, sur l'écran Actions et dans la palette ; il ne l'interprète pas et ne le passe jamais à `claude`.

Règles tenues : une phrase (deux au plus), 240 caractères au plus (comptés en points de code), une seule ligne, texte brut, français, sans tiret cadratin ni émoji ni markdown. Chaque description dit ce que l'action fait et ce qu'elle produit, pour quelqu'un qui ne connaît pas le skill.

## Points à signaler

- Le plan (lot D) annonce 14 actions ; le manifeste en déclare 20 (4 routines et scripts, 12 skills du dashboard, 3 rituels, la veille et le to-do). Les 20 sont décrites ici.
- `revision-spec` : jamais lancée depuis le formulaire ni la palette, seulement par « Envoyer à… » d'iZy OS depuis un autre run. La description le dit, car sans cela l'action paraît orpheline.
- `rituel-sprint-planning` : action en deux temps (sélection puis `.pptx`). Le détail du second temps vient du commentaire du manifeste et de la fiche `sprint-planning.md` ; non vérifié par un run réel.
- `product-recette` : le champ `cible` accepte une clé, une liste, une version ou une JQL, et la skill couvre aussi la reproduction d'un bogue. La description reste générale à dessein.
- `product-release`, `product-roadmap`, `product-usage` : plusieurs modes, choisis par le texte de la demande. La description cite les principaux sans les lister tous.
- `notion-todo` : le libellé du manifeste dit « dont je suis Owner » ; la description écrit « dont le compte connecté est Owner » pour rester neutre, comme la consigne (aucun nom de personne).
- `rafraichissement-graphe` : le script met à jour le clone du code de production puis relance l'extraction du graphe ; quand des documents ont changé, seule la partie code est reconstruite (état « A-COMPLETER » dans le journal). La description ne détaille pas ce point.
- Aucune action n'est restée trop ambiguë pour être décrite ; les points ci-dessus sont les seules zones où une relecture d'Arnaud est utile.

## Tableau

| id | Libellé | Description proposée | Longueur |
|---|---|---|---|
| `audit-hygiene` | Audit d'hygiène du backlog | Passe en revue les tickets Jira récents, du sprint ouvert ou de la prochaine version, et propose des corrections (champs manquants, doublons, formulations floues). Lecture seule : rien n'est écrit dans Jira sans accord. | 219 |
| `collecte-reporting` | Collecte du reporting direction | Rassemble les chiffres de la semaine pour le reporting direction : sprint ouvert, tickets clos et cycle time, dérives, bogues entrants et risques. Lecture seule, chaque affirmation cite la clé du ticket qui la fonde. | 216 |
| `fin-de-sprint` | Préparation de la fin de sprint | Prépare la fin du sprint IDT : bilan de ce qui est terminé ou reporté, débit, tickets candidats au sprint suivant, mesure de la DOR et objectif proposé. Lecture seule, tout est proposé à l'équipe. | 196 |
| `rafraichissement-graphe` | Rafraîchissement du graphe du code de production | Met à jour le graphe du code de production iSYBUY, que les autres actions interrogent pour savoir où vit une fonctionnalité et ce qu'une modification touche. Script planifié, sans agent Claude. | 193 |
| `product-spec` | Du besoin à l'US iSYBUY | Transforme un besoin en texte libre en user story iSYBUY au gabarit, prête pour la DOR, avec une découpe en tickets IDT. Écrit la spec sous Projets/Specs ; les tickets ne sont créés que sur accord. | 197 |
| `revision-spec` | Réviser une spec depuis des questions | Révise une spec existante d'après les questions d'un autre run (testabilité QA, conseil de refinement) : intègre les réponses d'Arnaud ou en propose de sourcées. Se lance par « Envoyer à… », pas depuis le formulaire. | 216 |
| `product-maquette` | Maquette d'écran d'une spec validée | Construit une maquette d'écran privée (artefact Design, design system iSYBUY) pour une spec validée ou un ticket IDT, et en cite le lien dans la spec. Web seulement ; la maquette reste une proposition à valider. | 211 |
| `refinement-council` | Refinement d'un ticket par le conseil produit | Fait passer un ticket Jira devant un conseil de 9 rôles (PM, design, QA, devs, scrum master) qui cherche les manques et rend un plan pour atteindre le Ready de la DOR. Un seul ticket à la fois. | 193 |
| `product-release` | État, prévision et risques d'une release | Dit où en est une release IDT (par fixVersion) : avancement, date de sortie probable calculée sur le débit, dépendances, risques ou notes de version, selon le mode donné dans la demande. Lecture seule. | 201 |
| `product-anomalies` | Qualification des bogues entrants | Qualifie les bogues entrants sur une période (priorité contre la matrice impact et criticité, hors délai, module, doublons, régressions) ou dit si un bogue précis est un doublon. Propose seulement, rien n'est écrit dans Jira. | 225 |
| `product-recette` | Préparation de la recette PO d'un ticket livré | Prépare la recette PO d'un ticket livré, d'un lot, d'une version ou d'un bogue à reproduire : prérequis de test, grille de vérifications, écart entre ticket et code. Ne valide rien et ne poste rien. | 198 |
| `product-doc` | Doc fonctionnelle d'un epic (Évolutions et Fonctionnalités) | Rédige la documentation fonctionnelle d'un epic d'après ses tickets et le code : pages Évolutions et fiches Fonctionnalités de Notion, en proposition. Création ou mise à jour des pages seulement sur accord. | 206 |
| `product-reponse` | Pré-réponses aux Questions PO d'une release | Prépare des pré-réponses sourcées aux questions fonctionnelles posées au PO (lot de Questions PO d'une release, ou question isolée) ; sans source, la réponse reste « non documenté ». Rien n'est posté. | 200 |
| `product-roadmap` | Vue, thèmes et priorisation de la roadmap | Lit la roadmap Notion croisée avec Jira (vue Now, Next, Later avec avancement réel et dérives, thèmes candidats, ou priorisation WSJF pré-remplie, selon la demande). Lecture seule. | 180 |
| `product-usage` | Usage d'une fonctionnalité (Datadog) | Répond à une question chiffrée d'usage de l'application web (fonctionnalité, release, période) avec Datadog Product Analytics : adoption, impact d'une release, endroits où les utilisateurs butent. Lecture seule. | 211 |
| `rituel-sync-po` | Préparation de la Sync PO | Prépare la Sync PO du mercredi pour la Feature Team OT : chiffres de la semaine, tickets ready, runs de refinement, et une page de séance dans Notion qui n'est écrite que sur accord. | 182 |
| `rituel-refinement-pm` | Préparation du Refinement PM | Prépare le Refinement PM (rituel de roadmap, un mercredi sur deux) : retours d'Arnaud par sujet proposés pour la page Notion de la séance, et questions à poser sur les nouveaux sujets. N'écrit jamais dans la roadmap. | 216 |
| `rituel-sprint-planning` | Préparation du sprint planning | Prépare le sprint planning d'une équipe (OT ou RAS) : sélection des sujets ready et capacité en jours-homme. Le run attend une réponse ; la sélection validée, la suite génère le support .pptx. | 192 |
| `veille` | Veille Source to Pay de la semaine | Veille hebdomadaire Source to Pay : relit les pages officielles de l'échéancier réglementaire et cherche les nouveautés réglementaires, marché et concurrents depuis la dernière veille. Web seulement, points à trancher en fin. | 225 |
| `notion-todo` | To-do Notion (roadmap dont je suis Owner) | Lit les lignes non terminées de la roadmap Notion dont le compte connecté est Owner, avec leur horizon (Now, Next, Later), et les donne à l'écran to-do d'iZy OS. Lecture seule. | 176 |

## Blocs YAML à coller

Indentation de 4 espaces, comme les autres champs d'une action.

### audit-hygiene

```yaml
    description: "Passe en revue les tickets Jira récents, du sprint ouvert ou de la prochaine version, et propose des corrections (champs manquants, doublons, formulations floues). Lecture seule : rien n'est écrit dans Jira sans accord."
```

### collecte-reporting

```yaml
    description: "Rassemble les chiffres de la semaine pour le reporting direction : sprint ouvert, tickets clos et cycle time, dérives, bogues entrants et risques. Lecture seule, chaque affirmation cite la clé du ticket qui la fonde."
```

### fin-de-sprint

```yaml
    description: "Prépare la fin du sprint IDT : bilan de ce qui est terminé ou reporté, débit, tickets candidats au sprint suivant, mesure de la DOR et objectif proposé. Lecture seule, tout est proposé à l'équipe."
```

### rafraichissement-graphe

```yaml
    description: "Met à jour le graphe du code de production iSYBUY, que les autres actions interrogent pour savoir où vit une fonctionnalité et ce qu'une modification touche. Script planifié, sans agent Claude."
```

### product-spec

```yaml
    description: "Transforme un besoin en texte libre en user story iSYBUY au gabarit, prête pour la DOR, avec une découpe en tickets IDT. Écrit la spec sous Projets/Specs ; les tickets ne sont créés que sur accord."
```

### revision-spec

```yaml
    description: "Révise une spec existante d'après les questions d'un autre run (testabilité QA, conseil de refinement) : intègre les réponses d'Arnaud ou en propose de sourcées. Se lance par « Envoyer à… », pas depuis le formulaire."
```

### product-maquette

```yaml
    description: "Construit une maquette d'écran privée (artefact Design, design system iSYBUY) pour une spec validée ou un ticket IDT, et en cite le lien dans la spec. Web seulement ; la maquette reste une proposition à valider."
```

### refinement-council

```yaml
    description: "Fait passer un ticket Jira devant un conseil de 9 rôles (PM, design, QA, devs, scrum master) qui cherche les manques et rend un plan pour atteindre le Ready de la DOR. Un seul ticket à la fois."
```

### product-release

```yaml
    description: "Dit où en est une release IDT (par fixVersion) : avancement, date de sortie probable calculée sur le débit, dépendances, risques ou notes de version, selon le mode donné dans la demande. Lecture seule."
```

### product-anomalies

```yaml
    description: "Qualifie les bogues entrants sur une période (priorité contre la matrice impact et criticité, hors délai, module, doublons, régressions) ou dit si un bogue précis est un doublon. Propose seulement, rien n'est écrit dans Jira."
```

### product-recette

```yaml
    description: "Prépare la recette PO d'un ticket livré, d'un lot, d'une version ou d'un bogue à reproduire : prérequis de test, grille de vérifications, écart entre ticket et code. Ne valide rien et ne poste rien."
```

### product-doc

```yaml
    description: "Rédige la documentation fonctionnelle d'un epic d'après ses tickets et le code : pages Évolutions et fiches Fonctionnalités de Notion, en proposition. Création ou mise à jour des pages seulement sur accord."
```

### product-reponse

```yaml
    description: "Prépare des pré-réponses sourcées aux questions fonctionnelles posées au PO (lot de Questions PO d'une release, ou question isolée) ; sans source, la réponse reste « non documenté ». Rien n'est posté."
```

### product-roadmap

```yaml
    description: "Lit la roadmap Notion croisée avec Jira (vue Now, Next, Later avec avancement réel et dérives, thèmes candidats, ou priorisation WSJF pré-remplie, selon la demande). Lecture seule."
```

### product-usage

```yaml
    description: "Répond à une question chiffrée d'usage de l'application web (fonctionnalité, release, période) avec Datadog Product Analytics : adoption, impact d'une release, endroits où les utilisateurs butent. Lecture seule."
```

### rituel-sync-po

```yaml
    description: "Prépare la Sync PO du mercredi pour la Feature Team OT : chiffres de la semaine, tickets ready, runs de refinement, et une page de séance dans Notion qui n'est écrite que sur accord."
```

### rituel-refinement-pm

```yaml
    description: "Prépare le Refinement PM (rituel de roadmap, un mercredi sur deux) : retours d'Arnaud par sujet proposés pour la page Notion de la séance, et questions à poser sur les nouveaux sujets. N'écrit jamais dans la roadmap."
```

### rituel-sprint-planning

```yaml
    description: "Prépare le sprint planning d'une équipe (OT ou RAS) : sélection des sujets ready et capacité en jours-homme. Le run attend une réponse ; la sélection validée, la suite génère le support .pptx."
```

### veille

```yaml
    description: "Veille hebdomadaire Source to Pay : relit les pages officielles de l'échéancier réglementaire et cherche les nouveautés réglementaires, marché et concurrents depuis la dernière veille. Web seulement, points à trancher en fin."
```

### notion-todo

```yaml
    description: "Lit les lignes non terminées de la roadmap Notion dont le compte connecté est Owner, avec leur horizon (Now, Next, Later), et les donne à l'écran to-do d'iZy OS. Lecture seule."
```
