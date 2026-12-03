# État des lieux — écran « Aujourd'hui » (#48), 3 décembre 2026

## Fait

- **Décision et maquette** :
  - grilling `.paul/phases/10-autonomie/48-grilling.md` (D330 à D349), puis notes d'implémentation ;
  - maquette `docs/design/aujourdhui-48/maquette.html`, validée par Arnaud à 1440 px, 375 px et en mode sombre ;
  - le CSS construit de la maquette (355 Ko) n'est pas versionné ;
  - ADR-0055, PRD § 6.22 et guide utilisateur (sections « Aujourd'hui », « Dashboard » et les rôles `fournit: agenda` et `fournit: attentes`).
- **Écran** :
  - « Aujourd'hui » devient l'accueil `/` ; l'ancien accueil devient l'onglet « Dashboard » (`/dashboard`), inchangé ;
  - **Ce qui bloque** : 5 lignes au plus ; la santé et les lectures en échec ne sont jamais coupées ; « +N autres » mène à `/decider` ;
  - **Aujourd'hui** : la route horaire, le support de chaque réunion et « Préparer » avec confirmation, puis « Aussi pour aujourd'hui » ;
  - **Ensuite** : le reste d'« À décider », « Attendu ailleurs » et le prochain jour ouvré replié ;
  - la barre haute garde la maquette (pas de compteurs sur Aujourd'hui ni sur le Dashboard), choix confirmé par Arnaud.
- **Rôles agenda et attentes**, sur le modèle de la to-do :
  - les fragments `prompts/_agenda.md` et `prompts/_attentes.md` ;
  - le cache est écrit par le worker et revalidé à chaque lecture par le serveur ;
  - une lecture réussie est silencieuse ;
  - relecture au démarrage, par « Rafraîchir » (un bouton par source) et à l'ouverture de l'écran, onglet visible, sur un cache de la veille.
- **Revues opus** :
  - **Sécurité.** Les deux rôles sont bornés comme une sonde (`--disallowedTools`, `proposable_tools` refusé). Liens et URL en `https` seulement. Les réunions sont gardées de la veille à J+7. La lecture du cache est bornée. Les fragments déclarent le texte lu comme donnée, jamais comme consigne. `\p{Cs}` est retiré.
  - **Code.** Un support n'est annoncé « dans À décider » que pour un brouillon. Les attentes ont leur « Rafraîchir ». Le libellé « prêt à le … » est corrigé. Un brouillon reste porté par sa réunion après une relance. La relecture du jour attend que l'onglet soit visible. La santé de la bande est sondée toutes les 20 s. Une sortie `.html` n'est jamais proposée.
- **Côté AgentPO** (ouro84/agentpo#198, fusionnée après la livraison de l'OS et tirée dans la copie de production) :
  - `agenda-du-jour` (Haiku, `outlook_calendar_search` seul) nomme l'action de rituel des réunions reconnues ;
  - `attentes-jira` (Haiku, outils Jira de lecture) applique la règle D345 ;
  - les tests du manifeste passent (53).
- **Vérifications** :
  - CI locale : 4 883 tests passés, 0 échec, au second passage ; le premier a fait échouer un test d'ordre des onglets resté sur « Accueil », que j'ai corrigé ;
  - CI GitHub de #162 verte ;
  - écrans vérifiés sur des données factices à 1440 px, 375 px et en mode sombre ;
  - « Préparer » vérifié de bout en bout avec le faux claude.
- **Livraison** :
  - #162 fusionnée par merge commit (`6713c69`) ;
  - pull, build et redémarrage de `\AgenticOS\serveur` vers 23 h, sans run en cours et hors créneau ;
  - `/api/health` et le registre sont sans erreur.
- **Preuve en production** :
  - premières lectures lancées par « Rafraîchir » : `20261203-230454-agenda-du-jour-c346` et `20261203-230450-attentes-jira-f99f`, toutes deux en `OK` en Haiku ;
  - agenda : 1 réunion le 3 décembre et 4 le 4 ; attentes : 12 tickets Jira ;
  - écran vu sur ces données à 1440 et 375 px, sans débordement.

## Où en est le projet

M9 : #45, #75, #46, #77, #47 et #48 sont livrées. Il reste #7.

## Ce qui reste

- **Première lecture.** Après une livraison qui ajoute l'agenda ou les attentes, elle ne part pas seule : la relecture du démarrage a lieu avant que l'action existe, et l'ouverture de l'écran ne relance pas une lecture jamais faite. « Rafraîchir » suffit.
- **Réunions à préparer.** Aucune réunion du 3 ou du 4 décembre ne porte d'action de rituel. « Préparer » sur une vraie réunion reste à voir, au plus tard avec la sprint review du 15 décembre (preuve de #47 le 14).
- **Hors de cette branche.** Le test AgentPO `test_doc_epic.Relecture.test_age_du_graphe_vient_du_script` échoue sur l'âge du graphe (19 jours au lieu de 20 ou plus). Il dépend de la date du poste.
