# v2, passe B : Actions en panneau de commandes + carte des passages ; Historique en relevé d'instruments.
import pathlib
p = pathlib.Path(__file__).parent / "v2.template.html"
s = p.read_text(encoding="utf-8")

def sub1(a, b):
    global s
    n = s.count(a)
    if n != 1:
        raise SystemExit(f"MISS {n}: {a[:90]!r}")
    s = s.replace(a, b)

def func(name, new):
    global s
    i = s.index(f"\nfunction {name}(") + 1
    j = s.index("\n}\n", i) + 3
    s = s[:i] + new.strip("\n") + "\n" + s[j:]

# ---------------------------------------------------------------- Actions : baies de commandes
func("renderActions", r'''
const RUNNER = { claude: "Claude", script: "Script", "cloud-trigger": "Cloud" };
function renderActions(){
  const provs = [...new Set(D.actions.map(a => a.provider))];
  $("#act-count").textContent = D.actions.length + " actions, " + provs.length + " fournisseurs";
  const pl = planned();
  $("#cat").innerHTML = provs.map(p => {
    const list = D.actions.filter(a => a.provider === p);
    const nPl = list.filter(a => pl.find(x => x.a.id === a.id)).length;
    return `<div class="rack"><div class="rack-h"><h3>${esc(p)}</h3><span>${list.length} action${list.length > 1 ? "s" : ""}${nPl ? " · " + nPl + " planifiée" + (nPl > 1 ? "s" : "") : ""}</span></div><ul class="rack-rows">` +
      list.map(a => {
        const plan = pl.find(x => x.a.id === a.id);
        const last = a.planned && a.planned.lastRun ? a.planned.lastRun.status : a.stateRun ? a.stateRun.status : null;
        const np = a.params.length;
        return `<li><button type="button" class="sw" data-sel="${esc(a.id)}" aria-pressed="${S.sel === a.id}">
          <span class="sw-lamp ${last ? "on s-" + last : ""}" title="${last ? "Dernier résultat : " + ST[last].lib : "À la demande"}">${last ? ic(last) + `<span class="sr">Dernier résultat : ${ST[last].lib}.</span>` : ic("play")}</span>
          <span class="sw-t">${esc(a.label)}</span>
          <span class="sw-plate">${RUNNER[a.runner] || esc(a.runner)}</span>
          <span class="sw-p">${np ? np + " param." : "aucun param."}</span>
          <span class="sw-next">${plan ? `${ic("cal")}<span>${fDay.format(plan.t)} · ${fHM.format(plan.t)}</span>` : `<span class="dem">à la demande</span>`}${a.planned && a.planned.missed ? `<span class="flag" title="Passage manqué">${ic("flag")}<span class="sr">passage manqué</span></span>` : ""}</span>
        </button></li>`;
      }).join("") + `</ul></div>`;
  }).join("");
  renderLaunch();
  renderSched();
}
''')
sub1('''      <div class="zone-h"><h2 id="h-cat"><svg class="ic"><use href="#i-actions"/></svg>Catalogue</h2><span class="meta">par fournisseur</span></div>''',
     '''      <div class="zone-h"><h2 id="h-cat"><svg class="ic"><use href="#i-actions"/></svg>Panneau de commandes</h2><span class="meta">voyant = dernier résultat planifié</span></div>''')

# Lancer : bouton armé quand le pré-vol est vert
sub1('''  box.innerHTML = L.map(l => `<li class=''', '''  const ready = okP === req.length && run < 3;
  const b = $("#lform .btn.pri"); if (b){ b.classList.toggle("armed", ready); b.innerHTML = ic("play") + (ready ? "Lancer · prêt" : "Lancer"); }
  box.innerHTML = L.map(l => `<li class=''')

