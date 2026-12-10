# La procédure d'un fournisseur

iZy OS n'installe que sa coquille. Ce qu'un fournisseur demande en plus (Python, clones du code, jetons, graphes, configuration PO pour AgentPO) reste chez lui (ADR-0001, ADR-0063). Pour que la procédure d'iZy OS l'enchaîne, il livre deux fichiers à un emplacement fixe, à côté de son manifeste :

```text
<fournisseur>/
  .izy-os/
    actions.yaml        manifeste (ADR-0062)
    INSTALL.md          sa procédure : étapes, questions, gestes humains
    Test-Station.ps1    son diagnostic
```

## Le diagnostic du fournisseur

`Test-Station.ps1` suit le même contrat que celui d'iZy OS :

- Windows PowerShell 5.1, fichier en ASCII, lecture seule, aucun secret lu ;
- paramètres : `-IzyOs <racine d'iZy OS>`, et `-AppDesktop` quand le diagnostic est lancé depuis l'app desktop ;
- sortie : un objet JSON `{ "format": 1, "controles": [ … ] }`, chaque contrôle avec `id`, `etat`, `gravite`, `constat` et `correction` éventuelle (`code`, `mode`, `commande`, `dossier`), comme décrit dans [Le diagnostic du poste](01-le-diagnostic-du-poste.md) ;
- code de sortie 0 ou 1 (écart bloquant) ; tout autre code, une sortie illisible ou plus de 5 minutes donnent l'écart `diagnostic-fournisseur-illisible`. Au-delà du délai, le script et tous ses descendants sont tués.

Un `id` fait au plus 64 caractères (lettres, chiffres, `:`, `.`, `_`, `#`, `-`) ; `etat`, `gravite` et `mode` s'écrivent en minuscules, comme listés ; un `code`, en minuscules, chiffres et tirets. La casse compte. Un contrôle hors format est écarté et compté. Le nom du fournisseur doit avoir la forme d'un id (lettres, chiffres, `.`, `_`, `-`, 64 caractères au plus) : sinon son diagnostic n'est pas lancé, et `fournisseur-non-diagnostique` le dit.

## Ce que fait iZy OS

- Il n'appelle le diagnostic que d'un fournisseur chargé : liste explicite de `config.yaml`, ou découvert et accepté. Jamais celui d'un fournisseur en attente, refusé ou écarté : son code ne tourne pas avant l'accord.
- Il préfixe chaque `id` par le nom du fournisseur (`AgentPO:python`) et garde codes et commandes tels quels.
- Il ajoute `<nom>:procedure`, qui dit si `INSTALL.md` et `Test-Station.ps1` sont présents.
- La session suit ensuite l'`INSTALL.md` du fournisseur, jusqu'à ce que ses contrôles soient verts. La mise à jour suit le même enchaînement : sa porte « mise à jour » fait son pull, ses migrations et ses réglages, serveur d'iZy OS arrêté, après la mise à jour d'iZy OS (#50).
- Le fournisseur tient un `CHANGELOG.md` à sa racine, au même format que celui d'iZy OS : `## AAAA-MM-JJ (#n)` et les rubriques « Ajouts », « Changements », « Migration ». `izy-os mise-a-jour verifier` en montre les entrées publiées depuis le commit installé, dans l'avis commun ; le fournisseur reste seul à faire ses migrations.
- Les valeurs de poste du fournisseur s'écrivent par `izy-os config ajouter poste.<fournisseur>.<valeur> <chemin>` ([Les commandes de la procédure](03-les-commandes-de-la-procedure.md)), jamais par une édition de `config.yaml` par la session.
- La procédure du fournisseur nomme, en rendant la main, l'action légère que la fin d'installation fait lancer depuis le dashboard ; elle laisse à iZy OS les routines, les accords et les vrais runs.

AgentPO écrit les siens dans ouro84/agentpo#239.
