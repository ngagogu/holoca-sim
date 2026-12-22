// 確率計算の画面
import { t } from "./i18n.js";
import { esc, cardImgHTML, COLORS } from "./data.js";
import { savedDecks, count, validateDeck } from "./deck.js";
import { simulateProb } from "./probcore.js";

const pct = x => (x * 100).toFixed(x < 0.001 && x > 0 ? 3 : 1) + "%";

export class ProbView {
  constructor(el, app) {
    this.el = el; this.app = app;
    this.src = "current"; this.trials = 20000; this.turns = 5; this.freeMull = false;
    this.conds = [{ key: "debut", min: 2, by: 0 }];
    this.result = null;
  }
  onDB() { this.result = null; this.render(); }
  onLang() { this.render(); }
  onDeck() { this.result = null; if (!this.el.hidden) this.render(); }
  show() { this.render(); }

  deck() {
    if (this.src === "current") return this.app.deck;
    const x = savedDecks().find(d => d.id === this.src);
    return x ? x.deck : this.app.deck;
  }

  targets(d) {
    const db = this.app.db;
    const out = [["debut", t("g_debut")], ["1st", t("g_1st")], ["2nd", t("g_2nd")], ["spot", t("g_spot")], ["buzz", t("g_buzz")], ["support", t("g_support")], ["limited", t("g_limited")]];
    const names = [...new Set(Object.keys(d.main).map(no => (db.get(no) || {}).name).filter(Boolean))];
    names.forEach(n => out.push(["name:" + n, t("g_name", n)]));
    Object.keys(d.main).forEach(no => { const c = db.get(no); out.push(["no:" + no, `${no} ${c ? c.name : ""}${c && c.bloom ? " (" + c.bloom + ")" : ""}`]); });
    COLORS.forEach(c => out.push(["cheer:" + c, t("g_cheer", t(c))]));
    return out;
  }

