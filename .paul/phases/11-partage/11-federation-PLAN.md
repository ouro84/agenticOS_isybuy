# #11 — Fédération générale des manifestes fournisseurs : plan

> **Pour les agents :** sous-skill requise : superpowers:subagent-driven-development (recommandé) ou superpowers:executing-plans, tâche par tâche. Étapes en cases à cocher (`- [ ]`).

**But :** chaque poste déclare ses fournisseurs dans sa configuration et l'OS découvre les autres sous le dossier parent du code. Un fournisseur découvert ne charge qu'après l'accord d'Arnaud. Le `actions.yaml` du code ne cite plus aucun dossier de fournisseur externe.

**Architecture :** `loadRegistry` reçoit une entrée de fédération facultative (`LoadOptions.federation`). Une fonction de poste, `posteFederation()`, la construit depuis la configuration (`providers`, `providerRoots`) et `state/fournisseurs.json`. Toutes les lectures du registre du poste passent par `loadPosteRegistry(rootFile)`, donc le serveur, `agenticos run`, le worker, les déclencheurs et le rapatriement voient le même ensemble (D398). L'accord s'écrit par `agenticos fournisseur accepter|refuser`, sur le modèle exact d'`agenticos autonomie` (ADR-0047) : module de fichier défensif, commande pure, verrou, launcher, route, SSE.

**Stack :** Node 24 + TypeScript (types retirés nativement), Hono, React + Radix, `node --test`.

**Spec :** `.paul/phases/11-partage/11-grilling.md` (D387 à D399). ADR-0001, ADR-0013, ADR-0015, ADR-0026, ADR-0047, ADR-0060.

**Branche :** `feat/11-federation`, worktree `C:\dev\agenticos-11` tiré d'`origin/main` (hors OneDrive).

## Contraintes globales

- Clés de configuration : `providers` (liste de chemins absolus de manifestes, défaut `[]`) et `providerRoots` (liste de chemins absolus de dossiers, défaut `[path.dirname(AGENTICOS_ROOT)]`).
- Découverte : `<racine>/<enfant>/.agenticos/actions.yaml`, un seul niveau ; au plus `MAX_DISCOVERED_DIRS = 200` enfants lus par racine ; noms d'enfants triés par `localeCompare` sans tenir compte de la casse.
- Fichier d'accords : `state/fournisseurs.json`, `schemaVersion: 1`, 64 Ko au plus, seul écrivain `agenticos fournisseur`. Le serveur n'y écrit jamais.
- Préfixe de refus partagé par le CLI et le launcher : `Fournisseur impossible : `.
- Ordre de chargement (D396) : manifeste racine et ses includes, puis `providers` dans l'ordre de la config, puis les découverts acceptés dans l'ordre des dossiers. Id d'action en double : la première déclaration gagne, la suivante est une erreur (inchangé).
- La fédération ne s'applique qu'au registre du poste : `loadPosteRegistry(rootFile)` ne fédère que si `path.resolve(rootFile)` égale `path.resolve(currentConfig().values.registry)`. Un `--registry` de fixture reste un registre isolé, ce qui protège les tests existants.
- Un dossier passé à `claude`, au launcher ou au CLI vient du registre ou de la découverte, jamais du corps d'une requête (ADR-0015).
- Rien en dur (ADR-0026) : aucun nom de fournisseur ni chemin dans le code.
- Textes visibles en français ; identifiants en anglais.

## Points d'attention de la revue

1. **Ordre de livraison en production.** Si le nouveau code part avant que `providers` soit dans `config.yaml`, AgentPO et AgentQA deviennent « à accepter » et toutes les routines finissent en action inconnue. Il faut écrire la config d'abord, puis tirer le code. La procédure du lot 8 l'impose, et le test `posteFederation charge les explicites sans accord` le fixe.
2. **Même dossier découvert et explicite.** `../AgentPO/.agenticos/actions.yaml` est à la fois dans `providers` et sous `providerRoots`. C'est le même fournisseur, sans avertissement ni doublon d'id. Test `chemin explicite redécouvert : ignoré en silence` (lot 3).
3. **Manifeste découvert illisible** (YAML cassé, pas un objet). Il est montré en attente avec son erreur, sans lister d'actions, et n'empêche ni le reste ni l'accord des autres. Test `découvert invalide : en attente avec erreur` (lot 3).
4. **Fichier d'accords corrompu ou trop gros.** Échec fermé : aucun découvert ne charge, une erreur de santé `fournisseurs` s'affiche, les explicites chargent, et le CLI refuse d'écraser le fichier (code 2). Tests aux lots 2 et 4.
5. **Accord périmé.** Un dossier accepté qui change de nom de fournisseur (`provider:` modifié) ou disparaît : l'accord ne vaut plus (D390), il repasse en attente, et la tâche planifiée qui visait ses actions est signalée (D397). Tests aux lots 3 et 7.

