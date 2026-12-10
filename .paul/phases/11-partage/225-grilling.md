# Grilling du 10 décembre 2026 — avis de mise à jour dans iZy OS (#225)

Trois rounds de questions interactives, réponses d'Arnaud. Numéros pris : D530 à D539, R284 à R286, ADR-0069 (vérifiés libres sur `main` à `fe3e506` et dans les branches et worktrees en cours). Prolonge D430 (`49-50-grilling.md`), D505 à D511 (`50-grilling.md`) et ADR-0068.

## Faits relevés avant les questions

Vérifiés dans le code le 10 décembre 2026 (`main` à `fe3e506`).

- **Ce qui existe.** `izy-os mise-a-jour verifier` (#50) calcule tout l'avis, en lecture seule : `readRepo` (`src/station/update-git.ts`) fait le fetch sans invite et avec un délai de 60 s, puis rend HEAD, l'amont, le retard, l'avance, les modifications locales et les deux `CHANGELOG.md`. `newEntries` (`src/station/changelog.ts`) rend les entrées nouvelles, texte nettoyé et borné. La mise à jour en cours se lit dans `izy-os-mise-a-jour.json`, dans le dossier git du clone (`readPending`).
- **Le commit servi.** Le serveur lit HEAD à son démarrage (`headCommit`, sans git) et le rend dans `/api/health` (`commit`). ADR-0068 annonce que l'avis le comparera à la branche distante.
- **Ce qui manque.** Le serveur ne lance aucun fetch ni ne lit aucun CHANGELOG. Aucun écran ne parle de version.
- **Modèle de sonde.** Les sondes du serveur (login, Planificateur, to-do) gardent leur dernier résultat en mémoire, une seule lecture en vol, jamais attendue par une requête. Elles sont coupées dans les tests (`loginProbeDisabled`).
- **Où l'afficher.** La barre haute (`web/src/components/Header.tsx`) porte déjà des pastilles chiffrées sur l'onglet Runs et la zone d'outils (iZy, « Commandes »). Elle est visible sur tous les écrans.
- **La phrase à coller** existe dans le README (« Reprendre ou mettre à jour ») : `Lis %USERPROFILE%\izy\izy-os\INSTALL.md en entier, puis suis-le pas à pas.`

## Décisions

### Round 1

- **D530** — **Une lecture par jour.** Le serveur lit l'avis (fetch compris) à son démarrage, puis une fois toutes les 24 h, en arrière-plan. Une seule lecture est en vol à la fois, et aucune requête ne l'attend. La clé `updateCheckHours` de `config.yaml` règle l'intervalle (24 par défaut, 0 coupe l'avis). L'avis est coupé dans les tests.
- **D531** — **Un résumé, les migrations en avant.** Le panneau montre, pour chaque dépôt à mettre à jour, le nombre de commits à tirer et les commits courts (installé, distant). Pour chaque entrée nouvelle du CHANGELOG, il donne le titre et la phrase d'en-tête. Les rubriques « Migration » sont mises en avant, en entier. Suit la phrase à coller, avec un bouton Copier.
- **D532** — **iZy OS et ses fournisseurs.** Comme `verifier` (D511) : iZy OS et chaque fournisseur chargé qui est un clone git. Un seul avis, puisqu'une seule procédure met tout à jour.
- **D533** — **La phrase, pas un bouton.** L'avis donne seulement la phrase de la porte « mise à jour », avec le chemin réel de la racine : `Lis <racine>\INSTALL.md en entier, puis suis-le pas à pas.` La racine est écrite `%USERPROFILE%\…` quand elle est sous le profil. Le serveur ne lance jamais `appliquer` ni `redemarrer` : il s'arrêterait lui-même, et les migrations et les procédures des fournisseurs demandent une session et des accords.

### Round 2

- **D534** — **Une pastille dans la barre haute.** Elle est visible sur tous les écrans et ouvre un panneau.
- **D535** — **Hors ligne : silence et date.** Un fetch en échec ne donne aucune alerte. L'avis se calcule alors sur ce que le dernier fetch réussi a rapporté : un avis déjà vu reste affiché. Le panneau dit la date de la dernière vérification réussie, et la raison du dernier échec en une ligne.
- **D536** — **« Vérifier maintenant ».** Le panneau et la palette de commandes (Ctrl K) offrent une vérification immédiate. Une seule lecture à la fois, au plus une par minute.
- **D537** — **Cas limites.** Une mise à jour disponible avec des modifications locales allume la pastille, et le panneau dit que la procédure s'arrêtera pour demander quoi en faire. Une mise à jour tirée mais pas encore servie (mise à jour en cours, ou commit servi différent de HEAD) allume aussi la pastille, en « redémarrage en attente », avec la même phrase. Une branche en avance sur l'amont (worktree de développement), une branche sans amont, un dossier qui n'est pas un clone ou un dépôt illisible n'allument rien. Le panneau, ouvert depuis la palette, en donne le détail.

### Round 3

- **D538** — **Pastille discrète, jamais masquée.** Elle reste tant que la mise à jour n'est pas faite, sobre (icône et mot court, sans animation). Elle ne prend l'accent d'alerte que lorsqu'une rubrique « Migration » est annoncée.
- **D539** — **Pas de toast.** La pastille suffit : une mise à jour n'est jamais urgente, elle se fait quand l'utilisateur le choisit.

## Exigences

- **R284** — Avis de mise à jour, lu par le serveur une fois par jour (D530, D532, D535, D537).
- **R285** — Pastille et panneau de la barre haute (D531, D534, D536, D538, D539).
- **R286** — Phrase de la porte « mise à jour », jamais de mise à jour lancée par le serveur (D533).

## Précisions de conception (choix courants, sans question)

- **Réutiliser #50.** Le serveur appelle `readRepo` et `newEntries`, comme `verifier`. Il ne relit ni la fenêtre ni le Planificateur : l'avis ne juge pas quand mettre à jour, la procédure le fait.
- **État relisible.** Le serveur ne garde en mémoire que la dernière lecture, toujours recalculable : les refs distantes et `FETCH_HEAD` sont dans `.git`. Au démarrage, la date de la dernière vérification réussie est la date de `FETCH_HEAD`. Le serveur n'écrit rien d'autre que ce qu'écrit `git fetch` dans `.git`. Aucune écriture dans `sujets/`, `state/` ni `config.yaml`.
- **Jamais bloquant.** Le fetch garde le délai de 60 s, sans invite. `git status` garde `--no-optional-locks` : il n'écrit pas l'index. La lecture part 30 s après le démarrage, pour ne pas ralentir le premier affichage. Le minuteur est `unref` et s'arrête avec le serveur.
- **API.** `GET /api/mise-a-jour` lit la dernière lecture, sans rien lancer. `POST /api/mise-a-jour/verifier` (garde X-Izy-Os) lance une lecture ou rejoint celle en vol ; dans la minute qui suit la précédente, elle rend 429 avec la lecture courante. Le chemin de la racine n'apparaît que dans la phrase. `/api/health` ne change pas.
- **Texte relu.** Titres, phrases d'en-tête et migrations viennent des CHANGELOG distants : ce sont des données (ADR-0015). Elles sont déjà nettoyées et bornées par `parseChangelog`. Le dashboard les rend comme du texte ou par le rendu Markdown sûr des comptes rendus, jamais en HTML brut.
- **Front.** Il lit `/api/mise-a-jour` au chargement, puis toutes les 10 minutes, et après « Vérifier maintenant ».
