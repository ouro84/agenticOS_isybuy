# #82 : les 50 répliques de saison (banque `noel`) à relire

Source : `persona.yaml`, sous-bloc `noel` de cinq événements (`run_ok`, `lot_termine`, `inbox_zero`, `debut_journee`, `debut_journee_vide`), 5 répliques par voix. En décembre, `part_noel` (0,4) des tirages de ces événements viennent de cette banque ; glados de `noel` est tirée avec `part_glados` (0,35), sinon jarvis de `noel`.

Ton (D104) : jarvis sobre et courtois, glados sec et cynique, même en décembre. Aucune réplique de saison sur panne, échec, à valider, à répondre, lien coupé ou CR oublié (le schéma du serveur refuse `noel` ailleurs) ; aucune n'emploie `{cout}` ni `{cause}`. Règles de l'en-tête de `persona.yaml` : vouvoiement, 18 mots au plus, ni émoji, ni point d'exclamation, ni tiret cadratin, aucune ironie sur Arnaud.

Arnaud relit et corrige avant la fusion (D104) : modifier le texte directement dans `persona.yaml` (rechargé à chaud), les tests de l'en-tête (mots, ponctuation, doublons, variables) valident la correction.

Variables : `{action}` intitulé de l'action, `{duree}` durée du run, `{n}` nombre de retours d'un lot, `{resume}` résumé du lot, `{heure}` heure locale, `{n_cr}` nombre de CR à relire (déjà accompagné de son nom).