# ---------------------------------------------------------------- Carte des passages
func("renderSched", r'''
function renderSched(){
  const pl = planned(), sc = D.scheduler;
  const start = Date.parse("2026-11-15T23:00:00Z"), days = 15, end = start + days * 86400e3;
  const X = t => ((t - start) / (end - start) * 100);
  const n = now();
  $("#sched-meta").textContent = "du 16 au 30 novembre";
  let scale = "";
  for (let i = 0; i < days; i++){
    const t = start + i * 86400e3 + 12 * 3600e3, isToday = dayKey(t) === dayKey(n);
    scale += `<span class="${isToday ? "today" : ""}"><b>${new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, day: "numeric" }).format(t)}</b><small>${new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, weekday: "narrow" }).format(t)}</small></span>`;
  }
  const lanes = pl.map(p => {
    const lastT = p.last ? T(p.last.at) : null;
    let marks = "";
    if (lastT && lastT >= start) marks += `<span class="lm s-${p.last.status}" style="left:${X(lastT)}%" title="Dernier résultat : ${ST[p.last.status].lib}, ${fDate.format(lastT)}">${ic(p.last.status)}</span>`;
    if (p.missed) marks += `<span class="lmiss" style="left:${X(T(p.missed.at))}%" title="Passage manqué le ${fDate.format(T(p.missed.at))}, code ${esc(p.missed.code)}">${ic("flag")}</span>`;
    marks += `<span class="lnext" style="left:${X(p.t)}%" title="Prochain passage : ${fDate.format(p.t)}"><i></i><b>${fHM.format(p.t)}</b></span>`;
    return `<li class="lane">
      <div class="lane-l"><b>${esc(p.a.label)}</b>
        <span class="lane-r">${p.cloud ? "cloud, " + esc(p.task) : `<span class="mono">${esc(p.task)}</span>`}</span>
        <span class="lane-r">${p.last ? `dernier ${chip(p.last.status)} ${fDate.format(lastT)}` : "jamais passé"}</span>
        ${p.missed ? `<span class="lane-r flag">${ic("flag")}manqué le ${fDate.format(T(p.missed.at))} · code ${esc(p.missed.code)}</span>` : ""}
        <span class="lane-r nx">prochain <b>${fDay.format(p.t)} ${fHM.format(p.t)}</b> · ${until(p.t)}</span></div>
      <div class="track" aria-hidden="true"><i class="tnow" style="left:${X(n)}%"></i>${marks}</div>
    </li>`;
  }).join("");
  $("#sched").innerHTML = (sc && sc.error ? `<div class="caution">${ic("PARTIEL")}<span>${esc(sc.error)} (relevé à ${fHM.format(T(sc.readAt))}). Dates issues du dernier relevé.</span></div>` : "") +
    `<div class="lanes"><div class="lane-scale" aria-hidden="true"><span></span><div class="days">${scale}</div></div><ol class="lanes-list">${lanes}</ol>
     <p class="lanes-leg"><span>${ic("OK")} dernier résultat</span><span class="flag">${ic("flag")} passage manqué</span><span><i class="lg-next"></i> prochain passage</span><span><i class="lg-now"></i> maintenant</span></p></div>`;
}
''')

