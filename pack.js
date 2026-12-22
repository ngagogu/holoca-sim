// パック開封シミュレーター
import { t } from "./i18n.js";
import { esc, cardImgHTML, loadRates, rareRank, RARE_ORDER, prodLabel } from "./data.js";
import { buildPools, openPack, effectiveRates } from "./packcore.js";

const HIT = new Set(["SEC", "OUR", "UR", "HR", "SY", "SR", "S", "OSR", "RR"]);

export class PackView {
  constructor(el, app) {
    this.el = el; this.app = app;
    this.set = null; this.opened = []; this.packs = 0; this.tally = {}; this.hitsOnly = false; this.rates = null;
  }
  onDB() { this.set = null; this.reset(); this.render(); }
  onLang() { this.render(); }
  show() { if (!this.rates) loadRates().then(r => { this.allRates = r; this.render(); }); }
  reset() { this.opened = []; this.packs = 0; this.tally = {}; this.hits = []; }

  boosters() {
    const db = this.app.db;
    return db.products.filter(p => p.count && (p.cat || "").toUpperCase().includes("BOOSTER")).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }
  myRates() {
    const r = effectiveRates(this.allRates || { default: {} }, this.set);
    try { const ov = JSON.parse(localStorage.getItem("hs.rates." + this.set) || "null"); if (ov) Object.assign(r.hits, ov.hits || {}); } catch {}
    return r;
  }

  render() {
    const db = this.app.db;
    if (!db) { this.el.innerHTML = ""; return; }
    if (!this.allRates) { this.show(); }
    const bs = this.boosters();
    if (!bs.length) { this.el.innerHTML = `<p>${esc(t("noBooster"))}</p>`; return; }
    if (!this.set || !bs.some(b => b.code === this.set)) this.set = bs[0].code;
    const pools = buildPools(db.prints, this.set);
    const rates = this.myRates();
    const rares = Object.keys(pools).sort((a, b) => rareRank(a) - rareRank(b));
    this.el.innerHTML = `<h2 class="pg-title">${esc(t("tab_pack"))}</h2>
      <div class="row wrap">
        <label>${esc(t("packSet"))} <select id="pset">${bs.map(b => `<option value="${esc(b.code)}"${b.code === this.set ? " selected" : ""}>${esc(prodLabel(b))}</option>`).join("")}</select></label>
        <button id="p1">${esc(t("open1"))}</button>
        <button id="pbox">${esc(t("openBox"))}</button>
        <label>${esc(t("openN"))} <input id="pn" type="number" min="1" max="100" value="10" class="num"></label><button id="pnb" class="small">▶</button>
        <button id="preset" class="small">${esc(t("reset"))}</button>
        <label class="chk"><input id="phits" type="checkbox"${this.hitsOnly ? " checked" : ""}>${esc(t("hitsOnly"))}</label>
      </div>
      <p class="muted small">${esc(t("rateNote"))}</p>
      <p><b>${esc(t("packsOpened", this.packs))}</b>${this.packs ? `（${(this.packs / (rates.packsPerBox || 12)).toFixed(1)} BOX）` : ""}</p>
      <div id="popened" class="packs"></div>
      <h3>${esc(t("collection"))}</h3>
      <div id="phitlist" class="grid small-grid"></div>
      <details class="rates"><summary>${esc(t("rateEdit"))}</summary>
        <table class="tbl"><tr><th>${esc(t("rarity"))}</th><th>${esc(t("perBox"))}</th><th>${esc(t("got"))}</th><th>/BOX</th><th>#</th></tr>
        ${rares.map(r => {
          const isHit = r in (rates.hits || {});
          const slotW = (rates.slots || []).find(s => r in s.pick);
          const exp = isHit ? rates.hits[r] : slotW ? estimateSlot(rates, r) : "-";
          return `<tr><td><span class="rbadge r-${esc(r)}">${esc(r)}</span></td><td>${isHit ? `<input data-r="${esc(r)}" class="num rate" type="number" step="0.01" min="0" value="${exp}">` : esc(typeof exp === "number" ? exp.toFixed(2) : exp)}</td><td>${this.tally[r] || 0}</td><td>${this.packs ? ((this.tally[r] || 0) / this.packs * (rates.packsPerBox || 12)).toFixed(2) : "-"}</td><td>${pools[r].length}</td></tr>`;
        }).join("")}
        </table>
        <button id="prr" class="small">${esc(t("rateReset"))}</button>
      </details>`;
    const q = s => this.el.querySelector(s);
    q("#pset").addEventListener("change", e => { this.set = e.target.value; this.reset(); this.render(); });
    q("#p1").addEventListener("click", () => this.open(1));
    q("#pbox").addEventListener("click", () => this.open(rates.packsPerBox || 12));
    q("#pnb").addEventListener("click", () => this.open((rates.packsPerBox || 12) * Math.min(100, Math.max(1, parseInt(q("#pn").value, 10) || 1))));
    q("#preset").addEventListener("click", () => { this.reset(); this.render(); });
    q("#phits").addEventListener("change", e => { this.hitsOnly = e.target.checked; this.renderOpened(); });
    this.el.querySelectorAll("input.rate").forEach(inp => inp.addEventListener("change", () => {
      const hits = {};
      this.el.querySelectorAll("input.rate").forEach(x => { hits[x.dataset.r] = Math.max(0, parseFloat(x.value) || 0); });
      try { localStorage.setItem("hs.rates." + this.set, JSON.stringify({ hits })); } catch {}
    }));
    q("#prr").addEventListener("click", () => { try { localStorage.removeItem("hs.rates." + this.set); } catch {} this.render(); });
    const showCard = e => { const c = e.target.closest(".cimg"); if (c) this.app.showCard(c.dataset.no); };
    q("#popened").addEventListener("click", showCard);
    q("#phitlist").addEventListener("click", showCard);
    this.renderOpened();
  }

