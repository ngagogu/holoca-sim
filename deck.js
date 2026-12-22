// デッキ構築
import { t } from "./i18n.js";
import { esc, cardImgHTML, colorDots, typeLabel, BLOOMS, COLORS, RESTRICTED, prodLabel, isGeneric, genericOrder } from "./data.js";
import { proxyOn, setProxyOn, openProxyManager } from "./proxy.js";

export function emptyDeck() { return { name: "", oshi: null, main: {}, cheer: {}, art: {} }; }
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
  const unknown = [d.oshi, ...Object.keys(d.main), ...Object.keys(d.cheer)].filter(no => no && !db.get(no));
  if (unknown.length) msg.push(t("v_unknown", unknown.join(", ")));
  const px = [d.oshi, ...Object.keys(d.main), ...Object.keys(d.cheer)].filter(no => no && (db.get(no) || {}).proxy);
  if (px.length) msg.push(t("v_proxy", px.length));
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
    for (const c of filler) { if (n >= 50) break; const cap = Math.min(50, copyCap(c)); const add = Math.min(cap - (main[c.no] || 0), 50 - n); if (add > 0) { main[c.no] = (main[c.no] || 0) + add; n += add; } }
  }
  const cheers = db.cards.filter(c => c.type === "cheer" && (c.color || []).some(x => cols.has(x)) && db.basePrint(c.no) && db.basePrint(c.no).rare === "C");
  const cheer = {};
  if (cheers.length) cheers.forEach((c, i) => { cheer[c.no] = Math.floor(20 / cheers.length) + (i < 20 % cheers.length ? 1 : 0); });
  const prod = db.productByCode.get(code);
  return { name: (prod ? prod.name : code), oshi: oshi.no, main, cheer };
}

// ------------------------------------------------------------ 保存まわり
export function deckEq(a, b) {
  const n = d => JSON.stringify([d.name || "", d.oshi || "", Object.entries(d.main || {}).sort(), Object.entries(d.cheer || {}).sort(), Object.entries(d.art || {}).filter(([k, v]) => v).sort()]);
  return n(a) === n(b);
}
/** 保存できない理由（枚数オーバー）。無ければ null */
/** 同じカードナンバーを入れられる上限（制限カードはその枚数、「何枚でも入れられる」Debut は上限なし、それ以外は4枚） */
export function copyCap(c) {
  if (!c || c.type === "cheer" || c.type === "oshi") return Infinity;
  if (RESTRICTED[c.no] !== undefined) return RESTRICTED[c.no];
  return c.any ? Infinity : 4;
}

export function saveBlock(d, db) {
  if (db) for (const [no, n] of Object.entries(d.main || {})) { const c = db.get(no); if (c && n > copyCap(c)) return RESTRICTED[no] !== undefined ? t("v_restricted", c.name, RESTRICTED[no]) : t("v_four", c.name); }
  const nm = count(d.main), nc = count(d.cheer);
  if (nm > 50) return t("over_main", nm - 50);
  if (nc > 20) return t("over_cheer", nc - 20);
  return null;
}
function saveDeck(d, edition, asNew) {
  const list = savedDecks();
  const id = !asNew && d.id ? d.id : "d" + Date.now() + Math.floor(Math.random() * 1000);
  const copy = JSON.parse(JSON.stringify(d));
  copy.id = id;
  const entry = { id, name: d.name || "", edition, updated: new Date().toISOString(), deck: copy };
  const i = list.findIndex(x => x.id === id);
  if (i >= 0) list[i] = entry; else list.push(entry);
  writeSaved(list);
  return id;
}
function autosave(edition, d) { try { localStorage.setItem("hs.cur." + edition, JSON.stringify(d)); } catch {} }
function autoload(edition) { try { return JSON.parse(localStorage.getItem("hs.cur." + edition) || "null"); } catch { return null; } }

function download(name, text, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: type + ";charset=utf-8" }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");

/** 保存ファイル（全デッキ）を取り込む。追加した数を返す */
function importDeckFile(json) {
  const data = JSON.parse(json);
  const incoming = Array.isArray(data) ? data : (data.decks || []);
  const list = savedDecks();
  let added = 0;
  for (const x of incoming) {
    if (!x || !x.deck) continue;
    const same = list.find(y => y.id === x.id);
    if (same && deckEq(same.deck, x.deck)) continue;
    const id = same ? "d" + Date.now() + Math.floor(Math.random() * 100000) : (x.id || "d" + Date.now() + added);
    list.push({ id, name: x.name || x.deck.name || "", edition: x.edition === "en" ? "en" : "ja", updated: x.updated || new Date().toISOString(), deck: Object.assign(emptyDeck(), x.deck, { id }) });
    added++;
  }
  writeSaved(list);
  return added;
}

/** テキストのデッキリスト（「4 × 名前 (hSD01-003)」「hSD01-003 x4」など）を読み込む */
export function parseDeckText(db, text) {
  const code = decodeDeck(text);
  if (code) return { deck: Object.assign(emptyDeck(), code), unknown: [] };
  const d = emptyDeck(), unknown = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.normalize("NFKC").trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/([A-Za-z]+\d*-\d{2,4})/);
    if (!m) continue;
    const no = m[1];
    const rest = line.replace(m[1], " ");
    const n = rest.match(/(?:^|[\s(（:：x×*])(\d{1,2})(?=$|[\s)）枚x×*])/i);
    const k = n ? parseInt(n[1], 10) : 1;
    const c = db.get(no);
    if (!c) { unknown.push(no); continue; }
    if (c.type === "oshi") d.oshi = no;
    else if (c.type === "cheer") d.cheer[no] = (d.cheer[no] || 0) + k;
    else d.main[no] = (d.main[no] || 0) + k;
  }
  return { deck: d, unknown };
}

// ------------------------------------------------------------ デッキログ（ブシナビ）連携
/** デッキログのデッキ表示ページで押すと、そのデッキをこのサイトで開くブックマークレット */
export function bookmarklet(site) {
  const code = `(async()=>{try{const m=location.pathname.match(/\\/view\\/([A-Za-z0-9]+)/);if(!m||!/decklog/.test(location.host)){alert(${JSON.stringify(t("dl_notHere"))});return}`
    + `const d=await(await fetch('/system/app/api/view/'+m[1],{method:'POST'})).json();`
    + `const a=l=>{const o={};(l||[]).forEach(c=>{o[c.card_number]=(o[c.card_number]||0)+(+c.num||0)});return Object.entries(o).map(e=>e[0]+'*'+e[1]).join('.')};`
    + `const ed=/-en/.test(location.host)?'en':'ja';`
    + `const c=['v1',ed,((d.p_list||[])[0]||{}).card_number||'',a(d.list),a(d.sub_list),encodeURIComponent(d.title||m[1])].join('~');`
    + `location.href=${JSON.stringify(site)}+'?ed='+ed+'#deck='+encodeURIComponent(c)}catch(e){alert('Error: '+e)}})();`;
  return "javascript:" + code;
}

// ------------------------------------------------------------ おまかせ（推しから組む）
function staple(db, c) { return (db.cardSets.get(c.no) || new Set()).size; }   // 再録が多いほど定番

