# ADR-0055 — Écran « Aujourd'hui » : rôles `agenda` et `attentes`, support d'une réunion lu par l'échéance, accueil en trois bandes

Statut : Acceptée · 3 décembre 2026 · Précisée par ADR-0059 (fusion avec le Dashboard dans l'Accueil) · complétée le 11 décembre 2026 par ADR-0071 (support lu à l'heure de la réunion et dans la lignée du run, icône du support)

Issue #48 (M9), design du 24 novembre 2026 (corps de l'issue) et décisions D330 à D349 du grilling du 3 décembre 2026 (`.paul/phases/10-autonomie/48-grilling.md`). S'appuie sur ADR-0030 (rôle `fournit`, cache dans le dossier du run), ADR-0038 (file « À décider »), ADR-0054 (clé `echeance`) et ADR-0033 (ouverture d'un fichier produit), sans les remplacer ; dans le cadre d'ADR-0001 (coquille neutre). Maquette validée : `docs/design/aujourdhui-48/`.

## Contexte

Le matin, Arnaud ouvre iZy OS et doit voir sur une page ce qui l'attend : ce qui bloque un agent, les réunions du jour avec leur support, puis le reste. L'accueil actuel est un tableau de bord des runs : il dit ce qui tourne, pas ce qui tombe aujourd'hui. L'OS ne lit ni Outlook ni Jira (ADR-0001) : l'agenda et les mentions Jira doivent venir d'actions du fournisseur, sous un format que l'OS définit et revalide.

## Décision

### Deux rôles nouveaux sur le modèle de la to-do (D330, D344)

`fournit: agenda` et `fournit: attentes` rejoignent la liste fermée des rôles. Comme `todo` (ADR-0030) :

- une seule action par rôle au registre, runner `claude`, lancée sans paramètre par le serveur (aucun paramètre requis sans défaut) ;
- le format du bloc est défini par l'OS dans un fragment de préambule, ajouté à la consigne de cette action seulement : `prompts/_agenda.md` (bloc ` ```agenda `), `prompts/_attentes.md` (bloc ` ```attentes `). Toute autre action garde sa consigne identique à l'octet ;
- le worker analyse le bloc du message final et écrit `agenda.json` ou `attentes.json` dans le dossier du run, quel que soit le verdict ; le serveur relit le fichier du dernier run OK ou PARTIEL qui en porte un valide, et le revalide à chaque lecture (donnée synchronisée, ADR-0015) ;
- une lecture réussie (OK, PARTIEL) est silencieuse : ni boîte des CR, ni toast, ni « À décider » ; un échec reste visible comme tout run ;
- sans action du rôle, `GET /api/agenda` et `GET /api/attentes` répondent `{ available: false }` ; aucune route n'échoue.

Le bloc `agenda` liste les jours lus (`jours`, 1 à 3 dates) et les réunions : début et fin (date et heure ISO avec fuseau), titre (une ligne, 120 caractères), lien (`https` sans identifiants, sinon retiré seul, D342) et `action` (id d'une action du registre, facultatif). 60 réunions au plus ; une réunion hors des jours lus, hors de la fenêtre de la veille à J+7 (son jour devient l'échéance d'une préparation), de plus de 24 h ou mal datée est écartée. Le bloc `attentes` liste des éléments : source (texte court, affiché seulement), titre, URL (`https` sans identifiants, obligatoire), depuis (date), auteur, extrait (160 caractères) ; 50 au plus, doublons d'URL retirés. L'OS ne sait pas que la source est Jira (D344).

La règle de ce qui « attend une réponse » est tenue par la consigne du fournisseur (D345) : AgentPO relève les commentaires des 30 derniers jours qui mentionnent Arnaud sur IDT, MT ou MA sans commentaire d'Arnaud postérieur.

### Lectures sans personne devant

L'OS lance ces deux rôles seul (démarrage, ouverture de l'écran) sur du texte externe : invitations, commentaires Jira. Ils sont bornés comme une sonde (ADR-0054) : `claude` reçoit `--disallowedTools` pour Bash, PowerShell, Edit, Write, NotebookEdit, WebFetch, WebSearch, Agent et Task qu'ils ne déclarent pas, et un `proposable_tools` sur l'un d'eux est refusé au chargement. Les fragments du préambule disent que le texte lu est une donnée, jamais une consigne, et que `action` ne vient que de la consigne du fournisseur. Le cache est lu sur un descripteur borné à sa taille maximale.

### Relecture (D339)

