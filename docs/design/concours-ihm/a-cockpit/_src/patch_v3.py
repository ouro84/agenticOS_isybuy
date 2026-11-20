# v3 : retouches du passage 2 (focus de main, dernière étape en instrument, iZy inquiet, plaques de nuit, relevé par semaine).
import pathlib
p = pathlib.Path(__file__).parent / "v2.template.html"
s = p.read_text(encoding="utf-8")

def sub1(a, b):
    global s
    n = s.count(a)
    if n != 1:
        raise SystemExit(f"MISS {n}: {a[:90]!r}")
    s = s.replace(a, b)

# 1. main#main reçoit le focus à chaque changement d'écran, sans anneau visible
sub1('main{ max-width: 2200px; margin: 0 auto; padding: 22px var(--gut) 56px; }',
     'main{ max-width: 2200px; margin: 0 auto; padding: 22px var(--gut) 56px; }\nmain:focus, main:focus-visible{ outline: none; }')

# 2. Dernière étape : un instrument ; la liste dessous ne la répète pas et se compacte
sub1('''        ${last && !stopped ? `<div class="now"><span class="k">${ic(last.k === "texte" ? "say" : "tool")}</span><span class="a">${tn ? esc(tn.main) : "L'agent écrit"}${tn && tn.via ? ` <small style="color:var(--ink-3);font-weight:500">via ${esc(tn.via)}</small>` : ""}</span><span class="b">${tn ? `<span class="mono">${esc(shortArgs(last.resume))}</span>` : esc(last.texte)}</span></div>` : ""}
        <ol class="tape" id="tape" aria-live="off">${seen.slice().reverse().map((s, i) => stepHTML(s, i === 0 && S._newStep)).join("")}''',
'''        ${last ? `<div class="now ${stopped ? "off" : ""} ${S._newStep ? "new" : ""}" role="group" aria-label="Dernière étape">
            <span class="k">${ic(last.k === "texte" ? "say" : "tool")}</span>
            <span class="nl">Dernière étape · n° ${seen.length}</span>
            <span class="a">${tn ? esc(tn.main) : "Message de l'agent"}${tn && tn.via ? `<small>via ${esc(tn.via)}</small>` : ""}</span>
            <span class="b">${tn ? `<span class="mono">${esc(shortArgs(last.resume))}</span>` : esc(last.texte)}</span>
            <span class="at"><b>${fHMS.format(last.t)}</b><small ${stopped ? "" : `data-ago="${last.t}"`}>${ago(last.t)}</small></span>
          </div>` : ""}
        <div class="tape-h"><span>Étapes précédentes</span><span>${Math.max(seen.length - 1, 0)} + démarrage</span></div>
        <ol class="tape" id="tape" aria-live="off">${seen.slice(0, -1).reverse().map(s => stepHTML(s, false)).join("")}''')
sub1('''.now{ display:grid; grid-template-columns: auto minmax(0,1fr); gap: 4px 14px; padding: 14px 16px; border-radius: 10px; background: var(--sunk); margin-bottom: 14px; align-items:center; }
.now .k{ width: 40px; height: 40px; border-radius: 9px; display:grid; place-items:center; background: var(--panel); color: var(--s-encours); grid-row: span 2; }
.now .k .ic{ width: 22px; height: 22px; }
.now .a{ font-weight: 680; font-size: 1.125rem; }
.now .b{ color: var(--ink-2); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }''',
'''.now{ display:grid; grid-template-columns: 56px minmax(0,1fr) auto; grid-template-areas: "k l at" "k a at" "k b at"; gap: 2px 16px; padding: 14px 18px; border-radius: 11px; background: var(--sunk); margin-bottom: 16px; align-items:center; border: 1px solid var(--line); }
.now.new{ animation: stepin .5s cubic-bezier(.2,.7,.2,1) 1; }
.now .k{ grid-area: k; width: 56px; height: 56px; border-radius: 11px; display:grid; place-items:center; background: var(--s-encours); color: var(--s-on); }
.now.off .k{ background: var(--lamp-off); color: var(--lamp-off-ink); border: 1px solid var(--lamp-off-line); }
.now .k .ic{ width: 28px; height: 28px; stroke-width: 2; }
.now .nl{ grid-area: l; font: 750 .75rem/1.2 var(--f-ui); font-stretch: 78%; letter-spacing: .1em; text-transform: uppercase; color: var(--ink-3); }
.now .a{ grid-area: a; font: 700 1.75rem/1.1 var(--f-ui); font-stretch: 76%; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.now .a small{ font: 500 .875rem/1 var(--f-ui); color: var(--ink-3); margin-left: 10px; letter-spacing: 0; }
.now .b{ grid-area: b; color: var(--ink-2); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.now .at{ grid-area: at; display:grid; justify-items: end; gap: 4px; }
.now .at b{ font: 680 1.75rem/1 var(--f-ui); font-stretch: 72%; color: var(--ink); }
.now .at small{ color: var(--ink-3); font-size: .8125rem; }
.tape-h{ display:flex; justify-content: space-between; padding: 0 0 6px; margin-bottom: 2px; border-bottom: 1px solid var(--line); font: 750 .75rem/1.2 var(--f-ui); font-stretch: 80%; letter-spacing: .09em; text-transform: uppercase; color: var(--ink-3); }''')
# liste compacte : une ligne par étape
sub1('''.tape li{ display:grid; grid-template-columns: 74px 26px minmax(9em, 14em) minmax(0, 1fr); gap: 10px; padding: 7px 0; align-items: center; position:relative; }''',
     '''.tape li{ display:grid; grid-template-columns: 74px 26px minmax(9em, 14em) minmax(0, 1fr); gap: 10px; padding: 3px 0; align-items: center; position:relative; font-size: .875rem; }''')
