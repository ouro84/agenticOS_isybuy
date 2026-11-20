import json, sys, pathlib

ROOT = pathlib.Path(r"C:/Users/Arnaud/OneDrive - iSYBUY/Documents/Claude/Projets/AgenticOS/docs/design/concours-ihm")
D = ROOT / "donnees"
src = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])

def load(n):
    return json.loads((D / n).read_text(encoding="utf-8"))

runs = load("runs.json")
inbox = load("inbox.json")
actions = load("actions.json")
detail = load("run-detail.json")
steps = load("etapes-run-en-cours.json")
term = load("run-termine.json")
persona = load("persona.json")

RK = ["id", "label", "actionId", "provider", "runner", "status", "cause", "createdAt", "startedAt",
      "endedAt", "durationMs", "costUsd", "readAt", "replayOf"]
data = {
    "runs": [{k: r.get(k) for k in RK} for r in runs["items"]],
    "inbox": [{"id": r["id"], "group": r["group"]} for r in inbox["items"]],
    "inboxByStatus": inbox["byStatus"],
    "actions": [{k: a.get(k) for k in ["id", "label", "provider", "runner", "url", "schedule", "skill", "agent", "params", "planned", "stateRun"]} for a in actions["items"]],
    "scheduler": actions["scheduler"],
    "live": {
        "id": detail["id"], "label": detail["label"], "provider": detail["provider"], "actionId": detail["actionId"],
        "startedAt": detail["startedAt"], "params": detail["meta"]["params"],
        "timeoutMs": detail["meta"]["action"]["timeoutMs"],
        "allowedTools": len(detail["meta"]["action"]["allowedTools"]),
        "replayOfRef": detail["replayOfRef"], "sessionId": detail["sessionId"],
    },
    "steps": steps,
    "done": {
        "id": term["id"], "label": term["label"], "provider": term["provider"], "status": term["status"],
        "startedAt": term["startedAt"], "endedAt": term["endedAt"], "durationMs": term["durationMs"],
        "costUsd": term["costUsd"], "replayOfRef": term["replayOfRef"], "continuable": term["continuable"],
        "authorizable": term["authorizable"], "permissionDenials": term["permissionDenials"],
        "model": term["meta"]["action"]["model"], "timeoutMs": term["meta"]["action"]["timeoutMs"],
        "report": term["report"]["body"], "sessionId": term["sessionId"], "actionId": term["actionId"],
    },
    "persona": persona["evenements"],
}
js = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
html = src.read_text(encoding="utf-8").replace("/*__DATA__*/null", js)
out.write_text(html, encoding="utf-8")
print("ok", len(html))
