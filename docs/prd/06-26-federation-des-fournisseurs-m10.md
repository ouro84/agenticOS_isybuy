# 6.26 La fédération des fournisseurs (M10)

Chaque poste déclare ses fournisseurs ou accepte ceux qu'il découvre ; le code n'en cite plus aucun (#11, ADR-0062, grilling du 8 décembre 2026).

- R215. **Liste explicite.** La clé `providers` de `config.yaml` liste des chemins absolus de manifestes ; chacun se charge sans autre accord. La liste est bornée à 32 chemins et dédoublonnée.
- R216. **Découverte.** La clé `providerRoots` (défaut : le dossier parent de la racine du code) désigne les dossiers où l'OS lit `<dossier>/*/.agenticos/actions.yaml`, un seul niveau, nom fixe. La découverte est refaite à chaque relecture du registre.
- R217. **Accord.** Un fournisseur découvert ne charge qu'accepté ; avant, ses actions n'existent pas et seul son manifeste est lu (256 Ko, aucun include suivi). L'accord tient pour le couple nom + dossier : un autre dossier du même nom le redemande, une évolution du manifeste non.
- R218. **Geste et état.** L'écran Actions montre un encart « Fournisseurs à accepter » avec les actions et outils déclarés ; « Accepter » et « Refuser » passent par `agenticos fournisseur accepter|refuser --dossier`, seul écrivain de `state/fournisseurs.json`. Le refus se défait par « Accepter ».
- R219. **Doublons et ids.** Même nom vu deux fois : la liste explicite gagne, puis un découvert accepté (entre deux découverts acceptés, le premier dans l'ordre alphabétique des dossiers) ; un découvert en attente ou refusé ne masque jamais un accepté ; la copie écartée est affichée avec sa raison. Les ids d'action restent globaux, sans préfixe ; un id en double garde la première déclaration.
- R220. **Fournisseur absent ou cassé.** Dossier introuvable ou manifeste invalide : avertissement visible, actions retirées, le reste charge. Un `fournisseurs.json` illisible n'est jamais écrasé et la santé le signale.
- R221. **Un seul registre.** Le serveur et `agenticos run` lisent le même registre. Une tâche planifiée qui vise l'action d'un fournisseur non accepté ou absent finit comme une action inconnue, et la santé la signale (`planificateur:action-inconnue:<tâche>`).
- R222. **Dérive chez le fournisseur.** Le bloc `drift` se déclare dans le manifeste d'un fournisseur chargé (explicite ou découvert accepté), ses dossiers résolus par rapport à ce manifeste ; un manifeste inclus par `include:` garde l'avertissement. Le registre du code ne porte plus de `drift`.
