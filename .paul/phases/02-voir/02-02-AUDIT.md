# Enterprise Plan Audit Report

**Plan :** .paul/phases/02-voir/02-02-PLAN.md
**Audité le :** 2026-10-15
**Verdict :** conditionnellement acceptable ; prêt pour APPLY une fois les upgrades appliqués

---

## 1. Verdict exécutif

Conditionnellement acceptable. Le découpage est le bon : les marques sont à part de `meta.json`, l'état serveur se reconstruit depuis des fichiers, la recherche reste en mémoire, et les écrans tiennent dans le périmètre de M1. Le plan, lui, aurait livré une boîte CR capable de masquer un échec. C'est précisément ce qu'elle doit empêcher. Je ne l'aurais pas signé en l'état. Cinq défauts suffisaient à le bloquer :

1. **La boîte peut dire « tout est lu » alors que rien n'a été vu.** Rien ne distingue l'inbox zero d'une réponse en erreur ou en cours de chargement. Le marquage automatique à 1,5 s n'est pas borné non plus : un CR ouvert dans un onglet en arrière-plan ou survolé pendant une navigation rapide est marqué lu. Ces trois chemins font sortir un échec de la boîte sans qu'Arnaud l'ait lu.
2. **« Marquer non lu » est sans effet sur les entrées héritées antérieures au premier démarrage.** La règle implicite (`endedAt < firstStartedAt` → lu) reprend la main dès que DELETE retire la marque. Les deux `DEBUT` orphelins du journal réel (9 et 14 octobre) ont en plus `endedAt: null`, et la comparaison telle qu'écrite les laisse non lus pour toujours.
3. **`firstStartedAt` peut être remis à « maintenant » par un incident passager.** Le plan ne distingue pas un fichier absent d'un fichier illisible. Un `EBUSY` d'OneDrive au démarrage, ou un `server.json` déshydraté, recrée le fichier et marque lues en silence toutes les entrées héritées depuis le vrai premier démarrage.
4. **Les tests de 02-01 écriraient dans le vrai `state/`.** Ils démarrent un serveur sans connaître `AGENTICOS_STATE_DIR`. Dès que `MarksStore` démarre avec le serveur, le premier `npm test` crée un `firstStartedAt` de test à la racine, et c'est lui qui décide ensuite de ce qu'Arnaud verra comme non lu.
5. **La recherche de fond peut geler le serveur et contourner le confinement.** Rien n'impose une lecture asynchrone : un `report.md` déshydraté se télécharge pendant un `readFileSync` et bloque toutes les requêtes. Rien n'impose non plus de passer par le confinement de `legacyReport` : la recherche lirait n'importe quel chemin `.md` écrit dans le journal.

S'y ajoutent des défauts d'exécution sans rien de subtil. Les dates passent par un `Date.parse` laxiste : `2026-02-30` devient le 2 mars, `1` devient 2001, et `AAAA-MM-JJ` se lit en UTC. La rupture de forme de `GET /api/runs` est livrée à la tâche 2, alors que le client et les tests de 02-01 ne sont adaptés qu'à la tâche 3, ou jamais : le dépôt reste rouge entre les deux. Deux caches de marques (index et `MarksStore`) avec un debounce de 150 ms font échouer l'AC-1, « GET rend readAt » juste après le POST. Enfin, le critère « le serveur n'a écrit que… » contredit `markOrphan`, le même défaut que celui corrigé dans 02-01.

## 2. Ce qui est solide

