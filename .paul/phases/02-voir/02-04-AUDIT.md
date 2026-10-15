# Enterprise Plan Audit Report

**Plan :** .paul/phases/02-voir/02-04-PLAN.md
**Audité le :** 2026-10-15
**Verdict :** conditionnellement acceptable ; prêt pour APPLY une fois les upgrades appliqués

---

## 1. Verdict exécutif

Conditionnellement acceptable. Le découpage suit le grilling : le brief devient un run ordinaire, la carte s'appuie sur le manifeste, la tâche planifiée est testée avant M2. Je n'aurais pas signé le plan en l'état. Il aurait livré un `brief-etat` qui lit du contenu de mails avec des droits d'écriture, des règles de statut que l'agent ne peut pas calculer, et une tâche planifiée dont trois sections se contredisent. Cinq défauts bloquaient :

1. **La consigne lisait `briefs/*`.** Ces documents contiennent le tri des mails, de Teams et de Jira : du contenu externe, non fiable. Or `--allowedTools ArtifactData` ouvre aussi `set`, `update` et `delete`, sur n'importe quel artifact d'Arnaud. Un mail piégé, recopié dans le brief, devenait une consigne pour un agent capable d'écrire. Cette lecture ne sert à rien : `meta/state` porte toutes les valeurs du résumé. Elle contredisait aussi la limite du plan lui-même (« lecture seule : un seul `get` »).
2. **Les règles de statut ne se calculaient pas.** `claude -p` reçoit la date du jour, pas l'heure, et `brief-etat` n'a aucun outil d'horloge. « running depuis plus d'une heure » et « avant ou après 6h52 » restaient hors de portée. Haiku aurait aussi dû deviner le jour de la semaine, et le cas « running depuis moins d'une heure » n'avait pas de règle.
3. **La preuve d'absence d'écriture visait le mauvais fichier.** `meta.json` ne contient pas les appels d'outils ; seul `transcript.jsonl` les contient. Le plan ne disait ni quoi extraire ni quel résultat attendre (`ToolSearch` précède `ArtifactData`, outil différé).
4. **La tâche planifiée se contredisait.** Selon AC-4, l'action lance node directement ; selon la tâche 3, elle lance `powershell.exe -File Start-Server.ps1`. Le build de `dist/` se faisait tantôt à l'installation, tantôt à chaque ouverture de session, alors que le grilling le place à l'installation. Une tâche `Interactive` aurait aussi affiché une console pendant toute la session, et la fermer tuait le serveur. La sortie du serveur partait nulle part : erreurs de registre, port pris, `dist` absent, tout restait invisible.
5. **Le test de survie n'avait pas de protocole.** « Un script exécuté par la tâche elle-même » ne disait ni quelle tâche, ni quels réglages, ni quand l'arrêter, ni quoi observer. Le run de 5 s laissait une fenêtre trop courte pour arrêter la tâche pendant qu'il tourne. Rien n'empêchait d'écrire dans le vrai `runs/`, et la chaîne testée ne ressemblait pas à celle de M2.

S'y ajoutent des défauts qui auraient faussé la clôture. AC-6 attend encore « 16 lignes de fin » (02-01 en comptait 18 / 17 / 19, et le journal grandit chaque jour). AC-3 rapproche les cartes « par fournisseur » alors que le plan choisit `state_of`. La séquence de vérification finissait par `-Uninstall` et laissait donc le poste sans tâche, contrairement au critère de succès. Le déclencheur d'ouverture de session était déclaré prouvé alors qu'aucun APPLY ne peut fermer la session. Enfin, `depends_on` omettait 02-02, dont la boîte CR accueille les cartes.

## 2. Ce qui est solide