  render() {
    const db = this.app.db;
    if (!db) { this.el.innerHTML = ""; return; }
    const saved = savedDecks().filter(x => (x.edition || "ja") === this.app.edition);
    const d = this.deck();
    const tg = this.targets(d);
    const turnOpts = sel => Array.from({ length: this.turns + 1 }, (_, i) => `<option value="${i}"${i === sel ? " selected" : ""}>${esc(t("turnN", i))}</option>`).join("");
    const issues = validateDeck(db, d);
    this.el.innerHTML = `<h2 class="pg-title">${esc(t("tab_prob"))}</h2>
      <div class="row wrap">
        <label>${esc(t("probDeck"))} <select id="psrc"><option value="current"${this.src === "current" ? " selected" : ""}>${esc(d === this.app.deck ? (this.app.deck.name || t("deck")) : t("deck"))}</option>${saved.map(x => `<option value="${esc(x.id)}"${this.src === x.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
        <label>${esc(t("trials"))} <select id="ptr">${[5000, 20000, 100000].map(n => `<option${n === this.trials ? " selected" : ""}>${n}</option>`).join("")}</select></label>
        <label>${esc(t("byTurn"))} <select id="pturns">${[3, 5, 8, 10].map(n => `<option${n === this.turns ? " selected" : ""}>${n}</option>`).join("")}</select></label>
        <label class="chk"><input id="pfree" type="checkbox"${this.freeMull ? " checked" : ""}>${esc(t("freeMull"))}</label>
      </div>
      ${count(d.main) ? (issues.length ? `<p class="ng small">⚠ ${issues.map(esc).join(" / ")}</p>` : "") : `<p class="ng">${esc(t("needDeck"))}</p>`}
      <h3>${esc(t("condTitle"))}</h3>
      <div class="scroll-x"><table class="tbl conds"><tr><th>${esc(t("target"))}</th><th>${esc(t("minCount"))}</th><th>${esc(t("byTurn"))}</th><th>%</th><th></th></tr>
      ${this.conds.map((c, i) => `<tr data-i="${i}">
        <td><select class="ck">${tg.map(([k, l]) => `<option value="${esc(k)}"${k === c.key ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></td>
        <td><input class="cm num" type="number" min="1" max="20" value="${c.min}"></td>
        <td><select class="cb">${turnOpts(Math.min(c.by, this.turns))}</select></td>
        <td><b>${this.result ? pct(this.result.conds[i]) : "-"}</b></td>
        <td><button class="small cdel">×</button></td></tr>`).join("")}
      </table></div>
      <div class="row"><button id="padd" class="small">${esc(t("addCond"))}</button><button id="prun" ${count(d.main) ? "" : "disabled"}>${esc(t("run"))}</button></div>
      <div id="pres"></div>`;
    const q = s => this.el.querySelector(s);
    q("#psrc").addEventListener("change", e => { this.src = e.target.value; this.result = null; this.render(); });
    q("#ptr").addEventListener("change", e => { this.trials = +e.target.value; });
    q("#pturns").addEventListener("change", e => { this.turns = +e.target.value; this.result = null; this.render(); });
    q("#pfree").addEventListener("change", e => { this.freeMull = e.target.checked; });
    this.el.querySelectorAll("tr[data-i]").forEach(tr => {
      const c = this.conds[+tr.dataset.i];
      tr.querySelector(".ck").addEventListener("change", e => { c.key = e.target.value; });
      tr.querySelector(".cm").addEventListener("change", e => { c.min = Math.max(1, +e.target.value || 1); });
      tr.querySelector(".cb").addEventListener("change", e => { c.by = +e.target.value; });
      tr.querySelector(".cdel").addEventListener("click", () => { this.conds.splice(+tr.dataset.i, 1); this.result = null; this.render(); });
    });
    q("#padd").addEventListener("click", () => { this.conds.push({ key: "debut", min: 1, by: Math.min(1, this.turns) }); this.result = null; this.render(); });
    q("#prun").addEventListener("click", () => this.run());
    if (this.result) this.renderResult();
  }

  run() {
    const db = this.app.db, d = this.deck();
    const conds = this.conds.map(c => c.key.startsWith("cheer:") ? { key: c.key, cheer: c.key.slice(6), min: c.min, by: c.by } : { key: c.key, min: c.min, by: c.by });
    this.el.querySelector("#prun").disabled = true;
    setTimeout(() => {
      this.result = simulateProb(db, d, { trials: this.trials, turns: this.turns, conds, freeMull: this.freeMull });
      this.render();
    }, 20);
  }

  renderResult() {
    const db = this.app.db, r = this.result;
    const rows = Object.keys(r.cardTable).sort((a, b) => (this.deck().main[b] || 0) - (this.deck().main[a] || 0) || a.localeCompare(b));
    this.el.querySelector("#pres").innerHTML = `
      <h3>${esc(t("openingTitle"))}</h3>
      <table class="tbl"><tr><th></th><th>${esc(t("exact"))}</th><th>${esc(t("sim"))}</th></tr>
        <tr><td>${esc(t("pNoDebut"))}</td><td>${pct(r.pNoDebutExact)}</td><td>${pct(r.pNoDebut)}</td></tr>
        <tr><td>${esc(t("expMull"))}</td><td></td><td>${r.expMull.toFixed(3)}</td></tr>
        <tr><td>${esc(t("pLose6"))}</td><td></td><td>${pct(r.pLose6)}</td></tr>
      </table>
      <h3>${esc(t("cardTableTitle"))}</h3>
      <p class="muted small">${esc(t("sim"))}（${esc(t("exact"))}）</p>
      <div class="scroll-x"><table class="tbl prob"><tr><th></th><th>#</th>${Array.from({ length: r.turns + 1 }, (_, i) => `<th>${esc(t("turnN", i))}</th>`).join("")}</tr>
      ${rows.map(no => { const c = db.get(no); return `<tr><td class="pc-name"><span class="mini">${cardImgHTML(db, no)}</span>${esc(c ? c.name : no)}<small> ${esc(no)}${c && c.bloom ? " " + esc(c.bloom) : ""}</small></td><td>${this.deck().main[no]}</td>${r.cardTable[no].map((p, i) => `<td style="--p:${p}" class="heat">${pct(p)}<small>（${pct(r.exactCard[no][i])}）</small></td>`).join("")}</tr>`; }).join("")}
      </table></div>`;
    this.el.querySelectorAll("#pres .mini").forEach(m => m.addEventListener("click", e => { const c = e.target.closest(".cimg"); if (c) this.app.showCard(c.dataset.no); }));
  }
}