- **ADR-0010 est respectée.** Les marques d'un run vont dans `marks.json`, celles des entrées héritées dans `state/legacy-marks.json`, et le serveur reste le seul écrivain des deux. `meta.json` n'est touché par aucune route, et le hash avant/après est testé. Rien n'est écrit sous `../AgentPO`, ce que contrôle un `git status` en lecture seule.
- **La clé héritée est stable et déjà tranchée** (`at|routine|état brut`), et `legacyUnwritable` refuse d'écraser un fichier illisible : le bon réflexe face à OneDrive.
- **Le refus de marquer un run EN_COURS (409) ferme un différé de 02-01.** Le n° 4, l'id d'une entrée héritée EN_COURS qui change à l'arrivée de sa fin, deviendrait bloquant dès qu'une marque existe. Avec le 409 étendu aux hérités, aucune marque ne peut s'y accrocher.
- **La recherche ne peut pas être injectée.** `includes` sur un texte normalisé, sans regex construite depuis la requête, avec des corps plafonnés à 512 Ko. Le test de charge (200 × 100 Ko) donne une borne mesurable à « retrouver un CR en moins de 10 s ».
- **La garde de 02-01 couvre les nouvelles écritures sans changement.** POST et DELETE exigent `X-AgenticOS: 1` et un `Origin` local. Une page tierce déclenche un preflight jamais accordé, et aucun CORS n'est émis.
- **La limite de périmètre est honnête :** pas de SSE, pas d'état « traité », pas de notification. Le comportement M1 d'un `A_VALIDER` lu est écrit noir sur blanc au lieu d'être découvert en M3.

## 3. Failles et risques latents

1. **Inbox zero et marquage automatique.**
   - Le plan ne distingue pas les états vide, chargement et erreur. Serveur arrêté, la boîte afficherait le moment gratifiant au moment exact où rien n'est surveillé.
   - La minuterie n'a pas de nettoyage décrit. Une navigation rapide d'un CR à l'autre marque le précédent, un onglet ouvert en arrière-plan marque sans affichage, et un rendu relancé après « Marquer non lu » remarque aussitôt.
   - Au retour vers `/`, le CR lu reste visible jusqu'à 5 s (pas de rechargement au montage).
2. **Règle implicite des hérités.**
   - DELETE retire la marque, puis la règle `endedAt < firstStartedAt` la remet : il faut une marque explicite `{ readAt: null }` qui l'emporte toujours.
   - `endedAt` vaut `null` pour un `DEBUT` orphelin, et `Date.parse(null)` rend `NaN`, donc jamais « antérieur ».
   - POST sur une entrée implicitement lue écrirait inutilement.
3. **`state/server.json`.**
   - Absent et illisible sont confondus. Une erreur passagère recrée le fichier à « maintenant » et marque lu tout ce qui précède, sans trace.
   - Supprimé ou perdu, il est recréé à « maintenant » alors que des marques prouvent un démarrage antérieur. Restauré par OneDrive dans une version plus ancienne, il rend seulement plus d'entrées non lues : c'est le sens sûr.
   - `firstStartedAt` n'est pas validé (absent, non ISO).
4. **Concurrence des écritures.** Node sérialise les handlers synchrones, mais le plan ne l'impose pas. Un `await` entre la lecture de l'état et l'écriture permettrait deux réécritures croisées de `legacy-marks.json` (perte d'une marque). Deux écritures asynchrones partageraient en plus le nom temporaire `<fichier>.<pid>.tmp` de `writeJsonAtomic`. Rien ne dit non plus que la mémoire n'est modifiée qu'après une écriture réussie, ni quel code renvoyer quand l'écriture échoue après 5 s.
5. **Deux caches de marques.** `MarksStore` garde un cache « invalidé par le watcher » à côté de `IndexedRun.marks`. Entre la fin du POST et la fin du debounce (150 ms), les deux divergent. Le `refresh` de 02-01 ne relit en plus que si le `stat` de `meta.json` change : une restauration de `marks.json` par OneDrive n'est jamais vue, watcher mort. Un POST qui réécrit `{ readAt }` effacerait enfin `notifiedAt` (M5) ou une marque de M3.
6. **Recherche et boucle d'événements.** La file « un fichier à la fois, `setImmediate` entre deux » protège contre le CPU, pas contre l'I/O. Un `readFileSync` sur un fichier cloud OneDrive attend le téléchargement. La requête elle-même reste synchrone, et c'est acceptable : 20 Mo de haystack se balaient en quelques dizaines de ms.
7. **Cohérence de l'index de recherche.**
   - Une lecture asynchrone qui se termine après la suppression du run ou la réécriture de son `report.md` réinsérerait un corps périmé.
   - Le journal est relu paresseusement par `GET /api/runs` (02-01), sans événement : « écoute les rechargements du journal » ne correspond à rien d'existant.
   - Label et cause figés dans le haystack vieillissent quand le run passe final.
   - Un run non encore chargé est-il trouvé ou non ? Le plan ne le dit pas.
   - Une lecture en échec reste-t-elle dans `pending` ? Si oui, `pending` ne revient jamais à 0.