- **La neutralité tient par construction.** L'URL, l'horaire et le `trigger_id` vivent dans `providers/brief-matinal/`, qui est de la donnée. La carte se construit à partir d'une convention de manifeste (`state_of`), et le grep de la vérification interdit toute constante dans `src/` et `web/src`.
- **L'état du brief passe par le chemin unique** (ADR-0002, ADR-0005). C'est un run `claude` ordinaire, avec CR, statut, coût et transcript, sans pont ni stockage propre au brief.
- **Le spike a tranché avant le plan :** 10 s, 0,15 $, `meta/state` lisible. Le plan s'appuie sur un fait mesuré, pas sur une hypothèse.
- **Les réglages de la tâche visent les bons pièges :** `PT0S` contre la coupure à 72 h, batterie autorisée, `IgnoreNew`. Les tâches `\AgentPO\*` restent intactes, ce que contrôle un `Export-ScheduledTask` avant et après.
- **Le repli est prévu.** Si le worker meurt, une nouvelle ADR tranche, au lieu d'un contournement improvisé.
- **Le périmètre est sobre :** un seul run réel, ni `fire_trigger` ni planification de `brief-etat`.

## 3. Failles et risques latents

1. **Lecture seule de `brief-etat`.**
   - L'autorisation est trop large : `ArtifactData` couvre la lecture et l'écriture, sur tout artifact. S'y ajoutent les 11 outils Jira en lecture autorisés par `~/.claude/settings.json` (ADR-0006).
   - Le `cwd` par défaut (dossier du manifeste) fait charger `AgenticOS/CLAUDE.md` à l'agent, avec sa règle « gh issue list ». Haiku peut tenter un `Bash`, refusé en `-p` : `permissionDenials` non vide et verdict brouillé. Le spike tournait depuis `%TEMP%` et n'a pas vu ce cas.
   - Seule la consigne prévient une écriture. La preuve, elle, vient du transcript.
2. **Dérivation du statut par un LLM.** Haiku doit appliquer une table jour par jour, calculer des écarts d'heures et convertir l'UTC en heure de Paris (heure d'été jusqu'au 25 octobre). Sans l'instant courant ni le jour de la semaine, c'est infaisable ; avec eux, cela reste fragile. Le résumé doit donc porter les valeurs brutes pour qu'Arnaud contrôle la ligne `STATUT`. Avec un seul run réel, une seule branche de la table est exercée (le 15 octobre, un jeudi, le résultat attendu est OK).
3. **Sémantique du verdict.** ADR-0005 définit PANNE comme « travail non fait ». Ici, un brief en échec lu correctement donne PANNE. Le grilling l'a voulu, mais une panne de lecture et une panne du brief doivent se distinguer dans la cause.
4. **Exposition de `/api/actions`.** Sans projection explicite, un `c.json(registry.actions)` aurait servi `cwd`, `promptFile`, `prompt` (le texte entier des consignes), `command` et `source.file` : des chemins absolus de OneDrive.
5. **Carte qui rassure à tort.** Entre M1 et M5, `brief-etat` ne tourne qu'une fois. Une carte « OK » sans date ni âge de lecture rassurerait pendant des semaines. C'est exactement l'objection du grilling, sujet A.
6. **Tâche planifiée.**
   - Fenêtre : une tâche `Interactive` affiche la console de `powershell.exe`.
   - Sortie : sous PowerShell 5.1, `>` écrit en UTF-16 et `Start-Process -Wait` attend les descendants. Le futur serveur de M2 aurait donc bloqué son propre script tant qu'un worker vivait.
   - Node : la règle de résolution prévoyait deux sources (`ProgramFiles` « ou » chemin enregistré), sans ordre ni échec net.
   - Guillemets : les chemins contiennent des espaces (`OneDrive - iSYBUY`).
   - Utilisateur : ce poste a un compte local, `LAPTOP-SK6FI68B\Arnaud`, qui ne se déduit pas de `$env:USERDOMAIN` sur un poste joint à Azure AD.
   - `RestartCount` : rien ne garantit qu'il relance un node sorti en code non nul. Ce n'est pas une supervision.
   - `Register-ScheduledTask -Force` n'arrête pas une instance en cours.
   - Git Bash réécrit `/Run` en chemin.
