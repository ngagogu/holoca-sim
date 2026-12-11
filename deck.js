// デッキ構築
import { t } from "./i18n.js";
import { esc, cardImgHTML, colorDots, typeLabel, BLOOMS, COLORS, RESTRICTED } from "./data.js";

export function emptyDeck() { return { name: "", oshi: null, main: {}, cheer: {} }; }
export function count(obj) { return Object.values(obj || {}).reduce((s, n) => s + n, 0); }

// デッキコード：v1~版~推し~メイン（番号*枚数 をドット区切り）~エール
export function encodeDeck(d, edition) {
  const part = o => Object.entries(o || {}).filter(([, n]) => n > 0).map(([no, n]) => `${no}*${n}`).join(".");
  return ["v1", edition || d.edition || "ja", d.oshi || "", part(d.main), part(d.cheer), encodeURIComponent(d.name || "")].join("~");
}
export function decodeDeck(str) {
  try {
    str = String(str).trim();
    const m = str.match(/deck=([^&\s]+)/);
    if (m) str = decodeURIComponent(m[1]);
    const [v, ed, oshi, main, cheer, name] = str.split("~");
    if (v !== "v1") return null;
    const part = s => Object.fromEntries((s || "").split(".").filter(Boolean).map(x => { const [no, n] = x.split("*"); return [no, Math.max(0, parseInt(n, 10) || 0)]; }));
    return { edition: ed === "en" ? "en" : "ja", oshi: oshi || null, main: part(main), cheer: part(cheer), name: decodeURIComponent(name || "") };
  } catch { return null; }
}

export function validateDeck(db, d) {
  const msg = [];
  if (!d.oshi || !db.get(d.oshi) || db.get(d.oshi).type !== "oshi") msg.push(t("v_oshi"));
  const nm = count(d.main), nc = count(d.cheer);
  if (nm !== 50) msg.push(t("v_main", nm));
  if (nc !== 20) msg.push(t("v_cheer", nc));
  for (const [no, n] of Object.entries(d.main)) {
    const c = db.get(no); if (!c) continue;
    if (RESTRICTED[no] !== undefined && n > RESTRICTED[no]) msg.push(t("v_restricted", c.name, RESTRICTED[no]));
    else if (n > 4 && !c.any) msg.push(t("v_four", c.name));
  }
  if (nm && !Object.keys(d.main).some(no => { const c = db.get(no); return c && c.type === "holomem" && c.bloom === "Debut"; })) msg.push(t("v_debut"));
  return msg;
}
export function isLegal(db, d) { return validateDeck(db, d).length === 0; }

// 保存（ブラウザ内）
const KEY = "hs.decks";
export function savedDecks() { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } }
function writeSaved(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {} }

/** 収録弾（スタートデッキ推奨）からルールどおりのデッキを自動で組む */
export function autoDeck(db, code) {
  const nos = db.cards.filter(c => (db.cardSets.get(c.no) || new Set()).has(code)).map(c => c.no);
  const cards = nos.map(no => db.get(no));
  const oshi = cards.find(c => c.type === "oshi") || db.cards.find(c => c.type === "oshi");
  if (!oshi) return null;
  const cols = new Set(oshi.color || []);
  const fit = c => !(c.color || []).length || (c.color || []).some(x => cols.has(x));
  const mem = cards.filter(c => c.type === "holomem");
  const sup = cards.filter(c => c.type === "support");
  const order = [...mem.filter(c => c.bloom === "Debut"), ...mem.filter(c => c.bloom !== "Debut").sort((a, b) => fit(b) - fit(a)), ...sup];
  const main = {};
  let n = 0;
  // Debut → 1st/2nd → サポートの順に4枚ずつ
  for (const c of order) {
    if (n >= 50) break;
    const cap = RESTRICTED[c.no] ?? 4;
    const add = Math.min(cap - (main[c.no] || 0), 50 - n);
    if (add > 0) { main[c.no] = (main[c.no] || 0) + add; n += add; }
  }
  if (n < 50) {  // 足りなければ Debut を何枚でも入れられるカードなどで埋める
    const filler = db.cards.filter(c => c.type === "holomem" && c.bloom === "Debut" && fit(c));
    for (const c of filler) { if (n >= 50) break; const cap = c.any ? 50 : 4; const add = Math.min(cap - (main[c.no] || 0), 50 - n); if (add > 0) { main[c.no] = (main[c.no] || 0) + add; n += add; } }
  }
  const cheers = db.cards.filter(c => c.type === "cheer" && (c.color || []).some(x => cols.has(x)) && db.basePrint(c.no) && db.basePrint(c.no).rare === "C");
  const cheer = {};
  if (cheers.length) cheers.forEach((c, i) => { cheer[c.no] = Math.floor(20 / cheers.length) + (i < 20 % cheers.length ? 1 : 0); });
  const prod = db.productByCode.get(code);
  return { name: (prod ? prod.name : code), oshi: oshi.no, main, cheer };
}

