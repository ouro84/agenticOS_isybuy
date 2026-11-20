# v2, passe A : iZy expressif, À relire allégé, voyant « À relire » à seuil, écran Run instrumenté.
import pathlib, re
p = pathlib.Path(__file__).parent / "v2.template.html"
s = p.read_text(encoding="utf-8")

def sub1(a, b):
    global s
    n = s.count(a)
    if n != 1:
        raise SystemExit(f"MISS {n}: {a[:90]!r}")
    s = s.replace(a, b)

def func(name, new):
    """Remplace la fonction `name` jusqu'à la fonction ou au commentaire de section suivant."""
    global s
    i = s.index(f"\nfunction {name}(") + 1
    j = s.index("\n}\n", i) + 3
    s = s[:i] + new.strip("\n") + "\n" + s[j:]

# ---------------------------------------------------------------- iZy
func("izySVG", r'''
function izySVG(ticks){
  let t = "";
  if (ticks){
    for (let i = 0; i < 60; i++){
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2, r1 = 90, r2 = i % 5 === 0 ? 82 : 85;
      t += `<line class="tk" data-i="${i}" x1="${(100 + r1 * Math.cos(a)).toFixed(1)}" y1="${(100 + r1 * Math.sin(a)).toFixed(1)}" x2="${(100 + r2 * Math.cos(a)).toFixed(1)}" y2="${(100 + r2 * Math.sin(a)).toFixed(1)}"/>`;
    }
  }
  /* Un visage d'instrument : sourcil, œil, bouche. Chaque état change les trois formes,
     pour qu'on le lise sans la couleur, même à 34 px. */
  return `<svg class="izy ${ticks ? "" : "small"}" viewBox="0 0 200 200" role="img" aria-label="iZy">
    <circle class="bezel" cx="100" cy="100" r="97"/>
    <g>${t}</g>
    <circle class="face" cx="100" cy="100" r="${ticks ? 76 : 86}"/>
    <g class="eye e-calme">
      <path class="brow" d="M64 66 Q100 60 136 66"/>
      <path d="M54 96 L146 96"/>
      <path d="M58 96 Q100 126 142 96"/>
      <path class="fill" d="M84 96 A16 16 0 0 0 116 96 Z"/>
      <path class="mouth" d="M80 142 Q100 152 120 142"/>
    </g>
    <g class="eye e-travail">
      <path class="brow" d="M62 58 L138 62"/>
      <path d="M52 96 Q100 60 148 96 Q100 132 52 96Z"/>
      <circle class="pupil" cx="112" cy="98" r="15"/>
      <path class="mouth" d="M82 144 L118 144"/>
    </g>
    <g class="eye e-inquiet">
      <path class="brow" d="M58 70 Q92 34 142 52"/>
      <circle class="lid" cx="100" cy="100" r="30"/>
      <circle class="pupil" cx="100" cy="102" r="7"/>
      <path class="mouth" d="M72 150 Q81 140 90 150 Q99 160 108 150 Q117 140 126 150"/>
    </g>
    <g class="eye e-content">
      <path class="brow" d="M62 58 Q100 42 138 58"/>
      <path d="M56 108 Q100 64 144 108"/>
      <path class="mouth" d="M70 134 Q100 164 130 134"/>
    </g>
  </svg>`;
}
''')
sub1('''.izy .eye path, .izy .eye circle.lid{ fill: none; stroke: var(--izy-c); stroke-width: 7; stroke-linecap: round; stroke-linejoin: round; }
.izy .eye .pupil{ fill: var(--izy-c); transition: transform .6s cubic-bezier(.2,.7,.2,1); }
.izy .eye .brow{ stroke-width: 6; }
.izy .name{ fill: var(--ink-3); font: 800 15px var(--f-ui); font-stretch: 110%; letter-spacing: .14em; text-anchor: middle; }''',
'''.izy .eye path, .izy .eye circle.lid{ fill: none; stroke: var(--izy-c); stroke-width: 7; stroke-linecap: round; stroke-linejoin: round; }
.izy .eye .pupil, .izy .eye path.fill{ fill: var(--izy-c); stroke: none; transition: transform .6s cubic-bezier(.2,.7,.2,1); }
.izy .eye .brow{ stroke-width: 6; stroke: var(--ink-2); }
.izy .eye .mouth{ stroke-width: 6; stroke: var(--ink-2); }
.izy.small .eye path, .izy.small .eye circle.lid{ stroke-width: 13; }
.izy.small .eye .brow, .izy.small .eye .mouth{ stroke-width: 12; stroke: var(--izy-c); }
.izy.small .bezel{ stroke-width: 6; }''')
sub1('.izy[data-state="inquiet"] .e-inquiet{ transform: rotate(-4deg); }', '.izy[data-state="inquiet"] .e-inquiet{ transform: rotate(-7deg) translateY(-2px); }\n.izy[data-state="content"] .e-content{ transform: translateY(-3px); }')
sub1('if (lab) lab.innerHTML = ic(IZY_LIB[state][0]) + IZY_LIB[state][1];', 'if (lab) lab.innerHTML = ic(IZY_LIB[state][0]) + "iZy · " + IZY_LIB[state][1];')
sub1('.mini svg{ width:34px; height:34px; flex:none; }', '.mini svg{ width:36px; height:36px; flex:none; }')