7. **Test de survie.** libuv lance un enfant `detached` sans `CREATE_BREAKAWAY_FROM_JOB` : le worker hérite du job de la tâche. Le test est donc nécessaire. Pour valoir pour M2, il doit reproduire la chaîne de M2 : un node parent qui lance le CLI par `spawn` non détaché. Il doit aussi isoler ses runs (`AGENTICOS_RUNS_DIR`) et laisser une fenêtre assez longue pour arrêter la tâche pendant que le worker tourne.
8. **Preuve du démarrage à l'ouverture de session.** `schtasks /Run` prouve l'action, pas le déclencheur. Seule une vraie ouverture de session le prouve.
9. **Conflit de port.** `.claude/launch.json` lance aussi `serve` sur 4680. Un serveur du pane encore actif fait échouer celui de la tâche en EADDRINUSE et fausse le test. Ensuite, le serveur de la tâche occupe 4680 et ne charge le code et le registre qu'une fois.
10. **Grilling, sujet E.** L'essai d'endurance OneDrive, attribué à 02-04, manquait au plan.
11. **Preuves et confidentialité.** Coller le `curl` de `/api/runs` dans un SUMMARY versionné y aurait recopié des causes et des titres issus de Jira et de clients, que `.gitignore` tient hors de git.
12. **Fait clos pendant l'audit.** `HiberbootEnabled = 0` (lu en PowerShell) : le démarrage rapide est désactivé, et la règle du boot d'ADR-0010 tient sans réserve sur ce poste.

## 4. Upgrades appliqués au plan

### Must-Have (bloquants)

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Lecture de `briefs/*` : injection depuis des mails avec droits d'écriture, inutile, contraire à « un seul get » | AC-2, tâche 1 (consigne), faits | Un seul `ArtifactData get` sur `meta/state` ; `briefs/*` et `status/*` interdits ; lien du résumé = URL de la page |
| 2 | Instant courant inaccessible à l'agent ; branche « running < 1 h » absente ; jour de la semaine à deviner | AC-2, nouvelle AC-7, tâche 1, `files_modified`, faits | Variable réservée générique `{{now}}` (ISO local + jour) substituée par `snapshotAction` ; table complète et ordonnée des règles ; table du dernier passage attendu jour par jour |
| 3 | Preuve d'absence d'écriture attendue dans `meta.json` | AC-2, tâche 2, vérification | Script sur `transcript.jsonl` (blocs `tool_use`) ; attendu exact (`ToolSearch`*, un `ArtifactData get meta/state`) ; `permissionDenials: []` ; écart = AC-2 en échec, sans relance |
| 4 | Cartes rapprochées « par fournisseur » contre `state_of` | AC-3, AC-1, tâche 1 | `state_of` seul, validé (cible absente, non cloud-trigger, auto-référence, cibles multiples) ; `stateRun` projeté côté serveur et testé |
| 5 | Action de la tâche contradictoire ; build au démarrage contraire au grilling | AC-4, tâche 3 | Action = `powershell.exe … -WindowStyle Hidden -File "…\Start-Server.ps1" -Node "…"` ; build à l'installation seulement, échec bloquant ; `Start-Server.ps1` ne construit rien |
| 6 | Console visible et sortie du serveur perdue | AC-4, tâche 3 | `-WindowStyle Hidden` ; `Start-Process -PassThru` vers `state\serveur.out.log` / `.err.log` remis à zéro, en-tête daté, sans `-Wait`, code de node propagé |
| 7 | Deux sources pour le chemin de node | AC-4, tâche 3 | `Get-Command node -CommandType Application` à l'installation (`.exe`, version ≥ 24), passé en `-Node` ; absent à l'exécution → journal et code 2 |
| 8 | Test de survie sans protocole | AC-5, tâche 3, limites | Tâche temporaire `\AgenticOS\test-survie` créée par le même code ; node parent qui joue le serveur de M2 ; run de 60 s ; runs temporaires ; critères de verdict ; nettoyage ; ADR-0011 conditionnelle |
| 9 | Plan qui finit sans tâche ; déclencheur d'ouverture de session déclaré prouvé | Tâche 3 (séquence), vérification, critères de succès, AC-4 | Réinstallation après le test de `-Uninstall` ; preuve d'ouverture de session renvoyée en UAT manuelle |
| 10 | Décompte « 16 lignes de fin » faux et figé ; serveur testé non identifié ; contenu client dans le SUMMARY | AC-6 | Décompte recalculé le jour même (méthode de 02-01) ; PID d'écoute rattaché à la tâche ; SUMMARY limité aux décomptes, ids et statuts |
| 11 | `depends_on` incomplet, ADR mal référencée, fichiers manquants, `</output>` en double | Frontmatter, fin du plan | `02-02` et `02-03` ajoutés ; `docs/adr/0011-*.md` conditionnel ; `src/runs/params.ts`, `test/run-cli.test.ts`, `test/fixtures/registry/**` ; balise en double retirée |

