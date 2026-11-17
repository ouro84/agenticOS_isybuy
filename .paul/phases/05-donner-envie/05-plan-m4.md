# Plan M4 « Donner envie » — 17 novembre 2026

Écrit par le directeur de design de M4, en session autonome (Arnaud absent pour la journée, autonomie complète demandée). Référence de tous les lots de M4, avec `DESIGN.md` à la racine. Aucun fichier de code n'a été modifié pour écrire ce plan.

Périmètre (roadmap M4) : direction visuelle appliquée à tous les écrans, fin de run marquée (R29), iZy (R30). Critère de sortie : Arnaud trouve l'outil beau et ouvre le dashboard sans raison fonctionnelle. Interdits : séries, culpabilisation, clignotement continu, voix.

## 0. Méthode et direction retenue

### Comment la direction a été choisie

- Skill impeccable 4.6.0, surface en mode **Operate** (outil de travail), remplacement du monde visuel : le look de M1 à M3 était un premier jet technique (PRODUCT.md, « inféré »).
- Rendu réel relu à 1440×900 en clair et en sombre : Boîte CR, Actions, Historique, détail d'un run, palette. Navigation et lecture seules, aucun bouton d'action cliqué.
- Liste de sept mondes tirés de l'univers d'Arnaud, rangés par résonance, puis tirage `impeccable concept-seed --scope direction --mode operate`, qui a désigné le candidat n° 3. Référence du tirage : `seed:b3d4e70cd40e8384`.
- **Substitution déclarée** : le skill présente normalement le choix sur une page de décision et attend Arnaud. Arnaud étant absent et ayant demandé de trancher seul, la direction assignée est retenue sans page ni question ; les alternatives restent ouvertes (section 5, décision D1).

Les sept mondes (le n° 3 est assigné) :