# ---------------------------------------------------------------- À relire : cause au survol ou au focus
sub1('.row .c{ grid-column: 1 / -1; color: var(--ink-2); font-size: .8125rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }',
     '.row .c{ grid-column: 1 / -1; color: var(--ink-2); font-size: .8125rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:none; }\n.row:hover .c, .row:focus-visible .c{ display:block; }')
sub1('const max = g === "echecs" ? 4 : 2;', 'const max = g === "echecs" ? 4 : 2;')

# ---------------------------------------------------------------- Voyant « À relire » : allumé seulement au-delà du seuil
sub1('''    { k: "att", cls: "info", ic: "mail", leg: "À relire", v: inbox.length, sub: inbox.length ? "CR non lus" : "Tout est lu", on: inbox.length > 0 },''',
'''    { k: "att", cls: "info", ic: "mail", leg: "À relire", v: inbox.length, sub: late ? late + " en attente depuis plus de " + D.reglages.oubli_jours + " j" : inbox.length ? "aucun en retard" : "Tout est lu", on: late > 0 },''')
sub1('''  const run = runningList(), inbox = inboxItems(), p = pannes(), nx = planned()[0];''',
'''  const run = runningList(), inbox = inboxItems(), p = pannes(), nx = planned()[0];
  const late = inbox.filter(r => now() - T(r.createdAt) > D.reglages.oubli_jours * 86400e3).length;''')

# ---------------------------------------------------------------- Chemins raccourcis dans les arguments
sub1('''  vals = vals.filter(v => v && !uuid.test(v) && v !== "full" && v !== "markdown" && v !== "false");''',
'''  vals = vals.filter(v => v && !uuid.test(v) && v !== "full" && v !== "markdown" && v !== "false");
  const base = x => x.split(/[\\\\/]+/).filter(Boolean).slice(-2).join("/");
  vals = vals.map(v => {
    const q = /^"([^"]+)"\\s*(.*)$/s.exec(v);
    if (q && /[\\\\/]/.test(q[1])) v = q[1].split(/[\\\\/]+/).pop() + " " + q[2];
    else if (/^[A-Za-z]:[\\\\/]/.test(v) && v.length > 40) v = "…/" + base(v);
    v = v.replace(/\\s+/g, " ");
    return v.length > 64 ? v.slice(0, 62) + "…" : v;
  });''')