### Fortement recommandés

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | `/api/actions` pouvait exposer chemins et consignes | AC-1, tâche 1 | Projection sur liste blanche (`actionSummary`), test des clés exactes et de l'absence de chemin `X:\` |
| 2 | Consigne : format répété, sémantique floue, `CLAUDE.md` d'AgenticOS chargé | Tâche 1 (consigne), faits | Format laissé au préambule ; causes « brief : » / « lecture : » ; valeurs brutes dans le résumé ; consigne déclarée complète ; données ≠ instructions |
| 3 | Validation des nouveaux champs sous-spécifiée | AC-1, tâche 1 | `new URL()` (http/https, sans identifiants) ; `schedule` sur une ligne ; fixtures par cas ; test du manifeste réel chargé seul ; grep `brief` insensible à la casse |
| 4 | Carte qui rassure à tort | AC-3 | « état lu le … (il y a …) », cause affichée hors OK, EN_COURS explicite, `noopener noreferrer` |
| 5 | Idempotence et réglages non vérifiables | AC-4, tâche 3 | `-Verify` sur la tâche enregistrée ; `Count` = 1 ; exports identiques hors `RegistrationInfo` ; utilisateur par `WindowsIdentity` ; guillemets ; UTF-8 avec BOM ; accès refusé → arrêt sans élévation |
| 6 | `RestartCount` présenté comme une relance | Tâche 3 | Observé une fois (node tué), consigné sans promesse |
| 7 | `-Uninstall` et `-Force` peu cadrés | Tâche 3, limites | `Stop` puis `Unregister` sur le chemin et le nom exacts, sans joker ; absente → code 0 ; dossier gardé ; instance en cours signalée |
| 8 | Épinglage de 101 Mo sans contrôle | Tâche 3 | À l'installation seulement, racine puis `\*` `/S /D`, échec non bloquant, fichier témoin ; pas de désépinglage |
| 9 | Conflit sur le port 4680 et code chargé une fois | Tâche 3 (étapes 2 et 4, développement) | Port libre vérifié avant ; filiation du PID ; marche à suivre pour développer |
| 10 | `schtasks /Run` réécrit par Git Bash | Tâche 3, faits | Commandes depuis PowerShell, ou `Start-ScheduledTask` / `Stop-ScheduledTask` |
| 11 | Run réel sans pré-vol ni lecture de l'instantané | Tâche 2 | Contrôle de `actions --json` et des arguments ; lecture de `{{now}}`, du coût et des refus ; pas de second run |
| 12 | Essai d'endurance du grilling absent | Tâche 3 | Serveur de la tâche gardé jusqu'à la fin de la session ; `/api/health` au début et à la fin ; `serveur.err.log` consigné |
| 13 | Faits incomplets | Contexte (faits) | `HiberbootEnabled = 0` ; profil des tâches AgentPO ; schéma de `meta/state` ; `ToolSearch` ; job object et libuv |

### Différés (sans risque)

