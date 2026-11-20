# v3 : v2.src.html + PAIRS -> v3.src.html, puis ../v3.html avec les données. Rejouable.
import pathlib, subprocess, sys, shutil
here = pathlib.Path(__file__).resolve().parent
p = here / "v3.src.html"
s = (here / "v2.src.html").read_text(encoding="utf-8")

PAIRS = [
# --- 1. Tuiles « À relire » : « simulé » sur la ligne du statut, titres en entier --------
(r'''<span class="tile-meta">${pill(r.status)}<span>${state.simulated.has(r.id) ? "à l'instant" : rel(r.createdAt)}</span>${state.simulated.has(r.id) ? `<span class="tag">simulé</span>` : ""}</span>''',
 r'''<span class="tile-meta">${pill(r.status)}${state.simulated.has(r.id) ? `<span class="tag">simulé</span>` : `<span>${rel(r.createdAt)}</span>`}</span>'''),
(r'''.tile-txt { min-width: 0; display: grid; gap: 6px; }
.tile-txt b { font-size: 14.5px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.tile-meta { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 12.5px; color: var(--muted); font-weight: 600; }''',
 r'''.tile-txt { min-width: 0; display: grid; gap: 5px; align-content: center; }
.tile-txt b { font-size: 14px; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; text-wrap: pretty; }
.tile-meta { display: flex; gap: 8px; align-items: center; flex-wrap: nowrap; font-size: 12.5px; color: var(--muted); font-weight: 600; min-width: 0; white-space: nowrap; }
.tiles.cat .tile-meta { flex-wrap: wrap; white-space: normal; }'''),
(r'''@media (max-width: 1023px) { .tiles li:nth-child(n+7) { display: none; } }''',
 r'''@media (max-width: 1023px) { .z-inbox .tiles li:nth-child(n+7) { display: none; } }
.tiles.cat { grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }'''),
(r'''  .tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .tiles li:nth-child(n+9) { display: none; }''',
 r'''  .z-inbox .tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .z-inbox .tiles li:nth-child(n+9) { display: none; }
  .z-inbox .tiles { gap: 8px; }
  .z-inbox .tile { grid-template-columns: 52px minmax(0, 1fr); gap: 10px; padding: 8px 10px 8px 8px; }
  .z-inbox .tile .cv { width: 52px; height: 52px; }'''),
(r'''  .home-grid { grid-template-columns: minmax(0, 1.8fr) minmax(400px, 1fr); }''', r'''  .home-grid { grid-template-columns: minmax(0, 2.25fr) minmax(390px, 1fr); }'''),

# --- 2. Teinte d'alerte limitée à la scène ----------------------------------------------
(r'''  document.documentElement.style.setProperty("--mood-h", MOOD[z.state]);''',
 r'''  // La page garde la teinte de l'état de fond (au travail, calme) ; seule la scène prend celle d'une réaction (panne, fête).
  const base = MOOD[izyBase().state];
  document.documentElement.style.setProperty("--mood-h", base);
  document.documentElement.style.setProperty("--base-h", base);
  const stg = $(".stage"); if (stg) stg.style.setProperty("--mood-h", MOOD[z.state]);'''),
(r'''* { box-sizing: border-box; }''', r'''* { box-sizing: border-box; }
.now-card, .now-empty { --mood-h: var(--base-h, 245); }'''),

# --- 3. Catalogue en tuiles compactes ----------------------------------------------------
(r'''        <div class="grid-covers" role="list">${list.map(a => { const last = lastRunOf(a.id); return `
          <div role="listitem" style="display:contents"><a class="card" href="#actions/${a.id}">
            <span class="covwrap">${cv(a.id, a.provider)}<span class="fab" aria-hidden="true">${icon("i-play")}</span></span>${last ? pill(last.status) : ""}
            <h3>${esc(a.label)}</h3>
            <span class="chips"><span class="tag">${esc(a.runner)}</span>${a.params.length ? `<span class="tag">${a.params.map(x => esc(x.name)).join(", ")}</span>` : ""}${a.planned || a.schedule ? `<span class="tag">${icon("i-cal")}planifiée</span>` : ""}</span>
          </a></div>`; }).join("")}</div>''',
 r'''        <ul class="tiles cat">${list.map(a => { const last = lastRunOf(a.id); return `
          <li><a class="tile" href="#actions/${a.id}">
            ${cv(a.id, a.provider)}
            <span class="tile-txt"><b>${esc(a.label)}</b><span class="tile-meta">${last ? pill(last.status) : `<span>jamais lancée</span>`}<span class="tag">${esc(a.runner)}</span>${a.params.length ? `<span class="tag">${a.params.map(x => esc(x.name)).join(", ")}</span>` : ""}${a.planned || a.schedule ? `<span class="tag">${icon("i-cal")}planifiée</span>` : ""}</span></span>
            <span class="fab" aria-hidden="true">${icon("i-play")}</span>
          </a></li>`; }).join("")}</ul>'''),

# --- 4. Toast posé sur le lecteur, hors des zones de l'accueil ----------------------------
(r'''  el.innerHTML = `<span class="ico">${icon(s ? "s-" + s : "i-spark")}</span><div style="min-width:0"><b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ""}${actions.length ? `<div class="acts">${actions.map((a, i) => `<button class="btn btn-soft btn-sm" type="button" data-ta="${i}">${esc(a.label)}</button>`).join("")}</div>` : ""}</div><button class="x" type="button" aria-label="Fermer la notification">${icon("i-x")}</button>`;''',
 r'''  el.innerHTML = `<span class="ico">${icon(s ? "s-" + s : "i-spark")}</span><div style="min-width:0"><b>${esc(title)}</b>${text ? `<p title="${esc(text)}">${esc(text)}</p>` : ""}</div>${actions.length ? `<div class="acts">${actions.map((a, i) => `<button class="btn btn-soft btn-sm" type="button" data-ta="${i}">${esc(a.label)}</button>`).join("")}</div>` : ""}<button class="x" type="button" aria-label="Fermer la notification">${icon("i-x")}</button>`;'''),
(r'''.toasts { position: fixed; right: 20px; bottom: 112px; z-index: 60; display: grid; gap: 10px; width: min(420px, calc(100vw - 24px)); }''',
 r'''/* Le toast se pose sur la partie droite du lecteur : il ne couvre aucune zone de l'accueil. */
.toasts { position: fixed; right: 16px; bottom: 16px; z-index: 60; display: grid; gap: 10px; width: min(560px, 34vw); }
.toast { grid-template-columns: 44px minmax(0, 1fr) auto auto !important; align-items: center !important; min-height: 68px; padding: 10px 12px !important; }
.toast b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.toast p { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px !important; }
.toast .acts { margin-top: 0 !important; }'''),
(r'''  .toasts { bottom: 170px; right: 12px; }''',
 r'''  .toasts { bottom: 170px; right: 12px; width: min(420px, calc(100vw - 24px)); }
  .toast { grid-template-columns: 44px minmax(0, 1fr) auto !important; align-items: start !important; }
  .toast .acts { grid-column: 2; grid-row: 2; margin-top: 8px !important; }
  .toast .x { grid-column: 3; grid-row: 1; }
  .toast p { white-space: normal; }'''),
(r'''<title>AgenticOS · Immersif v2</title>''', r'''<title>AgenticOS · Immersif v3</title>'''),
# Teinte inquiète par le magenta, pas par le vert : 245 -> 388 (= 28) au lieu de 245 -> 28.
(r'''const MOOD = { calme: 292, travail: 245, inquiet: 28, content: 150 };''', r'''const MOOD = { calme: 292, travail: 245, inquiet: 388, content: 150 };'''),
# « À venir » tient dans le premier écran à 1920 × 1080 : la note du Planificateur monte dans l'en-tête.
(r'''<div class="sec-head"><h2 id="h-up">À venir</h2><span class="count num">${up.length}</span></div>''',
 r'''<div class="sec-head"><h2 id="h-up">À venir</h2><span class="count num">${up.length}</span>${DATA.scheduler && DATA.scheduler.error ? `<p class="note-inline">${icon("i-info")}<span>${esc(DATA.scheduler.error)}. Dates du dernier relevé.</span></p>` : ""}</div>'''),
(r'''  .home-grid { margin-top: 20px; gap: 24px 28px; }''', r'''  .home-grid { margin-top: 16px; gap: 20px 28px; }
  .z-up > .note { display: none; }
  .z-up .note-inline { display: flex; }'''),
(r'''.note { display: flex;''', r'''.note-inline { display: none; margin-left: auto !important; gap: 8px; align-items: center; font-size: 13px !important; }
.note-inline svg { width: 16px; height: 16px; }
.note { display: flex;'''),
]

for a, b in PAIRS:
    n = s.count(a)
    if n != 1:
        print("ECHEC", n, a[:100]); sys.exit(1)
    s = s.replace(a, b)
p.write_text(s, encoding="utf-8")
out = here.parent / "v3.html"
shutil.copyfile(p, out)
subprocess.run([sys.executable, "-I", str(here / "inject.py"), str(out)], check=True)
print("patch v3 ok", len(PAIRS))
