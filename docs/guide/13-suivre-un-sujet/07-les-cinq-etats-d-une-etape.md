# Les cinq états d'une étape

Le serveur calcule l'état de chaque étape ; le dernier run de l'action de l'étape fait foi (les runs du sujet, explicites et déduits ; les ambigus ne comptent pas). Un run de suite plus récent prend la place du précédent : un `OK` après un `A_VALIDER` rend l'étape faite.

| État | Quand | Rappel |
|---|---|---|
| à faire | ni run ni marque | |
| en cours | le dernier run est `EN_COURS`, file comprise | |
| fait | `OK` ; `PARTIEL` ; `A_VALIDER` dont les propositions ne sont pas refusées | « partiel », « propositions à décider » |
| à reprendre | `ECHEC`, `TIMEOUT`, `ARRETE`, `PANNE`, `INCONNU` ; `A_REPONDRE` ; `A_VALIDER` dont les propositions sont refusées ; révision rouverte | « dernier run en échec », « questions à répondre », « propositions refusées », « révision rouverte » |
| sans objet | marque « Sans objet » | |

Un jalon est « à faire » tant qu'il n'est pas marqué. Un `A_REPONDRE` classé reste « à reprendre » : si le travail est clos, je marque l'étape « fait ».

---
[Sommaire](../../guide-utilisateur.md)