# ---------------------------------------------------------------- Écran Run : instruments + enregistreur
func("renderRunLive", r'''
function toolFamily(n){
  const t = toolName(n);
  if (t.via) return t.via.replace(/ MCP$/, "");
  return t.main;
}
function gaugeSteps(n){
  const N = 24;
  return `<span class="segs" aria-hidden="true">${Array.from({ length: N }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</span>`;
}
function recorderHTML(seen, t0, t1){
  const span = Math.max(t1 - t0, 60e3), X = t => ((t - t0) / span * 100);
  let ticks = "", marks = "";
  const step = span > 20 * 60e3 ? 5 * 60e3 : 60e3;
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks += `<span class="tick" style="left:${X(t)}%">${fHM.format(t)}</span>`;
  for (const s of seen){
    if (s.k === "texte") marks += `<span class="rk say" style="left:${X(s.t)}%" title="${esc(fHMS.format(s.t) + " · " + s.texte)}">${ic("say")}</span>`;
    else marks += `<i class="rt" style="left:${X(s.t)}%" title="${esc(fHMS.format(s.t) + " · " + toolName(s.nom).main)}"></i>`;
  }
  return `<div class="rec" role="img" aria-label="${seen.length} étapes entre ${fHM.format(t0)} et ${fHM.format(t1)}"><span class="axis"></span>${ticks}${marks}<span class="nowl" style="left:100%"></span></div>`;
}
function renderRunLive(){
  const r = liveRun(), seen = stepsSeen(), stopped = S.live.status !== "EN_COURS";
  const st = stopped ? "ARRETE" : "EN_COURS";
  const last = seen[seen.length - 1];
  const tn = last && last.k !== "texte" ? toolName(last.nom) : null;
  const t0 = T(D.live.startedAt), endT = stopped ? S.live.endedAt : now();
  const fam = {}; seen.filter(s => s.k !== "texte").forEach(s => { const f = toolFamily(s.nom); fam[f] = (fam[f] || 0) + 1; });
  const famL = Object.entries(fam).sort((a, b) => b[1] - a[1]);
  const famMax = famL.length ? famL[0][1] : 1;
  const famTop = famL.slice(0, 4), famRest = famL.slice(4).reduce((a, x) => a + x[1], 0);
  const says = seen.filter(s => s.k === "texte").length;
  $("#run-live").innerHTML = `
    <div class="panel runhead s-${st}">
      <div class="biglamp">${ic(st)}<b>${ST[st].lib}</b></div>
      <div><h2>${esc(r.label)}</h2>
        <div class="sub"><span>Ticket <b>${esc(D.live.params.cle)}</b></span><span>${esc(r.provider)} · runner ${esc(D.live.runner)}</span><span>lancé à ${fHMS.format(t0)}</span>${stopped ? `<span>${chip("ARRETE")} arrêté à la demande (dashboard)</span>` : ""}</div></div>
      <div class="timer"><span class="ro-v" ${stopped ? "" : `data-timer="${t0}"`}>${chrono(endT - t0)}</span><span class="ro-u">${stopped ? "durée totale" : "écoulées"}</span>
        <div class="btns" style="justify-content:flex-end;margin-top:10px">${stopped
          ? `<button class="btn pri" type="button" data-replay-live>${ic("replay")}Rejouer</button>`
          : `<button class="btn stop" type="button" data-stop>${ic("stop")}Arrêter</button>`}</div>
      </div>
    </div>
    <div class="gauges" role="group" aria-label="Instruments du run">
      <div class="gauge"><span class="g-l">${ic("tool")}Étapes</span><span class="g-v">${seen.length}<small> dont ${says} message${says > 1 ? "s" : ""}</small></span>${gaugeSteps(seen.length)}</div>
      <div class="gauge"><span class="g-l">${ic("hist")}Dernier signe</span><span class="g-v" ${last && !stopped ? `data-since="${last.t}"` : ""}>${last ? chrono((stopped ? S.live.endedAt : now()) - last.t) : "—"}</span>
        <span class="meter" aria-hidden="true"><i ${last && !stopped ? `data-since-bar="${last.t}"` : ""} style="width:${last ? Math.min(100, ((stopped ? S.live.endedAt : now()) - last.t) / 3000) : 0}%"></i></span><span class="g-u">depuis la dernière étape, échelle 5 min</span></div>
      <div class="gauge"><span class="g-l">${ic("actions")}Outils appelés</span>
        <ul class="bars">${famTop.map(([f, n]) => `<li><span>${esc(f)}</span><i style="width:${n / famMax * 100}%"></i><b>${n}</b></li>`).join("")}${famRest ? `<li><span>autres</span><i style="width:${famRest / famMax * 100}%"></i><b>${famRest}</b></li>` : ""}</ul></div>
      <div class="gauge off"><span class="g-l">${ic("INCONNU")}Coût</span><span class="g-v">—</span><span class="g-u">connu à la fin du run</span></div>
    </div>
    <div class="rungrid">
      <section class="panel" aria-labelledby="h-tape">
        <div class="zone-h"><h2 id="h-tape">${ic("live")}Enregistreur</h2>
          <span class="speed">Vitesse de la démo
            <span class="seg" role="group" aria-label="Vitesse"><button type="button" data-speed="1" aria-pressed="${clk.speed === 1}">×1</button><button type="button" data-speed="10" aria-pressed="${clk.speed === 10}">×10</button></span></span></div>
        ${recorderHTML(seen, t0, endT)}
        ${last && !stopped ? `<div class="now"><span class="k">${ic(last.k === "texte" ? "say" : "tool")}</span><span class="a">${tn ? esc(tn.main) : "L'agent écrit"}${tn && tn.via ? ` <small style="color:var(--ink-3);font-weight:500">via ${esc(tn.via)}</small>` : ""}</span><span class="b">${tn ? `<span class="mono">${esc(shortArgs(last.resume))}</span>` : esc(last.texte)}</span></div>` : ""}
        <ol class="tape" id="tape" aria-live="off">${seen.slice().reverse().map((s, i) => stepHTML(s, i === 0 && S._newStep)).join("")}
          <li><span class="ts">${fHMS.format(t0)}</span><span class="g">${ic("play")}</span><span class="tn">Démarrage</span><span class="arg">run ${esc(D.live.id.slice(-4))}</span></li>
        </ol>
      </section>
      <aside class="side">
        <section class="panel" aria-labelledby="h-facts"><div class="zone-h"><h2 id="h-facts">${ic("INCONNU")}Fiche</h2></div>
          <dl class="facts">
            <dt>Action</dt><dd>${esc(D.live.actionId)}</dd>
            <dt>Fournisseur</dt><dd>${esc(D.live.provider)}</dd>
            <dt>Paramètre</dt><dd>cle = ${esc(D.live.params.cle)}</dd>
            <dt>Rejoue</dt><dd>${chip(D.live.replayOfRef.status)}<br>${esc(D.live.replayOfRef.label)}, ${fDate.format(T(D.live.replayOfRef.createdAt))}</dd>
            <dt>Session</dt><dd class="mono">${esc(D.live.sessionId.slice(0, 8))}…</dd>
          </dl>
        </section>
        <div class="panel izy-card">
          <div style="width:72px;flex:none" aria-hidden="true">${izySVG(false)}</div>
          <p style="margin:0;color:var(--ink-2)" id="side-line"></p>
        </div>
      </aside>
    </div>`;
  S._newStep = false;
  paintIzy(false);
  $("#side-line").textContent = S.izy.line;
}
''')
func("stepHTML", r'''
function stepHTML(s, isNew){
  if (s.k === "texte") return `<li class="say ${isNew ? "new" : ""}"><span class="ts">${fHMS.format(s.t)}</span><span class="g">${ic("say")}</span><span class="txt">${esc(s.texte)}</span></li>`;
  const tn = toolName(s.nom);
  return `<li class="${isNew ? "new" : ""}"><span class="ts">${fHMS.format(s.t)}</span><span class="g">${ic("tool")}</span><span class="tn">${esc(tn.main)}${tn.via ? `<small>${esc(tn.via)}</small>` : ""}</span><span class="arg mono" title="${esc(s.resume)}">${esc(shortArgs(s.resume))}</span></li>`;
}
''')
func("renderRunDone", r'''
function renderRunDone(){
  const d = D.done, rep = d.report;
  const lines = rep.body.split("\n").filter(Boolean);
  const items = lines.slice(1).map(l => l.replace(/^\d+\.\s*/, ""));
  const fmt = s => esc(s).replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
    .replace(/\b(lastRunAt|lastBriefId|runStatus|runStartedAt|runFinishedAt)\b/g, "<code>$1</code>");
  const auth = d.authorizable || {};
  const den = d.permissionDenials ? d.permissionDenials.length : 0;
  $("#run-done").innerHTML = `
    <div class="panel runhead s-${d.status}">
      <div class="biglamp">${ic(d.status)}<b>${ST[d.status].lib}</b></div>
      <div><h2>${esc(d.label)}</h2>
        <div class="sub"><span>${esc(d.provider)} · runner ${esc(d.runner)}</span><span>fini à ${fHMS.format(T(d.endedAt))}</span><span>rejoue la ${ST.PANNE.lib.toLowerCase()} de ${fHM.format(T(d.replayOfRef.createdAt))}</span></div></div>
      <div class="timer"><span class="ro-v">${dur(d.durationMs)}</span><span class="ro-u">durée totale</span></div>
    </div>
    <div class="gauges" role="group" aria-label="Instruments du run terminé">
      <div class="gauge s-${d.status}"><span class="g-l">${ic(d.status)}Verdict de l'agent</span><span class="g-v">${ST[d.status].lib}</span><span class="g-u">${items.length} points dans le compte rendu</span></div>
      <div class="gauge"><span class="g-l">${ic("hist")}Durée</span><span class="g-v">${dur(d.durationMs)}</span><span class="g-u">de ${fHMS.format(T(d.startedAt))} à ${fHMS.format(T(d.endedAt))}</span></div>
      <div class="gauge"><span class="g-l">${ic("INCONNU")}Coût</span><span class="g-v">${cost(d.costUsd)}</span><span class="g-u">${d.costUsd != null ? d.costUsd.toLocaleString("fr-FR", { maximumFractionDigits: 4 }) + " $ exactement" : ""}</span></div>
      <div class="gauge ${den ? "s-PANNE" : "off"}"><span class="g-l">${ic("shield")}Permissions refusées</span><span class="g-v">${den}</span><span class="g-u">${den ? "à autoriser" : "voyant éteint : rien à autoriser"}</span></div>
    </div>
    <div class="rungrid">
      <section class="panel" aria-labelledby="h-cr">
        <div class="zone-h"><h2 id="h-cr">${ic("mail")}Compte rendu</h2><span class="meta">${esc(d.actionId)} · session ${esc(d.sessionId.slice(0, 8))}…</span></div>
        <div class="cr"><ol>${items.map(i => `<li>${fmt(i)}</li>`).join("")}</ol></div>
        <div class="crfoot">
          <div class="btns">
            <button class="btn pri" type="button" data-act="rejouer">${ic("replay")}Rejouer</button>
            <button class="btn" type="button" data-act="continuer" ${d.continuable && d.continuable.ok ? "" : "disabled"}>${ic("continue")}Continuer</button>
            <button class="btn" type="button" aria-disabled="true" aria-describedby="why-auth" data-act="autoriser">${ic("shield")}Autoriser et continuer</button>
          </div>
          <p class="why" id="why-auth">« Autoriser et continuer » est grisé : ${esc(auth.reason || "")}. Ce run n'a refusé aucune permission.</p>
        </div>
      </section>
      <aside class="side">
        <section class="panel" aria-labelledby="h-facts2"><div class="zone-h"><h2 id="h-facts2">${ic("INCONNU")}Fiche</h2></div>
          <dl class="facts">
            <dt>Action</dt><dd>${esc(d.actionId)}</dd>
            <dt>Fournisseur</dt><dd>${esc(d.provider)}</dd>
            <dt>Rejoue</dt><dd>${chip(d.replayOfRef.status)}<br>${esc(d.replayOfRef.label)}, ${fDate.format(T(d.replayOfRef.createdAt))}</dd>
            <dt>Session</dt><dd class="mono">${esc(d.sessionId.slice(0, 8))}…</dd>
          </dl>
        </section>
      </aside>
    </div>`;
}
''')

