---
phase: 01-socle-execution
plan: 01
subsystem: infra
tags: [node24, typescript, yaml, cli, registry]

requires: []
provides:
  - "Registre des actions : loadRegistry(rootFile) → { actions, errors, warnings }, sans exception"
  - "CLI agenticos (bin/agenticos.js → src/cli.ts), sous-commande actions [--json] [--registry]"
  - "Manifeste AgentPO/.agenticos/actions.yaml : audit-hygiene, collecte-reporting, fin-de-sprint, rafraichissement-graphe"
affects: [01-02 agenticos run, 01-03 runner claude, M1 serveur (index des actions), M2 rechargement à chaud]

tech-stack:
  added: [yaml 2.9, typescript 7.0 (dev), "@types/node 24 (dev)"]
  patterns:
    - "TypeScript exécuté nativement par Node 24, sans build ; tsconfig erasableSyntaxOnly + allowImportingTsExtensions"
    - "Tests node:test, lancés par npm test"
    - "Racine du registre déduite de import.meta.dirname, jamais de process.cwd()"

key-files:
  created: [src/cli.ts, src/registry/load.ts, src/registry/schema.ts, src/registry/duration.ts, actions.yaml, ../AgentPO/.agenticos/actions.yaml]
  modified: []

key-decisions:
  - "Ordre de chargement : includes en profondeur dans l'ordre déclaré, puis actions propres ; la seconde déclaration d'un id est rejetée"
  - "Champ inconnu = avertissement ; erreur de syntaxe YAML = fichier entier invalide, les autres manifestes restent chargés"
  - "Codes de sortie du CLI : 0 OK, 1 erreurs de registre, 2 erreur d'usage"

patterns-established:
  - "Erreurs de manifeste au format fichier:ligne champ — message ; ligne 0 = fichier entier ; champ absent = ligne de début de l'action"
  - "Chemins d'un manifeste résolus par rapport au fichier qui les déclare"

duration: ~45min
started: 2026-10-13T15:15:00+02:00
completed: 2026-10-13T16:00:00+02:00
description: "Registre des actions YAML avec include:, validation fichier:ligne, CLI agenticos actions et manifeste AgentPO des 4 routines"
type: Summary
about: "agenticOS_isybuy"
---

# Phase 1 Plan 01 : Registre des actions — Summary

**`agenticos actions` charge `actions.yaml` et le manifeste AgentPO inclus, liste les 4 routines et signale chaque erreur de manifeste par `fichier:ligne champ`, quel que soit le dossier d'où le CLI est lancé.**

## Performance

| Metric | Value |
|--------|-------|
| Duration | ~45 min |
| Tasks | 3 sur 3 terminées |
| Files created | 9 dans AgenticOS (+ fixtures), 1 dans AgentPO |
| Tests | 16, tous verts |

