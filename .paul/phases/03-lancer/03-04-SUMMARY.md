---
phase: 03-lancer
plan: 04
subsystem: registry, api, ui
tags: [hot-reload, stat-signature, drift, sse, react]
requires:
  - phase: 03-03
    provides: validation partagée (prepareLaunch), checkContinuable, CLI_FLAG_NAMES
provides:
  - LiveRegistry (registre relu à la demande, sans version conservée)
  - erreurs du registre (R4) dans /api/actions, /api/health et le dashboard
  - consignes non déclarées (R3, bloc drift)
affects: [03-05, M5]
key-files:
  created: [src/registry/live.ts, src/registry/drift.ts, src/paths.ts, web/src/components/RegistryIssues.tsx, web/src/registry.css, test/registry-live.test.ts, test/drift.test.ts, test/registry-server.test.ts]
  modified: [src/registry/load.ts, src/registry/schema.ts, src/server/app.ts, src/server/serve.ts, src/server/events.ts, src/providers/agentpo-journal.ts, actions.yaml, web/src/api.ts, web/src/hooks.ts, web/src/components/ActionsView.tsx, web/src/components/ActionFormView.tsx, web/src/components/CommandPalette.tsx]
started: 2026-11-09T16:45:00+01:00
completed: 2026-11-09T18:00:00+01:00
duration: ~1 h 15
description: "Registre relu à chaud par signatures stat, erreurs fichier:ligne visibles, consignes non déclarées, formulaire qui survit au retrait d'une action"
type: Summary
about: "agenticOS_isybuy"
---

# 03-04 — Registre relu à la demande, erreurs visibles, dérive (ADR-0013)

**Une modification de manifeste se voit dans le dashboard sans redémarrer la tâche serveur ; un manifeste cassé montre
son erreur fichier:ligne ; les consignes qu'aucune action ne déclare apparaissent « non déclarée ».** Commit `fae5523`.
Skill audit :
`/impeccable` (requis pour la tâche 3) invoqué ✓.

## Ce qui est livré

