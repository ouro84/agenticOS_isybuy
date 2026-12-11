# ADR-0065 — Valeurs de poste dans le manifeste d'un fournisseur

Statut : Acceptée · 9 décembre 2026 · complétée le 9 décembre 2026 (valeur facultative, #231) · complétée le 11 décembre 2026 par ADR-0070 (glob d'`outputs` à valeur de poste)

Noms techniques renommés par ADR-0066 (#51) : `agenticos` → `izy-os`.

Issue #221 (M10), décision D434 du grilling du 9 décembre 2026 (`.paul/phases/11-partage/49-50-grilling.md`), précisée par D436 à D445 (`.paul/phases/11-partage/221-grilling.md`). Complète ADR-0026 (une clé de plus dans `config.yaml`) et ADR-0062 (le manifeste d'un fournisseur), sans les remplacer. ADR-0015 tient.

## Contexte

Un manifeste ne connaît que `cwd` relatif et les gabarits `{{param}}`, alimentés par les paramètres d'un run. Le manifeste d'AgentPO cite donc par chemin absolu ce qui dépend du poste : le Python, les clones du code iSYBUY et leurs graphes, le dossier `Specs`, le temp du profil, la skill d'organisation `product-refinement-council`, et 110 fois son propre dossier, dans des règles `Bash("…/AgentPO/scripts/x.py"*)` et `Edit(//c/…/AgentPO/journal/**)` où un chemin relatif ne marche pas (une règle `Edit(chemin)` sans `//` est lue relative au cwd ; une règle `Bash` compare le texte de la commande). Un autre poste (Laurent, M10) ne peut pas s'en servir sans réécrire le manifeste, ce qu'une mise à jour par `git pull` écraserait.

Une même valeur s'écrit en outre de trois façons : `//c/dev/isybuy` dans une règle de chemin, `C:/dev/isybuy` dans une règle `Bash`, `C:\dev\isybuy` passé à `--add-dir`.

## Décision

### Déclaration et référence (D436, D437, D441)

- Un manifeste déclare ses valeurs sous la clé de tête `poste:`, une entrée par valeur : `type` (requis, `dossier` ou `fichier`), `description` (facultative), `defaut` (facultatif). Nom : une lettre puis lettres et chiffres, 64 caractères au plus ; 32 valeurs au plus par manifeste ; `fournisseur` est réservé.
- Une action cite une valeur par `{{poste.nom}}`. Un nom de paramètre n'admet pas de point : la référence ne se confond jamais avec un gabarit `{{param}}`.
- `{{poste.fournisseur}}` vaut d'office le dossier du fournisseur (celui qui contient `.agenticos`, sinon le dossier du manifeste) ; il ne se déclare ni ne se règle, mais passe le même contrôle qu'une valeur réglée (un fournisseur sous un partage réseau, à la racine d'un disque ou dans un dossier dont le nom porte une parenthèse ne peut pas le citer).
- Le bloc est lu dans un manifeste chargé hors `include` (racine, liste explicite, découvert accepté). Dans un manifeste inclus, il est ignoré avec un avertissement, comme `drift` ; ses références se résolvent contre les déclarations et le dossier du manifeste qui l'inclut.
- Une déclaration fautive (type inconnu, nom refusé, défaut mal formé, au-delà de 32) est une erreur de registre ; la valeur n'est pas déclarée et les actions qui la citent sont refusées.

### Réglage (D439, D442)

- `config.yaml` porte la clé `poste:`, puis le nom du fournisseur (`provider:` ou son dossier, D394), puis le nom de la valeur, vers un texte. `config.ts` ne valide que la forme : 32 fournisseurs et 32 valeurs par fournisseur au plus, noms de valeur au motif, textes d'une ligne de 1 024 caractères au plus ; sinon la clé entière est ignorée avec l'avertissement `config:poste`. Le type et l'existence se vérifient au chargement du registre, seul à connaître la déclaration.
- `defaut:` commence par `%USERPROFILE%\` ou `%LOCALAPPDATA%\` (casse libre), suivi d'un chemin relatif sans `..` ni `%`. L'OS développe la variable (`os.homedir()`, `LOCALAPPDATA` ou à défaut `<profil>\AppData\Local`). Une valeur réglée l'emporte. Aucun autre défaut : le manifeste ne porte aucun chemin de personne.

### Validation (D437, D443)

- Une valeur (réglée ou par défaut) est un chemin absolu à lettre de lecteur (ni partage réseau, qui bloquerait le chargement hors réseau et enverrait NTLM, ni préfixe d'appareil), hors racine de volume, sans caractère qui changerait le sens d'une règle : `"`, `*`, `?`, `<`, `>`, `|`, `{`, `}`, `[`, `]`, `(`, `)`, `,`, caractères de contrôle, de format ou bidi. claude découpe `--allowedTools` sur les espaces et les virgules hors parenthèses : une parenthèse ou une virgule dans une valeur (`C:\a) Edit(//c/**`) fermerait la règle et en ouvrirait une autre. Un chemin sous `Program Files (x86)` est donc refusé. Elle doit exister et être du bon genre, vérifié par `stat` : un vrai dossier pour `dossier` (ni appareil ni tube nommé), un fichier pour `fichier`. Un nom de valeur ou de fournisseur ne lit jamais `Object.prototype` (`constructor`, `toString`) ; `__proto__`, `constructor` et `prototype` sont refusés comme nom de fournisseur dans `config.yaml`.
- Le chemin est signé comme un fichier référencé (ADR-0013) : un clone créé, ou un Python installé, relit le registre de lui-même.
- Une valeur non déclarée, non réglée sans défaut, ou invalide fait refuser chaque action qui la cite, avec une erreur de registre visible qui nomme la clé (`poste.AgentPO.codeIsybuy`) et la correction ; le reste du fournisseur charge. Une valeur déclarée que rien ne cite n'est pas vérifiée.

### Substitution (D438, D440, D445)

- Champs permis : `allowedTools`, `add_dirs`, `skill_file`, `prompt_file`, `command` et `args` d'une action `runner: script`, `command` et `args` du bloc `prepare` d'une action `runner: claude`. Sur un autre runner, ces clés sont étrangères et une référence y est refusée. Partout ailleurs dans une action, `{{poste.…}}` est une erreur et l'action est refusée.
- Dans un champ de chemin (`add_dirs`, `skill_file`, `prompt_file`, `command`, `prepare.command`), la référence ouvre l'entrée, suivie au plus d'un suffixe relatif sans `..` ni gabarit : `{{poste.specs}}/archives`. Le résultat est le chemin résolu (`C:\Users\l\Specs\archives`), puis suit les règles habituelles du champ (existence d'un `command` ou d'un `skill_file`, racine de volume refusée dans `add_dirs`). Dans `args`, la référence peut se trouver n'importe où, plusieurs fois ; dans `allowedTools` aussi, mais seulement dans une règle `Outil(…)` faite d'une seule paire de parenthèses, sans parenthèse intérieure ni texte après : hors d'elle (`Read(a) {{poste.x}} Edit(b)`), une valeur à espace deviendrait un nom d'outil (`Bash` seul).
- Forme rendue : dans une règle `Read`, `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `Glob` ou `Grep`, `//c/dev/isybuy` (lettre en minuscule) ; dans les autres règles (`Bash`…) et dans `args`, `C:/dev/isybuy`. L'auteur écrit toujours `{{poste.x}}` et ajoute lui-même les guillemets d'un chemin à espaces dans une règle `Bash`.
- La substitution se fait au chargement, avant toute autre lecture de l'action : le registre, les instantanés de `meta.json`, la consigne et la ligne de commande ne contiennent que des chaînes concrètes. ADR-0015 tient : la valeur vient de la configuration de l'utilisateur ou du défaut du manifeste, jamais d'un run, d'un paramètre ni d'un fichier relu.
- Un manifeste sans `poste:` ni `{{poste.…}}` donne un registre identique à l'octet ; un registre passé explicitement (tests, `--registry` de fixture) ne reçoit aucune valeur de la configuration, comme il ne reçoit pas la fédération (ADR-0062).

### Valeur orpheline (D444)

- Une valeur de `config.yaml` qu'un fournisseur chargé ne déclare pas, ou dont aucun fournisseur connu ne porte le nom, est une erreur de registre visible (sauf si le bloc `poste:` du fournisseur est refusé en entier : l'erreur est alors au manifeste, une seule fois), champ `poste.<fournisseur>.<nom>` : une faute de frappe se voit. Pour un fournisseur en attente, refusé, écarté, absent ou invalide : silence, la configuration se pré-remplit avant l'accord.

### Avant l'accord

- L'aperçu d'un découvert non accepté (ADR-0062) lit le manifeste seul, sans stat : il montre les règles et dossiers tels qu'écrits, `{{poste.x}}` compris. Une fois accepté, le résumé montre les règles substituées des actions qui chargent.

### Valeur facultative (ajout du 9 décembre 2026, #231, D475 à D480)

Décisions du grilling de #231 (`.paul/phases/11-partage/231-grilling.md`). AgentQA n'est installé que chez Arnaud (D409) ; sans cet ajout, les actions d'AgentPO qui le citent disparaîtraient chez les autres PO (D443).

- Une déclaration porte `facultative: true` (booléen ; `false` vaut l'absence du champ, autre chose est une erreur de déclaration).
- Une facultative non réglée, ou dont le défaut est introuvable sur le disque, fait tomber sans erreur chaque entrée d'`add_dirs` et chaque règle d'`allowedTools` qui la citent ; l'action charge avec le reste. Une règle qui cite plusieurs valeurs tombe en entier. Seule la suppression est permise : rien n'est remplacé, une règle retirée ne fait que restreindre le run (ADR-0006, ADR-0015). Le chemin du défaut reste signé : installer l'outil à cet endroit relit le registre. Un champ `add_dirs` ou `allowedTools` écrit en texte seul ne peut rien perdre : l'action est refusée.
- Citée dans `skill_file`, `prompt_file`, `command`, `args` ou le bloc `prepare`, une facultative refuse l'action sur tout poste, réglée ou non : l'auteur voit la faute chez lui.
- Réglée mais invalide, ou défaut présent du mauvais genre : erreur qui nomme la clé, comme une valeur requise (D443). Une autre valeur en erreur dans la même action la refuse toujours.
- Une entrée tombée n'est ni une erreur ni un avertissement de registre. L'action garde `stationOmitted` (valeur, description, entrées telles qu'écrites), donnée du registre seule : jamais dans l'instantané d'un run ni dans `meta.json`. `/api/actions` n'en rend que le nom, la description et des nombres ; la fiche de l'action l'affiche en une ligne discrète, et le contrôle `valeurs-poste` du diagnostic (ADR-0063) reste vert en citant les facultatives non réglées.
- Un manifeste sans `facultative` donne un registre identique à l'octet.

## Conséquences

- AgentPO (ouro84/agentpo#237) déclare ses valeurs (clones `ibatsolution`, `-testci` et `-histo`, graphes prod et testci, Python, `Specs`, temp du profil, dossier de la skill d'organisation) et remplace ses 110 chemins de dossier par `{{poste.fournisseur}}`. Sans réglage, ses actions qui citent une valeur sans défaut disparaissent avec une erreur qui dit quoi écrire : la bascule du poste d'Arnaud ordonne `poste:` dans `config.yaml` avant de tirer le manifeste.
- Le serveur garde la configuration de son démarrage (ADR-0026) : une valeur modifiée dans `config.yaml` demande de redémarrer le serveur (`config:modifiee`) ; un run lancé par le CLI la voit tout de suite.
- Limite : un process lancé depuis l'app desktop MSIX voit un `AppData` virtualisé (ADR-0020). Un défaut sous `%LOCALAPPDATA%` y est vérifié dans la vue fusionnée, qui montre les fichiers réels ; une installation faite depuis l'app pourrait n'exister que dans la vue virtuelle. Le Python d'AgentPO, installé hors de l'app, n'est pas concerné.
- Le wizard d'installation (#49) remplit `poste:` ; le diagnostic du poste (#223) peut lire les mêmes erreurs.
- Valeur facultative (#231) : AgentPO déclare `agentqa` facultative ; chez un PO sans AgentQA, `product-spec` et les deux révisions de spec se chargent sans les dossiers d'AgentQA.
