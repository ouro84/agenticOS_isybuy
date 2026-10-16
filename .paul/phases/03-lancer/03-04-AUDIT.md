# Enterprise Plan Audit Report

**Plan :** .paul/phases/03-lancer/03-04-PLAN.md
**Audité le :** 2026-10-16
**Verdict :** conditionnellement acceptable ; prêt pour APPLY une fois les upgrades appliqués et 03-03 unifié

---

## 1. Verdict exécutif

Conditionnellement acceptable. ADR-0013 tranche juste : relecture à la demande sur signatures `stat`, aucune version conservée, le CLI fait foi, la dérive en données. Le plan, lui, tenait en trois paragraphes pour un mécanisme dont tout l'intérêt est l'exactitude : un rechargement qui rate une modification ne se voit pas, il laisse le dashboard montrer silencieusement un registre que le CLI ne voit plus. C'est l'inverse de la promesse du critère de succès. Je ne l'aurais pas signé en l'état, pour cinq raisons :

1. **Une modification pouvait être perdue pour toujours.** Le plan ne disait pas quand la signature est prise. Prise après la lecture, une écriture glissée entre les deux enregistre la nouvelle signature avec l'ancien contenu : plus rien ne déclenchera de rechargement. Et même prise avant, Windows date les fichiers à la granularité de l'horloge système : deux écritures de même taille dans le même pas donnent la même signature. C'est le problème qu'a connu git (« racy git »), avec la même parade : un fichier trop récent n'est pas jugé sur sa signature.
2. **Les fichiers absents n'étaient pas surveillés.** `existingFile` ne rend rien pour un `prompt_file` introuvable, et le plan ne surveillait que les fichiers « lus ». Créer le fichier manquant, réparer un include introuvable : rien ne bougeait. Le `command` d'une action script n'était pas surveillé du tout, alors que le CLI refuse un script disparu : le serveur aurait continué de montrer une action que le CLI refuse, ce que le critère de succès interdit.
3. **Le chargeur lève, contrairement à son en-tête.** `readFileSync(promptFile)` (`load.ts:447`) et deux `statSync` placés après un `existsSync` ne sont pas protégés. Sous OneDrive, un EBUSY ou un EPERM n'est pas une hypothèse. Avec un registre figé, cela n'arrivait qu'au démarrage ; avec une relecture à chaque requête, cela devient un 500 sur `/api/actions` au hasard d'une synchronisation, et la même exception dans le CLI.
4. **La dérive n'était ni bornée, ni confinée, ni rafraîchie.** Un `glob` à `..`, un `dir` à la racine d'un volume ou sur un partage réseau, une jonction dans le dossier des consignes : `fs.globSync` aurait parcouru ce qu'on lui donnait, sans plafond, à chaque requête. À l'inverse, une consigne ajoutée ne change aucune signature de manifeste : sans surveiller les dossiers parcourus, elle ne serait apparue qu'à la prochaine modification d'un manifeste. Le plan laissait aussi `drift` lisible dans un manifeste inclus, donc un fournisseur aurait pu faire parcourir à l'OS ce qu'il voulait.
5. **Le formulaire perdait la saisie.** L'AC-4 promet qu'un formulaire ouvert garde sa saisie quand l'action disparaît. Le code de 03-01 démonte `LaunchForm` dès que l'action manque à `/api/actions`. Pendant l'édition d'un manifeste (« ses actions peuvent disparaître quelques secondes », ADR-0013), Arnaud aurait perdu un texte long tapé dans le formulaire.