## Acceptance Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| AC-1 : Registre chargé avec include | Pass | 4 actions AgentPO, fournisseur AgentPO, cwd et promptFile absolus, code 0 |
| AC-2 : Manifeste invalide signalé, actions valides conservées | Pass | `invalid.yaml` : 8 erreurs localisées, 2 actions valides gardées, code 1 |
| AC-3 : Cas limites | Pass | Include absent, cycle, doublon (avec les deux emplacements), YAML cassé : aucune exception |
| AC-4 : Valeurs par défaut | Pass | timeout 15m, cwd = dossier du manifeste, listes vides ; 90s/15m/1h convertis |
| AC-5 : Indépendant du dossier courant | Pass | Résultat identique depuis `C:\`, depuis PowerShell 5.1 et dans `test/cli.test.ts` (cwd = tmpdir) |
| AC-6 : Paramètres cohérents | Pass | `{{dossier}}` non déclaré, nom en double, required + default : erreurs de champ |
| AC-7 : BOM, CRLF, accents | Pass | Ligne exacte avec BOM + CRLF ; accents corrects en affichage direct et en JSON (voir point d'attention) |

## Verification Results

- `npm test` : 16 tests réussis, 0 en échec
- `npx tsc --noEmit` : aucune erreur
- `agenticos actions` (via `npm link`) et `node src/cli.ts actions` : 4 actions, code 0
- `git -C ../AgentPO status -s` : seul `?? .agenticos/`

## Files Created/Modified

| File | Change | Purpose |
|------|--------|---------|
| `package.json`, `package-lock.json` | Created | Module ESM, bin `agenticos`, scripts test/typecheck |
| `tsconfig.json` | Created | Vérification de types compatible avec le retrait natif |
| `bin/agenticos.js` | Created | Shim npm vers `src/cli.ts` |
| `src/cli.ts` | Created | Routage des sous-commandes, `actions` |
| `src/registry/schema.ts` | Created | Types Action, RegistryIssue, constantes |
| `src/registry/load.ts` | Created | Chargeur et validation (385 lignes) |
| `src/registry/duration.ts` | Created | `parseDuration` |
| `test/registry.test.ts`, `test/cli.test.ts`, `test/fixtures/registry/**` | Created | 16 tests |
| `actions.yaml` | Created | Registre racine, inclut AgentPO |
| `../AgentPO/.agenticos/actions.yaml` | Created | 4 routines, pointe vers `scripts/consignes` et `Update-Graph.ps1` |

## Decisions Made

| Decision | Rationale | Impact |
|----------|-----------|--------|
| `bin` pointe directement sur le shim `bin/agenticos.js` | Le shim npm sous Windows lance `node <bin>` ; une ligne d'import évite tout doute sur le `.ts` | Aucun ; repli prévu par le plan, pris d'emblée |
| `@types/node` épinglé en v24 | npm installait la v26, en avance sur le runtime | Les types collent au Node réellement utilisé |
| Pas d'avertissement « champ inconnu » quand le runner est illisible | Sinon `prompt` était signalé à tort sur une action au runner inconnu | Moins de bruit dans les erreurs |

## Deviations from Plan

### Summary

| Type | Count | Impact |
|------|-------|--------|
| Auto-fixed | 2 | Aucun résidu |
| Scope additions | 0 | — |
| Deferred | 0 nouveau | Les 4 éléments différés de l'audit restent valables |

### Auto-fixed Issues

**1. Fichier protégé écrasé : `.gitignore`**
- **Found during:** Task 1
- **Issue :** `.gitignore` existait déjà (runs/, .env, *.log, avec un commentaire sur le contenu client des runs). Je l'ai écrasé par un `cat >` sans le lire.
- **Fix :** `git checkout -- .gitignore`. Il couvrait déjà `node_modules/`, `runs/` et `dist/`, donc rien à ajouter.
- **Verification :** `git status` ne le montre plus comme modifié.

**2. Avertissements parasites sur une action au runner inconnu**
- **Found during:** Task 2 (qualify)
- **Fix :** si le runner est illisible, les champs propres à n'importe quel runner sont acceptés sans avertissement.
- **Verification :** `agenticos actions --registry invalid.yaml` : un seul avertissement, `couleur`.

## Issues Encountered

| Issue | Resolution |
|-------|------------|
| `YAMLMap.get` typé si étroitement que le narrowing donnait `never` | Variable typée `unknown` avant `isScalar` |

## Next Phase Readiness

**Ready :**
- `loadRegistry` fournit à `agenticos run` (01-02) l'action résolue : cwd, timeout en ms, command/args ou promptFile, params.
- Le manifeste AgentPO est prêt pour le premier run réel.

**Concerns :**
- Quand PowerShell 5.1 capture la sortie (`$x = agenticos …`), les accents ne passent qu'avec `[Console]::OutputEncoding = UTF8`. À traiter dans la ligne de commande des tâches planifiées (01-02 / M5).
- L'existence de `cwd` n'est pas vérifiée au chargement (différé par l'audit) : 01-02 doit la vérifier au lancement et mettre l'erreur dans le CR.
- Rien n'est commité, ni dans AgenticOS ni dans AgentPO.

**Blockers :** aucun.

Skill audit : aucun skill requis pour ce plan (pas d'interface).

---
*Phase: 01-socle-execution, Plan: 01*
*Completed: 2026-10-13*
