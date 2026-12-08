# 6.25 Les runs lus d'office (M9)

Les sondes, la maintenance d'iZy OS et les relevés réussis ne remplissent plus « À relire » ni les toasts (#217, ADR-0061, grilling du 8 décembre 2026).

- R211. **Règle.** Un run final est lu d'office s'il est une lecture silencieuse réussie (règle de R183 et R196 inchangée), ou, en `OK` seulement, une sonde (action qui déclare `declenche`) sans départ en `erreur`, `refuse` ou `invalide`, une action d'iZy OS lui-même, ou une action `fournit: releves`. Un geste automatique et un run lancé par une sonde ne le sont jamais. La règle se calcule à l'affichage, vaut pour les runs déjà présents, n'écrit aucune marque et ne demande aucune clé de manifeste.
- R212. **Effets.** Un run lu d'office n'entre pas dans « À relire », ne fait ni toast Windows (même avec un résumé) ni toast web, ni son, ni réplique d'iZy, et ne compte pas parmi les non-lus. Tout autre statut reste visible et garde son toast.
- R213. **Marque d'Arnaud.** « Marquer non lu » sur un run lu d'office le rend non lu et le remet dans « À relire » ; « Marquer lu » rétablit la lecture.
- R214. **Affichage.** Dans l'historique, le run s'affiche lu ; l'infobulle de son libellé dit « Lu d'office » et la raison. La page du run affiche « Lu d'office ». Aucune puce nouvelle.
