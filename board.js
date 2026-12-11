// 盤面（一人回し・対戦）
import { t, lang } from "./i18n.js";
import { esc, cardImgHTML, colorDots, COLOR_HEX } from "./data.js";
import { savedDecks, count, validateDeck } from "./deck.js";
import { Game } from "./engine.js";
import { runCpu } from "./ai.js";

const LOG = {
  ja: {
    start: a => `ゲーム開始（先攻：${a[0]}）`, mullFree: a => `${a[0]}：マリガン`, mullForced: a => `${a[0]}：Debut が無いので引き直し（${a[1]}回目）`,
    mullReturn: a => `${a[0]}：手札${a[1]}枚をデッキの下へ`, setup: a => `${a[0]}：ホロメン${a[1]}人を配置`,
    turn: a => `── ターン${a[0]}：${a[1]} ──`, draw: a => `${a[0]}：1枚引く`, cheer: a => `${a[0]}：エール（${a[1]}）を${a[2]}に`,
    lifeCheer: a => `${a[0]}：ライフのエール（${a[1]}）を${a[2]}に`, toCenter: a => `${a[0]}：${a[1]}をセンターへ`, collabBack: a => `${a[0]}：コラボの${a[1]}がバックへ（お休み）`,
    playBack: a => `${a[0]}：${a[1]}をバックに出す`, bloom: a => `${a[0]}：${a[1]}を${a[2]}（${a[3]}）にブルーム`, collab: a => `${a[0]}：${a[1]}がコラボ（ホロパワー+1）`,
    baton: a => `${a[0]}：バトンタッチ ${a[1]}→${a[2]}（エール${a[3]}枚）`, attach: a => `${a[0]}：${a[1]}を${a[2]}に付ける`, support: a => `${a[0]}：${a[1]}を使う`,
    oshi: a => `${a[0]}：推しスキル「${a[1]}」（ホロパワー-${a[2]}）`, arts: a => `${a[0]}：${a[1]}の「${a[2]}」→ ${a[3]}に${a[4]}ダメージ${a[5] ? `（特攻+${a[5]}）` : ""}`,
    down: a => `${a[0]}：${a[1]}がダウン`, lose: a => `${a[0]}の負け（${{ life: "ライフ0", stage: "ステージにホロメンがいない", deck: "デッキ切れ", mull: "引き直し6回" }[a[1]] || a[1]}）`,
    mDraw: a => `［手動］${a[0]}：${a[1]}枚引く`, mAttach: a => `［手動］${a[0]}：${a[1]}を${a[2]}に付ける`, mMove: a => `［手動］${a[0]}：${a[1]}を${ZN.ja[a[2]] || a[2]}へ`,
    mPlace: a => `［手動］${a[0]}：${a[1]}を${ZN.ja[a[2]] || a[2]}に出す`, mMoveH: a => `［手動］${a[0]}：${a[1]}を${ZN.ja[a[2]] || a[2]}へ移動`, mRemoveH: a => `［手動］${a[0]}：${a[1]}を${ZN.ja[a[2]] || a[2]}へ`,
    mDamage: a => `［手動］${a[0]}：${a[1]}にダメージ${a[2] > 0 ? "+" : ""}${a[2]}`, mRest: a => `［手動］${a[0]}：${a[1]}を${a[2] ? "お休み" : "アクティブ"}に`, mShuffle: a => `［手動］${a[0]}：${ZN.ja[a[1]] || a[1]}をシャッフル`,
    mMod: a => `［手動］${a[0]}：${a[1]}のアーツ${a[2] >= 0 ? "+" : ""}${a[2]}（このターン）`, dice: a => `${a[0]}：サイコロ → ${a[1]}`,
  },
  en: {
    start: a => `Game start (first: ${a[0]})`, mullFree: a => `${a[0]}: mulligan`, mullForced: a => `${a[0]}: no Debut, redraw (#${a[1]})`,
    mullReturn: a => `${a[0]}: ${a[1]} card(s) to deck bottom`, setup: a => `${a[0]}: placed ${a[1]} holomem`,
    turn: a => `── Turn ${a[0]}: ${a[1]} ──`, draw: a => `${a[0]}: draw 1`, cheer: a => `${a[0]}: cheer (${a[1]}) to ${a[2]}`,
    lifeCheer: a => `${a[0]}: life cheer (${a[1]}) to ${a[2]}`, toCenter: a => `${a[0]}: ${a[1]} to center`, collabBack: a => `${a[0]}: collab ${a[1]} back (rested)`,
    playBack: a => `${a[0]}: ${a[1]} to back`, bloom: a => `${a[0]}: ${a[1]} bloomed to ${a[2]} (${a[3]})`, collab: a => `${a[0]}: ${a[1]} collabs (holo Power +1)`,
    baton: a => `${a[0]}: baton pass ${a[1]}→${a[2]} (${a[3]} cheer)`, attach: a => `${a[0]}: attached ${a[1]} to ${a[2]}`, support: a => `${a[0]}: used ${a[1]}`,
    oshi: a => `${a[0]}: oshi skill "${a[1]}" (holo Power -${a[2]})`, arts: a => `${a[0]}: ${a[1]}'s "${a[2]}" → ${a[3]} ${a[4]} dmg${a[5] ? ` (special +${a[5]})` : ""}`,
    down: a => `${a[0]}: ${a[1]} downed`, lose: a => `${a[0]} loses (${{ life: "life 0", stage: "no holomem on stage", deck: "deck out", mull: "6 redraws" }[a[1]] || a[1]})`,
    mDraw: a => `[manual] ${a[0]}: draw ${a[1]}`, mAttach: a => `[manual] ${a[0]}: attach ${a[1]} to ${a[2]}`, mMove: a => `[manual] ${a[0]}: ${a[1]} → ${ZN.en[a[2]] || a[2]}`,
    mPlace: a => `[manual] ${a[0]}: ${a[1]} placed at ${a[2]}`, mMoveH: a => `[manual] ${a[0]}: ${a[1]} → ${a[2]}`, mRemoveH: a => `[manual] ${a[0]}: ${a[1]} → ${ZN.en[a[2]] || a[2]}`,
    mDamage: a => `[manual] ${a[0]}: ${a[1]} damage ${a[2] > 0 ? "+" : ""}${a[2]}`, mRest: a => `[manual] ${a[0]}: ${a[1]} ${a[2] ? "rested" : "active"}`, mShuffle: a => `[manual] ${a[0]}: shuffled ${a[1]}`,
    mMod: a => `[manual] ${a[0]}: ${a[1]} Arts ${a[2] >= 0 ? "+" : ""}${a[2]} (this turn)`, dice: a => `${a[0]}: die → ${a[1]}`,
  },
};
const ZN = {
  ja: { hand: "手札", deckTop: "デッキの上", deckBottom: "デッキの下", archive: "アーカイブ", holopower: "ホロパワー", cheerDeckTop: "エールデッキの上", cheerDeckBottom: "エールデッキの下", life: "ライフ", center: "センター", collab: "コラボ", back: "バック", deck: "デッキ", cheerDeck: "エールデッキ" },
  en: { hand: "hand", deckTop: "deck top", deckBottom: "deck bottom", archive: "archive", holopower: "holo Power", cheerDeckTop: "cheer deck top", cheerDeckBottom: "cheer deck bottom", life: "life", center: "center", collab: "collab", back: "back", deck: "deck", cheerDeck: "cheer deck" },
};

