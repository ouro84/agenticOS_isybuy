# Le repère et l'étape suivante

- **Le repère** est l'étape « fait » dont l'événement est le plus récent : la fin de son run, ou la date de sa marque. Une étape en cours, à reprendre ou sans objet n'est jamais repère.
- **L'étape suivante** se cherche parmi les successeurs en avant du repère (les étapes qui le citent dans `apres`, plus bas dans la liste). Sans repère, c'est l'entrée du parcours. On parcourt les candidats dans l'ordre de la liste : une étape faite, sans objet, ou une révision sans questions à réviser est traversée (ses propres successeurs deviennent candidats) ; une étape à faire, à reprendre ou en cours est proposée.
- **Principale** : la première étape proposée, en bouton principal. **Secondaires** : les autres, en boutons discrets qui choisissent la station dans la frise. **Retours** : les étapes que le repère rouvre en arrière, avec leur état ; une étape faite s'y relance.
- **Les étapes en cours** sont dites à part, qu'elles soient suivantes ou non, et ne déplacent pas le repère.
- **Fin de chemin.** Sans étape suivante, le bloc dit « Parcours terminé » (toutes les étapes faites ou sans objet) ou « Fin du chemin » (des étapes restent à faire hors du chemin, la frise les montre). Les retours restent proposés.
- **Sujet clos.** La frise reste lisible, états et repère compris, mais en lecture seule : ni principale, ni secondaires, ni retours, ni lancement, ni Rejouer, ni marque. Le bloc dit « Sujet clos ». Pour rouvrir, je repasse `statut` à `actif` dans `sujet.yaml`.

---
[Sommaire](../../guide-utilisateur.md)