| # | Constat | Raison du report |
|---|---------|------------------|
| 1 | Lecture seule structurelle de `ArtifactData` (règle de permission par action, hook `PreToolUse`, ou lecture sans `allowedTools` si elle ne demande pas d'approbation) | Un seul run dans ce plan, audité par transcript. À trancher **avant que M5 planifie `brief-etat`** trois fois par semaine sans surveillance |
| 2 | Branches PARTIEL, PANNE, running et « brief manquant » non exercées | La limite d'un seul run réel l'impose ; le SUMMARY le dit, M5 les observera |
| 3 | L'horaire existe en trois copies (skill, déclencheur claude.ai, manifeste et consigne) | Données hors code, lien rappelé par un commentaire YAML ; dérive possible mais visible |
| 4 | Priorité 7 par défaut (« inférieure à la normale »), héritée par les workers de M2 | Comme AgentPO aujourd'hui ; à décider quand le serveur lancera des runs |
| 5 | Verrous OneDrive de plus de 5 s sur l'écriture finale (grilling, sujet B) | Aucune instrumentation ; l'essai d'endurance relève seulement les erreurs visibles |
| 6 | `agenticos run <cloud-trigger>` crée un run ECHEC au lieu de refuser avant `createRun` | Préexistant, sans lien avec ce plan |
| 7 | Registre chargé une seule fois par le serveur de la tâche | Documenté (marche à suivre de développement) ; rechargement à chaud hors M1 |
| 8 | `.claude/launch.json` entre en conflit avec le serveur de la tâche sur 4680 | Ergonomie de développement ; contourné par `Stop-ScheduledTask` |
| 9 | Outils Jira en lecture hérités de `~/.claude/settings.json` par tout run | Conforme à ADR-0006 ; visibles dans l'audit du transcript |

## 5. Préparation audit et conformité

- **Preuves.** Chaque affirmation du SUMMARY renvoie à une source vérifiable : sortie du script de transcript, `costUsd` et `permissionDenials` de `meta.json`, `Export-ScheduledTask` et `-Verify`, empreintes des tâches AgentPO, journal `state\serveur.*.log`, horodatages du test de survie.
- **Échecs silencieux.** La sortie du serveur n'est plus perdue ; une panne de lecture ne se confond plus avec une panne du brief ; la carte montre l'âge de sa lecture ; un écart dans le transcript fait échouer AC-2 au lieu d'être noté en passant.
- **Frontières.** L'agent ne lit que des données structurées ; `/api/actions` sort par liste blanche ; aucune élévation ; aucune commande sur une autre tâche ; aucun script de test dans le dépôt ni de run de test dans `runs/`.
- **Reproductibilité.** `-Verify` rejoue le contrôle de la tâche après une mise à jour de Windows ; le test de survie se refait tel quel si M2 change de mode de lancement.
- **Traçabilité.** Le décompte du critère de sortie est recalculé et expliqué, jamais recopié d'un plan ; le SUMMARY ne copie aucun contenu client.

## 6. Barre de release finale

- **Avant de livrer :** AC-1 à AC-7 vertes ; greps de neutralité vides (`brief` compris) ; transcript conforme ; `-Verify` en 0 sur l'état final, avec la tâche installée et le serveur en cours ; tâches AgentPO identiques ; verdict de survie consigné (ADR-0011 si négatif) ; UAT d'ouverture de session inscrite.
- **Risques restants :** le différé n° 1 est le plus sérieux, car `brief-etat` garde des droits d'écriture que seule la consigne retient. Vient ensuite un verdict de survie négatif, qui bloquerait M2 sans bloquer M1.
- **Signature :** oui, avec les upgrades appliqués.

---

**Résumé :** Applied 11 must-have + 13 strongly-recommended upgrades. Deferred 9 items.
**Statut du plan :** mis à jour et prêt pour APPLY

---
*Audit réalisé par le workflow PAUL Enterprise Audit*
*Version du gabarit d'audit : 1.0*
