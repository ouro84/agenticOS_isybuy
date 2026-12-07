# ADR-0059 — Navigation à quatre onglets, épuration de l'IHM avant partage

Statut : Acceptée · 7 décembre 2026

Issue #131 (M10). Audit écran par écran et grilling du 7 décembre 2026 (`docs/design/epuration-131/audit.html`, `decisions.md`), maquette validée sur le principe le même jour (`docs/design/epuration-131/maquette.html`). Précise ADR-0038 (boîte « À décider ») et ADR-0055 (écran « Aujourd'hui »), sans toucher à leurs données ni à leurs contrats serveur ; dans le cadre d'ADR-0007 (stack du front) et d'ADR-0036 (squelettes).

## Contexte

Avant le partage à l'équipe, l'interface doit se comprendre sans explication. L'audit note l'interface 21/40 sur les heuristiques de Nielsen. Le style tient. Ce qui noie la décision, c'est la quantité d'instruments.

Quatre constats de l'audit :

- La technique du run est visible par défaut : instruments, enregistreur, flux d'appels, cartes de coût et de durée, fiche de 11 lignes.
- Deux accueils se chevauchent : Aujourd'hui et Dashboard.
- La barre de 7 onglets et 4 compteurs passe en icônes seules à 1440 px.
- Arnaud décide le plus souvent depuis le CR d'un run, pas depuis l'écran Décider, parce qu'il a besoin du contexte du run.

## Décision

1. **Quatre onglets, avec leurs libellés : Accueil, Lancer, Runs, Sujets.**
   - Accueil fusionne Aujourd'hui (`/`) et le Dashboard.
   - Lancer est l'ancien écran Actions (`/actions`).
   - Runs fusionne Historique et « Run en direct » (`/runs`) : les runs en cours sont épinglés en tête.
   - Les anciennes adresses `/dashboard`, `/historique` et `/decider` restent valides et mènent au nouvel écran, pour les liens déjà écrits (toasts, CR, favoris). `/decider` ouvre le filtre « À décider » de Runs, en gardant `?run=`.
   - Qualité (`/qualite`) reste hors de la barre.
2. **Décider devient le filtre « À décider » de Runs.** La file, le volet, le lot et la trace d'ADR-0038 sont inchangés. Seule leur place change. L'onglet Runs porte des pastilles chiffrées : runs en cours, runs à décider. La bande Autonomie passe dans cette vue.
3. **La barre haute ne porte plus de compteurs.** Le son et le thème passent dans le menu d'iZy. Le libellé « Commandes Ctrl K » reste visible.
   - Le bandeau des problèmes serveur tient sur une ligne, dépliable, en langage de PO. Il ne montre par défaut que ce qui bloque un geste.
   - Sur l'Accueil, le bandeau ne s'affiche pas : « Ce qui bloque » porte déjà ses entrées.
4. **Sur un run, un seul bloc replié « Détails techniques ».** Il réunit les instruments, les appels d'outils, la fiche technique (runner, session, délai, démarrage, coût, durée), les métadonnées et le transcript.
   - Restent visibles : les messages de Claude, et tout appel d'outil en erreur.
   - Le graphique à barres de l'enregistreur disparaît.
   - Les fichiers produits passent dans la colonne de droite, sous la fiche.
   - Le bouton principal d'un run fini suit son statut : valider ou répondre quand une décision attend, rejouer après une panne ou un résultat partiel, marquer lu sinon. La barre de gestes reste collante.
5. **Un bloc de l'Accueil dont la source n'est pas branchée est masqué, sans état vide** : agenda, attentes, roadmap Notion. Le branchement relève de l'installation (#49, #51).
6. **Le vocabulaire visible garde « run » et « CR »**, mots fixes du PRD.
   - Fournisseur, runner et session ne se lisent plus que dans les détails techniques.
   - « Pré-vol » devient « Avant de lancer ».
   - L'exécutant d'une action reste visible en clair (« Skill : … »), car il sert aussi hors d'iZy OS.

## Conséquences

- Le serveur ne change pas : aucune route d'API, aucun format de fichier, aucun statut nouveau. Les invariants d'ADR-0003 et d'ADR-0015 ne sont pas touchés.
- `/decider`, `/dashboard` et `/historique` deviennent des redirections côté front. Leurs tests de route suivent.
- Le guide utilisateur (`docs/guide/03-le-tour-des-ecrans`, et les chapitres 05, 06, 07 et 12) change dans le même commit que l'écran qu'il décrit.
- Les sous-issues front de #132 (W1 à W5) partent de cette structure.
- Trois écarts de données sont corrigés avec cette issue :
  - la tuile « À traiter » ne compte que ce qui attend encore une décision ;
  - le tampon d'un run décidé montre la décision prise ;
  - l'axe « Part d'écran » du suivi n'affiche plus de valeurs arrondies fausses.
