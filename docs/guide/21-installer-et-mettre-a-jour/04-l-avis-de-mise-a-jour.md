# L'avis de mise à jour

iZy OS me dit lui-même qu'une nouvelle version est publiée, pour lui ou pour un fournisseur (AgentPO). Je n'ai pas besoin qu'on me prévienne (#225, ADR-0069).

## La pastille

Quand une mise à jour attend, une pastille apparaît dans la barre haute, juste avant iZy, sur tous les écrans :

- **« Mise à jour »**, en sarcelle : une version plus récente est publiée.
- **« Mise à jour »**, en orange : une version plus récente est publiée et elle annonce une migration, c'est-à-dire des gestes à faire sur mon poste.
- **« Redémarrage »** : la mise à jour est tirée, mais le serveur sert encore l'ancienne version. La procédure n'est pas allée au bout.
- **« À finir »** : le serveur sert déjà la nouvelle version, mais la procédure n'a pas fini (une migration ou une procédure reste à faire). Recoller la phrase du panneau la reprend où elle s'était arrêtée.

La pastille reste tant que la mise à jour n'est pas faite. Elle ne clignote pas et ne se masque pas. Aucune notification Windows ne l'accompagne : une mise à jour n'est jamais urgente, je la fais quand je veux. Dans une fenêtre étroite, il ne reste que son pictogramme ; son nom s'affiche au survol.

## Le panneau

Un clic sur la pastille ouvre le panneau :

- en tête, la date de la dernière vérification réussie et le bouton **Vérifier maintenant** ;
- pour chaque dépôt à mettre à jour, le nombre de commits à tirer, puis, pour chaque livraison nouvelle du journal des versions, sa date, son numéro et sa phrase de résumé ;
- chaque **migration** en entier, dans un encart orange : ce sont les gestes que la procédure m'annoncera un par un, en attendant mon accord pour chacun ;
- si j'ai modifié des fichiers dans un dépôt, leur nombre : la procédure s'arrêtera pour me demander quoi en faire ;
- une ligne pour chaque dépôt à jour ;
- en pied, la phrase à coller dans Claude Code, avec un bouton **Copier**.

La palette de commandes (Ctrl K) offre aussi **Vérifier les mises à jour** : elle ouvre le panneau et lance une vérification, même quand la pastille est éteinte.

## Mettre à jour

L'avis ne met rien à jour. Je copie la phrase du panneau, par exemple :

```text
Lis %USERPROFILE%\izy\izy-os\INSTALL.md en entier, puis suis-le pas à pas.
```

Je la colle dans une session Claude Code (onglet Code de l'app desktop, ou CLI). La session suit la porte « mise à jour » de la procédure ([Mettre à jour](00-installer-et-mettre-a-jour.md#mettre-à-jour)). Elle me montre ce qui change, demande mon accord, fait les migrations, puis met à jour iZy OS et ses fournisseurs sans toucher à mes runs ni à mes sujets. Quand le serveur redémarre sur la nouvelle version, la pastille s'éteint d'elle-même dans la demi-minute, sans recharger la page.

## Quand le serveur vérifie

- Une demi-minute après son démarrage, puis une fois par jour. La clé `updateCheckHours` de `config.yaml` règle cet intervalle en heures, de 1 à 168 ; `0` coupe l'avis, par exemple sur un serveur de développement.
- **Vérifier maintenant** relance une vérification tout de suite, au plus une fois par minute.
- La vérification interroge GitHub par `git fetch`, sans jamais modifier mes fichiers : elle met seulement à jour ce que git sait du dépôt distant. Elle ne gêne aucun run.

## Sans réseau

Si GitHub ne répond pas (poste hors ligne, connexion git expirée), rien ne s'affiche de plus. L'avis garde ce que la dernière vérification réussie a vu, et le panneau dit la raison du dernier échec, en une ligne. Si la connexion git a expiré, il suffit de lancer un `git fetch` dans le dossier d'iZy OS depuis un terminal Windows : git redemande la connexion.

## Quand il n'y a pas d'avis

Certains dossiers n'allument jamais la pastille ; le panneau, ouvert depuis la palette, dit pourquoi :

- une branche qui a des commits que le dépôt distant n'a pas (un dossier de développement) ;
- une branche qui ne suit aucune branche distante ;
- un dossier qui n'est pas un clone git, ou un dépôt où une commande git échoue.
