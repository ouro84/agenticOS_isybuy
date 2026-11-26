# État des lieux : M7 « Sujets », issues #98, #78 et #38, 26 et 27 novembre 2026

La session a mené trois issues de M7 en parallèle, du grilling à la livraison en production. Trace : issue de session #103.

## 1. Le cadre

- Un worktree hors OneDrive par issue (`C:\dev\agenticos-m7-98`, `-78`, `-38`), une branche et une PR par issue. Ordre de fusion : #98, puis #78, puis #38, chaque branche rebasée sur `origin/main` avant sa CI.
- Propriété des fichiers tenue entre les worktrees. #98 a écrit `RunDetailView.tsx`, `SubjectDocuments.tsx` et `view.ts` en premier. #78 a repris la page d'un run après la fusion de #98. #38 a branché ses écrans après celle de #78. Une seule collision : `documents.css`, au rebase de #78 (accolade perdue, corrigée).
- M5 reste en observation jusqu'au 30 novembre. `src/runs`, `src/runners`, le worker, `continue` et les permissions n'ont pas changé ; empreintes `test/fixtures/m5/` intactes.
- Méthode : plans `superpowers:writing-plans` dans `.paul/phases/08-sujets/`, exécution `subagent-driven-development`. Modèle fixé à chaque délégation :
  - opus : maquettes, ADR, revues finales et contre-revue ;
  - sonnet : plans, lots avec tests, vérifications à l'écran, polish, corrections.
- Une seule CI locale par issue, après la revue finale et sa vague de corrections, lancée seule.
- Autonomie accordée par Arnaud pour la fin de session : PR, fusion sur CI verte, rebase, build, redémarrage du serveur.

## 2. Décisions

| Réf. | Issue | Décision |
|---|---|---|
| D131 à D136 | #98 | Racine du registre sans repli (404 `action-absente`), liste blanche, en-têtes stricts, liste d'un run revalidée sans chemin, actions du panneau Documents sur la page d'un run, ordre des fichiers |
| D137 à D144 | #78 | Primitives et gabarits, pulsation en boucle (exception d'ADR-0016), 150 ms puis 300 ms au premier chargement, erreur à la place, rien hors ligne, tous les écrans, fondu croisé, iZy inchangé |
| D145 à D160 | #38 | Bouton, dialogue et palette ; champs ; fournisseur de ce dépôt ; base de la to-do ; rattachement par bouton ; `sujet lier` ; refus reproposable ; source primaire ; proposition directe ; base nommée dans la consigne ; preuve en deux runs ; `providers/notion-sujets` ; haiku ; corps au format des items ; identifiant ; rôle `proposition-notion` |
| D161 | toutes | Circuit reconduit ; aucun run réel pour #98 et #78 |
| D162, D163 | #38 | Item candidat suivi dans la to-do ; avertissement après une suite en échec |
| D164 à D166 | #98 | Le nom ouvre l'aperçu ; ligne indisponible sans boutons ; `.html` sans Ouvrir partout |
| D167 | #38 | Statut d'entrée `Idée` |
| D168 à D170 | #38 | Dialogue A, bloc Notion dans l'en-tête, aucun parcours coché d'office |
| D171 à D173 | #78 | Pulsation A (1 → 0,55 sur 1,8 s), teinte `--color-border`, zones conditionnelles |
| D174 | #78 | La to-do a un squelette seulement si une action la fournit (`providesTodo` de `/api/actions`) |
| Revue #98 | #98 | Garde `Sec-Fetch-Site` sur `/api/*`, lecture par descripteur vérifié, refus des liens vers un partage réseau : décisions d'Arnaud, dans #98 |

