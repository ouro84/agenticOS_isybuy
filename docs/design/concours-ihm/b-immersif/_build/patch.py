# Applique les remplacements exacts de PAIRS à v1.src.html, puis reconstruit ../v1.html avec les données.
import pathlib, subprocess, sys, shutil
here = pathlib.Path(__file__).resolve().parent
p = here / "v1.src.html"
s = p.read_text(encoding="utf-8")

PAIRS = [
(r'''<p>Les agents se reposent.${up[0] ? ` Prochain passage ${rel(up[0].at)}, à ${hmC(up[0].at)} : ${esc(up[0].a.label)}.` : ""}</p>''', r'''<p>Les agents se reposent.${up[0] ? ` Le prochain part ${rel(up[0].at)}.` : ""}</p>'''),
]

for a, b in PAIRS:
    n = s.count(a)
    if n != 1:
        print("ECHEC", n, a[:90]); sys.exit(1)
    s = s.replace(a, b)
p.write_text(s, encoding="utf-8")
out = here.parent / "v1.html"
shutil.copyfile(p, out)
subprocess.run([sys.executable, "-I", str(here / "inject.py"), str(out)], check=True)
print("patch ok", len(PAIRS))