1. La bande dessinée franco-belge en ligne claire : aplats, contour net, bulles natives. *Choix personnel d'impeccable, voir D1.*
2. La liasse autocopiante du bon de commande (le métier S2P d'Arnaud) : exemplaires blanc, jaune, rose, vert.
3. **La loge du concierge d'hôtel** : casiers à messages, lampe de message en attente, plaques de numéro, majordome qui résume. ← **retenu**
4. Le tableau des départs d'une gare.
5. Le bloc « Pendant votre absence » et les tampons encreurs du bureau.
6. Le plan du métro (les chaînes de runs comme des lignes).
7. Les plaques de rue émaillées.

### Challengers du tirage et verdicts

Chaque challenger a été fondu avec le produit puis jugé sur deux axes, identification d'Arnaud et clarté du produit.

| Challenger | Verdict | Discipline reprise dans la direction |
|---|---|---|
| Site japonais à haute densité | écarté | **Densité** : un registre réglé à filets au lieu d'une carte par run. |
| Flux vidéo vertical | écarté | **Un élément à la fois** : depuis un CR, « CR suivant non lu » sans repasser par la boîte (lot E, facultatif). |
| Manuel à intercalaires et calques | écarté | **Grammaire de mouvement stricte** : cinq gestes nommés, une seule courbe CSS. |
| Plan de zoo | écarté | **Aplat** : aucun dégradé nulle part, iZy compris. |
| Carte d'embarquement et tableau de porte | **compétitif** (clarté du produit) | **Allumé jusqu'à ce qu'on l'ait vu** et **réordonné sur place** : la lampe de non-lu, les lignes qui glissent en gardant leur identité. |
| Plaque à raies d'émission | écarté | **L'état par la forme** : chaque statut a un glyphe, pas seulement une teinte. |

### Contrat de direction

- **THESIS** : un cockpit d'agents qui se comporte comme la loge d'un concierge : ce qui est revenu attend dans des casiers, une lampe laiton dit « pour vous », iZy résume en une phrase. Il refuse la grille de tuiles KPI sur fond lavande à halo, et les cartes qui se soulèvent.
- **OWN-WORLD** : bandeau laque pétrole (#082c2e) plein écran, fond porcelaine froide (#eff6f6), surfaces blanches à filets de 1 px, laiton (#dca744 / #845a0f) réservé à l'attention, neuf couleurs de statut avec glyphes ; Bahnschrift pour plaques, titres et compteurs, Segoe UI Variable pour les phrases ; plaques à 4 px, aucun dégradé, aucune ombre sur le posé.
- **STORY** : Arnaud ouvre le dashboard entre deux tâches, voit quels casiers sont allumés, ouvre le pli le plus urgent, valide ou relance ; quand un run finit, il l'entend, le voit se poser, et iZy le commente.
- **FIRST VIEWPORT** (Boîte CR, 1440×900) : bandeau de 56 px (iZy et « AgenticOS » à gauche, onglets Boîte avec compteur laiton, Actions, Historique, bouton Ctrl+K à droite) ; titre « Boîte CR » en Bahnschrift 40 px ; tableau des casiers sur une ligne (En cours, À valider, Échecs, Partiels, OK) ; bande En cours si un run tourne ; puis le registre réglé du premier groupe. L'action primaire est le clic sur la ligne la plus haute.
- **FORM** : loge du concierge, candidat 3 sur 7 de la liste ordonnée, `seed:b3d4e70cd40e8384`. Geste signature : le tableau des casiers ; corollaire : le tampon du statut final.
- **FINISH** : unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

Le contrat est recopié par le lot I dans le brief de surface (`impeccable surface-brief write web/src/App.tsx …`), que cette session n'a pas écrit pour rester dans ses deux fichiers. Il ne doit jamais apparaître dans le code livré au navigateur.

## 1. iZy

### Forme

Un galet laiton avec une visière sombre et deux yeux, dessiné en SVG dans le code, sans image ni actif.

- `viewBox="0 0 64 64"`. Corps : `rect x=10 y=12 width=44 height=42 rx=20`, aplat `--color-laiton`. Visière : `rect x=16 y=22 width=32 height=17 rx=8.5`, aplat `--color-shell`. Yeux : deux capsules `--color-on-shell`, `width=5 height=10 rx=2.5`, centrées en x=25 et x=39, y=25.
- Anneau d'activité : arcs sur un cercle `r=29` centré (32, 33), trait 3 px `--color-status-en-cours` (`--color-on-shell` quand iZy est dans le bandeau sombre, pour garder 3:1). Un arc de 100° par run actif (trois au plus, ADR de la file), un arc en pointillés de 40° par run en file.
- Marque d'état : pastille de 14 px en haut à droite (cx=54, cy=12), fond `--color-status-<x>-soft`, glyphe du statut (losange pour A_VALIDER, triangle pour PANNE, croix pour ECHEC).
- Tailles : 32 px dans le bandeau (`--izy-size`), 160 px à l'inbox zero (`--izy-size-hero`), 16 px en favicon.

Composants (lot 0 puis lot G) : `web/src/izy/IzyFace.tsx` dessine une expression donnée, statique, propriétés `{ expression, size, activity: { active: number, queued: number }, mark?: RunStatus }`. `web/src/izy/Izy.tsx` y ajoute l'état, les transitions et la bulle.

### Emplacement

iZy **est le logo** : à gauche du bandeau, devant « AgenticOS ». Il reste visible sur tous les écrans (bandeau collant) et ne couvre jamais le contenu. C'est un bouton : clic ou Entrée ouvre son menu. Sa bulle s'ouvre sous lui. Les toasts de fin de run vivent ailleurs (en bas à droite) : les deux canaux ne se chevauchent pas.

### États visuels et déclencheurs

Deux canaux indépendants : **l'expression** (les yeux et la marque) dit l'état de la boîte et du lien ; **l'anneau** dit le travail en cours.

| Expression | Yeux | Marque | Déclencheur (première condition vraie, dans cet ordre) |
|---|---|---|---|
| `hors_ligne` | deux traits plats 7×2 ; corps en `--color-status-inconnu`, contour pointillé | aucune | `getLinkState() === 'offline'` depuis plus de 5 s (`web/src/events.ts`) |
| `panne` | deux barres 8×3 inclinées de ±12° vers l'intérieur | triangle PANNE ou croix ECHEC | la boîte (`useInbox`) contient un élément du groupe `echecs` non lu, fini depuis moins de `reglages.panne_heures` (24 h par défaut) |
| `a_valider` | capsules agrandies 6×12 | losange A_VALIDER | la boîte contient au moins un élément du groupe `a-valider` |
| `content` | arcs vers le haut (trait 3 px, sans remplissage) | aucune | `inbox.total === 0` |
| `concentre` | capsules 5×7 décalées de 3 px vers la droite | aucune | au moins un run `EN_COURS` non en file (`useRuns({ status: ['EN_COURS'] })`, la même requête que `RunningBand`) |
| `neutre` | capsules 5×10 | aucune | sinon |

Anneau : visible dès qu'un run `EN_COURS` existe, quelle que soit l'expression. Il ne tourne pas : un arc apparaît (geste « entrer ») quand un run démarre et disparaît (« sortir ») quand il finit. Rien ne bouge entre deux événements.

Les échecs hérités d'AgentPO, anciens et non lus, ne mettent pas iZy en `panne` : ils sont dans la boîte, c'est suffisant. Seule une panne récente change sa mine.

Mouvements d'iZy (tous désactivés en mouvement réduit, l'expression change alors sans transition) :
- changement d'expression : les attributs des yeux s'animent en 200 ms (`--motion-base`, `--ease-out`) ;
- clignement : uniquement en `neutre` et `concentre`, onglet visible, une fois toutes les 12 à 30 s (intervalle aléatoire), yeux à 10 % de hauteur pendant 140 ms ; jamais deux de suite, jamais pendant que la bulle est ouverte ;
- passage à `content` : un saut unique de 4 px (ressort de « glisser ») ;
- début de réplique : double clignement unique.

### La bulle

- **Quand elle parle** : sur un signal (liste plus bas) dont l'événement a des répliques dans `persona.yaml`, selon le réglage « Bulles » : `toutes` (défaut), `importantes` (fins de run hors OK, A_VALIDER, `cr_oublie`, lien coupé), `aucune`. Jamais pendant que la palette est ouverte : la réplique attend sa fermeture, puis est abandonnée si elle a plus de 30 s.
- **Combien de temps** : 4 s + 60 ms par caractère, borné entre 5 et 12 s. Survol ou focus clavier dans la bulle : le compte à rebours s'arrête.
- **File** : une réplique affichée, une en attente au plus. Une nouvelle réplique plus prioritaire remplace celle en attente (priorité : panne et échec > à valider > fin de run > lien > ambiance). Deux fins de run ou plus en 10 s donnent une seule réplique `lot_termine`.
- **Cadence** : les répliques d'ambiance (`debut_journee`, `inactivite`, `cr_oublie`, `lien_retabli`) jamais à moins de 2 min d'une autre réplique ; `cr_oublie` une fois par jour au plus ; `inactivite` une fois toutes les 3 h au plus.
- **La faire taire** : bouton × dans la bulle ; Échap quand la bulle a le focus ou qu'aucune modale n'est ouverte ; clic sur iZy ouvre le menu avec « Bulles : toutes / importantes / aucune », « Son : activé / coupé », « Tester le son », et « Ce que j'ai dit » (les 10 dernières répliques, effacées au rechargement). Commandes équivalentes dans la palette (lot F).
- **Accessibilité** : la bulle n'est pas annoncée (`aria-live="off"`) parce que le toast annonce déjà le même événement ; l'historique du menu la rend relisible. iZy porte `aria-label="iZy : <expression en clair>"`, par exemple « iZy : un compte rendu attend votre décision ».
- **Contenu** : texte brut, jamais de HTML ni de Markdown. Un lien d'action facultatif sous la phrase (« Ouvrir le CR », « Ouvrir la boîte ») quand le signal porte un run.

### Les signaux (source commune d'iZy et de la fin de run)

Module `web/src/signals.ts` (lot S). Il s'abonne au bus existant (`subscribe` de `web/src/events.ts`), lit la boîte et la liste des runs `EN_COURS`, et publie des signaux sémantiques. iZy, les toasts, le son, le tampon et la lampe s'y abonnent ; aucun ne relit le bus brut.

| Signal | Condition | Variables fournies |
|---|---|---|
| `run_lance` | événement `run` d'un id inconnu au statut `EN_COURS`, créé il y a moins de 2 min | `action` |
| `run_fini` | événement `run` dont le statut passe de `EN_COURS` à un statut final ; ou id inconnu, statut final, fini il y a moins de 2 min (run très court) | `action`, `statut`, `statut_libelle`, `duree`, `cout`, `cause`, `n_propositions` |
| `rattrapage` | retour de l'onglet après une coupure du flux : `hello` avec `resync`, puis lecture `GET /api/runs?from=<instant de la coupure>` ; les runs finis depuis | `n`, `resume` |
| `inbox_zero` | la boîte passe de `total > 0` à `0` (pas au premier chargement) | aucune |
| `debut_journee` | premier chargement visible du jour civil, boîte chargée (`localStorage agenticos:izy:jour`) | `heure`, `n_cr` |
| `cr_oublie` | au chargement puis toutes les heures : élément non lu fini depuis plus de `reglages.oubli_jours` | `action`, `jours` |
| `inactivite` | onglet visible, aucun run en cours, boîte vide, aucun signal depuis `reglages.inactivite_minutes` | aucune |
| `lien_coupe` / `lien_retabli` | `LinkState` passe à `offline` depuis 5 s / revient à `open` | aucune |
| `persona_rechargee` | événement SSE `persona` | `n` (nombre de répliques chargées) |

Les fonctions de dérivation sont pures (état précédent + événement → signaux) et testées dans `test/signals.test.ts`.

### `persona.yaml`

**Où** : à la racine du dépôt, à côté de `actions.yaml` (personnalité de l'OS, pas savoir métier : compatible ADR-0001). Versionné. Arnaud l'édite à la main.

**Route** : `GET /api/persona` → `200 { version, nom, reglages, evenements, erreurs, empreinte }`. Fichier absent ou illisible : `200` avec `evenements: {}` et l'erreur dans `erreurs` (iZy se tait, change toujours de mine). Fichier invalide après un chargement réussi : la dernière version valide reste servie, l'erreur est ajoutée à `erreurs` et à `/api/health` (clé `persona`).

**Rechargement à chaud (ADR-0008)** : même mécanique que le registre (ADR-0013). `src/server/persona.ts` expose une sonde d'empreinte (taille, date, condensat) ; `serve.ts` la passe à l'`EventHub` comme option `personaChanged` ; le balayage de 5 s l'interroge et diffuse un événement SSE **`persona`** (pas `rescan`, pour ne pas recharger les listes). Le client relit `/api/persona`, remet ses tirages à zéro et émet `persona_rechargee`. Délai entre la sauvegarde et la nouvelle réplique : 5 s au plus.

**Schéma exact** :

```yaml
# persona.yaml — répliques d'iZy (ADR-0008). Rechargé à chaud, sans redémarrer le serveur.
version: 1
nom: iZy
reglages:
  part_glados: 0.35        # probabilité de tirer dans la banque glados quand l'événement en a une (0 à 1)
  panne_heures: 24         # une panne plus récente que ça met iZy en mine « panne »
  oubli_jours: 3           # un CR non lu depuis ce nombre de jours déclenche cr_oublie
  inactivite_minutes: 45   # calme plat avant une réplique d'ambiance
evenements:
  <evenement>:
    jarvis:                # obligatoire, au moins 5 répliques
      - "texte avec {variable}"
    glados:                # facultatif ; si présent, au moins 5 répliques
      - "texte"
    part_glados: 1.0       # facultatif, remplace reglages.part_glados pour cet événement
```

Validation (serveur, `src/server/persona.ts`, testée dans `test/persona.test.ts`) :
- `version` vaut 1 ; clés d'événement parmi la liste ci-dessous, une clé inconnue est une erreur non bloquante (ignorée et signalée) ;
- chaque réplique : chaîne d'une ligne, 1 à 280 caractères, caractères de contrôle et bidi retirés ;
- variables entre accolades, uniquement celles de l'événement ; une réplique avec une variable inconnue est écartée et signalée ;
- moins de 5 répliques dans une banque : avertissement (ADR-0008), pas d'erreur ;
- fichier de 64 Ko au plus.

Événements, variables, banque GLaDOS :

| Événement | Variables | GLaDOS |
|---|---|---|
| `run_lance` | `{action}` | non |
| `run_ok` | `{action}` `{duree}` `{cout}` | non |
| `run_partiel` | `{action}` `{duree}` `{cause}` | non |
| `run_panne` | `{action}` `{duree}` `{cause}` | oui, `part_glados` 0.35 |
| `run_echec` (ECHEC, TIMEOUT) | `{action}` `{statut_libelle}` | oui, 0.35 |
| `run_a_valider` | `{action}` `{n_propositions}` | non |
| `run_inconnu` | `{action}` | non |
| `run_arrete` | `{action}` | non |
| `lot_termine` | `{n}` `{resume}` | non |
| `inbox_zero` | aucune | non |
| `debut_journee` | `{heure}` `{n_cr}` | non |
| `debut_journee_vide` | `{heure}` | non |
| `inactivite` | aucune | non |
| `cr_oublie` | `{action}` `{jours}` | oui, `part_glados` 1.0 au-delà de 7 jours |
| `lien_coupe` | aucune | oui, 0.35 |
| `lien_retabli` | aucune | non |
| `persona_rechargee` | `{n}` | non |

Variables mises en forme par le client avant le tirage : `{duree}` par `format.ts` (« 1 min 22 s »), `{cout}` (« 0,42 $ »), `{n_cr}` (« 1 CR », « 3 CR »), `{n_propositions}` (« 1 proposition », « 2 propositions »), `{resume}` (« 2 OK, 1 en panne »), `{jours}` (« 4 »), `{heure}` (« 9 h 12 »). Une variable sans valeur (coût inconnu, pas de cause) écarte les répliques qui l'utilisent pour ce tirage ; s'il n'en reste aucune, iZy se tait.

**Tirage sans répétition immédiate** (client, `web/src/izy/persona.ts`, pur et testé) : un sac par couple (événement, banque). Le sac est une permutation aléatoire des répliques ; chaque tirage retire la première ; sac vide → nouvelle permutation dont la première réplique diffère de la dernière tirée. Le choix de la banque (jarvis ou glados) se fait avant, selon `part_glados`. Les sacs vivent en mémoire et sont remis à zéro quand `persona.yaml` change.

**Règle d'écriture** (en commentaire de tête du fichier) : iZy vouvoie ; il ironise sur les agents, les machines, la situation, jamais sur Arnaud ; il ne compte jamais une absence, ne presse pas, ne reproche pas.

### Trois répliques d'exemple par événement

Le lot P en écrit au moins cinq par banque ; celles-ci donnent le ton.

- `run_lance` : « {action} est parti. Je garde un œil dessus. » · « C'est lancé. Je vous fais signe quand {action} rendra sa copie. » · « {action} en route. Il prendra le temps qu'il faut, moi aussi. »
- `run_ok` : « {action} a terminé en {duree}. Tout est en ordre. » · « Compte rendu de {action} déposé. Rien à signaler, ce qui est déjà quelque chose. » · « {action} : OK, {duree}, {cout}. Une soirée sans histoire. »
- `run_partiel` : « {action} a fait une partie du travail. Le reste est expliqué dans le CR. » · « Résultat partiel pour {action}. Il a ses raisons : {cause} » · « {action} rend une copie incomplète, mais honnête. »
- `run_panne`, jarvis : « {action} est en panne. La cause est notée : {cause} » · « Petit contretemps : {action} n'a pas abouti. Le CR dit pourquoi. » · « {action} s'est arrêté net. Le détail vous attend en haut de la boîte. »
- `run_panne`, glados : « Panne de {action}. Je l'aurais parié, mais personne ne m'a demandé. » · « {action} a échoué. Pour la science, je conserve le transcript. » · « Félicitations à {action} : un échec complet, documenté et horodaté. »
- `run_echec`, jarvis : « {action} n'a pas pu aller au bout : {statut_libelle}. Le transcript est là si besoin. » · « Échec technique sur {action}. Ce n'est pas l'agent, c'est la tuyauterie. » · « {action} : {statut_libelle}. J'ai rangé ce qui pouvait l'être. »
- `run_echec`, glados : « {action} : {statut_libelle}. Les machines ont leurs mauvais jours. Celle-ci en collectionne. » · « Encore {action}. Je commence à reconnaître sa façon d'échouer. » · « {statut_libelle}. Le processus a choisi la liberté. Je respecte, sans approuver. »
- `run_a_valider` : « {action} a {n_propositions} à vous soumettre. Rien ne part sans votre accord. » · « Un pli à signer : {action} attend votre décision. » · « {action} a fini sa part. La suite vous appartient. »
- `run_inconnu` : « {action} a fini sans dire comment. Le CR vous éclairera, peut-être. » · « {action} est rentré sans statut. Je le classe à part. » · « Fin de {action}, verdict introuvable. Je n'invente rien. »
- `run_arrete` : « {action} est arrêté, comme demandé. » · « Arrêt confirmé pour {action}. Le CR dira où il en était. » · « Bien. {action} se repose. »
- `lot_termine` : « {n} runs viennent de finir : {resume}. » · « Arrivage groupé : {resume}. » · « {n} comptes rendus d'un coup. {resume}. »
- `inbox_zero` : « Tout est lu. Je n'ai plus rien à vous dire, ce qui est rare. » · « Boîte vide. Je range le comptoir. » · « Plus un seul CR en attente. Profitez-en, je surveille. »
- `debut_journee` : « Bonjour. {n_cr} à relire, le plus pressé en haut. » · « Bonjour. {n_cr} vous attendent, rangés par urgence. » · « {heure}. Le café d'abord, ou {n_cr} d'abord ? »
- `debut_journee_vide` : « Bonjour. Rien à relire ce matin. » · « Bonjour. La boîte est vide, les agents attendent vos ordres. » · « {heure}, boîte vide. Une journée qui commence bien. »
- `inactivite` : « Aucun run en cours. Je fais les cent pas dans la loge. » · « Calme plat. Si une action vous démange, Ctrl+K. » · « Les agents se reposent. Moi aussi, d'un œil. »
- `cr_oublie`, jarvis : « Le CR de {action} attend depuis {jours} jours. Il est patient, c'est son métier. » · « Un compte rendu de {action} prend la poussière depuis {jours} jours. Je l'ai remis sur le dessus. » · « {action} a laissé un CR il y a {jours} jours. Il tient toujours. »
- `cr_oublie`, glados : « Le CR de {action} a {jours} jours. À ce rythme, il passera aux archives. Dommage, il est bien écrit. » · « {jours} jours. Le CR de {action} est désormais un document historique. » · « Je ne dis rien. Le CR de {action} non plus, depuis {jours} jours. »
- `lien_coupe`, jarvis : « Je n'entends plus le serveur. J'affiche ce que je sais et je réessaie. » · « Ligne coupée avec le serveur. Les données affichées peuvent dater. » · « Le serveur ne répond plus. Je reste à l'écoute. »
- `lien_coupe`, glados : « Le serveur ne répond plus. Je ne le prends pas personnellement. » · « Silence radio. Le serveur a dû trouver mieux à faire. » · « Plus de serveur. Je continue seul, comme toujours. »
- `lien_retabli` : « Le serveur est de retour. Je remets tout à jour. » · « Ligne rétablie. Rien de perdu. » · « Revoilà le serveur. Je reprends le fil. »
- `persona_rechargee` : « Nouveau répertoire : {n} répliques. Je répète en silence. » · « {n} répliques chargées. On verra à l'usage. » · « Texte reçu. Je l'apprends tout de suite. »

## 2. Fin de run marquée (R29)

### À l'écran, selon le statut final

Tout part du signal `run_fini`. Le tampon et la lampe sont communs à tous les statuts ; ce qui varie est le toast, le son et iZy.

| Statut | Toast (durée) | Son | iZy |
|---|---|---|---|
| `OK` | 6 s | un tintement, mi6 (1318,5 Hz) | réplique `run_ok` si Bulles = toutes |
| `PARTIEL` | 8 s | un tintement court, do6 (1046,5 Hz) | `run_partiel` |
| `A_VALIDER` | 12 s, lien « Décider » | deux tintements mi6 à 180 ms d'écart | mine `a_valider`, `run_a_valider` |
| `INCONNU` | 8 s | un tintement court, do6 | `run_inconnu` |
| `PANNE` | 12 s | deux notes descendantes, mi5 puis do5, sourdes | mine `panne`, `run_panne` |
| `ECHEC`, `TIMEOUT` | 12 s | comme PANNE | mine `panne`, `run_echec` |
| `ARRETE` | 4 s | aucun (c'est le geste d'Arnaud) | `run_arrete` si Bulles = toutes |

Commun :
- **Registre** (Boîte, Historique) : la ligne du run quitte la bande En cours et se place dans son groupe par « glisser » ; sa lampe laiton s'allume par « allumer » ; le casier concerné allume sa lampe. Le chiffre change sans décompte.
- **Détail du run ouvert** : la plaque EN_COURS laisse place à la plaque finale par « tamponner » ; pas de toast pour ce run (Arnaud regarde déjà), le son joue.
- **Plusieurs fins en moins de 10 s** : un toast par run, trois visibles au plus, au-delà un toast « + n autres » ; un seul son, celui du statut le plus grave (PANNE > ECHEC > TIMEOUT > A_VALIDER > PARTIEL > INCONNU > OK) ; une seule réplique `lot_termine`.

### Le son

- **Synthétisé par Web Audio**, aucun fichier (CSP intacte, rien à fournir). Module `web/src/finish/sound.ts`.
- Tintement de sonnette de comptoir : un oscillateur sinus à la fréquence f et un partiel à 2,76 f (inharmonique, timbre de cloche) au tiers du volume ; attaque 5 ms, décroissance exponentielle jusqu'à 0,0001 en 1,4 s (0,9 s pour la version courte). Note sourde des échecs : onde triangle, filtre passe-bas à 1 800 Hz, décroissance 0,6 s.
- **Volume** : gain maître 0,25 par défaut, réglable de 0 à 1 par pas de 0,05 dans le menu d'iZy.
- **Couper** : menu d'iZy (« Son : activé / coupé », « Tester le son ») et palette (« Couper le son », « Activer le son »).
- **Stockage** : `localStorage`, clé `agenticos:prefs:v1`, valeur `{ "son": { "actif": true, "volume": 0.25 }, "bulles": "toutes" }`, lue et écrite par `web/src/prefs.ts` (lot S), synchronisée entre onglets par l'événement `storage`. C'est une préférence de navigateur, pas un état du système : elle ne contredit pas « les fichiers sont la vérité » (décision D7).
- **Politique d'autoplay** : le contexte audio est créé au premier geste d'Arnaud dans l'onglet (pointerdown ou keydown). Avant ce geste, aucun son ; l'entrée « Son » du menu affiche « en attente d'un clic dans la page ».
- **Plusieurs onglets** : un seul joue. Chaque son prend le verrou `navigator.locks.request('agenticos:son:<id du run>', { ifAvailable: true })` et le garde 3 s ; un onglet qui n'obtient pas le verrou se tait. Même verrou pour les toasts.
- **Cadence** : un son toutes les 2 s au plus.

### Le toast

- `web/src/finish/Toasts.tsx` et `toast.css`, montés dans `App.tsx`. Anatomie dans `DESIGN.md` (composant Toast).
- Le toast entier est un lien vers le run ; bouton × séparé ; survol ou focus clavier : le compte à rebours s'arrête.
- Annonce : région `role="status"` (`aria-live="polite"`) commune ; les fins en PANNE, ECHEC et TIMEOUT y entrent aussi en `polite` (pas d'alerte qui interrompt une lecture d'écran).
- Entrée « entrer », sortie « sortir », empilement par « glisser ».
- Raccourci : `Alt+O` ouvre le run du dernier toast ; `Échap` ferme le dernier toast quand il a le focus.

### Onglet non visible

- **Titre** : `document.title` suit toujours la boîte, `(14) Boîte CR · AgenticOS`, sans rien de plus (la vérité, pas une alerte).
- **Favicon** : iZy en 16 px ; quand un run finit pendant que l'onglet est caché, une lampe laiton apparaît sur la favicon jusqu'au retour (SVG en `data:`, autorisé par `img-src 'self' data:`).
- **Son** : joue si le flux est ouvert. Aujourd'hui `events.ts` ferme le flux 30 s après que l'onglet est caché. Proposition retenue par défaut (D9) : **garder le flux ouvert tant que le son est actif**, pour que la fin d'un run long s'entende pendant qu'Arnaud est dans Jira. Son coupé : comportement actuel.
- **Toasts** : pas affichés en arrière-plan. Au retour, si des runs ont fini pendant l'absence de l'onglet (signal `rattrapage`), un seul toast de synthèse, « Terminés entre-temps : 2 OK, 1 en panne », ouvre la Boîte ; iZy dit `lot_termine`. Pas de son au retour.
- **Toasts Windows** : hors périmètre (M5, R25).

## 3. Lots

Règles communes : chaque lot lit `DESIGN.md` et ce plan, charge le skill impeccable (mode Operate, sans relancer `init` ni le tirage) et lit `reference/craft-floor.md` avant d'éditer ; il ne touche qu'aux fichiers de sa liste ; il ne crée aucune valeur hors jetons ; il lance `npm run typecheck`, `npm run build`, `npm test` avant de rendre ; il finit par `graphify update .` et un commit en français rattaché à l'issue M4.

### Vagues

1. **Maintenant**, en parallèle de M3, fichiers neufs uniquement : **S**, **P** (sans la route), **H1** (son seul).
2. **Quand l'écran des propositions de M3 (lot F de M3 : `Proposals.tsx`, `proposals.css`, `RunDetailView.tsx`, `RunRow.tsx`, `api.ts`, `text.ts`) et le travail en cours de 03-05 (`ActionFormView.tsx`, `launch.css`, `web/src/launch.ts`, modifiés dans l'arbre ce matin) sont commités** : **0**, seul.
3. **Après 0**, en parallèle : **B, C, D, E, F, G, H2**. Pour limiter la concurrence sur typecheck et build, quatre agents à la fois au plus, dans cet ordre de valeur : E, B, G, H2, puis D, C, F. La route de **P** attend le lot E de M3 (`app.ts`).
4. **Après tout le reste** : **I**.

### Lot S — Signaux et préférences

- Fichiers : `web/src/signals.ts` (neuf), `web/src/prefs.ts` (neuf), `web/src/events.ts` (événement `persona` ; flux gardé ouvert en arrière-plan quand `prefs.son.actif`), `test/signals.test.ts` (neuf), `test/prefs.test.ts` (neuf).
- Dépend de : rien. `events.ts` n'est touché ni par M3 ni par un autre lot de M4.
- Fini quand : les tests couvrent chaque ligne du tableau des signaux (dont run très court, reconnexion sans doublon, rattrapage, passage à zéro, premier chargement à zéro sans signal) ; en build de développement, un run lancé sur l'instance de vérification affiche `run_lance` puis `run_fini` une seule fois dans la console (journal limité à `import.meta.env.DEV`).

### Lot P — Persona côté serveur

- Fichiers : `persona.yaml` (neuf, au moins 5 répliques par banque, ton de la section 1), `src/server/persona.ts` (neuf), `src/server/serve.ts`, `src/server/events.ts` (option `personaChanged`, événement `persona`), `src/server/app.ts` (route `GET /api/persona`, **après le lot E de M3**), `test/persona.test.ts` (neuf), `test/events.test.ts` (un cas).
- Dépend de : rien pour le chargeur, le fichier et les tests ; M3 lot E pour la route.
- Fini quand : `curl http://127.0.0.1:<port>/api/persona` rend le JSON ; une réplique modifiée dans `persona.yaml` arrive sur le flux en 5 s (`event: persona`) ; un fichier cassé garde la version précédente et apparaît dans `/api/health`.

### Lot 0 — Fondations

- Fichiers : `web/src/tokens.css` (toutes les valeurs de `DESIGN.md`, tous les anciens noms gardés, nouveaux jetons) ; `web/src/styles.css` (base, bandeau, plaques, boutons, champs, panneaux, prose, états ; réunit les doublons `.badge` et `.section` aujourd'hui aussi dans `live.css`, et `.btn` aussi dans `chain.css`) ; découpage mécanique de `web/src/screens.css` en `web/src/inbox.css` (`.runs`, `.run`, `.group`, `.readbar`, `.zero`, `.indexing`) et `web/src/history.css` (`.search`, `.toolbar`, `.seg`, `.chips`, `.control`, `.field`, `.resultline`, `.badge--toggle`), `.btn` et `.icon` et `.visually-hidden` vers `styles.css`, puis suppression de `screens.css` ; déplacement de `.topbar` et `.palette-trigger` de `launch.css` vers `styles.css` ; suppression des doublons dans `live.css` et `chain.css` (seule retouche de ces fichiers dans ce lot) ; `web/src/main.tsx` (imports) ; `web/src/App.tsx` (`MotionConfig reducedMotion="user"`) ; `web/src/components/Header.tsx` (bandeau, `IzyFace` statique en `neutre`) ; `web/src/components/StatusBadge.tsx` (plaque) ; `web/src/components/StatusGlyph.tsx` (neuf, dix glyphes) ; `web/src/izy/IzyFace.tsx` (neuf, toutes les expressions, statique) ; `web/index.html` (favicon iZy en `data:`).
- Dépend de : M3 lot F et 03-05 commités (vague 2).
- Fini quand : les cinq écrans s'affichent sans régression de mise en page à 1440×900 et 960×1040, en clair et en sombre ; le bandeau laque et iZy statique sont en place ; toutes les plaques ont leur glyphe ; aucune animation `infinite` d'opacité ne reste (`grep -n "infinite" web/src/*.css` ne rend que l'arc EN_COURS et le spinner) ; aucun halo ni dégradé (`grep -n "gradient" web/src` vide) ; l'écran des propositions de M3 garde ses couleurs à valider.

### Lot B — Boîte CR et casiers

- Fichiers : `web/src/components/InboxView.tsx`, `web/src/components/RunRow.tsx`, `web/src/components/InboxZero.tsx`, `web/src/components/Casiers.tsx` (neuf), `web/src/inbox.css`.
- Dépend de : 0, S. `RunRow.tsx` passe par M3 lot F avant.
- Fini quand : le tableau des casiers apparaît en tête de la Boîte, un casier par groupe, chiffres justes, ancres qui défilent et posent le focus ; le registre est un panneau réglé, lampe laiton sur les non-lus, aucun soulèvement au survol ; un run fini sur l'instance de vérification glisse dans son groupe et allume sa lampe et celle de son casier ; l'inbox zero montre iZy en grand (`IzyFace` `content`), le « 0 », et se joue une seule fois ; à 960 px les casiers passent sur deux lignes, sous 44rem les lignes passent sur deux rangs.

### Lot C — Historique

- Fichiers : `web/src/components/HistoryView.tsx`, `web/src/components/HistoryToolbar.tsx`, `web/src/history.css`.
- Dépend de : 0. Les lignes de résultat sont celles du lot B (`RunRow`, `inbox.css`) : C ne les restyle pas.
- Fini quand : recherche, sélecteur d'action, période en groupe segmenté, puces de statut en plaques à bascule avec glyphes ; l'état « aucun résultat » propose « Effacer les filtres » ; tout se pilote au clavier dans l'ordre visuel.

### Lot D — Actions, formulaire, déclencheurs, registre

- Fichiers : `web/src/components/ActionsView.tsx`, `web/src/components/ActionFormView.tsx`, `web/src/components/TriggerCards.tsx`, `web/src/components/RegistryIssues.tsx`, `web/src/launch.css`, `web/src/triggers.css`, `web/src/registry.css`.
- Dépend de : 0, et 03-05 commité.
- Fini quand : cartes d'action plates à filet, identifiant en mono, plaque de runner ; bouton « Lancer » primaire ; formulaire aux champs de `DESIGN.md` avec erreurs à glyphe ; bandeau d'erreurs du registre au modèle « Erreur » ; le texte « Tu peux aussi le lancer… » réécrit à l'infinitif ; aucun lancement réel pendant la vérification.

### Lot E — Détail d'un run et suivi en direct

- Fichiers : `web/src/components/RunDetailView.tsx`, `LivePanel.tsx`, `RunningBand.tsx`, `Activity.tsx`, `StepIcon.tsx`, `Queue.tsx`, `StopButton.tsx`, `Chain.tsx`, `NextActions.tsx`, `Transcript.tsx`, `Markdown.tsx`, `Proposals.tsx` (restyle seul) ; `web/src/live.css`, `web/src/chain.css`, `web/src/proposals.css`.
- Dépend de : 0, S, et M3 lot F commité (impératif : `RunDetailView.tsx`, `Proposals.tsx`, `proposals.css`).
- Fini quand : fiche unique à filets ; cause en bandeau à liseré ; CR en panneau à 72ch, métadonnées repliées ; arc EN_COURS qui tourne lentement, sans pulsation ; un run qui finit sous les yeux joue « tamponner » une fois ; bande En cours en registre ; Stop en bouton danger, confirmation en deux temps conservée ; écran des propositions aux jetons de `DESIGN.md` sans changement de comportement ; facultatif : lien « CR suivant non lu ».

### Lot F — Palette Ctrl+K

- Fichiers : `web/src/components/CommandPalette.tsx`, `web/src/palette.css`, `web/src/palette.ts`.
- Dépend de : 0, S (commandes de préférences).
- Fini quand : la palette suit `DESIGN.md` (voile sans flou, sélection à liseré, groupes en Label) ; commandes « Couper le son » / « Activer le son » et « Bulles d'iZy : toutes / importantes / aucune » qui changent `prefs` ; ouverture et fermeture en « entrer » et « sortir ».

### Lot G — iZy côté client

- Fichiers : `web/src/izy/Izy.tsx`, `web/src/izy/state.ts`, `web/src/izy/persona.ts`, `web/src/izy/Bubble.tsx`, `web/src/izy/IzyMenu.tsx`, `web/src/izy/izy.css` (tous neufs), `web/src/izy/IzyFace.tsx` (animations ajoutées sans changer ses propriétés), `web/src/components/Header.tsx` (remplace `IzyFace` par `Izy`), `test/izy-state.test.ts` et `test/izy-persona.test.ts` (neufs).
- Dépend de : 0, S ; P pour la route (avant elle, une réponse de `/api/persona` en fixture dans les tests).
- Fini quand : chaque expression se voit sur l'instance de vérification (couper le serveur pour `hors_ligne`, une fixture de panne récente, une A_VALIDER, boîte vide) ; l'anneau a un arc par run actif ; la bulle parle sur `run_fini`, se tait avec ×, Échap et le réglage ; le menu montre l'historique ; tirage sans répétition prouvé par test ; mouvement réduit : aucun clignement, aucun saut.

### Lot H — Fin de run

- H1 (vague 1) : `web/src/finish/sound.ts` (neuf), avec un test de la table statut → motif.
- H2 (vague 3) : `web/src/finish/Toasts.tsx`, `web/src/finish/toast.css`, `web/src/finish/useFinish.ts` (neufs), `web/src/App.tsx` (montage).
- Dépend de : S ; 0 pour H2.
- Fini quand : sur l'instance de vérification, un run OK, un en PANNE, un A_VALIDER donnent chacun le toast, le son et la durée du tableau de la section 2 ; trois fins simultanées donnent trois toasts et un seul son ; le détail ouvert ne reçoit pas de toast ; « Tester le son » joue dans le menu ; titre et favicon suivent ; au retour d'un onglet caché, un toast de synthèse sans son.

### Lot I — Clôture

- Fichiers : `docs/adr/0016-direction-visuelle-et-izy.md` (neuf : `persona.yaml` servi par route et événement SSE `persona`, son synthétisé, préférences en `localStorage`, flux gardé ouvert en arrière-plan) ; `docs/PRD.md` (précisions de R29 et R30) ; `docs/guide-utilisateur.md` (iZy, son, bulles) ; `DESIGN.md` réécrit en mode scan par l'agent `impeccable:impeccable-documenter`, avec son sidecar `.impeccable/design.json` ; brief de surface avec le contrat de direction ; revue finale par `impeccable:impeccable-finish-reviewer` ; `PRODUCT.md` (« Non décidé : le son » devient décidé) ; `.paul/` (STATE, SUMMARY).
- Dépend de : tous les autres lots.
- Fini quand : le détecteur ne remonte rien de bloquant sur `web/src`, la revue finale rend son verdict, `DESIGN.md` décrit ce qui est livré, et l'issue M4 liste ce qui reste à juger par Arnaud.

## 4. Vérification

### Environnement

- **Ne jamais vérifier sur les runs réels d'Arnaud en lançant des actions.** Les états vivants (EN_COURS, fin de run, A_VALIDER, panne récente, file) se produisent sur une instance de vérification : copie de fixture (`test/fixtures/runs/setup.ts`) dans un dossier temporaire désigné par `AGENTICOS_RUNS_DIR`, registre de fixture, faux claude (`test/fixtures/fake-claude.mjs`), `node src/cli.ts serve --port 0`.
- Le dashboard réel (`http://127.0.0.1:4680`) sert seulement à relire les écrans au repos, en lecture.

### Preuves par lot

1. **Captures aux tailles réelles** : 1440×900 (plein écran) et 960×1040 (demi-écran Windows), plus 390×844 pour la Boîte et le détail (le dashboard n'est pas visé sur téléphone, mais rien ne doit déborder). Chaque capture en clair et en sombre (`colorScheme` de l'outil navigateur).
2. **Mouvement réduit** : émulation `prefers-reduced-motion: reduce` (DevTools, onglet Rendering, ou réglage Windows « Effets d'animation » désactivé) ; vérifier qu'aucun geste ne joue sauf les fondus, et que l'arc EN_COURS est fixe.
3. **Clavier** : parcours complet au Tab de chaque écran ; focus visible partout ; casiers, toasts, bulle et menu d'iZy atteignables et fermables au clavier ; Ctrl+K inchangé.
4. **Contraste** : toute couleur ajoutée hors `DESIGN.md` est vérifiée (4,5:1 pour le texte, 3:1 pour les contours de contrôle et les glyphes).
5. **Détecteur** : `"C:/Users/Arnaud/.claude/plugins/cache/impeccable/impeccable/4.6.0/skills/impeccable/scripts/impeccable.cmd" detect --json <fichiers modifiés>`, une fois par lot, à la fin.
6. **Tests et build** : `npm run typecheck`, `npm run build`, `npm test`.
7. **Son** : « Tester le son » joue chaque motif ; pas de son avant le premier clic ; un seul son avec deux onglets ouverts.
8. **Rechargement d'iZy** : modifier une réplique de `persona.yaml` sur l'instance de vérification, la voir arriver sans recharger la page.

### Ce que seul Arnaud peut juger

- Si l'outil est beau, et s'il a envie de l'ouvrir sans raison (le critère de sortie, à observer sur deux semaines).
- Le charme d'iZy : sa forme, ses mines, la fréquence de ses bulles.
- Le ton des répliques et la dose de GLaDOS ; il réécrit `persona.yaml` à volonté.
- L'agrément du son (timbre, volume par défaut) dans son bureau réel.
- Le confort du bandeau sombre en thème clair, et de Bahnschrift.

## 5. Décisions à confirmer par Arnaud

| # | Décision | Choix par défaut | Raison |
|---|---|---|---|
| D1 | Monde visuel | **La loge du concierge** (tirage). Alternative : la ligne claire franco-belge, premier choix personnel d'impeccable, plus expressive mais plus proche d'une illustration que d'un outil. | Le tirage écarte le choix le plus attendu ; la loge porte naturellement le majordome iZy, la boîte et la lampe de non-lu. |
| D2 | Police des titres et plaques | **Bahnschrift** (installée sous Windows 11), Segoe pour le texte. | Une voix propre sans rien télécharger ; repli propre ailleurs. |
| D3 | Bandeau sombre dans les deux thèmes | **Oui**, laque pétrole. | Le shell porte le monde ; iZy laiton s'y détache. |
| D4 | Plaques à 4 px au lieu de pilules | **Oui**, pilules réservées aux compteurs. | Hiérarchie plus nette, vocabulaire de la loge. |
| D5 | Registre réglé au lieu de cartes par run | **Oui**, `--layout-width` porté à 76rem. | Plus de runs visibles, plus de calme. |
| D6 | iZy comme logo dans le bandeau | **Oui**, plutôt qu'un personnage flottant en coin. | Toujours visible, ne couvre jamais le contenu, laisse le coin aux toasts. |
| D7 | Préférences (son, bulles) en `localStorage` | **Oui**. Alternative : un fichier `prefs.json` servi par le serveur. | Préférence d'un navigateur, pas un état du système ; zéro route de plus. |
| D8 | Son actif par défaut | **Oui**, volume 0,25, sonnette de comptoir synthétisée. | R29 veut un son ; « discret » et coupable en un clic. |
| D9 | Flux SSE gardé ouvert quand l'onglet est caché | **Oui si le son est actif**, sinon fermeture à 30 s comme aujourd'hui. | Sinon la fin d'un run long ne s'entend jamais pendant qu'Arnaud est ailleurs ; coût nul en local. |
| D10 | Dose de GLaDOS | 35 % des pannes, échecs et coupures ; 100 % des CR oubliés au-delà de 7 jours. | Assez pour qu'elle existe, pas assez pour lasser ; réglable dans `persona.yaml`. |
| D11 | Mine « panne » d'iZy | Seulement pour une panne non lue de moins de 24 h. | Les vieux échecs hérités ne doivent pas figer iZy en mauvaise humeur. |
| D12 | Clignement d'iZy | Une fois toutes les 12 à 30 s, au repos seulement. | Signe de vie sans clignotement continu ; supprimé en mouvement réduit. |
| D13 | Arc EN_COURS qui tourne | Rotation lente à la place de la pulsation actuelle. | La pulsation d'opacité est un clignotement ; une rotation lente dit « ça travaille » sans flasher. |
| D14 | Lampe « nouveau depuis votre dernier passage » sur les casiers | **Oui**, horodatage de la dernière ouverture de la Boîte en `localStorage`. | Dit ce qui est arrivé, jamais combien de temps Arnaud est parti. |
| D15 | Interface au vouvoiement ou à l'infinitif | Infinitif et impersonnel ; iZy vouvoie. | Le tutoiement actuel jure avec un majordome qui vouvoie. |
| D16 | `persona.yaml` à la racine du dépôt, versionné | **Oui**. | Personnalité de l'OS, pas savoir métier ; éditable et historisée. |
| D17 | « CR suivant non lu » depuis le détail | Facultatif dans le lot E. | Utile au flux de relecture, mais c'est une fonction, pas du style. |

## 6. Risques principaux

1. **Collision avec M3 et 03-05** : `tokens.css`, `styles.css`, `launch.css`, `RunRow.tsx`, `RunDetailView.tsx` sont touchés aujourd'hui. Parade : le lot 0 ne démarre qu'une fois ces fichiers commités ; les vagues 1 ne créent que des fichiers neufs (plus `web/src/events.ts`, que personne d'autre ne touche).
2. **iZy agaçant plutôt qu'attachant** : trop de bulles, une mine figée, un ton forcé. Parade : réglage « importantes » ou « aucune » en un clic, cadences bornées, répliques dans un fichier qu'Arnaud réécrit, et juge final Arnaud.
3. **Son muet ou en double** : politique d'autoplay du navigateur, plusieurs onglets, flux fermé en arrière-plan. Parade : déblocage au premier geste et affiché, verrou par run, flux gardé ouvert si le son est actif (D9), et les toasts Windows de M5 en relais.
