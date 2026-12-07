# Run (`/runs/:id`)

L'écran dépend du run : en direct tant qu'il tourne, terminé ensuite. Le passage de l'un à l'autre se fait tout seul, sans onglet à choisir.

**Plusieurs runs en parallèle.** Dès qu'un autre run tourne ou attend en file, une rangée « En cours » apparaît tout en haut de l'écran : un onglet par run, dans l'ordre de lancement (la file à la fin, avec son rang), le run affiché encadré en bleu. Un clic sur un onglet ouvre ce run. La rangée suit les départs et les fins sans rechargement, et reste là depuis un run terminé tant que d'autres tournent.

**En direct.** En haut, la barre du run : statut, titre, paramètres (deux au plus), heure de lancement et sujet, chrono et bouton « Arrêter ». Dessous, la dernière action dite en clair (« Lit le ticket IDT-15798 dans Jira », « Écrit un fichier », « Lance un script ») et une jauge fine du délai, avec sa légende (« 12 min sur 45 · délai à 15:40 »). Tant que claude n'a envoyé aucun événement, la dernière action laisse place à « Démarrage · L'agent démarre », avec le temps écoulé : chargement des plugins et des serveurs MCP, 3 à 15 s sur un poste calme. Au-delà de 30 s, la ligne passe en ambre, « plus long que d'habitude : poste chargé, ou autres sessions de claude ouvertes ». Quand l'agent ne donne plus signe de vie depuis plus de 5 min, une alerte s'ajoute dans la barre : « Aucun signe de l'agent depuis plus de 5 min », avec l'heure du dernier. Un run en file affiche à la place « En attente d'une place » avec son rang.

Puis **Ce que dit Claude** : les messages de l'agent, en bulles, du plus ancien au plus récent ; les huit derniers sont visibles, « Afficher les n lignes plus anciennes » ouvre le reste. Les appels d'outils n'y sont pas, sauf un appel en erreur ou refusé : il reste dans le fil, en une ligne, avec « Approfondir », qui ouvre les détails techniques et met le focus sur cet appel. Si le flux se coupe, l'écran se reconnecte seul.

Tout en bas, un seul repli, **Détails techniques**, fermé par défaut. Sa ligne de titre résume : en direct, le nombre d'étapes et d'appels d'outils, dont ceux en erreur ; à la fin, la durée, le coût et le nombre d'étapes. Ouvert, il donne :

- trois ou quatre compteurs : « Étapes » (dont les messages), « Dernier signe » (en direct seulement), « Outils appelés » (le total et les trois familles les plus appelées), « Démarrage » (durée et modèle) ;
- le journal des appels d'outils (à la fin, « Étapes du run », messages de l'agent compris) : heure, outil et famille, argument, « ok » ou « erreur », du plus récent au plus ancien. Il garde les 2 000 dernières étapes ; pour un script, ce sont les lignes brutes ;
- la fiche technique : action, fournisseur, runner, déclencheur ou exécution cloud, délai accordé, durée, coût (avec le coût de chaque modèle quand des sous-agents en ont utilisé un autre), modèle, préparation, démarrage, session ;
- les métadonnées du CR, les relances, et le transcript brut (ou la date de sa purge).

Dans la colonne de droite : la **Fiche**, réduite à ce qui sert à relire (paramètres, sujet, début, lignée, état de lecture), les fichiers produits et la carte iZy (au travail, avec sa tablette et une réplique).

**Terminé.** En haut, le bandeau « Run terminé » (« Run arrêté » pour un ARRETE) : iZy dans l'état du statut, le tampon, posé une fois, le libellé du run et l'heure de fin, une réplique d'iZy (avec, à la ligne et en gras, la phrase de résultat de l'agent), la cause quand elle apporte quelque chose, et, pour une relance, « Rejoue un run PANNE de 11:05 → OK à 11:09 ». Quand la décision est déjà prise, le tampon la dit au lieu du statut : « Validé le 4 déc. », « Refusé le 4 déc. », « Répondu le 7 déc. », ou « Classé le 7 déc. » pour des questions classées sans réponse. Des permissions refusées pendant le run donnent une ligne sous la cause ; si des propositions attendent, elle porte « Autoriser et continuer », qui mène aux propositions.

Puis, dans l'ordre : ce qui attend une décision (les questions d'un A_REPONDRE, les pièces proposées par une collecte, voir « Collecter le contexte d'un sujet », les propositions d'un A_VALIDER ; sur un autre statut, les questions viennent après les propositions), la barre de gestes, le **Compte rendu** (voir « Relire un compte rendu »), le panneau « Déclenchements » sur le run d'une sonde (voir « La sonde d'événements »), les suites, et les détails techniques repliés. À droite, la Fiche réduite puis les fichiers produits (voir « Les fichiers produits d'un run »), visibles en haut d'écran même sur un long CR.

La **barre de gestes** reste collée sous la barre haute pendant la lecture du CR, et le quitte avec lui. Son bouton principal suit le statut : « Valider les propositions (n) » sur un A_VALIDER qui attend (il mène aux cases des propositions), « Répondre » sur un A_REPONDRE qui attend (il mène aux questions), « Rejouer » sur un run partiel, en panne, en échec, arrêté ou hors délai ; sinon « Marquer lu », puis « Terminé », qui ramène à la liste des runs. « Rejouer », « Continuer » et « Envoyer à… » restent à côté, en boutons secondaires ; un bouton indisponible garde sa place et dit pourquoi. Un run fini est marqué lu après 1,5 seconde d'affichage ; « Marquer non lu », dans la Fiche, le remet dans « À relire ».

---
[Sommaire](../../guide-utilisateur.md)
