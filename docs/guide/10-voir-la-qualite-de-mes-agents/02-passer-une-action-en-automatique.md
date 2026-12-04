# Passer une action en automatique

Une action fiable peut cesser de me demander à chaque run (ADR-0047). Trois niveaux, réglés dans le bloc **Autonomie** de la fiche d'une action (panneau Lancement, sous « Qualité · 30 jours ») :

- **Demander** : rien d'automatique, et aucune proposition de promotion ;
- **Après 5** (niveau de toute action au départ) : rien d'automatique ; à 5 décisions d'affilée prises tel quel, la fiche et l'écran Qualité proposent **Passer en automatique** ;
- **Automatique** : iZy OS décide à ma place, dans les limites ci-dessous. Je peux le choisir avant 5 d'affilée : le dialogue le dit.

**Ce que fait l'automatique**, à la fin d'un run de l'action :

- un run **À répondre** reçoit ses réponses tout seul : la recommandation de l'agent pour chaque question qui en a une, « plus tard » pour une question non bloquante sans recommandation. Une question bloquante sans recommandation me le laisse : rien ne part ;
- un run **À valider** n'est autorisé tout seul que si **chaque** outil proposé a mon accord (plus bas). Sinon, il reste dans « À décider », comme avant ;
- une révision à valider et une recette restent toujours à moi.

La suite part aussitôt, comme si j'avais cliqué. Sa page dit **Décidé par iZy OS** ; le run d'origine dit **Suite automatique** ; le toast de fin dit « Décidé par iZy OS : réponses envoyées à ta place ». Le run d'origine ne se répond plus à la main tant que la suite n'a pas échoué. Si un run de `runs/` est illisible au moment du geste (fichier tenu par OneDrive, par exemple), rien ne part et la page du run le dit : « Pas de geste automatique ». Un geste automatique ne compte pas dans la mesure : il ne fait pas monter « D'affilée ». Mes gestes sur les runs suivants, eux, comptent.

**Écritures externes.** Un outil proposable (création ou modification dans Jira, Notion…) écrit hors du poste. Il ne part jamais tout seul sans mon accord, donné outil par outil, action par action : **Accorder…** à côté de l'outil, puis **J'accorde** dans le dialogue qui dit ce que fait l'outil. L'accord ne joue que si l'action est en automatique et que l'outil est encore proposable dans le manifeste ; l'autorisation est alors complète (toutes les propositions), jamais partielle. **Retirer** reprend l'accord. L'accord porte sur l'outil, pas sur la cible : la suite liste ce qu'elle a fait.

**Suspension.** Deux décisions d'affilée retouchées ou rejetées sur cette action, après son passage en automatique, la suspendent : badge **Suspendue**, la fiche dit lesquelles. Rien ne part plus seul ; la proposition de reprise revient à 5 tel quel d'affilée, ou je reclique « Automatique ».

**Garde-fous.** Au plus deux gestes automatiques par chaîne de runs (pas de boucle réponse, question, réponse). Le bandeau **Autonomie** de l'accueil et de « À décider » compte les actions en automatique et les gestes du jour, et porte **Pause autonome** : en pause, plus aucun geste automatique, tout revient dans « À décider ». Un geste fait ne s'annule pas : « Arrêter » coupe une suite en cours, « Demander » ou la pause coupent les suivantes.

**Départs de déclencheur.** Un déclencheur (la sonde Jira de demain, un rituel préparé depuis l'agenda) lance un run par `agenticos run <action> --declencheur <source> --evenement <clé>` : `source` est son nom (`sonde-jira`, minuscules, chiffres et tirets, 40 signes au plus), `clé` identifie l'événement (`jira:IDT-123:recette`, 120 signes au plus). Les deux vont ensemble, et vont avec les paramètres habituels de l'action ; ni l'une ni l'autre n'est transmise à l'agent, elles ne vivent que dans le `meta.json` du run (`declencheur`). Avant de créer le run, le CLI vérifie, dans cet ordre : la pause (et un `autonomie.json` lisible), puis la clé, puis le plafond du jour, puis la lecture complète de `runs/`. Un refus écrit « Départ automatique refusé : … », ne crée aucun run et ne consomme rien.

- **Une clé ne part qu'une fois par action.** Même action et même clé dans les 90 derniers jours, quel que soit le résultat du premier run, échec compris : code 4, pas de relance en boucle. La même clé sur une autre action part. Pour relancer, je clique Rejouer, à la main.
- **Plafond du jour.** `autoRunsPerDay` (`config.yaml`, de 0 à 100, 10 par défaut, 0 coupe tout ; une valeur invalide vaut 0) borne les runs de déclencheur de la journée locale, toutes actions : au-delà, code 5 jusqu'à minuit. Le dixième run lance un toast « Plafond atteint ».
- **Le détail d'un run de déclencheur** dit, dans sa fiche : « Lancé par <source> · événement <clé> ». Rejouer et Continuer ne recopient pas le déclencheur : la relance est un run ordinaire.
- **La pause les coupe aussi.** Un run manuel, Rejouer ou planifié (Planificateur) ne compte jamais dans le plafond et n'est jamais bloqué : ce sont mes décisions.

**La pastille Auto de la barre haute.** Sur tous les écrans, à gauche d'iZy : « Auto 3/10 » (départs de déclencheur du jour sur le plafond ; le mot disparaît quand la barre haute se resserre) en marche, **Pause autonome** sur fond ardoise en pause, **Plafond atteint** en ocre quand le plafond du jour est pris, **Illisible** si `autonomie.json` est illisible (rien d'automatique ne part, le bouton est inactif). Sous 880 px, la pastille ne garde que son glyphe et sa couleur, pour que la barre ne déborde pas ; l'infobulle et le nom lu par un lecteur d'écran gardent le libellé. Un clic bascule la pause, comme sur le bandeau ; l'infobulle dit l'état et ce que fera le clic.

**Dans l'historique.** Une puce **auto** marque chaque run parti sans clic : suite d'un geste automatique (« Décidé par iZy OS ») ou run d'un déclencheur (« Lancé par sonde-jira », la source, jamais la clé). Le bouton **Auto** de la barre d'outils (et **Auto seulement** dans le panneau sous 820 px) ne garde que ces runs ; l'adresse porte `auto=1`.

**En ligne de commande.** Le réglage vit dans `state/autonomie.json`, écrit par la seule commande `agenticos autonomie` (le serveur la lance pour moi) :

```powershell
node src/cli.ts autonomie product-spec --niveau automatique
node src/cli.ts autonomie product-spec --accorder mcp__<serveur>__createJiraIssue
node src/cli.ts autonomie product-spec --retirer mcp__<serveur>__createJiraIssue
node src/cli.ts autonomie --pause on
```

Un fichier illisible coupe tout l'automatique (échec fermé) et s'affiche dans la santé du serveur ; la commande refuse alors d'écrire par-dessus. Une entrée mal formée (une action seule) est ignorée, l'action retombe à « Après 5 », la santé l'avertit, et la commande refuse d'écrire tant que l'entrée n'est pas corrigée : la réécriture l'effacerait.

---
[Sommaire](../../guide-utilisateur.md)
