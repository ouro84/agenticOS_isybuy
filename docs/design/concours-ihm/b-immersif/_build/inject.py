# Injecte les données réelles de ../../donnees dans v1.html (remplace le marqueur /*__DATA__*/null).
# Usage : python -I inject.py <fichier.html>
import json, sys, pathlib
here = pathlib.Path(__file__).resolve().parent
D = here.parent.parent / "donnees"
def load(n): return json.loads((D / n).read_text(encoding="utf-8"))

runs = load("runs.json")["items"]
keep = ["id","actionId","label","provider","status","cause","createdAt","startedAt","endedAt","durationMs","costUsd","readAt","replayOf","legacy"]
runs = [{k: r.get(k) for k in keep} for r in runs]
inbox = [i["id"] for i in load("inbox.json")["items"]]
acts = load("actions.json")
actions = [{k: a.get(k) for k in ["id","label","provider","runner","url","schedule","skill","agent","params","planned","stateRun"]} for a in acts["items"]]
det = load("run-detail.json")
live = {k: det.get(k) for k in ["id","actionId","label","provider","status","createdAt","startedAt","replayOf","replayOfRef"]}
live["params"] = det["meta"]["params"]
live["timeoutMs"] = det["meta"]["action"]["timeoutMs"]
live["gainMinutes"] = det["meta"]["action"].get("gainMinutes")
fin = load("run-termine.json")
done = {k: fin.get(k) for k in ["id","actionId","label","provider","status","cause","createdAt","startedAt","endedAt","durationMs","costUsd","replayOf","replayOfRef","continuable","authorizable","permissionDenials"]}
done["report"] = fin["report"]
done["model"] = fin["meta"]["action"].get("model")
data = dict(runs=runs, inbox=inbox, actions=actions, scheduler=acts["scheduler"], live=live,
            steps=load("etapes-run-en-cours.json"), done=done, persona=load("persona.json")["evenements"])
js = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
p = pathlib.Path(sys.argv[1])
src = p.read_text(encoding="utf-8")
assert "/*__DATA__*/null" in src, "marqueur absent"
p.write_text(src.replace("/*__DATA__*/null", js), encoding="utf-8")
print("ok", len(src), "->", p.stat().st_size)