# tick : jauge « dernier signe »
sub1('''  document.querySelectorAll("[data-ago]").forEach(el => { el.textContent = ago(+el.dataset.ago); });''',
'''  document.querySelectorAll("[data-ago]").forEach(el => { el.textContent = ago(+el.dataset.ago); });
  document.querySelectorAll("[data-since]").forEach(el => { el.textContent = chrono(n - +el.dataset.since); });
  document.querySelectorAll("[data-since-bar]").forEach(el => { el.style.width = Math.min(100, (n - +el.dataset.sinceBar) / 3000) + "%"; });''')

css = r'''
/* Instruments du run */
.gauges{ display:grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 12px; margin-bottom: 16px; }
.gauge{ background: var(--panel); border: 1px solid var(--line); border-radius: 11px; padding: 12px 16px 14px; display:grid; gap: 6px; align-content: start; box-shadow: var(--shadow); min-width: 0; }
.gauge.off{ background: var(--lamp-off); border-color: var(--lamp-off-line); color: var(--lamp-off-ink); box-shadow: none; }
.gauge[class*="s-"]{ border-color: color-mix(in oklch, var(--c) 45%, var(--line)); }
.gauge[class*="s-"] .g-v{ color: var(--c); }
.g-l{ display:flex; align-items:center; gap: 7px; font: 750 .75rem/1.2 var(--f-ui); font-stretch: 78%; letter-spacing: .1em; text-transform: uppercase; color: var(--ink-3); }
.g-l .ic{ width: 16px; height: 16px; stroke-width: 2; }
.gauge.off .g-l, .gauge.off .g-v{ color: var(--lamp-off-ink); }
.g-v{ font: 680 2.5rem/1 var(--f-ui); font-stretch: 72%; color: var(--ink); white-space: nowrap; }
.g-v small{ font-size: .4em; font-weight: 560; color: var(--ink-3); font-stretch: 90%; letter-spacing: 0; }
.g-u{ color: var(--ink-3); font-size: .8125rem; }
.segs{ display:grid; grid-template-columns: repeat(24, 1fr); gap: 3px; }
.segs i{ height: 10px; border-radius: 2px; background: var(--lamp-off); border: 1px solid var(--lamp-off-line); }
.segs i.on{ background: var(--s-encours); border-color: transparent; }
.meter{ height: 10px; border-radius: 3px; background: var(--lamp-off); border: 1px solid var(--lamp-off-line); overflow: hidden; background-image: repeating-linear-gradient(90deg, transparent 0 calc(20% - 1px), var(--lamp-off-line) calc(20% - 1px) 20%); }
.meter i{ display:block; height: 100%; background: var(--acc); }
.bars{ list-style: none; margin: 2px 0 0; padding: 0; display:grid; gap: 4px; }
.bars li{ display:grid; grid-template-columns: 7.5em minmax(0,1fr) 2ch; gap: 8px; align-items:center; font-size: .8125rem; color: var(--ink-2); }
.bars li span{ white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bars li i{ display:block; height: 8px; border-radius: 2px; background: var(--ink-3); }
.bars li b{ font-weight: 650; text-align: right; color: var(--ink); }
.rec{ position: relative; height: 64px; margin: 4px 0 18px; }
.rec .axis{ position:absolute; left:0; right:0; bottom: 20px; height: 1px; background: var(--line-2); }
.rec .tick{ position:absolute; bottom: 0; transform: translateX(-50%); color: var(--ink-3); font-size: .75rem; white-space: nowrap; }
.rec .tick::before{ content:""; position:absolute; left: 50%; bottom: 16px; width: 1px; height: 6px; background: var(--line-2); }
.rec .rt{ position:absolute; bottom: 21px; width: 2px; height: 16px; margin-left: -1px; background: var(--ink-2); border-radius: 1px; }
.rec .rk{ position:absolute; bottom: 21px; transform: translateX(-50%); display:grid; place-items:center; width: 24px; height: 24px; margin-bottom: 14px; border-radius: 6px; background: color-mix(in oklch, var(--s-encours) 16%, var(--panel)); color: var(--s-encours); }
.rec .rk::after{ content:""; position:absolute; top: 100%; left: 50%; width: 2px; height: 14px; margin-left: -1px; background: var(--s-encours); }
.rec .rk .ic{ width: 14px; height: 14px; }
.rec .nowl{ position:absolute; top: 0; bottom: 18px; width: 2px; margin-left: -2px; background: var(--acc); }
.izy-card{ display:flex; gap: 14px; align-items:center; }
.crfoot{ border-top: 1px solid var(--line); padding-top: 14px; margin-top: 20px; }
'''
sub1("/* ---------- Écran Actions ---------- */", css + "\n/* ---------- Écran Actions ---------- */")

