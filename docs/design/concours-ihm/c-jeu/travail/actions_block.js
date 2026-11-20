/* ---------- Actions : tableau des missions disponibles ---------- */
const RUNNER = {claude: ["i-claude", "Claude"], script: ["i-script", "Script"], "cloud-trigger": ["i-cloud", "Cloud"]};
function lastRunOf(id){ return RUNS.filter(r => r.actionId === id && r.status !== "EN_COURS").sort((a, b) => b.t - a.t)[0]; }
const cdShort = t => rel(t).replace(/^dans /, "");
function recharge(x){
  // Part du temps écoulé entre le dernier déclenchement de la tâche planifiée et le prochain passage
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
  $("#actSub").textContent = `${ACTIONS.length} missions disponibles · ${provs.length} fournisseurs · ${plans.length} planifiées`;
  $("#catalog").innerHTML = provs.map(p => {
    const list = ACTIONS.filter(a => a.provider === p);
    return `<section class="prov" aria-labelledby="pv-${esc(p)}"><div class="prov-h"><h2 id="pv-${esc(p)}">${esc(p)}</h2><span>${list.length} mission${list.length > 1 ? "s" : ""}</span></div>
    <div class="tiles">${list.map(a => {
      const lr = lastRunOf(a.id);
      const run = RUNNER[a.runner] || ["i-claude", a.runner];
      const isLive = a.id === LIVE.actionId && S.live === "EN_COURS";
      const pl = plans.find(x => x.a.id === a.id);
      const last = isLive ? badge("EN_COURS") + " <span>en ce moment</span>"
        : lr ? badge(lr.status) + ` <span>${rel(lr.t)}</span>`
        : a.stateRun ? badge(a.stateRun.status) + ` <span>état lu ${rel(T(a.stateRun.createdAt))}</span>`
        : `<span class="faint">Jamais lancée ici</span>`;
      return `<button class="tile mcard${isLive ? " live" : ""}" type="button" aria-pressed="${S.sel === a.id}" data-act="${esc(a.id)}">
        <span class="mc-top">${slot(run[0])}<span class="t-name">${esc(a.label)}</span></span>
        <span class="mc-team">${run[1]} · ${team(a)}</span>
        <span class="t-meta">${a.params.length ? a.params.map(x => `<span class="pill">${ic("i-param")}${esc(x.name)}</span>`).join("") : `<span class="pill">sans paramètre</span>`}${pl ? `<span class="pill pl">${ic("i-cal")}dans <span data-cdn="${pl.t}">${cdShort(pl.t)}</span></span>` : ""}</span>
        <span class="t-meta mc-foot">${last}</span>
      </button>`;
    }).join("")}</div></section>`;
  }).join("");
}
const PARAM_HINT = {
  cle: "Clé Jira, par exemple IDT-15968",
  besoin: "Le besoin brut, tel qu'il arrive",
  demande: "Ce que vous attendez de l'agent",
  cible: "Ticket ou lot de tickets livrés",
  dossier: "Chemin du dossier de specs",
};
function renderLaunch(){
  const a = ACTIONS.find(x => x.id === S.sel);
  const run = RUNNER[a.runner] || ["i-claude", a.runner];
  const lr = lastRunOf(a.id);
  const pl = planned().find(x => x.a.id === a.id);
  const p = pl ? recharge(pl) : null;
  const fields = a.params.map(p => {
    const id = "p-" + p.name;
    const ctl = p.type === "text"
      ? `<textarea class="input" id="${id}" name="${esc(p.name)}" ${p.required ? "required aria-required=\"true\"" : ""} aria-describedby="${id}-h ${id}-e"></textarea>`
      : `<input class="input" id="${id}" name="${esc(p.name)}" type="text" ${p.pattern ? `data-pattern="${esc(p.pattern)}"` : ""} ${p.required ? "required aria-required=\"true\"" : ""} aria-describedby="${id}-h ${id}-e" autocomplete="off" ${p.type === "path" ? 'spellcheck="false"' : ""}>`;
    return `<div class="field"><label for="${id}">${esc(p.name)}${p.required ? " *" : ""}</label>${ctl}<span class="err" id="${id}-e">${ic("s-PANNE")}<span></span></span><span class="hint" id="${id}-h">${esc(PARAM_HINT[p.name] || p.type)}${p.pattern ? ` · format <span class="mono">${esc(p.pattern)}</span>` : ""}</span></div>`;
  }).join("");
  $("#launch").innerHTML = `<div class="fiche-h"><h2 id="h-launch">Ordre de mission</h2><span>${esc(a.provider)}</span></div>
    <div class="fiche-title">${slot(run[0])}<h3>${esc(a.label)}</h3></div>
    <dl class="kv">
      <dt>Exécutant</dt><dd>${run[1]} · ${team(a)}</dd>
      <dt>Dernier rapport</dt><dd>${lr ? badge(lr.status) + " " + when(lr.t) : a.stateRun ? badge(a.stateRun.status) + " état lu " + when(T(a.stateRun.createdAt)) : "aucun"}</dd>
      <dt>Recharge</dt><dd>${pl ? `prochain passage ${when(pl.t)}${p != null ? segBar(p, 12, "sm") : ""}` : "lancement manuel seulement"}</dd>
    </dl>
    <form id="launchForm" novalidate>
      <h4 class="fiche-sub">${a.params.length ? "Paramètres de mission" : "Paramètres"}</h4>
      ${fields || `<p class="muted">Aucun paramètre : la mission part telle quelle.</p>`}
      ${a.url ? `<p class="muted" style="margin-top:12px">Déclenchement dans le cloud ; le résultat se lit sur <a href="${esc(a.url)}" target="_blank" rel="noopener">l'artefact du brief</a>.</p>` : ""}
      <div class="launch-foot"><button class="btn primary big" type="submit" id="goBtn">${ic("i-bolt")}Lancer la mission</button><span class="faint">ou <span class="kbd">Ctrl Entrée</span></span></div>
    </form>`;
}
function renderSched(){
  const pl = planned();
  const sch = DATA.scheduler;
  $("#schedPanel").innerHTML = `<header class="zh"><h2 id="h-sched">Minuteurs de recharge</h2><span class="count-wrap"><span class="count">${pl.length}</span><span class="unit">missions planifiées</span></span></header>
  ${sch && sch.error ? `<div class="sched-warn">${ic("s-TIMEOUT")}<span>${esc(sch.error)} (${when(T(sch.readAt))}). Les dates ci-dessous viennent de la dernière lecture réussie.</span></div>` : ""}
  <div class="rcards">${pl.map((x, i) => {
    const p = recharge(x);
    const today = dayKey(x.t) === dayKey(now());
    return `<article class="rc${i === 0 ? " soon" : ""}${x.missed ? " miss" : ""}" aria-label="${esc(x.a.label)}">
      <div class="rc-top">${slot(x.cloud ? "i-cloud" : "i-cal")}<div><h3>${esc(x.a.label)}</h3><span>${esc(x.a.provider)}${x.cloud ? " · " + esc(x.a.schedule) : ""}</span></div></div>
      <div class="rc-cd"><b data-cdn="${x.t}">${cdShort(x.t)}</b><span>avant le passage de ${today ? "" : esc(day(x.t)) + " "}${hm(x.t)}</span></div>
      ${segBar(p, 12)}
      <p class="rc-p">${p != null ? `recharge ${Math.round(p * 100)} % depuis le déclenchement du ${esc(day(T(x.a.planned.lastTaskRunAt)))}` : x.cloud ? "planifié dans le cloud : recharge non mesurée" : "aucun déclenchement de la tâche relevé"}</p>
      <div class="rc-foot"><span>Dernier : ${x.last ? badge(x.last.status) + " " + when(T(x.last.at)) : "aucun"}</span>
      ${x.missed ? `<span class="rc-miss">${ic("s-TIMEOUT")}Passage manqué ${esc(when(T(x.missed.at)))} · code <span class="mono">${esc(x.missed.code)}</span></span>` : ""}</div>
    </article>`;
  }).join("")}</div>`;
}