const PAGE = 120;

export class DeckView {
  constructor(el, app) {
    this.el = el; this.app = app;
    this.f = { q: "", type: "", color: "", bloom: "", set: "", text: false };
    this.limit = PAGE;
    this.el.innerHTML = "";
  }
  onDB() { this.limit = PAGE; this.render(); }
  onLang() { this.render(); }
  onDeck() { this.renderDeck(); this.renderGrid(); }
  show() {}

  render() {
    const db = this.app.db;
    if (!db) { this.el.innerHTML = ""; return; }
    const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`;
    const types = [["", t("allTypes")], ["oshi", t("oshi")], ["holomem", t("holomem")], ["buzz", t("buzz")], ["support", t("support")],
      ...["item", "event", "tool", "mascot", "fan", "staff"].map(s => ["sub_" + s, "　" + t("sub_" + s)]), ["cheer", t("cheer")]];
    const prods = [...db.products].filter(p => p.count).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    this.el.innerHTML = `
    <div class="deckwrap">
      <div class="pane search">
        <div class="filters">
          <input id="dq" type="search" placeholder="${esc(t("search"))}" value="${esc(this.f.q)}">
          <label class="chk"><input id="dtext" type="checkbox"${this.f.text ? " checked" : ""}>${esc(t("textSearch"))}</label>
          <select id="dtype">${types.map(([v, l]) => opt(v, l, this.f.type)).join("")}</select>
          <select id="dcolor">${opt("", t("allColors"), this.f.color)}${COLORS.map(c => opt(c, t(c), this.f.color)).join("")}${opt("colorless", t("colorless"), this.f.color)}</select>
          <select id="dbloom">${opt("", t("allBloom"), this.f.bloom)}${BLOOMS.map(b => opt(b, b, this.f.bloom)).join("")}</select>
          <select id="dset">${opt("", t("allSets"), this.f.set)}${prods.map(p => opt(p.code, `${p.code}｜${p.name}`, this.f.set)).join("")}</select>
        </div>
        <p class="muted small" id="dhint"></p>
        <div id="dgrid" class="grid"></div>
        <div class="center"><button id="dmore" class="small" hidden>${esc(t("more"))}</button></div>
      </div>
      <div class="pane deckpane" id="dpane"></div>
    </div>`;
    const on = (id, ev, fn) => this.el.querySelector("#" + id).addEventListener(ev, fn);
    let timer;
    on("dq", "input", e => { clearTimeout(timer); timer = setTimeout(() => { this.f.q = e.target.value; this.limit = PAGE; this.renderGrid(); }, 200); });
    on("dtext", "change", e => { this.f.text = e.target.checked; this.renderGrid(); });
    for (const [id, k] of [["dtype", "type"], ["dcolor", "color"], ["dbloom", "bloom"], ["dset", "set"]]) on(id, "change", e => { this.f[k] = e.target.value; this.limit = PAGE; this.renderGrid(); });
    on("dmore", "click", () => { this.limit += PAGE; this.renderGrid(); });
    const grid = this.el.querySelector("#dgrid");
    grid.addEventListener("click", e => {
      const info = e.target.closest(".info-btn");
      const tile = e.target.closest(".tile");
      if (!tile) return;
      if (info) { this.app.showCard(tile.dataset.no); return; }
      this.add(tile.dataset.no, 1);
    });
    grid.addEventListener("contextmenu", e => { const tile = e.target.closest(".tile"); if (tile) { e.preventDefault(); this.app.showCard(tile.dataset.no); } });
    this.renderGrid();
    this.renderDeck();
  }

  inDeck(no) { const d = this.app.deck; return (d.oshi === no ? 1 : 0) + (d.main[no] || 0) + (d.cheer[no] || 0); }

  renderGrid() {
    const db = this.app.db; if (!db) return;
    const grid = this.el.querySelector("#dgrid"); if (!grid) return;
    const list = db.search(this.f);
    this.el.querySelector("#dhint").textContent = `${t("results", list.length)}｜${t("clickAdd")}`;
    grid.innerHTML = list.slice(0, this.limit).map(c => {
      const n = this.inDeck(c.no);
      return `<div class="tile" data-no="${esc(c.no)}" title="${esc(c.name)}">${cardImgHTML(db, c.no)}${n ? `<span class="cnt">${n}</span>` : ""}<button class="info-btn" aria-label="info">i</button></div>`;
    }).join("");
    this.el.querySelector("#dmore").hidden = list.length <= this.limit;
  }

  add(no, n) {
    const db = this.app.db, c = db.get(no), d = this.app.deck;
    if (!c) return;
    if (c.type === "oshi") d.oshi = n > 0 ? no : (d.oshi === no ? null : d.oshi);
    else {
      const box = c.type === "cheer" ? d.cheer : d.main;
      box[no] = Math.max(0, (box[no] || 0) + n);
      if (!box[no]) delete box[no];
    }
    this.renderDeck(); this.renderGrid();
  }

  renderDeck() {
    const db = this.app.db, d = this.app.deck, pane = this.el.querySelector("#dpane");
    if (!db || !pane) return;
    const saved = savedDecks().filter(x => (x.edition || "ja") === this.app.edition);
    const row = (no, n, zone) => {
      const c = db.get(no);
      const sub = c ? (c.type === "holomem" ? `${c.bloom || ""}${c.buzz ? " Buzz" : ""} HP${c.hp || ""}` : typeLabel(c)) : "";
      return `<li data-no="${esc(no)}" data-zone="${zone}"><span class="mini">${cardImgHTML(db, no)}</span><span class="nm"><a href="#" class="cn">${esc(c ? c.name : no)}</a><small>${esc(no)}｜${esc(sub)} ${c ? colorDots(c.color) : ""}</small></span><span class="qty"><button class="small minus">−</button><b>${n}</b><button class="small plus">＋</button></span></li>`;
    };
    const byBloom = no => { const c = db.get(no) || {}; return c.type === "holomem" ? (BLOOMS.indexOf(c.bloom) + (c.buzz ? 0.5 : 0)) : c.type === "support" ? 10 : 20; };
    const mainList = Object.entries(d.main).sort((a, b) => byBloom(a[0]) - byBloom(b[0]) || a[0].localeCompare(b[0]));
    const msgs = validateDeck(db, d);
    pane.innerHTML = `
      <div class="row wrap">
        <input id="dname" placeholder="${esc(t("deckName"))}" value="${esc(d.name || "")}">
        <button id="dsave" class="small">${esc(t("saveDeck"))}</button>
        <button id="dnew" class="small">${esc(t("newDeck"))}</button>
      </div>
      <div class="row wrap">
        <select id="dsaved"><option value="">${esc(t("savedDecks"))}（${saved.length}）</option>${saved.map(x => `<option value="${esc(x.id)}">${esc(x.name || x.id)}</option>`).join("")}</select>
        <button id="ddel" class="small">${esc(t("deleteDeck"))}</button>
      </div>
      <h3>${esc(t("oshiSlot"))}</h3>
      <ul class="dlist">${d.oshi ? row(d.oshi, 1, "oshi") : `<li class="muted">${esc(t("empty"))}</li>`}</ul>
      <h3>${esc(t("mainDeck"))} <span class="${count(d.main) === 50 ? "okc" : "ngc"}">${count(d.main)}/50</span></h3>
      <ul class="dlist">${mainList.map(([no, n]) => row(no, n, "main")).join("")}</ul>
      <h3>${esc(t("cheerDeck"))} <span class="${count(d.cheer) === 20 ? "okc" : "ngc"}">${count(d.cheer)}/20</span></h3>
      <ul class="dlist">${Object.entries(d.cheer).map(([no, n]) => row(no, n, "cheer")).join("")}</ul>
      <div class="valid ${msgs.length ? "ng" : "ok"}">${msgs.length ? msgs.map(m => `<div>⚠ ${esc(m)}</div>`).join("") : `✓ ${esc(t("v_ok"))}`}</div>
      <div class="row wrap">
        <button id="dshare" class="small">${esc(t("shareUrl"))}</button>
        <button id="dcode" class="small">${esc(t("copyCode"))}</button>
        <button id="dimport" class="small">${esc(t("importCode"))}</button>
        <button id="dtextout" class="small">${esc(t("textList"))}</button>
        <button id="dauto" class="small">${esc(t("autoDeck"))}</button>
      </div>
      <div class="row wrap">
        <button id="goProb">${esc(t("useInProb"))}</button>
        <button id="goSolo">${esc(t("useInSolo"))}</button>
        <button id="goBattle">${esc(t("useInBattle"))}</button>
      </div>`;
    const on = (id, fn) => pane.querySelector("#" + id).addEventListener("click", fn);
    pane.querySelector("#dname").addEventListener("input", e => { d.name = e.target.value; });
    pane.querySelectorAll(".dlist li[data-no]").forEach(li => {
      const no = li.dataset.no;
      li.querySelector(".cn").addEventListener("click", e => { e.preventDefault(); this.app.showCard(no); });
      li.querySelector(".mini").addEventListener("click", () => this.app.showCard(no));
      li.querySelector(".minus").addEventListener("click", () => this.add(no, -1));
      li.querySelector(".plus").addEventListener("click", () => this.add(no, 1));
    });
    on("dsave", () => {
      const list = savedDecks();
      const id = d.id || ("d" + Date.now());
      d.id = id;
      const entry = { id, name: d.name || id, edition: this.app.edition, deck: JSON.parse(JSON.stringify(d)) };
      const i = list.findIndex(x => x.id === id);
      if (i >= 0) list[i] = entry; else list.push(entry);
      writeSaved(list);
      this.app.toast("✓ " + (d.name || id));
      this.renderDeck();
    });
    on("dnew", () => { this.app.setDeck(emptyDeck()); });
    pane.querySelector("#dsaved").addEventListener("change", e => {
      const x = savedDecks().find(y => y.id === e.target.value);
      if (x) this.app.setDeck(Object.assign(emptyDeck(), JSON.parse(JSON.stringify(x.deck)), { id: x.id }));
    });
    on("ddel", () => {
      const sel = pane.querySelector("#dsaved").value || d.id;
      if (!sel) return;
      writeSaved(savedDecks().filter(x => x.id !== sel));
      if (d.id === sel) delete d.id;
      this.renderDeck();
    });
    const code = () => encodeDeck(d, this.app.edition);
    const copy = s => (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(() => this.app.toast(t("copied")), () => this.app.modal(`<textarea class="code" readonly>${esc(s)}</textarea>`));
    on("dshare", () => copy(location.origin + location.pathname + "#deck=" + encodeURIComponent(code())));
    on("dcode", () => copy(code()));
    on("dimport", () => {
      this.app.modal(`<p>${esc(t("importPrompt"))}</p><textarea id="impt" class="code"></textarea><p><button id="impok">${esc(t("ok"))}</button></p>`, body => {
        body.querySelector("#impok").addEventListener("click", () => {
          const x = decodeDeck(body.querySelector("#impt").value);
          if (!x) { this.app.toast(t("importBad")); return; }
          this.app.closeModal();
          if (x.edition !== this.app.edition) { document.getElementById("edition").value = x.edition; document.getElementById("edition").dispatchEvent(new Event("change")); }
          this.app.setDeck(Object.assign(emptyDeck(), x));
        });
      });
    });
    on("dtextout", () => {
      const lines = [];
      const nm = no => (db.get(no) || {}).name || no;
      lines.push(`# ${d.name || ""}`, `${t("oshiSlot")}: ${d.oshi ? nm(d.oshi) + " (" + d.oshi + ")" : "-"}`, "", `## ${t("mainDeck")} ${count(d.main)}`);
      for (const [no, n] of mainList) lines.push(`${n} × ${nm(no)} (${no})`);
      lines.push("", `## ${t("cheerDeck")} ${count(d.cheer)}`);
      for (const [no, n] of Object.entries(d.cheer)) lines.push(`${n} × ${nm(no)} (${no})`);
      this.app.modal(`<textarea class="code tall" readonly>${esc(lines.join("\n"))}</textarea>`);
    });
    on("dauto", () => {
      const prods = [...db.products].filter(p => p.count).sort((a, b) => (a.cat === "DECKS" ? -1 : 0) - (b.cat === "DECKS" ? -1 : 0) || (b.date || "").localeCompare(a.date || ""));
      this.app.modal(`<p>${esc(t("autoDeckPick"))}</p><select id="autoset">${prods.map(p => `<option value="${esc(p.code)}">${esc(p.code)}｜${esc(p.name)}</option>`).join("")}</select><p><button id="autook">${esc(t("ok"))}</button></p>`, body => {
        body.querySelector("#autook").addEventListener("click", () => {
          const x = autoDeck(db, body.querySelector("#autoset").value);
          this.app.closeModal();
          if (x) this.app.setDeck(Object.assign(emptyDeck(), x));
        });
      });
    });
    on("goProb", () => this.app.goto("prob"));
    on("goSolo", () => this.app.goto("solo"));
    on("goBattle", () => this.app.goto("battle"));
  }
}