# déroulé : nom d'outil en proportionnel, argument en mono sur une colonne bornée
sub1('''.tape li{ display:grid; grid-template-columns: 74px 26px minmax(0,1fr); gap: 10px; padding: 7px 0; align-items: start; position:relative; }''',
'''.tape li{ display:grid; grid-template-columns: 74px 26px minmax(9em, 14em) minmax(0, 1fr); gap: 10px; padding: 7px 0; align-items: center; position:relative; }
.tape li.say{ grid-template-columns: 74px 26px minmax(0,1fr); }
.tape .arg{ color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 62ch; }''')
sub1('''.tape .ts{ color: var(--ink-3); font-size: .8125rem; padding-top: 2px; text-align: right; }''',
     '''.tape .ts{ color: var(--ink-3); font-size: .875rem; text-align: right; font-weight: 600; font-stretch: 85%; }''')
sub1('''.tape .tn small{ font-weight: 500; color: var(--ink-3); font-size: .8125rem; margin-left: 6px; }''',
     '''.tape .tn{ white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.tape .tn small{ font-weight: 500; color: var(--ink-3); font-size: .8125rem; margin-left: 6px; }''')

# largeurs
sub1('''  .rungrid, .actgrid{ grid-template-columns: minmax(0,1fr); }''',
'''  .rungrid, .actgrid{ grid-template-columns: minmax(0,1fr); }
  .gauges{ grid-template-columns: repeat(2, minmax(0,1fr)); }''')
sub1('''  .biglamp{ width: 96px; min-height: 88px; }''',
'''  .biglamp{ width: 96px; min-height: 88px; }
  .tape li{ grid-template-columns: 64px 26px minmax(0,1fr); }
  .tape li .arg{ grid-column: 3; }
  .tape li::before{ left: 87px; }
  .g-v{ font-size: 2rem; }''')

p.write_text(s, encoding="utf-8")
print("passe A ok")
