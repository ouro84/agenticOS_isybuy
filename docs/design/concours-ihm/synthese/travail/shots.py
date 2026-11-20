"""Captures Chrome sans interface. Usage : shots.py <src.html> <themes> <largeurs> <routes> [js en plus] [prefixe]"""
import subprocess, pathlib, sys, re
SP = pathlib.Path(__file__).parent
CHROME = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
out = SP / "shots"; out.mkdir(exist_ok=True)
src = pathlib.Path(sys.argv[1])
html = src.read_text(encoding="utf-8")
extra = sys.argv[5] if len(sys.argv) > 5 else ""
prefix = sys.argv[6] if len(sys.argv) > 6 else ""
variants = {}
for th in ["light", "dark"]:
    h = re.sub(r"<html([^>]*)>", lambda m: f'<html{m.group(1)} data-theme="{th}">', html, count=1)
    if extra:
        h = h.replace("</body>", f"<script>setTimeout(()=>{{{extra}}},300)</script></body>", 1)
    p = SP / f"_v_{th}.html"; p.write_text(h, encoding="utf-8"); variants[th] = p
for th in sys.argv[2].split(","):
    for w in [int(x) for x in sys.argv[3].split(",")]:
        for r in sys.argv[4].split(","):
            hgt = 1900 if w < 1000 else 1250
            name = out / f"{prefix}{r}_{w}_{th}.png"
            subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={SP / 'chr'}",
                            f"--window-size={w},{hgt}", f"--screenshot={name}", "--virtual-time-budget=6000",
                            variants[th].as_uri() + "#" + r],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90)
            print(name.name)
