# Pièces jointes

Le panneau Documents porte aussi mes pièces jointes : des fichiers que j'ajoute moi-même (cahier des charges, export, verbatims) et des liens. Elles forment le groupe **Déposés et liens**, en tête du panneau : la liste d'abord, puis la zone de dépôt. Les liens sont rangés dans `sujet.yaml` ; les fichiers dans le dossier `sujets\<id>\pj\`. Sans pièce, le groupe dit « Aucun document déposé ni lien pour l'instant. »

**Déposer un fichier.** Je glisse le fichier sur la zone en pointillés, sous la liste, ou je clique « choisis-le » et je le prends dans la fenêtre. Un fichier fait 25 Mo au plus ; au-delà, le refus arrive avant l'envoi. Les exécutables et les scripts sont refusés (`.exe`, `.bat`, `.ps1`, `.js`, `.vbs`, `.msi`, `.lnk`, `.docm`, `.xlsm`, `.iso`, et quelques autres : la liste complète est dans `src/subjects/attachments.ts`). Le refus s'écrit sous la zone, avec sa raison. Un fichier déposé porte la marque « venu d'Internet », comme un téléchargement : Word, Excel et PowerPoint l'ouvrent en mode protégé. Un nom déjà pris (la casse ne compte pas) reçoit le suffixe `-2`, puis `-3`, jusqu'à `-99` : rien n'est jamais écrasé. Le nom est nettoyé : les caractères interdits par Windows deviennent `-`, un nom réservé (`con`, `nul`, `com1`…) reçoit un `_` devant, et 120 caractères au plus sont gardés, extension comprise.

**Ajouter un lien.** « Ajouter un lien » ouvre un formulaire : l'adresse, et un titre facultatif. Le lien rejoint les `documents` de `sujet.yaml`, sans toucher aux autres lignes. Une adresse déjà présente est refusée ; 50 documents au plus.

**Ouvrir, afficher, aperçu.** Le nom d'une pièce ouvre son aperçu quand le type le permet (`.md`, `.txt`, `.json`). « Ouvrir dans l'application » et « Afficher dans l'explorateur » suivent les règles des fichiers produits. Un `.html` s'affiche dans l'explorateur, mais ne s'ouvre pas depuis iZy OS. Une pièce d'un type non ouvrable reste listée, grisée, avec sa raison : ses boutons sont indisponibles, pas retirés.

**Afficher le dossier.** Le bouton « Afficher le dossier », au pied du groupe, ouvre `pj\` dans l'explorateur. Il n'apparaît qu'une fois le dossier créé, c'est-à-dire après la première pièce.

**Retirer une pièce.** iZy OS n'a pas de bouton pour cela. Je supprime le fichier dans `pj\` (le pied du groupe le rappelle dès qu'un fichier est déposé), ou je retire la ligne du lien dans `sujet.yaml`. La liste relit le dossier : la pièce disparaît au prochain affichage.

**Sujet clos.** Un sujet clos n'accepte plus de pièce : la zone de dépôt et « Ajouter un lien » ne s'affichent pas. Les pièces restent visibles et ouvrables.

**En ligne de commande.** `agenticos sujet attach --fichier=<chemin> [--nom=<nom>] [--] <id>` copie un fichier ; `agenticos sujet attach --url=<url> [--titre=<texte>] [--] <id>` ajoute un lien. Une seule des deux options. La sortie est `Pièce jointe ajoutée : <nom>` (code 0). Un refus part sur la sortie d'erreur, « Ajout impossible : <raison> » (code 2) ; un verrou non obtenu donne le code 1. `--nom` sert quand la source porte un nom temporaire ; sans lui, c'est la base du nom de `--fichier`.

Un agent ne reçoit que les pièces que je coche au lancement (voir « Lancer une action »). Ce qu'il en reçoit est décrit dans [le format du manifeste](../14-declarer-une-action/00-declarer-une-action.md#pièces-jointes-et-contexte_sujet).

---
[Sommaire](../../guide-utilisateur.md)