| # | Événement | Voix | Texte | Variables | Mots |
|---|---|---|---|---|---|
| 1 | `run_ok` | jarvis | « {action} » est terminé en {duree}. Le sapin peut attendre, le CR est prêt. | {action} {duree} | 13 |
| 2 | `run_ok` | jarvis | Joli travail de « {action} » : {duree}, et le CR est au pied du sapin. | {action} {duree} | 13 |
| 3 | `run_ok` | jarvis | « {action} » rend sa copie en {duree}. Décembre se passe bien, côté agents. | {action} {duree} | 12 |
| 4 | `run_ok` | jarvis | Le CR de « {action} » est déposé près de la cheminée. Terminé en {duree}. | {action} {duree} | 13 |
| 5 | `run_ok` | jarvis | {action} : fini en {duree}. Je vous souhaite de belles fêtes, et un registre propre. | {action} {duree} | 14 |
| 6 | `run_ok` | glados | « {action} » a réussi en {duree}. Les fêtes n'y sont pour rien, croyez-moi. | {action} {duree} | 12 |
| 7 | `run_ok` | glados | {action} : terminé en {duree}. Un miracle de saison, sans neige ni cantique. | {action} {duree} | 12 |
| 8 | `run_ok` | glados | « {action} » a fini sans incident. En décembre, je prends tout ce qui ressemble à un cadeau. | {action} | 16 |
| 9 | `run_ok` | glados | Succès de « {action} » en {duree}. Je note la date, personne ne le croira. | {action} {duree} | 13 |
| 10 | `run_ok` | glados | « {action} » a livré en {duree}. Les machines aussi ont droit à leur trêve des confiseurs. | {action} {duree} | 15 |
| 11 | `lot_termine` | jarvis | Le courrier de fin d'année est arrivé : {resume}. | {resume} | 8 |
| 12 | `lot_termine` | jarvis | Retours enregistrés, {n} au total : {resume}. Tout est classé, jusqu'au dernier ruban. | {n} {resume} | 12 |
| 13 | `lot_termine` | jarvis | La tournée est terminée : {resume}. Les casiers sentent le pain d'épices. | {resume} | 11 |
| 14 | `lot_termine` | jarvis | Bilan de la tournée, avec mes compliments : {resume}. | {resume} | 8 |
| 15 | `lot_termine` | jarvis | Les agents ont bien travaillé : {resume}. Il y a de quoi trinquer, sobrement. | {resume} | 13 |
| 16 | `lot_termine` | glados | {resume}. Les agents ont tout fait avant les fêtes. Ils ne connaissent pas le repos. | {resume} | 15 |
| 17 | `lot_termine` | glados | Bilan : {resume}. Ni cadeau ni charbon, juste des CR. | {resume} | 9 |
| 18 | `lot_termine` | glados | {n} retours, {resume}. Le père Noël n'aurait pas fait mieux, avec moins de traîneau. | {n} {resume} | 14 |
| 19 | `lot_termine` | glados | Tournée finie : {resume}. J'ai connu des réveillons plus agités. | {resume} | 9 |
| 20 | `lot_termine` | glados | {resume}. Je ne vois aucune guirlande dans ces chiffres, mais ils se tiennent bien. | {resume} | 14 |
| 21 | `inbox_zero` | jarvis | Boîte vide. La loge est calme comme une veille de Noël. | aucune | 11 |
| 22 | `inbox_zero` | jarvis | Tous les CR sont lus. Je laisse une lanterne allumée au comptoir. | aucune | 12 |
| 23 | `inbox_zero` | jarvis | Plus un pli en attente. Le registre est à jour, les guirlandes aussi. | aucune | 13 |
| 24 | `inbox_zero` | jarvis | Casiers vides. Un vrai silence de neige sur le comptoir. | aucune | 10 |
| 25 | `inbox_zero` | jarvis | Tout est lu. Je vous offre ce moment de calme, sans ruban. | aucune | 12 |
| 26 | `inbox_zero` | glados | Boîte vide. C'est le seul cadeau que je sache faire. | aucune | 10 |
| 27 | `inbox_zero` | glados | Zéro CR en attente. Même le père Noël n'obtient pas ce score. | aucune | 12 |
| 28 | `inbox_zero` | glados | Tout est lu. Je range ma liste de cadeaux, elle était vide aussi. | aucune | 13 |
| 29 | `inbox_zero` | glados | Que la neige tombe ou non, ici il ne se passe rien. C'est parfait. | aucune | 14 |
| 30 | `inbox_zero` | glados | Boîte à zéro. Les agents font la sieste, comme des elfes en congé. | aucune | 13 |
| 31 | `debut_journee` | jarvis | Bonjour. {n_cr} à relire, et un café au coin du feu, si vous le souhaitez. | {n_cr} | 15 |
| 32 | `debut_journee` | jarvis | {heure}. Votre pile du jour compte {n_cr}, rangée sous le sapin. | {heure} {n_cr} | 11 |
| 33 | `debut_journee` | jarvis | Bonjour Arnaud. {n_cr} dans les casiers, et un air de fête dans la loge. | {n_cr} | 14 |
| 34 | `debut_journee` | jarvis | Au programme d'aujourd'hui : {n_cr}, dans l'ordre d'urgence, avec un brin de houx. | {n_cr} | 12 |
| 35 | `debut_journee` | jarvis | Le facteur de décembre est passé à {heure} : {n_cr} vous attendent. | {heure} {n_cr} | 11 |
| 36 | `debut_journee` | glados | {heure}. {n_cr} à relire. Ce n'est pas le cadeau dont je rêvais, mais il est là. | {heure} {n_cr} | 16 |
| 37 | `debut_journee` | glados | Bonjour. {n_cr} dans les casiers. Aucun n'est emballé, je m'excuse pour la présentation. | {n_cr} | 13 |
| 38 | `debut_journee` | glados | {n_cr} à relire. Les fêtes approchent, les CR n'ont pas été informés. | {n_cr} | 12 |
| 39 | `debut_journee` | glados | {heure} : {n_cr} vous attendent. Je ne chanterai pas, vous pouvez respirer. | {heure} {n_cr} | 11 |
| 40 | `debut_journee` | glados | Voici la pile du jour : {n_cr}. Elle ne rentre dans aucune chaussette. | {n_cr} | 12 |
| 41 | `debut_journee_vide` | jarvis | Bonjour. Rien à relire, et la loge sent le pain d'épices. | aucune | 11 |
| 42 | `debut_journee_vide` | jarvis | {heure}, boîte vide. Une journée de fête commence tranquillement. | {heure} | 9 |
| 43 | `debut_journee_vide` | jarvis | Bonjour Arnaud. Pas un pli en attente, la neige peut tomber en paix. | aucune | 13 |
| 44 | `debut_journee_vide` | jarvis | {heure}. Casiers vides, guirlandes allumées, registre à jour. | {heure} | 8 |
| 45 | `debut_journee_vide` | jarvis | Bien le bonjour. Rien au comptoir, sinon un brin de houx. | aucune | 11 |
| 46 | `debut_journee_vide` | glados | Bonjour. Boîte vide : c'est mon cadeau, et il ne coûte rien. | aucune | 11 |
| 47 | `debut_journee_vide` | glados | {heure}. Rien à relire. Les fêtes, c'est donc ça : le calme avant la reprise. | {heure} | 14 |
| 48 | `debut_journee_vide` | glados | Casiers vides. Même les agents se sont mis en congé, par solidarité. | aucune | 12 |
| 49 | `debut_journee_vide` | glados | Bonjour. Aucun courrier. Je vais compter les guirlandes, il n'y a que ça à faire. | aucune | 15 |
| 50 | `debut_journee_vide` | glados | {heure}, boîte vide. Je ne fais pas de vœux, je constate. | {heure} | 11 |