8. **Confinement.** `legacyReport` (02-01) confine par `realpath` et `path.relative`. Une recherche qui lit `reportPath` directement contourne ce contrôle : un chemin hors de `journal/routines/` écrit dans le journal serait lu et deviendrait interrogeable.
9. **Validation des paramètres.**
   - `Date.parse` accepte `1`, normalise `2026-02-30` et lit `AAAA-MM-JJ` en UTC : une borne « 15 octobre » commencerait à 2 h du matin, heure de Paris.
   - Ni `limit` (`1e3`, `-1`), ni `q` (Node plafonne déjà l'URL vers 16 Ko, ce qui borne le coût), ni les paramètres vides ou répétés ne sont définis.
   - `total` est ambigu : avant ou après `limit` ?
10. **Rupture de forme de `GET /api/runs`.** Le passage du tableau à `{ items, total, indexed }` casse ce que 02-01 livre : `fetchRuns`, l'historique, la boucle de test « chaque id de la liste se résout », le `jq length` = 19. La tâche 2 ne liste ni `web/src/api.ts` ni les tests de 02-01, et la tâche 3 n'adapte que le client. `limit = 200` par défaut rend aussi fausse la phrase « comportement identique à 02-01 ».
11. **Garde et mode dev.** `changeOrigin` réécrit `Host`, pas `Origin`. En `npm run dev`, tout POST et tout DELETE prend 403. Le correctif ne doit pas assouplir la garde : il réécrit `Origin` dans le proxy, et seulement depuis l'origine de dev.
12. **Contrat front et back.**
    - `INBOX_ORDER` vit dans `view.ts`, que le front ne peut pas importer.
    - « À statut égal » contredit le regroupement « En échec » : faut-il trier par statut ou par date dans le groupe ?
    - L'AC-5 exige la liste d'actions « du registre », que l'API n'expose pas. La tâche la tire des items affichés, et la liste rétrécit alors à chaque filtre.
    - `routes.ts` ne suit que `pathname` : un lien interne `/historique?status=…` ne réapplique pas ses filtres.
13. **Mouvement.** Aucune règle `prefers-reduced-motion`. Une animation remontée à chaque interrogation de 5 s rejouerait l'inbox zero en boucle.
14. **Testabilité.** `pending > 0` testé sur un disque rapide est une course perdue d'avance sans lecteur injectable. Un seuil de 200 ms mesuré une fois, sur OneDrive, sans échauffement, ferait un test instable.
15. **Hors périmètre, relevé sans action.** L'état « traité » d'un `A_VALIDER` (M3) et la purge de `legacy-marks.json`. Le blocage de 5 s de `writeJsonAtomic`, déjà différé en 02-01, est désormais déclenchable par un clic.

## 4. Upgrades appliqués au plan

### Must-Have (bloquants)

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Deux caches de marques ; GET juste après POST périmé | Tâche 1 (« Écriture des marques », note sur `readAt(id)`), AC-1 | Une seule mémoire par type (`IndexedRun.marks`, `Map` des hérités), mise à jour dans le même tour que l'écriture, sans attendre le watcher |
| 2 | Concurrence non spécifiée sur `legacy-marks.json` et `marks.json` | Tâche 1, AC-1, AC-2, `<verify>` T1 | Lire, décider et écrire en synchrone sans `await` ; écriture asynchrone interdite (temp partagé) ; mémoire modifiée après succès seulement ; 503 `{ error }` sur échec ; tests `Promise.all` ; grep `await` vide |
| 3 | « Marquer non lu » sans effet sur une entrée lue implicitement | Tâche 1 (« Entrées héritées »), AC-2, vérification | Marque explicite `{ readAt: null }` prioritaire sur la règle `firstStartedAt` ; DELETE l'écrit toujours |
| 4 | DEBUT orphelin (`endedAt: null`) jamais lu implicitement | AC-2, tâche 1 | Comparaison sur `endedAt ?? startedAt` ; test dédié |
| 5 | Erreur passagère qui recrée `server.json` à « maintenant » | AC-2, tâche 1 (« `state/server.json` ») | Seul ENOENT crée ; toute autre erreur : signalée, jamais réécrite, aucune lecture implicite, relecture au rescan |
| 6 | Les tests de 02-01 écriraient dans le vrai `state/` | Tâche 1 (« Hermétisme », `<files>`), `<verify>` T1, limites, vérification, frontmatter | `AGENTICOS_STATE_DIR` posé par tout test qui démarre un serveur, 02-01 compris ; `state/` de la racine contrôlé avant/après `npm test` |
| 7 | Lecture synchrone d'un fichier OneDrive dans la recherche de fond | Tâche 2 (« Boucle d'événements »), `<verify>` T2 | `fs.promises.readFile`, un fichier en vol, troncature avant normalisation ; grep `readFileSync` vide |
| 8 | Index de recherche incohérent avec l'index des runs | Tâche 2 (« Cohérence »), AC-4 | Haystack = corps seul et version de la source ; jeton par id ; réconciliation par la liste courante à chaque requête ; métadonnées normalisées à la requête ; échec ≠ `pending` |
| 9 | Recherche qui contourne le confinement des rapports hérités | Tâche 2 (« Confinement »), `<files>` T2, frontmatter, AC-4 | `resolveLegacyReport` extrait de `legacyReport` et partagé par la route et la recherche |
| 10 | Dates laxistes et `AAAA-MM-JJ` lu en UTC | AC-4, tâche 2 (« Paramètres »), `<verify>` T2, faits relevés | Regex stricte, contrôle des composantes, heure locale, `to` inclusif à 23:59:59.999, `from > to` → 400 |
| 11 | Rupture de `GET /api/runs` laissant le dépôt rouge entre les tâches | Tâche 2 (« Rupture de forme », `<files>`), `<verify>` T2, vérification, faits relevés | Client, `App.tsx` et tests de 02-01 adaptés dans la tâche 2 ; test, typecheck et build verts à la fin de chaque tâche ; `jq .total` remplace `jq length` |
| 12 | Inbox zero affiché en erreur ou en chargement | AC-5, tâche 3 (« États de la boîte »), `<verify>` T3, critères de succès | Trois états distincts ; inbox zero seulement sur une réponse réussie avec `total === 0` |
| 13 | Marquage automatique non borné | AC-5, tâche 3 (« Minuterie de marquage »), `<verify>` T3, critères de succès | Onglet visible, CR rendu, nettoyage au changement d'id, une fois par visite, désactivé après « Marquer non lu », erreur affichée sans nouvelle tentative |
| 14 | « Le serveur n'a écrit que… » contredit `markOrphan` | Critères de succès | Reformulé : en plus des écritures de `markOrphan` autorisées par ADR-0010 |