ADR : 0036 (squelettes et exception de mouvement), 0037 (sujet local et proposition Notion). ADR-0033 complétée (#98), ADR-0016 précisée (#78).

## 3. Ce qui a été livré

| PR | Issue | Contenu |
|---|---|---|
| #104 | #98 | Route `outputs/:n` bornée au registre ; liste d'un run revalidée, sans chemin ; ligne partagée `OutputRow` ; garde `Sec-Fetch-Site` ; descripteur vérifié ; HEAD sans flux ; refus des liens réseau |
| #105 | #78 | `Skeleton.tsx`, `skeletonGate.ts`, gabarits de tous les écrans, `providesTodo` ; ADR-0036 |
| #106 | #38 | Dialogue « Nouveau sujet », `sujet new --document`, `sujet lier`, fournisseur `notion-sujets`, routes de création, proposition et rattachement, ligne Notion ; ADR-0037 |

## 4. Preuves

- Maquettes validées par Arnaud dans le navigateur intégré pour les trois issues.
- Vérifications à l'écran avec gestes réels sur des serveurs de démo isolés (ports 4795 à 4797) : clair, sombre, 375 px. Pour #78 en plus : réseau ralenti et mouvement réduit.
- Revues opus indépendantes (code et sécurité) pour chaque issue, et contre-revue des corrections de #98. Critiques trouvés et corrigés :
  - #78 : le contenu était monté deux fois à la fin d'un squelette (fondu cassé, focus du titre perdu).
  - #98 : HEAD laissait un fichier ouvert, déclenchable par une page tierce ; important, préexistant.
- CI locales, une passe par issue :
  - #98 : 2 751 tests (2 748 verts) ;
  - #78 : 2 855 tests (2 852 verts) ;
  - #38 : 3 151 tests (3 146 verts) ;
  - typecheck et build verts pour les trois.
- Production :
  - #98 : redémarrage à 22 h 24. Un `.md` est servi en texte brut, `.log` et cross-site sont refusés (403), plus de `file:///` dans le CR.
  - #78 : redémarrage à 23 h 32. `providesTodo` est posé sur `notion-todo` et le bundle sert les squelettes.
  - #38 : redémarrage à 00 h 20. Registre sans erreur, action du rôle présente, sujet de preuve créé par l'API (`test-izy-os-sujet-local-de-preuve`).

## 5. Ce qui reste

- **Preuve réelle de #38 (D155)**. Run réel `20261127-002119-proposer-sujet-notion-ea1e` (haiku, 25 s, 0,03 $) : `A_VALIDER`, une proposition autorisable (`notion-create-pages` sur « Roadmap Produit », statut Idée), aucune permission refusée, rien écrit dans Notion. La suite autorisée écrit dans Notion : elle attend l'accord d'Arnaud. Le run prouvera aussi `Owner = me` et la lecture de `permission_denials`.
- **À décider par Arnaud (ADR-0037)** : la consigne lit un item existant comme modèle (D158). Un item piégé peut influencer l'aperçu. La suite autorisée garde ses outils de lecture, et les réduire touche `continue` : à reprendre après le 30 novembre.
- **Limites acceptées de #98** (ADR-0033) : lecteur réseau mappé ou `subst` non détecté, `lstat` en EACCES, course résiduelle, CSP sandbox des images à voir sous Firefox. Le `meta` d'un run porte encore le `cwd` de l'action.
- **Limites de #78** (ADR-0036) : l'écart de hauteur squelette/contenu dépend du volume réel ; le gabarit d'un run est dessiné « terminé ».
- **Hors lot** : #101 (retouches visuelles héritées, dont la bordure d'accent latérale de `actions.css` signalée par impeccable), #76 et #81 (runner, après le 30 novembre). `.impeccable/design.json` est en retard sur `DESIGN.md` : passer `/impeccable document`.
- **Pied de la palette** : « Maj+Entrée formulaire » s'affiche aussi sur « Créer un sujet », où il ne fait rien (mineur, vu par la vérification de #38).
- **Worktrees** : `C:\dev\agenticos-m7-98`, `-78`, `-38` à retirer en début de prochaine session ; métadonnées `.git/worktrees` anciennes non supprimables (droits OneDrive).
- **Observation de M5** jusqu'au 30 novembre ; suite de M7 : #101, #76, #81.