Défauts de moindre portée mais réels : l'empreinte n'était pas définie (avec `since` dedans, chaque rechargement aurait diffusé ; sans les erreurs, un manifeste qui casse autrement n'aurait rien diffusé) ; le hub ne sonde que si un `legacy_journal` existe, donc pas dans le registre de test du serveur ; deux lecteurs du registre manquaient à l'AC-4 (liste déroulante de `/api/runs`, `stateRun` des cartes) ; `labelOf` relu une fois par entrée héritée aurait fait des milliers de `stat` par requête ; le « au plus 6 s » de l'AC-1 se serait prouvé par une attente réelle ; la forme de `undeclared` pour une consigne d'action invalide n'était pas dite ; un manifeste en erreur aurait fait apparaître toutes ses consignes « non déclarées ».

## 2. Ce qui est solide

- **Aucune version conservée.** C'est la décision la plus importante et elle est juste : un serveur qui garde une version valide affiche des actions que le CLI refuse, et `POST /api/runs` deviendrait un 400 incompréhensible. Le coût (des actions qui disparaissent pendant l'édition) est visible et assumé.
- **Relecture à la demande plutôt que `fs.watch` ou minuteur.** Sur un dossier OneDrive, `fs.watch` manque des événements et en invente ; un minuteur ajoute un état. Ici, chaque lecture compare des signatures, le même modèle que `JournalCache` qui tourne depuis 02-01. Le hub existant porte la diffusion sans nouvelle horloge.
- **L'empreinte du contenu derrière `rescan`.** OneDrive touche des mtime sans changer le contenu ; sans empreinte, chaque passage de synchronisation rechargerait toutes les listes de tous les onglets.
- **`undeclared` séparé des actions.** Rien de ce champ n'est lançable par construction : la palette, les formulaires et `POST /api/runs` ne lisent que `items`. La sécurité ne dépend pas d'un filtre côté client.
- **`legacy_journal` non rechargé, et dit.** Le journal hérité a son propre cache, ses marques et son dédoublonnage ; le recharger à chaud aurait ouvert des états mixtes pour une fonction retirée en M5. Le signaler suffit.
- **Le CLI fait foi.** Le plan ne touche ni `src/runs/` ni `src/runners/` : la relecture du serveur est un affichage, le lancement reste vérifié par le CLI au moment du run. Une divergence d'une fraction de seconde finit en 400 lisible, jamais en run faux.

## 3. Failles et risques latents

1. **Exactitude de la relecture.** Signature prise après la lecture (modification perdue) ; granularité du mtime sous Windows (deux écritures de même taille dans le même pas) ; sauvegarde par renommage d'un fichier qui garde son mtime (copie de l'Explorateur, `cp -p`), que `ino` distingue ; fichier absent ou illisible non surveillé ; `command` non surveillé.
2. **Exceptions.** `readFileSync` et `statSync` non protégés dans `load.ts` ; aucune règle pour une exception inattendue du chargeur (500, ou pire, garder l'état précédent par accident, contre ADR-0013).
3. **Fichiers à la demande d'OneDrive.** Un `stat` sur un fichier seulement en ligne ne le télécharge pas, sa lecture si. Hors ligne, la lecture échoue : avec les upgrades, l'action passe en erreur visible au lieu de faire tomber la route. Le correctif de fond est d'épingler manifestes et consignes (`attrib +P`, comme `node_modules`) : opération, pas code, différée.
4. **Empreinte et diffusion.** Contenu non défini ; comparaison du hub à préciser (contre le sondage précédent, comme `JournalCache.poll`, sinon une requête qui recharge entre deux balayages masque le changement) ; premier balayage qui diffuserait à tort ; hub muet sans journal hérité ; deux `rescan` par balayage possibles.
5. **Cohérence serveur et CLI.** Lecteurs oubliés (liste déroulante, `stateRun`) ; ceux ajoutés par 03-02 et 03-03 (Rejouer, Continuer, validation partagée) à faire passer par l'accesseur, d'où la porte d'entrée. Un dossier de dérive absent ne doit pas faire sortir `agenticos list` en 1 sur un autre PC : sa syntaxe se valide au chargement, son existence au parcours, côté serveur.
6. **Coût par requête.** `labelOf` appelé par entrée héritée dans `merged()`, lui-même appelé par chaque route de liste et par la recherche : un `current()` par appel ferait N × (nombre de fichiers) `stat`. Un instantané par requête et des libellés mémorisés par version ramènent le coût à une dizaine de `stat`.
7. **`legacy_journal`.** Comparaison à définir hors de la ligne de déclaration (déplacer le bloc ne doit rien dire) ; cas d'un serveur démarré pendant que la racine était cassée (journal jamais chargé de la session : doit être signalé) ; racine cassée qui ferait disparaître le bloc et afficher un faux « redémarrage nécessaire ».
8. **Dérive.** Confinement (`glob` absolu ou à `..`, `dir` racine ou UNC, jonctions), borne de parcours, déclaration limitée à la racine, rafraîchissement par les dossiers parcourus, sémantique d'`ignore` (`_*.md` ne correspond pas à `sub/_x.md` avec `matchesGlob`, vérifié), casse du glob (vérifiée : `path.win32.matchesGlob` l'ignore), forme de `undeclared` pour une action invalide ou un id en double, manifeste en erreur qui ferait passer ses consignes pour non déclarées. Copies de conflit d'OneDrive dans le dossier des consignes : elles apparaîtront « non déclarées », ce qui est le bon signal.
9. **Erreurs affichées.** Nombre et longueur non bornés (un YAML à mille erreurs relu à chaque événement) ; messages qui citent des valeurs du manifeste, à afficher en texte brut ; `since` à rendre stable entre rechargements et à exclure de l'empreinte.
10. **Interface.** Formulaire démonté (saisie perdue), paramètre ajouté sans son défaut, champ retiré qui serait encore envoyé (400 « paramètre inconnu »), message trompeur quand l'action a disparu parce que son manifeste est cassé, palette vide sans explication.
11. **Testabilité.** Le « au plus 6 s » ne doit pas coûter six secondes réelles par passe ni dépendre de la charge : `FakeClock` existe déjà dans `events.test.ts`. Un `stat` injecté prouve le cas EBUSY et le coût par requête ; `utimesSync` prouve le cas « mtime seul ».
12. **Taille des tâches et ordre.** Tâche 1 trop large (deux modules neufs, le chargeur, les données, deux suites de test) ; dépendance à 03-03 nommée dans le frontmatter mais sans porte d'entrée ni liste de ce qui est supposé livré.

