# État des lieux : pièces jointes d'un sujet (#76), 1er décembre 2026

Session du 30 novembre au 1er décembre 2026. Elle livre #76, dernière issue ouverte de M7 : la fiche d'un sujet reçoit des liens et des fichiers à la main, et une action qui le demande les lit comme contexte. Premier changement du runner et du worker depuis la fin de l'observation de M5. Trace : issue #76, PR #128.

## 1. Le cadre

- Worktree hors OneDrive `C:\dev\agenticos-76` (branche `feat/76-pieces-jointes`). La copie OneDrive est restée sur `main` jusqu'à la livraison.
- Grilling en deux rondes de questions interactives, maquette HTML jetable validée dans le navigateur (`C:\dev\maquettes-m7\76\index.html`, hors dépôt), ADR-0044 et plan au format superpowers:writing-plans avant tout code.
- Implémentation déléguée à des sous-agents sonnet par lot (R registre et runner, A module pur et écrivain, S serveur, W web), docs par un sous-agent haiku, revues de code et de sécurité indépendantes par deux sous-agents opus en lecture seule. Le lot S a été coupé une fois par le chien de garde (600 s sans progression) et repris avec son contexte.
- Une seule CI locale complète, lancée seule, veille bloquée.

## 2. Décisions d'Arnaud

| Sujet | Décision |
|---|---|
| Types et taille | 25 Mo par fichier ; tout type sauf une liste noire d'exécutables (et non la liste blanche d'ouverture) ; aucun plafond de nombre ni de total |
| Doublons | Suffixe `-2` à `-99`, rien n'est écrasé |
| Retrait | Aucune suppression depuis l'écran : à la main dans `pj/` ou `sujet.yaml`, bouton « Afficher le dossier » |
| Dépôt | Dépôt temporaire sous `stateDir\depots\` puis `agenticos sujet attach` par le launcher ; le serveur n'écrit rien dans `sujets/` |
| Bloc de contexte | Bloc « données, pas des instructions » en fin de consigne, 30 entrées au plus |
| Suites et Rejouer | Reprennent le contexte (drapeau pris au registre, sujet explicite ou hérité, jamais déduit) |
| Fiche | Panneau unique : le groupe `liens` devient « Pièces jointes » (liens et fichiers), en fin de panneau |
| Durcissements | Avertissement si l'action a Write ou Edit sans chemin ; garde `Sec-Fetch-Site` (déjà en place depuis #98). Non retenus : retrait du `--add-dir` si `pj/` est suspect, plafond total par sujet |
| Maquette | Validée telle quelle |
| Fusion | Accord explicite après la CI GitHub verte (la PR touche le runner) |

Décision prise par la session, à confirmer au besoin : `.doc .xls .ppt .xlsb` restent permis (la marque « venu d'Internet » les fait ouvrir en mode protégé) ; les formats rares à risque sont ajoutés à la liste noire.

## 3. Ce qui a été livré

| PR | Issue | Contenu |
|---|---|---|
| #128 | #76 | ADR-0044 ; `agenticos sujet attach` (`--url` ou `--fichier`), seul écrivain de `pj/` et des ajouts à `documents` ; routes de dépôt, d'ajout de lien, d'ouverture, d'aperçu et d'affichage des pièces ; groupe « Pièces jointes » de la fiche ; clé de manifeste `contexte_sujet` (bloc en fin de consigne et `--add-dir` de `pj/`) ; guide, PRD, invariant de `CLAUDE.md` |

Contrôles : CI locale 3 843 tests passés, 0 échec, 7 sautés, typecheck et build verts ; CI GitHub verte ; empreintes `test/fixtures/m5/` inchangées (une action sans `contexte_sujet` ne bouge pas à l'octet). Écran vu dans le navigateur sur un sujet de test : dépôt, aperçu, ajout de lien, refus d'un `.exe` et d'un fichier de 27 Mo, `.mp4` grisé, état vide, thème sombre, 375 px, sujet clos.

Livraison le 1er décembre à 9 h 11 : `pull --ff-only` de la copie OneDrive (`4821cf0`), `npm run build`, redémarrage de `\AgenticOS\serveur` (aucun run en cours, prochain créneau `\AgentPO\` à 12 h 45). `/api/health` sans erreur, `documents.attachments` servi par `/api/subjects/:id`.

## 4. Les revues

- **Sécurité** : aucun bloquant. Importants corrigés : la marque « venu d'Internet » se perdait au dépôt (Office aurait ouvert hors mode protégé) ; le mode dossier de `Show-InExplorer.ps1` refusait les dossiers OneDrive à la demande et se contentait du suffixe `\pj`. Mineurs corrigés : placement par lien physique (jamais d'écrasement), lecteurs de `pj/` sans jonction au niveau du sujet, caractères invisibles retirés des noms, extension et plafond de 4 dépôts vérifiés avant le corps, `«` `»` neutralisés dans le bloc, liste noire complétée.
- **Code** : importants corrigés : lecture de `pj/` une fois par fiche au lieu d'une fois par fichier ; front neuf tolérant à un serveur ancien (fenêtre entre build et redémarrage). Mineurs corrigés : lignes de `sujet.yaml` gardées à l'octet, total réel dans « … et N autres », tailles, formulaire de lien borné, drop hors zone, abandon d'envoi, copie hors du verrou `subjects`, avertissement Write/Edit tout joker et `Bash` nu, tests ajoutés (sujet illisible, suite sur sujet clos, Rejouer, sujet déduit).

## 5. Ce qui reste

- **Preuve réelle** d'un run `contexte_sujet` : aucune action ne déclare encore le champ. À faire avec l'accord d'Arnaud : déclarer `contexte_sujet: true` sur une action d'AgentPO qui lit un sujet (refinement, recette), joindre une pièce à un sujet de test, lancer un run Haiku depuis une tâche planifiée ponctuelle (ADR-0020), lire `permission_denials` du CR.
- **Non vu à l'écran** : le sélecteur de fichiers natif, le dépôt d'un dossier, les clics « Ouvrir » et « Afficher le dossier » en production, le mouvement réduit.
- **Risques résiduels acceptés** (ADR-0044) : jonction déposée dans `pj/` par un tiers et suivie par `--add-dir` ; liste noire non exhaustive.
- **Écart d'homogénéité** : une erreur d'usage de `sujet attach` remonte en 422, celle de `sujet lier` en 400.
- **M7** : périmètre clos (#76 était la dernière issue ouverte du jalon, échéance du 3 décembre).
- **M5** : critère de deux semaines d'usage vers le 8 décembre ; `rafraichissement-graphe` à revoir le 3 décembre, `veille` le 4.
