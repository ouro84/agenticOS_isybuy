import json, sys, pathlib
sys.stdout.reconfigure(encoding="utf-8")
ROOT = pathlib.Path(r"C:/Users/Arnaud/OneDrive - iSYBUY/Documents/Claude/Projets/AgenticOS/docs/design/concours-ihm")
DON = ROOT / "donnees"
SCR = pathlib.Path(__file__).parent

def load(n):
    return json.loads((DON / n).read_text(encoding="utf-8"))

runs = load("runs.json")["items"]
inbox = load("inbox.json")
actions = load("actions.json")
steps = load("etapes-run-en-cours.json")
detail = load("run-detail.json")
done = load("run-termine.json")
persona = load("persona.json")

keep = ["id", "status", "label", "provider", "actionId", "createdAt", "startedAt", "endedAt",
        "durationMs", "costUsd", "cause", "replayOf", "legacy"]
R = []
for r in runs:
    o = {k: r.get(k) for k in keep}
    o["read"] = r.get("readAt") is not None
    R.append(o)

I = [{"id": x["id"], "group": x["group"]} for x in inbox["items"]]

A = []
for a in actions["items"]:
    A.append({k: a.get(k) for k in ["id", "label", "provider", "runner", "url", "schedule", "skill", "agent", "params", "planned", "stateRun"]})

live = {k: detail.get(k) for k in ["id", "label", "provider", "runner", "status", "actionId", "createdAt", "startedAt", "replayOf", "replayOfRef", "sessionId"]}
live["params"] = detail["meta"].get("params")
fin = {k: done.get(k) for k in ["id", "label", "provider", "runner", "status", "actionId", "createdAt", "startedAt", "endedAt", "durationMs", "costUsd", "replayOf", "replayOfRef", "continuable", "authorizable", "permissionDenials", "sessionId"]}
fin["report"] = done["report"]

data = {
    "runs": R,
    "inbox": I,
    "inboxByStatus": inbox["byStatus"],
    "actions": A,
    "scheduler": actions["scheduler"],
    "steps": steps,
    "live": live,
    "done": fin,
    "persona": persona["evenements"],
    "reglages": persona["reglages"],
}
js = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

tpl = (SCR / "v2.template.html").read_text(encoding="utf-8")
dark = (SCR / "dark.css").read_text(encoding="utf-8")
out = tpl.replace("/*__DATA__*/null", js).replace("/*__DARK__*/", dark)
target = ROOT / "a-cockpit" / sys.argv[1] if len(sys.argv) > 1 else ROOT / "a-cockpit" / "v2.html"
target.write_text(out, encoding="utf-8")
print("ok", target, len(out))