## 4. Upgrades appliqués au plan

### Must-Have (bloquants)

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Signature prise après la lecture possible : modification perdue pour toujours | AC-1, tâche 1a (signatures) | Stat avant la lecture (ou `fstat` du descripteur lu), jamais après ; `statAt` rendu avec la liste |
| 2 | Deux écritures de même taille dans le même pas d'horloge : même signature | AC-1, tâche 1b (`current()`), critères de succès | Règle des 2 s : un fichier dont le mtime a moins de 2 s au stat est relu à chaque appel jusqu'à vieillir |
| 3 | Fichiers absents ou illisibles non surveillés ; `command` des scripts non surveillé | Faits, AC-1, tâche 1a | Signature `absent` / `error` ; surveillés : racine, inclus (introuvables et cycles compris), `prompt_file` introuvables, `command` |
| 4 | `loadRegistry` lève (`load.ts:447`, `:106`, `:341`) ; exception inattendue sans règle | Faits, AC-1, AC-2, tâches 1a et 1b | Lectures et stat sous `try` → erreur de l'action ; `current()` n'échoue jamais : registre vide et « registre illisible : … », jamais 500 ni version précédente ; test EBUSY injecté |
| 5 | Empreinte non définie ; hub qui compare au mauvais repère ; hub muet sans journal hérité | AC-1, tâche 1b (empreinte, `version`), tâche 2 (hub) | Empreinte sha256 de la projection du dashboard sans `since` ; `registryChanged` indépendant de `legacyChanged`, comparé au sondage précédent, mémorisé au `start()` |
| 6 | Dérive non confinée ni bornée ; `drift` lisible dans un manifeste inclus | AC-3, tâches 1a (validation) et 1b (parcours), limites, critères de succès | `drift` à la racine seulement ; `glob`/`ignore` sans absolu, lecteur ni `..` ; `dir` ni racine ni UNC ; parcours maison sans lien ni jonction, 8 niveaux, 2 000 entrées, fichiers sous `realpath(dir)` ; test par jonction |
| 7 | Nouvelle consigne invisible (aucune signature ne change) ou dérive recalculée à chaque requête | AC-3, tâche 1b | Mtime des dossiers parcourus dans les signatures ; dérive recalculée au rechargement seulement |
| 8 | Formulaire démonté quand l'action disparaît : saisie perdue ; défaut des paramètres ajoutés absent | Faits, AC-4, tâche 3 | Dernière action vue conservée, `LaunchForm` monté, défaut des nouveaux paramètres, corps et validation sur les paramètres courants, réactivation au retour |
| 9 | Lecteurs du registre oubliés par l'AC-4 (liste déroulante de `/api/runs`, `stateRun`) et ajoutés par 03-02 et 03-03 | Faits, AC-4, tâche 2, vérification | Accesseur pour tous, un instantané par requête, grep de contrôle (`options.registry?.` absent) |
| 10 | Appariement de la dérive incomplet : références introuvables, id en double, forme de `undeclared` non dite, `ignore` en profondeur, casse du glob | AC-3, tâches 1a (références) et 1b (appariement) | Références résolues même introuvables, validité décidée après le contrôle de doublon ; forme `{ file, relative, dir, state, action? }` ; `ignore` sans `/` sur le nom ; `path.win32.matchesGlob` ; `realpathSync.native` et minuscules des deux côtés |

