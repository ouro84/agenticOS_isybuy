import pathlib
d = pathlib.Path(__file__).parent
p = d / "s_src.html"; s = p.read_text(encoding="utf-8")
a = "/* ============ Largeurs ============ */\n"
b = "/* ============ Mouvement réduit ============ */\n"
css = (d / "css_block.css").read_text(encoding="utf-8")
resp = (d / "css_resp.css").read_text(encoding="utf-8")
assert s.count(a) == 1 and s.count(b) == 1
s = s.replace(a, css, 1)
s = s.replace(b, resp, 1)
p.write_text(s, encoding="utf-8"); print("ok")
