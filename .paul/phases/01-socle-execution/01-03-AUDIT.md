# Enterprise Plan Audit Report

**Plan:** .paul/phases/01-socle-execution/01-03-PLAN.md
**Audited:** 2026-10-13
**Verdict:** conditionally acceptable, ready for APPLY now that the upgrades are applied

---

## 1. Executive Verdict

Conditionally acceptable. The plan rests on facts checked on the installed version, which removes the main risk (the `stream-json` format). Two gaps remain, and both would erase the cause of a failure:

1. **An EPIPE on stdin was not handled.** If `claude` exits before reading the whole prompt, Node throws an exception that nothing catches, and the worker dies. The run then ends as "worker disappeared", and the real cause is lost.
2. **Permission denials were not traced.** The `result` event reports `permission_denials`, which are writes the agent tried and the environment blocked. An agent can still write `STATUT: OK` after such a denial. That evidence is what ADR-0006 and M3 need, and it was dropped.

## 2. What Is Solid

- **No shell.** `claude.exe` is called by absolute path, the prompt goes through stdin, and the arguments come from a pure function that is tested. This closes the PowerShell truncation incident and any injection.
- **Permissions stay untouched.** No bypass flag, and no `--permission-mode`. Runs inherit the settings of their `cwd`, as ADR-0006 requires.
- **The prompt is stored in the snapshot.** The run can be reconstructed even if AgentPO edits its prompts afterwards.
- **A fake claude replays the real format.** The status logic is tested without spending tokens.
- **The real run sits behind a checkpoint.** Its cost is stated up front, and the `skip` option is explicit.

## 3. Enterprise Gaps Identified

1. EPIPE on stdin: an uncaught exception kills the worker.
2. A missing preamble, or a missing `APPDATA` (for example a task run under another account), had no defined behaviour.
3. `permission_denials` was neither stored nor shown.
4. Exit code versus `result`: nothing said which one wins when they disagree.
5. Output globs: the plan only rejected `..` at the start of a path; a `..` in the middle (`a/../../x`) would escape the `cwd`.
6. **Out of scope:**
   - `system/init` events and hook outputs land in the transcript, which OneDrive syncs. The data is already client data, and ADR-0003 accepts that.
   - There is no cost cap beyond the timeout.

## 4. Upgrades Applied to Plan

### Must-Have (Release-Blocking)

| # | Finding | Plan Section Modified | Change Applied |
|---|---------|----------------------|----------------|
| 1 | EPIPE kills the worker | AC-7, Task 1 (stdin), tests, verification | `error` listener on stdin, `ferme-tot` scenario with a prompt over 1 MB |
| 2 | Permission denials not traced | AC-8, Task 1 (end of run), `refus` scenario | `meta.permissionDenials` + a "Permissions refusées" section in the CR |

### Strongly Recommended

| # | Finding | Plan Section Modified | Change Applied |
|---|---------|----------------------|----------------|
| 1 | Missing preamble / `APPDATA` | AC-7, Task 1 | Explicit ECHEC before launch, with the path |
| 2 | Exit code versus `result` | Task 1 | `result` decides the status, the code is still recorded |
| 3 | `..` in the middle of a glob | Task 2 | Any `..` segment rejected, plus a check that every match stays under the `cwd` |

### Deferred (Can Safely Defer)

| # | Finding | Rationale for Deferral |
|---|---------|----------------------|
| 1 | No cost cap per run | The timeout (15 min) bounds the cost; the V1.x gauges (#8) will measure it |
| 2 | Hook outputs in the transcript | Local data, gitignored, already accepted (ADR-0003) |
| 3 | User hooks (caveman) change the style of the CR | Belongs to the user's configuration, out of the boundaries; decide separately |
| 4 | The `audit-hygiene` prompt points to `journal/routines/hygiene-*.md` | Switchover issue (M5) |

## 5. Audit & Compliance Readiness

- **Evidence:** after the upgrades, a claude run leaves the exact prompt, the arguments, the full stream, the cost, the session and the attempted writes that were denied. That is enough to reconstruct what the agent did and did not do.
- **Silent failures:** the known paths (EPIPE, preamble, binary, no result, timeout) all end with an explicit cause.
- **Accountability:** a denied write is visible even when the agent hides it behind an OK.

## 6. Final Release Bar

- **Before shipping:** AC-1 to AC-8 green, no bypass or `shell: true` in `src/`, and a real `audit-hygiene` run approved.
- **Remaining risks:** the deferred items above.
- **Sign-off:** yes, with the upgrades applied.

---

**Summary:** Applied 2 must-have + 3 strongly-recommended upgrades. Deferred 4 items.
**Plan status:** Updated and ready for APPLY

---
*Audit performed by PAUL Enterprise Audit Workflow*
*Audit template version: 1.0*
