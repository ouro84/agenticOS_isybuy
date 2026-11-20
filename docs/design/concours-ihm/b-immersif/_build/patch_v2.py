# v2 : applique les remplacements exacts de PAIRS à v2.src.html, puis reconstruit ../v2.html avec les données.
import pathlib, subprocess, sys, shutil
here = pathlib.Path(__file__).resolve().parent
p = here / "v2.src.html"
s = (here / "v1.src.html").read_text(encoding="utf-8")  # v2 = v1 + PAIRS, rejouable

PAIRS = [
# --- 1. Égaliseur : plus de boucle, un battement par étape -----------------------------
(r'''.izy[data-state="travail"] .eq rect { animation: eq 1.4s ease-in-out infinite; }
.izy[data-state="travail"] .eq rect:nth-child(2) { animation-delay: -.45s; }
.izy[data-state="travail"] .eq rect:nth-child(3) { animation-delay: -.9s; }
.izy.mini .eq rect { animation: none !important; }
@keyframes eq { 0%, 100% { transform: scaleY(.45); } 50% { transform: scaleY(1); } }''',
r'''/* L'égaliseur reste immobile : il bat une fois à l'arrivée de chaque étape du run, puis se tait. */
.izy .eq.beat rect { animation: eqbeat .9s cubic-bezier(.2,.8,.2,1) 1; }
.izy .eq.beat rect:nth-child(2) { animation-delay: .08s; }
.izy .eq.beat rect:nth-child(3) { animation-delay: .16s; }
@keyframes eqbeat { 0% { transform: scaleY(.4); } 35% { transform: scaleY(1.3); } 100% { transform: scaleY(1); } }
.step-now.flash { animation: stepflash 1.1s ease-out 1; }
@keyframes stepflash { 0% { box-shadow: 0 0 0 3px color-mix(in oklch, var(--en-cours) 55%, transparent); } 100% { box-shadow: 0 0 0 0 transparent; } }'''),
(r'''  $$(`[data-tick="step-i"][data-run="${r.id}"]`).forEach(e => e.innerHTML = icon(step.raw.ic));''',
 r'''  $$(`[data-tick="step-i"][data-run="${r.id}"]`).forEach(e => e.innerHTML = icon(step.raw.ic));
  beat(r);'''),
(r'''/* ================= Toasts et événements simulés ================= */''',
 r'''/* Un battement d'égaliseur et un liseré sur l'étape courante : une fois par étape, jamais en boucle. */
function beat(r) {
  if (RM.matches) return;
  $$("svg.izy .eq").forEach(g => { g.classList.remove("beat"); void g.getBoundingClientRect(); g.classList.add("beat"); });
  $$(`[data-tick="step-i"][data-run="${r.id}"]`).forEach(e => { const b = e.closest(".step-now"); if (b) { b.classList.remove("flash"); void b.offsetWidth; b.classList.add("flash"); } });
}

/* ================= Toasts et événements simulés ================= */'''),
(r'''  .izy .eq rect { animation: none !important; transform: scaleY(.75); }''', r'''  .izy .eq rect { animation: none !important; }'''),

# --- 2. « À relire » en tuiles compactes, plus de CR visibles, pannes plus lourdes ---------
(r'''      ${inbox.length ? `<div class="shelf" role="list" aria-label="Comptes rendus à relire, par urgence">${inbox.map(r => `
        <div role="listitem" style="display:contents"><a class="card" href="#run/${encodeURIComponent(r.id)}">
          <span class="covwrap">${cv(r.actionId, r.provider)}<span class="fab" aria-hidden="true">${icon("i-book")}</span></span>${pill(r.status)}
          <h3>${esc(r.label)}</h3>
          <span class="sub">${rel(r.createdAt)} · ${esc(r.provider)}</span>
        </a></div>`).join("")}</div>`''',
 r'''      ${inbox.length ? `<ul class="tiles" aria-label="Comptes rendus à relire, par urgence">${inbox.slice(0, 12).map(r => `
        <li><a class="tile" href="#run/${encodeURIComponent(r.id)}">
          ${cv(r.actionId, r.provider)}
          <span class="tile-txt"><b>${esc(r.label)}</b><span class="tile-meta">${pill(r.status)}<span>${state.simulated.has(r.id) ? "à l'instant" : rel(r.createdAt)}</span>${state.simulated.has(r.id) ? `<span class="tag">simulé</span>` : ""}</span></span>
          <span class="fab" aria-hidden="true">${icon("i-book")}</span>
        </a></li>`).join("")}</ul>
        ${inbox.length > 6 ? `<p class="tiles-more"><a class="linkbtn" href="#historique" data-hist-unread>Voir les ${inbox.length} CR non lus dans l'historique</a></p>` : ""}`'''),
(r'''.shelf-empty { display: flex;''', r'''.tiles { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 10px; }
.tile { position: relative; display: grid; grid-template-columns: 64px minmax(0, 1fr); gap: 12px; align-items: center; padding: 8px 12px 8px 8px; min-height: 80px; border-radius: var(--r-m); background: var(--surface); box-shadow: var(--shadow-1); text-decoration: none; color: inherit; transition: background .15s, box-shadow .15s; }
.tile:hover, .tile:focus-visible { background: var(--surface-2); box-shadow: var(--shadow-2); }
.tile .cv { width: 64px; height: 64px; border-radius: 8px; box-shadow: none; }
.tile-txt { min-width: 0; display: grid; gap: 6px; }
.tile-txt b { font-size: 14.5px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.tile-meta { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 12.5px; color: var(--muted); font-weight: 600; }
.tile-meta .pill { height: 22px; font-size: 11.5px; padding: 0 8px 0 6px; }
.tile-meta .pill svg { width: 13px; height: 13px; }
.tile .fab { position: absolute; right: 10px; top: 50%; width: 38px; height: 38px; margin-top: -19px; border-radius: 999px; background: var(--accent); color: var(--on-accent); display: grid; place-items: center; box-shadow: var(--shadow-2); opacity: 0; transition: opacity .15s; }
.tile .fab svg { width: 18px; height: 18px; }
.tile:hover .fab, .tile:focus-visible .fab { opacity: 1; }
.tiles-more { margin: 10px 0 0; }
@media (max-width: 1023px) { .tiles li:nth-child(n+7) { display: none; } }
.shelf-empty { display: flex;'''),
(r'''.panel.pannes { background: var(--panne-zone); box-shadow: inset 0 0 0 1px var(--panne-zone-line); }''',
 r'''.panel.pannes { background: var(--panne-zone); box-shadow: inset 0 0 0 1.5px var(--panne-zone-line); }
.pannes .sec-head h2 { display: flex; align-items: center; gap: 10px; }
.pannes .sec-head h2 svg { width: 30px; height: 30px; color: var(--panne); stroke-width: 2.2; }
.pannes .sec-head .count { font-size: 52px; }
.pannes.calm-zone { background: var(--ok-soft); box-shadow: none; }'''),
(r'''  --panne-zone: oklch(96.5% 0.018 28);
  --panne-zone-line: oklch(86% 0.05 28);''', r'''  --panne-zone: oklch(95% 0.032 28);
  --panne-zone-line: oklch(80% 0.09 28);'''),
(r'''    --panne-zone: oklch(21% 0.04 25);
    --panne-zone-line: oklch(36% 0.08 25);''', r'''    --panne-zone: oklch(23.5% 0.06 25);
    --panne-zone-line: oklch(42% 0.11 25);'''),
(r'''  --panne-zone: oklch(21% 0.04 25);
  --panne-zone-line: oklch(36% 0.08 25);''', r'''  --panne-zone: oklch(23.5% 0.06 25);
  --panne-zone-line: oklch(42% 0.11 25);'''),
(r'''      <section class="panel pannes z-fault" aria-labelledby="h-fault">
        <div class="sec-head"><h2 id="h-fault">Pannes</h2><span class="count num">${fl.length}</span><p>sur 7 jours</p>
          ${fl.length > 4 ? `<div class="aside"><a class="linkbtn" href="#historique" data-hist-faults>Tout voir</a></div>` : ""}</div>''',
 r'''      <section class="panel pannes z-fault${fl.length ? "" : " calm-zone"}" aria-labelledby="h-fault">
        <div class="sec-head"><h2 id="h-fault">${icon(fl.length ? "s-PANNE" : "s-OK")}Pannes</h2><span class="count num">${fl.length}</span><p>sur 7 jours</p>
          ${fl.length > 3 ? `<div class="aside"><a class="linkbtn" href="#historique" data-hist-faults>Tout voir</a></div>` : ""}</div>'''),
# --- 5. panne simulée marquée dans la zone Pannes -----------------------------------------
(r'''            <span class="when"><span>${state.freshFault === r.id ? "à l'instant" : rel(r.createdAt)}</span>''',
 r'''            <span class="when"><span>${state.simulated.has(r.id) ? "à l'instant" : rel(r.createdAt)}</span>${state.simulated.has(r.id) ? `<span class="tag">simulé</span>` : ""}'''),
(r'''  freshFault: null,''', r'''  freshFault: null,
  simulated: new Set(),'''),
(r'''  state.freshFault = r.id; state.unread.add(r.id);''', r'''  state.freshFault = r.id; state.unread.add(r.id); state.simulated.add(r.id);'''),
(r'''    if (ln.matches("[data-hist-faults]")) state.hist = { q: "", st: new Set(["PANNE","ECHEC","TIMEOUT"]), prov: new Set(), per: "7j", unread: false };''',
 r'''    if (ln.matches("[data-hist-faults]")) state.hist = { q: "", st: new Set(["PANNE","ECHEC","TIMEOUT"]), prov: new Set(), per: "7j", unread: false };
    if (ln.matches("[data-hist-unread]")) state.hist = { q: "", st: new Set(), prov: new Set(), per: "tout", unread: true };'''),
# --- largeur 1920 : scène plus compacte, 3 pannes, « À venir » sur une rangée ------------
(r'''  .shelf { grid-auto-columns: 208px; }
  .stage { padding-top: 88px; padding-bottom: 20px; }
  .izy-big { width: 280px; height: 280px; }''',
 r'''  .stage { padding-top: 80px; padding-bottom: 12px; }
  .izy-big { width: 236px; height: 236px; }
  .now-card { grid-template-columns: 176px minmax(0, 1fr); padding: 20px 24px; }
  .now-card .cv { width: 176px; height: 176px; }
  .big-time { font-size: 72px; }
  .home-grid { margin-top: 20px; gap: 24px 28px; }
  .z-fault > a.fault:nth-of-type(n+4) { display: none; }
  .tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .tiles li:nth-child(n+9) { display: none; }'''),
(r'''  .z-up .upcoming { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); column-gap: 24px; }''',
 r'''  .z-up { padding-top: 16px; }
  .z-up .upcoming { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); column-gap: 20px; }
  .z-up .up { grid-template-columns: 64px 40px minmax(0, 1fr); gap: 10px; }
  .z-up .up .cv { width: 40px; height: 40px; }'''),
(r'''  .now-card { grid-template-columns: 200px minmax(0, 1fr); padding: 24px; }
  .now-card .cv { width: 200px; height: 200px; }
  .now-card h3 { font-size: 34px; }
  .big-time { font-size: 80px; }''', r'''  .now-card h3 { font-size: 32px; }'''),

# --- 3. pochettes : pleines sur la scène et l'album, adoucies ailleurs ------------------
(r'''.cv svg { display: block; width: 100%; height: 100%; }''',
 r'''.cv svg { display: block; width: 100%; height: 100%; }
/* Couleur pleine réservée à la scène, au direct et à la page d'album ; listes et bibliothèque adoucies. */
.lib .cv svg, .tracks .cv svg, .q .cv svg, .pal-opt .cv svg, .up .cv svg, .sch .cv svg, .prov-head .cv svg { filter: saturate(.4); }
.tile .cv svg, .grid-covers .cv svg { filter: saturate(.6); transition: filter .2s; }
.tile:hover .cv svg, .grid-covers .card:hover .cv svg, .q[aria-current="true"] .cv svg { filter: none; }
:root[data-theme="dark"] .lib .cv svg, :root[data-theme="dark"] .tracks .cv svg, :root[data-theme="dark"] .q .cv svg { filter: saturate(.4) brightness(.85); }'''),

# --- 4. passage manqué remonté et dit en mots --------------------------------------------
(r'''const hasRefusal = r =>''', r'''/* Codes de fin du Planificateur de tâches, dits en mots ; le code reste en info-bulle. */
const MISSED_WORDS = { "0xC000013A": "la tâche a été interrompue en cours de route (arrêt par Ctrl+C ou fermeture de sa console)" };
const missedWords = m => MISSED_WORDS[m.code] || `la tâche n'a pas abouti (code Windows ${m.code})`;
const hasRefusal = r =>'''),
(r'''      <div class="sec-head"><h2 id="h-plan">Planifié</h2><p>par prochain passage</p></div>''',
 r'''      <div class="sec-head"><h2 id="h-plan">Planifié</h2><p>par prochain passage</p></div>
      ${planned.filter(u => u.missed).map(u => `
      <a class="missed" href="#actions/${u.a.id}" title="Code ${esc(u.missed.code)}">
        <span class="ico" data-s="TIMEOUT">${icon("s-TIMEOUT")}</span>
        <span><b>Passage manqué : ${esc(u.a.label)}, ${fDay.format(new Date(u.missed.at))} à ${hmC(u.missed.at)}</b><span>${esc(missedWords(u.missed))}. Prochain passage ${esc(dayLabel(u.at))} à ${hmC(u.at)}.</span></span>
      </a>`).join("")}'''),
(r'''            ${u.missed ? `<span class="sch-row"><span class="tag miss">${icon("s-TIMEOUT")}passage manqué le ${fDayShort.format(new Date(u.missed.at))}</span><span class="code">${esc(u.missed.code)}</span></span>` : ""}''',
 r'''            ${u.missed ? `<span class="sch-row" title="Code ${esc(u.missed.code)}"><span class="tag miss">${icon("s-TIMEOUT")}passage manqué le ${fDayShort.format(new Date(u.missed.at))}</span></span>` : ""}'''),
(r'''<span class="tag miss">${icon("s-TIMEOUT")}${fDay.format(new Date(u.missed.at))} à ${hmC(u.missed.at)}</span> <span class="code">${esc(u.missed.code)}</span>''',
 r'''<span class="tag miss" title="Code ${esc(u.missed.code)}">${icon("s-TIMEOUT")}${fDay.format(new Date(u.missed.at))} à ${hmC(u.missed.at)}</span></dd><dd class="muted" style="font-weight:500">${esc(missedWords(u.missed))}.'''),
(r'''.grid-covers { display: grid;''', r'''.missed { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 14px; align-items: center; padding: 14px 16px; margin: 0 0 16px; border-radius: var(--r-l); background: var(--timeout-soft); color: var(--text); text-decoration: none; max-width: 900px; box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--timeout) 35%, transparent); }
.missed:hover { box-shadow: inset 0 0 0 1.5px var(--timeout); }
.missed .ico { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; background: var(--surface); color: var(--timeout); }
.missed .ico svg { width: 22px; height: 22px; stroke-width: 2.1; }
.missed b { display: block; font-size: 15px; }
.missed span span { display: block; color: var(--muted); font-size: 13.5px; margin-top: 2px; }
.grid-covers { display: grid;'''),
# À venir (accueil) : le passage manqué en premier dans la ligne, avec un libellé en mots
(r'''              ${u.missed ? `<span class="tag miss">${icon("s-TIMEOUT")}passage manqué le ${fDayShort.format(new Date(u.missed.at))}</span>` : ""}</span></span>''',
 r'''              ${u.missed ? `<span class="tag miss" title="${esc(missedWords(u.missed))}">${icon("s-TIMEOUT")}dernier passage manqué (${fDayShort.format(new Date(u.missed.at))})</span>` : ""}</span></span>'''),
(r'''<title>AgenticOS · Immersif</title>''', r'''<title>AgenticOS · Immersif v2</title>'''),
]

for a, b in PAIRS:
    n = s.count(a)
    if n != 1:
        print("ECHEC", n, a[:100]); sys.exit(1)
    s = s.replace(a, b)
p.write_text(s, encoding="utf-8")
out = here.parent / "v2.html"
shutil.copyfile(p, out)
subprocess.run([sys.executable, "-I", str(here / "inject.py"), str(out)], check=True)
print("patch v2 ok", len(PAIRS))
