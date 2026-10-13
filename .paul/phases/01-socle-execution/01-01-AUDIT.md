# Enterprise Plan Audit Report

**Plan:** .paul/phases/01-socle-execution/01-01-PLAN.md
**Audited:** 2026-10-13
**Verdict:** conditionally acceptable, ready for APPLY now that the upgrades are applied

---

## 1. Executive Verdict

Conditionally acceptable. The scope is narrow (data loading and validation, no side effects) and the boundaries are clear. As written, though, the plan left a defect that would block 01-02 and M5: nothing said where the CLI looks for `actions.yaml`. A scheduled task starts in `System32` without the interactive `PATH`, so it would find no registry at all, or the wrong one. Other gaps would let a broken action reach the run silently: placeholders in `prompt` that match no declared parameter, and a nondeterministic choice of which duplicate gets rejected. With the upgrades below applied, I would approve the plan.

## 2. What Is Solid

- **The loader never throws.** It returns `{ actions, errors }`, so one bad manifest does not take down the whole registry (R4). This is the right isolation of failures between providers.
- **Paths resolve relative to the manifest that declares them.** This holds the federation contract (ADR-0001): a provider moves without editing the OS.
- **Cycles and missing includes are detected.** This prevents an infinite loop, or a crash, at server startup.
- **The only runtime dependency is `yaml`, chosen because it gives line positions.** Small surface, and the dependency serves R4 directly.
- **The boundaries on AgentPO are strict:** one file created, no commit without approval. This contains the cross-repository risk.
- **The tsconfig uses `erasableSyntaxOnly`.** ADR-0007 compatibility is enforced by the compiler, not left to discipline.

## 3. Enterprise Gaps Identified

1. **The registry root was undefined.** Neither `process.cwd()`, the `PATH`, nor `npm link` is reliable under the Task Scheduler (a known trap in CLAUDE.md).
2. **Placeholders were not checked.** `{{dossier}}` with no declared parameter would pass validation, and the run would send a literal prompt to the agent. That is a silent failure.
3. **Contradictory parameters were possible:** duplicate names, or `required` together with `default`.
4. **The duplicate rejection order was not specified.** Which action wins would depend on the traversal order, so the outcome could not be reconstructed after the fact.
5. **The error line was ambiguous for a missing field,** because there is no line to point at.
6. **Windows encoding was not covered.** PowerShell 5.1 writes UTF-8 with a BOM and CRLF line endings, and the console mangles accents (a past AgentPO incident). Line numbers and output had to be verified under these conditions.
7. **The CLI had no end-to-end test.** Exit codes 0 / 1 / 2 are a contract consumed by the Task Scheduler and by the server, and nothing tested them.
8. **Unrelated to this plan's scope:** the existence of `cwd` is not checked, the `outputs` globs are not validated, and YAML keys like `__proto__` are not filtered.

## 4. Upgrades Applied to Plan

### Must-Have (Release-Blocking)

| # | Finding | Plan Section Modified | Change Applied |
|---|---------|----------------------|----------------|
| 1 | Registry root undefined | AC-5, Task 3 action/verify, verification | `--registry`, otherwise resolved from `import.meta.dirname`, never `cwd` ; check run from `C:\` |
| 2 | Placeholders not checked | AC-6, Task 2 action | Every `{{nom}}` (prompt and prompt_file) must be a declared parameter |

### Strongly Recommended

| # | Finding | Plan Section Modified | Change Applied |
|---|---------|----------------------|----------------|
| 1 | Contradictory parameters | AC-6, Task 2 | Unique names, `required` and `default` mutually exclusive |
| 2 | Duplicate order not specified | Task 2 | Depth-first traversal, includes before own actions |
| 3 | Error line for a missing field | Task 2 | Line where the action item starts |
| 4 | Windows encoding | AC-7, Task 2 fixture, Task 3 verify | BOM + CRLF + accents fixture, check under PowerShell 5.1 |
| 5 | No CLI test | Task 3, files_modified, verification | `test/cli.test.ts` covering codes 0/1/2 and valid `--json` |

### Deferred (Can Safely Defer)

| # | Finding | Rationale for Deferral |
|---|---------|----------------------|
| 1 | `cwd` existence not checked at load time | Checked at run time in 01-02, where the error ends up in the CR ; checking at load time would reject an action whose folder is merely missing temporarily (OneDrive) |
| 2 | `outputs` globs not validated | Field only used by R14 (01-03) ; validate there with the glob engine actually used |
| 3 | `__proto__` / `constructor` keys in YAML | Manifests are written by the only user, on his own machine ; no untrusted input. Revisit with provider federation (V1.x, #11) |
| 4 | Invocation from scheduled tasks (absolute path to `node`) | Covered by AC-5 for the registry ; the full command line is decided in 01-02 / M5 |

## 5. Audit & Compliance Readiness

- **Evidence:** errors are reported as `fichier:ligne champ`, and `--json` gives a machine-readable trace. That is enough to reconstruct why an action is missing.
- **Silent failures:** after the upgrades, the remaining silent case is an unknown field (a typo in an optional field produces a warning, and the default value applies). This is acceptable because the warning stays visible in `agenticos actions` and, in M1, in the interface.
- **Ownership:** every action carries its `provider`. Responsibility for a broken manifest is traceable.
- **Not relevant:** authentication, external side effects. The plan only reads local files, apart from creating one file in AgentPO.

## 6. Final Release Bar

- **Must be true before shipping:** AC-1 to AC-7 green, `npm test` and `typecheck` passing, a run from `C:\` and from PowerShell 5.1 identical to a run from the repository, AgentPO untouched except for `.agenticos/actions.yaml`.
- **Remaining risks:** the deferred items (non-existent `cwd`, unchecked globs), handled in 01-02 and 01-03.
- **Sign-off:** yes, with the upgrades applied.

---

**Summary:** Applied 2 must-have + 5 strongly-recommended upgrades. Deferred 4 items.
**Plan status:** Updated and ready for APPLY

---
*Audit performed by PAUL Enterprise Audit Workflow*
*Audit template version: 1.0*