css = r'''
/* Panneau de commandes */
.rack{ margin-top: 18px; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.rack:first-child{ margin-top: 0; }
.rack-h{ display:flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 9px 14px; background: var(--info-fill); color: var(--info-on); }
.rack-h h3{ font-size: .9375rem; font-stretch: 82%; font-weight: 780; letter-spacing: .1em; text-transform: uppercase; }
.rack-h span{ font-size: .8125rem; opacity: .85; }
.rack-rows{ list-style: none; margin: 0; padding: 0; }
.rack-rows li + li{ border-top: 1px solid var(--line); }
.sw{ display:grid; grid-template-columns: 30px minmax(0,1fr) 64px 82px 168px; gap: 12px; align-items:center; width: 100%; text-align: left; padding: 8px 14px; border: 0; background: transparent; cursor: pointer; }
.sw:hover{ background: var(--panel-2); }
.sw[aria-pressed="true"]{ background: var(--acc-soft); box-shadow: inset 0 0 0 2px var(--acc); }
.sw-lamp{ width: 28px; height: 28px; border-radius: 7px; display:grid; place-items:center; border: 1px solid var(--lamp-off-line); background: var(--lamp-off); color: var(--lamp-off-ink); }
.sw-lamp.on{ background: var(--c); color: var(--s-on); border-color: transparent; }
.sw-lamp .ic{ width: 16px; height: 16px; stroke-width: 2.1; }
.sw-t{ font-weight: 630; line-height: 1.3; }
.sw-plate{ justify-self: start; font: 760 .6875rem/1 var(--f-ui); font-stretch: 80%; letter-spacing: .1em; text-transform: uppercase; padding: 4px 7px; border-radius: 5px; border: 1px solid var(--line-2); color: var(--ink-2); }
.sw-p{ color: var(--ink-3); font-size: .8125rem; white-space: nowrap; }
.sw-next{ display:flex; align-items:center; gap: 6px; font-weight: 640; font-stretch: 84%; color: var(--ink); white-space: nowrap; }
.sw-next .ic{ width: 15px; height: 15px; color: var(--ink-3); }
.sw-next .dem{ color: var(--ink-3); font-weight: 500; font-stretch: 100%; font-size: .8125rem; }
.btn.pri.armed{ box-shadow: 0 0 0 3px color-mix(in oklch, var(--s-ok) 45%, transparent); }
/* Carte des passages */
.lanes{ --lw: 300px; }
.lane-scale{ display:grid; grid-template-columns: var(--lw) minmax(0,1fr); gap: 16px; margin-bottom: 6px; }
.days{ display:grid; grid-template-columns: repeat(15, 1fr); }
.days span{ display:grid; justify-items:center; color: var(--ink-3); font-size: .75rem; padding: 4px 0; border-radius: 6px; }
.days span b{ font: 680 1rem/1 var(--f-ui); font-stretch: 78%; color: var(--ink-2); }
.days span.today{ background: var(--acc-soft); }
.days span.today b, .days span.today small{ color: var(--acc); }
.lanes-list{ list-style: none; margin: 0; padding: 0; }
.lane{ display:grid; grid-template-columns: var(--lw) minmax(0,1fr); gap: 16px; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); }
.lane-l{ display:grid; gap: 2px; min-width: 0; }
.lane-l b{ font-weight: 650; }
.lane-r{ color: var(--ink-3); font-size: .8125rem; display:flex; align-items:center; gap: 6px; flex-wrap: wrap; }
.lane-r.nx{ color: var(--ink-2); }
.lane-r.nx b{ font-weight: 680; font-stretch: 84%; color: var(--ink); }
.track{ position: relative; height: 44px; border-radius: 8px; background: var(--sunk);
  background-image: repeating-linear-gradient(90deg, transparent 0 calc(100% / 15 - 1px), var(--line) calc(100% / 15 - 1px) calc(100% / 15)); }
.track .tnow{ position:absolute; top: -4px; bottom: -4px; width: 2px; margin-left: -1px; background: var(--acc); border-radius: 1px; }
.track .lm{ position:absolute; top: 50%; transform: translate(-50%, -50%); width: 26px; height: 26px; border-radius: 7px; display:grid; place-items:center; background: var(--c); color: var(--s-on); }
.track .lm .ic{ width: 16px; height: 16px; stroke-width: 2.2; }
.track .lmiss{ position:absolute; top: 50%; transform: translate(-50%, -50%); width: 26px; height: 26px; border-radius: 7px; display:grid; place-items:center; color: var(--s-timeout); border: 2px solid var(--s-timeout); background: var(--panel); }
.track .lmiss .ic{ width: 15px; height: 15px; stroke-width: 2.2; }
.track .lnext{ position:absolute; top: 50%; transform: translate(-50%, -50%); display:grid; justify-items:center; }
.track .lnext i{ width: 18px; height: 18px; border-radius: 50%; border: 3px solid var(--acc); background: var(--panel); }
.track .lnext b{ position:absolute; top: 100%; font: 650 .6875rem/1 var(--f-ui); color: var(--acc); white-space: nowrap; margin-top: 1px; }
.lanes-leg{ display:flex; flex-wrap: wrap; gap: 6px 18px; margin: 12px 0 0; color: var(--ink-3); font-size: .8125rem; }
.lanes-leg span{ display:inline-flex; align-items:center; gap: 6px; }
.lanes-leg .ic{ width: 15px; height: 15px; }
.lg-next{ width: 12px; height: 12px; border-radius: 50%; border: 3px solid var(--acc); display:inline-block; }
.lg-now{ width: 2px; height: 14px; background: var(--acc); display:inline-block; }
'''
sub1("/* ---------- Écran Historique ---------- */", css + "\n/* ---------- Écran Historique ---------- */")

