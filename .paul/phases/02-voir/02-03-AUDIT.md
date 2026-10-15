# Enterprise Plan Audit Report

**Plan :** .paul/phases/02-voir/02-03-PLAN.md
**Audité le :** 2026-10-15
**Verdict :** conditionnellement acceptable ; prêt pour APPLY une fois les upgrades appliqués

---

## 1. Verdict exécutif

Conditionnellement acceptable. L'architecture du grilling (un flux par onglet, offsets d'octets, projection côté serveur, `epoch`) tient, et le plan la respecte. Mais il décrit le flux à grands traits, et la plupart des défauts se cachent sous ces traits. En l'état, je ne l'aurais pas signé. Six points le bloquaient :

1. **Le lecteur se serait figé sur le vrai transcript.** La plus longue ligne du transcript du 15 octobre fait 211 948 octets (`system/commands_changed`). Avec une fenêtre de lecture fixe, la règle « le reste sans `\n` n'est pas consommé » ne fait plus avancer l'offset, et le panneau reste vide jusqu'à la fin du run.
2. **Un client lent aurait bloqué tous les autres.** Dans Hono 4.13.13, `writeSSE` attend que `res.write` ait vidé son tampon (`drain`). Une diffusion qui attend chaque client met tout le monde derrière le plus lent. Une diffusion qui n'attend pas empile les écritures sans limite. Le plan annonçait « file > 1 Mo » sans dire comment la mesurer.
3. **Le client n'avait aucun moyen de fusionner flux et reprise sans doublon.** Le lecteur partagé démarre où il en est, la reprise `steps?from=` rend une autre plage, et rien n'identifiait une étape. Le plan promettait aussi une « reprise » par `Last-Event-ID` sans tampon de rejeu, et un `id` SSE égal à un « offset ou séquence », ce qui n'a pas de sens sur un flux qui mêle plusieurs runs.
4. **Retirer l'interrogation de 5 s faisait disparaître les entrées AgentPO.** Le journal hérité n'émet aucun événement : en 02-01 et 02-02, c'est `GET /api/runs` toutes les 5 s qui le relit. Or 17 des 19 lignes du dashboard viennent de ce journal. Une routine AgentPO finie pendant qu'Arnaud regarde ne serait plus jamais apparue, ni une marque héritée posée depuis un autre onglet.
5. **Le plan contredisait 02-02.** Selon l'AC-5, le run « apparaît EN_COURS » sur `/`, alors qu'après 02-02 `/` est la boîte, qui ne contient que des runs finis. L'historique devient en outre une requête filtrée et limitée (`{ items, total }`, `limit` 200) : y fusionner un `RunSummary` reçu par le flux aurait affiché des runs hors filtre.
6. **Les fixtures ne permettaient pas de prouver l'AC-5.** L'action s'appelle `cinq`, pas `cinq-secondes`. Son script n'écrit qu'une ligne, au bout de 5 s, donc on ne voit rien défiler. `ok.jsonl` n'a aucun appel d'outil. Le plan annonçait aussi deux scénarios différents pour le run claude (« transcript du 15 octobre » dans l'AC, `ok.jsonl` dans la tâche).

