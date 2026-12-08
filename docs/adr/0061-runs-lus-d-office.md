# ADR-0061 — Runs lus d'office : sondes, maintenance de l'OS et relevés hors de « À relire » et des toasts

Statut : Acceptée · 8 décembre 2026

Issue #217 (M9), grilling du 8 décembre 2026 (décisions dans le corps de l'issue). Complète ADR-0030, ADR-0055 et ADR-0056 (lectures silencieuses), ADR-0048 (toast d'un OK avec résumé) et ADR-0010 (marques de `marks.json`), sans les remplacer.

## Contexte

Les comptes rendus des runs que personne n'a lancés à la main remplissent la boîte « À relire » et font des toasts, alors qu'ils n'apprennent rien quand tout va bien. Sur les 14 jours au 8 décembre : `sante-connecteurs` 28 runs, `prune-runs` 12, `sonde-agenda` 13, et 41 lectures de la to-do restées non lues dans l'historique (silencieuses, mais comptées parmi les non-lus). Seules les lectures des rôles `todo`, `agenda`, `attentes` et `depots` étaient silencieuses, par une règle câblée sur le rôle.

## Décision

### Une règle calculée, sans marque ni champ de manifeste

Un run final est **lu d'office** quand l'une de ces conditions tient, dans cet ordre (`src/runs/autoread.ts`) :

1. `lecture` : lecture silencieuse d'ADR-0030, ADR-0055 et ADR-0056, règle inchangée (OK ou PARTIEL ; OK seul pour `depots`) ;
2. `sonde` : l'instantané d'action déclare `declenche` (ADR-0052), statut `OK`, et aucun départ de `declenchements` n'est en `erreur`, `refuse` ou `invalide` (un `doublon` n'est pas un échec). Une trace de départs mal formée laisse la sonde visible ;
3. `maintenance` : action d'iZy OS lui-même (fournisseur `AgenticOS`), statut `OK` ;
4. `releve` : action `fournit: releves` (ADR-0057), statut `OK`.

Les gestes automatiques (ADR-0047) et les runs lancés par une sonde ne sont jamais lus d'office : ils portent un vrai livrable. Tout autre statut (PARTIEL, PANNE, ECHEC, TIMEOUT, INCONNU, ARRETE) reste visible et garde son toast.

La règle se lit sur le `meta.json` à chaque affichage : elle vaut pour les runs déjà présents, aucune marque n'est écrite, aucun manifeste ne change. L'instantané d'action et `declenchements` sont des données synchronisées ; ils ne décident que de l'affichage et d'un toast, jamais d'une ligne de commande (ADR-0015).

### Effets

- `RunSummary.readAt` vaut la marque d'Arnaud ; sans elle, la fin du run (`endedAt`, sinon `createdAt`) pour un run lu d'office, qui porte alors `autoRead` (la raison). Tout ce qui compte les non-lus (historique, sujet, Accueil, iZy) le voit lu sans changement.
- La boîte CR écarte un run qui porte `autoRead` (remplace l'exclusion de `quietTodo`, qui reste pour « À décider »).
- Toast Windows : aucun, même avec un résumé (exception à ADR-0048). Le worker lance les départs d'une sonde avant le toast, pour qu'un départ en échec le garde.
- Interface : ni toast, ni son, ni réplique d'iZy, ni place dans la synthèse du retour. Dans l'historique, l'infobulle du libellé dit « Lu d'office : <raison> » ; la page du run affiche « Lu d'office ». Aucune puce.

### La marque d'Arnaud l'emporte

« Marquer non lu » sur un run lu d'office écrit `unreadAt` dans `marks.json` (marque du serveur, ADR-0010) : le run redevient non lu et revient dans « À relire », lecture silencieuse comprise. « Marquer lu » efface `unreadAt`. Sur un run hors règle, « Marquer non lu » n'écrit rien de plus qu'avant.

## Conséquences

- La boîte et les toasts ne parlent plus que des runs qui demandent un geste ou qui ont un problème ; une sonde en panne ou dont un départ échoue reste visible.
- Le web ne reçoit pas de signal de fin pour une sonde lue d'office : si un départ échoue après le statut final, la sonde réapparaît dans « À relire » et le toast Windows part, mais il n'y a pas de toast web.
- Ajouter une famille demande de toucher `autoReadReason` et cette ADR ; une option de manifeste a été écartée (zéro configuration voulue).