### Fortement recommandés

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Fichier remplacé par renommage avec mtime conservé non distingué | AC-1, tâche 1a | `ino` dans la signature |
| 2 | Comparaison de `legacy_journal` non définie ; journal absent au démarrage ; faux message si la racine casse | AC-4, tâche 2 | Comparaison sur `provider`, `file`, `format`, `actions`, `statuses` ; absent puis présent signalé ; racine en erreur sans message |
| 3 | Dossier de dérive absent qui ferait sortir `agenticos list` en 1 | AC-3, tâche 1a, limites | Syntaxe validée au chargement, existence au parcours côté serveur ; `list` reste à 0 (vérifié en 1a et 1b) |
| 4 | `since` instable ou dans l'empreinte | AC-2, tâche 1b | Clé (fichier, ligne, champ, message), hors empreinte, repart au démarrage |
| 5 | Erreurs non bornées ; messages qui citent le manifeste | AC-2, tâches 1b et 3 | 50 erreurs, 300 caractères, `registryErrorsTruncated` ; texte brut |
| 6 | Racine cassée non décrite | AC-2, tâche 2 (tests) | 0 action, erreur de la racine, POST → 404, palette en état vide qui renvoie aux actions |
| 7 | Preuve du `rescan` par attente réelle ; EBUSY et coût non testables | AC-1, tâches 1b et 2, `files_modified` | `FakeClock` au niveau du hub, `ServeOptions.clock`, stat et `now` injectés, `utimesSync` ; `events.test.ts` ajouté |
| 8 | Coût par requête : `labelOf` × entrées héritées × fichiers | AC-4, tâche 2 | Un `current()` par requête, libellés mémorisés par `version` ; compteur de stat sur 500 entrées héritées |
| 9 | Deux `rescan` possibles par balayage | AC-1, tâche 2 | Au plus un `rescan` par balayage |
| 10 | Tâche 1 trop large ; dépendance à 03-03 sans porte d'entrée | Contexte (porte d'entrée), tâches 1a et 1b, `files_modified` | Tâche 1 → 1a (chargeur) + 1b (LiveRegistry, dérive, données) ; APPLY après 03-03 unifié, liste de ce qui est supposé livré ; fichiers de test et fixtures ajoutés |
| 11 | Preuve sur le serveur de la tâche sans ordre ni nettoyage | Vérification | Redémarrage préalable, manifeste temporaire hors dépôt, casse puis réparation, retrait, `actions.yaml` vérifié par `git diff`, aucun run claude |
| 12 | Consignes présentées « non déclarées » pendant qu'un manifeste est cassé | AC-3, tâches 1b et 3 | `driftIncomplete` et « liste à confirmer : un manifeste est en erreur » |
| 13 | Message du formulaire trompeur quand le manifeste est cassé | AC-4, tâche 3 | « action retirée du registre, ou son manifeste est en erreur » avec lien vers les actions ; URL jamais vue → « Action introuvable » |

### Différés (sans risque)

