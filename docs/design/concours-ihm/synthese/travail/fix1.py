import pathlib
p = pathlib.Path(__file__).with_name("s_src.html"); s = p.read_text(encoding="utf-8")
def rep(a, b, n=1):
    global s
    assert s.count(a) >= 1, a[:80]
    s = s.replace(a, b) if n == 0 else s.replace(a, b, n)
rep('style="--c:${o.c}" role="listitem"', 'style="--c:${o.c};--bg:${o.bg}" role="listitem"')
rep('lit: live, c: "var(--s-encours)",', 'lit: live, c: "var(--s-encours)", bg: "var(--s-encours-bg)",')
rep('lit: urg > 0, c: "var(--brand)",', 'lit: urg > 0, c: "var(--brand)", bg: "var(--brand-soft)",')
rep('lit: false, c: "var(--s-valider)",', 'lit: false, c: "var(--s-valider)", bg: "var(--s-valider-bg)",')
rep('lit: f.length > 0, c: "var(--s-panne)",', 'lit: f.length > 0, c: "var(--s-panne)", bg: "var(--s-panne-bg)",')
rep('lit: false, c: "var(--brand)", href: "#actions"', 'lit: false, c: "var(--brand)", bg: "var(--brand-soft)", href: "#actions"')
extra = '''
/* Nuit : voyant allumé en plaque teintée, chiffre et bord dans la couleur du statut (pas d'aplat éblouissant) */
@media (prefers-color-scheme: dark){ :root:not([data-theme="light"]) .ann.lit::after{background: var(--bg); inset: 2px}
  :root:not([data-theme="light"]) .ann.lit .ann-v,:root:not([data-theme="light"]) .ann.lit .ann-k svg{color: var(--c)}
  :root:not([data-theme="light"]) .ann.lit .ann-k,:root:not([data-theme="light"]) .ann.lit .ann-s{color: var(--ink)} }
:root[data-theme="dark"] .ann.lit::after{background: var(--bg); inset: 2px}
:root[data-theme="dark"] .ann.lit .ann-v,:root[data-theme="dark"] .ann.lit .ann-k svg{color: var(--c)}
:root[data-theme="dark"] .ann.lit .ann-k,:root[data-theme="dark"] .ann.lit .ann-s{color: var(--ink)}
.mini,.hl-head,.srow-h,.stile span,.zh .unit{text-transform: none; letter-spacing: .01em}
.hl-head{font-size: 13.5px; font-family: var(--f-body); font-weight: 700}
.z-inbox .row{grid-template-columns: 104px minmax(0,1fr) auto 52px; gap: 4px 10px}
.z-inbox .row .rd-btn{padding: 0 8px}
.row.late{background: var(--panel-2); box-shadow: inset 0 0 0 1.5px var(--s-timeout)}
/* ============ Largeurs, synthèse ============ */'''
rep("/* ============ Largeurs, synthèse ============ */", extra.strip("\n"))
p.write_text(s, encoding="utf-8"); print("ok")
