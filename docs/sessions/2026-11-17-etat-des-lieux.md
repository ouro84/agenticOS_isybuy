# État des lieux — session autonome du 17 novembre 2026

Document tenu à jour pendant la session. Dernière mise à jour : matin, 03-05 en cours d'implémentation.

## 1. Le cadre que tu m'as donné

- Carte blanche jusqu'à 17 h, sans la cérémonie PAUL. Chaque décision est justifiée ici.
- Périmètre : fermer M2 par 03-05, puis M3 et M4 enchaînés.
- Budget de runs claude réels : les 3 runs de fumée de 03-05, rien d'autre.
- Écriture dans le dépôt AgentPO autorisée, commit et push compris.
- Un point que je ne peux pas lever seul : je prends l'option la plus stricte, je continue, et je le consigne en section 6.
- Sous-agents : modèle choisi selon la tâche (consigne reçue à 03-05 lancé ; les trois premiers agents tournaient déjà sur Fable).

## 2. Ce qui est fait

| Quoi | Preuve |
|---|---|
| Les trois fichiers `.paul` en attente sont commités et poussés | commit `b0dcb93` |
| Droits des trois skills validés par toi avant application | commentaire du 17 novembre sur l'issue #15 |
| ADR-0014 : mode skill du runner | `docs/adr/0014-mode-skill-du-runner-claude.md` |
| Précisions d'ADR-0005 et d'ADR-0006, PRD 6.1 à 6.3 | mêmes fichiers |
| Consigne commune du mode skill | `prompts/_skill.md` |

## 3. En cours

- Implémentation et tests du mode skill (sous-agent).
- Plan de M3 (sous-agent, lecture seule).
- Inventaire factuel pour le guide utilisateur (sous-agent).

## 4. Décisions prises, et pourquoi