/** 今のデッキを残したまま、推しに合うカードで50枚・エール20枚まで埋める */
export function fillFromOshi(db, d) {
  const oshi = d.oshi && db.get(d.oshi);
  if (!oshi) return null;
  const out = JSON.parse(JSON.stringify(d));
  const cols = new Set(oshi.color || []);
  const fit = c => !(c.color || []).length || (c.color || []).some(x => cols.has(x));
  let n = count(out.main);
  const put = (c, k) => {
    if (n >= 50) return;
    const cap = RESTRICTED[c.no] ?? 4;
    const add = Math.min(k, cap - (out.main[c.no] || 0), 50 - n);
    if (add > 0) { out.main[c.no] = (out.main[c.no] || 0) + add; n += add; }
  };
  const mem = db.cards.filter(c => c.type === "holomem");
  const same = mem.filter(c => c.name === oshi.name);
  const lv = c => ({ Debut: 0, "1st": 1, "2nd": 2, Spot: 3 }[c.bloom] ?? 4) + (c.buzz ? 0.5 : 0);
  // 1. 推しと同じ名前のホロメン（Debut → 1st → 2nd、同じレベルは HP の高い順に2種まで）
  for (const b of ["Debut", "1st", "2nd"]) {
    same.filter(c => c.bloom === b && !c.buzz).sort((x, y) => (y.hp || 0) - (x.hp || 0)).slice(0, 2).forEach(c => put(c, b === "2nd" ? 3 : 4));
  }
  same.filter(c => c.buzz).slice(0, 1).forEach(c => put(c, 2));
  // 2. サポート：推しの名前が書かれたもの → 定番（再録の多いもの）
  const sup = db.cards.filter(c => c.type === "support");
  sup.filter(c => (c.text || "").includes("〈" + oshi.name + "〉")).slice(0, 3).forEach(c => put(c, 3));
  sup.filter(c => !/〈[^〉]+〉/.test(c.text || "")).sort((x, y) => staple(db, y) - staple(db, x)).slice(0, 4).forEach(c => put(c, 4));
  // 3. 同じ色のホロメン（定番順）
  mem.filter(c => c.name !== oshi.name && fit(c) && (c.color || []).length).sort((x, y) => staple(db, y) - staple(db, x) || lv(x) - lv(y))
    .forEach(c => put(c, c.bloom === "Debut" ? 4 : 2));
  // 4. まだ足りなければ何でも
  for (const c of [...mem, ...sup]) put(c, 4);
  if (!count(out.cheer)) out.cheer = autoCheer(db, oshi);
  return out;
}
export function autoCheer(db, oshi) {
  const cols = new Set((oshi && oshi.color) || []);
  const cheers = db.cards.filter(c => c.type === "cheer" && (c.color || []).some(x => cols.has(x)) && db.basePrint(c.no) && db.basePrint(c.no).rare === "C");
  const byColor = new Map();
  for (const c of cheers) { const k = c.color[0]; if (!byColor.has(k)) byColor.set(k, c); }   // 色ごとに1種
  const list = [...byColor.values()];
  const cheer = {};
  list.forEach((c, i) => { cheer[c.no] = Math.floor(20 / list.length) + (i < 20 % list.length ? 1 : 0); });
  return cheer;
}

// ------------------------------------------------------------ 画面
const PAGE = 120;
// Buzz ホロメンは 1st ホロメンなので「1st」にまとめて数える
const GROUPS = [["Debut", c => c.type === "holomem" && c.bloom === "Debut"], ["1st", c => c.type === "holomem" && (c.bloom === "1st" || c.buzz)],
  ["2nd", c => c.type === "holomem" && c.bloom === "2nd"], ["Spot", c => c.type === "holomem" && c.bloom === "Spot"],
  ["support", c => c.type === "support"], ["other", () => true]];

export class DeckView {
  constructor(el, app) {
    this.el = el; this.app = app;
    this.f = { q: "", kind: "", bloom: "", lim: "", sub: "", color: "", colors: [], set: "", text: true };
    this.limit = PAGE;
    this.paneTab = "edit";   // 右側（スマホでは開く画面）の表示：edit＝編集中のデッキ、saved＝保存したデッキの一覧
  }
  onDB() {
    this.limit = PAGE;
    if (this.app._deckFromHash) { this.app._deckFromHash = false; this._skipChooser = true; }
    else this.app.deck = Object.assign(emptyDeck(), autoload(this.app.edition) || {});
    if (!this.app.deck.oshi) this.f.kind = "oshi";
    this.render();
  }
  onLang() { this.render(); }
  onDeck() {
    if (this.app.deck.oshi && this.f.kind === "oshi") { this.f.kind = ""; autosave(this.app.edition, this.app.deck); this.render(); return; }
    this.changed();
  }
  show() {
    this.renderDeck();
    // デッキログから送られてきた直後は選ばせない
    if (!this.app.db) return;
    if (this.app._deckFromHash || this._skipChooser) { this._skipChooser = false; return; }
    const d = this.app.deck;
    if (!d.oshi && !count(d.main) && !count(d.cheer) && !d.id) { this.startedNew = false; this.renderGrid(); return; }   // 空：画面の「作り方を選ぶ」を出す
    if (this.app._askDeckStart) this.startChooser();
  }

  /** デッキ構築を開いたとき：新しく作る／デッキログからコピー／編集中のデッキの続き */
  startChooser() {
    const db = this.app.db, d = this.app.deck;
    const cur = d.id && savedDecks().find(x => x.id === d.id);
    const dirty = !cur || !deckEq(cur.deck, d);
    const o = d.oshi && db.get(d.oshi);
    this.app.modal(`<h3>🃏 ${esc(t("ds_title"))}</h3>
      <div class="dsbtns col">
        <button type="button" id="csNew"><span class="dsi">＋</span><span><b>${esc(t("ds_new"))}</b><small>${esc(t("ds_newSub2"))}</small></span></button>
        <button type="button" id="csDL"><span class="dsi">📋</span><span><b>${esc(t("ds_dl"))}</b><small>${esc(t("ds_dlSub"))}</small></span></button>
        ${savedDecks().length ? `<button type="button" id="csSaved"><span class="dsi">📚</span><span><b>${esc(t("ds_saved"))}</b><small>${esc(t("ds_savedSub", savedDecks().length))}</small></span></button>` : ""}
        <button type="button" id="csCont" class="cont"><span class="dsi">✏️</span><span><b>${esc(t("ds_cont"))}</b><small>${esc(d.name || t("noName"))}｜${esc(o ? o.name : "—")}｜${count(d.main)}/50・${esc(t("cheer"))}${count(d.cheer)}/20${dirty ? "｜" + esc(t("changedUnsaved")) : ""}</small></span></button>
      </div>`, body => {
      const discardOk = () => !dirty || !(count(d.main) || d.oshi) || confirm(t("confirmDiscard"));
      body.querySelector("#csNew").addEventListener("click", () => {
        if (!discardOk()) return;
        this.app.closeModal();
        this.startedNew = true; this.f.kind = "oshi";
        this.app.setDeck(emptyDeck()); this.render();
      });
      body.querySelector("#csDL").addEventListener("click", () => {
        this.app.closeModal();
        this.decklogDialog();
      });
      body.querySelector("#csCont").addEventListener("click", () => this.app.closeModal());
      const sv = body.querySelector("#csSaved");
      if (sv) sv.addEventListener("click", () => { this.app.closeModal(); this.openPane("saved"); });
    });
  }
  changed() { autosave(this.app.edition, this.app.deck); this.renderDeck(); this.renderGrid(); }

