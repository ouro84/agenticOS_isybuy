import pathlib
p = pathlib.Path(__file__).with_name("s2_src.html"); s = p.read_text(encoding="utf-8")
def rep(a, b):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, 1)
rep('  $("#res").hidden = r === "accueil";', '  $("#res").hidden = r === "accueil";\n  document.body.dataset.route = r;')
rep('/* 5. Restes de craft */', '''/* Sur l'accueil large, la barre haute est libre entre la navigation et les commandes :
   le toast s'y loge, au-dessus de l'annonciateur, sans couvrir de commande ni de compteur */
@media (min-width: 1680px){
  body[data-route="accueil"] .toasts{top: 5px; bottom: auto; left: 760px; right: auto; width: min(560px, calc(100vw - 1120px))}
  body[data-route="accueil"] .toast{padding: 6px 8px; grid-template-columns: 36px minmax(0,1fr) auto}
  body[data-route="accueil"] .toast .izy-wrap{width: 36px; height: 38px}
}
/* 5. Restes de craft */''')
p.write_text(s, encoding="utf-8"); print("ok")