  open(n) {
    const db = this.app.db;
    const pools = buildPools(db.prints, this.set);
    const rates = this.myRates();
    this.opened = [];
    for (let i = 0; i < n; i++) {
      const pack = openPack(pools, rates);
      this.opened.push(pack);
      for (const c of pack) {
        this.tally[c.rare] = (this.tally[c.rare] || 0) + 1;
        if (HIT.has(c.rare) && c.rare !== "RR") this.hits.push(c);
      }
    }
    this.packs += n;
    this.render();
  }

  renderOpened() {
    const db = this.app.db;
    const box = this.el.querySelector("#popened");
    const single = this.opened.length === 1;
    box.innerHTML = this.opened.map((pack, i) => {
      const cards = [...pack].sort((a, b) => rareRank(a.rare) - rareRank(b.rare));
      const shown = this.hitsOnly ? cards.filter(c => HIT.has(c.rare)) : cards;
      if (this.hitsOnly && !shown.length) return "";
      return `<div class="pack ${single ? "big" : ""}"><div class="pk-h">#${i + 1}</div><div class="pk-c">${shown.map((c, k) =>
        `<div class="pc flip ${HIT.has(c.rare) ? "hit" : ""}" style="--d:${single ? k * 0.12 : 0}s">${cardImgHTML(db, c.no, { print: c })}<span class="rbadge r-${esc(c.rare)}">${esc(c.rare)}</span></div>`).join("")}</div></div>`;
    }).join("");
    const order = r => RARE_ORDER.indexOf(r);
    const hits = [...this.hits].sort((a, b) => order(a.rare) - order(b.rare));
    const seen = new Map();
    for (const h of hits) { const k = h.img; seen.set(k, { c: h, n: (seen.get(k)?.n || 0) + 1 }); }
    this.el.querySelector("#phitlist").innerHTML = [...seen.values()].map(({ c, n }) => `<div class="tile">${cardImgHTML(db, c.no, { print: c })}<span class="rbadge r-${esc(c.rare)}">${esc(c.rare)}</span>${n > 1 ? `<span class="cnt">${n}</span>` : ""}</div>`).join("");
  }
}

function estimateSlot(rates, r) {
  let v = 0;
  for (const s of rates.slots || []) {
    const tot = Object.values(s.pick).reduce((a, b) => a + b, 0);
    if (r in s.pick) v += s.count * s.pick[r] / tot * (rates.packsPerBox || 12);
  }
  return v;
}
