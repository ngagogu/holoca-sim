// カードリスト：全カードを探して、押すと詳しく見られる（デッキには入れない）
import { t } from "./i18n.js";
import { esc, cardImgHTML, prodLabel } from "./data.js";
import { DeckView } from "./deck.js";

const PAGE = 120;

export class CardsView extends DeckView {
  constructor(el, app) {
    super(el, app);
    this.f.kind = "";
  }
  // 開いたときに描く（ほかの画面の読み込みを重くしないため）
  onDB() { this.limit = PAGE; if (!this.el.hidden) this.render(); else { this._stale = true; this.el.innerHTML = ""; } }
  onLang() { if (!this.el.hidden) this.render(); else this._stale = true; }
  onDeck() {}
  show() { if (this.app.db && (this._stale || !this.el.querySelector("#dgrid"))) { this._stale = false; this.render(); } }
  renderGuide() {}
  renderDeck() {}
  render() {
    const db = this.app.db;
    if (!db) { this.el.innerHTML = ""; return; }
    const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`;
    const prods = [...db.products].filter(p => p.count).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    this.el.innerHTML = `
    <div class="pane search cardlist">
      <div class="cl-head"><h2 class="pg-title">${esc(t("tab_cards"))}</h2><span class="muted small">${esc(t("cl_sub"))}</span></div>
      <div class="segs" id="dsegs"></div>
      <div class="filters">
        <input id="dq" type="search" placeholder="${esc(t("search"))}" value="${esc(this.f.q)}">
        <div class="colbtns" id="dcolors">${this.colorBtnsHTML()}</div>
        <select id="dset">${opt("", t("allSets"), this.f.set)}${prods.map(p => opt(p.code, prodLabel(p), this.f.set)).join("")}</select>
      </div>
      <p class="muted small" id="dhint"></p>
      <div id="dgrid" class="grid"></div>
      <div class="center"><button id="dmore" class="moreb" hidden>${esc(t("more"))}</button></div>
    </div>`;
    const on = (id, ev, fn) => this.el.querySelector("#" + id).addEventListener(ev, fn);
    let timer;
    on("dq", "input", e => { clearTimeout(timer); timer = setTimeout(() => { this.f.q = e.target.value; this.limit = PAGE; this.renderGrid(); }, 200); });
    on("dset", "change", e => { this.f.set = e.target.value; this.limit = PAGE; this.renderGrid(); });
    this.el.querySelector("#dcolors").addEventListener("click", e => {
      const b = e.target.closest("button[data-c]"); if (!b) return;
      const c = b.dataset.c, f = this.f;
      f.colors = !c ? [] : f.colors.includes(c) ? f.colors.filter(x => x !== c) : [...f.colors, c];
      this.el.querySelector("#dcolors").innerHTML = this.colorBtnsHTML();
      this.limit = PAGE; this.renderGrid();
    });
    on("dmore", "click", () => { this.limit += PAGE; this.renderGrid(); });
    on("dsegs", "click", e => {
      const b = e.target.closest("button[data-k]"); if (!b) return;
      const k = b.dataset.k, v = b.dataset.v;
      if (k === "kind") { this.f.kind = v; this.f.bloom = ""; this.f.lim = ""; this.f.sub = ""; }
      else this.f[k] = this.f[k] === v && v ? "" : v;
      this.limit = PAGE; this.renderSegs(); this.renderGrid();
    });
    this.el.querySelector("#dgrid").addEventListener("click", e => {
      const tile = e.target.closest(".tile"); if (tile) this.app.showCard(tile.dataset.no);
    });
    this.renderSegs();
    this.renderGrid();
  }
  renderGrid() {
    const db = this.app.db; if (!db) return;
    const grid = this.el.querySelector("#dgrid"); if (!grid) return;
    const list = this.list();
    this.el.querySelector("#dhint").textContent = `${t("results", list.length)}｜${t("cl_hint")}`;
    grid.innerHTML = list.slice(0, this.limit).map(c => `<button type="button" class="tile cl" data-no="${esc(c.no)}" title="${esc(c.name)}">${cardImgHTML(db, c.no)}</button>`).join("");
    const mb = this.el.querySelector("#dmore");
    mb.hidden = list.length <= this.limit;
    mb.textContent = t("moreRest", list.length - this.limit);
    if (!this._obs && "IntersectionObserver" in window) {
      this._obs = new IntersectionObserver(es => {
        if (es.some(e => e.isIntersecting) && !mb.hidden && this.el.offsetParent !== null) { mb.textContent = t("moreLoading"); this.limit += PAGE; this.renderGrid(); }
      }, { rootMargin: "300px 0px" });
    }
    if (this._obs && this._obsEl !== mb) { this._obs.disconnect(); this._obs.observe(mb); this._obsEl = mb; }
  }
}