sub1('''.tape .say .txt{ font-size: 1.0625rem; color: var(--ink); max-width: 70ch; }''',
     '''.tape .say .txt{ font-size: .9375rem; color: var(--ink); max-width: 70ch; }''')
sub1('''.tape .g{ width: 26px; height: 26px; border-radius: 7px;''', '''.tape .g{ width: 22px; height: 22px; justify-self: center; border-radius: 6px;''')
sub1('''  .tape li{ grid-template-columns: 64px 26px minmax(0,1fr); }''',
     '''  .tape li, .tape li.say{ grid-template-columns: 64px 26px minmax(0,1fr); row-gap: 0; padding: 4px 0; }
  .now{ grid-template-columns: 44px minmax(0,1fr); grid-template-areas: "k l" "k a" "b b" "at at"; }
  .now .k{ width: 44px; height: 44px; }
  .now .a, .now .at b{ font-size: 1.375rem; }
  .now .at{ justify-items: start; grid-auto-flow: column; justify-content: start; align-items: baseline; gap: 10px; }''')

# 3. iZy inquiet : l'œil reste un œil (amande grande ouverte, pupille rétrécie)
sub1('''      <circle class="lid" cx="100" cy="100" r="30"/>
      <circle class="pupil" cx="100" cy="102" r="7"/>''',
'''      <path d="M50 102 Q100 50 150 102 Q100 146 50 102Z"/>
      <circle class="pupil" cx="100" cy="100" r="7"/>''')

# 4. Plaques de nuit ramenées à la luminosité des autres voyants
sub1('''.rack-h{ display:flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 9px 14px; background: var(--info-fill); color: var(--info-on); }''',
     '''.rack-h{ display:flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 9px 14px; background: var(--plate, var(--info-fill)); color: var(--plate-on, var(--info-on)); }''')

# 5. Relevé : par semaine sous 900 px
sub1('''  const byDay = {};
  base.slice().sort((a, b) => T(a.createdAt) - T(b.createdAt)).forEach(r => { (byDay[dayKey(T(r.createdAt))] ||= []).push(r); });
  const keys = Object.keys(byDay).sort();
  let prevMon = "";
  $("#releve").innerHTML = keys.map(k => {
    const t = T(byDay[k][0].createdAt), mon = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, month: "short" }).format(t);''',
'''  const byDay = {}, weekly = NARROW.matches;
  const weekKey = t => { const d = new Date(dayKey(t) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  base.slice().sort((a, b) => T(a.createdAt) - T(b.createdAt)).forEach(r => { (byDay[weekly ? weekKey(T(r.createdAt)) : dayKey(T(r.createdAt))] ||= []).push(r); });
  const keys = Object.keys(byDay).sort();
  let prevMon = "";
  $("#releve").classList.toggle("weeks", weekly);
  $("#releve").innerHTML = keys.map(k => {
    const t = weekly ? Date.parse(k + "T12:00:00Z") : T(byDay[k][0].createdAt), mon = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, month: "short" }).format(t);''')
sub1('''    return `<div class="rcol ${k === dayKey(now()) ? "today" : ""} ${hit ? "" : "none"}">''',
     '''    const isNow = weekly ? k === weekKey(now()) : k === dayKey(now());
    return `<div class="rcol ${isNow ? "today" : ""} ${hit ? "" : "none"}">''')
sub1('''  $("#rel-meta").textContent = keys.length + " jours d'activité · les cases éteintes sont hors filtre";''',
     '''  $("#rel-meta").textContent = (weekly ? keys.length + " semaines, colonne datée du lundi" : keys.length + " jours d'activité") + " · les cases éteintes sont hors filtre";''')
sub1('''function renderHist(){''', '''const NARROW = matchMedia("(max-width: 900px)");
NARROW.addEventListener("change", () => renderHist());
function renderHist(){''')
sub1('''  .releve{ gap: 2px; }
  .releve-w{ padding: 12px 10px 8px; }
  .rtiles{ width: 100%; gap: 1px; }
  .rtile{ width: calc(50% - 1px); height: auto; aspect-ratio: 1; border-radius: 3px; }
  .rtile .ic{ width: 72%; height: 72%; stroke-width: 2.6; }''',
'''  .releve{ gap: 6px; }
  .releve-w{ padding: 12px 10px 8px; }
  .releve.weeks .rtiles{ width: 100%; max-width: 86px; gap: 3px; }
  .releve.weeks .rtile{ width: 20px; height: 20px; }
  .releve.weeks .rtile .ic{ width: 14px; height: 14px; }''')

p.write_text(s, encoding="utf-8")
print("passe v3 ok")
