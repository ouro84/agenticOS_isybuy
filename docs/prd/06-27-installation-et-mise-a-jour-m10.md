# 6.27 L'installation et la mise à jour (M10)

iZy OS s'installe chez tout PO iSYBUY, Laurent le premier, par un prompt collé dans Claude Code ; un fournisseur s'adapte au poste sans qu'on réécrive son manifeste (grilling du 9 décembre 2026, D404 à D435, `.paul/phases/11-partage/49-50-grilling.md`).

## Les valeurs de poste d'un fournisseur

Un manifeste nomme ce qui dépend du poste, l'utilisateur le règle dans sa configuration (#221, ADR-0065, D436 à D445).

- R223. **Déclaration.** Un manifeste déclare sous `poste:` des valeurs nommées et typées (`dossier` ou `fichier`), avec une description et un défaut facultatifs ; une action les cite par `{{poste.nom}}`. `{{poste.fournisseur}}` vaut d'office le dossier du fournisseur.
- R224. **Réglage.** L'utilisateur règle chaque valeur dans `config.yaml`, sous `poste:`, le nom du fournisseur, puis le nom de la valeur. Un défaut du manifeste ne peut partir que du profil (`%USERPROFILE%`, `%LOCALAPPDATA%`) ; une valeur réglée l'emporte.
- R225. **Validation.** Au chargement, une valeur est un chemin absolu à lettre de lecteur, hors partage réseau et racine de volume, sans caractère qui changerait le sens d'une règle, et désigne un dossier ou un fichier existant selon son type. Un clone créé ou un outil installé relit le registre de lui-même.
- R226. **Champs.** La substitution vaut dans `allowedTools`, `add_dirs`, `skill_file`, `prompt_file`, `command` et `args` (action script et bloc `prepare`) ; ailleurs, elle refuse l'action. Le chemin prend la forme que le champ attend : `//c/…` dans une règle de chemin (Read, Edit…), `C:/…` dans une règle `Bash` et dans `args`, le chemin résolu dans un champ de chemin.
- R227. **Valeur absente ou invalide.** Chaque action qui la cite disparaît, avec une erreur visible qui nomme la clé de `config.yaml` à écrire ou à corriger ; le reste du fournisseur charge.
- R228. **Valeur orpheline.** Une valeur de `config.yaml` qu'un fournisseur chargé ne déclare pas, ou dont aucun fournisseur connu ne porte le nom, est signalée ; pour un fournisseur pas encore accepté, rien n'est dit.
- R229. **Rien ne change sans valeur de poste.** Un manifeste sans `poste:` ni `{{poste.…}}` donne un registre identique à l'octet. Une valeur vient toujours de la configuration de l'utilisateur ou du défaut du manifeste, jamais d'un run (ADR-0015).
- R250. **Valeur facultative.** Un manifeste peut déclarer une valeur `facultative: true` : un outil qu'un poste peut ne pas avoir (AgentQA, D409). Non réglée, ou défaut introuvable sur le disque, elle retire de l'action les dossiers (`add_dirs`) et les règles d'outil (`allowedTools`) qui la citent, sans erreur ; l'action reste disponible (#231, D475, D476).
- R251. **Jamais plus de droits.** Une entrée qui tombe est retirée, jamais remplacée : l'agent a seulement moins d'accès. Une facultative citée dans une consigne, une commande ou ses arguments refuse l'action sur tout poste (D477).
- R252. **Faute de frappe visible.** Une facultative réglée mais introuvable ou mal formée reste une erreur qui nomme la clé de `config.yaml`, comme une valeur requise (D478).
- R253. **Mention discrète.** La fiche de l'action dit en une ligne quelle valeur facultative manque et combien de dossiers et de règles en moins ; la santé reste verte et le diagnostic du poste la cite sans écart. Un manifeste sans `facultative` donne un registre identique à l'octet (D479, D480).
- R254. **Valeurs de l'OS.** Un manifeste peut citer `{{os.runs}}` et `{{os.sujets}}` : les dossiers des runs et des sujets d'iZy OS, tirés de sa configuration (`runsDir`, `subjectsDir`, ou `IZY_OS_RUNS_DIR` et `IZY_OS_SUBJECTS_DIR`) au chargement du registre du poste, jamais d'un run (ADR-0015). Mêmes champs permis que les valeurs de poste (`allowedTools` entre parenthèses, `add_dirs`, `skill_file`, `prompt_file`, `command`, `args`, `prepare`), suffixe relatif permis (`{{os.sujets}}/archives`). Nom inconnu, dossier introuvable ou registre isolé (`--registry` de fixture) : l'action est refusée. Aucune déclaration `poste:` à écrire (#51, D491).
- R255. **`runs/` propre à chaque poste.** Le dossier des runs reste hors de la synchronisation OneDrive : le défaut `<racine>\runs` d'un poste neuf l'est déjà ; sur le poste d'Arnaud, `runsDir` vaut `%USERPROFILE%\izy\runs`. `state/` et `sujets/` restent synchronisés (#51, D415, D487).

## Les cadences et les accords suggérés par un fournisseur

Un manifeste suggère à quelle cadence planifier une action et quels accords d'autonomie lui donner ; la procédure d'installation et la mise à jour les présentent en cases à cocher, l'utilisateur décide (#222, ADR-0064, D418, D428, D446 à D455).

- R230. **Déclaration.** Une action déclare sous `suggestion:` une `cadence` (un des quatre modèles de `izy-os schedule`, avec ses paramètres permis) et une `autonomie` (un niveau, des accords sur ses `proposable_tools`), toutes deux facultatives.
- R231. **Suggestion fautive.** Une cadence ou une autonomie fautive est ignorée seule, avec un avertissement visible qui nomme le champ ; l'action charge sans elle.
- R232. **Liste du poste.** `izy-os suggestions` (texte, ou `--json` pour la procédure) liste, pour chaque action qui porte une suggestion, la cadence suggérée face à la tâche du Planificateur, le niveau et les accords suggérés face à `autonomie.json`, et pour chaque case la commande exacte à lancer. Elle n'écrit rien.
- R233. **Cases par défaut.** Une cadence sans tâche existante est cochée ; une case d'autonomie est toujours décochée, et dit ce qu'elle permet.
- R234. **Rien ne remplace l'existant.** Une tâche déjà posée telle quelle n'a pas de case ; une tâche différente est montrée avec son réglage, case décochée ; une tâche héritée propose sa reprise ; un niveau choisi par l'utilisateur n'est pas proposé à la place.
- R235. **Sans objet.** Une cadence marquée `si: cloud` n'est proposée que si le registre a une action cloud ; iZy OS suggère ainsi ses propres routines (santé des connecteurs, rétention, paquets et rapatriement cloud).
- R236. **Une suggestion n'agit jamais seule.** Rien n'est planifié ni accordé sans `izy-os schedule` ou `izy-os autonomie` lancés après un geste de l'utilisateur. Un manifeste sans `suggestion:` donne un registre identique à l'octet, et la suggestion n'entre jamais dans un run.

## Le diagnostic du poste et les procédures des fournisseurs

Une seule procédure versionnée installe ou met à jour ; un script de diagnostic relit l'état réel du poste et dit, pour chaque écart, comment le corriger (#223, ADR-0063, D460 à D472).

- R240. **Diagnostic.** `scripts/Test-Station.ps1` contrôle le poste et rend un objet JSON (format 1) sur la sortie standard : contexte, un contrôle par entrée, résumé. Il tourne sous Windows PowerShell 5.1 avant que Node existe ; dès que Node 24 et `node_modules` sont là, il complète par `izy-os diagnostic --json`, qui réutilise le code du serveur.
- R241. **Contrôles.** Node 24 et npm, Git, dossier hors OneDrive, clone et modifications locales, `node_modules` à jour du `package-lock.json`, dashboard construit et à jour, `npm link`, tâche serveur conforme, serveur qui répond, configuration lisible, fournisseurs (en attente, refusés, absents, invalides), valeurs de poste, erreurs de registre, tâches planifiées cassées ou qui visent une action inconnue, `claude.exe` trouvé par le runner, login claude.ai.
- R242. **États et gravité.** Chaque contrôle est `ok`, `ecart`, `avertissement` ou `ignore` (préalable manquant) ; un écart est `bloquant` ou `facultatif`. Code de sortie : 0 sans écart bloquant, 1 avec au moins un, 2 si le diagnostic n'a pas pu se faire.
- R243. **Corrections.** Un écart porte un code stable (`installer-node`, `lancer-npm-ci`…) et un mode : `commande` (commande exacte, lancée par la session après accord), `terminal` (geste humain dans un terminal Windows hors de l'app), `info` (rien à lancer). Le diagnostic ne modifie jamais rien ; une commande de correction vient toujours du script, jamais du modèle. La table des codes est dans le guide.
- R244. **App desktop.** Lancé depuis l'onglet Code de l'app desktop (paquet MSIX), le diagnostic le sait et le dit. Toute correction qui écrirait sous AppData passe alors en mode `terminal`, et un `claude.exe` présent dans le dossier virtuel du paquet est signalé.
- R245. **Monde du serveur.** `claude.exe` et le login se lisent dans `/api/health` quand le serveur répond. Sinon le diagnostic refait la recherche de `claude.exe` du runner, mais ne lance jamais `claude` ; le login est alors « à vérifier », par `claude auth status` (dans un terminal depuis l'app desktop).
- R246. **Aucun secret.** Le diagnostic ne lit ni n'écrit aucun secret ; il ne sort ni email ni organisation du compte claude.ai.
- R247. **Procédure d'un fournisseur.** Un fournisseur livre `.izy-os/INSTALL.md` et `.izy-os/Test-Station.ps1`, au même format. Le diagnostic d'iZy OS appelle celui de chaque fournisseur chargé, jamais celui d'un fournisseur non accepté, et fusionne ses contrôles sous le préfixe du nom du fournisseur.
- R248. **Reprise.** Une procédure interrompue se relance du début : le diagnostic relit l'état réel, sans fichier d'état de session.
- R249. **Amorce.** Avant le clone, seul Git est nécessaire : le prompt le vérifie et propose son installation par `winget` ; le diagnostic prend le relais pour tout le reste, Node compris.
