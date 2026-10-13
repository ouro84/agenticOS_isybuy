# Enterprise Plan Audit Report

**Plan:** .paul/phases/01-socle-execution/01-02-PLAN.md
**Audited:** 2026-10-13
**Verdict:** conditionally acceptable before the upgrades; ready for APPLY after them

---

## 1. Executive Verdict

Not approvable as written. Two latent defects would have reached production.

1. **Parameter injection into PowerShell.** The plan built `-Command "& '<script>' <args>"` and escaped values by doubling apostrophes. PowerShell treats the typographic quotes `‘ ’ ‚ ‛` as single quotes. A parameter containing one of them, which is easy to get by pasting from Word or Teams, closes the string and executes the rest. The parameters come from the dashboard (M2) and are free text.
2. **Undetectable stuck runs.** If the CLI dies between creating `runs/<id>/` and recording the worker PID, the run stays `EN_COURS` with no PID. The orphan rule then has nothing to work on. ADR-0002 promises that every run ends in a final status, and this case breaks it.

With the upgrades applied, I would approve.

## 2. What Is Solid

- **The detached worker and the waiting parent are separate.** This reconciles ADR-0002 (detached run) and ADR-0005 (exit code read by the Windows Task Scheduler) without contradicting either.
- **`meta.json` is written atomically, with retries on OneDrive locks.** This applies ADR-0003 literally.
- **Code 2 means "no run created".** Usage errors stay distinct from failed runs, and no ghost runs are left behind.
- **Binaries are called by absolute path** (`process.execPath`, powershell, taskkill). This closes the `PATH` trap of scheduled tasks named in CLAUDE.md.
- **Timeouts kill the whole process tree.** Without that, grandchildren (Python, git under `Update-Graph.ps1`) would survive.
- **There is a real checkpoint, with an explicit "skip" option.** A real side effect (the graph is rebuilt) is never triggered without a human decision.

## 3. Enterprise Gaps Identified

1. **Parameter injection into `-Command`.** The escaping is incomplete: it misses the Unicode quotes, and it relies on concatenation in the first place.
2. **Launch interrupted or spawn failed.** The run stays `EN_COURS` forever.
3. **Id collision.** Two launches in the same second with a shared random suffix would collide. Not handled.
4. **The worker re-read the registry.** What actually runs could differ from what was validated and shown at launch, and the run was not reconstructible after the fact.
5. **Invocation context not recorded.** A run started manually could not be told apart from a scheduled one (argv, cwd), which makes post-incident analysis impossible.
6. **Write order between the CR and the status not specified.** A reader (the M1 server) could see `OK` before `report.md` exists.
7. **`.py` scripts launched through the `PATH`.** This contradicts AC-8, and no V1 action needs it.
8. **Line splitting not specified.** Splitting on raw chunks breaks UTF-8 characters and leaves trailing CRs.
9. **`process.kill(pid, 0)` on Windows.** EPERM means "alive", not "dead".
10. **Out of this plan's scope:** PID reuse by Windows, no cap on the size of the CR, and a worker crash that leaves the script child running.

## 4. Upgrades Applied to Plan

### Must-Have (Release-Blocking)

| # | Finding | Plan Section Modified | Change Applied |
|---|---------|----------------------|----------------|
| 1 | Parameter injection | AC-9, Task 2 (script runner), verification | Fixed bootstrap with no variable data; script path and args passed as a JSON array in the environment; test with a booby-trapped parameter |
| 2 | Run stuck in `EN_COURS` with no PID | AC-10, Task 1 (`markOrphan`), Task 2 (`launch`) | `EN_COURS` with no PID for more than 60 s → ECHEC; spawn error → immediate ECHEC |

### Strongly Recommended

| # | Finding | Plan Section Modified | Change Applied |
|---|---------|----------------------|----------------|
| 1 | Id collision | AC-10, Task 1 | Non-recursive `mkdir`, new id on collision |
| 2 | Worker re-reads the registry | AC-11, Task 1, Task 2 | Snapshot of the resolved action stored in `meta.json`, executed as is |
| 3 | Invocation context | AC-11, Task 1 | `invocation` (argv, cwd, detached) in `meta.json` |
| 4 | CR / status write order | AC-11, Task 2 | `report.md` written before the final status |
| 5 | `.py` through the PATH | Task 2 | Removed; unsupported extension = explicit ECHEC |
| 6 | Line splitting | Task 2 | `readline` on streams decoded as UTF-8 |
| 7 | EPERM | Task 1 | EPERM = process alive |

### Deferred (Can Safely Defer)

| # | Finding | Rationale for Deferral |
|---|---------|----------------------|
| 1 | Windows reusing the worker PID | Requires a dead worker plus PID reuse during a run that lasts a few minutes. Revisit with Stop (M2), which will need a reliable identifier (process start time) |
| 2 | No cap on CR size | V1 scripts write their logs to their own files (`Update-Graph.ps1`). Revisit in 01-03, where an agent's final message is bounded by the model anyway |
| 3 | Worker crash leaves the script child alive | Crash outside any handled exception; the timeout does not apply. Revisit with Stop and the run queue (M2), which will rely on `killTree` |
| 4 | Transcript purge (R16) | Out of the M0 scope set by the roadmap |

## 5. Audit & Compliance Readiness

- **Evidence:** after the upgrades, `runs/<id>/` is enough to reconstruct what ran (action snapshot, substituted args), who started it and from where (invocation), what happened (timestamped transcript) and how it ended (status, cause, exit code).
- **Silent failures:** the run left without a status is closed. The remaining case is PID reuse, which is deferred and documented.
- **Ownership:** the provider is carried in the snapshot; the process (scheduled task or manual) is visible through `invocation`.
- **Side effects:** the real run of `Update-Graph.ps1` stays behind a human checkpoint.

## 6. Final Release Bar

- **Must be true before shipping:** AC-1 to AC-11 green, including the booby-trapped parameter and the orphan with no PID; reread of `runners/script.ts` (no value in `-Command`); a run with a reduced PATH succeeds; real checkpoint approved or the gap recorded.
- **Remaining risks:** the deferred items (PID reuse, uncapped CR, script child surviving a worker crash).
- **Sign-off:** yes, with the upgrades applied.

---

**Summary:** Applied 2 must-have + 7 strongly-recommended upgrades. Deferred 4 items.
**Plan status:** Updated and ready for APPLY

---
*Audit performed by PAUL Enterprise Audit Workflow*
*Audit template version: 1.0*
