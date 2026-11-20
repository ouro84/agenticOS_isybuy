import pathlib
p = pathlib.Path(__file__).with_name("s_src.html"); s = p.read_text(encoding="utf-8")
def rep(a, b):
    global s
    assert a in s, a[:80]
    s = s.replace(a, b, 1)
rep('<span class="tl-now" style="--x:${pct(now(), start, end)}%">', '<span class="tl-now${pct(now(), start, end) > 82 ? " flip" : ""}" style="--x:${pct(now(), start, end)}%">')
rep('<span class="tl-now" style="--x:${pct(endT, start, end)}%">', '<span class="tl-now${pct(endT, start, end) > 82 ? " flip" : ""}" style="--x:${pct(endT, start, end)}%">')
rep('/* ============ Largeurs, synthèse ============ */', '''.tl-now.flip b{left: auto; right: 6px}
.timer small{text-transform: none; letter-spacing: .01em; font-size: 14px}
/* ============ Largeurs, synthèse ============ */''')
p.write_text(s, encoding="utf-8"); print("ok")
