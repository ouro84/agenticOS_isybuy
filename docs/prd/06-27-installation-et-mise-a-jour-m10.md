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

## Les cadences et les accords suggérés par un fournisseur

Un manifeste suggère à quelle cadence planifier une action et quels accords d'autonomie lui donner ; la procédure d'installation et la mise à jour les présentent en cases à cocher, l'utilisateur décide (#222, ADR-0064, D418, D428, D446 à D455).

- R230. **Déclaration.** Une action déclare sous `suggestion:` une `cadence` (un des quatre modèles de `agenticos schedule`, avec ses paramètres permis) et une `autonomie` (un niveau, des accords sur ses `proposable_tools`), toutes deux facultatives.
- R231. **Suggestion fautive.** Une cadence ou une autonomie fautive est ignorée seule, avec un avertissement visible qui nomme le champ ; l'action charge sans elle.
- R232. **Liste du poste.** `agenticos suggestions` (texte, ou `--json` pour la procédure) liste, pour chaque action qui porte une suggestion, la cadence suggérée face à la tâche du Planificateur, le niveau et les accords suggérés face à `autonomie.json`, et pour chaque case la commande exacte à lancer. Elle n'écrit rien.
- R233. **Cases par défaut.** Une cadence sans tâche existante est cochée ; une case d'autonomie est toujours décochée, et dit ce qu'elle permet.
- R234. **Rien ne remplace l'existant.** Une tâche déjà posée telle quelle n'a pas de case ; une tâche différente est montrée avec son réglage, case décochée ; une tâche héritée propose sa reprise ; un niveau choisi par l'utilisateur n'est pas proposé à la place.
- R235. **Sans objet.** Une cadence marquée `si: cloud` n'est proposée que si le registre a une action cloud ; iZy OS suggère ainsi ses propres routines (santé des connecteurs, rétention, paquets et rapatriement cloud).
- R236. **Une suggestion n'agit jamais seule.** Rien n'est planifié ni accordé sans `agenticos schedule` ou `agenticos autonomie` lancés après un geste de l'utilisateur. Un manifeste sans `suggestion:` donne un registre identique à l'octet, et la suggestion n'entre jamais dans un run.
