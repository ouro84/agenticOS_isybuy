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