S'ajoutent des défauts qui auraient coûté cher sans bruit. Le debounce de 02-01, réutilisé pour le transcript, repousse son échéance à chaque écriture : un claude qui écrit toutes les 100 ms l'affame. Un id de `watch` n'était pas tenu de passer par l'index, donc un `runPath(id)` restait possible. Un `EventSource` fermé après un 503 ne se reconnecte jamais seul. La projection décrite ignore la moitié des types réels (`thinking_tokens`, `commands_changed`, `permission_denied`, blocs `thinking`, bloc `text` d'un `user` qui contient un skill entier). `files_modified` oubliait `serve.ts` et les fixtures. Enfin, le fichier se terminait par une balise `</output>` en double.

## 2. Ce qui est solide

- **L'architecture reste celle du grilling.** Un seul `EventSource` par onglet, une projection côté serveur, le transcript lu par offset d'octets, un `epoch` qui force le rechargement complet. Le serveur n'écrit rien de nouveau : `src/runners/**` et `worker.ts` restent hors du périmètre, comme ADR-0002 et ADR-0010 l'exigent.
- **La lecture est découpée sur l'octet 0x0A avant tout décodage.** C'est la bonne méthode : un octet de continuation UTF-8 ne vaut jamais 0x0A, donc une coupure au milieu d'un « é » ou d'un « 😀 » ne peut pas produire une ligne. J'ai vérifié que `appendTranscript` écrit `JSON.stringify(…) + '\n'` : LF seul, aucun saut de ligne brut dans une ligne, et le vrai fichier ne contient aucun `\r`.
- **`tool_result` n'est jamais transmis.** Seuls `ok` et `bytes` passent : le navigateur reçoit quelques Ko au lieu de 1,9 Mo.
- **L'abonnement par `watch` est limité aux onglets concernés.** Un onglet ne reçoit pas les transcripts de tous les runs. C'est ce qui permettra à M2 de suivre trois runs en parallèle sans arroser tous les onglets.
- **La sécurité de 02-01 s'applique sans changement.** `GET /api/events` passe la garde `Host`. La CSP `connect-src 'self'` couvre un `EventSource` de même origine. La réponse `text/event-stream` ne reçoit pas de CSP (réservée au HTML) et reçoit `Cache-Control: no-store` (préfixe `/api`). La déconnexion d'un client remonte bien jusqu'à `stream.onAbort`. J'ai lu dans `node_modules` que `@hono/node-server` 2.1.5 annule le lecteur sur `close` de la réponse.

## 3. Failles et risques latents

1. **Lecture par offset.**
   - Lignes plus longues que la fenêtre de lecture : 211 948 octets observés (voir le verdict).
   - Arriéré sans borne : `steps?from=0` sur un transcript de 20 Mo lit tout d'un coup, de façon synchrone, sur la boucle d'événements.
   - Aucun `closeSync` imposé. Un descripteur gardé ouvert sous Windows empêche de supprimer le dossier.
   - `EBUSY` sous OneDrive : rien ne disait que l'offset reste en place. Un reset à tort aurait renvoyé tout le transcript.
   - Un offset client qui ne tombe pas sur un début de ligne (fichier remplacé) aurait produit des étapes illisibles au lieu d'un reset.
2. **Projection face au format réel.**
   - Les types non cités n'avaient pas de règle. `thinking_tokens` (91 occurrences) aurait produit 91 étapes vides ou fait planter une projection qui n'attend que les types connus.
   - Le bloc `text` d'un `user` contient le texte complet d'un skill : projeté comme du « texte », il aurait inondé le panneau.
   - `permission_denied` est précisément l'information qu'Arnaud doit voir avant M3.
   - La limite de « 1 Ko sérialisée » était fausse en octets. Les chemins Windows doublent leurs `\` à l'échappement, et les accents comptent deux octets.
   - Une troncature par `slice` coupe une paire de substitution.
   - Les lignes de script n'avaient aucune troncature, alors qu'une seule ligne de JSON fait 100 Ko.
3. **Contenu sensible.** Ce n'est pas une frontière de sécurité : le transcript brut est déjà servi au même navigateur par `/api/runs/:id/transcript`. Le risque est d'affichage. Le panneau défile en clair et ouvert, pendant un partage d'écran Teams par exemple, alors que le transcript brut reste replié. Les commandes réelles sont des scripts Python et PowerShell multilignes, où un jeton passé en argument serait lisible. Le repli prévu, « les 120 premiers caractères du JSON », aurait aussi affiché le `content` d'un `Write`, d'une page Notion ou d'un message. Un résumé par nom d'outil « MCP Jira » mettait en outre du savoir métier dans `src/` (ADR-0001).
4. **Bus SSE.**
   - Blocage en tête de file (voir le verdict).
   - Pas de borne sur un `steps`. Un script qui crache 50 000 lignes produit un événement de plusieurs Mo, dépasse le seuil de 1 Mo, provoque une déconnexion, puis une reconnexion qui recommence : une boucle.
   - Le cycle de vie n'était pas décrit. Rien sur le nettoyage à l'abandon, sur le compteur de références des lecteurs, ni sur l'arrêt du hub avec le serveur. Sans cet arrêt, le minuteur du `ping` garde le processus de test en vie et `node --test` ne rend pas la main.
   - Un `watch` sur un run déjà fini ou supprimé n'avait pas de comportement défini.
   - Aucun plafond de clients.
   - Un `Origin` étranger pouvait ouvrir des flux. Il ne peut rien lire, faute de CORS, mais il occupe des lecteurs.
5. **Interaction avec l'index de 02-01.**
   - Debounce affamé (voir le verdict).
   - Si le transcript passait par `refresh`/`updated`, chaque `appendFileSync` serait devenu un `run` envoyé à tous les onglets, suivi d'un rechargement de liste dans chacun.
   - En mode dégradé (watcher mort), le tick de 2 s plus le traitement dépasse 2 s : l'AC n'était tenable qu'avec l'accélérateur que le grilling déclare non fiable.
6. **Reconnexion côté navigateur.**
   - Un nouvel `EventSource` (changement de route) n'envoie pas `Last-Event-ID`. Il faut donc recharger à chaque `hello`, pas seulement sur `resync`.
   - `CLOSED` après une réponse HTTP en erreur : jamais de reconnexion automatique.
   - `StrictMode` monte deux fois les effets en développement, donc deux connexions.
   - Le cas le plus probable n'était pas traité. Arnaud ouvre ses CR dans de nouveaux onglets depuis l'historique. Six onglets qui tiennent chacun un flux épuisent les six connexions de l'origine, et le septième onglet ne charge plus rien, pas même `/api/runs`.
7. **Interaction avec 02-02** (voir le verdict, point 5). Les listes doivent recharger leur requête courante, jamais fusionner localement. La boîte a besoin d'un bandeau « En cours » pour que l'AC-5 ait un sens sur `/`.
8. **Mouvement.** `MotionConfig reducedMotion="user"` (02-02) coupe les transformations, pas les boucles d'opacité : un indicateur qui pulse continuerait de pulser. Un `layout` sur chaque étape d'une liste de 1 000 éléments coûte cher à chaque ajout.
9. **Testabilité.**
   - Le seuil « 291 événements → moins de 60 Ko » ne peut pas être un test unitaire, puisque la fixture fait 60 lignes.
   - Une copie brute de 60 lignes du transcript réel aurait versionné dans git du contenu Jira et le texte d'un skill.
   - Rien ne prouvait que PowerShell 5.1 rend ses lignes au fil de l'eau quand sa sortie est redirigée. C'est un risque à mesurer, pas à supposer.
   - La vérification dans le navigateur, faite sur le vrai `runs/`, aurait ajouté des runs de démonstration non lus à la vraie boîte d'Arnaud.
10. **Ce que M2 exigera.** Trois runs en parallèle, donc `watch` de plusieurs ids (prévu, plafonné à 8). Stop : le worker écrit `ARRETE`, ce qui produit `updated` final puis `end`, sans travail en plus. Le lancement depuis le dashboard ouvre le suivi d'un nouvel id, ce qui demande une réouverture du flux, déjà prévue. Le plan pose les bases : cycle de vie propre, lecteurs partagés libérés, aucun blocage entre clients.

## 4. Upgrades appliqués au plan

### Must-Have (bloquants)

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Lecteur figé par une ligne de 212 Ko ; arriéré non borné ; descripteur et `EBUSY` non traités | AC-1, tâche 1 (précisions de `tail.ts`), faits relevés | Fenêtre de 256 Ko prolongée jusqu'au prochain `\n`, saut au-delà de 16 Mo, `more`, `closeSync` en `finally`, offset inchangé sur `EBUSY`/`EPERM`/`EACCES`, reset sur offset hors début de ligne, tests 300 Ko et 3 Mo |
| 2 | Projection en liste noire face à des types réels non prévus | AC-2, tâche 1 (précisions de `steps.ts`), faits relevés | Liste blanche explicite, `permission_denied` → `denied`, `thinking`/`thinking_tokens`/`commands_changed`/texte `user` ignorés, ligne illisible comptée, `line` pour tous les flux texte, tronquée |
| 3 | Pas d'identité d'étape, donc fusion flux + reprise impossible | AC-2 (`o`, `i`), AC-4, tâche 2 (lecteur créé à la taille courante), tâche 3 (fusion) | Offset de ligne source par étape, `lastTo` côté client, filtre `o ≥ lastTo`, trou → `steps?from=lastTo`, test « fusion = projection du fichier complet » |
| 4 | `id` SSE « offset ou séquence », rejeu promis sans tampon | Output, AC-3, tâche 2 (ids et reprise), tâche 3 (rechargement à chaque `hello`) | `id: <epoch>-<seq>`, aucun tampon, `resync` sur époque différente ou illisible, `retry: 2000`, rechargement à chaque `hello` |
| 5 | Blocage en tête de file et file sans limite | AC-3, tâche 2 (pas de blocage en tête de file, lecture), faits relevés | File par client sans `await` dans la diffusion, octets en attente et âge mesurés, fermeture à 1 Mo / 30 s, `steps` ≤ 500 étapes / 256 Ko, sink et horloge injectables |
| 6 | Cycle de vie et fuites non décrits | AC-3, tâche 2 (cycle de vie), `files_modified` (`serve.ts`), vérification | `onAbort` → retrait, compteur de références des lecteurs, libération sur `end`/`removed`, `hub.stop()` dans `close()`, minuteurs `unref`, `stats()` dans `/api/health`, test de 50 connexions |
| 7 | Ids de `watch` non tenus de passer par l'index | AC-3, tâche 2 (abonnement), vérification | Pré-filtre puis résolution par l'index seulement, 8 ids au plus, `hello.watching`, test de traversée, grep `runPath(` |
| 8 | Debounce affamé ; transcript qui aurait émis `updated` | AC-3, tâche 2 (précisions de `index.ts`) | Événement `transcript` distinct, throttle 100 ms puis 250 ms, aucun `updated`/`run`/`rescan`, tick de 2 s en filet, latence ≤ 3 s sans watcher, tests |
| 9 | Journal et marques héritées sans événement une fois l'interrogation retirée | AC-3, tâche 2 (entrées héritées), `files_modified` (`marks.ts`), critères de succès | `stat` du journal toutes les 5 s → `rescan`, marque héritée → `rescan`, test ≤ 7 s |
| 10 | Contradiction avec la boîte et l'historique filtré de 02-02 | Output, AC-5, tâche 3 (listes, bandeau « En cours »), faits relevés | Rechargement de la requête courante, regroupé par 500 ms, jamais de fusion locale ; bandeau « En cours » sur `/` |
| 11 | Fixtures incapables de prouver l'AC-5 ; scénarios contradictoires | AC-5, tâche 2 (fixtures), tâche 3 (vérification), `files_modified`, limites | `egrene.ps1` (une ligne par seconde), scénario `audit.jsonl` tiré de l'extrait, `FAKE_CLAUDE_DELAY_MS`, `cinq-secondes.ps1` protégé |
| 12 | `EventSource` mort après un 503 ; double connexion sous `StrictMode` | AC-5, tâche 3 (singleton, erreurs) | Module singleton, recréation avec attente progressive sur `CLOSED`, interrogation 10 s seulement hors connexion |
| 13 | Plan malformé et incomplet | Fin de fichier, frontmatter, contexte | `</output>` en double retiré ; `files_modified` complété (`serve.ts`, `marks.ts`, `test/index.test.ts`, fixtures, faux claude) ; ADR-0001, `serve.ts`, `marks.ts` ajoutés au contexte |

### Fortement recommandés

| # | Constat | Section du plan modifiée | Changement appliqué |
|---|---------|--------------------------|---------------------|
| 1 | Résumé par nom d'outil métier (« MCP Jira ») contraire à ADR-0001 ; repli qui affiche des contenus | Tâche 1 (résumé neutre), `<verify>` T1, vérification | Résumé par la première clé générique présente, clés de contenu retirées, `serveur/outil`, grep de neutralité |
| 2 | Secrets lisibles dans les commandes en partage d'écran | AC-2, tâche 1 (masquage) | Motifs `Bearer`, `token=`, `-Password`, `SecureString`, `user:pass@`, un test par motif |
| 3 | Chemins de 100 caractères qui ne disent rien | Tâche 1 (résumé neutre) | Chemin relatif au `cwd` du run, sinon tronqué par le début |
| 4 | 1 Ko compté en caractères ; demi-paires de substitution | AC-2, tâche 1 | Mesure en octets après `JSON.stringify`, troncature par points de code |
| 5 | Route `steps` sans validation ni borne | AC-4, tâche 2 (précisions de la route) | 400 sur `from` invalide, reset hors début de ligne, 2 Mo par réponse et `more`, run fini et run sans transcript définis |
| 6 | `Origin` étranger et nombre de clients illimité | AC-3, tâche 2 (garde) | 403 sur `Origin` non local pour `/api/events`, 503 au-delà de 16 clients, `guard.ts` inchangé |
| 7 | Six onglets ouverts qui épuisent les connexions de l'origine | AC-5, tâche 3 (erreurs) | Flux fermé après 30 s d'onglet caché, rouvert au retour |
| 8 | Panneau : défilement, rendu, volume, mouvement | AC-5, tâche 3 (panneau, mouvement réduit) | Conteneur à défilement propre, seuil de 48 px, bouton « Nouvelles étapes », texte brut, rattachement `toolUseId`, retrait des sous-agents, 2 000 étapes, opacité seule, indicateur statique sous mouvement réduit |
| 9 | Fixture tirée du réel versionnée telle quelle ; seuil de 60 Ko invérifiable en unitaire | Tâche 1 (fixtures), vérification | Extrait anonymisé (remplissage de même longueur), contrôle des 291 événements en vérification sur le vrai fichier, en lecture seule |
| 10 | Vérification navigateur qui pollue la vraie boîte | Tâche 3 (vérification), limites | `AGENTICOS_RUNS_DIR` et `AGENTICOS_STATE_DIR` temporaires |
| 11 | Mise en tampon éventuelle de PowerShell non mesurée | Tâche 2 (tests), vérification | Au moins 3 `steps` distincts pour `egrene`, sinon écart consigné, runners intacts |
| 12 | `watch` d'un run fini, run supprimé, fichier tronqué : comportements non définis | AC-3, tâche 2 (fin, abonnement, tests) | `end` immédiat, `removed` + libération, `steps` avec `reset: true`, testés |

### Différés (sans risque)

| # | Constat | Raison du report |
|---|---------|------------------|
| 1 | Fichier remplacé par un contenu de taille égale ou supérieure (restauration OneDrive) non détecté par la taille seule | Rare. Le contrôle « offset précédé d'un `\n` » attrape la plupart des cas ; une identité de fichier (`ino`, `birthtime`) pourra s'ajouter si l'endurance OneDrive de 02-04 le montre |
| 2 | `steps?from=` sur un vieux transcript déshydraté par OneDrive : lecture bloquante pendant le téléchargement | La route sert d'abord aux runs EN_COURS, dont le transcript est local ; l'épinglage `+P` arrive en 02-04 |
| 3 | Lectures synchrones sur la boucle d'événements | Bornées à 256 Ko par passe et 2 Mo par réponse ; elles sérialisent naturellement le lecteur partagé. Passage en asynchrone avec verrou par run si une mesure montre une gêne |
| 4 | Indicateur « réfléchit » tiré de `thinking_tokens` | Confort ; l'indicateur d'activité suffit pour R28 |
| 5 | Annonces aux lecteurs d'écran (`aria-live`) du panneau | Passe d'accessibilité prévue avec impeccable en M4 |
| 6 | Partage d'un seul flux entre onglets (BroadcastChannel, SharedWorker) | La fermeture après 30 s d'onglet caché règle le cas réel ; à revoir si le multi-onglet devient courant |
| 7 | Fin de run marquée (R29 : toast, son) | Hors du périmètre de ce plan ; la bascule vers le CR suffit ici |

## 5. Préparation audit et conformité

- **Preuves.** Chaque étape garde l'offset de sa ligne source : on peut retrouver la ligne exacte du transcript qui l'a produite. `/api/health` expose les clients, les lecteurs et les déconnexions pour lenteur. La vérification sur le vrai transcript (lecture seule) consigne au SUMMARY le nombre d'étapes et leur volume.
- **Échecs silencieux.** Une lecture en échec laisse l'offset en place et remonte dans `/api/health`. Une ligne illisible est comptée. Un client lent est fermé et compté. Un flux mort côté navigateur repasse en interrogation de 10 s, puis se rétablit seul. Plus rien ne s'arrête sans laisser de trace.
- **Frontières.** Aucun chemin n'est construit à partir d'une requête : `watch` et `steps` passent par l'index. `/api/events` refuse un `Origin` étranger. Le contenu des `tool_result` et des `Write` ne quitte jamais le serveur, et les secrets reconnaissables sont masqués. Le texte du panneau est rendu brut, jamais en markdown.
- **Reproductibilité.** Les fixtures sont anonymisées et versionnées. Le faux claude rejoue un scénario au rythme voulu. Les tests du hub tournent sans réseau, avec une horloge injectée. La vérification dans le navigateur se fait sur des dossiers temporaires.
- **Traçabilité.** Les écarts mesurés (mise en tampon de PowerShell, volume réel des étapes) vont au SUMMARY au lieu d'être supposés.

## 6. Barre de release finale

- **Avant de livrer :** AC-1 à AC-5 vertes. Ligne de 300 Ko et arriéré de 3 Mo testés. Fusion flux et reprise égale à la projection du fichier complet. 50 connexions sans fuite. Client lent sans effet sur les autres. Journal hérité visible en ≤ 7 s. Greps de neutralité et de `runPath(` conformes. Vrai transcript : moins de 60 Ko d'étapes, rien au-dessus de 1 Ko, aucun secret. Un seul flux par onglet, en build comme en `npm run dev`.
- **Risques restants :** les différés ci-dessus. Le plus probable est le n° 2 : un transcript déshydraté rouvert depuis l'historique, en attendant l'épinglage de 02-04.
- **Signature :** oui, avec les upgrades appliqués.

---

**Résumé :** Applied 13 must-have + 12 strongly-recommended upgrades. Deferred 7 items.
**Statut du plan :** mis à jour et prêt pour APPLY

---
*Audit réalisé par le workflow PAUL Enterprise Audit*
*Version du gabarit d'audit : 1.0*
