import pathlib
p = pathlib.Path(__file__).with_name("s_src.html"); s = p.read_text(encoding="utf-8")
def rep(a, b):
    global s
    assert a in s, a[:80]
    s = s.replace(a, b, 1)
# Sur l'accueil, l'annonciateur remplace les compteurs de la barre haute
rep('  $("#miniIzy").hidden = r === "accueil";', '  $("#miniIzy").hidden = r === "accueil";\n  $("#res").hidden = r === "accueil";')
rep('/* ============ Largeurs, synthèse ============ */', '.res[hidden]{display: none}\n/* ============ Largeurs, synthèse ============ */')
p.write_text(s, encoding="utf-8"); print("ok")