---

### Task 1 (lot 1) : clés de configuration

**Fichiers :**
- Modifier : `src/config.ts` (interface `UserConfig`, `CONFIG_KEYS`, `defaultConfig`, `CHECKS`)
- Modifier : `config.example.yaml` (deux blocs après `registry`)
- Test : `test/config.test.ts`

**Interfaces :**
- Produit : `UserConfig.providers: string[]`, `UserConfig.providerRoots: string[]`.

- [ ] **Étape 1 : tests en échec** dans `test/config.test.ts` :
  - `providers et providerRoots par défaut` : `defaultConfig(root).providers` vaut `[]` et `.providerRoots` vaut `[path.dirname(root)]` ;
  - `providers accepte des chemins absolus de .yaml` : `['C:\\x\\.agenticos\\actions.yaml']` est accepté et résolu ;
  - `providers refuse un chemin relatif ou hors .yaml` : avertissement `config:providers`, valeur par défaut ;
  - `providerRoots refuse une racine de volume` : `['C:\\']` donne un avertissement `config:providerRoots` ;
  - `listes dédoublonnées et bornées` : au plus 32 entrées, doublons retirés.
- [ ] **Étape 2 :** `node --test test/config.test.ts`. Attendu : ÉCHEC sur les nouveaux cas.
- [ ] **Étape 3 :** déclarer les deux clés. Les validateurs combinent le motif de liste de `taskFolders` et celui des chemins de `runsDir`. `providers` exige en plus `yamlFile` comme `registry`. `MAX_PROVIDER_PATHS = 32`.
- [ ] **Étape 4 :** les tests passent.
- [ ] **Étape 5 :** ajouter les blocs de `config.example.yaml` au style du fichier (défaut, exemple commenté, rôle de l'accord). Puis commit `feat(#11): clés providers et providerRoots de la configuration`.

### Task 2 (lot 2) : fichier d'accords

**Fichiers :**
- Créer : `src/federation/consent-file.ts`
- Test : `test/federation-consent-file.test.ts`

**Interfaces :**
- Produit :
  - `CONSENT_FILE = 'fournisseurs.json'` ; `consentPath(): string` (`path.join(stateDir(), CONSENT_FILE)`).
  - `type ProviderDecision = { name: string; dir: string; decision: 'accepte' | 'refuse'; at: string }`.
  - `type ConsentFile = { schemaVersion: 1; providers: ProviderDecision[] }`.
  - `type ConsentRead = { state: 'absent' | 'ok' | 'invalid'; file: ConsentFile; warnings: string[]; error?: string }`.
  - `parseConsent(raw: string): ConsentRead`, `readConsent(file = consentPath()): ConsentRead`, `writeConsent(file: ConsentFile, target = consentPath()): void`.
  - `decisionFor(read: ConsentRead, name: string, dir: string): 'accepte' | 'refuse' | undefined` (comparaison de `dir` après `path.resolve`, insensible à la casse sous Windows).

- [ ] **Étape 1 : tests en échec**, sur le modèle de `test/autonomy-file.test.ts` :
  - fichier absent → `state: 'absent'`, liste vide ;
  - BOM accepté ;
  - plus de 64 Ko → `invalid` ;
  - `schemaVersion` différent de 1, racine non objet ou `providers` non tableau → `invalid` ;
  - entrée à `dir` relatif, à `decision` inconnue ou à `at` non ISO → ignorée avec un avertissement ;
  - clé `__proto__` sans effet ;
  - `decisionFor` donne `undefined` quand le nom diffère pour un même dossier (D390).
- [ ] **Étape 2 :** `node --test test/federation-consent-file.test.ts`. Attendu : ÉCHEC, module absent.
- [ ] **Étape 3 :** écrire le module en copiant `src/autonomy/file.ts` (`stripBom`, `isRecord`, `own`, `writeJsonAtomic`). Nom de fournisseur au motif `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`.
- [ ] **Étape 4 :** les tests passent. Commit `feat(#11): fichier d'accords des fournisseurs`.

### Task 3 (lot 3) : découverte et chargement fédéré

**Fichiers :**
- Créer : `src/federation/discover.ts`, `src/federation/poste.ts`
- Modifier : `src/registry/load.ts` (`LoadOptions`, `loadRegistry`), `src/registry/schema.ts` (`Registry.providers`), `src/contract/` (type partagé `ProviderStatus`, ADR-0060)
- Test : `test/federation-discover.test.ts`, `test/registry-federation.test.ts`

**Interfaces :**
- Consomme : lot 1 (`providers`, `providerRoots`), lot 2 (`readConsent`, `decisionFor`).
- Produit :
  - `type ProviderStatus = { name: string; dir: string; manifest: string; source: 'explicite' | 'decouvert'; state: 'charge' | 'en-attente' | 'refuse' | 'ecarte' | 'absent' | 'invalide'; actions: { id: string; label: string; allowedTools: string[]; proposableTools: string[]; addDirs: string[] }[]; reason?: string }`, dans `src/contract/`.
  - `type FederationInput = { explicit: string[]; roots: string[]; consent: ConsentRead; consentFile: string }`.
  - `LoadOptions.federation?: FederationInput` ; `Registry.providers?: ProviderStatus[]`.
  - `discoverManifests(roots: string[], fs?: DiscoverFs): { manifest: string; dir: string }[]` (`dir` = enfant qui porte `.agenticos`).
  - `posteFederation(): FederationInput` et `loadPosteRegistry(rootFile: string, options?: LoadOptions): Registry` dans `poste.ts`.

- [ ] **Étape 1 : tests en échec de `discoverManifests`** :
  - un seul niveau : `<r>/a/.agenticos/actions.yaml` est trouvé, `<r>/a/b/.agenticos/actions.yaml` ne l'est pas ;
  - ordre des dossiers sans tenir compte de la casse ;
  - racine absente : liste vide, sans exception ;
  - lien symbolique ou jonction en enfant : ignoré ;
  - borne de 200 enfants.
- [ ] **Étape 2 : tests en échec de `loadRegistry` avec `federation`**, en manifestes écrits dans un `mkdtemp` :
  - `explicite chargé sans accord` ;
  - `découvert sans décision : en attente, aucune action chargée`, et ses actions, outils et `add_dirs` sont listés dans `providers` ;
  - `découvert accepté : chargé après les explicites` (ordre des ids) ;
  - `découvert refusé : état refuse, rien chargé` ;
  - `chemin explicite redécouvert : ignoré en silence` ;
  - `même nom depuis un autre dossier : écarté`, l'explicite gagne et l'état `ecarte` porte la raison ;
  - entre deux découverts du même nom, le premier dossier gagne ;
  - `accord périmé si le nom change` → `en-attente` ;
  - `explicite introuvable : erreur, le reste charge`, avec `rootBroken` faux ;
  - `découvert invalide : en attente avec erreur` ;
  - `fichier d'accords invalide : aucun découvert chargé`, avec une erreur `fournisseurs` dans `errors` ;
  - id en double entre explicite et découvert accepté : la première déclaration gagne ;
  - le fichier d'accords absent est surveillé : `registry.files` le contient ;
  - sans `federation`, le résultat est identique à aujourd'hui (fixture `valid/`).
- [ ] **Étape 3 :** `node --test test/federation-discover.test.ts test/registry-federation.test.ts`. Attendu : ÉCHEC.
- [ ] **Étape 4 :** implémenter.
  - Dans `loadRegistry`, après `loadManifest(root)` :
    1. Signer le fichier d'accords par `watch(ctx, consentFile)`.
    2. Charger chaque explicite par `loadManifest(file, [], ctx, { file: '<config>', line: 0 })`.
    3. Pour chaque découvert, lire le nom par une passe dans un contexte jetable. Ce contexte rend aussi le résumé des actions, sans fusionner. Puis décider l'état.
    4. Charger les acceptés par `loadManifest`.
  - Signer les chemins `<racine>/<enfant>/.agenticos/actions.yaml` absents, pour qu'un manifeste nouveau déclenche une relecture.
  - Le nom vient de la clé `provider:` ou du dossier, comme aujourd'hui (D394).
- [ ] **Étape 5 : `loadPosteRegistry`.** Écrire le test `posteFederation charge les explicites sans accord` : config de test par `AGENTICOS_CONFIG`, puis `resetConfigCache()`, `AGENTICOS_STATE_DIR` temporaire. Puis implémenter selon la contrainte globale de fédération.
- [ ] **Étape 6 :** remplacer `loadRegistry` par `loadPosteRegistry` aux appels du poste. Ce sont `src/cli.ts` (`defaultRegistry` et ses usages, plus `--registry`), `src/runs/auto.ts:290`, `src/runs/declenche.ts:92`, `src/cloud/retrieve.ts:250` et le chargeur par défaut de `LiveRegistry` (`src/registry/live.ts:67`). Les racines de `providerRoots` vont dans `this.dirs` (motif `dirMtime`), pour qu'un dossier nouveau relise le registre.
- [ ] **Étape 7 :** `node --test test/registry*.test.ts test/federation-*.test.ts`. Attendu : SUCCÈS. Commit `feat(#11): découverte et chargement fédéré des fournisseurs`.

### Task 4 (lot 4) : CLI `agenticos fournisseur`

**Fichiers :**
- Créer : `src/federation/command.ts`
- Modifier : `src/cli.ts` (`USAGE`, `case 'fournisseur'`, `commandFournisseur`)
- Test : `test/federation-command.test.ts`, `test/federation-cli-process.test.ts`

**Interfaces :**
- Consomme : lots 2 et 3.
- Produit :
  - `FEDERATION_PREFIX = 'Fournisseur impossible : '` ;
  - `applyProviderDecision(current: ConsentRead, target: ProviderStatus, decision: 'accepte' | 'refuse', now: Date): { ok: true; file: ConsentFile; message: string; changed: boolean } | { ok: false; reason: string }` ;
  - `runProviderDecision(dir: string, decision, io?): Promise<0 | 1 | 2>`.
  - Usage : `agenticos fournisseur accepter|refuser --dossier <chemin absolu> [--registry <fichier>]`.

- [ ] **Étape 1 : tests en échec** (pur) :
  - `accepter un découvert en attente` écrit `{name, dir, decision: 'accepte', at}` ;
  - `refuser puis accepter` remplace la décision ;
  - même décision → `changed: false`, code 0 ;
  - `dossier non découvert` : refus avec préfixe, code 2 ; c'est le cas d'un dossier hors `providerRoots`, d'un fournisseur explicite ou d'un dossier inexistant ;
  - `fichier invalide jamais écrasé` : code 2 ;
  - `fournisseur écarté par l'explicite` : refus, code 2.
- [ ] **Étape 2 : test de processus en échec** (`node src/cli.ts fournisseur accepter --dossier …` avec `AGENTICOS_CONFIG`, `AGENTICOS_STATE_DIR`, `AGENTICOS_LOCK_DIR`) : code 0 et fichier écrit. Un refus n'écrit rien sur stdout, et une seule ligne préfixée sur stderr.
- [ ] **Étape 3 :** `node --test test/federation-command.test.ts test/federation-cli-process.test.ts`. Attendu : ÉCHEC.
- [ ] **Étape 4 :** implémenter.
  - Copier `commandAutonomie` : `parseArgs` strict et `withQueueLock`.
  - Le dossier est retrouvé parmi `loadPosteRegistry(...).providers` par égalité après `path.resolve`. La décision enregistre le `dir` et le `name` issus de la découverte, jamais l'argument brut.
- [ ] **Étape 5 :** les tests passent. Commit `feat(#11): agenticos fournisseur accepter et refuser`.

### Task 5 (lot 5) : serveur

**Fichiers :**
- Modifier : `src/server/launcher.ts` (`ProviderLaunchRequest`, `CommandName`, `COMMANDS['provider']`, `PROVIDER_REFUSAL`), `src/server/app.ts` (`publicRegistry`, `POST /api/providers`, santé `fournisseurs`), `src/server/events.ts` (évènement `providers`)
- Test : `test/federation-server.test.ts`

**Interfaces :**
- Consomme : lot 3 (`Registry.providers`), lot 4 (CLI).
- Produit :
  - `GET /api/actions` rend `providers: ProviderStatus[]`, avec des chemins affichés relatifs au moyen de `displayPath`.
  - `POST /api/providers` prend le corps `{ "dir": string, "decision": "accepter" | "refuser" }` (1 Ko au plus, deux clés exactement). Réponses : 200 avec la vue relue, 404 pour un dossier absent de la découverte courante, 409 pour un refus du CLI.

- [ ] **Étape 1 : tests en échec** (serveur réel et `calls: LaunchRequest[]`, comme `test/autonomy-server.test.ts`) :
  - le launcher reçoit le `dir` de l'instantané, pas la chaîne du corps : un corps qui ne diffère que par la casse ou les barres donne la valeur de l'instantané ;
  - un dossier hors découverte donne 404 sans lancement ;
  - un corps avec une clé de plus donne 400 ;
  - un refus du CLI avec préfixe donne 409 et `cli-refused` ;
  - `/api/health` porte une erreur `fournisseurs` quand le fichier d'accords est invalide ;
  - la vue `/api/actions` contient `providers`.
- [ ] **Étape 2 :** `node --test test/federation-server.test.ts`. Attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter.
  - Copier `autonomyLaunch` et `COMMANDS.autonomy`. Les arguments sont `[cliPath, 'fournisseur', 'accepter'|'refuser', '--registry', registryFile, '--dossier', dir]`.
  - `PROVIDER_REFUSAL` est le même texte que `FEDERATION_PREFIX`. Un test compare les deux constantes.
  - Pour le SSE, une sonde `mtime:size` du fichier d'accords, câblée comme `autonomyFileProbe`.
- [ ] **Étape 4 :** les tests passent. Commit `feat(#11): route d'accord des fournisseurs`.

### Task 6 (lot 6) : interface

**Fichiers :**
- Créer : `web/src/components/ProvidersPending.tsx`, `web/src/providersApi.ts`
- Modifier : `web/src/api.ts` (`ActionsResponse.providers`), `web/src/components/ActionsView.tsx`, `web/src/registry.css`
- Test : `test/providers-web-api.test.ts` (garde de type et route, comme `autonomy-web-api`)

**Interfaces :**
- Consomme : lot 5.
- Produit : `ProvidersPending({ providers, onChanged })` ; `decideProvider(dir, decision, signal)`.

- [ ] **Étape 1 :** passer par `/impeccable:impeccable` pour l'encart, avant d'écrire le JSX. Faire valider une maquette par Arnaud.
- [ ] **Étape 2 : tests en échec** de `isProvidersList`, une garde stricte qui rejette un état inconnu et une action sans `id`, et de `decideProvider`, qui poste le bon corps.
- [ ] **Étape 3 :** implémenter l'encart « Fournisseurs à accepter », placé au-dessus de `RegistryErrors`.
  - Pour chaque fournisseur `en-attente` : nom, dossier, nombre d'actions, et la liste dépliable des actions avec leurs `allowedTools`, `proposableTools` et `add_dirs`.
  - « Accepter » passe par un `Dialog` Radix de confirmation qui rappelle les outils. « Refuser » se fait en un clic, réversible.
  - Une ligne discrète liste les fournisseurs `refuse` (avec un bouton « Accepter ») et les `ecarte` (avec la raison).
  - L'encart ne rend rien quand ces listes sont vides.
  - Copier `AutonomyBlock.tsx` pour `act`, `busy` et l'erreur.
- [ ] **Étape 4 :** vérifier dans le navigateur, sur un serveur de test avec un dossier découvert factice : accepter, puis voir ses actions apparaître ; refuser. Capturer à 1440 et 375 px. Commit `feat(#11): encart des fournisseurs à accepter`.

### Task 7 (lot 7) : santé des tâches planifiées

**Fichiers :**
- Modifier : `src/server/schedule.ts` (`unknownActionTasks(tasks, actions, systemRoot)`), `src/server/app.ts` (`/api/health`)
- Test : `test/schedule-unknown-action.test.ts`

- [ ] **Étape 1 : tests en échec** :
  - une tâche du dossier `scheduleFolder` qui vise par `commandTarget` (ou par son nom) une action absente du registre donne un avertissement `planificateur:action-inconnue:<tâche>` ;
  - une tâche sans cible lisible est ignorée ;
  - une tâche hors de `scheduleFolder` est ignorée ;
  - une action d'un fournisseur `en-attente` ajoute à la raison : « fournisseur <nom> à accepter ».
- [ ] **Étape 2 :** `node --test test/schedule-unknown-action.test.ts`. Attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter avec `commandTarget` et `tasksOfAction` (`src/schedule/command.ts`), puis brancher l'avertissement à côté de `options.schedule?.healthErrors()`.
- [ ] **Étape 4 :** les tests passent. Commit `feat(#11): santé des tâches qui visent une action absente`.

### Task 8 (lot 8) : registre du code, brief-matinal, documentation

**Fichiers :**
- Modifier : `actions.yaml` (retirer les includes `../AgentPO`, `../AgentQA` et `providers/brief-matinal` ; garder `providers/notion-sujets`)
- Supprimer : `providers/brief-matinal/` (son contenu part dans le dossier personnel d'Arnaud)
- Créer : `test/fixtures/registry/cloud-trigger/actions.yaml` (copie neutre : `trigger_id` et URL factices)
- Modifier : `test/registry.test.ts:905` (le bloc « manifeste brief-matinal » lit la fixture)
- Créer : `docs/adr/0062-federation-des-fournisseurs.md`, `docs/prd/06-26-federation-des-fournisseurs-m10.md` (R215 à R222)
- Modifier : `docs/prd/06-01-*.md` (R1), `docs/PRD.md` (sommaire), `docs/guide/14-declarer-une-action*` (déclarer, découvrir, accepter), `docs/guide-utilisateur.md` si une section est ajoutée, `docs/roadmap.md` (M10), `CLAUDE.md` (invariant : `state/fournisseurs.json`, seul écrivain `agenticos fournisseur`)

- [ ] **Étape 1 :** déplacer le test brief-matinal vers la fixture. `node --test test/registry.test.ts test/notion-sujets-provider.test.ts` doit passer avec le nouveau `actions.yaml` : aucune erreur dans le registre racine seul.
- [ ] **Étape 2 :** écrire l'ADR-0062 (contexte, décision D387 à D399, conséquences), la section PRD et le guide. Faire passer le texte du guide par `ecrire-comme-arnaud` s'il contient une réplique d'iZy.
- [ ] **Étape 3 :** écrire dans le bilan de session la procédure de bascule du poste d'Arnaud, dans cet ordre :
  1. Copier `providers/brief-matinal` vers `%USERPROFILE%\.agenticos\fournisseurs\brief-matinal`.
  2. Ajouter `providers:` à `config.yaml`, avec les manifestes d'AgentPO, d'AgentQA et du brief.
  3. Tirer le code en production, puis builder et redémarrer hors créneaux.
  4. Vérifier `/api/actions` : même liste d'ids qu'avant, `providers` sans `en-attente`, aucune erreur.
  5. Lancer `brief-etat`, qui doit finir `OK`.
- [ ] **Étape 4 :** commit `docs(#11): ADR-0062, PRD R215 à R222, guide et registre du code`.

## Dérive chez le fournisseur (D400)

- **Lot 3, en plus :**
  - Dans `loadManifest`, `drift` est accepté quand le manifeste est un fournisseur fédéré chargé (explicite ou découvert accepté). Ses `dir` se résolvent par rapport à ce manifeste.
  - Un manifeste venu d'un `include:` garde l'avertissement actuel.
  - Tests : `drift d'un explicite pris en compte`, `drift d'un découvert en attente ignoré`, `drift d'un include toujours ignoré`.
- **Lot 8, en plus :**
  - Retirer `drift` du `actions.yaml` du code.
  - Dans une PR AgentPO (worktree `C:\dev\agentpo-11`, tiré d'`origin/master`), ajouter `drift: [{ dir: ../scripts/consignes, glob: "**/*.md", ignore: ["_*.md"] }]` à `AgentPO/.agenticos/actions.yaml`. Fusionner cette PR avant la bascule du poste.
  - La procédure de bascule vérifie que la liste `undeclared` de `/api/actions` est la même qu'avant.

## Fin

1. Revue opus du diff, plus une revue de sécurité : accord, ligne de commande du launcher, chemins découverts.
2. Corriger les constats.
3. `npm run ci`, lancé seul avec la veille bloquée.
4. Push et PR.
5. Bascule du poste selon l'ordre du lot 8.
6. Preuve réelle : un dossier factice `<parent>/essai-fournisseur/.agenticos/actions.yaml` apparaît « à accepter » ; une fois accepté, son action se lance ; une fois refusé, il se tait. Aucune routine planifiée n'est perdue pendant la bascule.
