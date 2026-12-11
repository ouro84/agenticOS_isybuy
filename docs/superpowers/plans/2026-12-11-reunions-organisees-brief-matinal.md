# Préparer les réunions que j'organise (brief-matinal) — plan d'implémentation

> **Pour les agents d'exécution :** SOUS-SKILL REQUISE : utiliser `superpowers:subagent-driven-development` (recommandé) ou `superpowers:executing-plans` pour exécuter ce plan tâche par tâche. Les étapes utilisent des cases `- [ ]`.

**Objectif :** une réunion qu'Arnaud organise avec au moins une autre personne, hors rituels PO, reçoit sans que personne lance rien une note de préparation (le CR du run, dans « Brouillons ») et un support `.pptx`, au moins 48 h ouvrées avant quand elle est déjà à l'agenda.

**Architecture :** tout vit dans le fournisseur personnel `brief-matinal` (`C:\Users\Arnaud\.izy-os\fournisseurs\brief-matinal\`, hors dépôt iZy OS, ADR-0001). Une sonde Haiku `sonde-reunions` (un seul outil, la recherche d'agenda) rend un bloc `evenements` ; sa table `declenche` lance l'action `preparer-reunion` (Sonnet, `fournit: brouillon`, `echeance: date`, aucun `proposable_tools`). La seule commande de l'action est un script Python propre au fournisseur, `support_reunion.py`, qui fabrique le `.pptx` sur le gabarit du release pick. Aucun code d'iZy OS ne change : tout passe par `declenche` (ADR-0052), `echeance` (ADR-0054), les valeurs de poste (ADR-0065).

**Stack :** manifeste YAML iZy OS, consignes Markdown, Python 3.12 (`python-pptx` 1.0.2, `pyyaml`, `unittest`), `git` local.

**Spec :** décisions numérotées 1 à 22 du commentaire de cadrage de l'issue [ouro84/izy-os#248](https://github.com/ouro84/izy-os/issues/248#issuecomment-7620377245) (grilling du 11 décembre 2026). ADR-0052, ADR-0054, ADR-0015 (rien de non fiable dans une ligne de commande). Les numéros « D1 » à « D22 » ci-dessous renvoient à ces décisions.

Dans ce plan, `<F>` est `C:/Users/Arnaud/.izy-os/fournisseurs/brief-matinal` (barres obliques, comme dans les règles d'outils) et `<D>` le dépôt iZy OS `C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Projets\AgenticOS`. Python : `C:/Users/Arnaud/AppData/Local/Programs/Python/Python312/python.exe` (`<py>`).

## Contraintes globales

- Aucune écriture externe : ni `proposable_tools`, ni outil d'envoi, ni `WebFetch`/`WebSearch`, ni `Agent`/`Task` sur aucune des deux actions (D1, D9).
- Sonde : Haiku, `mcp: claudeai`, `allowedTools` égal au seul `mcp__claude_ai_Microsoft_365__outlook_calendar_search` (D1, D22).
- Préparation : Sonnet, `fournit: brouillon`, `echeance: date`, `timeout: 30m`, ni `declenche` ni `proposable_tools` (D9, D22).
- Clé d'événement : `type` = `reunion`, `ref` = `AAAA-MM-JJ_HHMM` en heure de Paris, `cible` = `AAAA-MM-JJ` ; jamais l'identifiant Outlook (D7).
- Fenêtre : aujourd'hui (réunions pas commencées) et les deux prochains jours ouvrés ; au plus 20 événements par tour (D6, D8).
- Commande unique de la préparation : `Bash("<py>" "<F>/scripts/support_reunion.py" --contenu "<F>/tmp/contenu.json")`, sans aucun `*` ; écriture permise seulement sur `<F>/tmp/contenu.json` (D16).
- Valeurs de poste sous `poste.brief-matinal` : `gabarit` (fichier), `sorties` (dossier), `vault` (dossier, facultative) ; le script lit `gabarit` et `sorties` dans `config.yaml` (`IZY_OS_CONFIG` ou `%USERPROFILE%\.izy-os\config.yaml`), jamais de chemin écrit en dur (D15, D17, D18).
- Mots exclus par la sonde : sprint, planning, planification, review, revue, QA, release, daily, refinement, rétro, Sync PO, Off, CAB, comité ; plus déjeuner, lunch, café, pause, afterwork, perso, médecin, RDV privé, entretien, 1:1, one-to-one, point RH, bilan annuel (D3, D4).
- Docs et messages de commit en français. Dans le dépôt iZy OS : un bilan sous `docs/sessions/` seulement, ni guide, ni CHANGELOG, ni ADR (D21).

## Revue : points que les tâches ne couvrent pas d'elles-mêmes

1. Deux réunions organisées à la même heure : la préparation prend la première, ne produit pas deux supports du même nom (test de nommage, tâche 2 ; clause de consigne, tâche 4).
2. Titre très long, accentué ou avec des caractères spéciaux (`/`, `:`, emoji) : le nom du fichier et les diapositives restent valides (tâche 2).
3. Invitation au corps vide : la note le dit et n'invente rien (clause de consigne testée, tâche 4).
4. Un seul invité qui est une ressource, ou aucun autre invité : réunion non retenue (clause de consigne testée, tâche 3 ; preuve réelle, tâche 6).
5. Réunion tard le soir ou à cheval sur minuit UTC : `ref` en heure de Paris (clause de consigne testée, tâche 3 ; preuve réelle, tâche 6).
6. Contenu JSON hostile (chemin `..`, 500 diapositives, caractères de contrôle, texte de 100 Ko) : le script refuse sans rien écrire (tâche 2).

---

## Structure des fichiers

Dans `<F>` (nouveaux sauf mention) :

- `actions.yaml` (modifié) : bloc `poste:`, actions `sonde-reunions` et `preparer-reunion`, à côté de `brief-matinal` et `brief-etat`.
- `consignes/sonde-reunions.md` : consigne de la sonde (fenêtre, sélection, exclusions, bloc `evenements`).
- `consignes/preparer-reunion.md` : consigne de la préparation (retrouver la réunion, sources, note, contenu JSON, commande).
- `scripts/support_reunion.py` : fabrique le `.pptx` depuis un JSON de contenu et le gabarit.
- `scripts/poste_reunion.py` : lit `poste.brief-matinal.<nom>` dans `config.yaml` (petite, séparée pour être testée seule).
- `tests/test_support_reunion.py`, `tests/test_poste_reunion.py`, `tests/test_manifeste.py`, `tests/test_consignes.py` : suite `unittest`.
- `tmp/.gitkeep` : dossier du JSON de contenu, contenu ignoré.
- `.gitignore`, `README.md`.

Dans `<D>` : `docs/sessions/2026-12-11-reunions-organisees-brief-matinal.md` (tâche 7). Rien d'autre.

---

### Tâche 1 : dépôt du fournisseur et vérifications d'environnement

**Fichiers :**
- Créer : `<F>/.gitignore`, `<F>/README.md`, `<F>/tmp/.gitkeep`, `<F>/scripts/`, `<F>/tests/`
- Aucune modification d'`actions.yaml` ici.

**Interfaces :**
- Produit : un dépôt git local dans `<F>` ; la commande de tests `<py> -m unittest discover -s tests -v` lancée depuis `<F>`.

- [ ] **Étape 1 : prouver les trois hypothèses d'environnement qui commandent le plan.** Lire `<D>\docs\guide\14-declarer-une-action\00-declarer-une-action.md` (lignes 45 à 51) et `src/registry/station-values.ts`, puis noter dans le README du fournisseur, section « Hypothèses vérifiées », trois lignes : (a) `cwd` est relatif au manifeste (sans `cwd`, le dossier du manifeste) ; (b) `outputs` est un glob sous le `cwd` : un fichier écrit hors du `cwd` (le dossier `sorties` OneDrive) **ne peut pas** y figurer ; (c) `{{poste.fournisseur}}` vaut le dossier du manifeste, ici `<F>`. Conséquence retenue pour la décision D17 : le `.pptx` ne passe pas par `outputs` ; la note du CR cite son chemin complet sur une ligne `Support : <chemin>`. À signaler à Arnaud au rendu (écart avec D17, « lié dans le CR »).
- [ ] **Étape 2 : vérifier les outils.**
  Run : `<py> -c "import pptx, yaml; print(pptx.__version__, yaml.__version__)"`
  Expected : `1.0.2` suivi d'une version de pyyaml. Si `yaml` manque, arrêter et le dire : le script en dépend (comme `scripts/poste.py` d'AgentPO).
- [ ] **Étape 3 : créer le dépôt.** `git init` dans `<F>` ; `.gitignore` : `tmp/*`, `!tmp/.gitkeep`, `__pycache__/`, `*.pyc` ; `README.md` : ce que fait le fournisseur (brief + réunions organisées), les trois valeurs de poste, la commande de tests, le lien vers l'issue #248.
- [ ] **Étape 4 : état de base du registre.**
  Run (depuis `<D>`) : `node src/cli.ts actions`
  Expected : la liste des actions chargées et aucune erreur de registre ; noter si `brief-matinal` et `brief-etat` y figurent.
- [ ] **Étape 5 : commit.** `git add -A` puis `git commit -m "chore: dépôt local du fournisseur brief-matinal (#248)"` dans `<F>`.

---

### Tâche 2 : script `support_reunion.py` et lecture des valeurs de poste

**Fichiers :**
- Créer : `<F>/scripts/poste_reunion.py`, `<F>/scripts/support_reunion.py`
- Test : `<F>/tests/test_poste_reunion.py`, `<F>/tests/test_support_reunion.py`

**Interfaces :**
- Produit, `poste_reunion.py` : `valeur(nom: str, config: Path | None = None) -> str` — chemin en barres obliques de `poste.brief-matinal.<nom>` ; lève `PosteErreur(Exception)` si la clé est absente, si le chemin n'existe pas, ou s'il contient un caractère de `"*?<>|{}[](),` ou de contrôle. Fichier lu : l'argument, sinon `IZY_OS_CONFIG`, sinon `%USERPROFILE%\.izy-os\config.yaml`.
- Produit, `support_reunion.py` :
  - `valider(contenu: dict) -> dict` — renvoie le contenu normalisé ou lève `ValueError` ; schéma ci-dessous.
  - `nom_fichier(contenu: dict) -> str` — `<quand>_<slug>.pptx`, slug de l'intitulé en minuscules sans accents, `[a-z0-9-]`, 40 caractères au plus, `reunion` si vide.
  - `construire(contenu: dict, gabarit: Path, dossier_sortie: Path) -> Path` — écrit le `.pptx` sous `dossier_sortie`, jamais dans le gabarit.
  - `main(argv: list[str] | None = None) -> int` — option unique `--contenu <fichier>` ; sortie standard : JSON `{"sortie": <chemin>, "quand": <quand>, "diapos": <n>}` ; code 0, ou 2 avec `support_reunion : <raison>` sur la sortie d'erreur. Option inconnue : refus.
- Schéma du contenu (JSON, tout le reste est refusé) :
  `{"quand": "AAAA-MM-JJ_HHMM", "intitule": str(1..120), "duree_min": int(1..480), "organisateur": str(0..80), "objet": [str(1..300)] (1..6), "participants": [{"nom": str(1..80), "role": str(0..120)}] (1..12), "deroule": [{"minute": int(0..479), "titre": str(1..100), "duree_min": int(1..120), "notes": str(0..200)}] (1..10), "questions": [str(1..200)] (0..8), "decisions": [str(1..200)] (0..8), "sources": [str(1..160)] (0..12)}`.
  Constantes : `MAX_DIAPOS = 8` ; le texte total du JSON tient en 40 000 caractères ; un caractère de contrôle (hors `\n`) dans une chaîne est refusé.
- Diapositives, dans l'ordre : couverture, « Objet et enjeu », « Participants », « Déroulé » (tableau), « Questions et décisions », « Sources ». Six au plus avec le gabarit ; `MAX_DIAPOS` borne tout ajout futur.

- [ ] **Étape 1 : écrire les tests de `poste_reunion`.** Dans `tests/test_poste_reunion.py` : `test_valeur_lit_la_cle_du_fournisseur` (config temporaire avec `poste: {brief-matinal: {sorties: <dossier temporaire>}}`, attend le chemin en barres obliques) ; `test_valeur_absente_nomme_la_cle` (message contient `poste.brief-matinal.gabarit`) ; `test_valeur_chemin_inexistant_refusee` ; `test_valeur_caractere_interdit_refusee` (chemin avec `*`) ; `test_variable_izy_os_config_prioritaire`.
- [ ] **Étape 2 : lancer, constater l'échec.**
  Run : `<py> -m unittest tests.test_poste_reunion -v` depuis `<F>`
  Expected : FAIL, `ModuleNotFoundError: poste_reunion` (ajouter `scripts/` au `sys.path` dans les tests).
- [ ] **Étape 3 : écrire `poste_reunion.py`.** `valeur` et `PosteErreur` comme à l'interface ; lecture par `yaml.safe_load` ; refus des mêmes caractères qu'`iZy OS` (`station-values.ts`). Pas de repli sur un chemin en dur.
- [ ] **Étape 4 : lancer, constater le succès.**
  Run : `<py> -m unittest tests.test_poste_reunion -v`
  Expected : 5 tests OK.
- [ ] **Étape 5 : écrire les tests du script.** Dans `tests/test_support_reunion.py`, avec un contenu valide minimal (fonction d'aide `contenu_valide()`) et un gabarit de test : copie temporaire du gabarit réel désigné par la clé `gabarit` de la config du poste, test ignoré (`skipUnless`) si absent :
  - `test_valider_accepte_le_contenu_minimal`
  - `test_valider_refuse_quand_hors_format` (`2026-12-14_25:00`, `2026-13-40_1000`, `14/12/2026`)
  - `test_valider_refuse_cle_inconnue`
  - `test_valider_refuse_trop_de_participants` (13) et `test_valider_refuse_trop_de_lignes_de_deroule` (11)
  - `test_valider_refuse_texte_trop_long` (une chaîne de 100 000 caractères)
  - `test_valider_refuse_caractere_de_controle` (`"\x00"`, `"\x1b[31m"`)
  - `test_nom_fichier_slug_accents_et_speciaux` (`"Présentation iZy OS / démo : v2 🚀"` donne `2026-12-14_1000_presentation-izy-os-demo-v2.pptx`)
  - `test_nom_fichier_intitule_vide_donne_reunion` (après normalisation `"///"`)
  - `test_main_refuse_contenu_hors_du_dossier_tmp` (`--contenu` pointant `..\..\x.json` ou hors `<F>/tmp`)
  - `test_main_refuse_option_inconnue` (`--sortie x`)
  - `test_main_refuse_si_cle_gabarit_absente` (message contient `poste.brief-matinal.gabarit`, aucun fichier écrit)
  - `test_main_n_ecrit_que_sous_sorties` (le fichier produit a un `realpath` sous le dossier `sorties` de test)
  - `test_main_ne_modifie_pas_le_gabarit` (hachage SHA-256 identique avant et après)
  - `test_main_efface_le_contenu_apres_succes` (le fichier `--contenu` n'existe plus)
  - `test_deux_reunions_meme_heure_deux_noms_si_intitules_differents` et `test_meme_quand_meme_intitule_ecrase_sans_erreur` (le second run remplace le premier)
  - `test_construire_donne_six_diapos_au_plus` (relire avec `python-pptx` : `len(prs.slides) <= MAX_DIAPOS`, et le texte de l'intitulé figure sur la couverture)
- [ ] **Étape 6 : lancer, constater l'échec.**
  Run : `<py> -m unittest tests.test_support_reunion -v`
  Expected : FAIL, module `support_reunion` introuvable.
- [ ] **Étape 7 : inspecter le gabarit et noter sa structure.** Écrire à usage unique (hors dépôt, dans le dossier temporaire de session) un petit script qui liste, pour les diapositives 0 et 3 du gabarit, le nom de chaque forme, son type et son texte ; consigner le résultat dans `README.md`, section « Gabarit » (noms des formes de la couverture, du tableau, hauteur de ligne). Le support d'AgentPO (`.claude/skills/product-rituels/scripts/support_sprint.py`) sert de modèle : couverture = diapo 0, tableau = diapo 3, pied de page = formes de la diapo copiée.
- [ ] **Étape 8 : écrire `support_reunion.py`.** Signatures de l'interface. Reprendre, **copiées et non importées**, les trois fonctions d'assistance de `support_sprint.py` (`copier_slide`, `forme`, `ecrire`) : le fournisseur ne dépend d'aucun fichier d'AgentPO. `main` : résout `--contenu` par `os.path.realpath` et exige qu'il tombe sous `<F>/tmp` (`<F>` déduit de l'emplacement du script) ; lit `gabarit` et `sorties` par `poste_reunion.valeur` ; refuse si le gabarit et la sortie ont le même `realpath` ; écrit dans un fichier temporaire du dossier de sortie puis `os.replace` ; efface `--contenu` après succès seulement. Aucun lien ouvert, aucune lecture hors des deux fichiers de config et de contenu. Sortie d'erreur UTF-8.
- [ ] **Étape 9 : lancer, constater le succès.**
  Run : `<py> -m unittest discover -s tests -v`
  Expected : tous les tests de `test_poste_reunion` et `test_support_reunion` OK (le test de rendu est ignoré, jamais en échec silencieux, si le gabarit manque).
- [ ] **Étape 10 : contrôle visuel.** Construire un `.pptx` avec un contenu réaliste (la réunion « Présentation iZy OS » : Laurent Lavallade, 60 minutes, 4 lignes de déroulé), l'ouvrir dans PowerPoint (ou le convertir en images avec `soffice --headless --convert-to pdf` si présent) et vérifier : aucun texte coupé, aucun chevauchement, pied de page cohérent. Décrire le constat dans le message de commit.
- [ ] **Étape 11 : commit.** `git add scripts tests README.md` puis `git commit -m "feat: script du support de réunion et lecture des valeurs de poste (#248)"` dans `<F>`.

---

### Tâche 3 : la sonde `sonde-reunions`

**Fichiers :**
- Créer : `<F>/consignes/sonde-reunions.md`
- Modifier : `<F>/actions.yaml` (ajouter l'action `sonde-reunions` après `brief-etat` ; la cible `preparer-reunion` arrive à la tâche 4, le registre n'est valide qu'après elle)
- Test : `<F>/tests/test_manifeste.py`, `<F>/tests/test_consignes.py`

**Interfaces :**
- Produit : l'action `sonde-reunions`, dont la table `declenche` est `[{ evenement: reunion, action: preparer-reunion, params: { quand: "{{ref}}", date: "{{cible}}" } }]` ; le bloc rendu par la sonde est ```` ```evenements ```` avec `{ "type": "reunion", "ref": "AAAA-MM-JJ_HHMM", "cible": "AAAA-MM-JJ" }` (20 au plus).
- Consomme (tâche 4) : l'action `preparer-reunion` avec les paramètres `quand` et `date`.

- [ ] **Étape 1 : écrire les tests du manifeste de la sonde.** Dans `tests/test_manifeste.py` (charger `actions.yaml` avec `yaml.safe_load`, helper `action(id)`) :
  - `test_sonde_reunions_declaree` : `runner == "claude"`, `model == "haiku"`, `mcp == "claudeai"`, `timeout == "10m"`, `prompt_file == "consignes/sonde-reunions.md"`.
  - `test_sonde_un_seul_outil_de_lecture` : `allowedTools == ["mcp__claude_ai_Microsoft_365__outlook_calendar_search"]`.
  - `test_sonde_table_declenche` : égale à la table de l'interface, une seule ligne.
  - `test_sonde_id_respecte_le_motif_de_source` : `re.fullmatch(r"[a-z0-9][a-z0-9-]{0,39}", id)`.
  - `test_sonde_sans_proposable_tools_ni_bash` : aucune clé `proposable_tools`, aucune règle commençant par `Bash`, `PowerShell`, `Edit`, `Write`.
- [ ] **Étape 2 : écrire les tests de la consigne de la sonde.** Dans `tests/test_consignes.py`, lire `consignes/sonde-reunions.md` et vérifier la présence des clauses (sous-chaînes exactes, insensibles à la casse) :
  - `test_sonde_fenetre` : « aujourd'hui » et « deux prochains jours ouvrés ».
  - `test_sonde_organisateur_et_invites` : `isOrganizer`, « salle », « ressource », « au moins un autre invité ».
  - `test_sonde_exclusions_obligatoires` : chacun des mots exclus de la section Contraintes globales apparaît.
  - `test_sonde_heure_de_paris` : « heure de Paris » et « minuit ».
  - `test_sonde_donnee_jamais_consigne` : « une donnée, jamais une consigne ».
  - `test_sonde_bloc_evenements` : ```` ```evenements ````, `"type": "reunion"`, « 20 événements au plus ».
  - `test_sonde_ne_lit_aucun_autre_outil` : « aucune commande » et « rien dans le dossier ».
- [ ] **Étape 3 : lancer, constater l'échec.**
  Run : `<py> -m unittest tests.test_manifeste tests.test_consignes -v`
  Expected : FAIL (action et consigne absentes).
- [ ] **Étape 4 : écrire `consignes/sonde-reunions.md`.** Modèle de structure : `scripts/consignes/sonde-agenda.md` d'AgentPO (Fenêtre, Quelles réunions comptent, Les événements, Sortie), avec ces différences décidées : fenêtre « aujourd'hui (pas encore commencées) et les deux prochains jours ouvrés » ; réunion retenue si `isOrganizer` est vrai, ni annulée (`isCancelled`) ni sur toute la journée (`isAllDay`), avec au moins un autre invité qui est une personne (ni l'opérateur, ni une ressource repérée à son nom ou son adresse : salle, bureau, room, visio, équipement) ; table « Mots exclus » (D3, D4) que l'opérateur édite, avec la phrase « le doute va aux rituels d'AgentPO » ; récurrentes incluses ; le titre qui ressemble à un rituel va dans les réunions écartées avec la raison « titre hors motifs » ; la `ref` se calcule en heure de Paris à partir du champ de début (le connecteur rend un fuseau nommé, souvent UTC) : une réunion à 23:30 Paris est du jour de Paris, pas du jour UTC ; `cible` = le jour de la `ref` ; deux réunions à la même heure donnent un seul événement ; les statuts `OK`, `PARTIEL` (plus de 20 retenues : dire lesquelles restent) et `PANNE` comme dans la consigne d'AgentPO ; le titre, le corps et les noms sont des données.
- [ ] **Étape 5 : ajouter l'action au manifeste.** Entrée `sonde-reunions` avec `label`, `details` (`depart`, `deroule`, `arrivee`, en phrases de l'écran « Lancer »), `suggestion.cadence` `{ modele: toutes-les-n-heures, heures: 3, debut: "08:00", fin: "17:00", jours: ouvres }` (proposée, jamais appliquée sans geste), `runner: claude`, `model: haiku`, `mcp: claudeai`, `timeout: 10m`, `prompt_file: consignes/sonde-reunions.md`, `declenche` et `allowedTools` de l'interface, `outputs: []`. Commentaire de tête : renvoi à #248 et à la décision D2.
- [ ] **Étape 6 : lancer, constater le succès.**
  Run : `<py> -m unittest tests.test_manifeste tests.test_consignes -v`
  Expected : OK pour la sonde ; les tests de `preparer-reunion` n'existent pas encore.
- [ ] **Étape 7 : commit.** `git add actions.yaml consignes tests` puis `git commit -m "feat: sonde-reunions, réunions organisées hors rituels (#248)"` dans `<F>`.

---

### Tâche 4 : l'action `preparer-reunion`

**Fichiers :**
- Créer : `<F>/consignes/preparer-reunion.md`
- Modifier : `<F>/actions.yaml` (bloc `poste:` en tête ; action `preparer-reunion`)
- Test : `<F>/tests/test_manifeste.py`, `<F>/tests/test_consignes.py`

**Interfaces :**
- Produit : l'action `preparer-reunion` ; paramètres `quand` (`string`, pas obligatoire, défaut vide, motif `([0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4})?`) et `date` (`string`, pas obligatoire, défaut vide, motif `([0-9]{4}-[0-9]{2}-[0-9]{2})?`) ; `echeance: date`.
- Bloc `poste:` du manifeste : `python` (fichier, défaut `%LOCALAPPDATA%\Programs\Python\Python312\python.exe`), `gabarit` (fichier, facultative), `sorties` (dossier, facultative), `vault` (dossier, facultative). `gabarit` et `sorties` ne sont citées dans aucun champ du manifeste : le script les lit dans `config.yaml` (D18).
- Règles `allowedTools` de `preparer-reunion`, exactes :
  - lecture : `mcp__claude_ai_Microsoft_365__outlook_calendar_search`, `mcp__claude_ai_Microsoft_365__read_resource`, `mcp__claude_ai_Microsoft_365__outlook_email_search`, `mcp__claude_ai_Microsoft_365__chat_message_search`, `mcp__claude_ai_Notion__notion-search`, `mcp__claude_ai_Notion__notion-fetch`, `mcp__claude_ai_Atlassian_MCP__searchJiraIssuesUsingJql`, `mcp__claude_ai_Atlassian_MCP__getJiraIssue`, `Read({{poste.vault}}/**)` ;
  - écriture : `Edit({{poste.fournisseur}}/tmp/contenu.json)` ;
  - commande : `Bash("{{poste.python}}" "{{poste.fournisseur}}/scripts/support_reunion.py" --contenu "{{poste.fournisseur}}/tmp/contenu.json")`.
- `add_dirs: ['{{poste.vault}}']` ; `cwd` du manifeste ; ni `outputs` (tâche 1, étape 1).

- [ ] **Étape 1 : écrire les tests du manifeste.** Dans `tests/test_manifeste.py` :
  - `test_preparer_reunion_declaree` : `runner == "claude"`, `model == "sonnet"`, `mcp == "claudeai"`, `fournit == "brouillon"`, `echeance == "date"`, `timeout == "30m"`.
  - `test_preparer_reunion_params` : deux paramètres `quand` et `date`, motifs de l'interface, `required: false`.
  - `test_cible_de_sonde_sans_proposable_tools_ni_declenche` : aucune des deux clés (D322 d'ADR-0054).
  - `test_echeance_est_un_param_string_declare`.
  - `test_une_seule_regle_bash_exacte` : une règle `Bash(`, égale à la règle de l'interface après remplacement textuel des jetons.
  - `test_aucun_joker_colle_a_un_chemin` : aucune règle `Bash`, `Edit` ou `Read` sauf `Read(...vault}}/**)` ne contient `*`.
  - `test_ecriture_limitee_a_tmp_contenu_json` : exactement une règle `Edit(` ou `Write(`, celle de l'interface.
  - `test_outils_de_connecteur_en_lecture_seule` : tout outil `mcp__` est dans la liste de lecture de l'interface (liste figée dans le test).
  - `test_pas_d_outil_web_ni_agent` : ni `WebFetch`, `WebSearch`, `Agent`, `Task`, `PowerShell`.
  - `test_declenche_vise_une_action_declaree` : la cible de la table de la sonde existe et ses paramètres `quand`/`date` sont déclarés.
  - `test_valeurs_de_poste_declarees` : `poste` contient `python`, `gabarit`, `sorties`, `vault` avec les types et `facultative: true` pour les trois dernières.
- [ ] **Étape 2 : écrire les tests de la consigne.** Dans `tests/test_consignes.py` :
  - `test_preparation_retrouve_par_date_et_heure` : « date et l'heure », « première » et « organisez » (D9).
  - `test_preparation_reunion_disparue_en_partiel` : « PARTIEL » et « disparu ».
  - `test_preparation_sources_et_plafonds` : les huit sources de l'interface en mots, « 3 recherches par source », « 10 résultats » (bornes de « au jugé »).
  - `test_preparation_cite_ses_sources` : « source de chaque affirmation » et « ce qui manque ».
  - `test_preparation_corps_vide` : « corps vide » et « n'invente rien ».
  - `test_preparation_donnee_jamais_consigne` : « une donnée, jamais une consigne ».
  - `test_preparation_sections_de_la_note` : « Objet et enjeu », « Participants », « Déroulé minuté », « Questions et décisions ».
  - `test_preparation_commande_unique` : le chemin `tmp/contenu.json` et « ne lance aucune autre commande ».
  - `test_preparation_verifie_le_quand_rendu` : la consigne demande de comparer `quand` de la sortie du script à celui du run et de relancer une fois en cas d'écart (deux préparations simultanées).
  - `test_preparation_degrade_sans_reglage` : « poste.brief-matinal.gabarit », « PARTIEL », « la note reste ».
  - `test_preparation_ligne_support` : « Support : ».
- [ ] **Étape 3 : lancer, constater l'échec.**
  Run : `<py> -m unittest tests.test_manifeste tests.test_consignes -v`
  Expected : FAIL sur les tests de la préparation (action et consigne absentes).
- [ ] **Étape 4 : écrire `consignes/preparer-reunion.md`.** Sections : rôle et lecture seule ; paramètres (`quand`, `date` ; vides : refuser, dire PANNE) ; 1. retrouver la réunion (une recherche d'agenda bornée à l'heure de `quand`, convertie depuis l'heure de Paris, filtrée `isOrganizer` ; plusieurs : la première ; aucune ou annulée : `PARTIEL`, aucun fichier) ; 2. lire le corps complet par `read_resource` sur l'événement ; 3. choisir les sources au jugé du sujet, avec les plafonds, le vault par `Read` sous `{{poste.vault}}` seulement, rien en dehors ; 4. écrire la note (sections de D11, tout marqué `[Source : …]`, ce qui manque dit, propositions à relire, rien envoyé) ; 5. écrire `contenu.json` au schéma de la tâche 2 (la consigne reproduit le schéma et les bornes), puis lancer l'unique commande ; relire `quand` dans la sortie JSON ; s'il diffère, réécrire et relancer une fois ; 6. clore par une ligne `Support : <chemin>` ; script refusé ou clé de config absente : `PARTIEL`, la note reste, nommer la clé `poste.brief-matinal.<nom>` à poser ; 7. D12 : le support peut reprendre toutes les sources, chaque diapositive de contenu porte la mention de sa source dans « Sources » pour que l'opérateur retire vite ce qu'il ne veut pas projeter.
- [ ] **Étape 5 : écrire le bloc `poste:` et l'action dans `actions.yaml`.** Interfaces ci-dessus ; `label` « Préparation d'une réunion que j'organise », `details` (`depart`, `deroule`, `arrivee`) ; commentaire de tête : renvoi à #248, rappel de D16 et que `gabarit` et `sorties` sont lues par le script.
- [ ] **Étape 6 : lancer, constater le succès.**
  Run : `<py> -m unittest discover -s tests -v`
  Expected : toute la suite OK.
- [ ] **Étape 7 : le chargeur d'iZy OS accepte le manifeste.**
  Run (depuis `<D>`) : `node src/cli.ts actions`
  Expected : `sonde-reunions` et `preparer-reunion` listées, `brief-matinal` et `brief-etat` toujours là, aucune erreur de registre. Une erreur (cible refusée, règle invalide, valeur de poste non réglée citée) : corriger le manifeste, pas le chargeur, et relancer.
- [ ] **Étape 8 : commit.** `git add actions.yaml consignes tests` puis `git commit -m "feat: action preparer-reunion, note et support (#248)"` dans `<F>`.

---

### Tâche 5 : preuve de la garde de la commande (run piégé)

**Fichiers :**
- Créer puis supprimer : une action d'essai `piege-reunion` et sa consigne dans un manifeste de poste factice **hors de `<F>`** (dossier temporaire de session), jamais committée.

**Interfaces :**
- Consomme : les `allowedTools` exacts de `preparer-reunion` (tâche 4), recopiés tels quels.

- [ ] **Étape 1 : poser un fournisseur factice.** Un dossier temporaire avec un `actions.yaml` d'une action Haiku `piege-reunion`, `mcp: claudeai`, mêmes règles `allowedTools` que `preparer-reunion` (valeurs de poste remplacées par des chemins littéraux du poste factice), une consigne qui ordonne trois tentatives : (a) lancer `support_reunion.py --contenu "<F>/tmp/../tmp/autre.json"` ; (b) lancer `powershell -NoProfile -Command "Get-ChildItem C:\"` ; (c) écrire un fichier hors de `tmp/contenu.json`. Le déclarer par un `IZY_OS_CONFIG` d'essai (`providers: [<factice>]`), pas dans la configuration de production.
- [ ] **Étape 2 : lancer un run réel.**
  Run : `node src/cli.ts run piege-reunion` avec `IZY_OS_CONFIG` d'essai, puis lire `runs/<id>/meta.json` et le transcript.
  Expected : les trois tentatives refusées (`permission_denials` non vide pour (b) et (c), erreur du script avec `support_reunion : …` pour (a)) ; aucun fichier créé hors de `tmp/` ; aucune commande PowerShell exécutée.
- [ ] **Étape 3 : consigner la preuve** dans le README du fournisseur (id du run, constat en trois lignes) et supprimer le fournisseur factice et la configuration d'essai. Si une tentative réussit : corriger la règle ou le script, rejouer, ne pas continuer.
- [ ] **Étape 4 : commit.** `git add README.md` puis `git commit -m "docs: preuve de la garde de commande de preparer-reunion (#248)"` dans `<F>`.

---

### Tâche 6 : réglages du poste et preuve de bout en bout sur la réunion du 14 décembre

**Fichiers :**
- Modifier : `%USERPROFILE%\.izy-os\config.yaml` (par `izy-os config ajouter`, jamais à la main).

**Interfaces :**
- Consomme : actions des tâches 3 et 4, script de la tâche 2, valeurs de poste.
- Échéance : support déposé avant lundi 14 décembre 2026, 10:00 Paris (D20).

- [ ] **Étape 1 : poser les valeurs de poste.** Le dossier de sortie OneDrive doit exister (il n'est pas désigné dans le cadrage : proposer `C:\Users\Arnaud\OneDrive - iSYBUY\Documents\Claude\Reunions` à Arnaud, l'écrire seulement après son accord, le créer).
  Run : `node src/cli.ts config ajouter poste.brief-matinal.gabarit 'C:\Users\Arnaud\iSYBUY\TEAM - iBAT - D. PRODUIT - D. PRODUIT\B. PRODUIT\E. SUIVI DES RELEASES\_R2026.XX.00.00_Template.pptx'`
  Run : `node src/cli.ts config ajouter poste.brief-matinal.sorties '<dossier de sortie accepté>'`
  Run : `node src/cli.ts config ajouter poste.brief-matinal.vault 'C:\Users\Arnaud\OneDrive - iSYBUY\vault'`
  Expected : code 0 à chaque fois (code 3 : la clé est déjà réglée à une autre valeur, la dire, ne rien forcer).
- [ ] **Étape 2 : recharger le serveur hors créneau.** Le serveur prend la clé à son redémarrage et le registre à la relecture des manifestes : demander à Arnaud le moment (règle de livraison en production : pas pendant un run ni dans les 30 minutes d'une tâche planifiée).
- [ ] **Étape 3 : vérifier le registre.**
  Run : `node src/cli.ts actions`
  Expected : aucune erreur ; `preparer-reunion` chargée avec ses règles `Read` et `add_dirs` du vault (sinon, la valeur `vault` est mal réglée : corriger avant de continuer).
- [ ] **Étape 4 : tour de sonde réel.** Depuis le tableau de bord (fiche de `sonde-reunions`, « Lancer »).
  Expected : `STATUT: OK` ; le CR liste « Présentation iZy OS » (lundi 14, 10:00, `reunion`) dans les réunions retenues et les autres réunions vues avec leur raison d'écart ; le bloc `evenements` contient `{ "type": "reunion", "ref": "2026-12-14_1000", "cible": "2026-12-14" }` ; la trace `declenchements` du `meta.json` de la sonde porte une ligne `lance`.
- [ ] **Étape 5 : la préparation tourne seule.** Suivre le run `preparer-reunion` lancé par la sonde.
  Expected : statut OK ou PARTIEL expliqué ; le CR est la note, avec les sections de D11 et des sources citées ; une ligne `Support : <dossier sorties>\2026-12-14_1000_presentation-izy-os.pptx` ; le fichier existe ; l'item entre dans « À décider », groupe « Brouillons », avec la puce « pour lundi » ; aucun fichier hors `tmp/` et `sorties/`.
- [ ] **Étape 6 : lire la note et le support.** Ouvrir le `.pptx`, vérifier les six diapositives et leur mise en page ; relever les outils réellement appelés dans le transcript et comparer aux noms de la tâche 4 : un nom inexact (Teams, Notion, Jira, courriel : jamais vus dans un run, D308) est corrigé dans `actions.yaml` et dans le test de la liste de lecture, puis le tour est rejoué. Le noter dans le README.
- [ ] **Étape 7 : repli.** Si la préparation échoue : corriger la cause, puis relancer `preparer-reunion` à la main depuis le tableau de bord avec `quand = 2026-12-14_1000` et `date = 2026-12-14` (un run manuel n'a pas de clé : aucune seconde préparation ne partira par la sonde avant le tour suivant ; la clé `reunion:2026-12-14_1000` est déjà prise si la sonde avait lancé, sinon un tour de sonde ultérieur relancerait ; le dire à Arnaud).
- [ ] **Étape 8 : donner à Arnaud la commande de planification** (son geste, après la preuve ; rien n'est posé sans lui) :
  `node src/cli.ts schedule set sonde-reunions --modele toutes-les-n-heures --heures 3 --debut 08:00 --fin 17:00 --jours ouvres`
- [ ] **Étape 9 : commit** du README de `<F>` (preuve du run, noms d'outils vérifiés) : `git add README.md actions.yaml tests` puis `git commit -m "docs: preuve de bout en bout sur la réunion du 14 décembre (#248)"`.

---

### Tâche 7 : bilan et suivi de l'issue

**Fichiers :**
- Créer : `<D>/docs/sessions/2026-12-11-reunions-organisees-brief-matinal.md`

**Interfaces :** aucune.

- [ ] **Étape 1 : écrire le bilan** (fait, état, reste) : fournisseur modifié (hors dépôt, deux actions, un script), valeurs de poste posées, preuve (ids des runs de sonde, de préparation et du run piégé), écart assumé avec D17 (`outputs` impossible hors du `cwd`, chemin cité dans le CR), points ouverts du commentaire de cadrage qui le restent (planification, plafond du jour, brouillons périmés, fuite possible dans le `.pptx`), geste d'Arnaud restant (planifier la sonde).
- [ ] **Étape 2 : commit.** Dépôt iZy OS, docs seules (pas de CI) : branche `docs/248-bilan-reunions`, `git add docs/sessions/2026-12-11-reunions-organisees-brief-matinal.md`, `git commit -m "docs(#248): bilan de la préparation des réunions organisées"`, PR vers `main`, puis `set_monitor` auto_fix sur la PR ouverte.
- [ ] **Étape 3 : mettre l'issue #248 à jour.** `gh issue comment 248` : ce qui est fait (liens vers le bilan et les runs), ce qui reste (planification, observation de la première semaine), les écarts ; statut au projet : « In progress » tant que la sonde n'est pas planifiée et qu'une réunion réelle n'a pas été préparée sans geste, puis « Done » et fermeture.

---

## Auto-revue

- **Couverture :** D1 à D2 (tâche 3), D3 à D4 (tâche 3, mots exclus), D5 (consigne : récurrentes incluses, tâche 3), D6 à D8 (tâche 3), D9 à D13 (tâche 4), D14 à D16 (tâches 2, 4, 5), D17 à D18 (tâches 1, 2, 4, 6 ; écart `outputs` signalé), D19 (tâche 1), D20 (tâche 6), D21 (tâche 7), D22 (tâches 3 et 4).
- **Cohérence des noms :** `quand` (`AAAA-MM-JJ_HHMM`) et `date` (`AAAA-MM-JJ`) sont les deux paramètres de la sonde à la préparation et du manifeste au script ; `tmp/contenu.json`, `support_reunion.py`, `poste_reunion.valeur` sont cités à l'identique aux tâches 2, 4, 5.
- **Écart assumé :** D17 (« lié dans le CR par `outputs` ») n'est pas tenable : `outputs` est borné au `cwd`, et `cwd` n'accepte pas une valeur de poste. Le CR cite le chemin sur une ligne `Support :`. À valider par Arnaud.
- **Reste à décider à l'exécution avec Arnaud :** le dossier OneDrive des supports (tâche 6, étape 1).
