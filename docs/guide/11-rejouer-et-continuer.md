# Rejouer et Continuer

Deux façons de relancer depuis le détail d'un run (ADR-0012), dans la barre de gestes, au-dessus du compte rendu. « Rejouer » y est le bouton principal quand le run n'a pas abouti (partiel, panne, échec, arrêté, délai dépassé, statut inconnu) ; ailleurs, c'est un bouton secondaire, à côté de « Continuer ».

Rejouer relance l'action avec les mêmes valeurs de paramètres et le même modèle choisi au lancement (s'il y en a eu un), en lisant le registre tel qu'il est aujourd'hui. Si le manifeste a changé depuis, la consigne peut donc être différente. Le nouveau run porte la puce « relance ». Rattaché à un sujet, il reprend aussi les pièces jointes choisies pour le run d'origine (voir « Lancer une action »).

Continuer envoie une nouvelle consigne dans la même session Claude. On tape la consigne dans « Consigne de la suite » (`Ctrl+Entrée` envoie, `Échap` ferme) puis « Lancer la suite ». La suite garde le dossier de travail du run d'origine, mais prend les outils et les dossiers en plus du manifeste tel qu'il est au moment où elle part (ADR-0022). Un droit oublié se corrige donc dans le manifeste, puis « Continuer » le donne à la suite sans perdre la session ; un droit retiré est perdu. En ligne de commande, la consigne vient de `--prompt-file` ou de l'entrée standard (64 Ko au plus).

Le bouton « Continuer » est grisé, avec sa raison, quand :

- le run n'est pas fini, ou n'est pas un run `claude` ;
- il n'a pas de session, ou vient d'un autre PC ;
- son dossier de travail a disparu ou changé, ou son action a été retirée ;
- la session Claude n'existe plus (elle expire au bout de 30 jours).

Dans tous ces cas, Rejouer reste possible. Une seule suite à la fois par run d'origine. Un run qui a une suite sort de « À relire ». Le coût affiché pour une suite est le coût rapporté moins celui du parent.

Une suite reprend les pièces jointes choisies pour le run d'origine, comme son sujet. Elle ne prend que les dossiers en plus écrits en dur dans le manifeste, jamais un dossier `{{param}}`. Continuer un `specs-reader-dossier` repart donc sans l'accès direct au dossier choisi au lancement (le CLI l'annonce).

---
[Sommaire](../guide-utilisateur.md)
