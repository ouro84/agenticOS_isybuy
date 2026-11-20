/* ---------- Outils communs aux écrans ---------- */
function prettyTool(n){
  const m = n.match(/^mcp__(.+?)__(.+)$/);
  if (m) {
    const srv = m[1].replace(/^claude_ai_/, "").replace(/_/g, " ").replace(/ MCP$/, "");
    return {short: m[2], src: srv};
  }
  return {short: n, src: null};
}
function argFull(step){
  try {
    const raw = step.resume;
    const keys = ["issueIdOrKey", "jql", "pattern", "description", "command", "file_path", "query"];
    for (const k of keys) {
      const re = new RegExp('"' + k + '":"((?:[^"\\\\]|\\\\.)*)');
      const mm = raw.match(re);
      if (mm) return mm[1].replace(/\\\\/g, "\\").replace(/\\"/g, '"').replace(/\\n/g, " ").replace(/\s+/g, " ").trim();
    }
    return raw;
  } catch { return step.resume; }
}
// Argument court : chemins réduits à leurs deux derniers segments, noms d'outils MCP réduits à leur nom
function argOf(step){
  return argFull(step)
    .replace(/mcp__[A-Za-z0-9_]+?__([A-Za-z]\w*)/g, "$1")
    .replace(/[A-Za-z]:[\\/](?:[^"'{},\\/\n]+[\\/]+)*[^\s"'{},\\/]*/g, p => {
      const seg = p.split(/[\\/]+/).filter(Boolean);
      return seg.length > 3 ? "…/" + seg.slice(-2).join("/") : p;
    });
}
function trail(){ return ""; }
function liveElapsed(){ return (S.live === "EN_COURS" ? now() : S.liveEnd) - T(LIVE.startedAt); }
function family(nom){
  if (/^mcp__.*Atlassian/i.test(nom)) return {k: "jira", l: "Lecture Jira", i: "i-ticket"};
  if (nom === "ToolSearch") return {k: "equip", l: "Équipement", i: "i-gear"};
  if (nom === "Bash" || nom === "PowerShell") return {k: "cmd", l: "Commande", i: "i-cmd"};
  if (nom === "Read") return {k: "read", l: "Lecture", i: "i-file"};
  if (nom === "Glob" || nom === "Grep") return {k: "explo", l: "Exploration", i: "i-search"};
  if (nom === "Write" || nom === "Edit") return {k: "write", l: "Écriture", i: "i-pen"};
  if (nom === "Agent" || nom === "Task") return {k: "agent", l: "Sous-agent", i: "i-users"};
  return {k: "other", l: "Outil", i: "i-tool"};
}
const slot = (icon, extra = "") => `<span class="slot" aria-hidden="true" ${extra}>${ic(icon)}</span>`;
function ago(t){
  const s = Math.max(0, Math.round((now() - t) / 1000));
  if (s < 60) return "il y a " + s + " s";
  return "il y a " + Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0");
}
// Minuit à Paris (UTC+1 en novembre) pour un instant donné
const parisMid = t => Date.parse(dayKey(t) + "T00:00:00Z") - 36e5;
const pct = (t, a, b) => Math.max(0, Math.min(100, (t - a) / (b - a) * 100));
const OUBLI_J = 3; // persona.json, reglages.oubli_jours

/* ---------- Accueil : annonciateur ---------- */
function urgentInbox(){ return INBOX.filter(r => !S.read.has(r.id) && now() - r.t > OUBLI_J * 864e5).sort((a, b) => a.t - b.t); }
function renderAnnun(){
  const unread = INBOX.filter(r => !S.read.has(r.id)).length;
  const urg = urgentInbox().length;
  const f = recentFails();
  const p = planned()[0];
  const live = S.live === "EN_COURS";
  const tile = (o) => `<a class="ann${o.lit ? " lit" : ""}" href="${o.href}" style="--c:${o.c}" role="listitem" aria-label="${esc(o.aria)}">
      <span class="ann-k">${ic(o.i)}${o.k}</span>
      <span class="ann-v">${o.v}</span>
      <span class="ann-s">${o.s}</span></a>`;
  $("#annun").innerHTML = [
    tile({k: "En mission", i: "s-EN_COURS", v: `${live ? 1 : 0}<small>/3</small>`, s: live ? esc(LIVE.label) : "aucun agent au travail", lit: live, c: "var(--s-encours)", href: "#run", aria: `${live ? 1 : 0} agent sur 3 en mission`}),
    tile({k: "À relire", i: "i-chat", v: unread, s: urg ? `${urg} en attente depuis plus de ${OUBLI_J} j` : "aucun en retard", lit: urg > 0, c: "var(--brand)", href: "#accueil", aria: `${unread} CR à relire, ${urg} en retard`}),
    tile({k: "À valider", i: "s-A_VALIDER", v: 0, s: "aucune proposition", lit: false, c: "var(--s-valider)", href: "#accueil", aria: "aucune proposition à valider"}),
    tile({k: "Pannes 24 h", i: "s-PANNE", v: f.length, s: f.length ? esc(f[0].label) : "secteur calme", lit: f.length > 0, c: "var(--s-panne)", href: "#accueil", aria: `${f.length} pannes depuis 24 h`}),
    tile({k: "Prochain passage", i: "i-cal", v: p ? hm(p.t) : "—", s: p ? esc(p.a.label) + ` · <span data-rel="${p.t}">${rel(p.t)}</span>` : "", lit: false, c: "var(--brand)", href: "#actions", aria: p ? `prochain passage ${hm(p.t)}, ${p.a.label}` : "aucun passage"}),
  ].join("");
}

/* ---------- Accueil : en mission (iZy, run en cours, bande Aujourd'hui) ---------- */
function renderMission(){
  const z = $("#zMission");
  if (S.live !== "EN_COURS") {
    z.innerHTML = `<div class="empty">${ic("i-shield")}<p><strong>Aucun agent en mission.</strong> Le dernier run, « ${esc(LIVE.label)} », est ${S.live === "ARRETE" ? "arrêté" : "terminé"} après ${dur(liveElapsed())}.</p></div>
    <div class="quest-actions"><a class="btn primary" href="#actions">${ic("i-bolt")}Lancer une mission</a><a class="btn" href="#run">Voir le run</a></div>`;
    renderToday(); return;
  }
  const el = liveElapsed();
  z.innerHTML = `<div class="quest-title">${badge("EN_COURS")}<span class="chip">${esc(LIVE.params.cle)}</span></div>
    <h3 class="m-title">${esc(LIVE.label)}</h3>
    <p class="quest-meta">${esc(LIVE.provider)} · lancé à ${hm(T(LIVE.startedAt))} · rejoue un run ${ST[LIVE.replayOfRef.status].toLowerCase()} du ${day(T(LIVE.replayOfRef.createdAt))}</p>
    <div class="m-clock"><span class="timer" data-live-clock>${clock(el)}</span><span class="m-unit">écoulées<br><b data-live-steps>${S.shownSteps}</b> étapes</span></div>
    ${gaugeHTML(el)}
    <div class="lastact compact" data-lastact>${lastActHTML(true)}</div>
    <div class="quest-actions"><a class="btn primary" href="#run">${ic("i-run")}Suivre le run</a><button class="btn danger" type="button" data-stop>${ic("i-stop")}<span>Arrêter</span></button></div>`;
  renderToday();
}
function gaugeHTML(el){
  const segs = Math.round(LIVE.timeoutMs / 6e4), on = Math.floor(el / 6e4), running = S.live === "EN_COURS";
  return `<div class="gauge"><div class="gauge-bar" ${running ? "data-gauge" : ""} aria-hidden="true">${Array.from({length: segs}, (_, i) => `<i class="${i < on ? "on" : i === on && running ? "now" : ""}"></i>`).join("")}</div>
    <div class="gauge-legend"><span data-live-min>${gaugeTxt(el)}</span><span>une case par minute</span></div></div>`;
}
const gaugeTxt = el => `${Math.floor(el / 6e4)} min écoulées sur ${Math.round(LIVE.timeoutMs / 6e4)} · délai à ${hm(T(LIVE.startedAt) + LIVE.timeoutMs)}`;
function tickMission(){
  if (S.live !== "EN_COURS") return;
  const el = liveElapsed();
  for (const c of $$("[data-live-clock]")) c.textContent = clock(el);
  const on = Math.floor(el / 6e4);
  for (const g of $$("[data-gauge]")) [...g.children].forEach((i, k) => { i.className = k < on ? "on" : k === on ? "now" : ""; });
  for (const m of $$("[data-live-min]")) m.textContent = gaugeTxt(el);
}
// Bande « Aujourd'hui » : un repère par run du jour sur un axe 09:00 → maintenant
function renderToday(){
  const z = $("#zToday"); if (!z) return;
  const start = parisMid(now()) + 9 * 36e5;
  const end = Math.max(start + 3 * 36e5, Math.ceil((now() + 20 * 6e4) / 18e5) * 18e5);
  const runs = RUNS.filter(r => r.t >= start - 36e5 && dayKey(r.t) === dayKey(now())).sort((a, b) => a.t - b.t);
  let lastX = -99, row = 0;
  const marks = runs.map(r => {
    const live = r.status === "EN_COURS";
    const st = live ? S.live : r.status;
    const e = live ? (S.live === "EN_COURS" ? now() : S.liveEnd) : (r.endedAt ? T(r.endedAt) : r.t + (r.durationMs || 0));
    const x = pct(r.t, start, end), w = Math.max(.5, pct(e, start, end) - x);
    row = x - lastX < 4.5 ? (row + 1) % 2 : 0; lastX = x;
    return `<li class="tm" style="--x:${x}%;--w:${w}%;--c:${stColor(st)};--bg:var(--s-${stKey(st)}-bg)" data-row="${row}">
      <span class="tm-pin">${ic("s-" + st)}</span><span class="tm-bar"></span>
      <span class="sr-only">${esc(r.label)}, ${ST[st]}, ${hm(r.t)}</span></li>`;
  }).join("");
  const ticks = [];
  for (let t = start; t <= end; t += 18e5) ticks.push(`<span class="tk" style="--x:${pct(t, start, end)}%">${hm(t)}</span>`);
  z.innerHTML = `<div class="today-h"><h3>Aujourd'hui</h3><span class="muted">${runs.length} runs depuis 09:00</span></div>
    <div class="tl" role="img" aria-label="Frise des runs du jour"><ul class="tl-marks">${marks}</ul>
      <span class="tl-now" style="--x:${pct(now(), start, end)}%"><b>${hm(now())}</b></span>
      <div class="tl-axis">${ticks.join("")}</div></div>`;
}
const stKey = s => ({OK: "ok", PARTIEL: "partiel", PANNE: "panne", ECHEC: "echec", A_VALIDER: "valider", EN_COURS: "encours", TIMEOUT: "timeout", ARRETE: "arrete", INCONNU: "inconnu"}[s]);

/* ---------- Accueil : à relire, seuil d'urgence à 3 jours ---------- */
const GROUP_ORDER = [["a_valider", "Propositions à valider"], ["echecs", "Pannes et arrêts"], ["partiels", "Partiels"], ["ok", "OK"]];
function inboxSorted(){
  const rank = {a_valider: 0, echecs: 1, partiels: 2, ok: 3};
  return [...INBOX].sort((a, b) => (rank[a.group] - rank[b.group]) || (a.t - b.t));
}
S.expand = {};
function renderInbox(){
  const z = $("#zInbox");
  const unread = inboxSorted().filter(r => !S.read.has(r.id));
  const n = unread.length, urg = urgentInbox();
  const groups = GROUP_ORDER.filter(([g]) => g !== "a_valider").map(([g, l]) => [g, l, unread.filter(r => r.group === g)]);
  const rowHTML = r => {
    const late = now() - r.t > OUBLI_J * 864e5;
    return `<li class="row${late ? " late" : ""}" title="${esc(r.cause || r.provider)}">${badge(r.status)}<span class="lbl"><b>${esc(r.label)}</b>${r.cause ? `<span class="sr-only">${esc(r.cause)}</span>` : ""}</span>
      <span class="age">${late ? `<span class="jlate">${ic("s-TIMEOUT")}J+${Math.floor((now() - r.t) / 864e5)}</span>` : rel(r.t)}</span>
      <button class="btn sm ghost rd-btn" type="button" data-read="${esc(r.id)}" aria-label="Marquer lu : ${esc(r.label)}">${ic("i-check")}<span>Lu</span></button></li>`;
  };
  z.classList.toggle("urgent", urg.length > 0);
  z.innerHTML = `<header class="zh"><h2 id="h-inb">À relire</h2><span class="count-wrap"><span class="count">${n}</span><span class="unit">CR non lus</span></span></header>
  <div class="loot" aria-hidden="true">${inboxSorted().map(r => `<i style="--c:${stColor(r.status)}" class="${S.read.has(r.id) ? "read" : ""}"></i>`).join("")}</div>
  <p class="urg-line">${urg.length ? `${ic("s-TIMEOUT")}<span><b>${urg.length} en attente depuis plus de ${OUBLI_J} jours</b>, marqués J+ ; le reste suit sans alerte.</span>` : `${ic("i-check")}<span>Aucun CR en attente depuis plus de ${OUBLI_J} jours.</span>`}</p>
  <div class="props">${ic("s-A_VALIDER", 'style="color:var(--s-valider)"')}<span>Propositions à valider</span><b>0</b></div>
  ${n ? groups.filter(g => g[2].length).map(([g, l, list]) => {
    const open = S.expand[g], show = open ? list : list.slice(0, g === "echecs" ? 4 : 2);
    return `<div class="grp"><div class="group-h"><span>${l}</span><b>${list.length}</b></div><ul class="rows">${show.map(rowHTML).join("")}</ul>
      ${list.length > show.length ? `<button class="more-btn" type="button" data-expand="${g}">${ic("i-cont")}${list.length - show.length} de plus</button>` : ""}</div>`;
  }).join("") : `<div class="calm">${ic("i-check")}<span>Tous les CR sont lus.</span></div>`}
  ${n ? `<div class="inbox-foot"><span class="faint">Tri par urgence, les plus anciens d'abord</span><button class="btn sm" type="button" data-readall>${ic("i-check")}Tout marquer lu</button></div>` : ""}`;
}

/* ---------- Accueil : pannes ---------- */
const FAIL_ST = new Set(["PANNE", "ECHEC", "TIMEOUT"]);
function recentFails(){
  const base = RUNS.filter(r => FAIL_ST.has(r.status) && now() - r.t < 24 * 36e5);
  return [...S.extraFails, ...base];
}
function renderPannes(){
  const z = $("#zPannes");
  const f = recentFails();
  const week = RUNS.filter(r => FAIL_ST.has(r.status) && now() - r.t < 7 * 864e5).length - RUNS.filter(r => FAIL_ST.has(r.status) && now() - r.t < 24 * 36e5).length;
  z.classList.toggle("has", f.length > 0);
  z.classList.toggle("ok", f.length === 0);
  const items = f.map(r => {
    const fix = RUNS.find(x => x.replayOf === r.id);
    return `<div class="fail${r.fresh ? " fresh" : ""}">
      <div class="top-line">${badge(r.status)}<b>${esc(r.label)}</b>${r.sim ? `<span class="tag">simulée</span>` : ""}</div>
      <p class="cause" title="${esc(r.cause || "")}">${esc(r.cause || "Cause non renseignée")}</p>
      <div class="meta"><span>${r.sim ? "à l'instant" : when(r.t)}</span>${fix ? `<span class="fix">${ic("i-replay")}rejoué : ${ST[fix.status]} à ${hm(fix.t)}</span>` : ""}</div>
    </div>`;
  }).join("");
  z.innerHTML = `<header class="zh"><h2 id="h-pan">${f.length ? ic("s-PANNE") : ""}${f.length ? "Alerte pannes" : "Pannes"}</h2><span class="count-wrap"><span class="count">${f.length}</span><span class="unit">depuis 24 h</span></span></header>${f.length ? `<div class="hazard" aria-hidden="true"></div>` : ""}
  ${f.length ? items : `<div class="calm big">${ic("i-shield")}<span>Secteur calme</span><small>Aucune panne, aucun échec, aucun timeout depuis 24 h.</small></div>`}
  <div class="inbox-foot"><a class="btn sm" href="#historique" data-hist-fails>${week > 0 ? `${week} autres sur 7 jours` : "Pannes plus anciennes"}</a></div>`;
  for (const r of S.extraFails) r.fresh = false;
}

/* ---------- Accueil : prochains passages, en route ---------- */
const DOW = {lun: 1, mar: 2, mer: 3, jeu: 4, ven: 5, sam: 6, dim: 0};
function nextFromSchedule(sched){
  const m = sched.match(/^([a-z ,]+)\s(\d+)h(\d+)/);
  if (!m) return null;
  const days = m[1].split(",").map(s => DOW[s.trim()]);
  for (let i = 0; i < 8; i++) {
    const key = dayKey(now() + i * 864e5);
    const wd = new Date(key + "T12:00:00Z").getUTCDay();
    if (!days.includes(wd)) continue;
    const t = Date.parse(key + "T" + String(+m[2] - 1).padStart(2, "0") + ":" + m[3] + ":00Z"); // Paris = UTC+1 en novembre
    if (t > now()) return t;
  }
  return null;
}
function planned(){
  const out = [];
  for (const a of ACTIONS) {
    if (a.planned) out.push({a, t: T(a.planned.nextRunAt), last: a.planned.lastRun, missed: a.planned.missed});
    else if (a.schedule) out.push({a, t: nextFromSchedule(a.schedule), last: a.stateRun ? {status: a.stateRun.status, at: a.stateRun.createdAt, viaState: true} : null, missed: null, cloud: true});
  }
  return out.filter(x => x.t).sort((x, y) => x.t - y.t);
}
function renderNext(){
  const z = $("#zNext");
  const p = planned();
  const sch = DATA.scheduler;
  z.innerHTML = `<header class="zh"><h2 id="h-nxt">À venir</h2><span class="count-wrap"><span class="unit">${p.length} passages</span></span></header>
  ${sch && sch.error ? `<p class="sched-note">${ic("s-TIMEOUT")}<span>Planificateur illisible à ${hm(T(sch.readAt))} : dates du dernier relevé.</span></p>` : ""}
  <ol class="route">${p.map((x, i) => {
    const today = dayKey(x.t) === dayKey(now());
    return `<li class="${i === 0 ? "soon" : ""}"><span class="wp" aria-hidden="true"></span>
      <div class="r-when"><b>${hm(x.t)}</b><span>${today ? "aujourd'hui" : esc(day(x.t))} · <span data-rel="${x.t}">${rel(x.t)}</span></span></div>
      <div class="r-what">${esc(x.a.label)}</div>
      <div class="r-last">${x.last ? `dernier ${badge(x.last.status)}` : "jamais passé"}${x.missed ? `<span class="missed">${ic("s-TIMEOUT", 'style="width:14px;height:14px"')}manqué ${esc(day(T(x.missed.at)))}</span>` : ""}</div></li>`;
  }).join("")}</ol>`;
}

/* ---------- Run en direct : barre de mission, instruments, enregistreur ---------- */
function lastActHTML(compact){
  const s = STEPS[S.shownSteps - 1];
  if (!s) return "";
  const running = S.live === "EN_COURS";
  const k = running ? "Dernière action" : "Dernière action avant l'arrêt";
  const age = `<span class="la-age" data-ago="${T(s.a)}">${ago(T(s.a))}</span>`;
  if (s.t === "texte") return `${slot("i-chat")}<div class="la-body"><span class="la-k">${k} · rapport d'agent</span><span class="la-say">« ${esc(s.texte)} »</span></div>${age}`;
  const pt = prettyTool(s.nom), f = family(s.nom);
  return `${slot(f.i)}<div class="la-body"><span class="la-k">${k} · ${f.l}</span><span class="la-tool">${esc(pt.short)}${pt.src && !compact ? ` <em>· ${esc(pt.src)}</em>` : ""}</span><span class="la-arg" title="${esc(argFull(s))}">${esc(argOf(s))}</span></div>${age}`;
}
function liveCounts(){
  const shown = STEPS.slice(0, S.shownSteps);
  return {steps: shown.length, tools: shown.filter(s => s.t === "outil").length, says: shown.filter(s => s.t === "texte").length};
}
function familiesHTML(){
  const fam = {};
  for (const s of STEPS.slice(0, S.shownSteps)) if (s.t === "outil") { const f = family(s.nom); fam[f.l] = fam[f.l] || {n: 0, f}; fam[f.l].n++; }
  const fa = Object.values(fam).sort((a, b) => b.n - a.n), max = fa.length ? fa[0].n : 1;
  return `<div class="items">${fa.map(v => `<span class="item" title="${esc(v.f.l)}">${slot(v.f.i)}<span class="nm">${esc(v.f.l)}</span><span class="qty">×${v.n}</span></span>`).join("")}</div>`;
}
function instrumentsHTML(){
  const c = liveCounts();
  const last = STEPS[S.shownSteps - 1];
  const since = last ? (S.live === "EN_COURS" ? now() : S.liveEnd) - T(last.a) : 0;
  const sinceOn = Math.min(10, Math.floor(since / 3e4) + 1);
  const stale = since > 5 * 6e4;
  return `<section class="panel instr" aria-labelledby="in-steps"><h3 id="in-steps" class="in-k">${ic("i-list")}Étapes</h3>
      <p class="in-v"><b>${c.steps}</b><span>dont ${c.says} rapport${c.says > 1 ? "s" : ""} d'agent</span></p>
      <span class="segs" aria-hidden="true">${Array.from({length: 24}, (_, i) => `<i class="${i < c.steps ? "on" : ""}"></i>`).join("")}</span></section>
    <section class="panel instr${stale ? " stale" : ""}" aria-labelledby="in-sign"><h3 id="in-sign" class="in-k">${ic("i-clock")}Dernier signe</h3>
      <p class="in-v"><b data-since>${clock(since)}</b><span>${stale ? "aucun signe depuis plus de 5 min" : "depuis la dernière étape"}</span></p>
      <span class="segs sign" aria-hidden="true">${Array.from({length: 10}, (_, i) => `<i class="${i < sinceOn ? "on" : ""}"></i>`).join("")}</span>
      <span class="in-s">une case par 30 s, échelle 5 min</span></section>
    <section class="panel instr" aria-labelledby="in-tools"><h3 id="in-tools" class="in-k">${ic("i-tool")}Outils appelés <b class="in-n">${c.tools}</b></h3>${familiesHTML()}</section>
    <section class="panel instr off" aria-labelledby="in-cost"><h3 id="in-cost" class="in-k">${ic("i-coin")}Coût</h3>
      <p class="in-v"><b>—</b><span>connu à la fin du run</span></p></section>`;
}
// Enregistreur : axe horaire du run, un trait par appel d'outil, un repère par rapport d'agent
function recorderHTML(){
  const start = T(LIVE.startedAt);
  const shown = STEPS.slice(0, S.shownSteps);
  const endT = S.live === "EN_COURS" ? now() : S.liveEnd;
  const end = Math.max(endT, start + 4 * 6e4) + 20e3;
  const ticks = [];
  for (let t = Math.ceil(start / 6e4) * 6e4; t <= end; t += 6e4) ticks.push(`<span class="tk" style="--x:${pct(t, start, end)}%">${hm(t)}</span>`);
  const marks = shown.map((s, i) => {
    const x = pct(T(s.a), start, end), last = i === shown.length - 1;
    const f = s.t === "texte" ? {i: "i-chat", l: "rapport d'agent"} : family(s.nom);
    return `<li class="rm${s.t === "texte" ? " say" : ""}${last ? " last" : ""}" style="--x:${x}%" title="${esc((s.t === "texte" ? "Rapport" : prettyTool(s.nom).short) + " · " + hm(T(s.a)))}">${s.t === "texte" || last ? `<span class="rm-pin">${ic(f.i)}</span>` : ""}<span class="rm-stem"></span></li>`;
  }).join("");
  return `<div class="tl rec" role="img" aria-label="Enregistreur : ${shown.length} étapes depuis ${hm(start)}">
    <ul class="tl-marks">${marks}</ul>
    <span class="tl-now" style="--x:${pct(endT, start, end)}%"><b>${S.live === "EN_COURS" ? "maintenant" : "arrêt"}</b></span>
    <div class="tl-axis">${ticks.join("")}</div></div>`;
}
function prevStepsHTML(){
  const shown = STEPS.slice(0, S.shownSteps);
  const prev = shown.slice(0, -1).reverse();
  return prev.map(s => {
    if (s.t === "texte") return `<li class="ps say"><span class="t">${hm(T(s.a))}</span>${slot("i-chat")}<span class="ps-txt">« ${esc(s.texte)} »</span></li>`;
    const pt = prettyTool(s.nom), f = family(s.nom);
    return `<li class="ps"><span class="t">${hm(T(s.a))}</span>${slot(f.i)}<span class="ps-tool"><b>${esc(pt.short)}</b><span>${f.l}</span></span><span class="ps-arg" title="${esc(argFull(s))}">${esc(argOf(s))}</span></li>`;
  }).join("") + `<li class="ps start"><span class="t">${hm(T(LIVE.startedAt))}</span>${slot("s-EN_COURS")}<span class="ps-tool"><b>Démarrage</b><span>run ${esc(LIVE.id.slice(-4))}</span></span></li>`;
}
function renderRunLive(){
  const box = $("#runLive");
  const el = liveElapsed();
  const running = S.live === "EN_COURS";
  const r = LIVE.replayOfRef;
  box.innerHTML = `<section class="panel raised mbar${running ? "" : " stopped"}" aria-labelledby="h-runhero">
      <div class="who">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">${badge(S.live, true)}<span class="chip">${esc(LIVE.params.cle)}</span></div>
        <h2 id="h-runhero">${esc(LIVE.label)}</h2>
        <p class="muted">${esc(LIVE.provider)} · lancé ${when(T(LIVE.startedAt))} · rejoue un run ${ST[r.status].toLowerCase()} du ${esc(day(T(r.createdAt)))}</p>
      </div>
      <div class="timer"><span data-live-clock>${clock(el)}</span><small>${running ? "écoulées" : "durée totale"}</small></div>
      <div>${running ? `<button class="btn danger big" type="button" data-stop>${ic("i-stop")}<span>Arrêter</span></button>` : `<a class="btn big" href="#actions">${ic("i-replay")}Relancer</a>`}</div>
      <div class="lastact" id="lastAct" data-lastact>${lastActHTML()}</div>
      ${gaugeHTML(el)}
    </section>
    ${!running ? `<div class="done-banner">${badge(S.live)}<span>Run arrêté à votre demande après ${dur(el)}. Le transcript reste consigné.</span></div>` : ""}
    <div class="instrs" id="instrs">${instrumentsHTML()}</div>
    <div class="jgrid">
      <section class="panel" aria-labelledby="h-rec">
        <header class="zh"><h2 id="h-rec">Enregistreur</h2><span class="count-wrap"><span class="unit">un trait par appel d'outil, depuis ${hm(T(LIVE.startedAt))}</span></span></header>
        <div id="recorder">${recorderHTML()}</div>
        <div class="ps-h"><h3>Étapes précédentes</h3><span data-prevn>${Math.max(0, S.shownSteps - 1)} + démarrage</span></div>
        <ol class="psteps" id="feed" aria-live="polite" aria-relevant="additions">${prevStepsHTML()}</ol>
      </section>
      <aside class="side-col">
        <section class="panel" aria-labelledby="h-fiche"><header class="zh"><h2 id="h-fiche">Fiche</h2></header>
          <dl class="kv">
            <dt>Action</dt><dd class="mono">${esc(LIVE.actionId)}</dd>
            <dt>Fournisseur</dt><dd>${esc(LIVE.provider)}</dd>
            <dt>Paramètre</dt><dd><span class="mono">cle</span> = ${esc(LIVE.params.cle)}</dd>
            <dt>Rejoue</dt><dd>${badge(r.status)}<span style="display:block;margin-top:4px">${esc(r.label)}, ${esc(when(T(r.createdAt)))}</span></dd>
            <dt>Session</dt><dd class="mono">${esc((LIVE.sessionId || "").slice(0, 8))}…</dd>
          </dl></section>
        <section class="panel izy-card" aria-label="iZy">
          <span class="izy-wrap" data-izy="${running ? "travail" : "calme"}" data-follow>${izySvg()}</span>
          <p>${esc(running ? line("run_lance", 7, {action: LIVE.label}) : line("run_arrete", 0, {action: LIVE.label}))}</p>
        </section>
      </aside>
    </div>`;
  updateTablet();
}
function appendStep(){
  if ($("#runLive") && S.route === "run") {
    const la = $("#lastAct"); if (la) { la.innerHTML = lastActHTML(); if (!RM.matches) { la.classList.remove("flash"); void la.offsetWidth; la.classList.add("flash"); } }
    const feed = $("#feed"); if (feed) feed.innerHTML = prevStepsHTML();
    const pn = $("[data-prevn]"); if (pn) pn.textContent = Math.max(0, S.shownSteps - 1) + " + démarrage";
    $("#instrs").innerHTML = instrumentsHTML();
    $("#recorder").innerHTML = recorderHTML();
  } else renderRunLive();
  for (const c of $$("[data-live-steps]")) c.textContent = S.shownSteps;
  for (const c of $$("#zMission [data-lastact]")) c.innerHTML = lastActHTML(true);
  renderToday();
  updateTablet();
}

/* ---------- Run terminé : fin de mission sur la rangée d'instruments ---------- */
function renderRunDone(){
  const d = DONE;
  const lines = d.report.trim().split("\n");
  const head = lines.shift();
  const verdict = (head.match(/STATUT:\s*(\w+)/) || [])[1] || d.status;
  const items = lines.map(l => l.match(/^(\d+)\.\s*(.*)$/)).filter(Boolean).map(([, n, l]) => {
    const [k, ...v] = l.split(" : ");
    const fmt = esc(v.join(" : ")).replace(/(https:\/\/\S+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\b(\d{4}-\d{2}-\d{2}T[\d:]+Z)\b/g, "<code>$1</code>");
    return `<dt><i>${n}</i>${esc(k)}</dt><dd>${fmt}</dd>`;
  });
  const auth = d.authorizable;
  const okLine = line("run_ok", 6, {action: d.label, duree: dur(d.durationMs), cout: cost(d.costUsd)});
  const prev = d.replayOfRef;
  const fHMS = t => new Intl.DateTimeFormat("fr-FR", {timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit"}).format(new Date(t));
  $("#runDone").innerHTML = `<section class="panel raised finale" data-s="${d.status}" aria-labelledby="h-fin">
      <span class="izy-wrap" data-izy="content">${izySvg()}</span>
      <div class="verdict"><h2 class="over" id="h-fin">Mission terminée</h2><span class="stampbox"><svg aria-hidden="true"><use href="#s-${d.status}"/></svg>${ST[d.status]}</span></div>
      <p class="mname">${esc(d.label)} <span class="muted" style="font-size:15px;font-weight:500">· ${esc(d.provider)} · fini à ${fHMS(T(d.endedAt))}</span></p>
      <p class="isay"><b>iZy</b>${esc(okLine)}</p>
      ${prev ? `<p class="revenge" style="grid-column:2">Rejoue un run ${badge(prev.status)} de ${hm(T(prev.createdAt))} <svg class="i arrow" aria-hidden="true"><use href="#i-arrow"/></svg> ${badge(d.status)} à ${hm(T(d.endedAt))}</p>` : ""}
    </section>
    <div class="rewards" role="list" aria-label="Bilan de la mission">
      <div class="panel reward" role="listitem" style="--tick:${stColor(verdict)}">${slot("s-" + (ST[verdict] ? verdict : d.status))}<span class="k">Verdict de l'agent</span><span class="v" style="color:${stColor(verdict)}">${ST[verdict] || verdict}</span><span class="rs">${items.length} points dans le compte rendu</span></div>
      <div class="panel reward" role="listitem">${slot("i-clock")}<span class="k">Durée</span><span class="v">${dur(d.durationMs)}</span><span class="rs">de ${fHMS(T(d.startedAt))} à ${fHMS(T(d.endedAt))}</span></div>
      <div class="panel reward" role="listitem">${slot("i-coin")}<span class="k">Coût</span><span class="v">${cost(d.costUsd)}</span><span class="rs">modèle ${esc(d.model)}</span></div>
      <div class="panel reward off" role="listitem">${slot("i-lock")}<span class="k">Permissions refusées</span><span class="v">${d.permissionDenials.length}</span><span class="rs">rien à autoriser</span></div>
    </div>
    <div class="fin-grid">
      <section class="panel" aria-labelledby="h-cr">
        <header class="zh"><h2 id="h-cr">Rapport de mission</h2><span class="count-wrap"><span class="unit">${esc(d.actionId || "brief-etat")} · session ${esc((d.sessionId || "").slice(0, 8))}…</span></span></header>
        <div class="report"><dl>${items.join("")}</dl></div>
        <div class="fin-acts">
          <button class="btn primary big" type="button" data-replay>${ic("i-replay")}Rejouer</button>
          <button class="btn big" type="button" data-continue ${d.continuable && d.continuable.ok ? "" : 'aria-disabled="true"'}>${ic("i-cont")}Continuer</button>
          <button class="btn big" type="button" aria-disabled="${auth && auth.ok ? "false" : "true"}" aria-describedby="authWhy" data-authorize>${ic("i-lock")}Autoriser et continuer</button>
        </div>
        <p class="reason" id="authWhy">${auth && !auth.ok ? "« Autoriser et continuer » est indisponible : " + esc(auth.reason) + ". Ce run n'a refusé aucune permission." : ""}</p>
      </section>
      <section class="panel" aria-labelledby="h-fiche2"><header class="zh"><h2 id="h-fiche2">Fiche</h2></header>
        <dl class="kv"><dt>Action</dt><dd class="mono">brief-etat</dd><dt>Fournisseur</dt><dd>${esc(d.provider)}</dd>
          <dt>Rejoue</dt><dd>${badge(prev.status)}<span style="display:block;margin-top:4px">${esc(prev.label)}, ${esc(when(T(prev.createdAt)))}</span></dd>
          <dt>Délai accordé</dt><dd>${dur(d.timeoutMs)}</dd><dt>Session</dt><dd class="mono">${esc((d.sessionId || "").slice(0, 8))}…</dd></dl>
      </section>
    </div>`;
}
function setRunTab(tab, focus){
  const was = S.runTab;
  S.runTab = tab;
  const live = tab === "live";
  $("#tabLive").setAttribute("aria-selected", live); $("#tabLive").tabIndex = live ? 0 : -1;
  $("#tabDone").setAttribute("aria-selected", !live); $("#tabDone").tabIndex = live ? -1 : 0;
  $("#runLive").hidden = !live; $("#runDone").hidden = live;
  if (!live && (was !== tab || !S.finaleShown) && !RM.matches) {
    S.finaleShown = true;
    const f = $("#runDone .finale"); if (f) { f.classList.remove("enter"); void f.offsetWidth; f.classList.add("enter"); }
  }
  if (focus) (live ? $("#tabLive") : $("#tabDone")).focus();
}

/* ---------- Actions : panneau de commandes, ordre de mission avec pré-vol, carte des passages ---------- */
const RUNNER = {claude: ["i-claude", "Claude"], script: ["i-script", "Script"], "cloud-trigger": ["i-cloud", "Cloud"]};
function lastRunOf(id){ return RUNS.filter(r => r.actionId === id && r.status !== "EN_COURS").sort((a, b) => b.t - a.t)[0]; }
const cdShort = t => rel(t).replace(/^dans /, "");
function recharge(x){
  const last = x.a.planned && x.a.planned.lastTaskRunAt ? T(x.a.planned.lastTaskRunAt) : null;
  if (!last || x.t <= last) return null;
  return Math.max(0, Math.min(1, (now() - last) / (x.t - last)));
}
function segBar(p, n, cls = ""){
  const on = p == null ? 0 : Math.floor(p * n);
  return `<span class="segs ${cls}" aria-hidden="true">${Array.from({length: n}, (_, i) => `<i class="${i < on ? "on" : ""}"></i>`).join("")}</span>`;
}
function team(a){
  if (a.agent) return `agent <span class="mono">${esc(a.agent)}</span>`;
  if (a.skill) return `skill <span class="mono">${esc(a.skill)}</span>`;
  if (a.runner === "script") return "script du fournisseur";
  if (a.runner === "cloud-trigger") return "déclenchement cloud";
  return "consigne du fournisseur";
}
function renderCatalog(){
  const provs = [...new Set(ACTIONS.map(a => a.provider))];
  const plans = planned();
  $("#actSub").textContent = `${ACTIONS.length} missions, ${provs.length} fournisseurs, ${plans.length} planifiées`;
  $("#catalog").innerHTML = `<header class="zh"><h2 id="h-cat">Panneau de commandes</h2><span class="count-wrap"><span class="unit">case = dernier rapport</span></span></header>` + provs.map(p => {
    const list = ACTIONS.filter(a => a.provider === p);
    const np = list.filter(a => plans.find(x => x.a.id === a.id)).length;
    return `<section class="bay" aria-labelledby="pv-${esc(p)}"><div class="bay-h"><h3 id="pv-${esc(p)}">${esc(p)}</h3><span>${list.length} mission${list.length > 1 ? "s" : ""}${np ? ` · ${np} planifiée${np > 1 ? "s" : ""}` : ""}</span></div>
    <ul class="crows">${list.map(a => {
      const lr = lastRunOf(a.id);
      const run = RUNNER[a.runner] || ["i-claude", a.runner];
      const isLive = a.id === LIVE.actionId && S.live === "EN_COURS";
      const pl = plans.find(x => x.a.id === a.id);
      const st = isLive ? "EN_COURS" : lr ? lr.status : a.stateRun ? a.stateRun.status : null;
      const lastTxt = isLive ? "en cours" : lr ? `${ST[lr.status]} ${rel(lr.t)}` : a.stateRun ? `état ${ST[a.stateRun.status]} ${rel(T(a.stateRun.createdAt))}` : "jamais lancée ici";
      return `<li><button class="crow${isLive ? " live" : ""}" type="button" aria-pressed="${S.sel === a.id}" data-act="${esc(a.id)}">
        <span class="cslot" ${st ? `style="--c:${stColor(st)};--bg:var(--s-${stKey(st)}-bg)"` : ""} title="${esc(lastTxt)}">${ic(st ? "s-" + st : "i-run")}<span class="sr-only">Dernier rapport : ${esc(lastTxt)}</span></span>
        <span class="c-name">${esc(a.label)}</span>
        <span class="plate">${ic(run[0])}${run[1]}</span>
        <span class="c-par">${a.params.length ? a.params.length + " paramètre" : "sans paramètre"}</span>
        <span class="c-next">${pl ? `${ic("i-cal")}<b>${esc(day(pl.t))} · ${hm(pl.t)}</b>` : "à la demande"}</span>
      </button></li>`;
    }).join("")}</ul></section>`;
  }).join("");
}
const PARAM_HINT = {cle: "Clé Jira, par exemple IDT-15968", besoin: "Le besoin brut, tel qu'il arrive", demande: "Ce que vous attendez de l'agent", cible: "Ticket ou lot de tickets livrés", dossier: "Chemin du dossier de specs"};
function paramOk(inp){ const v = inp.value.trim(), p = inp.dataset.pattern; return !!v && (!p || new RegExp("^(?:" + p + ")$").test(v)); }
// Pré-vol : paramètres valides, créneau libre sur 3, passage planifié qui ferait doublon
function preflight(){
  const a = ACTIONS.find(x => x.id === S.sel);
  const inputs = $$("#launchForm .input");
  const okN = inputs.filter(paramOk).length;
  const running = S.live === "EN_COURS" ? 1 : 0;
  const pl = planned().find(x => x.a.id === a.id);
  const soon = pl && pl.t - now() < 2 * 36e5;
  const checks = [
    {ok: okN === inputs.length, t: inputs.length ? `Paramètres requis : ${okN} sur ${inputs.length} valide${inputs.length > 1 ? "s" : ""}` : "Aucun paramètre requis"},
    {ok: running < 3, t: `Agents au travail : ${running} sur 3, ${running < 3 ? "un créneau est libre" : "aucun créneau libre"}`},
    {ok: !soon, warn: soon, t: pl ? (soon ? `Passage planifié ${rel(pl.t)} : lancer maintenant ferait doublon` : `Prochain passage planifié ${when(pl.t)}, pas de doublon`) : "À la demande, aucun passage planifié"},
  ];
  const ready = checks.every(c => c.ok);
  const box = $("#prevol");
  if (box) box.innerHTML = checks.map(c => `<li class="${c.ok ? "ok" : c.warn ? "warn" : "ko"}">${ic(c.ok ? "s-OK" : c.warn ? "s-TIMEOUT" : "i-x")}<span>${esc(c.t)}</span><span class="sr-only">${c.ok ? "vert" : "à reprendre"}</span></li>`).join("");
  const b = $("#goBtn");
  if (b) { b.classList.toggle("ready", ready); $("#goLbl").textContent = ready ? "Prêt : lancer la mission" : "Lancer la mission"; $("#goNote").textContent = ready ? "pré-vol vert" : `pré-vol : ${checks.filter(c => !c.ok).length} point${checks.filter(c => !c.ok).length > 1 ? "s" : ""} à reprendre`; }
}
function renderLaunch(){
  const a = ACTIONS.find(x => x.id === S.sel);
  const run = RUNNER[a.runner] || ["i-claude", a.runner];
  const lr = lastRunOf(a.id);
  const fields = a.params.map(p => {
    const id = "p-" + p.name;
    const ctl = p.type === "text"
      ? `<textarea class="input" id="${id}" name="${esc(p.name)}" ${p.required ? "required aria-required=\"true\"" : ""} aria-describedby="${id}-h ${id}-e"></textarea>`
      : `<input class="input" id="${id}" name="${esc(p.name)}" type="text" ${p.pattern ? `data-pattern="${esc(p.pattern)}"` : ""} ${p.required ? "required aria-required=\"true\"" : ""} aria-describedby="${id}-h ${id}-e" autocomplete="off" ${p.type === "path" ? 'spellcheck="false"' : ""}>`;
    return `<div class="field"><label for="${id}">${esc(p.name)}${p.required ? " *" : ""}</label>${ctl}<span class="err" id="${id}-e">${ic("s-PANNE")}<span></span></span><span class="hint" id="${id}-h">${esc(PARAM_HINT[p.name] || p.type)}${p.pattern ? ` · format <span class="mono">${esc(p.pattern)}</span>` : ""}</span></div>`;
  }).join("");
  $("#launch").innerHTML = `<div class="fiche-h"><h2 id="h-launch">Ordre de mission</h2><span>${esc(a.provider)}</span></div>
    <div class="fiche-title">${slot(run[0])}<h3>${esc(a.label)}</h3></div>
    <dl class="kv"><dt>Exécutant</dt><dd>${run[1]} · ${team(a)}</dd>
      <dt>Dernier rapport</dt><dd>${lr ? badge(lr.status) + " " + when(lr.t) : a.stateRun ? badge(a.stateRun.status) + " état lu " + when(T(a.stateRun.createdAt)) : "aucun"}</dd></dl>
    <form id="launchForm" novalidate>
      ${fields ? `<h4 class="fiche-sub">Paramètres de mission</h4>${fields}` : ""}
      ${a.url ? `<p class="muted" style="margin-top:12px">Déclenchement dans le cloud ; le résultat se lit sur <a href="${esc(a.url)}" target="_blank" rel="noopener">l'artefact du brief</a>.</p>` : ""}
      <h4 class="fiche-sub">Pré-vol</h4>
      <ul class="prevol" id="prevol" aria-live="polite"></ul>
      <div class="launch-foot"><button class="btn primary big go" type="submit" id="goBtn">${ic("i-bolt")}<span id="goLbl">Lancer la mission</span></button><span class="faint" id="goNote"></span></div>
    </form>`;
  preflight();
}
// Carte des passages : un couloir par mission planifiée, du 16 au 30 novembre, minuteur de recharge à gauche
function renderSched(){
  const pl = planned();
  const sch = DATA.scheduler;
  const W0 = Date.parse("2026-11-15T23:00:00Z"), W1 = W0 + 15 * 864e5;
  const days = Array.from({length: 15}, (_, i) => W0 + i * 864e5);
  const head = days.map(d => `<span class="dcol${dayKey(d) === dayKey(now()) ? " today" : ""}">${esc(day(d + 12 * 36e5).replace(/\/11$/, ""))}</span>`).join("");
  $("#schedPanel").innerHTML = `<header class="zh"><h2 id="h-sched">Carte des passages</h2><span class="count-wrap"><span class="unit">du 16 au 30 novembre · ${pl.length} missions planifiées</span></span></header>
  ${sch && sch.error ? `<div class="sched-warn">${ic("s-TIMEOUT")}<span>${esc(sch.error)} (${when(T(sch.readAt))}). Les dates ci-dessous viennent de la dernière lecture réussie.</span></div>` : ""}
  <div class="lanes">
    <div class="lane lane-head"><span class="ll">Mission et recharge</span><div class="lt days">${head}</div></div>
    ${pl.map((x, i) => {
      const p = recharge(x);
      const lastAt = x.last ? T(x.last.at) : null;
      const mk = (t, cls, icon, label, st) => t >= W0 && t <= W1 ? `<span class="lm ${cls}" style="--x:${pct(t, W0, W1)}%${st ? `;--c:${stColor(st)};--bg:var(--s-${stKey(st)}-bg)` : ""}" title="${esc(label)}">${ic(icon)}<span class="sr-only">${esc(label)}</span></span>` : "";
      return `<div class="lane${i === 0 ? " soon" : ""}">
        <div class="ll"><b>${esc(x.a.label)}</b>
          <span class="rc-cd"><b data-cdn="${x.t}">${cdShort(x.t)}</b><span>avant ${dayKey(x.t) === dayKey(now()) ? "" : esc(day(x.t)) + " "}${hm(x.t)}</span></span>
          ${segBar(p, 12, "sm")}<span class="rc-p">${p != null ? `recharge ${Math.round(p * 100)} %` : x.cloud ? "cloud : recharge non mesurée" : "aucun déclenchement relevé"}</span></div>
        <div class="lt"><span class="track"></span>
          ${lastAt ? mk(lastAt, "last", "s-" + x.last.status, `dernier ${ST[x.last.status]} ${when(lastAt)}`, x.last.status) : ""}
          ${x.missed ? mk(T(x.missed.at), "miss", "s-TIMEOUT", `passage manqué ${when(T(x.missed.at))}, code ${x.missed.code}`) : ""}
          ${mk(x.t, "next", "i-cal", `prochain passage ${when(x.t)}`)}
          <span class="lnow" style="--x:${pct(now(), W0, W1)}%"></span></div>
      </div>`;
    }).join("")}
  </div>
  <p class="lanes-leg"><span>${ic("s-OK")}dernier résultat</span><span>${ic("s-TIMEOUT")}passage manqué (code 0xC000013A au survol)</span><span>${ic("i-cal")}prochain passage</span><span><i class="lnow-k"></i>maintenant</span></p>`;
}

/* ---------- Historique : relevé par jour ou par semaine, puis liste ---------- */
function histFiltered(ignoreSt){
  const h = S.hist, q = h.q.trim().toLowerCase();
  const per = {"24h": 864e5, "7j": 7 * 864e5, "30j": 30 * 864e5}[h.per];
  return RUNS.filter(r =>
    (ignoreSt || !h.st.size || h.st.has(r.status)) &&
    (!h.prov || r.provider === h.prov) &&
    (!per || now() - r.t <= per) &&
    (!h.unread || (!r.readAt && r.status !== "EN_COURS" && !S.read.has(r.id))) &&
    (!q || (r.label + " " + (r.cause || "") + " " + r.id + " " + r.provider).toLowerCase().includes(q))
  ).sort((a, b) => b.t - a.t);
}
function renderChips(){
  const c = {}, all = {};
  for (const r of histFiltered(true)) c[r.status] = (c[r.status] || 0) + 1;
  for (const r of RUNS) all[r.status] = 1;
  const html = ST_ORDER.filter(s => all[s]).map(s => `<button class="stile" type="button" data-s="${s}" data-fst="${s}" aria-pressed="${S.hist.st.has(s)}"><svg aria-hidden="true"><use href="#s-${s}"/></svg><b>${c[s] || 0}</b><span>${ST[s]}</span></button>`).join("");
  if (!$("#stChips").children.length) $("#stChips").innerHTML = html;
  else for (const b of $$("#stChips [data-fst]")) { b.querySelector("b").textContent = c[b.dataset.fst] || 0; b.setAttribute("aria-pressed", S.hist.st.has(b.dataset.fst)); }
  for (const b of $$("[data-fprov]")) b.setAttribute("aria-pressed", b.dataset.fprov === S.hist.prov);
  for (const b of $$("[data-fper]")) b.setAttribute("aria-pressed", b.dataset.fper === S.hist.per);
  const u = $("#fUnread"); if (u) u.setAttribute("aria-pressed", !!S.hist.unread);
}
const WEEK = matchMedia("(max-width: 900px)");
function mondayKey(t){ const d = new Date(dayKey(t) + "T12:00:00Z"); const wd = (d.getUTCDay() + 6) % 7; return dayKey(d.getTime() - wd * 864e5); }
function renderReleve(list){
  const inF = new Set(list.map(r => r.id));
  const weekly = WEEK.matches;
  const cols = {};
  for (const r of [...RUNS].sort((a, b) => a.t - b.t)) { const k = weekly ? mondayKey(r.t) : dayKey(r.t); (cols[k] ||= []).push(r); }
  const keys = Object.keys(cols).sort();
  let lastMonth = null;
  const html = keys.map(k => {
    const rs = cols[k], d = Date.parse(k + "T12:00:00Z");
    const mo = new Intl.DateTimeFormat("fr-FR", {month: "short"}).format(d);
    const showMo = mo !== lastMonth; lastMonth = mo;
    const isToday = k === (weekly ? mondayKey(now()) : dayKey(now()));
    const nIn = rs.filter(r => inF.has(r.id)).length;
    const lbl = weekly ? `semaine du ${day(d)}` : day(d);
    return `<li class="rcol${isToday ? " today" : ""}"><button type="button" class="rcol-b" data-rday="${k}" aria-label="${esc(lbl)} : ${rs.length} runs, ${nIn} dans le filtre"${nIn ? "" : " disabled"}>
      <span class="rn">${rs.length}</span>
      <span class="cells">${rs.map(r => `<i class="${inF.has(r.id) ? "" : "off"}" style="--c:${stColor(r.status)};--bg:var(--s-${stKey(r.status)}-bg)"><svg aria-hidden="true"><use href="#s-${r.status}"/></svg></i>`).join("")}</span>
      <span class="rd-l">${weekly ? "sem. " : ""}${new Date(d).getUTCDate()}${showMo ? `<small>${esc(mo)}</small>` : ""}</span></button></li>`;
  }).join("");
  $("#releve").innerHTML = `<header class="zh"><h2 id="h-rel">Relevé</h2><span class="count-wrap"><span class="unit">${keys.length} ${weekly ? "semaines" : "jours"} d'activité · une case par run · cases éteintes hors filtre</span></span></header>
    <ol class="rcols">${html}</ol>`;
}
function renderHist(){
  renderChips();
  const list = histFiltered();
  S.maxDur = Math.max(1, ...list.map(r => r.durationMs || 0));
  const unread = list.filter(r => !r.readAt && r.status !== "EN_COURS" && !S.read.has(r.id)).length;
  $("#hCount").textContent = list.length;
  $("#hisSub").textContent = `Tableau des missions : ${RUNS.length} runs depuis le ${day(Math.min(...RUNS.map(r => r.t)))}`;
  const c = {};
  for (const r of list) c[r.status] = (c[r.status] || 0) + 1;
  $("#hDistLbl").textContent = list.length ? ST_ORDER.filter(s => c[s]).map(s => `${ST[s]} ${c[s]}`).join(" · ") + (unread ? ` · ${unread} non lus` : "") : "";
  renderReleve(list);
  const days = {};
  for (const r of list) (days[dayKey(r.t)] ||= []).push(r);
  let curDay = null;
  $("#hList").innerHTML = list.length ? list.map(r => {
    let head = "";
    const dk = dayKey(r.t);
    if (dk !== curDay) {
      curDay = dk;
      const dl = days[dk], dc = {};
      for (const x of dl) dc[x.status] = (dc[x.status] || 0) + 1;
      const name = dk === dayKey(now()) ? "Aujourd'hui" : dk === dayKey(now() - 864e5) ? "Hier" : day(r.t);
      head = `<li class="day-h" id="d-${dk}" tabindex="-1"><h2>${esc(name)}</h2><span class="n">${dl.length} run${dl.length > 1 ? "s" : ""}</span><span class="dist" aria-hidden="true">${ST_ORDER.filter(s => dc[s]).map(s => `<i style="--c:${stColor(s)};flex:${dc[s]}"></i>`).join("")}</span></li>`;
    }
    return head + histRow(r);
  }).join("") : `<li class="noresult"><strong>Aucun run ne correspond à ces filtres.</strong><span>Élargissez la période ou retirez un statut.</span><button class="btn sm" type="button" data-reset>${ic("i-x")}Réinitialiser les filtres</button></li>`;
}
function histRow(r){
  const isRead = r.readAt || S.read.has(r.id);
  const live = r.status === "EN_COURS";
  const st = live && S.live !== "EN_COURS" ? S.live : r.status;
  return `<li class="hr">${badge(st)}
    <span class="lbl"><b>${esc(r.label)}</b><span>${r.cause ? esc(r.cause) : live ? "en cours, " + LIVE.params.cle : ""}</span></span>
    <span class="c prov provc"><span class="prov-chip">${esc(r.provider)}</span></span>
    <span class="c date">${esc(when(r.t))}</span>
    <span class="num dbar" style="--c:${stColor(st)}"><span class="b" aria-hidden="true"><i style="width:${live ? 0 : Math.round((r.durationMs || 0) / S.maxDur * 100)}%"></i></span><span>${live ? `<span data-live-clock>${clock(liveElapsed())}</span>` : dur(r.durationMs)}</span></span>
    <span class="num cost">${cost(r.costUsd)}</span>
    <span class="rd">${live ? "" : isRead ? `<span class="faint">lu</span>` : `<span class="unread">non lu</span>`}</span></li>`;
}