### Fortement recommandés

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | POST de lecture qui effacerait `notifiedAt` (M5) ou une marque M3 ; écritures inutiles | Tâche 1, AC-1 | Lecture-modification-écriture qui garde les champs inconnus ; opérations idempotentes sans écriture disque |
| 2 | `marks.json` modifié hors serveur jamais relu | Tâche 1 (`index.ts`) | `stat` propre de `marks.json`, comparé par `refresh` et par le rescan de 60 s |
| 3 | `server.json` perdu recréé à « maintenant » malgré des marques existantes | AC-2, tâche 1 | Recréé au plus ancien `readAt` connu, avertissement dans health, `firstStartedAt` validé, `now` injectable |
| 4 | Sortie de `legacyUnwritable` non définie ; hérités EN_COURS ou masqués | AC-2, tâche 1 | Relecture avant chaque écriture et au rescan ; 503 tant qu'illisible ; 409 sur EN_COURS hérité ; 404 sur entrée masquée |
| 5 | Paramètres `q`, `limit`, vides, répétés ; sens de `total` | AC-4, tâche 2 (« Paramètres ») | `q` ≤ 200 après `trim`, `limit` entier 1..1000, vide = absent, `c.req.queries`, action inconnue → liste vide, jamais de `RegExp`, `total` avant `limit` |
| 6 | Filtre action « du registre » sans API, liste qui rétrécit | AC-4, AC-5, tâche 3 (« Filtres ») | Champ `actions` calculé sans filtre sur tout l'historique |
| 7 | `INBOX_ORDER` inimportable côté front ; tri ambigu dans un groupe | AC-3, tâche 1, tâche 3 (« Groupes ») | Groupes nommés, tri par date dans le groupe, champ `group` sur chaque item |
| 8 | Boîte et liste calculées séparément ; marques héritées en dur dans le détail | AC-3, tâche 1 | Même fonction de fusion et de dédoublonnage ; `marks` réelles dans `GET /api/runs/legacy:…` |
| 9 | Marquage en 403 sous `npm run dev` | Tâche 3 (« Proxy de dev », `<files>`), AC-5, limites, frontmatter, faits relevés | `Origin` réécrit par le proxy uniquement depuis l'origine de dev ; garde inchangée |
| 10 | Boîte périmée au retour ; filtres non réappliqués par un lien interne | AC-5, tâche 3 | `fetchInbox` au montage ; `location.search` dans l'instantané de route, filtres relus sur `popstate` |
| 11 | `prefers-reduced-motion` absent ; animation rejouée à chaque interrogation | AC-5, tâche 3 (« Mouvement »), `<verify>` T3 | `MotionConfig reducedMotion="user"`, opacité seule, animation jouée seulement au passage à 0 |
| 12 | Erreurs de marques et de recherche hors de health | Tâche 1, tâche 2, AC-4 | Erreurs courantes par clé (`marks:<id>`, `state:legacy-marks`, `search:<id>`) effacées au succès |
| 13 | Tests de `pending` et de charge instables | Tâche 2 (« Testabilité ») | Lecteur injectable ; fixtures sous `os.tmpdir()`, attente de `pending = 0`, échauffement, médiane de 5 requêtes |
| 14 | Contrat HTTP des marques incomplet | AC-1, tâche 1 | 200 `{ id, readAt }`, heure du serveur, corps ignoré, test d'un `Origin` étranger → 403 |