# ---------------------------------------------------------------- Historique : relevé d'instruments
sub1('''    <div class="filters">
      <div class="frow" role="group" aria-label="Statut"><span>Statut</span><span id="f-st" style="display:contents"></span></div>
      <div class="frow" role="group" aria-label="Fournisseur"><span>Fournisseur</span><span id="f-pv" style="display:contents"></span></div>''',
'''    <div class="filters">
      <div class="frow" role="group" aria-label="Statut"><span>Statut</span><span id="f-st" class="flamps"></span></div>
      <div class="frow" role="group" aria-label="Fournisseur"><span>Fournisseur</span><span id="f-pv" class="seg"></span></div>''')
sub1('''<span id="f-pe" style="display:contents"></span><button type="button" class="fchip" id="f-unread" aria-pressed="false" style="margin-left:auto">''',
     '''<span id="f-pe" class="seg"></span><button type="button" class="flamp unr" id="f-unread" aria-pressed="false">''')
sub1('''    <div class="dist" id="dist" aria-hidden="true"></div>
    <div class="distleg" id="distleg"></div>''',
'''    <section class="releve-w" aria-labelledby="h-rel">
      <div class="zone-h"><h2 id="h-rel"><svg class="ic"><use href="#i-hist"/></svg>Relevé</h2><span class="meta" id="rel-meta"></span></div>
      <div class="releve" id="releve"></div>
      <div class="distleg" id="distleg"></div>
    </section>''')

