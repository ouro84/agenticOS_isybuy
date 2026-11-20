# Reconstruit v3.html : gabarit v1 → passes v2 → passe v3 → injection des données. Ne touche ni v1.html ni v2.html.
import pathlib, shutil, subprocess, sys
D = pathlib.Path(__file__).parent
shutil.copyfile(D / "v1.base.html", D / "v2.template.html")
for f in sorted(D.glob("patch_v2*.py")) + [D / "patch_v3.py"]:
    subprocess.run([sys.executable, "-I", str(f)], check=True)
subprocess.run([sys.executable, "-I", str(D / "build.py"), "v3.html"], check=True)
