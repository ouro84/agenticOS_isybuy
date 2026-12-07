# La liste des sujets (`/sujets`)

En tête, le titre, le compte (« 7 actifs, 3 clos ») et, à droite, le bouton **« Nouveau sujet »** ([Créer un sujet](01-creer-un-sujet.md#créer-un-sujet)). Puis la recherche et les filtres, et le panneau **Actifs**, les plus récents d'abord. Une ligne par sujet : le titre, qui ouvre la page du sujet, et dessous ses pastilles de lien :

- une pastille par **clé Jira**, qui ouvre le ticket dans un nouvel onglet quand `jiraBrowseUrl` est réglée dans la [configuration](../17-configuration-par-utilisateur.md#configuration-par-utilisateur) (sinon la clé reste du texte) ; une clé portée par plusieurs sujets porte un sablier ;
- **Notion**, qui ouvre la page Notion du sujet, ou **« sans Notion »** en pointillés pour un sujet local ;
- **« Suivi · −39 % »** quand une livraison du sujet est suivie : l'écart des sessions de la dernière semaine à la référence, avec une flèche de tendance. Elle ouvre l'[écran de suivi](22-le-suivi-post-livraison.md#le-suivi-post-livraison).

Viennent ensuite l'**étape courante** (son nom et son état ; un tiret s'il n'y en a pas), les raisons « à reprendre » s'il y en a, le dernier run (statut et heure de début) et le nombre de runs. L'étape courante est celle où je reprends : l'étape principale proposée sur la page du sujet ; à défaut, l'étape en cours ; à défaut, le repère (la dernière étape faite), pour un sujet clos ou en fin de chemin. Les sujets **Clos** sont repliés dessous, sur une ligne qui dit leur nombre ; un filtre qui les retient les déplie. Tout en bas, **« Proposer depuis Notion »** replie la [to-do Notion](21-to-do-notion.md#to-do-notion). En tête, un encadré signale les fichiers illisibles et les clés Jira portées par plusieurs sujets.

## Chercher et filtrer

Au-dessus de la liste, une barre :

- **Recherche** : le titre, l'identifiant ou une clé Jira, sans tenir compte des majuscules ni des accents, 100 caractères au plus. Échap vide le champ.
- **Filtres** : un bouton qui déplie un panneau sous la barre, sans voile sur la page. Quatre réglages :
  - **Statut** : Actifs, Clos ou Tous, avec le nombre de sujets sur chaque choix ;
  - **Parcours** : Tous, ou un parcours du registre ;
  - **Étape courante** : proposée seulement après le choix d'un parcours (« Toutes les étapes » par défaut) ;
  - **À reprendre** : une bascule qui ne garde que les sujets avec une raison (voir plus bas).

Le chiffre sur le bouton compte les réglages actifs, jamais la recherche. Échap ou « Fermer » referme le panneau.

Les filtres actifs apparaissent en puces sous la barre (« Parcours : … », « Étape : … », « À reprendre »). Un clic sur une puce la retire ; retirer le parcours retire aussi l'étape. « Réinitialiser les filtres » remet tout à zéro. Une ligne compte les résultats : « 3 sujets affichés sur 12 ». Si rien ne correspond, la liste dit : « Aucun sujet ne correspond à « … » avec ces filtres. », avec un bouton pour tout effacer.

L'adresse reflète les filtres : `/sujets?statut=actif&parcours=produit&etape=refinement&q=facturation&reprendre=1`. Les paramètres suivent cet ordre et n'apparaissent que s'ils sont remplis. Recharger la page garde le filtre, et je peux le garder dans un favori. Une valeur mal écrite dans l'adresse est ignorée, puis retirée au changement suivant ; un parcours inconnu garde la liste vide, avec sa puce. Chaque changement remplace l'adresse sans ajouter d'entrée à l'historique du navigateur.

## « À reprendre »

Un sujet est « à reprendre » quand quelque chose attend une décision de ma part, ou quand un run a échoué sans être relancé. Chaque raison s'écrit sur la ligne du sujet :

| Ce que je lis | Ce que ça veut dire |
|---|---|
| « 3 questions à répondre » | un run a posé des questions que je n'ai pas encore classées ni envoyées à une autre action |
| « 2 propositions à valider » | un run attend mes décisions sur ses propositions |
| « révision à valider » | une révision de spec, reçue d'un autre run, attend ma validation |
| « Recette en échec, sans rejeu » | le dernier run de cette étape a échoué ; « en panne » pour une panne, « hors délai » pour un délai dépassé |

La raison disparaît quand je relance l'action (un run plus récent, même en cours, la remplace), quand je décide des propositions, quand je classe les questions ou les envoie à une autre action, ou quand je marque l'étape « fait » ou « sans objet ». Un run déjà continué ne compte plus. Un sujet clos n'a jamais de raison.

Ne sont pas « à reprendre » : un compte rendu que je n'ai pas lu, une étape prête à lancer, un run arrêté, une proposition refusée. La ligne écrit au plus 3 raisons, puis « + N autres » ; le calcul en garde 20 par sujet au plus, les plus récentes d'abord.

---
[Sommaire](../../guide-utilisateur.md)
