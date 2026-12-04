# À quoi ça sert

Avant iZy OS, chaque agent se lançait à sa façon (session Claude Code, script PowerShell, tâche planifiée, déclencheur claude.ai) et rangeait ses sorties à sa façon. Deux conséquences : personne ne voyait qu'un run avait échoué, et les comptes rendus étaient dispersés sans que rien dise lequel restait à lire.

iZy OS pose par-dessus un registre des actions, un lanceur, un historique et un dashboard. Tout tient dans une boucle :

1. lancer une action ;
2. suivre le run en direct ;
3. relire le compte rendu (CR) ;
4. valider, ou relancer.

Lancer passe par le dashboard (formulaire ou palette) ou par la ligne de commande `agenticos run`. Les deux utilisent le même CLI (ADR-0002), donc un run lancé d'un côté se retrouve de l'autre. Valider, c'est marquer un CR comme lu, répondre à l'agent par « Continuer », ou accorder une écriture qu'il propose.

---
[Sommaire](../guide-utilisateur.md)
