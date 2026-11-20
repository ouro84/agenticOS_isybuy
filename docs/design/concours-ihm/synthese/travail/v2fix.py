import pathlib
p = pathlib.Path(__file__).with_name("s2_src.html"); s = p.read_text(encoding="utf-8")
def rep(a, b):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, 1)

# 4. Annonciateur : libellé court pour la rangée compacte à 700 px
rep('<span class="ann-k">${ic(o.i)}${o.k}</span>', '<span class="ann-k">${ic(o.i)}<span class="lk">${o.k}</span><span class="ls" aria-hidden="true">${o.ks}</span></span>')
rep('tile({k: "En mission",', 'tile({k: "En mission", ks: "Mission",')
rep('tile({k: "À relire",', 'tile({k: "À relire", ks: "Relire",')
rep('tile({k: "À valider",', 'tile({k: "À valider", ks: "Valider",')
rep('tile({k: "Pannes 24 h",', 'tile({k: "Pannes 24 h", ks: "Pannes",')
rep('tile({k: "Prochain passage",', 'tile({k: "Prochain passage", ks: "Prochain",')

# 5. Action jamais lancée : pictogramme neutre et libellé visible
rep('${ic(st ? "s-" + st : "i-run")}<span class="sr-only">Dernier rapport : ${esc(lastTxt)}</span></span>\n        <span class="c-name">${esc(a.label)}</span>',
    '${ic(st ? "s-" + st : "i-none")}<span class="sr-only">Dernier rapport : ${esc(lastTxt)}</span></span>\n        <span class="c-name">${esc(a.label)}${st ? "" : `<span class="never">jamais lancée</span>`}</span>')
rep('<symbol id="i-bolt"', '<symbol id="i-none" viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="1.5" stroke-dasharray="3 3"/></symbol>\n    <symbol id="i-bolt"')

# 3. Toast compact : deux lignes au plus, en bas à droite, sans couvrir de commande
old_toast_start = s.index('  el.innerHTML = `<span class="izy-wrap" data-izy="${izy}">${izySvg()}</span>')
old_toast_end = s.index('  $("#toasts").prepend(el);')
s = s[:old_toast_start] + '''  el.innerHTML = `<span class="izy-wrap" data-izy="${izy}">${izySvg()}</span>
    <div class="t-body"><div class="tt">${badge(status)}<b title="${esc(title)}">${esc(title)}</b></div>
      <p class="t-line" title="${esc(cause || text)}">${esc(cause || text)}</p>
      <span class="sr-only">${esc(text)}</span></div>
    <div class="acts">${href ? `<a class="btn sm" href="${href}">${esc(linkLabel)}</a>` : ""}<button class="btn sm icon ghost" type="button" data-close aria-label="Fermer la notification">${ic("i-x")}</button></div>`;
''' + s[old_toast_end:]

css = '''
/* ================= Synthèse v2 ================= */
/* 1. iZy retrouve sa taille de cœur d'accueil */
.work-top{grid-template-columns: 250px minmax(0,1fr)}
.work-top .izy-big{width: 236px}
.work-top .pedestal{width: 210px}
.work-top .stage-meta{font-size: 15px}

/* 2. Nuit : plaques sombres teintées, l'alerte portée par le bord, le chiffre et la bande hachurée */
@media (prefers-color-scheme: dark){
  :root:not([data-theme="light"]) .z-pannes.has .zh{background: color-mix(in srgb, var(--s-panne) 22%, var(--panel)); box-shadow: inset 0 -2px 0 var(--s-panne)}
  :root:not([data-theme="light"]) .z-pannes.has .zh h2,:root:not([data-theme="light"]) .z-pannes.has .zh .unit{color: var(--ink)}
  :root:not([data-theme="light"]) .z-pannes.has .zh .count,:root:not([data-theme="light"]) .z-pannes.has .zh h2 svg{color: var(--s-panne)}
  :root:not([data-theme="light"]) .fiche-h{background: var(--plate); color: var(--on-plate); box-shadow: inset 0 -2px 0 var(--brand)}
  :root:not([data-theme="light"]) .fiche-h h2{color: var(--brand-ink)}
  :root:not([data-theme="light"]) .ann.lit::after{background: color-mix(in srgb, var(--c) 16%, var(--panel))}
}
:root[data-theme="dark"] .z-pannes.has .zh{background: color-mix(in srgb, var(--s-panne) 22%, var(--panel)); box-shadow: inset 0 -2px 0 var(--s-panne)}
:root[data-theme="dark"] .z-pannes.has .zh h2,:root[data-theme="dark"] .z-pannes.has .zh .unit{color: var(--ink)}
:root[data-theme="dark"] .z-pannes.has .zh .count,:root[data-theme="dark"] .z-pannes.has .zh h2 svg{color: var(--s-panne)}
:root[data-theme="dark"] .fiche-h{background: var(--plate); color: var(--on-plate); box-shadow: inset 0 -2px 0 var(--brand)}
:root[data-theme="dark"] .fiche-h h2{color: var(--brand-ink)}
:root[data-theme="dark"] .ann.lit::after{background: color-mix(in srgb, var(--c) 16%, var(--panel))}

/* 3. Toast compact en bas à droite */
.toasts{left: auto; right: clamp(12px, 2vw, 28px); bottom: clamp(12px, 2vw, 28px); width: min(520px, calc(100vw - 24px))}
.toast{grid-template-columns: 40px minmax(0,1fr) auto; gap: 0 12px; align-items: center; padding: 10px 10px 10px 10px}
.toast .izy-wrap{width: 40px; height: 42px}
.toast .t-body{min-width: 0; display: grid; gap: 2px}
.toast .tt{flex-wrap: nowrap; min-width: 0}
.toast .tt b{overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14.5px}
.toast .t-line{grid-column: auto; margin: 0; font-size: 13.5px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap}
.toast .acts{grid-column: auto; margin: 0; display: flex; gap: 4px; align-items: center}

/* 5. Restes de craft */
.seg button{text-transform: none; letter-spacing: .01em; font-size: 14.5px}
.finale .over{text-transform: none; letter-spacing: 0}
.never{margin-left: 8px; font-size: 12.5px; font-weight: 500; color: var(--ink-3)}
.rec{margin-top: 26px}
.rec .tl-now b{top: -22px}

/* 4. Annonciateur : libellé court réservé à la rangée compacte */
.ann .ls{display: none}

/* ============ Largeurs, synthèse ============ */'''
rep("/* ============ Largeurs, synthèse ============ */", css.strip("\n"))

resp = '''@media (max-width: 1400px){ .work-top{grid-template-columns: 230px minmax(0,1fr)} .work-top .izy-big{width: 220px} }
@media (max-width: 820px){
  .annun{grid-template-columns: repeat(5, minmax(0,1fr)); gap: 6px}
  .annun .ann:first-child{grid-column: auto}
  .ann{padding: 8px 8px 9px; --cut: 9px; gap: 0}
  .ann-k{font-size: 12.5px; gap: 5px}
  .ann-k svg{width: 14px; height: 14px}
  .ann .lk{display: none}
  .ann .ls{display: inline}
  .ann-v{font-size: 30px}
  .ann-v small{font-size: 15px}
  .ann-s{display: none}
  .work-top{grid-template-columns: 150px minmax(0,1fr)}
  .work-top .izy-big{width: 146px}
  .work-top .pedestal{width: 120px}
  .toast .t-line{white-space: normal}
}

/* ============ Mouvement réduit ============ */'''
rep("/* ============ Mouvement réduit ============ */", resp)
p.write_text(s, encoding="utf-8"); print("ok")