### Différés (sans risque)

| # | Constat | Raison du report |
|---|---------|------------------|
| 1 | Une écriture de marque contestée par OneDrive bloque la boucle jusqu'à 5 s (`Atomics.wait`) | Borné, rare (le fichier n'est verrouillé que pendant sa synchro), sans perte ; même arbitrage que le différé n° 2 de 02-01. Le passer en asynchrone rouvrirait la course du point 4 |
| 2 | Un `A_VALIDER` affiché 1,5 s sort de la boîte alors que la proposition n'est pas décidée | En M1, le dashboard n'offre aucune action sur une proposition : « lu » est tout ce qu'Arnaud peut faire. Le plan le consigne. Consigne pour M3 : le critère de boîte d'un `A_VALIDER` sera « non décidé », pas « non lu ». `readAt` reste une marque de lecture pure, et `marks.json` conserve déjà les champs inconnus, donc aucune migration |
| 3 | Mémoire de l'index de recherche (jusqu'à 1 Mo par corps en UTF-16) | Volume actuel : quelques runs par jour, moins de 50 Mo par an au pire ; ADR-0003 prévoit de réévaluer au-delà de quelques milliers de runs |
| 4 | `q` cherche une sous-chaîne contiguë (pas de « mots en ET ») | Conforme au grilling (`includes`) ; « checklist » ou un nom de routine suffisent pour l'objectif des 10 s |
| 5 | Les périodes « 7 j » et « 30 j » s'écrivent en dates absolues dans l'URL | Le rechargement redonne exactement la même liste, ce que demande l'AC-5 ; une URL relative serait une autre exigence |
| 6 | `legacy-marks.json` jamais purgé ; clé orpheline si un DEBUT de plus de 24 h reçoit plus tard sa fin | Journal fini et retiré en M5 ; une routine de plus de 24 h n'existe pas ; une clé orpheline ne fait que laisser l'entrée non lue |
| 7 | Le premier chargement de fond réhydrate tous les CR OneDrive | Lecture asynchrone (Must-have n° 7), donc sans gel ; épinglage `+P` prévu par le grilling (02-04) |
| 8 | Deux onglets divergent jusqu'à 5 s ; la dernière écriture l'emporte | Un seul utilisateur, et les deux écritures sont les siennes ; la dernière est son intention la plus récente |
| 9 | Interrogations de 5 s (boîte, compteur, historique) même onglet caché | Trois requêtes locales en mémoire toutes les 5 s, coût négligeable (même arbitrage que le différé n° 6 de 02-01) |