func("renderHist", r'''
function renderHist(){
  const base = RUNS.filter(visible).map(r => r.id === D.live.id ? { ...r, status: S.live.status } : r).concat(S.launched);
  const counts = {}; base.forEach(r => counts[r.status] = (counts[r.status] || 0) + 1);
  $("#f-st").innerHTML = ORDER.filter(s => counts[s]).map(s => `<button type="button" class="flamp s-${s}" data-fst="${s}" aria-pressed="${S.hist.st.has(s)}">${ic(s)}<span>${ST[s].lib}</span><b>${counts[s]}</b></button>`).join("");
  const provs = ["tous", ...new Set(base.map(r => r.provider))];
  $("#f-pv").innerHTML = provs.map(p => `<button type="button" data-fpv="${esc(p)}" aria-pressed="${S.hist.pv === p}">${p === "tous" ? "Tous" : esc(p)}</button>`).join("");
  $("#f-pe").innerHTML = [["jour", "24 h"], ["7j", "7 jours"], ["30j", "30 jours"], ["tout", "Tout"]].map(([k, l]) => `<button type="button" data-fpe="${k}" aria-pressed="${S.hist.pe === k}">${l}</button>`).join("");
  $("#f-unread").setAttribute("aria-pressed", S.hist.unread);
  const list = histRuns(), match = new Set(list.map(r => r.id));
  const dc = {}; list.forEach(r => dc[r.status] = (dc[r.status] || 0) + 1);
  // relevé : une colonne par jour d'activité, une case par run, du plus ancien (bas) au plus récent (haut)
  const byDay = {};
  base.slice().sort((a, b) => T(a.createdAt) - T(b.createdAt)).forEach(r => { (byDay[dayKey(T(r.createdAt))] ||= []).push(r); });
  const keys = Object.keys(byDay).sort();
  let prevMon = "";
  $("#releve").innerHTML = keys.map(k => {
    const t = T(byDay[k][0].createdAt), mon = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, month: "short" }).format(t);
    const showMon = mon !== prevMon; prevMon = mon;
    const hit = byDay[k].filter(r => match.has(r.id)).length;
    return `<div class="rcol ${k === dayKey(now()) ? "today" : ""} ${hit ? "" : "none"}">
      <span class="rn">${hit || ""}</span>
      <div class="rtiles">${byDay[k].map(r => `<button type="button" tabindex="-1" class="rtile s-${r.status} ${match.has(r.id) ? "" : "dim"}" data-tile="${esc(r.id)}" title="${esc(ST[r.status].lib + " · " + r.label + " · " + fDate.format(T(r.createdAt)))}">${ic(r.status)}</button>`).join("")}</div>
      <span class="rday">${new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, day: "numeric" }).format(t)}</span><span class="rmon">${showMon ? mon : ""}</span></div>`;
  }).join("");
  $("#releve").setAttribute("role", "img");
  $("#releve").setAttribute("aria-label", `Relevé : ${list.length} runs retenus par les filtres, sur ${keys.length} jours d'activité`);
  $("#rel-meta").textContent = keys.length + " jours d'activité · les cases éteintes sont hors filtre";
  $("#distleg").innerHTML = ORDER.filter(s => dc[s]).map(s => `<span class="s-${s}">${ic(s)}${ST[s].lib} ${dc[s]}</span>`).join("");
  $("#hist-count").textContent = list.length + " run" + (list.length > 1 ? "s" : "") + " sur " + base.length;
  if (!list.length){
    $("#hlist").innerHTML = `<div class="empty" style="margin-top:10px">${ic("search")}<div><b>Aucun run ne correspond.</b>Tous les voyants du relevé sont éteints. Élargissez la période ou retirez un filtre. <button type="button" class="more" data-clear>Effacer les filtres</button></div></div>`;
    return;
  }
  let h = `<div class="hhead" aria-hidden="true"><span>Statut</span><span>Action et cause</span><span>Fournisseur</span><span>Heure</span><span>Durée</span><span>Coût</span><span>Lu</span></div>`, day = "";
  for (const r of list){
    const dk = dayKey(T(r.createdAt));
    if (dk !== day){ day = dk; const n = list.filter(x => dayKey(T(x.createdAt)) === dk).length; h += `<div class="hday"><span>${fDayL.format(T(r.createdAt))}</span><span>${n} run${n > 1 ? "s" : ""}</span></div>`; }
    const open = S.hist.open === r.id;
    h += `<button type="button" class="hrow s-${r.status}" data-hopen="${esc(r.id)}" aria-expanded="${open}">
      <span class="chipcell">${chip(r.status)}</span>
      <span style="min-width:0"><span class="t">${esc(r.label)}</span>${r.cause ? `<span class="c">${esc(r.cause)}</span>` : ""}</span>
      <span class="p">${esc(r.provider)}</span>
      <span class="h">${fHM.format(T(r.createdAt))}</span>
      <span class="d">${r.status === "EN_COURS" ? "en cours" : dur(r.durationMs)}</span>
      <span class="k">${cost(r.costUsd)}</span>
      <span class="unread ${r.read ? "no" : ""}" title="${r.read ? "Lu" : "Non lu"}"><span class="sr">${r.read ? "Lu" : "Non lu"}</span></span>
    </button>`;
    if (open) h += `<div class="hexp">${r.cause ? `<span><b>Cause :</b> ${esc(r.cause)}</span>` : ""}<span>Durée ${dur(r.durationMs)} · coût ${cost(r.costUsd)} · ${esc(r.provider)}${r.legacy ? " · journal hérité d'AgentPO" : ""}</span><span class="mono">${esc(r.id)}</span>
      <span class="btns">${r.id === D.done.id ? `<a class="btn" href="#run" data-runtab="done">${ic("mail")}Lire le CR</a>` : r.id === D.live.id ? `<a class="btn" href="#run" data-runtab="live">${ic("live")}Suivre</a>` : ""}<button class="btn" type="button" data-relaunch="${esc(r.actionId)}">${ic("replay")}Rejouer</button></span></div>`;
  }
  $("#hlist").innerHTML = h;
}
''')
sub1('''  if (t.dataset.hopen){''', '''  if (t.dataset.tile){ S.hist.open = t.dataset.tile; renderHist(); const r = document.querySelector(`[data-hopen="${CSS.escape(t.dataset.tile)}"]`); if (r){ r.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" }); r.focus({ preventScroll: true }); } return; }
  if (t.dataset.hopen){''')