| Décision | Pourquoi |
|---|---|
| Pas de `/paul:plan` ni de `/paul:audit` ; une conception écrite dans l'ADR et une revue indépendante par un sous-agent avant chaque commit | Tu l'as permis. La valeur de l'audit (un second regard qui ne partage pas mes hypothèses) est gardée ; la paperasse du plan ne l'est pas. `.paul/STATE.md` reste à jour pour qu'une session PAUL puisse reprendre. |
| `product-refinement-council` passe par un nouveau champ `skill_file` et non par `/product-refinement-council` | Constat sur un `system/init` réel : ce skill est synchronisé depuis claude.ai et n'existe pas pour `claude -p`. Copier le skill dans `~/.claude/skills` aurait créé deux sources de vérité. |
| Le préambule et la consigne commune vont dans un fichier `runs/<id>/system-prompt.md` passé par `--append-system-prompt-file` | Une commande `/skill` ne s'étend qu'en tête de message. Un fichier, plutôt qu'un argument, évite toute coupure de ligne et laisse dans le dossier du run le prompt système réellement envoyé. |
| La consigne commune est dans le prompt système, pas après la commande | Tout ce qui suit `/skill` devient l'argument du skill : `specs-reader` y lit un chemin de dossier. |
| `add_dirs` vérifié au lancement et non au chargement du registre | Le registre ne se recharge que quand un fichier surveillé change (ADR-0013). Un dossier absent au chargement aurait laissé l'action en erreur après son retour. |
| Une entrée d'`add_dirs` est un chemin littéral ou exactement `{{param}}` de type `path` ; racine de volume refusée | Borne ce qu'un paramètre saisi peut ouvrir : un dossier précis, jamais un disque entier, jamais une option de claude. |
| `product-spec` et `refinement-council` déclarés dans le manifeste d'AgentPO, `specs-reader` dans `providers/specs-reader/` | ADR-0001 : le fournisseur déclare ses actions. Tu m'as ouvert l'écriture dans AgentPO ; specsReader n'a pas de dépôt joignable d'ici. |
| `curl` limité aux adresses Atlassian | Tu as accordé `curl` pour les pièces jointes Jira. Une règle `curl *` aurait permis d'envoyer des données n'importe où. |
| Runs de fumée sur Haiku par un registre temporaire | Le but est de prouver le mécanisme (skill chargé, ligne `STATUT:`, règles d'outil qui correspondent), pas la qualité du livrable. Les manifestes réels gardent le modèle par défaut. |
| Ticket de fumée : IDT-15968 | Nouvelle Fonctionnalité récente, sans pièce jointe, lecture seule. |

## 5. Où en est le projet

À compléter en fin de session.

## 6. Points laissés ouverts pour toi

1. **Rejouer les trois skills depuis le dashboard** (un clic chacun, modèle par défaut). C'est la seule preuve qui manque à M2 : les trois correctifs issus des runs de fumée n'ont pas été rejoués, le budget étant épuisé. Regarde `permission_denials` dans le CR de `product-spec` : s'il cite encore `specs/`, la règle d'écriture est à revoir.
2. **Écritures Jira en `ask` dans `AgentPO/.claude/settings.json`.** Claude Code évalue deny, puis ask, puis allow : un outil en `ask` reste refusé en `claude -p` même quand « Autoriser et continuer » le passe en `--allowedTools`. Pour que M3 serve sur Jira, il faut retirer de `ask` les outils que tu veux rendre proposables (non listés, ils restent refusés en `-p` et demandés en session interactive). Je n'y ai pas touché : tu ne m'avais ouvert que le manifeste, `additionalDirectories` et le CLAUDE.md.
3. **Le council n'a pas `graphify query`.** Il l'a tenté, le refus l'a privé de carte d'impact. Tu ne l'as accordé qu'à `product-spec`. À ajouter si tu le veux (une ligne dans le manifeste d'AgentPO).
4. **`python -c` refusé** dans les deux runs AgentPO : l'agent voulait dépouiller un gros résultat Jira. Il s'est rabattu sur Read et Grep. Constat déjà différé (STATE), toujours ouvert.

## 7. Prochaines étapes

À compléter.

## 8. Compte des runs réels

Budget accordé : trois runs. Budget consommé : trois runs, 0,46 $. Aucun autre run réel n'a été lancé.

| Run | Action | Modèle | Durée | Coût | Résultat |
|---|---|---|---|---|---|
| `20261117-094836-specs-reader-ticket-6bb4` | specs-reader-ticket, IDT-15968 | Haiku | 82 s | 0,13 $ | PANNE : la règle `node` visait le cache de Claude Code, le plugin est chargé depuis le dossier partagé de l'équipe produit |
| `20261117-094837-refinement-council-c84b` | refinement-council, IDT-15968 | Haiku | 165 s | 0,23 $ | INCONNU : rapport complet mais sans ligne `STATUT:` en tête |
| `20261117-094839-product-spec-f08d` | product-spec, besoin factice | Haiku | 174 s | 0,10 $ | PARTIEL : spec rédigée mais écriture dans `specs/` refusée |

Ce que les trois runs prouvent :

- le skill se charge par `/skill` en tête de l'entrée standard (`specs-reader`, `product-spec`) et par `skill_file` (council) ;
- `--add-dir` passe (`ibatsolution` figure dans les dossiers du council) ;
- la consigne commune tient : aucun run n'a posé de question, les trois CR ont une section « Points à trancher » ;
- aucune écriture Jira, aucun fichier laissé dans AgentPO ;
- `graphify query` est accepté pour `product-spec`.

Ce qu'ils ont cassé, et la suite donnée :

| Défaut | Correctif | Reprouvé ? |
|---|---|---|
| Règle `node` de specs-reader sur le mauvais dossier | les deux emplacements du plugin sont couverts dans `providers/specs-reader/actions.yaml` | non |
| Pas de ligne `STATUT:` en mode `skill_file` | pour ce mode, le préambule revient en tête de la consigne, avec un rappel final (ADR-0014) | par les tests sur le faux claude seulement |
| `Edit(specs/**)` n'a pas couvert l'outil Write | deux autres écritures de la même portée ajoutées dans le manifeste d'AgentPO (racine du projet, chemin absolu) ; cause exacte inconnue, aucune règle `ask` ou `deny` en jeu | non |

Constats annexes : le `system/init` d'aujourd'hui liste l'outil `Artifact` et le skill `anthropic-skills:product-refinement-council`, absents de celui du 9 novembre. J'ai donc ajouté `Artifact` aux droits de specs-reader (ta décision du 9 novembre le prévoyait) et gardé `skill_file` pour le council, qui marche que le skill soit visible ou non. `brief-etat`, en PANNE depuis que `ArtifactData` était introuvable, a des chances de remarcher : à rejouer.