- **Chargeur** (`load.ts`) : signature `{ state, mtimeMs, size, ino }` de chaque fichier prise par un stat avant sa
  lecture (racine, inclus même introuvables ou en cycle, `prompt_file` même introuvables, `command` des scripts) ;
  références `prompt_file` avec `valid` décidé après le contrôle de doublon ; plus aucune exception possible (stat et
  lecture injectables, EBUSY → erreur de l'action ou du fichier) ; bloc `drift` lu à la racine seulement et validé
  (motif absolu, lecteur, `..`, racine de volume, UNC refusés) ; `fileErrors` pour la dérive à confirmer.
- **`LiveRegistry`** (`live.ts`) : `current()` recharge si une signature change, si un fichier a un mtime de moins de
  2 s au chargement précédent, ou si un dossier de dérive a changé ; exception → registre vide « registre illisible »,
  jamais la version précédente ; empreinte sha256 de ce que voit le dashboard, `version` croissante ; `since` stable par
  (fichier, ligne, champ, message) ; 50 erreurs, 300 caractères, `errorsTruncated` ; `legacy_journal` comparé au
  démarrage (« redémarrage nécessaire », sauf racine cassée) ; `fingerprintProbe` pour le hub.
- **Dérive** (`drift.ts`) : parcours maison sans lien ni jonction, 8 niveaux, 2 000 entrées ; `ignore` sur le nom ou le
  chemin relatif ; appariement sans casse par realpath ; états « non déclarée » et « action invalide » (avec la ligne
  de la déclaration) ; mtime de chaque dossier parcouru.
- **Serveur** : un `current()` par requête (`viewOf`), libellés mémorisés par version ; lancement, Rejouer, Continuer,
  actions, liste déroulante et libellés hérités lisent le registre courant ; `/api/actions` →
  `{ items, registryRoot, registryErrors, registryErrorsTruncated, undeclared, driftIncomplete }` ; `/api/health` →
  `registryErrors*` hors du tableau `errors` ; hub : sonde `registryChanged` indépendante du journal, au plus un
  `rescan` par balayage, erreur `events:registry`. `isInside` partagé (`src/paths.ts`) : deux copies retirées.
- **Web** : bandeau des erreurs du registre (texte brut, chemin relatif au registre, depuis quand, « et N autres »),
  section « Consignes non déclarées » (badges, non cliquable, « liste à confirmer »), formulaire qui garde sa saisie
  quand l'action disparaît (Lancer désactivé, message avec lien si le registre est en erreur), paramètre ajouté avec
  son défaut, champ retiré barré ni validé ni envoyé, palette qui renvoie à l'écran des actions.
- `actions.yaml` : bloc `drift` sur `../AgentPO/scripts/consignes` (`**/*.md`, ignore `_*.md`).

## Critères d'acceptation

| AC | Résultat | Preuve |
|----|----------|--------|
| AC-1 Relecture à la demande | ✓ | `registry-live.test.ts` (15) : ajout, même contenu sans nouvelle version, prompt_file, règle des 2 s, fichiers absents, renommage (ino), EBUSY, signature avant lecture ; `events.test.ts` : rescan sur `FakeClock`, requête intermédiaire, au plus un rescan ; serveur réel (`registry-server.test.ts`) |
| AC-2 Erreurs visibles | ✓ | inclus cassé puis réparé, since stable, bornes 50/300, racine cassée (0 action, 404, pas de faux message), exception → « registre illisible » ; navigateur : erreur apparue puis effacée sans recharger |
| AC-3 Dérive | ✓ | `drift.test.ts` (6) : non déclarées, sous-dossier, `_*.md`, action invalide (runner faux, prompt + prompt_file), jonction non suivie, profondeur exacte, 2 000 entrées, dossier absent ; `driftIncomplete` |
| AC-4 Cohérence | ✓ | un `current()` par requête et un stat par fichier surveillé (500 entrées héritées) ; libellés, lancement, Rejouer, Continuer lisent le registre courant ; consigne lancée par son nom → 404 ; `legacy_journal` modifié → « redémarrage nécessaire » ; navigateur : saisie gardée, Lancer désactivé puis réactivé, paramètre ajouté avec défaut, champ retiré barré |

## Preuve sur la tâche serveur (9 novembre, aucun run claude)

1. Tâche `\AgenticOS\serveur` redémarrée sur le code livré : `/api/health` sans erreur, `registryErrors` vide.
2. Registre de production : 6 actions, `undeclared` vide, `driftIncomplete` faux, `agenticos actions` à 0.
3. Include temporaire vers un manifeste hors dépôt (action script `preuve-0304`) : visible au `GET /api/actions` suivant,
   sans second redémarrage.
4. Manifeste temporaire cassé : action disparue, erreur `…/preuve0304/manifeste.yaml:3 YAML invalide`, chemin relatif ;
   réparé : erreur effacée, action revenue.
5. Include retiré : `actions.yaml` identique à sa version livrée (seul le bloc `drift` diffère du commit précédent,
   `git diff`), `/api/actions` revenu à l'état initial.

## Écarts au plan

- **Chemins relatifs dans `/api/actions` et `/api/health`** : l'audit de 02-04 interdit tout chemin absolu dans
  `/api/actions` (test de liste blanche). Le plan 03-04 y mettait le chemin complet (en `title`). Le serveur rend donc
  chaque chemin (champ et message) relatif au dossier du registre (`displayPath`, `displayMessage`) ; le chemin complet
  n'est plus transmis.
- La commande s'appelle `agenticos actions` (le plan disait `agenticos list`).
- Un test de `launcher.test.ts` supposait un serveur au registre figé (« erreur d'usage du CLI, registre modifié depuis
  le chargement → 400 ») : le serveur voit désormais le retrait et répond 404 sans spawn ; test réécrit.
- `isInside` : la copie de `src/runners/outputs.ts` reste (frontière du plan sur `src/runners/**`).

## Revue de code (subagent Opus distinct)

0 bloquant, 3 importants corrigés : chemins absolus encore présents dans les messages d'erreur ; `prompt_file` non
compté comme déclaré quand le runner est faux ou que `prompt` est aussi présent ; test du hub qui ne prouvait pas la
requête intermédiaire. Mineurs corrigés : règle des 2 s sur les dossiers de dérive, `rootBroken` structurel au lieu d'une
expression régulière, instantané d'exception toujours périmé, mtime futur non « frais », route des marques par `viewOf`,
test de profondeur à la limite exacte, test de l'ordre stat puis lecture. Différé : borne de `readdirSync` avant les
2 000 entrées (`opendirSync`), refus de racine de volume sur `realpath` (jonction ou `subst` vers `C:\`).

## Vérifications

- `npm run typecheck`, `npm run build` verts ; détecteur impeccable sans constat.
- Suite complète, première passe : 564/565 (test de liste blanche, corrigé) ; seconde passe, sous la charge de la preuve
  sur la tâche serveur : **569/571**, seuls échecs `run-cli` AC-4 (délai de 2,5 s dépassé, 2,8 s, et sa cascade), verts
  relancés seuls.
- Grep : plus aucun `options.registry?.` dans `app.ts` ; `isInside` défini une fois dans `src/paths.ts` (plus la copie
  de `outputs.ts`, hors périmètre).

## Prêt pour la suite

- **Prêt** : M2 a ses critères de sortie (lancer, file, Stop, Rejouer, Continuer, registre à chaud) ; reste 03-05,
  suspendu à la décision d'Arnaud sur les actions-skills.
- **Préoccupations** : tests de délai fragiles sous charge ; `brief-etat` en PANNE (ArtifactData en `-p`).

## Différé

- Avertissements du registre (champ inconnu…) non affichés au dashboard (`agenticos actions` les montre).
- `opendirSync` pour borner la lecture d'un dossier énorme ; refus de racine de volume sur `realpath`.
