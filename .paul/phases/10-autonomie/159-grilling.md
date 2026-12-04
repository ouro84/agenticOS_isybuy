# Grilling #159 — Suivi post-livraison d'un sujet : adoption et gestes, chaque semaine pendant 12 semaines

Session du 4 décembre 2026, jalon M9. Décisions D370 à D386. Questions posées par AskUserQuestion, réponses d'Arnaud.

## Constats avant le grilling

1. **Datadog ne se lit que par le connecteur MCP** (`mcp__claude_ai_Datadog__ddsql_run_query`) : aucun script d'AgentPO n'appelle l'API Datadog, les anciennes clés sont révoquées (`connaissance/decisions.md` d'AgentPO). Une mesure passe donc par un run `claude` avec `mcp: claudeai`.
2. **Le calcul existe chez AgentPO** : `usage_calc.py adoption` rend une série hebdomadaire (vues, sessions, part d'écran) depuis les TSV de `ddsql_run_query` ; `impact` compare deux fenêtres et les gestes (`@action.target.name`, seuil de 5 sessions). Aucun mode « suivi sur 12 semaines ».
3. **La correspondance fonctionnalité → pages** d'AgentPO (`references/correspondances.tsv`) n'a qu'une ligne proposée, aucune validée.
4. **Aucun événement « fixVersion livrée »** : `sonde-jira` ne voit que la recette (`unreleasedVersions()`). `jira-release.ps1` lit `released` et `releaseDate`.
5. **Le sujet ne porte ni fixVersion ni état livré** ; aucun écrivain de `statut` hors création. Les runs sont purgés à 90 jours (rétention), un suivi dure 12 semaines plus 8 semaines de référence.
6. **L'action de mesure appelle Python en local** : elle ne peut pas tourner dans le cloud (ADR-0056, R191).

## Décisions

### D370 — Qui mesure : une action d'AgentPO, l'OS range et affiche

Un mode « suivi » de `product-usage` (action AgentPO `suivi-livraison`) fait les requêtes Datadog et le calcul par script, puis rend un bloc `releves` de chiffres agrégés. L'OS ne connaît ni Datadog, ni les pages, ni les requêtes (ADR-0001) : il valide la forme, range et affiche.

### D371 — Le périmètre vient de la spec, figé au premier relevé

Au premier relevé d'une livraison, l'agent lit la spec et la maquette du sujet (rubrique « Écrans » de l'US, maquette) et en tire les pages et les gestes à suivre. Ce périmètre est figé dans le fichier de suivi et réinjecté chaque semaine : les 12 relevés mesurent la même chose. Une spec sans écran identifiable : le relevé finit `A_REPONDRE`, Arnaud donne les pages en réponse.

### D372 — Ouverture par la sonde Jira

Un événement `livraison` de `sonde-jira` : une fixVersion IDT passée `released` récemment. Il lance l'action de suivi sur cette version ; l'agent cherche les sujets actifs dont un ticket porte la version et ouvre un suivi par sujet. Clé `livraison:<id de version>`, dédoublonnée 90 jours (ADR-0050).

### D373 — Relevé hebdomadaire par tâche locale, jeudi 10 h

Une tâche `\AgenticOS\` posée depuis la fiche d'action (R150), chaque jeudi à 10:00, poste éteint rattrapé à l'allumage. L'action part sans sujet et reçoit les sujets en suivi. Modèle : Sonnet, premier relevé et bilan compris.

### D374 — L'historique vit dans `suivi.json` du sujet

`<sujets>/<id>/suivi.json`, un seul écrivain (module de suivi, appelé par le worker en fin de relevé et par `agenticos sujet suivi clore`). Le serveur n'écrit rien dans `sujets/` (ADR-0029). Les runs restent purgés à 90 jours sans perte.

### D375 — Restitution : écran enfant et encart

Un encart « Suivi post-livraison » sous « Étape suivante » sur la fiche du sujet (semaine N/12, dernier relevé, mini-courbe, lien). Un écran enfant `/sujets/<id>/suivi` porte le détail, avec un sélecteur de livraison (le suivi en cours par défaut, les clos gardent leur bilan).

### D376 — Pas d'alerte, la courbe seule

Aucun signal automatique d'adoption nulle ou de chute. Un relevé hebdomadaire `OK` reste silencieux dans « À décider » ; un bilan y entre.

### D377 — Référence : les 8 semaines entières avant la MEP

Semaines du lundi au dimanche. La semaine qui contient la MEP est exclue des deux côtés ; la référence couvre les 8 semaines qui la précèdent, la semaine 1 commence le lundi suivant. Mesurée une fois au premier relevé.

### D378 — Un suivi par livraison

Chaque fixVersion qui touche un sujet ouvre son propre suivi de 12 semaines. Un sujet peut en porter plusieurs en même temps.

### D379 — Deux livraisons sur les mêmes pages : signalé, pas corrigé

L'agent liste les autres versions livrées sur les mêmes pages pendant le suivi ; l'écran les montre comme jalons « autre livraison » sur les courbes, avec « corrélation n'est pas causalité ».

### D380 — Clôture et bilan

Au 12e relevé, l'agent rend aussi un bilan (verdict et texte court) ; le bilan entre dans « À décider ». Le bouton « Clore le suivi » enregistre la demande de clôture puis lance un relevé qui rend le bilan avant terme. Le sujet reste actif.

### D381 — Utilisateurs : un compte agrégé

`COUNT(DISTINCT @usr.id)` par semaine, aucun identifiant ne sort de la requête ; sous 5, le chiffre est masqué (rendu vide). Données agrégées seulement.

### D382 — Gestes : ceux de la spec et les 5 plus fréquents

Les gestes nommés par la spec, figés, plus les 5 gestes les plus fréquents de la semaine sur les pages suivies (seuil de 5 sessions).

### D383 — En-tête de l'écran : une phrase et trois chiffres

La phrase du dernier relevé (ton d'iZy), puis sessions, utilisateurs et part d'écran de la dernière semaine.

### D384 — Graphes

Sessions et utilisateurs par semaine (bande de référence, ligne de MEP, jalons d'autres livraisons) ; part d'écran ; gestes avant et après (référence contre semaines suivies, gestes de la spec marqués) ; gestes dans le temps (petits multiples) ; carte de chaleur gestes × semaines, référence puis MEP puis semaines suivies.

### D385 — Indicateurs ajoutés : qualité et diffusion

Qualité de l'écran (part des vues avec erreur, avec frustration, temps de chargement p75) et nombre de clients distincts qui touchent les pages (jamais la liste ; vide si Datadog ne porte pas l'attribut).

### D386 — Les chiffres viennent du script, l'OS ne fait que des écarts d'affichage

Les agrégats sortent du script d'AgentPO. L'OS calcule seulement, par code, les écarts affichés (contre la référence, contre la semaine précédente) depuis les chiffres rangés : rien n'est demandé au modèle.
