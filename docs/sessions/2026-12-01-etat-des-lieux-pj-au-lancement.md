# État des lieux : pièces jointes choisies au lancement (#133), 1er décembre 2026

Après-midi et soirée du 1er décembre 2026, dans la suite de la session de #76. Le matin, Arnaud avait déposé un PDF dans le sujet « VINCI - Pointage des incidents (Nouvel attribut) » mais ne pouvait pas s'en servir dans un run de product-spec : aucune action ne déclarait `contexte_sujet`, et ADR-0044 refusait la clé avec `skill`. #133 lève ce verrou et ajoute le choix des pièces au lancement. Trace : issue #133, PR #135, ouro84/agentpo#147, ouro84/agentqa#26 et #27.

## 1. Le cadre

- Worktree hors OneDrive `C:\dev\agenticos-133` (branche `feat/133-pj-au-lancement`) ; worktrees `C:\dev\agentpo-133` et AgentQA tirés de leur branche principale. Les copies OneDrive d'AgentPO et d'AgentQA n'ont pas changé de branche.
- Grilling en questions interactives, ADR-0045 et plan `.paul/phases/08-sujets/133-pj-au-lancement-PLAN.md` avant tout code.
- Trois lots en sous-agents sonnet (B back, W web, P manifestes d'AgentPO, d'AgentQA et de specs-reader), revue indépendante code et sécurité par un sous-agent opus.
- Une seule CI locale complète, lancée seule, veille bloquée.

## 2. Décisions d'Arnaud

| Sujet | Décision |
|---|---|
| Sélection | Cases à cocher des liens et fichiers du sujet dans le formulaire de lancement, aucune cochée par défaut ; rien de coché = run sans contexte |
| Portée | La sélection ne fait que lister : un fichier choisi ouvre tout `pj/` par `--add-dir` ; des liens seuls n'ouvrent rien |
| Actions | `contexte_sujet` sur 16 actions d'AgentPO, `qa-testabilite`, `specs-reader-dossier` et `specs-reader-ticket` ; routines planifiées et actions de l'OS sans |
| Formulaire long | Bloc replié par défaut (une ligne de résumé), filtre dès 8 pièces, liste bornée à 8 lignes (inquiétude d'Arnaud devant le nombre de fichiers produits par `qa-testabilite`) |
| Fusion et livraison | Après la CI GitHub verte (la PR touche le runner) ; preuve réelle lancée par Arnaud lui-même |

## 3. Ce qui a été livré

| PR | Contenu |
|---|---|
| #135 | ADR-0045 ; `agenticos run --piece=pj:<nom>` ou `--piece=lien:<url>` (répétable, 50 au plus, code 2 si action sans la clé, sans sujet ou pièce absente) ; `POST /api/runs` accepte `pieces` (400 `code: 'pieces'`) ; `meta.subjectPieces` écrit seulement s'il n'est pas vide, revalidé au moment du run, repris par Rejouer et les suites ; bloc des seules pièces choisies, pièce disparue signalée ; `contexte_sujet` permis avec `skill` (bloc en fin de `system-prompt.md`, `/skill` garde ses seuls arguments) ; bloc « Pièces jointes à transmettre » du formulaire ; lancement depuis la frise vers le formulaire quand le sujet a des pièces |
| ouro84/agentpo#147 | `contexte_sujet` sur 16 actions ; `scripts/lire_document.py` lit `sujets/<id>/pj/` d'iZy OS |
| ouro84/agentqa#26 | `details.deroule` de `qa-testabilite` ramené sous 240 caractères : l'action ne se chargeait plus en production depuis le matin |
| ouro84/agentqa#27 | `contexte_sujet` sur `qa-testabilite` |

Contrôles : CI locale 3 891 tests passés, 0 échec, 7 sautés, typecheck et build verts ; CI GitHub verte au deuxième passage (le premier a échoué sur la liste blanche de `/api/actions`, qui n'avait pas `subjectContext`) ; empreintes `test/fixtures/m5/` inchangées. Écran vu sur un serveur de test isolé : bloc absent sans clé ou sans sujet, replié, filtre, résumé, `pieces` envoyé seulement si coché, Rejouer pré-coché, thème sombre, 375 px, clavier.

Livraison le 1er décembre à 17 h 31 : `pull --ff-only` de la copie OneDrive (`49dfb46`), `npm run build`, redémarrage de `\AgenticOS\serveur`. Le soir, 19 actions servies déclarent le contexte du sujet.

## 4. La revue

Aucun bloquant. Corrigés : avec un skill nommé, le bloc placé après la commande devenait une partie de `$ARGUMENTS` (déplacé dans le prompt système) ; le lancement direct depuis la frise partait sans pièce (il ouvre désormais le formulaire) ; aucune ligne quand toutes les pièces choisies avaient disparu ; état du formulaire au changement de sujet ou d'action, accessibilité, héritage par les suites, correspondance des codes du CLI vers HTTP.

## 5. La preuve réelle

Run `20261201-181821-product-spec-8e5d`, lancé par Arnaud sur le sujet Vinci, PDF `170826 _Pointage incidents.pdf` coché, Sonnet, 47 s, 0,59 $ :

- `meta.subjectPieces` porte la seule pièce cochée ; le bloc est en fin de `system-prompt.md`, avec le dossier lisible ; l'entrée standard reste `/product-spec <besoin>`.
- `Read` du PDF échoue (`pdftoppm` absent du poste) ; l'agent passe par `lire_document.py`, qui lit les 5 pages. `permissionDenials` vide.
- CR en `A_REPONDRE` : la skill reconnaît le sujet comme déjà spécifié (IDT-19681), rattache les 5 pages du devis aux RG-1 à RG-55, ne réécrit rien et pose deux questions (ordre de la mise en service PP3, suite à donner).

## 6. Ce qui reste

- **#134** : retirer l'include `providers/specs-reader`. AgentPO déclare désormais `specs-reader-dossier` et `specs-reader-ticket` (ouro84/agentpo#149) ; tant que l'include reste, `/api/actions` signale les deux déclarations en double, ignorées.
- **Lecture des PDF** : `Read` dépend de `pdftoppm`, absent du poste ; les skills qui passent par `lire_document.py` s'en sortent, les autres non.
- **Non vu à l'écran en production** : le formulaire avec plus de 8 pièces sur un vrai sujet.
- **M5** : critère de deux semaines d'usage vers le 8 décembre ; `rafraichissement-graphe` à revoir le 3 décembre, `veille` le 4.