  oshiCols() { const o = this.app.deck.oshi && this.app.db.get(this.app.deck.oshi); return o ? new Set(o.color || []) : null; }
  list() {
    const db = this.app.db;
    const f = this.f;
    let list = db.search({ q: f.q, set: f.set, text: f.text });
    // 色のボタン（複数選べる。どれかの色を持つカード。「無色」は色の無いカード）
    if (f.colors.length) list = list.filter(c => {
      const cs = c.color || [];
      return f.colors.some(x => x === "colorless" ? !cs.length : cs.includes(x));
    });
    if (f.kind) list = list.filter(c => c.type === f.kind);
    if (f.kind === "holomem" && f.bloom) list = list.filter(c => f.bloom === "buzz" ? c.buzz : c.bloom === f.bloom && !(f.bloom === "1st" && c.buzz && false));
    if (f.kind === "support") {
      if (f.lim === "limited") list = list.filter(c => c.limited);
      else if (f.lim === "normal") list = list.filter(isGeneric).sort((a, b) => genericOrder(a) - genericOrder(b));
      if (f.sub) list = list.filter(c => c.sub === f.sub);
    }
    return list;
  }

  render() {
    const db = this.app.db;
    if (!db) { this.el.innerHTML = ""; return; }
    const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`;
    const prods = [...db.products].filter(p => p.count).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    this.el.innerHTML = `
    <div class="deckwrap">
      <div class="pane search">
        <h2 class="pg-title">${esc(t("tab_deck"))}</h2>
        <div id="dguide"></div>
        <div class="segs" id="dsegs"></div>
        <div class="filters">
          <input id="dq" type="search" placeholder="${esc(t("search"))}" value="${esc(this.f.q)}">
          <div class="colbtns" id="dcolors">${this.colorBtnsHTML()}</div>
          <select id="dset">${opt("", t("allSets"), this.f.set)}${prods.map(p => opt(p.code, prodLabel(p), this.f.set)).join("")}</select>
          <span class="pxctl"><label class="chk"><input id="dpx" type="checkbox"${proxyOn() ? " checked" : ""}>${esc(t("proxyShort"))}</label><button id="dpxm" class="small">${esc(t("proxyManage"))}</button></span>
        </div>
        <p class="muted small" id="dhint"></p>
        <div id="dgrid" class="grid"></div>
        <div class="center"><button id="dmore" class="moreb" hidden>${esc(t("more"))}</button></div>
      </div>
      <div class="pane deckpane" id="dpane"></div>
    </div>
    <div class="msum" id="msum"></div>
    <input id="dfile" type="file" hidden>`;
    const on = (id, ev, fn) => this.el.querySelector("#" + id).addEventListener(ev, fn);
    let timer;
    on("dq", "input", e => { clearTimeout(timer); timer = setTimeout(() => { this.f.q = e.target.value; this.limit = PAGE; this.renderGrid(); }, 200); });
    for (const [id, k] of [["dset", "set"]]) on(id, "change", e => { this.f[k] = e.target.value; this.limit = PAGE; this.renderGrid(); });
    this.el.querySelector("#dcolors").addEventListener("click", e => {
      const b = e.target.closest("button[data-c]"); if (!b) return;
      const c = b.dataset.c, f = this.f;
      if (!c) f.colors = [];
      else f.colors = f.colors.includes(c) ? f.colors.filter(x => x !== c) : [...f.colors, c];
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
    this.renderSegs();
    on("dfile", "change", e => this.readFile(e.target));
    on("dpx", "change", async e => { setProxyOn(e.target.checked); const sk = await this.app.refreshProxies(); if (sk.length) this.app.toast(t("proxySkipped", sk.join(", ")), 6000); });
    on("dpxm", "click", () => openProxyManager(this.app, () => this.app.refreshProxies()));
    on("msum", "click", e => {
      const b = e.target.closest("button[data-act]");
      if (b && b.dataset.act === "save") { e.stopPropagation(); this.quickSave(); return; }
      this.openPane(b && b.dataset.act === "saved" ? "saved" : "edit");
    });
    const grid = this.el.querySelector("#dgrid");
    grid.addEventListener("click", e => {
      const tile = e.target.closest(".tile");
      if (!tile) return;
      const no = tile.dataset.no;
      if (e.target.closest(".info-btn")) return this.app.showCard(no);
      if (e.target.closest(".tm")) return this.add(no, -1);
      if (e.target.closest(".tp")) return this.add(no, 1);
      if (e.target.closest(".t4")) return this.setCount(no, +e.target.closest(".t4").dataset.n);
      this.add(no, 1);
    });
    grid.addEventListener("contextmenu", e => { const tile = e.target.closest(".tile"); if (tile) { e.preventDefault(); this.app.showCard(tile.dataset.no); } });
    this.renderGrid();
    this.renderDeck();
  }

  /** 種類の切り替えボタン（推し／ホロメン／サポート／エール と、その中の分け方） */
  colorBtnsHTML() {
    const on = this.f.colors;
    return `<button type="button" data-c="" class="colb all${on.length ? "" : " on"}">${esc(t("segAll"))}</button>`
      + [...COLORS, "colorless"].map(c => `<button type="button" data-c="${c}" class="colb c-${c === "colorless" ? "none" : c}${on.includes(c) ? " on" : ""}" aria-pressed="${on.includes(c)}">${esc(t(c))}</button>`).join("");
  }

  renderSegs() {
    const el = this.el.querySelector("#dsegs"); if (!el) return;
    const f = this.f;
    const seg = (k, v, label, cur) => `<button type="button" class="seg${cur === v ? " on" : ""}" data-k="${k}" data-v="${esc(v)}">${esc(label)}</button>`;
    let h = `<div class="segrow main">${[["", t("segAll")], ["oshi", t("oshi")], ["holomem", t("holomem")], ["support", t("support")], ["cheer", t("cheer")]].map(([v, l]) => seg("kind", v, l, f.kind)).join("")}</div>`;
    if (f.kind === "holomem") h += `<div class="segrow">${[["", t("segAll")], ...BLOOMS.map(b => [b, b]), ["buzz", "Buzz"]].map(([v, l]) => seg("bloom", v, l, f.bloom)).join("")}</div>`;
    if (f.kind === "support") {
      h += `<div class="segrow">${[["", t("segAll")], ["normal", t("segNormal")], ["limited", "LIMITED"]].map(([v, l]) => seg("lim", v, l, f.lim)).join("")}</div>`;
      h += `<div class="segrow">${[["", t("segAllSub")], ...["staff", "item", "event", "tool", "mascot", "fan"].map(x => [x, t("sub_" + x)])].map(([v, l]) => seg("sub", v, l, f.sub)).join("")}</div>`;
    }
    el.innerHTML = h;
  }

  inDeck(no) { const d = this.app.deck; return (d.oshi === no ? 1 : 0) + (d.main[no] || 0) + (d.cheer[no] || 0); }

  renderGuide() {
    const g = this.el.querySelector("#dguide"); if (!g) return;
    const d = this.app.deck, nm = count(d.main), nc = count(d.cheer);
    // 空のデッキ：作り方を選ぶ（新しく作る／デッキログからコピー）
    if (!d.id && !d.oshi && !nm && !nc && !this.startedNew) {
      g.innerHTML = `<div class="dstart"><b>${esc(t("ds_title"))}</b>
        <div class="dsbtns">
          <button type="button" id="gNew"><span class="dsi">＋</span><span><b>${esc(t("ds_new"))}</b><small>${esc(t("ds_newSub"))}</small></span></button>
          <button type="button" id="gDL"><span class="dsi">📋</span><span><b>${esc(t("ds_dl"))}</b><small>${esc(t("ds_dlSub"))}</small></span></button>
        </div>
        <button type="button" class="linkb" id="gAuto">${esc(t("ds_auto"))}</button></div>`;
      g.querySelector("#gNew").addEventListener("click", () => { this.startedNew = true; this.f.kind = "oshi"; this.renderSegs(); this.renderGrid(); });
      g.querySelector("#gDL").addEventListener("click", () => this.decklogDialog());
      g.querySelector("#gAuto").addEventListener("click", () => { const b = this.el.querySelector("#dauto"); if (b) b.click(); });
      return;
    }
    const step = (ok, label, btn) => `<span class="step${ok ? " done" : ""}">${ok ? "✓" : "・"} ${esc(label)}${btn || ""}</span>`;
    g.innerHTML = `<div class="guide">
      ${step(!!d.oshi, t("st_oshi"), d.oshi ? "" : ` <button class="small" id="gOshi">${esc(t("showOshi"))}</button>`)}
      ${step(nm === 50, t("st_main", nm), d.oshi && nm < 50 ? ` <button class="small" id="gFill">${esc(t("fillAuto"))}</button>` : "")}
      ${step(nc === 20, t("st_cheer", nc), d.oshi && nc < 20 ? ` <button class="small" id="gCheer">${esc(t("cheerAuto"))}</button>` : "")}
    </div>`;
    const b = id => g.querySelector("#" + id);
    if (b("gOshi")) b("gOshi").addEventListener("click", () => { this.f.kind = "oshi"; this.renderSegs(); this.renderGrid(); });
    if (b("gFill")) b("gFill").addEventListener("click", () => this.fill());
    if (b("gCheer")) b("gCheer").addEventListener("click", () => this.cheerAuto());
  }

  renderGrid() {
    const db = this.app.db; if (!db) return;
    const grid = this.el.querySelector("#dgrid"); if (!grid) return;
    this.renderGuide();
    const list = this.list();
    this.el.querySelector("#dhint").textContent = `${t("results", list.length)}｜${t("clickAdd")}`;
    const cheerTotal = count(this.app.deck.cheer || {});
    // エールの一括ボタン：他のエールが無ければ20枚、あれば残りの枚数をまとめて入れる
    const cheerBtn = (c, n) => {
      const others = cheerTotal - n, target = others > 0 && others < 20 ? 20 - others : 20;
      const full = target === n;
      return `<button class="t4" data-n="${target}"${full ? " disabled" : ""} title="${esc(others > 0 && others < 20 ? t("cheerFillRest", target - n) : t("cheerFill20"))}">${others > 0 && others < 20 ? esc(t("cheerRest")) : "20"}</button>`;
    };
    grid.innerHTML = list.slice(0, this.limit).map(c => {
      const n = this.inDeck(c.no);
      const bar = c.type === "oshi" ? (n ? `<div class="tbar on"><b>✓ ${esc(t("oshiSlot"))}</b></div>` : "")
        : `<div class="tbar${n ? " on" : ""}"><button class="tm"${n ? "" : " disabled"}>−</button><b>${n}</b><button class="tp"${n >= copyCap(c) ? " disabled" : ""}>＋</button>${c.type === "cheer" ? cheerBtn(c, n) : (() => { const cap = copyCap(c); const v = cap === Infinity ? n + 4 : cap; return `<button class="t4" data-n="${v}"${cap !== Infinity && n >= cap ? " disabled" : ""}>${cap === Infinity ? "+4" : cap}</button>`; })()}</div>`;
      return `<div class="tile${n ? " in" : ""}" data-no="${esc(c.no)}" title="${esc(c.name)}">${cardImgHTML(db, c.no, { art: this.app.deck.art })}<button class="info-btn" aria-label="info">i</button>${bar}</div>`;
    }).join("");
    const mb = this.el.querySelector("#dmore");
    mb.hidden = list.length <= this.limit;
    mb.textContent = t("moreRest", list.length - this.limit);
    // 一覧の下まで来たら、続きを自動で読み込む（ボタンを押しても読み込める）
    if (!this._moreObs && "IntersectionObserver" in window) {
      this._moreObs = new IntersectionObserver(es => {
        if (es.some(e => e.isIntersecting) && !mb.hidden && this.el.offsetParent !== null) { mb.textContent = t("moreLoading"); this.limit += PAGE; this.renderGrid(); }
      }, { rootMargin: "300px 0px" });
    }
    if (this._moreObs && this._moreObsEl !== mb) { this._moreObs.disconnect(); this._moreObs.observe(mb); this._moreObsEl = mb; }
  }

  add(no, n) {
    const db = this.app.db, c = db.get(no), d = this.app.deck;
    if (!c) return;
    if (c.type === "oshi") {
      const was = d.oshi;
      d.oshi = n > 0 ? no : (d.oshi === no ? null : d.oshi);
      if (!was && d.oshi && this.f.kind === "oshi") { this.f.kind = ""; this.changed(); this.render(); this.app.toast(t("afterOshi")); return; }
    } else {
      const box = c.type === "cheer" ? d.cheer : d.main;
      const cap = copyCap(c);
      if (n > 0 && (box[no] || 0) + n > cap) {
        // ルール上、同じカードナンバーは4枚まで（「何枚でも入れられる」Debut を除く）
        this.app.toast("✕ " + (RESTRICTED[no] !== undefined ? t("v_restricted", c.name, cap) : t("v_four", c.name)));
        if ((box[no] || 0) >= cap) return;
        n = cap - (box[no] || 0);
      }
      box[no] = Math.max(0, (box[no] || 0) + n);
      if (!box[no]) delete box[no];
    }
    this.changed();
  }
  /** レアリティ（イラスト）を選ぶ。デッキに保存され、対戦の盤面にも出る */
  chooseRare(no) {
    const db = this.app.db, d = this.app.deck, c = db.get(no);
    const prs = db.printsOf(no); if (!prs.length) return;
    const cur = db.printFor(no, d.art);
    const setName = p => (p.sets || []).map(s => s).join(" / ");
    const html = `<h3>${esc(t("changeRare"))}</h3><p class="small">${esc(c ? c.name : no)}（${esc(no)}）｜${esc(t("rareHint"))}</p>
      <div class="rarelist">${prs.map((p, i) => `<button type="button" class="rarec${p === cur ? " on" : ""}" data-i="${i}">${cardImgHTML(db, no, { print: p })}<span class="rbadge r-${esc(p.rare)}">${esc(p.rare)}</span><small>${esc(setName(p))}</small>${p === cur ? `<b class="rcur">✓ ${esc(t("rareCurrent"))}</b>` : ""}</button>`).join("")}</div>
      <div class="rarebar"><button type="button" class="ghost" id="rareAll">${esc(t("rareApplyBase"))}</button></div>`;
    this.app.modal(html, body => {
      body.querySelectorAll(".rarec").forEach(b => b.addEventListener("click", () => {
        const p = prs[+b.dataset.i];
        d.art = d.art || {};
        if (p === db.basePrint(no)) delete d.art[no]; else d.art[no] = p.img;
        this.app.closeModal(); this.keepPane(() => this.changed());   // 一覧を開いたまま、同じ位置で続けて変えられるように
        this.app.toast(t("rareSet", c ? c.name : no, p.rare));
      }));
      body.querySelector("#rareAll").addEventListener("click", () => {
        if (!Object.keys(d.art || {}).length) { this.app.closeModal(); return; }
        if (!confirm(t("rareResetConfirm"))) return;
        d.art = {}; this.app.closeModal(); this.keepPane(() => this.changed());
      });
    });
  }
  setCount(no, n) {
    const c = this.app.db.get(no), d = this.app.deck; if (!c || c.type === "oshi") return;
    const box = c.type === "cheer" ? d.cheer : d.main;
    n = Math.min(n, copyCap(c));
    if (n > 0) box[no] = n; else delete box[no];
    this.changed();
  }
  fill() {
    const x = fillFromOshi(this.app.db, this.app.deck);
    if (!x) { this.app.toast(t("v_oshi")); return; }
    this.app.deck = Object.assign(this.app.deck, { main: x.main, cheer: x.cheer });
    this.changed(); this.app.toast(t("filled"));
  }
  cheerAuto() {
    const o = this.app.deck.oshi && this.app.db.get(this.app.deck.oshi);
    if (!o) { this.app.toast(t("v_oshi")); return; }
    this.app.deck.cheer = autoCheer(this.app.db, o);
    this.changed();
  }

  renderDeck() {
    const db = this.app.db, d = this.app.deck, pane = this.el.querySelector("#dpane");
    if (!db || !pane) return;
    const all = savedDecks();
    const saved = all.filter(x => (x.edition || "ja") === this.app.edition).sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));
    const cur = d.id && all.find(x => x.id === d.id);
    const dirty = !cur || !deckEq(cur.deck, d);
    const block = saveBlock(d, this.app.db);
    const nm = count(d.main), nc = count(d.cheer);
    const row = (no, n, zone) => {
      const c = db.get(no);
      const sub = c ? (c.type === "holomem" ? `${c.bloom || ""}${c.buzz ? " Buzz" : ""} HP${c.hp || ""}` : typeLabel(c)) : "";
      const over = zone === "main" && c && n > (RESTRICTED[no] ?? (c.any ? 99 : 4));
      const prs = db.printsOf(no), cur = db.printFor(no, d.art);
      const rbtn = prs.length > 1 ? `<button type="button" class="small rarebtn" title="${esc(t("changeRare"))}" aria-label="${esc(t("changeRare"))}"><span class="rbadge r-${esc(cur ? cur.rare : "")}">${esc(cur ? cur.rare : "?")}</span>▾</button>` : cur ? `<span class="rbadge r-${esc(cur.rare)} rfix">${esc(cur.rare)}</span>` : "";
      return `<li data-no="${esc(no)}" data-zone="${zone}"${over ? ' class="overc"' : ""}><span class="mini">${cardImgHTML(db, no, { art: d.art })}</span><span class="nm"><a href="#" class="cn">${esc(c ? c.name : no)}</a><small>${esc(no)}｜${esc(sub)} ${c ? colorDots(c.color) : ""}</small>${rbtn}</span><span class="qty">${zone === "oshi" ? `<button class="small minus">×</button>` : `<button class="small minus">−</button><b>${n}</b><button class="small plus">＋</button>`}</span></li>`;
    };
    const groups = GROUPS.map(([k, f]) => [k, []]);
    for (const [no, n] of Object.entries(d.main)) {
      const c = db.get(no) || { type: "other" };
      const gi = GROUPS.findIndex(([, f]) => f(c));
      groups[gi][1].push([no, n]);
    }
    const grpName = k => k === "support" ? t("support") : k === "other" ? t("other") : k;
    const msgs = validateDeck(db, d);
    const sq = (this.sq || "").trim().toLowerCase();
    const shown = sq ? saved.filter(x => {
      const o = x.deck.oshi && db.get(x.deck.oshi);
      return (x.name || "").toLowerCase().includes(sq) || (o && o.name.toLowerCase().includes(sq));
    }) : saved;
    const when = iso => { const dt = new Date(iso || 0); if (isNaN(dt)) return ""; const p2 = n => String(n).padStart(2, "0"); return `${dt.getFullYear() === new Date().getFullYear() ? "" : dt.getFullYear() + "/"}${dt.getMonth() + 1}/${dt.getDate()} ${p2(dt.getHours())}:${p2(dt.getMinutes())}`; };
    const savedHTML = shown.length ? shown.map(x => {
      const o = x.deck.oshi && db.get(x.deck.oshi);
      const ok = validateDeck(db, x.deck).length === 0;
      const isCur = x.id === d.id;
      return `<li data-id="${esc(x.id)}" class="sv${isCur ? " cur" : ""}">
        <button type="button" class="sOpen" title="${esc(isCur ? t("editing") : t("openDeck"))}"><span class="mini">${o ? cardImgHTML(db, o.no) : ""}</span>
          <span class="nm"><b>${esc(x.name || t("noName"))}</b><small>${esc(t("oshiSlot"))}：${esc(o ? o.name : "—")}</small>
          <small><span class="${ok ? "okc" : "ngc"}">${ok ? "✓" : "⚠"} ${count(x.deck.main)}/50・${esc(t("cheer"))}${count(x.deck.cheer)}/20</span>｜${esc(when(x.updated))}</small></span>
          ${isCur ? `<span class="svtag">${esc(t("editing"))}${dirty ? "＊" : ""}</span>` : ""}</button>
        <span class="sops"><button type="button" class="sEdit${isCur ? " on" : ""}" title="${esc(t("editDeck"))}">📝 ${esc(isCur ? t("editingNow") : t("editDeck"))}</button><button type="button" class="sRen" title="${esc(t("rename"))}" aria-label="${esc(t("rename"))}">🏷️<small>${esc(t("renameS"))}</small></button><button type="button" class="sCopy" title="${esc(t("duplicate"))}" aria-label="${esc(t("duplicate"))}">📄<small>${esc(t("duplicateS"))}</small></button><button type="button" class="sDel" title="${esc(t("deleteDeck"))}" aria-label="${esc(t("deleteDeck"))}">🗑<small>${esc(t("deleteS"))}</small></button></span></li>`;
    }).join("") : `<li class="muted sempty">${esc(saved.length ? t("noMatch") : t("noSaved"))}</li>`;
    const status = !cur ? (nm || d.oshi ? `<span class="ngc">● ${esc(t("notSavedYet"))}</span>` : `<span class="muted">${esc(t("newDeckHint"))}</span>`)
      : dirty ? `<span class="ngc">● ${esc(t("changedUnsaved"))}</span>` : `<span class="okc">✓ ${esc(t("savedMark"))}</span>`;
    const ms = this.el.querySelector("#msum");
    if (ms) ms.innerHTML = `<span class="ms-o">${esc(t("oshiSlot"))}${d.oshi ? "✓" : "・"}</span><b class="${nm === 50 ? "" : "warnc"}">${nm}/50</b><span class="ms-c${nc === 20 ? "" : " warnc"}">${esc(t("cheer"))}${nc}</span><span class="sp"></span>${dirty && (nm || d.oshi) ? `<small>${esc(t("unsaved"))}</small>` : ""}<button class="small msave" data-act="save">${esc(t("saveDeck"))}</button><button class="small" data-act="open" title="${esc(t("showDeck"))}">${esc(t("deckS"))}</button><button class="small" data-act="saved" title="${esc(t("savedDecks"))}">${esc(t("savedListS"))}</button>`;
    pane.innerHTML = `
      <button class="small msum-close" id="pclose">✕ ${esc(t("close"))}</button>
      <div class="ptabs" role="tablist">
        <button type="button" role="tab" data-pt="edit" class="${this.paneTab !== "saved" ? "on" : ""}" aria-selected="${this.paneTab !== "saved"}">${esc(t("editingDeck"))}${dirty && (nm || d.oshi) ? '<i class="ptdot">●</i>' : ""}</button>
        <button type="button" role="tab" data-pt="saved" class="${this.paneTab === "saved" ? "on" : ""}" aria-selected="${this.paneTab === "saved"}">${esc(t("savedDecks"))} <span class="cnt">${saved.length}</span></button>
      </div>
      <div class="saved ptab"${this.paneTab === "saved" ? "" : " hidden"}>
        ${cur ? `<div class="small muted sumcur">${esc(t("editing"))}：${esc(cur.name || t("noName"))}</div>` : ""}
        <div class="stools"><button id="sNew" type="button">＋ ${esc(t("newDeck"))}</button>
          ${saved.length >= 5 ? `<input id="sq" type="search" placeholder="🔍 ${esc(t("searchDecks"))}" value="${esc(this.sq || "")}">` : `<span class="sp"></span>`}
          <details class="dd sbk"><summary>💾 ${esc(t("backup"))}</summary><div class="ddm">
            <button type="button" id="sExport">⬇ ${esc(t("exportFile"))}</button><button type="button" id="sImport">⬆ ${esc(t("importFile"))}</button></div></details></div>
        <ul class="slist2">${savedHTML}</ul>
      </div>
      <div class="ptab pedit"${this.paneTab === "saved" ? " hidden" : ""}>
      <div class="curbox">
        <div class="curhd"><b>${esc(t("deckName"))}</b>${status}</div>
        <div class="currow">
          <input id="dtitle" placeholder="${esc(t("deckName"))}" value="${esc(d.name || "")}">
          <button id="dsave"${block ? " disabled" : ""}>${esc(cur ? t("overwrite") : t("saveDeck"))}</button>
          ${cur ? `<button id="dsaveas" class="ghostb"${block ? " disabled" : ""}>${esc(t("saveAs"))}</button>` : ""}
        </div>
        ${block ? `<div class="valid ng">⚠ ${esc(block)}</div>` : ""}
      </div>
      <h3>${esc(t("oshiSlot"))}</h3>
      <ul class="dlist">${d.oshi ? row(d.oshi, 1, "oshi") : `<li class="muted">${esc(t("empty"))}</li>`}</ul>
      <h3>${esc(t("mainDeck"))} <span class="${nm === 50 ? "okc" : "ngc"}">${nm}/50</span>${nm > 50 ? ` <small class="ngc">（${esc(t("overBy", nm - 50))}）</small>` : ""}</h3>
      ${groups.filter(([, l]) => l.length).map(([k, l]) => `<div class="grp">${esc(grpName(k))} <small>${l.reduce((s, [, n]) => s + n, 0)}</small></div><ul class="dlist">${l.sort((a, b) => a[0].localeCompare(b[0])).map(([no, n]) => row(no, n, "main")).join("")}</ul>`).join("") || `<p class="muted small">${esc(t("empty"))}</p>`}
      <h3>${esc(t("cheerDeck"))} <span class="${nc === 20 ? "okc" : "ngc"}">${nc}/20</span>${nc > 20 ? ` <small class="ngc">（${esc(t("overBy", nc - 20))}）</small>` : ""}</h3>
      <ul class="dlist">${Object.entries(d.cheer).map(([no, n]) => row(no, n, "cheer")).join("")}</ul>
      <div class="valid ${msgs.length ? "ng" : "ok"}">${msgs.length ? msgs.map(m => `<div>⚠ ${esc(m)}</div>`).join("") : `✓ ${esc(t("v_ok"))}`}</div>
      <div class="dmenus">
        <details class="dd"><summary>✨ ${esc(t("menuAuto"))}</summary><div class="ddm">
          <button id="dfill">${esc(t("fillAuto"))}</button>
          <button id="dcheer">${esc(t("cheerAuto"))}</button>
          <button id="dauto">${esc(t("autoDeck"))}</button>
          <hr><button id="dclear" class="danger">${esc(t("clearDeck"))}</button></div></details>
        <details class="dd"><summary>📥 ${esc(t("menuImport"))}</summary><div class="ddm">
          <button id="ddecklog">${esc(t("fromDecklog"))}</button>
          <button id="dimport">${esc(t("importText"))}</button></div></details>
        <details class="dd"><summary>📤 ${esc(t("menuShare"))}</summary><div class="ddm">
          <button id="dshare">${esc(t("shareUrl"))}</button>
          <button id="dcode">${esc(t("copyCode"))}</button>
          <button id="dtextout">${esc(t("textList"))}</button></div></details>
      </div>
      <div class="usebar"><span>${esc(t("useThisDeck"))}</span>
        <button id="goProb">${esc(t("tabProbS"))}</button>
        <button id="goSolo">${esc(t("tabSoloS"))}</button>
        <button id="goBattle">${esc(t("tabBattleS"))}</button>
      </div>
      </div>`;
    const q = id => pane.querySelector("#" + id);
    const on = (id, fn) => { const e = q(id); if (e) e.addEventListener("click", fn); };
    on("pclose", () => this.togglePane(false));
    const dds = [...pane.querySelectorAll("details.dd")];
    dds.forEach(dd => {
      dd.addEventListener("toggle", () => { if (dd.open) dds.forEach(o => { if (o !== dd) o.open = false; }); });
      dd.querySelector(".ddm").addEventListener("click", e => { if (e.target.closest("button")) dd.open = false; });
    });
    pane.querySelectorAll(".ptabs [data-pt]").forEach(b => b.addEventListener("click", () => { this.paneTab = b.dataset.pt; this.renderDeck(); pane.scrollTop = 0; }));
    const sqi = q("sq");
    if (sqi) sqi.addEventListener("input", e => {
      this.sq = e.target.value; const pos = e.target.selectionStart;
      this.renderDeck(); const n = this.el.querySelector("#sq"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch {} }
    });
    // 「⋯」「バックアップ」のメニュー：1つだけ開く・外を押したら閉じる
    const menus = [...pane.querySelectorAll("details.smore, details.sbk")];
    menus.forEach(m => {
      m.addEventListener("toggle", () => { if (m.open) menus.forEach(o => { if (o !== m) o.open = false; }); });
      m.querySelector(".ddm").addEventListener("click", e => { if (e.target.closest("button")) m.open = false; });
    });
    if (!this._closeMenus) {
      this._closeMenus = e => { if (!e.target.closest("details.smore, details.sbk")) this.el.querySelectorAll("details.smore[open], details.sbk[open]").forEach(m => { m.open = false; }); };
      document.addEventListener("click", this._closeMenus);
    }
    q("dtitle").addEventListener("input", e => { d.name = e.target.value; autosave(this.app.edition, d); });
    q("dtitle").addEventListener("change", () => this.renderDeck());
    pane.querySelectorAll(".dlist li[data-no]").forEach(li => {
      const no = li.dataset.no;
      li.querySelector(".cn").addEventListener("click", e => { e.preventDefault(); this.app.showCard(no); });
      li.querySelector(".mini").addEventListener("click", () => this.app.showCard(no));
      const rb = li.querySelector(".rarebtn"); if (rb) rb.addEventListener("click", () => this.chooseRare(no));
      li.querySelector(".minus").addEventListener("click", () => this.add(no, -1));
      const p = li.querySelector(".plus"); if (p) p.addEventListener("click", () => this.add(no, 1));
    });
    // 保存したデッキ
    pane.querySelectorAll(".slist2 li[data-id]").forEach(li => {
      const id = li.dataset.id, x = savedDecks().find(y => y.id === id);
      const edit = () => {
        // 編集：このデッキを開いて、デッキ構築の画面に戻る
        if (id === d.id) { this.paneTab = "edit"; this.renderDeck(); this.togglePane(false); this.app.toast(t("alreadyEditing")); return; }
        if (dirty && (count(d.main) || d.oshi) && !confirm(t("confirmDiscard"))) return;
        this.app.setDeck(Object.assign(emptyDeck(), JSON.parse(JSON.stringify(x.deck)), { id: x.id, name: x.name }));
        this.paneTab = "edit"; this.renderDeck();
        this.togglePane(false);
        this.app.toast(t("nowEditing", x.name || t("noName")));
      };
      li.querySelector(".sOpen").addEventListener("click", edit);
      li.querySelector(".sEdit").addEventListener("click", edit);
      li.querySelector(".sCopy").addEventListener("click", () => {
        const c = Object.assign(emptyDeck(), JSON.parse(JSON.stringify(x.deck)), { name: (x.name || "") + " " + t("copySuffix") });
        delete c.id; saveDeck(c, x.edition || this.app.edition, true); this.renderDeck(); this.app.toast("✓ " + t("duplicated"));
      });
      li.querySelector(".sRen").addEventListener("click", () => {
        const nn = prompt(t("deckName"), x.name || ""); if (nn === null) return;
        const list = savedDecks(); const y = list.find(z => z.id === id); y.name = nn; y.deck.name = nn; writeSaved(list);
        if (d.id === id) d.name = nn;
        this.changed();
      });
      li.querySelector(".sDel").addEventListener("click", () => {
        if (!confirm(t("confirmDelete", x.name || t("noName")))) return;
        writeSaved(savedDecks().filter(y => y.id !== id));
        if (d.id === id) delete d.id;
        this.changed();
      });
    });
    on("sNew", () => {
      if (dirty && (count(d.main) || d.oshi) && !confirm(t("confirmDiscard"))) return;
      this.startedNew = false; this.app.setDeck(emptyDeck()); this.f.kind = "oshi"; this.togglePane(false); this.render();
      const gd = this.el.querySelector("#dguide"); if (gd && gd.scrollIntoView) gd.scrollIntoView({ block: "nearest" });
    });
    on("sExport", () => {
      const list = savedDecks();
      download(`holoca-decks-${today()}.json`, JSON.stringify({ app: "holoca-sim", v: 1, exported: new Date().toISOString(), decks: list }, null, 1));
    });
    on("sImport", () => { this.el.querySelector("#dfile").click(); });
    const doSave = asNew => this.quickSave(asNew);
    on("dsave", () => doSave(false));
    on("dsaveas", () => doSave(true));
    on("dfill", () => this.fill());
    on("dcheer", () => this.cheerAuto());
    on("dclear", () => { if (!confirm(t("confirmClear"))) return; this.app.deck = Object.assign(d, { oshi: null, main: {}, cheer: {} }); this.f.kind = "oshi"; this.changed(); this.render(); });
    const code = () => encodeDeck(d, this.app.edition);
    const copy = s => (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(() => this.app.toast(t("copied")), () => this.app.modal(`<textarea class="code" readonly>${esc(s)}</textarea>`));
    on("dshare", () => copy(location.origin + location.pathname + "#deck=" + encodeURIComponent(code())));
    on("dcode", () => copy(code()));
    on("dimport", () => {
      this.app.modal(`<p>${esc(t("importTextHelp"))}</p><textarea id="impt" class="code tall" placeholder="4 hSD01-003&#10;hSD01-006 x2&#10;…"></textarea><p><button id="impok">${esc(t("ok"))}</button></p>`, body => {
        body.querySelector("#impok").addEventListener("click", () => {
          const r = parseDeckText(db, body.querySelector("#impt").value);
          if (!r.deck.oshi && !count(r.deck.main) && !count(r.deck.cheer)) { this.app.toast(t("importBad")); return; }
          this.app.closeModal();
          if (r.deck.edition && r.deck.edition !== this.app.edition) { const s = document.getElementById("edition"); s.value = r.deck.edition; s.dispatchEvent(new Event("change")); }
          this.app.setDeck(Object.assign(emptyDeck(), r.deck, { name: r.deck.name || d.name }));
          if (r.unknown.length) this.app.toast(t("unknownCards", r.unknown.join(", ")), 6000);
        });
      });
    });
    on("ddecklog", () => this.decklogDialog());
    on("dtextout", () => {
      const lines = [];
      const nmf = no => (db.get(no) || {}).name || no;
      lines.push(`# ${d.name || ""}`, `${t("oshiSlot")}: ${d.oshi ? nmf(d.oshi) + " (" + d.oshi + ")" : "-"}`, "", `## ${t("mainDeck")} ${count(d.main)}`);
      for (const [, l] of groups) for (const [no, n] of l) lines.push(`${n} × ${nmf(no)} (${no})`);
      lines.push("", `## ${t("cheerDeck")} ${count(d.cheer)}`);
      for (const [no, n] of Object.entries(d.cheer)) lines.push(`${n} × ${nmf(no)} (${no})`);
      const txt = lines.join("\n");
      this.app.modal(`<textarea class="code tall" readonly>${esc(txt)}</textarea><p><button id="tcopy" class="small">${esc(t("copyText"))}</button> <button id="tsave" class="small">⬇ ${esc(t("saveTxt"))}</button></p>`, body => {
        body.querySelector("#tcopy").addEventListener("click", () => copy(txt));
        body.querySelector("#tsave").addEventListener("click", () => download(`${(d.name || "deck").replace(/[\\/:*?"<>|]/g, "_")}.txt`, txt, "text/plain"));
      });
    });
    on("dauto", () => {
      const prods = [...db.products].filter(p => p.count).sort((a, b) => (a.cat === "DECKS" ? -1 : 0) - (b.cat === "DECKS" ? -1 : 0) || (b.date || "").localeCompare(a.date || ""));
      this.app.modal(`<p>${esc(t("autoDeckPick"))}</p><select id="autoset">${prods.map(p => `<option value="${esc(p.code)}">${esc(prodLabel(p, 40))}</option>`).join("")}</select><p><button id="autook">${esc(t("ok"))}</button></p>`, body => {
        body.querySelector("#autook").addEventListener("click", () => {
          const x = autoDeck(db, body.querySelector("#autoset").value);
          this.app.closeModal();
          if (x) this.app.setDeck(Object.assign(emptyDeck(), x));
        });
      });
    });
    on("goProb", () => this.togglePane(false) || this.app.goto("prob"));
    on("goSolo", () => this.togglePane(false) || this.app.goto("solo"));
    on("goBattle", () => this.togglePane(false) || this.app.goto("battle"));
  }

  /** 編集中のデッキを保存する（名前が無ければ聞く。保存済みなら上書き） */
  quickSave(asNew = false) {
    const d = this.app.deck, db = this.app.db;
    const nameIn = this.el.querySelector("#dtitle");
    if (nameIn && nameIn.value.trim() && nameIn.value.trim() !== d.name) d.name = nameIn.value.trim();
    const block = saveBlock(d, db);
    if (block) { this.app.toast("✕ " + block, 4000); return false; }
    if (!d.oshi && !count(d.main) && !count(d.cheer)) { this.app.toast("✕ " + t("empty")); return false; }
    if (!d.name || asNew) { const nn = prompt(t("deckName"), d.name || (d.oshi && (db.get(d.oshi) || {}).name) || ""); if (nn === null) return false; d.name = nn.trim() || d.name; }
    d.id = saveDeck(d, this.app.edition, asNew);
    this.app.toast("✓ " + t("savedMark") + "：" + (d.name || ""));
    this.changed();
    return true;
  }

  /** 描き直しても、右側の画面（スマホでは開いた画面）とページのスクロール位置を保つ */
  keepPane(fn) {
    const pane = this.el.querySelector("#dpane");
    const top = pane ? pane.scrollTop : 0, y = window.scrollY, open = pane && pane.classList.contains("open");
    fn();
    const p2 = this.el.querySelector("#dpane");
    if (p2) { if (open) p2.classList.add("open"); p2.scrollTop = top; }
    window.scrollTo(0, y);
  }
  /** 右側の画面を開く（tab：edit＝編集中のデッキ／saved＝保存したデッキ） */
  openPane(tab) {
    this.paneTab = tab;
    this.renderDeck();
    this.togglePane(true);
    const pane = this.el.querySelector("#dpane"); if (pane) pane.scrollTop = 0;
  }
  togglePane(open) {
    const p = this.el.querySelector("#dpane");
    if (p) p.classList.toggle("open", open);
    document.body.style.overflow = open && window.innerWidth < 700 ? "hidden" : "";
  }

  /**
   * デッキログ（ブシナビ）のデッキをコピーする。
   * デッキログのデータはこのサイトから直接は読めない（ブラウザの仕組みで止められる）ため、
   * デッキログのページで「送るボタン（ブックマーク）」を押して、このサイトへ送ってもらう。
   */
  decklogDialog() {
    const site = location.origin + location.pathname;
    const bm = bookmarklet(site);
    const host = this.app.edition === "en" ? "https://decklog-en.bushiroad.com" : "https://decklog.bushiroad.com";
    let ready = false; try { ready = localStorage.getItem("hs.dl.ready") === "1"; } catch {}
    const ua = navigator.userAgent;
    const dev = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "ios" : /Android/.test(ua) ? "android" : "pc";
    const how = k => `<ol class="dlhow">${t("dl_how_" + k).map(x => `<li>${esc(x)}</li>`).join("")}</ol>`;
    this.app.modal(`<h3>📋 ${esc(t("ds_dl"))}</h3>
      <details class="dlprep"${ready ? "" : " open"}><summary><b>${ready ? "✓ " : "① "}${esc(t("dl_prepTitle"))}</b> <small class="muted">${esc(t(ready ? "dl_prepDone" : "dl_prepOnce"))}</small></summary>
        <p class="small">${esc(t("dl_why"))}</p>
        <div class="pktabs dltabs">${["pc", "ios", "android"].map(k => `<button type="button" data-k="${k}"${k === dev ? ' class="on"' : ""}>${esc(t("dl_dev_" + k))}</button>`).join("")}</div>
        ${["pc", "ios", "android"].map(k => `<div class="dlpanel" data-k="${k}"${k === dev ? "" : " hidden"}>${how(k)}</div>`).join("")}
        <p class="dlbm"><a class="bml" href="${esc(bm)}" onclick="return false"${dev === "pc" ? "" : ' style="display:none"'}>${esc(t("dl_bmName"))}</a>
          <button type="button" id="bmcopy">📋 ${esc(t("dl_copy"))}</button></p>
        <p><button type="button" id="dlready" class="ghostb">✓ ${esc(t("dl_readyBtn"))}</button></p>
      </details>
      <div class="dlgo">
        <b>${ready ? "" : "② "}${esc(t("dl_step2"))}</b>
        <div class="currow"><input id="dlcode" placeholder="${esc(t("dl_code"))}" inputmode="url" enterkeyhint="go"><button type="button" id="dlopen">${esc(t("dl_open"))} ↗</button></div>
        <p class="small muted">${esc(t("dl_codeHint"))}</p>
        <b>${ready ? "" : "③ "}${esc(t("dl_step3t"))}</b>
        <p class="small">${esc(t(dev === "pc" ? "dl_step3_pc" : "dl_step3_mobile"))}</p>
      </div>`, body => {
      body.querySelectorAll(".dltabs button").forEach(btn => btn.addEventListener("click", () => {
        body.querySelectorAll(".dltabs button").forEach(x => x.classList.toggle("on", x === btn));
        body.querySelectorAll(".dlpanel").forEach(p => { p.hidden = p.dataset.k !== btn.dataset.k; });
        body.querySelector(".bml").style.display = btn.dataset.k === "pc" ? "" : "none";   // ドラッグして使うボタンはパソコンだけ
      }));
      body.querySelector("#bmcopy").addEventListener("click", () => {
        (navigator.clipboard ? navigator.clipboard.writeText(bm) : Promise.reject()).then(() => this.app.toast(t("dl_copied")), () => {
          const ta = document.createElement("textarea"); ta.className = "code"; ta.readOnly = true; ta.value = bm;
          body.querySelector(".dlbm").after(ta); ta.select();
        });
      });
      body.querySelector("#dlready").addEventListener("click", () => {
        try { localStorage.setItem("hs.dl.ready", "1"); } catch {}
        body.querySelector(".dlprep").open = false;
        body.querySelector(".dlprep summary b").textContent = "✓ " + t("dl_prepTitle");
        body.querySelector("#dlcode").focus();
      });
      const open = () => {
        const raw = body.querySelector("#dlcode").value.trim();
        const code = raw.replace(/^.*\/view\//, "").replace(/[?#].*$/, "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
        if (!code) { this.app.toast(t("dl_needCode")); return; }
        window.open(`${host}/view/${encodeURIComponent(code)}`, "_blank", "noopener");
      };
      body.querySelector("#dlopen").addEventListener("click", open);
      body.querySelector("#dlcode").addEventListener("keydown", e => { if (e.key === "Enter") open(); });
    });
  }

  readFile(input) {
    const f = input.files && input.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      input.value = "";
      try {
        const n = importDeckFile(String(r.result));
        this.paneTab = "saved";
        this.app.toast(t("imported", n));
        this.renderDeck();
      } catch {
        const x = parseDeckText(this.app.db, String(r.result));   // テキストのデッキリストでも読める
        if (x.deck.oshi || count(x.deck.main)) this.app.setDeck(Object.assign(emptyDeck(), x.deck));
        else this.app.toast(t("importBad"));
      }
    };
    r.readAsText(f, "utf-8");
  }
}
