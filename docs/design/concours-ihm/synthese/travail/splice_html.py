import pathlib
d = pathlib.Path(__file__).parent
p = d / "s_src.html"; s = p.read_text(encoding="utf-8")
block = (d / "html_block.html").read_text(encoding="utf-8")
i = s.index("<!-- ======================= ACCUEIL")
j = s.index("</main>", i)
p.write_text(s[:i] + block + s[j:], encoding="utf-8")
print("ok", i, j)