| # | Constat | Raison du report |
|---|---------|------------------|
| 1 | Avertissements du registre (champ inconnu, `state_of` sans cible) absents du dashboard | R4 vise les erreurs ; `agenticos list` montre les avertissements ; ajout sans risque au prochain plan qui touche l'écran des actions |
| 2 | Copie de conflit d'OneDrive d'un manifeste (`actions-PC.yaml`) ignorée sans signal | Fichier non inclus, donc sans effet sur le registre ; aucun cas observé ; un signal demanderait de lister les dossiers des manifestes |
| 3 | Manifeste ou consigne seulement en ligne, PC hors ligne : lecture en échec | Avec les upgrades, l'erreur est visible et les autres actions restent ; l'épinglage (`attrib +P`) est une opération, comme pour `node_modules` |
| 4 | Lecture synchrone du registre qui bloque la boucle pendant une hydratation OneDrive | Même comportement que `JournalCache` ; issue 02-01 déjà ouverte (variante asynchrone) |
| 5 | Pas de taille maximale de manifeste ni de `prompt_file` | Le CLI lit les mêmes fichiers sans borne ; fichiers écrits par Arnaud ; `yaml` borne déjà les alias |
| 6 | `since` perdu au redémarrage du serveur | Documenté dans l'AC-2 ; le garder demanderait un fichier d'état pour un gain faible |
| 7 | Fenêtre entre la résolution par le serveur et la relecture par le CLI pendant une édition | Le CLI fait foi : 400 avec son message (03-01) ; fenêtre de quelques millisecondes |
| 8 | Configuration de dérive qui encode l'arborescence d'AgentPO | Acceptée par ADR-0013 ; proposition à AgentPO de la porter dans son manifeste |
| 9 | Sauvegarde d'éditeur par fichier temporaire : manifeste absent quelques millisecondes, erreur fugace et deux `rescan` | Conséquence acceptée par ADR-0013 ; l'état final est juste au balayage suivant |

## 5. Préparation audit et conformité

- **Preuves.** Chaque cas de relecture a son test déterministe : stat avant lecture, règle des 2 s par `now` injecté, mtime seul par `utimesSync`, EBUSY par stat injecté, fichier absent puis créé, jonction réelle créée par le test. Le `rescan` se prouve par horloge simulée, donc à chaque passe et sans dépendre de la charge, point faible relevé en 02-02 et 02-03. La preuve sur le serveur de la tâche est ordonnée et se défait.
- **Échecs silencieux.** Le risque principal de ce plan était un dashboard en retard sur le disque sans que rien ne le dise. Après l'audit, une modification n'est perdue dans aucun des cas identifiés, une lecture ratée devient une erreur affichée, une dérive incertaine le dit, un parcours tronqué le dit, un journal hérité périmé le dit.
- **Reconstruction après incident.** `registryErrors` porte fichier, ligne, champ, message et `since` ; `/api/health` les expose sans les mêler aux pannes du serveur. Ce qui manque : aucune trace des rechargements passés (le serveur ne journalise pas « registre rechargé à telle heure, empreinte X »). Pour un outil mono-utilisateur dont le manifeste est sous git, je l'accepte.
- **Responsabilité des écritures.** Le plan n'ajoute aucun écrivain : le serveur lit manifestes, consignes et dossiers, n'écrit dans aucun (ajouté aux limites). ADR-0010 reste intacte.
- **Ce qui échouerait encore à un audit réel.** La règle des 2 s repose sur l'horloge murale du PC et sur un mtime fixé par l'écrivain : une synchronisation OneDrive qui pose un mtime ancien et la même taille sur un fichier au contenu différent reste théoriquement invisible jusqu'à la modification suivante, `ino` et la taille ne la rattrapant pas toujours. Le seul remède complet serait un hash du contenu à chaque requête, contraire au coût visé par ADR-0013. Je l'accepte pour des manifestes édités à la main sur un poste.

## 6. Barre de release finale

- **Avant de livrer :** 03-03 unifié. AC-1 à AC-4 vertes, ajouts compris. `rescan` prouvé par horloge simulée. Jonction de test prouvée non suivie et retirée. Deux passes de `npm test`, dont une sous charge. Grep : `options.registry?.` absent d'`app.ts`, aucune nouvelle copie d'`isInside`. Sur le registre de production : `undeclared` vide, `driftIncomplete` faux, `agenticos list` à 0. Tâche serveur redémarrée, preuve du manifeste temporaire faite puis défaite.
- **Risques restants :** les différés ci-dessus et le cas résiduel du mtime ancien posé par une synchronisation. Le plus probable en pratique est le n° 3 : un manifeste seulement en ligne quand le PC est hors réseau ; il se voit, il ne trompe pas.
- **Signature :** oui, avec les upgrades appliqués.

---

**Résumé :** 10 must-have et 13 fortement recommandés appliqués ; 9 points différés.
**Statut du plan :** mis à jour et prêt pour APPLY (après l'unification de 03-03)

---
*Audit réalisé par le workflow PAUL Enterprise Audit*
*Version du gabarit d'audit : 1.0*
