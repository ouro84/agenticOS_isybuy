---
phase: 03-lancer
plan: 03
subsystem: runs, api, ui
tags: [claude-resume, fork-session, chain, replay, react]
requires:
  - phase: 03-02
    provides: file, verrou, anti-doublon (duplicateKey), host, code 4
provides:
  - agenticos continue et run --replay-of
  - POST /api/runs/:id/replay et /continue
  - chaîne de runs (parent, suites, relances, racine) dans l'index, le détail, la boîte et l'historique
affects: [03-04, M3 « Autoriser et continuer » (extraTools), M5]
key-files:
  created: [src/runs/continue.ts, src/runs/secrets.ts, web/src/components/NextActions.tsx, web/src/components/Chain.tsx, web/src/chain.css, test/continue.test.ts, test/chain.test.ts]
  modified: [src/cli.ts, src/runs/store.ts, src/runs/queue.ts, src/runs/launch.ts, src/runs/worker.ts, src/runners/claude.ts, src/server/app.ts, src/server/index.ts, src/server/view.ts, src/server/launcher.ts]
key-decisions:
  - "Coût rapporté d'une reprise cumulé (mesuré) : costUsd différentiel"
  - "Une suite prend son identité d'action et son cwd au registre (revue)"
started: 2026-11-09T09:45:00+01:00
completed: 2026-11-09T16:30:00+01:00
duration: ~6 h 45 (dont blocage claude introuvable)
description: "Continuer (claude --resume --fork-session), Rejouer et chaîne de runs, du CLI au dashboard, prouvés par la tâche serveur"
type: Summary
about: "agenticOS_isybuy"
---

# 03-03 — Rejouer, Continuer, chaîne de runs (ADR-0012)

