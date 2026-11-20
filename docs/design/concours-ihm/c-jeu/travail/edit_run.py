import pathlib
p = pathlib.Path(__file__).with_name("c_v3_src.html"); s = p.read_text(encoding="utf-8")
def rep(a, b):
    global s
    assert a in s, a[:70]
    s = s.replace(a, b, 1)
rep('''      <div class="pills">${pillsHTML()}</div>
    </section>''', '''      <div class="pills">${pillsHTML()}</div>
      <div class="lastact" id="lastAct" aria-live="off">${lastActHTML()}</div>
    </section>''')
rep('''        <ol class="journal" id="feed" aria-live="polite" aria-relevant="additions">${shown.map((s, i) => stepHTML(s, i, false, i === shown.length - 1)).join("")}</ol>
        ${running ? `<p class="jwait" id="feedWait">${ic("i-clock")}<span>L'agent travaille ; chaque appel d'outil s'inscrit ici.</span></p>` : ""}''', '''        ${running ? `<p class="jwait" id="feedWait">${ic("i-clock")}<span>Plus récent en haut. L'agent travaille ; chaque appel d'outil s'inscrit ici.</span></p>` : ""}
        <ol class="journal" id="feed" aria-live="polite" aria-relevant="additions" reversed>${shown.map((s, i) => stepHTML(s, i, false, i === shown.length - 1)).reverse().join("")}</ol>''')
rep('''    feed.insertAdjacentHTML("beforeend", stepHTML(STEPS[i], i, !RM.matches, true));''', '''    feed.insertAdjacentHTML("afterbegin", stepHTML(STEPS[i], i, !RM.matches, true));
    const la = $("#lastAct"); if (la) { la.innerHTML = lastActHTML(); if (!RM.matches) { la.classList.remove("flash"); void la.offsetWidth; la.classList.add("flash"); } }''')
rep('''function renderRunLive(){''', '''// Dernière action : outil (ou rapport), argument court et âge, affichés dans la barre de mission
function ago(t){
  const s = Math.max(0, Math.round((now() - t) / 1000));
  if (s < 60) return "il y a " + s + " s";
  return "il y a " + Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0");
}
function lastActHTML(){
  const s = STEPS[S.shownSteps - 1];
  if (!s) return "";
  const running = S.live === "EN_COURS";
  const k = running ? "Dernière action" : "Dernière action avant l'arrêt";
  if (s.t === "texte") return `${slot("i-chat")}<div class="la-body"><span class="la-k">${k} · rapport d'agent</span><span class="la-say">« ${esc(s.texte)} »</span></div><span class="la-age" data-ago="${T(s.a)}">${ago(T(s.a))}</span>`;
  const pt = prettyTool(s.nom), f = family(s.nom);
  return `${slot(f.i)}<div class="la-body"><span class="la-k">${k} · ${f.l}</span><span class="la-tool">${esc(pt.short)}${pt.src ? ` <em>· ${esc(pt.src)}</em>` : ""}</span><span class="la-arg" title="${esc(argFull(s))}">${esc(argOf(s))}</span></div><span class="la-age" data-ago="${T(s.a)}">${ago(T(s.a))}</span>`;
}
function renderRunLive(){''')
rep('''  for (const el of $$("[data-rel]")) el.textContent = rel(+el.dataset.rel);''', '''  for (const el of $$("[data-rel]")) el.textContent = rel(+el.dataset.rel);
  if (S.live === "EN_COURS") for (const el of $$("[data-ago]")) el.textContent = ago(+el.dataset.ago);''')
p.write_text(s, encoding="utf-8"); print("ok")
