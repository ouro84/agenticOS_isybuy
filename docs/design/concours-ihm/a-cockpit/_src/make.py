# Reconstruit v2.html : gabarit v1 → passes de la v2 → injection des données.
import pathlib, shutil, subprocess, sys
D = pathlib.Path(__file__).parent
shutil.copyfile(D / "v1.base.html", D / "v2.template.html")
for f in sorted(D.glob("patch_v2*.py")):
    subprocess.run([sys.executable, "-I", str(f)], check=True)
subprocess.run([sys.executable, "-I", str(D / "build.py")], check=True)
