"""Variante de test : mouvement réduit forcé (matchMedia vrai, règles reduce promues)."""
import pathlib
d = pathlib.Path(__file__).parent
s = (d.parent / "v2.html").read_text(encoding="utf-8")
a = 'matchMedia("(prefers-reduced-motion: reduce)")'
assert a in s
s = s.replace(a, '({matches: true, addEventListener(){}})')
b = "@media (prefers-reduced-motion: reduce){"
assert b in s
s = s.replace(b, "@media all{")
(d / "_v2_rm.html").write_text(s, encoding="utf-8"); print("ok")