## 5. Préparation audit et conformité

- **Preuves.** Chaque marque a un seul auteur : le serveur, pour `marks.json` et `state/*.json`. Elle porte l'heure du serveur, jamais celle du client. Une marque explicite « non lu » laisse une trace (`{ readAt: null }`) au lieu d'effacer l'historique de lecture. La recréation de `server.json` est signalée dans health au lieu d'être silencieuse.
- **Échecs silencieux.** Une écriture ratée rend 503 et laisse l'état servi intact. Un fichier d'état illisible n'est jamais écrasé et fait pencher vers le non-lu, jamais vers le lu. Une lecture de corps ratée est visible dans health sans bloquer `pending`. Inbox zero ne peut plus masquer une panne réseau.
- **Frontières.** La recherche passe par le même confinement que la route des rapports hérités. Aucune regex n'est construite depuis une requête. Toute date est validée strictement avant interprétation. La garde de 02-01 n'est pas assouplie, et le mode dev passe par une réécriture limitée à l'origine de Vite.
- **Reproductibilité.** Aucun test n'écrit dans `state/` ni sous `../AgentPO`. Le test de charge tourne hors OneDrive, avec échauffement et médiane, et `pending` se teste avec un lecteur suspendu au lieu d'une course.
- **Traçabilité.** Les AC portent les cas limites (concurrence, hérités sans fin, fichiers illisibles, paramètres invalides), et chaque tâche finit verte : une régression se rattache à une tâche.

## 6. Barre de release finale

- **Avant de livrer :**
  - AC-1 à AC-5 vertes, compléments d'audit compris.
  - Hash de `meta.json` inchangé ; `state/` de la racine inchangé par `npm test`.
  - Sur le vrai `runs/`, premier démarrage puis « Marquer non lu » d'une entrée héritée ancienne : l'entrée revient dans la boîte et y reste après redémarrage.
  - Serveur coupé → bandeau d'erreur, pas inbox zero.
  - Deux CR ouverts à moins de 1,5 s d'intervalle → seul le second est marqué.
  - Dates invalides → 400 ; marquage fonctionnel en `npm run dev`.
- **Risques restants :** les différés ci-dessus. Le plus sérieux est le n° 2 (lu ≠ traité pour `A_VALIDER`) : il ne coûte rien en M1, mais M3 devra s'y tenir.
- **Signature :** oui, avec les upgrades appliqués.

---

**Résumé :** Applied 14 must-have + 14 strongly-recommended upgrades. Deferred 9 items.
**Statut du plan :** mis à jour et prêt pour APPLY

---
*Audit réalisé par le workflow PAUL Enterprise Audit*
*Version du gabarit d'audit : 1.0*
