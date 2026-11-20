import subprocess, pathlib, sys
SP = pathlib.Path(r"C:/Users/Arnaud/OneDrive - iSYBUY/Documents/Claude/Projets/AgenticOS/docs/design/concours-ihm/c-jeu/travail")
SRC = pathlib.Path(r"C:/Users/Arnaud/OneDrive - iSYBUY/Documents/Claude/Projets/AgenticOS/docs/design/concours-ihm/c-jeu/v3.html")
CHROME = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
out = SP / "shots"; out.mkdir(exist_ok=True)
html = SRC.read_text(encoding="utf-8")
extra = sys.argv[4] if len(sys.argv) > 4 else ""
variants = {}
for th in ["light", "dark"]:
    h = html.replace('<html lang="fr">', f'<html lang="fr" data-theme="{th}">', 1)
    if extra:
        h = h.replace("setInterval(tick, 1000);", "setInterval(tick, 1000);\n" + extra, 1)
    p = SP / f"v_{th}.html"; p.write_text(h, encoding="utf-8"); variants[th] = p
themes = sys.argv[1].split(",")
widths = [int(w) for w in sys.argv[2].split(",")]
routes = sys.argv[3].split(",")
for th in themes:
    for w in widths:
        for r in routes:
            hgt = 1900 if w < 1000 else 1250
            name = out / f"{r}_{w}_{th}.png"
            url = variants[th].as_uri() + "#" + r
            subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={SP / 'chr'}",
                            f"--window-size={w},{hgt}", f"--screenshot={name}", "--virtual-time-budget=6000", url],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90)
            print(name.name)
