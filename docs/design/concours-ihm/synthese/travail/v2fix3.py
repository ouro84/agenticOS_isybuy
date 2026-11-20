import pathlib, re
p = pathlib.Path(__file__).with_name("s2_src.html"); s = p.read_text(encoding="utf-8")
m = re.search(r'<div class="toasts" id="toasts"[^>]*></div>\n', s)
assert m
tag = m.group(0)
s = s.replace(tag, "", 1)
# Le toast suit la barre haute dans l'ordre du clavier : atteint juste après les commandes
s = s.replace("</header>\n", "</header>\n" + tag, 1)
a = '  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPal(); return; }'
assert a in s
s = s.replace(a, a + '\n  if (e.key === "Escape" && !$("#pal").open) { const c = $("#toasts .toast:not(.out) [data-close]"); if (c) { c.click(); return; } }', 1)
p.write_text(s, encoding="utf-8"); print("ok")