**Continuer reprend la session claude d'un run fini sans aucun droit de plus ; Rejouer relance une action avec ses
valeurs ; les runs liés forment un arbre visible du détail à l'historique.** Commit `5698dfc`. Skill audit : `/impeccable`
(requis pour l'interface) invoqué ✓.

## Preuve réelle : critères préenregistrés (écrits le 9 novembre 2026 avant toute mesure)

- **Coût** : rapporté de la suite ≥ rapporté du parent → le coût rapporté d'un fork est cumulé, la règle différentielle
  (`costUsd = rapporté − rapporté du parent`) est gardée. Sinon → `costUsd = rapporté`, test ajusté.
- **Fork** : si le `session_id` de la suite est celui du parent, ou si le fichier de session du parent change (taille ou
  mtime), la prémisse d'ADR-0012 ne tient pas : Continuer reste désactivé (`fork-unconfirmed`), constat ici, ADR-0012
  revue avant UNIFY.
- **Session introuvable** : `claude -p --resume 00000000-0000-4000-8000-000000000000` ne doit appeler aucun modèle ; un
  événement `init` avec un modèle → arrêt immédiat et constat.

## Ce qui est livré

- **CLI** : `agenticos continue <id> [--detach] [--prompt-file <chemin>] [--registry <fichier>]` (consigne par fichier
  ou stdin non TTY, 64 Ko, UTF-8 strict, délai de 10 s `AGENTICOS_STDIN_TIMEOUT_MS`) ; `agenticos run … --replay-of <id>`
  (run ou entrée héritée) ; `--continue-of` réservé ; tout autre flag de `continue` → code 2.
- **Fonctions pures** (`src/runs/continue.ts`) : `checkContinuable` (codes `not-final`, `not-claude`, `no-session`,
  `bad-session-id`, `foreign-host`, `cwd-missing`, `cwd-changed`, `action-missing`, `session-missing`),
  `sessionFileExists`, `buildContinuation`, `decodePrompt`, `differentialCost`, `referenceCost`.
- **Runner claude** : `--resume <sid> --fork-session` dans l'ordre fixe, `resume` revérifié par `SESSION_ID_PATTERN`.
- **Store** : `replayOf`, `rootRunId`, `resumeSessionId`, `reportedCostUsd` (écrits par `createRun`, sauf le coût).
- **File** : `linkDuplicateKey` (suite = `continue:<parent>`), seule définition pour le candidat et les runs existants.
- **Worker** : coût différentiel d'une suite, note au transcript si le rapporté est inférieur ; cause lue dans
  `result.errors` ou sur stderr (`stderrCause` : motif « session introuvable », sinon dernière ligne masquée, 200 car.).
- **Serveur** : `POST /api/runs/:id/replay` et `/continue` (validation partagée `prepareLaunch`, consigne sur le stdin du
  CLI, EPIPE ignoré, corps 192 Ko, consigne 64 Ko, UTF-8 strict) ; index : `childrenCount`, `childrenOf`, `replaysOf`,
  `rootOf` borné, `updated` émis pour le parent ; détail : `parent`, `parentMissing`, `children`, `replays`,
  `replayOfRef`, `rootRunId`, `continuable` (détail seulement) ; boîte sans les runs qui ont une suite ; carte d'état sans
  les suites. `maskSecrets` déplacé dans `src/runs/secrets.ts` (réexporté par `steps.ts`).
- **Web** : lignée « Suite de … » / « Relance de … », barre Continuer / Rejouer en pied de CR, consigne dépliée sur
  place (Ctrl+Entrée, Échap, avertissement d'interruption, 409 avec raison ou lien vers la suite en cours), listes
  « Suites » et « Relances », historique groupé sous la racine (sans filtre), formulaire prérempli `?from=<runId>`.

## Critères d'acceptation

| AC | Résultat | Preuve |
|----|----------|--------|
| AC-1 Continuer par le CLI | ✓ | `test/continue.test.ts` (arguments exacts, stdin, cwd, config, doublon code 4, note d'interruption, orphelin) |
| AC-2 Préconditions | ✓ | 18 cas en code 2 sans run créé, stdin ouvert → « consigne non reçue » ; TTY non testé (pas simulable par spawnSync) |
| AC-3 Rejouer | ✓ | CLI (`continue.test.ts`) et route (`chain.test.ts` : run, hérité, registre modifié, 400, 409, 422, routine en cours) |
| AC-4 Route Continuer et chaîne | ✓ | `chain.test.ts` (stdin, 409/404/415/400/413, garde, EPIPE, boîte, carte du brief, index) |
| AC-5 Coût et cause | ✓ | invariant de chaîne, `stderrCause`, `result.errors` |
| AC-6 Interface | ✓ | navigateur (serveur de test 4681) : chaîne, Continuer au clavier → suite en direct, Rejouer → « Relance de … », grisé avec raison, préremplissage, 375 px sans débordement ; détecteur impeccable sans constat |
| AC-7 Preuve réelle | ✓ | ci-dessous |

## Preuve réelle (9 novembre 2026, serveur de la tâche `\AgenticOS\serveur`)

Parent lancé par `POST /api/runs` (chemin du dashboard), suite par `POST /api/runs/:id/continue` (stdin serveur → CLI →
worker), consigne de l'AC-7.

| | Parent `20261109-155109-brief-etat-43db` | Suite `20261109-155201-brief-etat-c923` |
|---|---|---|
| Statut | PANNE | PANNE, même ligne STATUT mot pour mot |
| session_id | `e30b3f91-7720-4a70-bcf4-959f036336ee` | `d6bf6662-f1d2-4d90-940b-29b1cc17414e` (fork) |
| Modèle (`init`) | `claude-haiku-5-5` | `claude-haiku-5-5` |
| Coût rapporté | 0,01015806 $ | 0,01117316 $ |
| `costUsd` | 0,01015806 $ | 0,0010151 $ (différentiel) |
| Arguments | `-p --output-format stream-json --verbose --model haiku --allowedTools ArtifactData` | idem + `--resume e30b3f91-… --fork-session` avant `--allowedTools` |

- **Fork confirmé** : session_id différent ; fichier de session du parent
  (`~\.claude\projects\C--Users-Arnaud-OneDrive---iSYBUY-Documents-Claude-Projets-AgenticOS-providers-brief-matinal\e30b3f91-….jsonl`)
  inchangé : 573 519 octets, mtime 14:51:38.890Z avant et après.
- **Coût** : rapporté de la suite ≥ parent → cumulé, règle différentielle gardée.
- **Carte du brief** : `stateRun` = le parent après la suite.
- **Session introuvable** (appel direct hors AgenticOS) : code 1, stderr `No conversation found with session ID: …`,
  stdout = un seul `result` `error_during_execution`, `is_error: true`, `errors: ["No conversation found …"]`,
  `total_cost_usd: 0`, aucun `init`, donc aucun appel au modèle. Le plan supposait une sortie sans result : la cause est
  désormais lue aussi dans `result.errors` ; le faux claude reproduit la forme réelle (test des deux formes).
- **Rejouer réel** : non fait. La seule action script du registre de production (`rafraichissement-graphe`) a des effets
  de bord (git pull, graphe) ; la preuve de Rejouer reste celle du serveur de test et des tests.
- Coût total de la preuve : 0,0213 $.

## Écarts au plan

- `fake-claude.mjs` garde l'id de session des fixtures par défaut (`sess-1234`) ; l'UUID vient de `FAKE_CLAUDE_SESSION_ID`
  (les tests existants restent inchangés).
- `launchRun` reçoit `{ link, prebuilt }` : `prebuilt` marque l'instantané d'une suite, jamais repassé par `snapshotAction`.
- Historique : une suite sans sa racine dans la page porte la mention « suite » sans lien (un lien ne peut pas être dans
  le lien de la ligne) ; le lien est dans le détail. Une racine affiche `max(childrenCount, suites de la page)`.
- `?from=` vers un run inconnu : formulaire vide, mais le navigateur journalise le 404 du fetch (pas d'erreur JS).
- Ajouts hors plan, issus de la revue et de la preuve : refus `cwd-changed`, id/fournisseur/libellé de la suite pris au
  registre, garde de nom d'action dans `createRun`, `--` avant l'id dans `continue`, corps de `/continue` en UTF-8 strict.

## Revue de code (subagent Opus distinct)

Aucun bloquant. Deux importants corrigés : `buildContinuation` reprenait l'`id` de l'instantané (meta.json synchronisé
→ dossier de run hors de `runs/`) ; le `cwd`, qui porte les permissions (ADR-0006), n'était pas borné par le registre.
Un mineur corrigé : `--` avant l'id passé à `continue`. Axes sans constat : consigne jamais en argument ni substituée ni
journalisée, EPIPE, chaîne et index, coût, hooks React et clavier.

## Vérifications

- `npm run typecheck`, `npm run build` verts ; tests ciblés 146/146 après la revue.
- Suite complète, deux passes : 529/533 (avant la revue) puis **535/536** en 212 s (code final). Seuls échecs : tests de
  délai sous charge déjà connus (`run-cli` AC-4, `launcher` MAX=1, `server` ECONNRESET), verts relancés seuls.
- Grep de `src/` : aucun `permission-mode`, `bypassPermissions`, `dangerously`, `shell: true` ; une définition de
  `linkDuplicateKey`/`duplicateKey`, `CLI_FLAG_NAMES`, `SESSION_ID_PATTERN`.
- Aucun test ne lance claude réel (`AGENTICOS_CLAUDE` vérifié dans chaque helper de `continue.test.ts`).
- Tâche `\AgenticOS\serveur` redémarrée sur le code final, `/api/health` sans erreur.

## Constats hors 03-03

- **claude invisible des tâches planifiées (4 au 9 novembre)** : claude réinstallé le 4 novembre depuis le terminal de
  l'application Claude (paquet MSIX) avait atterri dans `…\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\npm\…`
  (virtualisation d'AppData). La routine AgentPO `reporting` a échoué le 4 novembre à 12:45 (« claude.cmd introuvable »).
  Réparé par Arnaud le 9 novembre (`npm install -g` dans un PowerShell ordinaire). Risque de récidive à une mise à jour
  lancée depuis l'application ; piste durable : installateur natif (`~\.local\bin`) et chemin de claude cherché à
  plusieurs endroits, plus un contrôle dans `/api/health`.
- **`brief-etat` en PANNE** : « l'outil ArtifactData est introuvable, ToolSearch n'a renvoyé aucun schéma » dans un run
  `-p` (le 15 octobre il tournait OK). Le brief n'est plus lisible par AgenticOS.
- **Connexion claude** : expire entre le 16 et le 19 novembre 2026 (`claude auth login`).

## Prêt pour la suite

- **Prêt** : 03-04 (registre relu à la demande) peut s'appuyer sur `checkContinuable` (action présente et valide au
  registre courant) ; M3 « Autoriser et continuer » sur `buildContinuation(…, extraTools)`.
- **Préoccupations** : tests de délai fragiles (suite deux fois plus lente qu'au 16 octobre) ; `brief-etat` en PANNE.
- **Bloquants** : aucun.

## Différé

- Rejouer et Continuer d'un run d'une autre action dont le `model` ou `timeoutMs` a été modifié dans meta.json : bornés
  seulement par le motif (`--model` reçoit une valeur) ; à revoir si M3 élargit les droits.
- Corps de `POST /api/runs` toujours décodé sans contrôle UTF-8 (seul `/continue` est strict).