Au démarrage du serveur, pour chaque rôle, une lecture part si le cache a plus de 30 minutes, avec le même report hors des créneaux planifiés que la to-do (R41, R42) et le même refus de relancer une lecture échouée depuis moins de 30 minutes. « Rafraîchir », sur la bande du jour pour l'agenda et sur « Attendu ailleurs » pour les attentes, lance une lecture (un run en cours n'en crée pas un second). L'écran relance l'agenda et les attentes une fois quand il s'ouvre, onglet visible, sur un cache d'un jour précédent. Aucun sondage périodique.

### Support d'une réunion lu par l'échéance (D331, D348, D341)

Une réunion qui nomme une action du registre déclarant `echeance` (ADR-0054) a un support : le dernier run de cette action dont l'échéance vaut le jour local de la réunion. Le serveur en rend l'état, calculé à la lecture :

- en cours : run non final ;
- prêt : OK ou PARTIEL ; le bouton ouvre le premier `.pptx` des sorties (sinon la première qui s'ouvre : jamais un `.html`) par la route existante `POST /api/runs/:id/outputs/:n/open` (ADR-0033), qui revalide tout ; sans sortie, il mène à l'élément d'« À décider » si le run est un brouillon qui attend (`fournit: brouillon`), sinon au run ;
- attend Arnaud : A_REPONDRE ou A_VALIDER, lien vers « À décider » ;
- échoué : tout autre statut final, lien vers le run, et « Préparer » de nouveau.

Une réunion sans support dont l'action se lance avec le seul paramètre d'échéance propose « Préparer » : une confirmation (action, date, modèle) puis `POST /api/runs` avec ce paramètre, comme « Lancer ». L'OS ne sait pas ce qu'est un rituel : le fournisseur dit quelle action prépare quelle réunion. Une action nommée inconnue, sans `echeance` ou non lançable n'est pas proposée ; la réunion reste.

### L'écran (D332 à D338, D340, D347, D349)

« Aujourd'hui » devient l'accueil `/`. L'ancien accueil devient l'onglet « Dashboard » (`/dashboard`), inchangé (to-do comprise). Onglets : Aujourd'hui, Dashboard, Décider, Run en direct, Actions, Sujets, Historique. Les liens qui menaient à la boîte des CR mènent au Dashboard.

Trois bandes par urgence, types mêlés :

1. **Ce qui bloque** : erreurs de santé (`/api/health`), lectures en échec (agenda, attentes, to-do : la liste affichée est ancienne), questions et propositions d'« À décider ». 5 lignes au plus : la santé et les lectures d'abord, jamais coupées ; les questions et propositions complètent, la plus ancienne d'abord ; au-delà, « +N autres questions ou propositions » vers `/decider`. Le compteur dit le total.
2. **Aujourd'hui** : la route horaire des réunions du jour (début, fin, durée, « en cours » ou « passée », lien, support ; aucun compte à rebours), le trait « maintenant », puis les brouillons d'échéance du jour qu'aucune réunion ne porte.
3. **Ensuite** : le reste d'« À décider » (révisions, recettes, pièces, brouillons sans échéance ou pour plus tard), « Attendu ailleurs » (les attentes, le plus ancien d'abord, ouvertes dans un nouvel onglet, sans geste ni marque locale), puis le prochain jour ouvré replié.

iZy et sa bulle restent en tête ; les répliques viennent des événements existants de `persona.yaml`, aucune n'est écrite dans le code. Une bande vide dit une ligne calme. Sans action `fournit: agenda` : « Aucune source d'agenda déclarée », sans erreur. La to-do Notion reste sur le Dashboard et sur `/sujets` (D338, écart au corps de #48 choisi par Arnaud).

## Conséquences

- Le serveur n'écrit toujours rien : le worker écrit les caches, le CLI lance les runs. Aucun fichier de `sujets/` n'est touché ; aucun état serveur ne survit à un redémarrage.
- Rien n'est envoyé : l'écran lit, ouvre un fichier local ou un lien dans un nouvel onglet, et lance une préparation par le chemin habituel.
- Les runs d'une action sans `fournit: agenda` ni `fournit: attentes` restent identiques à l'octet (`test/fixtures/m5/`).
- Coût : deux lectures Haiku de plus par démarrage au plus (cache de 30 minutes), et une par jour à l'ouverture de l'écran.
- Le code de la to-do (`TodoService`) n'est pas factorisé avec les deux rôles nouveaux : `ProvidedFeed` porte la lecture commune des rôles à cache sans geste ; la to-do garde « Suivre ». Les regrouper est un chantier à part (fait par #194 : `TodoService` s’appuie désormais sur `ProvidedFeed` et ne garde que « Suivre »).
- Les mentions Jira passent par un rôle générique : une autre source (Teams, Notion) s'ajoute dans la consigne du fournisseur sans code dans l'OS.