export class BoardView {
  constructor(el, app, mode) {
    this.el = el; this.app = app; this.mode = mode;
    this.g = null; this.cfg = { d0: "current", d1: "current", cpu: true, first: "random", strict: mode === "battle", hide: true, undo: true };
    try { const u = localStorage.getItem("hs.undo." + mode); if (u !== null) this.cfg.undo = u === "1"; } catch {}
    this.sel = new Set(); this.setupCenter = null; this.pick = null; this.ask = null; this.cpuTimer = null; this.detailNo = null;
    document.addEventListener("keydown", e => {
      if (this.el.hidden || !this.g) return;
      const tag = (e.target && e.target.tagName) || "";
      if ((e.ctrlKey || e.metaKey) && !/INPUT|TEXTAREA|SELECT/.test(tag) && this.cfg.undo) {
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) { e.preventDefault(); this.doUndo(); return; }
        if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); this.doRedo(); return; }
      }
      if (e.key !== "Escape") return;
      if (this.menuOpen) { this.closeMenu(); return; }
      if (this.pick || this.ask) { this.pick = null; this.ask = null; this.render(); }
    });
  }
  onDB() { this.g = null; this.render(); }
  onLang() { this.render(); }
  onDeck() { if (!this.g && !this.el.hidden) this.render(); }
  show() { this.render(); }

  deckOf(key) {
    if (key === "current") return this.app.deck;
    const x = savedDecks().find(d => d.id === key);
    return x ? x.deck : this.app.deck;
  }

  // ------------------------------------------------------------ 開始前
  render() {
    if (!this.app.db) { this.el.innerHTML = ""; return; }
    if (!this.g) return this.renderSetup();
    this.renderBoard();
  }
  renderSetup() {
    const db = this.app.db, c = this.cfg;
    const saved = savedDecks().filter(x => (x.edition || "ja") === this.app.edition);
    const deckSel = (id, cur) => `<select id="${id}"><option value="current"${cur === "current" ? " selected" : ""}>${esc(this.app.deck.name || t("deck"))}（${count(this.app.deck.main)}+${count(this.app.deck.cheer)}）</option>${saved.map(x => `<option value="${esc(x.id)}"${cur === x.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>`;
    const issues = k => { const m = validateDeck(db, this.deckOf(k)); return m.length ? `<div class="ng small">⚠ ${m.map(esc).join(" / ")}</div>` : `<div class="ok small">✓ ${esc(t("v_ok"))}</div>`; };
    const battle = this.mode === "battle";
    this.el.innerHTML = `<div class="setup-box">
      <h2>${esc(battle ? t("battleTitle") : t("soloTitle"))}</h2>
      <div class="row wrap"><label>${esc(battle ? t("player1") : t("pickDeck"))} ${deckSel("s0", c.d0)}</label></div>${issues(c.d0)}
      ${battle ? `<div class="row wrap"><label>${esc(t("player2"))} ${deckSel("s1", c.d1)}</label></div>${issues(c.d1)}
      <div class="row wrap">
        <label class="chk"><input type="radio" name="opp" value="cpu"${c.cpu ? " checked" : ""}>${esc(t("vsCpu"))}</label>
        <label class="chk"><input type="radio" name="opp" value="human"${!c.cpu ? " checked" : ""}>${esc(t("vsHuman"))}</label>
      </div>
      <div class="row wrap"><label>${esc(t("firstPlayer"))} <select id="sfirst">${[["random", t("random")], ["0", t("player1")], ["1", t("player2")]].map(([v, l]) => `<option value="${v}"${c.first === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <label class="chk"><input id="shide" type="checkbox"${c.hide ? " checked" : ""}>${esc(t("hideHand"))}</label></div>` : ""}
      <div class="row wrap"><label class="chk"><input id="sstrict" type="checkbox"${c.strict ? " checked" : ""}>${esc(t("strict"))}</label>
        <label class="chk"><input id="sundo" type="checkbox"${c.undo ? " checked" : ""}>${esc(t("undoUse"))}</label></div>
      <p class="muted small">${esc(t("effectNote"))}</p>
      <button id="sstart">${esc(t("start"))}</button></div>`;
    const q = s => this.el.querySelector(s);
    q("#s0").addEventListener("change", e => { c.d0 = e.target.value; this.renderSetup(); });
    if (battle) {
      q("#s1").addEventListener("change", e => { c.d1 = e.target.value; this.renderSetup(); });
      this.el.querySelectorAll("input[name=opp]").forEach(r => r.addEventListener("change", e => { c.cpu = e.target.value === "cpu"; }));
      q("#sfirst").addEventListener("change", e => { c.first = e.target.value; });
      q("#shide").addEventListener("change", e => { c.hide = e.target.checked; });
    }
    q("#sstrict").addEventListener("change", e => { c.strict = e.target.checked; });
    q("#sundo").addEventListener("change", e => this.setUndo(e.target.checked));
    q("#sstart").addEventListener("click", () => this.start());
  }
  start() {
    const c = this.cfg, battle = this.mode === "battle";
    const d0 = this.deckOf(c.d0), d1 = this.deckOf(c.d1);
    if (!d0.oshi || !count(d0.main)) { this.app.toast(t("needDeck")); return; }
    const decks = battle ? [d0, d1] : [d0];
    const names = battle ? [t("player1"), c.cpu ? t("cpu") : t("player2")] : [d0.name || t("player1")];
    this.cpu = battle && c.cpu ? 1 : null;
    this.g = new Game(this.app.db, decks, { strict: c.strict, first: c.first === "random" ? null : +c.first, names });
    this.g.start();
    this.sel.clear(); this.setupCenter = null; this.pick = null; this.ask = null;
    this.render();
  }

  // ------------------------------------------------------------ 盤面
  viewer() {
    // 隠す手札の判断に使う「今見ている人」
    const g = this.g;
    if (this.mode !== "battle") return 0;
    if (this.cpu !== null) return 0;
    if (!this.cfg.hide) return -1;
    return g.s.pending.length ? g.s.pending[0].p : g.s.active;
  }
  hidden(pi) { const v = this.viewer(); return v !== -1 && v !== pi; }

  renderBoard() {
    const g = this.g, s = g.s;
    const pd = s.pending[0];
    const phase = g.phase();
    const top = s.solo ? null : 1, bottom = 0;
    const activeName = g.P(s.active).name;
    this.el.innerHTML = `
      <div class="bar">
        ${s.turn ? `<b>${esc(t("turn", s.turn))}</b>` : ""} <span class="ph">${esc(activeName)}｜${esc(t("ph_" + phase))}</span>
        <span class="sp"></span>
        ${phase === "main" ? `<button id="bperf">${esc(s.solo && g.firstPlayerFirstTurn() || (s.strict && g.firstPlayerFirstTurn()) ? t("endTurn") : t("toPerformance"))}</button>` : ""}
        ${phase === "performance" ? `<button id="bend">${esc(t("endTurn"))}</button>` : ""}
        <button id="blogBtn" class="small">${esc(t("logBtn"))}</button>
        ${this.cfg.undo ? `<span class="undo-g"><button id="bundo" class="small"${g.canUndo() ? "" : " disabled"} title="Ctrl+Z">↶ ${esc(t("undo"))}</button><button id="bredo" class="small"${g.canRedo() ? "" : " disabled"} title="Ctrl+Y">↷ ${esc(t("redo"))}</button><button id="brew" class="small"${g.canUndo() ? "" : " disabled"}>⏪ ${esc(t("rewind"))}</button></span>` : ""}
        <label class="sw small" title="${esc(t("undoUse"))}"><input id="bundoSw" type="checkbox"${this.cfg.undo ? " checked" : ""}><span>${esc(t("rewind"))} ${esc(this.cfg.undo ? "ON" : "OFF")}</span></label>
        <button id="bdice" class="small">🎲 ${esc(t("a_dice"))}</button>
        <button id="brestart" class="small">${esc(t("restart"))}</button>
      </div>
      <div id="banner" class="banner">${this.bannerHTML()}</div>
      <div class="board-wrap">
        <div class="board">
          ${top !== null ? this.sideHTML(top, true) : ""}
          ${this.sideHTML(bottom, false)}
        </div>
        <aside class="side${this.showLog ? " show" : ""}">
          <div id="bdetail" class="bdetail">${this.detailNo ? this.detailHTML(this.detailNo) : `<p class="muted small">${esc(t("effectNote"))}</p>`}</div>
          <h4>${esc(t("log"))}</h4>
          <div class="log" id="blog">${s.log.slice(-200).map(e => `<div class="${e.k === "turn" ? "lt" : e.k.startsWith("m") ? "lm" : ""}">${esc(this.fmtLog(e))}</div>`).join("")}</div>
        </aside>
      </div>`;
    const logEl = this.el.querySelector("#blog"); logEl.scrollTop = logEl.scrollHeight;
    const q = s2 => this.el.querySelector(s2);
    q("#blogBtn").addEventListener("click", () => { this.showLog = !this.showLog; q(".side").classList.toggle("show", this.showLog); if (this.showLog) q(".side").scrollIntoView({ behavior: "smooth", block: "nearest" }); });
    if (q("#bundo")) q("#bundo").addEventListener("click", () => this.doUndo());
    if (q("#bredo")) q("#bredo").addEventListener("click", () => this.doRedo());
    if (q("#brew")) q("#brew").addEventListener("click", () => this.rewindDialog());
    q("#bundoSw").addEventListener("change", e => { this.setUndo(e.target.checked); this.render(); });
    q("#bdice").addEventListener("click", () => { const r = g.mDice(s.active); this.app.toast("🎲 " + r.value); this.render(); });
    q("#brestart").addEventListener("click", () => { clearTimeout(this.cpuTimer); this.g = null; this.render(); });
    if (q("#bperf")) q("#bperf").addEventListener("click", () => this.act(g.endMain()));
    if (q("#bend")) q("#bend").addEventListener("click", () => this.act(g.endTurn()));
    this.bindBanner();
    this.el.querySelector(".board").addEventListener("click", e => this.onClick(e));
    this.el.querySelector(".board").addEventListener("contextmenu", e => { const c = e.target.closest("[data-no]"); if (c) { e.preventDefault(); this.showDetail(c.dataset.no); } });
    this.el.querySelector(".board").addEventListener("mouseover", e => { const c = e.target.closest(".cimg[data-no]"); if (c && !this.menuOpen) this.showDetail(c.dataset.no, true); });
    this.scheduleCpu();
  }

  fmtLog(e) { const f = (LOG[lang()] || LOG.ja)[e.k]; return f ? f(e.a) : e.k + " " + e.a.join(" "); }

  sideHTML(pi, isTop) {
    const g = this.g, p = g.P(pi), hide = this.hidden(pi);
    const oshi = g.def(p.oshi);
    const zone = (z, label, n, extra = "") => `<div class="zone" data-kind="zone" data-zone="${z}" data-p="${pi}"><div class="zl">${esc(label)}</div><div class="zn">${n}</div>${extra}</div>`;
    const skills = (oshi && oshi.skills || []).map(sk => {
      if (sk.kind === "stage") return `<button class="small sk stage" data-kind="oshiSkill" data-p="${pi}" data-sk="stage" title="${esc(sk.text)}">◆ ${esc(sk.name)}</button>`;
      const used = sk.kind === "sp" ? p.spUsed : p.oshiTurn === g.s.turn;
      return `<button class="small sk${used ? " used" : ""}" data-kind="oshiSkill" data-p="${pi}" data-sk="${esc(sk.kind)}" title="${esc(sk.text)}">${esc(sk.kind === "sp" ? "SP" : "★")} ${esc(sk.name)} [${esc(sk.cost)}]</button>`;
    }).join("");
    const lastCheer = (g.s.pending[0] && (g.s.pending[0].kind === "cheer" || g.s.pending[0].kind === "lifeCheer") && g.s.pending[0].p === pi) ? g.s.pending[0].card : null;
    const stage = `
      <div class="stage">
        <div class="frontrow">
          <div class="slot lbl-c"><span class="slbl">${esc(t("center"))}</span>${p.center ? this.hHTML(p.center) : ""}</div>
          <div class="slot lbl-k"><span class="slbl">${esc(t("collab"))}</span>${p.collab ? this.hHTML(p.collab) : ""}</div>
        </div>
        <div class="backrow"><span class="slbl">${esc(t("back"))}</span>${p.back.map(h => this.hHTML(h)).join("")}</div>
      </div>`;
    const left = `<div class="lcol">
        <div class="oshi" data-kind="oshi" data-p="${pi}">${oshi ? cardImgHTML(this.app.db, oshi.no) : ""}</div>
        <div class="skills">${skills}</div>
        ${zone("life", t("lifeZone"), p.life.length)}
        ${zone("holopower", t("holopower"), p.holopower.length)}
      </div>`;
    const right = `<div class="rcol">
        ${zone("deck", t("deckZone"), p.deck.length)}
        ${zone("cheerDeck", t("cheerZone"), p.cheerDeck.length, lastCheer ? `<div class="newcheer">${cardImgHTML(this.app.db, g.s.cards[lastCheer].no)}</div>` : "")}
        ${zone("archive", t("archive"), p.archive.length)}
      </div>`;
    const hand = `<div class="hand ${hide ? "hidden-hand" : ""}"><span class="slbl">${esc(t("hand"))} ${p.hand.length}</span>${p.hand.map(id => hide
      ? `<div class="cback"></div>`
      : `<div class="hc${this.sel.has(id) ? " sel" : ""}${this.setupCenter === id ? " selc" : ""}${this.pick && this.pick.cands.has("c:" + id) ? " cand" : ""}" data-kind="hand" data-id="${id}" data-p="${pi}">${cardImgHTML(this.app.db, g.s.cards[id].no)}</div>`).join("")}</div>`;
    const active = g.s.active === pi && !g.s.solo ? " active-side" : "";
    return `<div class="pside ${isTop ? "top" : "bottom"}${active}" data-p="${pi}">
      <div class="pname">${esc(p.name)}${g.s.winner === pi ? " 🏆" : ""}</div>
      ${isTop ? hand : ""}
      <div class="field">${left}${stage}${right}</div>
      ${isTop ? "" : hand}
    </div>`;
  }

  hHTML(h) {
    const g = this.g, d = g.top(h), hp = d.hp || 0;
    const cheers = h.cheers.map(id => { const c = g.cheerColor(id); return `<i class="dot big" style="--c:${COLOR_HEX[c] || "#888"}"></i>`; }).join("");
    const sup = h.support.map(id => `<span class="chip">${esc(g.def(id).name)}</span>`).join("");
    const cand = this.pick && this.pick.cands.has("h:" + h.hid) ? " cand" : "";
    const mods = g.s.mods.filter(m => m.hid === h.hid && m.turn === g.s.turn).reduce((s, m) => s + m.val, 0);
    return `<div class="hm${h.rest ? " rest" : ""}${cand}" data-kind="h" data-hid="${h.hid}">
      ${cardImgHTML(this.app.db, d.no)}
      ${h.cards.length > 1 ? `<span class="stack">×${h.cards.length}</span>` : ""}
      <span class="hpb${h.dmg ? " dmg" : ""}">${hp - h.dmg}/${hp}</span>
      ${mods ? `<span class="modb">${mods > 0 ? "+" : ""}${mods}</span>` : ""}
      <div class="cheers">${cheers}</div>
      ${sup ? `<div class="sups">${sup}</div>` : ""}
    </div>`;
  }

  detailHTML(no) {
    const db = this.app.db, c = db.get(no);
    if (!c) return "";
    let h = `<div class="dd">${cardImgHTML(db, no)}<div><b>${esc(c.name)}</b><br><small>${esc(no)}</small>`;
    if (c.hp) h += `<br>HP ${c.hp}　${esc(c.bloom || "")}`;
    if (c.life) h += `<br>LIFE ${c.life}`;
    h += `</div></div>`;
    for (const s of c.skills || []) h += `<p><b>${s.kind === "stage" ? "◆ " : ""}${esc(s.name)}</b>${s.kind === "stage" ? "" : ` [${esc(s.cost)}]`} ${esc(s.text)}</p>`;
    for (const k of c.keywords || []) h += `<p><b>${esc(t("kw_" + k.kind))}「${esc(k.name)}」</b> ${esc(k.text)}</p>`;
    for (const a of c.arts || []) h += `<p>${colorDots(a.cost)} <b>${esc(a.name)} ${a.dmg}${a.plus ? "+" : ""}</b>${a.tokkou && a.tokkou.length ? ` <small>${a.tokkou.map(x => t(x.color) + "+" + x.val).join(" ")}</small>` : ""} ${esc(a.text || "")}</p>`;
    if (c.extra) h += `<p><b>${esc(t("extra"))}</b> ${esc(c.extra)}</p>`;
    if (c.text) h += `<p>${esc(c.text).replace(/\n/g, "<br>")}</p>`;
    return h;
  }
  showDetail(no, quiet) {
    this.detailNo = no;
    const el = this.el.querySelector("#bdetail");
    if (el) el.innerHTML = this.detailHTML(no);
    if (!quiet && window.innerWidth < 900) this.app.showCard(no);
  }

  // ------------------------------------------------------------ 案内（保留中の選択・対象選び・数値入力）
  bannerHTML() {
    const g = this.g, s = g.s;
    if (s.step === "over") return `<b class="win">${esc(t("wins", g.P(s.winner).name))}</b>`;
    if (this.ask) return `${esc(this.ask.label)} <input id="askv" class="num" type="text" value="${esc(this.ask.def ?? "")}"> <button id="askok">${esc(t("ok"))}</button> <button id="askno" class="small">${esc(t("cancel"))}</button>`;
    if (this.pick) return `${esc(this.pick.label)} <button id="pkno" class="small">${esc(t("cancel"))}</button>`;
    const pd = s.pending[0];
    if (!pd) return this.cpu !== null && s.active === this.cpu ? esc(t("cpuThinking")) : "";
    if (this.cpu !== null && pd.p === this.cpu) return esc(t("cpuThinking"));
    const who = `<b>${esc(g.P(pd.p).name)}</b>：`;
    switch (pd.kind) {
      case "mulligan": return `${who}${esc(t("p_mulligan"))} <button id="mY">${esc(t("p_mullYes"))}</button> <button id="mN">${esc(t("p_mullNo"))}</button>`;
      case "mullReturn": return `${who}${esc(t("p_mullReturn", pd.n))}（${this.sel.size}/${pd.n}） <button id="mrOk"${this.sel.size === pd.n ? "" : " disabled"}>${esc(t("ok"))}</button>`;
      case "setup": return `${who}${esc(t("p_setup"))} <button id="suOk"${this.setupCenter ? "" : " disabled"}>${esc(t("p_setupDone"))}</button>`;
      case "cheer": return `${who}${esc(t("p_cheer"))}（${esc(g.def(pd.card).name)}）`;
      case "lifeCheer": return `${who}${esc(t("p_life"))}（${esc(g.def(pd.card).name)}）`;
      case "center": return `${who}${esc(t("p_center"))}`;
    }
    return "";
  }
  bindBanner() {
    const q = s => this.el.querySelector(s), g = this.g;
    if (q("#askok")) {
      const go = () => { const a = this.ask; this.ask = null; a.cb(q("#askv").value); };
      q("#askok").addEventListener("click", go);
      q("#askv").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
      q("#askno").addEventListener("click", () => { this.ask = null; this.render(); });
      q("#askv").focus(); q("#askv").select();
    }
    if (q("#pkno")) q("#pkno").addEventListener("click", () => { this.pick = null; this.render(); });
    if (q("#mY")) q("#mY").addEventListener("click", () => this.act(g.resolve({ mull: true })));
    if (q("#mN")) q("#mN").addEventListener("click", () => this.act(g.resolve({ mull: false })));
    if (q("#mrOk")) q("#mrOk").addEventListener("click", () => { const ids = [...this.sel]; this.sel.clear(); this.act(g.resolve({ ids })); });
    if (q("#suOk")) q("#suOk").addEventListener("click", () => {
      const r = g.resolve({ center: this.setupCenter, back: [...this.sel] });
      if (r.ok) { this.sel.clear(); this.setupCenter = null; }
      this.act(r);
    });
    // 保留中の対象選び（エール・ライフ・センター）
    const pd = g.s.pending[0];
    if (pd && !this.pick && !(this.cpu !== null && pd.p === this.cpu) && ["cheer", "lifeCheer", "center"].includes(pd.kind)) {
      const cands = pd.kind === "center" ? pd.cand : g.allH(pd.p).map(h => h.hid);
      this.el.querySelectorAll(".hm").forEach(el => { if (cands.includes(el.dataset.hid)) el.classList.add("cand"); });
    }
  }
  clearModes() { this.pick = null; this.ask = null; this.sel.clear(); this.setupCenter = null; this.closeMenu(); }

  act(r, after) {
    if (r && r.ok === false) this.app.toast("✕ " + t(r.err));
    else if (after) after(r);
    this.render();
    return r;
  }
  effectToast(title, text) { if (text) this.app.toast(`${title}\n${text}\n— ${t("effectNote")}`, 6000); }

  // ------------------------------------------------------------ クリック
  onClick(e) {
    const g = this.g, s = g.s;
    if (s.step === "over") { const c = e.target.closest("[data-no]"); if (c) this.showDetail(c.dataset.no); return; }
    const el = e.target.closest("[data-kind]");
    if (!el) return;
    const kind = el.dataset.kind;
    const pd = s.pending[0];
    const cpuTurn = this.cpu !== null && ((pd && pd.p === this.cpu) || (!pd && s.active === this.cpu));
    if (cpuTurn) { const c = e.target.closest("[data-no]"); if (c) this.showDetail(c.dataset.no); return; }
    // 対象選び中
    if (this.pick) {
      const key = kind === "h" ? "h:" + el.dataset.hid : kind === "hand" ? "c:" + el.dataset.id : null;
      if (key && this.pick.cands.has(key)) { const p = this.pick; this.pick = null; p.onPick(key.slice(2)); }
      return;
    }
    // 保留中の選択
    if (pd) {
      if (pd.kind === "mullReturn" && kind === "hand" && +el.dataset.p === pd.p) {
        const id = el.dataset.id;
        if (this.sel.has(id)) this.sel.delete(id); else if (this.sel.size < pd.n) this.sel.add(id);
        return this.render();
      }
      if (pd.kind === "setup" && kind === "hand" && +el.dataset.p === pd.p) {
        const id = el.dataset.id, d = g.def(id);
        if (d.type !== "holomem" || !["Debut", "Spot"].includes(d.bloom)) return this.showDetail(d.no);
        if (this.setupCenter === id) this.setupCenter = null;
        else if (this.sel.has(id)) this.sel.delete(id);
        else if (!this.setupCenter && d.bloom === "Debut") this.setupCenter = id;
        else if (this.sel.size < 5) this.sel.add(id);
        return this.render();
      }
      if (["cheer", "lifeCheer", "center"].includes(pd.kind) && kind === "h") return this.act(g.resolve({ hid: el.dataset.hid }));
      if (pd.kind !== "mulligan") { const c = e.target.closest("[data-no]"); if (c) this.showDetail(c.dataset.no); return; }
    }
    // 行動メニュー
    if (kind === "hand") return this.menu(e, this.handActions(el.dataset.id));
    if (kind === "h") return this.menu(e, this.hActions(el.dataset.hid));
    if (kind === "zone") return this.menu(e, this.zoneActions(+el.dataset.p, el.dataset.zone));
    if (kind === "oshi") { const p = g.P(+el.dataset.p); return this.showDetail(g.s.cards[p.oshi].no); }
    if (kind === "oshiSkill") return this.useOshi(+el.dataset.p, el.dataset.sk);
  }

  mine(pi) { return this.cpu === null || pi !== this.cpu; }

  handActions(id) {
    const g = this.g, d = g.def(id), pi = g.s.cards[id].owner;
    const A = [];
    const add = (label, fn, chk) => A.push({ label, fn, err: chk && !chk.ok ? t(chk.err) : null });
    if (d.type === "holomem") {
      add(t("a_playBack"), () => this.act(g.playBack(id)), g.canPlayBack(id));
      if (d.bloom !== "Debut" && d.bloom !== "Spot" || !g.s.strict) {
        const tg = g.s.strict ? g.bloomTargets(id) : g.allH(pi).map(h => h.hid);
        add(t("a_bloom"), () => this.pickTarget(t("chooseTarget"), tg.map(x => "h:" + x), hid => this.act(g.bloom(id, hid), r => r.effects && r.effects.forEach(k => this.effectToast(t("kw_bloom") + "「" + k.name + "」", k.text)))), tg.length ? { ok: true } : { ok: false, err: "e_bloom" });
      }
    }
    if (d.type === "support") {
      if (g.supportNeedsTarget(id)) {
        const tg = g.allH(pi).filter(h => g.canSupport(id, h.hid).ok).map(h => h.hid);
        add(t("a_attach"), () => this.pickTarget(t("chooseTarget"), tg.map(x => "h:" + x), hid => this.act(g.useSupport(id, hid), () => this.effectToast(d.name, d.text))), tg.length ? { ok: true } : g.canSupport(id, (g.allH(pi)[0] || {}).hid));
      } else add(t("a_support"), () => this.act(g.useSupport(id), () => this.effectToast(d.name, d.text)), g.canSupport(id));
    }
    if (d.type === "cheer") add(t("a_attach") + `（${t("manual")}）`, () => this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mMove(id, { hid, as: "cheer" }))));
    A.push({ sep: true });
    if (d.type === "holomem") {
      A.push({ label: `${t("a_placeCenter")}（${t("manual")}）`, fn: () => this.act(g.mPlaceH(id, "center")) });
      A.push({ label: `${t("a_placeCollab")}（${t("manual")}）`, fn: () => this.act(g.mPlaceH(id, "collab")) });
      A.push({ label: `${t("a_bloom")}（${t("manual")}）`, fn: () => this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mMove(id, { hid, as: "stack" }))) });
    }
    if (d.type === "support") A.push({ label: `${t("a_attach")}（${t("manual")}）`, fn: () => this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mMove(id, { hid, as: "support" }))) });
    for (const [k, z] of [["a_toArchive", "archive"], ["a_toDeckTop", "deckTop"], ["a_toDeckBottom", "deckBottom"], ["a_toHolopower", "holopower"]]) A.push({ label: t(k), fn: () => this.act(g.mMove(id, z)) });
    A.push({ sep: true }, { label: "ⓘ " + d.name, fn: () => this.showDetail(d.no) });
    return A;
  }

  hActions(hid) {
    const g = this.g, f = g.findH(hid), d = g.top(f.h), pi = f.pi;
    const A = [];
    const add = (label, fn, chk) => A.push({ label, fn, err: chk && !chk.ok ? t(chk.err) : null });
    const opp = g.opp(pi);
    if (this.mine(pi)) {
      add(t("a_collab"), () => this.act(g.collab(hid), r => r.effects && r.effects.forEach(k => this.effectToast(t("kw_collab") + "「" + k.name + "」", k.text))), g.canCollab(hid));
      if (f.pos === "back") add(t("a_baton"), () => this.baton(hid), g.canBaton(hid));
      (d.arts || []).forEach((a, i) => {
        const chk = g.canArts(hid, i);
        add(`${t("a_arts")}：${a.name} ${a.dmg}${a.plus ? "+" : ""}`, () => this.doArts(hid, i), chk);
      });
      A.push({ sep: true });
    }
    for (const n of [10, 50, -10, -50]) A.push({ label: `${t("dmgLbl")} ${n > 0 ? "+" : ""}${n}`, fn: () => this.act(g.mDamage(hid, n)) });
    A.push({ label: `${t("dmgLbl")} ±…`, fn: () => this.askNum(t("dmgLbl"), "+20", v => this.act(g.mDamage(hid, v))) });
    A.push({ label: t("a_mod"), fn: () => this.askNum(t("a_mod"), "+20", v => this.act(g.mMod(hid, v))) });
    A.push({ label: t("a_rest"), fn: () => this.act(g.mRest(hid)) });
    A.push({ label: t("a_cheerFromDeck"), fn: () => this.act(g.mCheerTop(pi, hid)) });
    A.push({ label: t("a_cheerFromArchive"), fn: () => this.viewZone(pi, "archive", { attachTo: hid }) });
    if (f.h.cheers.length) {
      A.push({ label: t("a_moveCheer"), fn: () => this.viewAttached(hid, "move") });
      A.push({ label: t("a_archiveCheer"), fn: () => this.viewAttached(hid, "archive") });
    }
    if (f.h.support.length || f.h.cards.length > 1) A.push({ label: "📎 " + t("a_search"), fn: () => this.viewAttached(hid, "all") });
    for (const pos of ["center", "collab", "back"]) if (f.pos !== pos) A.push({ label: t("a_to" + pos[0].toUpperCase() + pos.slice(1)), fn: () => this.act(g.mMoveH(hid, pos)) });
    for (const [k, z] of [["a_toHand", "hand"], ["a_toDeckBottom", "deckBottom"], ["a_toArchive", "archive"]]) A.push({ label: t(k), fn: () => this.act(g.mRemoveH(hid, z)) });
    A.push({ sep: true }, { label: "ⓘ " + d.name, fn: () => this.showDetail(d.no) });
    if (opp === null) return A;
    return A;
  }

  zoneActions(pi, zone) {
    const g = this.g, p = g.P(pi);
    const A = [];
    const hidden = this.hidden(pi) && (zone === "deck" || zone === "cheerDeck" || zone === "life" || zone === "holopower");
    if (zone === "deck") {
      A.push({ label: t("a_draw"), fn: () => this.act(g.mDraw(pi, 1)) });
      A.push({ label: t("a_lookTop"), fn: () => this.askNum(t("a_lookTop"), "3", v => this.viewZone(pi, "deck", { top: Math.max(1, v) })) });
      A.push({ label: t("a_search"), fn: () => this.viewZone(pi, "deck") });
      A.push({ label: t("a_shuffle"), fn: () => this.act(g.mShuffle(pi, "deck")) });
    } else if (zone === "cheerDeck") {
      A.push({ label: t("a_cheerFromDeck"), fn: () => this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mCheerTop(pi, hid))) });
      A.push({ label: t("a_search"), fn: () => this.viewZone(pi, "cheerDeck") });
      A.push({ label: t("a_shuffle"), fn: () => this.act(g.mShuffle(pi, "cheerDeck")) });
    } else if (zone === "life") {
      A.push({ label: t("a_lifeToHolomem"), fn: () => this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mLifeToH(pi, hid))) });
      A.push({ label: t("a_search"), fn: () => this.viewZone(pi, "life") });
    } else {
      A.push({ label: t("a_search"), fn: () => this.viewZone(pi, zone) });
    }
    if (hidden) return A.filter(a => a.label !== t("a_search"));
    return A;
  }

  // ------------------------------------------------------------ 行動の詳細
  pickTarget(label, cands, onPick) {
    if (!cands.length) { this.app.toast("✕ " + t("e_target")); return; }
    this.pick = { label, cands: new Set(cands), onPick };
    this.render();
  }
  askNum(label, def, cb) {
    this.ask = { label, def, cb: v => { const n = parseInt(String(v).replace(/[＋+]/, ""), 10); if (!isNaN(n)) cb(n); else this.render(); } };
    this.render();
  }
  doArts(hid, i) {
    const g = this.g, f = g.findH(hid), a = g.top(f.h).arts[i];
    const opp = g.opp(f.pi);
    const run = tgt => {
      const dm = g.artsDamage(hid, i, tgt, 0);
      this.askNum(`${a.name}：${dm.base}${dm.tokkou ? "+" + dm.tokkou : ""}${dm.mod ? (dm.mod > 0 ? "+" : "") + dm.mod : ""}｜${t("p_bonus")}`, "0", v => this.act(g.arts(hid, i, tgt, v), r => { if (a.text) this.effectToast(a.name, a.text); }));
    };
    if (opp === null) return run(null);
    const q = g.P(opp);
    const cands = (g.s.strict ? [q.center, q.collab] : g.allH(opp)).filter(Boolean).map(h => "h:" + h.hid);
    this.pickTarget(t("p_arts"), cands, run);
  }
  baton(hid) {
    const g = this.g, f = g.findH(hid), p = g.P(f.pi);
    const cost = g.batonCost(f.pi);
    const auto = g.autoPay(p.center.cheers, cost);
    // 色がすべて同じなら自動で払う。違う色があれば選ぶ
    const colors = new Set(p.center.cheers.map(id => g.cheerColor(id)));
    if (colors.size <= 1 || !auto) return this.act(g.baton(hid, auto || undefined));
    this.viewAttached(p.center.hid, "pay", { n: cost.length, onDone: ids => this.act(g.baton(hid, ids)) });
  }
  useOshi(pi, kind) {
    const g = this.g, d = g.def(g.P(pi).oshi), sk = (d.skills || []).find(s => s.kind === kind);
    if (!sk) return;
    if (kind === "stage") { this.effectToast(t("stageSkill") + "「" + sk.name + "」", sk.text); return; }
    const go = x => this.act(g.useOshi(pi, kind, x), r => this.effectToast(sk.name, sk.text));
    if (sk.cost === "X") this.askNum(t("p_x"), "1", go); else go();
  }

  // ------------------------------------------------------------ 一覧（デッキ・アーカイブなど）
  viewZone(pi, zone, opt = {}) {
    const g = this.g, p = g.P(pi), db = this.app.db;
    let ids = p[zone].slice();
    if (opt.top) ids = ids.slice(0, opt.top);
    if (opt.attachTo) ids = ids.filter(id => g.def(id).type === "cheer");
    const btns = id => {
      const d = g.def(id);
      if (opt.attachTo) return `<button class="small" data-a="att" data-id="${id}">${esc(t("a_attach"))}</button>`;
      const b = [["hand", t("toHandBtn")], ["deckTop", t("toTopBtn")], ["deckBottom", t("toBottomBtn")], ["archive", t("toArchiveBtn")], ["holopower", t("holopower")]];
      if (d.type === "cheer") b.push(["cheer", t("a_attach")], ["cheerDeckBottom", t("cheerZone")], ["life", t("lifeZone")]);
      if (d.type === "holomem") b.push(["place", t("a_toBack")]);
      return b.filter(([z]) => z !== zone && !(zone === "deck" && (z === "deckTop" || z === "deckBottom") && false)).map(([z, l]) => `<button class="small" data-a="${z}" data-id="${id}">${esc(l)}</button>`).join("");
    };
    const title = `${esc(g.P(pi).name)}｜${esc(ZN[lang()][zone] || zone)}（${ids.length}）`;
    this.app.modal(`<h3>${title}</h3><div class="vlist">${ids.map(id => `<div class="vi">${cardImgHTML(db, g.s.cards[id].no)}<div class="vb"><small>${esc(g.def(id).name)}</small>${btns(id)}</div></div>`).join("") || "-"}</div>
      ${zone === "deck" || zone === "cheerDeck" ? `<p><button id="vshuf" class="small">${esc(t("shuffleAfter"))}</button></p>` : ""}`, body => {
      body.addEventListener("click", ev => {
        const b = ev.target.closest("button[data-a]");
        const im = ev.target.closest(".cimg");
        if (im && !b) { this.showDetail(im.dataset.no, true); return; }
        if (!b) return;
        const id = b.dataset.id, a = b.dataset.a;
        this.app.closeModal();
        if (a === "att") return this.act(g.mMove(id, { hid: opt.attachTo, as: "cheer" }));
        if (a === "cheer") return this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mMove(id, { hid, as: "cheer" })));
        if (a === "place") return this.act(g.mPlaceH(id, "back"));
        this.act(g.mMove(id, a, pi));
      });
      const sh = body.querySelector("#vshuf");
      if (sh) sh.addEventListener("click", () => { this.app.closeModal(); this.act(g.mShuffle(pi, zone)); });
    });
  }
  viewAttached(hid, mode, opt = {}) {
    const g = this.g, f = g.findH(hid), db = this.app.db;
    const list = mode === "all" ? [...f.h.cards.slice(0, -1).map(id => ["stack", id]), ...f.h.support.map(id => ["support", id]), ...f.h.cheers.map(id => ["cheer", id])] : f.h.cheers.map(id => ["cheer", id]);
    const chosen = new Set();
    const html = `<h3>${esc(g.top(f.h).name)}</h3>${mode === "pay" ? `<p>${esc(t("p_batonPay", opt.n))}</p>` : ""}
      <div class="vlist">${list.map(([z, id]) => `<div class="vi" data-id="${id}">${cardImgHTML(db, g.s.cards[id].no)}<div class="vb"><small>${esc(g.def(id).name)}</small>
        ${mode === "pay" ? "" : mode === "move" ? `<button class="small" data-a="move" data-id="${id}">${esc(t("a_moveCheer"))}</button>` :
          `<button class="small" data-a="archive" data-id="${id}">${esc(t("toArchiveBtn"))}</button>${mode === "all" ? `<button class="small" data-a="hand" data-id="${id}">${esc(t("toHandBtn"))}</button>` : ""}`}</div></div>`).join("")}</div>
      ${mode === "pay" ? `<p><button id="payok" disabled>${esc(t("ok"))}</button></p>` : ""}`;
    this.app.modal(html, body => {
      body.addEventListener("click", ev => {
        if (mode === "pay") {
          const vi = ev.target.closest(".vi"); if (!vi) return;
          const id = vi.dataset.id;
          if (chosen.has(id)) chosen.delete(id); else if (chosen.size < opt.n) chosen.add(id);
          vi.classList.toggle("sel", chosen.has(id));
          body.querySelector("#payok").disabled = chosen.size !== opt.n;
          return;
        }
        const b = ev.target.closest("button[data-a]"); if (!b) return;
        const id = b.dataset.id, a = b.dataset.a;
        this.app.closeModal();
        if (a === "move") return this.pickTarget(t("chooseTarget"), g.allH(f.pi).filter(h => h.hid !== hid).map(h => "h:" + h.hid), to => this.act(g.mMove(id, { hid: to, as: "cheer" })));
        this.act(g.mMove(id, a, f.pi));
      });
      const ok = body.querySelector("#payok");
      if (ok) ok.addEventListener("click", () => { this.app.closeModal(); opt.onDone([...chosen]); });
    });
  }

  // ------------------------------------------------------------ メニュー
  menu(e, actions) {
    this.closeMenu();
    const m = document.createElement("div");
    m.className = "menu" + (window.innerWidth < 700 || (window.innerHeight < 540 && window.innerWidth > window.innerHeight) ? " sheet" : "");
    m.innerHTML = actions.map((a, i) => a.sep ? `<hr>` : `<button data-i="${i}"${a.err ? ` class="dis" title="${esc(a.err)}"` : ""}>${esc(a.label)}${a.err ? `<small>${esc(a.err)}</small>` : ""}</button>`).join("");
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    let x = e.clientX + 4, y = e.clientY + 4;
    if (x + r.width > window.innerWidth - 6) x = Math.max(6, window.innerWidth - r.width - 6);
    if (y + r.height > window.innerHeight - 6) y = Math.max(6, window.innerHeight - r.height - 6);
    m.style.left = x + "px"; m.style.top = y + "px";
    this.menuOpen = m;
    m.addEventListener("click", ev => {
      const b = ev.target.closest("button[data-i]"); if (!b) return;
      const a = actions[+b.dataset.i];
      this.closeMenu();
      if (a.err && this.g.s.strict) { this.app.toast("✕ " + a.err); return; }
      a.fn();
    });
    setTimeout(() => {
      this._close = ev => { if (!m.contains(ev.target)) this.closeMenu(); };
      document.addEventListener("pointerdown", this._close);
    }, 0);
  }
  closeMenu() {
    if (this.menuOpen) { this.menuOpen.remove(); this.menuOpen = null; }
    if (this._close) { document.removeEventListener("pointerdown", this._close); this._close = null; }
  }

  // ------------------------------------------------------------ 巻き戻し
  setUndo(on) {
    this.cfg.undo = !!on;
    try { localStorage.setItem("hs.undo." + this.mode, on ? "1" : "0"); } catch {}
  }
  /** その地点で判断するのが CPU か（CPU 戦では CPU の判断の地点には止まらない） */
  cpuPoint(who) { return this.cpu !== null && who === this.cpu; }
  whoNow() { const s = this.g.s; return s.pending[0] ? s.pending[0].p : s.active; }
  doUndo() {
    const g = this.g;
    if (!this.cfg.undo || !g || !g.canUndo()) return;
    clearTimeout(this.cpuTimer);
    g.undo();
    while (g.canUndo() && (this.cpuPoint(this.whoNow()) || g.s.step === "over")) g.undo();
    this.clearModes(); this.render();
  }
  doRedo() {
    const g = this.g;
    if (!this.cfg.undo || !g || !g.canRedo()) return;
    clearTimeout(this.cpuTimer);
    g.redo();
    while (g.canRedo() && this.cpuPoint(this.whoNow()) && g.s.step !== "over") g.redo();
    this.clearModes(); this.render();
  }
  rewindDialog() {
    const g = this.g;
    const pts = g.points().filter(p => !this.cpuPoint(p.who));
    if (!pts.length) return;
    const html = `<h3>⏪ ${esc(t("rewind"))}</h3><p class="small muted">${esc(t("rewindHelp"))}</p>
      <div class="rewind">${pts.map(p => `<button class="rw" data-k="${p.k}"><span class="rt">${esc(t("turn", p.turn || 0))}｜${esc(g.P(p.who) ? g.P(p.who).name : "")}</span>
        <span class="rl">${esc(!p.log ? t("ph_" + (p.nextStep === "performance" ? "performance" : "main")) : p.log.k === "turn" ? t("endTurnTo", p.log.a[0]) : this.fmtLog(p.log))}</span></button>`).join("")}</div>`;
    this.app.modal(html, body => body.addEventListener("click", e => {
      const b = e.target.closest("button.rw"); if (!b) return;
      clearTimeout(this.cpuTimer);
      g.rewindTo(+b.dataset.k);
      this.app.closeModal(); this.clearModes(); this.render();
      this.app.toast(t("rewound"));
    }));
  }

  // ------------------------------------------------------------ CPU
  scheduleCpu() {
    clearTimeout(this.cpuTimer);
    const g = this.g;
    if (!g || this.cpu === null || g.s.step === "over" || this.el.hidden) return;
    const pd = g.s.pending[0];
    const turn = pd ? pd.p === this.cpu : g.s.active === this.cpu;
    if (!turn) return;
    this.cpuTimer = setTimeout(() => {
      if (!this.g || this.g !== g) return;
      const r = runCpu(g, this.cpu);
      if (r && r.ok === false) { g.endTurn(); }
      this.render();
    }, 450);
  }
}