css2 = r'''
/* Relevé d'instruments */
.flamps{ display:flex; flex-wrap: wrap; gap: 6px; }
.flamp{ display:inline-flex; align-items:center; gap: 7px; min-height: 40px; padding: 4px 12px 4px 9px; border-radius: 9px; cursor: pointer;
  background: var(--lamp-off); border: 1px solid var(--lamp-off-line); color: var(--ink-2); font: 720 .8125rem/1 var(--f-ui); font-stretch: 80%; letter-spacing: .07em; text-transform: uppercase; }
.flamp .ic{ width: 16px; height: 16px; stroke-width: 2.1; color: var(--c, var(--acc)); }
.flamp b{ font: 680 1.25rem/1 var(--f-ui); font-stretch: 74%; letter-spacing: 0; color: var(--ink); margin-left: 2px; }
.flamp:hover{ border-color: var(--line-2); }
.flamp[aria-pressed="true"]{ background: var(--c, var(--acc)); border-color: transparent; color: var(--s-on); }
.flamp[aria-pressed="true"] .ic, .flamp[aria-pressed="true"] b{ color: var(--s-on); }
.flamp.unr{ margin-left: auto; --c: var(--acc); --s-on: var(--acc-ink); }
.flamp.unr .unread{ background: var(--acc); }
.flamp.unr[aria-pressed="true"] .unread{ background: var(--acc-ink); }
.filters .seg button{ font-size: .875rem; }
.releve-w{ margin: 8px 0 6px; padding: 14px 16px 10px; border-radius: 11px; background: var(--sunk); }
.releve-w .zone-h{ margin-bottom: 8px; }
.releve{ display:flex; gap: 4px; align-items: flex-end; min-height: 120px; }
.rcol{ flex: 1 1 0; min-width: 0; display:grid; justify-items:center; gap: 3px; }
.rn{ font: 680 .875rem/1 var(--f-ui); font-stretch: 78%; color: var(--ink-2); min-height: 1em; }
.rtiles{ display:flex; flex-wrap: wrap-reverse; justify-content: center; gap: 2px; width: 40px; }
.rtile{ width: 19px; height: 19px; border-radius: 4px; padding: 0; border: 0; display:grid; place-items:center; background: var(--c); color: var(--s-on); cursor: pointer; }
.rtile .ic{ width: 13px; height: 13px; stroke-width: 2.4; }
.rtile.dim{ background: var(--lamp-off); color: var(--lamp-off-ink); box-shadow: inset 0 0 0 1px var(--lamp-off-line); }
.rday{ font: 680 .8125rem/1 var(--f-ui); font-stretch: 80%; color: var(--ink-2); border-top: 1px solid var(--line-2); padding-top: 4px; width: 100%; text-align: center; }
.rmon{ font-size: .6875rem; color: var(--ink-3); min-height: 1em; }
.rcol.today .rday{ color: var(--acc); border-top: 2px solid var(--acc); }
.hhead{ display:grid; grid-template-columns: 128px minmax(0,1fr) 120px 64px 100px 70px 16px; gap: 12px; padding: 14px 8px 8px; font: 750 .75rem/1 var(--f-ui); font-stretch: 80%; letter-spacing: .09em; text-transform: uppercase; color: var(--ink-3); border-bottom: 1px solid var(--line-2); }
.hhead span:nth-child(5), .hhead span:nth-child(6){ text-align: right; }
.hday{ display:flex; justify-content: space-between; }
.hrow .h, .hrow .d, .hrow .k{ font: 640 .9375rem/1 var(--f-ui); font-stretch: 80%; color: var(--ink); }
'''
sub1("/* ---------- Palette Ctrl+K ---------- */", css2 + "\n/* ---------- Palette Ctrl+K ---------- */")

# largeurs : actions et historique
sub1('''  .hrow{ grid-template-columns: 118px minmax(0,1fr) 92px 60px 16px; }''',
'''  .hrow{ grid-template-columns: 118px minmax(0,1fr) 92px 60px 16px; }
  .hhead{ display:none; }
  .lanes{ --lw: 230px; }''')
sub1('''  .hrow{ grid-template-columns: auto minmax(0,1fr) auto 16px; gap: 10px; }''',
'''  .hrow{ grid-template-columns: auto minmax(0,1fr) auto 16px; gap: 10px; }
  .sw{ grid-template-columns: 30px minmax(0,1fr) auto; row-gap: 4px; padding: 9px 12px; }
  .sw-plate, .sw-p{ display:none; }
  .sw-next{ grid-column: 2 / -1; font-size: .875rem; }
  .lane, .lane-scale{ grid-template-columns: minmax(0,1fr); gap: 8px; }
  .lane-scale > span:first-child{ display:none; }
  .days span small{ display:none; }
  .releve{ gap: 2px; }
  .releve-w{ padding: 12px 10px 8px; }
  .rtiles{ width: 100%; gap: 1px; }
  .rtile{ width: calc(50% - 1px); height: auto; aspect-ratio: 1; border-radius: 3px; }
  .rtile .ic{ width: 72%; height: 72%; stroke-width: 2.6; }
  .rday{ font-size: .6875rem; }
  .flamp.unr{ margin-left: 0; }''')

p.write_text(s, encoding="utf-8")
print("passe B ok")
