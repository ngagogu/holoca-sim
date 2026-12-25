// 盤面（一人回し・対戦）
import { t, lang } from "./i18n.js";
import { esc, cardImgHTML, colorDots, COLOR_HEX } from "./data.js";
import { savedDecks, count, validateDeck } from "./deck.js";
import { Game } from "./engine.js";
import { runCpu } from "./ai.js";
import { compile, runSteps, precheck, splitArts, delayedSteps } from "./effects.js";

/** 推しステージスキルで起きたことを文にする（holopower+10 → ホロパワー+10 など） */
function stageWhat(w, l) {
  const J = { holopower: "ホロパワー", draw: "ドロー", cheer: "エール", life: "ライフ" }, E = { holopower: "holo Power ", draw: "draw ", cheer: "cheer ", life: "life " };
  return String(w || "").replace(/([a-z]+)([+-]?\d+)/g, (_, k, n) => ((l === "ja" ? J : E)[k] || k) + n);
}
const LOG = {
  ja: {
    start: a => `ゲーム開始（先攻：${a[0]}）`, mullFree: a => `${a[0]}：マリガン`, mullForced: a => `${a[0]}：Debut が無いので引き直し（${a[1]}回目）`,
    mullReturn: a => `${a[0]}：手札${a[1]}枚をデッキの下へ`, setup: a => `${a[0]}：ホロメン${a[1]}人を配置`,
    turn: a => `── ターン${a[0]}：${a[1]} ──`, draw: a => `${a[0]}：1枚引く`, cheer: a => `${a[0]}：エール（${a[1]}）を${a[2]}に`,
    lifeCheer: a => `${a[0]}：ライフのエール（${a[1]}）を${a[2]}に`, toCenter: a => `${a[0]}：${a[1]}をセンターへ`, collabBack: a => `${a[0]}：コラボの${a[1]}がバックへ（お休み）`,
    stage: a => `${a[0]}：推しステージスキル「${a[1]}」（${stageWhat(a[2], "ja")}）`, playBack: a => `${a[0]}：${a[1]}をバックに出す`, bloom: a => `${a[0]}：${a[1]}を${a[2]}（${a[3]}）にブルーム`, collab: a => `${a[0]}：${a[1]}がコラボ（ホロパワー+1）`,
    baton: a => `${a[0]}：バトンタッチ ${a[1]}→${a[2]}（エール${a[3]}枚）`, attach: a => `${a[0]}：${a[1]}を${a[2]}に付ける`, support: a => `${a[0]}：${a[1]}を使う`,
    oshi: a => `${a[0]}：推しスキル「${a[1]}」（ホロパワー${a[2]}枚をアーカイブ${a[3] ? "：" + a[3] : ""}）`, arts: a => `${a[0]}：${a[1]}の「${a[2]}」→ ${a[3]}に${a[4]}ダメージ${a[5] ? `（特攻+${a[5]}）` : ""}`,
    down: a => `${a[0]}：${a[1]}がダウン`, toDeck: a => `${a[0]}：${a[1]}をステージからデッキに戻す`, lifeLoss: a => `${a[0]}：ライフ-${a[1]}`, lifeLocked: a => `${a[0]}：ライフは相手の能力で減らない`, extraTurn: a => `${a[0]}：もう1回自分のターン`, hpLocked: a => `${a[0]}：${a[1]}のHPは相手の能力で減らない`, trig: a => `${a[0]}：「${a[1]}」が働く`, janken: a => `${a[0]}：じゃんけん（自分 ${a[1]}／相手 ${a[2]}）→ ${a[3] ? "勝ち" : "負け"}`, lose: a => `${a[0]}の負け（${{ life: "ライフ0", stage: "ステージにホロメンがいない", deck: "デッキ切れ", mull: "引き直し6回" }[a[1]] || a[1]}）`,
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
    stage: a => `${a[0]}: Oshi Stage Skill "${a[1]}" (${stageWhat(a[2], "en")})`, playBack: a => `${a[0]}: ${a[1]} to back`, bloom: a => `${a[0]}: ${a[1]} bloomed to ${a[2]} (${a[3]})`, collab: a => `${a[0]}: ${a[1]} collabs (holo Power +1)`,
    baton: a => `${a[0]}: baton pass ${a[1]}→${a[2]} (${a[3]} cheer)`, attach: a => `${a[0]}: attached ${a[1]} to ${a[2]}`, support: a => `${a[0]}: used ${a[1]}`,
    oshi: a => `${a[0]}: oshi skill "${a[1]}" (archived ${a[2]} holo Power${a[3] ? ": " + a[3] : ""})`, arts: a => `${a[0]}: ${a[1]}'s "${a[2]}" → ${a[3]} ${a[4]} dmg${a[5] ? ` (special +${a[5]})` : ""}`,
    down: a => `${a[0]}: ${a[1]} downed`, toDeck: a => `${a[0]}: ${a[1]} returned from stage to deck`, lifeLoss: a => `${a[0]}: life -${a[1]}`, lifeLocked: a => `${a[0]}: life cannot be reduced by abilities`, extraTurn: a => `${a[0]}: takes another turn`, hpLocked: a => `${a[0]}: ${a[1]}\'s HP cannot be reduced by abilities`, trig: a => `${a[0]}: "${a[1]}" triggers`, janken: a => `${a[0]}: rock-paper-scissors (${a[1]} vs ${a[2]}) → ${a[3] ? "win" : "lose"}`, lose: a => `${a[0]} loses (${{ life: "life 0", stage: "no holomem on stage", deck: "deck out", mull: "6 redraws" }[a[1]] || a[1]})`,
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

/** 行動メニューで、最初の区切り線より後ろ（相手のカードなら全部）を「手動の操作」として印を付ける */
function tagManual(A, mine) {
  let after = !mine;
  for (const a of A) {
    if (a.sep) { after = true; continue; }
    if (after && !a.info) a.manual = true;
  }
  return A;
}

export class BoardView {
  constructor(el, app, mode) {
    this.el = el; this.app = app; this.mode = mode;
    this.g = null; this.cfg = { d0: "current", d1: "current", cpu: true, first: "random", strict: mode === "battle", hide: true, undo: true, fx: true };
    try { const u = localStorage.getItem("hs.undo." + mode); if (u !== null) this.cfg.undo = u === "1"; } catch {}
    this.fx = null; this.fxManual = null;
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
      if (this.pick || this.ask) { const p = this.pick; this.pick = null; this.ask = null; if (p && p.onCancel) p.onCancel(); this.render(); }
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
    const battle = this.mode === "battle";
    const deckSel = (id, cur) => `<select id="${id}" class="st-sel" aria-label="${esc(t("pickDeck"))}"><option value="current"${cur === "current" ? " selected" : ""}>${esc(this.app.deck.name || t("deck"))}（${esc(t("editing"))}）</option>${saved.map(x => `<option value="${esc(x.id)}"${cur === x.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>`;
    // デッキのカード：推しの絵・デッキ名（選べる）・ルールを満たしているか・編集
    const deckCard = (k, id, who, role) => {
      const d = this.deckOf(k), o = d.oshi && db.get(d.oshi);
      const m = validateDeck(db, d);
      return `<div class="st-deck ${role}">
        <div class="st-oshi">${o ? cardImgHTML(db, o.no, { art: d.art }) : `<span class="st-noshi">?</span>`}</div>
        <div class="st-dinfo">
          <span class="st-who">${esc(who)}</span>
          ${deckSel(id, k)}
          <span class="st-meta">${o ? `${esc(t("oshiSlot"))}：${esc(o.name)} ${colorDots(o.color)}` : esc(t("v_oshi"))}</span>
          ${m.length ? `<span class="st-chip ng" title="${esc(m.join(" / "))}">⚠ ${esc(m[0])}${m.length > 1 ? ` ほか${m.length - 1}件` : ""}</span>` : `<span class="st-chip ok">✓ ${esc(t(battle ? "st_ready" : "st_readySolo"))}</span>`}
        </div>
      </div>`;
    };
    const seg = (name, cur, opts) => `<div class="st-seg" role="radiogroup">${opts.map(([v, l]) => `<button type="button" role="radio" data-${name}="${esc(v)}" class="${cur === v ? "on" : ""}" aria-checked="${cur === v}">${l}</button>`).join("")}</div>`;
    const p2Name = c.cpu ? t("cpu") : t("player2");
    this.el.innerHTML = `<div class="st-wrap${battle ? "" : " solo"}">
      <div class="st-hero">
        <h2 class="st-hero-t">${esc(battle ? t("battleTitle") : t("soloTitle"))}</h2>
        <div class="st-hero-s">${esc(t(battle ? "st_battleSub" : "st_soloSub"))}</div>
      </div>
      <div class="st-sec"><div class="st-lbl">${esc(t("st_mode"))}</div>${seg("opp", !battle ? "solo" : c.cpu ? "cpu" : "human", [["cpu", esc(t("vsCpu"))], ["human", esc(t("st_vsHumanS"))], ["solo", esc(t("st_solo"))]])}</div>
      <div class="st-sec st-decks">
        ${deckCard(c.d0, "s0", battle ? t("player1") + (c.cpu ? `（${t("st_you")}）` : "") : t("pickDeck"), "p1")}
        ${battle ? `<div class="st-vs"><span>VS</span></div>${deckCard(c.d1, "s1", p2Name, "p2")}` : ""}
        <button id="sgoDeck" type="button" class="st-edit">${esc(t("goDeck"))}</button>
      </div>
      ${battle ? `<div class="st-sec"><div class="st-lbl">${esc(t("firstPlayer"))}</div>${seg("first", c.first, [["random", esc(t("random"))], ["0", esc(t("player1"))], ["1", esc(p2Name)]])}</div>` : ""}
      <details class="st-sec st-more"><summary>${esc(t("st_more"))}</summary>
        ${battle ? `<label class="chk"><input id="shide" type="checkbox"${c.hide ? " checked" : ""}>${esc(t("hideHand"))}</label>` : ""}
        <label class="chk"><input id="sstrict" type="checkbox"${c.strict ? " checked" : ""}>${esc(t("strict"))}</label>
        <label class="chk"><input id="sundo" type="checkbox"${c.undo ? " checked" : ""}>${esc(t("undoUse"))}</label>
        <label class="chk"><input id="sanim" type="checkbox"${this.animOn() ? " checked" : ""}>${esc(t("animUse"))}</label>
        <p class="muted small">${esc(t(c.fx && this.app.edition === "ja" ? "fxNote" : "effectNote"))}</p>
      </details>
      <div class="st-go"><button id="sstart" type="button">${esc(t(battle ? "st_startBattle" : "st_startSolo"))}</button></div>
    </div>`;
    const q = s => this.el.querySelector(s);
    q("#s0").addEventListener("change", e => { c.d0 = e.target.value; this.renderSetup(); });
    // 対戦相手：CPU・2人は「対戦」、一人回しは「一人回し」の画面へ
    this.el.querySelectorAll("[data-opp]").forEach(b => b.addEventListener("click", () => {
      const v = b.dataset.opp;
      if (v === "solo") { if (battle) this.app.goto("solo"); return; }
      const bv = this.app.views.battle;
      bv.cfg.cpu = v === "cpu";
      if (battle) this.renderSetup(); else { this.app.goto("battle"); if (!bv.g || bv.g.s.step === "over") bv.renderSetup(); }
    }));
    if (battle) {
      q("#s1").addEventListener("change", e => { c.d1 = e.target.value; this.renderSetup(); });
      this.el.querySelectorAll("[data-first]").forEach(b => b.addEventListener("click", () => { c.first = b.dataset.first; this.renderSetup(); }));
      q("#shide").addEventListener("change", e => { c.hide = e.target.checked; });
    }
    { const a = q("#sanim"); if (a) a.addEventListener("change", e => { try { localStorage.setItem("holoca-anim", e.target.checked ? "1" : "0"); } catch {} }); }
    const more = q(".st-more"); if (this._moreOpen) more.open = true;
    more.addEventListener("toggle", () => { this._moreOpen = more.open; });
    q("#sstrict").addEventListener("change", e => { c.strict = e.target.checked; });
    q("#sundo").addEventListener("change", e => this.setUndo(e.target.checked));
    q("#sstart").addEventListener("click", () => this.start());
    q("#sgoDeck").addEventListener("click", () => { this.app._askDeckStart = true; this.app.goto("deck"); this.app._askDeckStart = false; });
  }
  start() {
    const c = this.cfg, battle = this.mode === "battle";
    const d0 = this.deckOf(c.d0), d1 = this.deckOf(c.d1);
    if (!d0.oshi || !count(d0.main)) { this.app.toast(t("needDeck")); return; }
    const decks = battle ? [d0, d1] : [d0];
    const names = battle ? [t("player1"), c.cpu ? t("cpu") : t("player2")] : [d0.name || t("player1")];
    this.cpu = battle && c.cpu ? 1 : null;
    this._gid = (this._gid || 0) + 1;
    this.g = new Game(this.app.db, decks, { strict: c.strict, first: c.first === "random" ? null : +c.first, names });
    this.g._uiFor = p => this.cpuPoint(p) ? this.autoUI() : this.fxUI(p);   // 相手が選ぶ・相手が使うかを答える時
    this.g.start();
    this.sel.clear(); this.setupCenter = null; this.pick = null; this.ask = null; this.picked = null;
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

  /** カードが動くアニメーションを使うか（設定。端末の「視差効果を減らす」でも止める） */
  animOn() {
    try { if (localStorage.getItem("holoca-anim") === "0") return false; } catch {}
    return !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  /** いまのカードの置き場所：カード → "hand:0" / "z:0:deck" / "h:<hid>:c|e|s" */
  locMap() {
    const g = this.g, m = new Map();
    for (let q = 0; q < g.s.players.length; q++) { const P = g.P(q); if (!P) continue;
      for (const z of ["hand", "deck", "cheerDeck", "life", "holopower", "archive"]) for (const id of P[z]) m.set(id, z === "hand" ? `hand:${q}` : `z:${q}:${z}`);
      for (const h of g.allH(q)) { for (const id of h.cards) m.set(id, `h:${h.hid}:c`); for (const id of h.cheers) m.set(id, `h:${h.hid}:e`); for (const id of h.support) m.set(id, `h:${h.hid}:s`); } }
    return m;
  }
  /** 描き直す前の、カード・ホロメン・置き場の画面上の位置 */
  snapRects() {
    const R = { hc: new Map(), hm: new Map(), zone: new Map(), hand: new Map() };
    const el = this.el.querySelector(".board"); if (!el) return null;
    el.querySelectorAll(".hc[data-id]").forEach(e => R.hc.set(e.dataset.id, e.getBoundingClientRect()));
    el.querySelectorAll(".hm[data-hid]").forEach(e => R.hm.set(e.dataset.hid, e.getBoundingClientRect()));
    el.querySelectorAll(".zone[data-zone][data-p]").forEach(e => R.zone.set(e.dataset.p + ":" + e.dataset.zone, e.getBoundingClientRect()));
    el.querySelectorAll(".pside[data-p] .hand").forEach(e => R.hand.set(e.closest(".pside").dataset.p, e.getBoundingClientRect()));
    return R;
  }
  /** カードが動いた分だけ、元の場所から新しい場所へ飛ばす（ドロー・エール・コラボ・バトンタッチ・アーカイブなど） */
  animateMoves(prevLoc, prevR) {
    const el = this.el.querySelector(".board"); if (!el || !prevLoc || !prevR) return;
    const now = this.locMap(), nowR = this.snapRects(); if (!nowR) return;
    const g = this.g;
    const rectOf = (R, key, id) => {
      const [k, a, b] = key.split(":");
      if (k === "hand") return R.hc.get(id) || R.hand.get(a) || null;
      if (k === "z") return R.zone.get(a + ":" + b) || null;
      if (k === "h") return R.hm.get(a) || null;
      return null;
    };
    const destEl = (key, id) => {
      const [k, a, b] = key.split(":");
      if (k === "hand") return el.querySelector(`.hc[data-id="${id}"]`) || el.querySelector(`.pside[data-p="${a}"] .hand .cback:last-of-type`) || el.querySelector(`.pside[data-p="${a}"] .hand`);
      if (k === "z") return el.querySelector(`.zone[data-zone="${b}"][data-p="${a}"]`);
      if (k === "h") return el.querySelector(`.hm[data-hid="${a}"]`);
      return null;
    };
    const ownerOf = key => { const [k, a] = key.split(":"); if (k === "h") { const f = g.findH(a); return f ? f.pi : null; } return +a; };
    const isFaceDown = key => { const [k, , b] = key.split(":"); if (k === "hand") return this.hidden(ownerOf(key)); return k === "z" && ["deck", "holopower", "life", "cheerDeck"].includes(b); };
    const moves = [];
    for (const [id, key] of now) { const was = prevLoc.get(id); if (!was || was === key) continue; moves.push({ id, from: was, to: key }); }
    // ホロメンの場所が変わった（コラボ・バトンタッチ・交代・Bloom など）：その枠を元の位置からすべらせる
    const D = 340;
    el.querySelectorAll(".hm[data-hid]").forEach(e => { const r0 = prevR.hm.get(e.dataset.hid), r1 = nowR.hm.get(e.dataset.hid); if (!r0 || !r1) return;
      const dx = r0.left - r1.left, dy = r0.top - r1.top; if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: D, easing: "cubic-bezier(.2,.7,.3,1)" }); });
    // 手札に残ったカード：並びが詰まる動き
    el.querySelectorAll(".hc[data-id]").forEach(e => { const id = e.dataset.id; if (prevLoc.get(id) !== now.get(id)) return; const r0 = prevR.hc.get(id), r1 = nowR.hc.get(id); if (!r0 || !r1) return;
      const dx = r0.left - r1.left, dy = r0.top - r1.top; if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 220, easing: "ease-out" }); });
    if (!moves.length || moves.length > 16) return;   // シャッフル・巻き戻しなど、まとめて大きく動いた時は飛ばさない
    // 置き場の間を飛ぶカード（上に重ねる層）
    let layer = document.getElementById("flylayer");
    if (!layer) { layer = document.createElement("div"); layer.id = "flylayer"; document.body.appendChild(layer); }
    const sample = el.querySelector(".hand .hc"); const cw = sample ? sample.getBoundingClientRect().width : 54;
    moves.forEach((mv, i) => {
      const r0 = rectOf(prevR, mv.from, mv.id), dst = destEl(mv.to, mv.id); if (!r0 || !dst) return;
      const r1 = dst.getBoundingClientRect(); if (!r1.width && !r1.height) return;
      const toCard = dst.classList.contains("hc") || dst.classList.contains("cback"), toHolo = mv.to.startsWith("h:");
      const isCheer = g.def(mv.id) && g.def(mv.id).type === "cheer";
      const w = toCard ? r1.width : isCheer ? Math.min(cw, 44) * 0.8 : Math.min(cw, toHolo ? r1.width * 0.8 : cw);
      const h = w * 88 / 63;
      const down = isFaceDown(mv.to) || (isFaceDown(mv.from) && mv.to.startsWith("hand") && this.hidden(ownerOf(mv.to)));
      const fly = document.createElement("div"); fly.className = "fly" + (down ? " down" : "") + (isCheer ? " cheer" : "");
      fly.style.width = w + "px"; fly.style.height = h + "px";
      fly.innerHTML = down ? `<div class="cback"></div>` : this.cimg(mv.id);
      const c0x = r0.left + r0.width / 2 - w / 2, c0y = r0.top + r0.height / 2 - h / 2;
      const c1x = r1.left + r1.width / 2 - w / 2, c1y = (toHolo && !mv.to.endsWith(":c") ? r1.top + r1.height * 0.7 : r1.top + r1.height / 2) - h / 2;
      fly.style.left = (c1x + window.scrollX) + "px"; fly.style.top = (c1y + window.scrollY) + "px";   // ページの座標（途中でスクロールしても盤面とずれない）
      layer.appendChild(fly);
      if (toCard) dst.style.opacity = "0";
      const delay = i * 70;
      const a = fly.animate([
        { transform: `translate(${c0x - c1x}px, ${c0y - c1y}px) scale(.85)`, opacity: 0.2 },
        { opacity: 1, offset: 0.25 },
        { transform: "none", opacity: 1 }
      ], { duration: 420, delay, easing: "cubic-bezier(.25,.8,.3,1)", fill: "backwards" });
      const done = () => { fly.remove(); if (toCard) dst.style.opacity = ""; if (toHolo || dst.classList.contains("zone")) dst.animate([{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(1)" }], { duration: 220 }); };
      a.onfinish = done; a.oncancel = done;
    });
  }
  renderBoard() {
    // 描き直しで画面が上に戻らないように、スクロール位置と高さを保つ
    const keepY = window.scrollY, keepH = this.el.offsetHeight;
    if (keepH) this.el.style.minHeight = keepH + "px";
    const anim = this.animOn() && this._animGid === this._gid;
    const prevLoc = anim ? this._prevLoc : null, prevR = anim ? this.snapRects() : null;
    this._renderBoard();
    if (Math.abs(window.scrollY - keepY) > 1) window.scrollTo(0, keepY);
    try { if (anim) this.animateMoves(prevLoc, prevR); } catch (e) { /* アニメーションの失敗で対戦は止めない */ }
    this._prevLoc = this.locMap(); this._animGid = this._gid;
    // 推しステージスキルが働いたら知らせる
    const log = this.g.s.log;
    if (this._seenLog === undefined || this._seenLog > log.length) this._seenLog = Math.max(0, log.length - (this._seenGame === this._gid ? 0 : log.length));
    for (const e of log.slice(this._seenLog)) if (e.k === "stage") this.app.toast("✨ " + this.fmtLog(e), 4000);
    this._seenLog = log.length; this._seenGame = this._gid;
    if (this.g.s.fxQueue && this.g.s.fxQueue.length && !this.fx && !this._draining) setTimeout(() => this.drainFx(), 0);
    // 「…時に使える」推しスキル：使うかを聞く（人の番。CPU は scheduleCpu で）
    { const p0 = this.g.s.pending[0]; if (p0 && p0.kind === "react" && !this.cpuPoint(p0.p) && !this._reacting && !this.fx) setTimeout(() => this.handleReact(), 0); }
    if (this.g.s.step === "over" && !this.fx) this.showOver();
    // マリガン・配置の番が来たら、一度だけ手札と自分のステージが下の案内に隠れない位置（一番下）へ
    const pd = this.g && this.g.s.pending[0];
    const key = pd && this._gid + ":" + pd.kind + ":" + pd.p;
    if (pd && ["mulligan", "mullReturn", "setup"].includes(pd.kind) && (this.cpu === null || pd.p !== this.cpu) && this._setupScrolled !== key) {
      this._setupScrolled = key;
      this.el.style.minHeight = "";
      const side = this.el.querySelector(`.pside[data-p="${pd.p}"]`);
      requestAnimationFrame(() => {
        const dock = this.el.querySelector(".dock");
        if (side && side.classList.contains("top")) side.scrollIntoView({ block: "start" });   // 上側のプレイヤー（2人対戦）
        else window.scrollTo(0, document.documentElement.scrollHeight);
        if (dock && side && side.classList.contains("top")) window.scrollBy(0, -8);
      });
      return;
    }
    requestAnimationFrame(() => {
      this.el.style.minHeight = "";
      if (Math.abs(window.scrollY - keepY) > 1) window.scrollTo(0, Math.min(keepY, document.documentElement.scrollHeight - innerHeight));
    });
  }
  _renderBoard() {
    const g = this.g, s = g.s;
    const pd = s.pending[0];
    const phase = g.phase();
    const top = s.solo ? null : 1, bottom = 0;
    // 準備中（マリガン・配置）は、いま決める人を出す（先攻／後攻つき）
    const setupPh = phase === "setup" && pd && !s.solo;
    const activeName = setupPh ? `${g.P(pd.p).name}（${t(pd.p === s.first ? "firstSide" : "secondSide")}）` : g.P(s.active).name;
    this.el.innerHTML = `
      <div class="bar">
        ${s.turn ? `<b>${esc(t("turn", s.turn))}</b>` : ""} <span class="ph">${esc(activeName)}｜${esc(t("ph_" + phase))}</span>
        <span class="sp"></span>
        <button id="blogBtn" class="small">${esc(t("logBtn"))}</button>
        ${this.cfg.undo ? `<span class="undo-g"><button id="bundo" class="small"${g.canUndo() ? "" : " disabled"} title="Ctrl+Z">↶ ${esc(t("undo"))}</button><button id="bredo" class="small"${g.canRedo() ? "" : " disabled"} title="Ctrl+Y">↷ ${esc(t("redo"))}</button><button id="brew" class="small"${g.canUndo() ? "" : " disabled"}>⏪ ${esc(t("rewind"))}</button></span>` : ""}
        <label class="sw small" title="${esc(t("undoUse"))}"><input id="bundoSw" type="checkbox"${this.cfg.undo ? " checked" : ""}><span>${esc(t("rewind"))} ${esc(this.cfg.undo ? "ON" : "OFF")}</span></label>
        <button id="bdice" class="small">🎲 ${esc(t("a_dice"))}</button>
        <button id="brestart" class="small">${esc(t("restart"))}</button>
      </div>
      <div class="board-wrap">
        <div class="board">
          ${top !== null ? this.sideHTML(top, true) : ""}
          ${this.sideHTML(bottom, false)}
        </div>
        <aside class="side${this.showLog ? " show" : ""}">
          <div id="bdetail" class="bdetail">${this.detailNo ? this.detailHTML(this.detailNo) : `<p class="muted small">${esc(t(this.fxOn() ? "fxNote" : "effectNote"))}</p>`}</div>
          <h4>${esc(t("log"))}</h4>
          <div class="log" id="blog">${s.log.slice(-200).map(e => `<div class="${e.k === "turn" ? "lt" : e.k.startsWith("m") ? "lm" : ""}">${esc(this.fmtLog(e))}</div>`).join("")}</div>
        </aside>
      </div>
      <div class="dock">
        <div id="banner" class="banner">${this.bannerHTML()}</div>
        ${(phase === "main" || phase === "performance") && !s.pending.length && !this.fx && !(this.cpu !== null && s.active === this.cpu) ? `<div class="dockbar">
          <span class="dph"><b>${esc(t("ph_" + phase))}</b>${phase === "performance" ? `<small>${esc(t("dockPerfHint"))}</small>` : `<small>${esc(t("dockMainHint"))}</small>`}</span>
          ${phase === "main" ? `<button id="bperf" class="dockbtn">${esc(s.solo && g.firstPlayerFirstTurn() || (s.strict && g.firstPlayerFirstTurn()) ? t("endTurn") : t("toPerformance"))} ▶</button>` : ""}
          ${phase === "performance" ? `<button id="bend" class="dockbtn end">${esc(t("endTurn"))} ▶</button>` : ""}
        </div>` : ""}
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

  fmtLog(e) { const f = (LOG[lang()] || LOG.ja)[e.k]; const s = f ? f(e.a) : e.k + " " + e.a.join(" "); return e.fx ? s.replace("［手動］", "［効果］").replace("[manual]", "[effect]") : s; }

  sideHTML(pi, isTop) {
    // 公式プレイマットの配置。相手側は180°回転した並び（CSS の .mat.opp）
    const g = this.g, p = g.P(pi), hide = this.hidden(pi), db = this.app.db;
    const oshi = g.def(p.oshi);
    // ライフ・ホロパワーは、枚数ぶんのカードを重ねて見せる（枚数の数字も出す）
    const STACK = { life: 6, holopower: 10 };
    const stack = (z, n) => `<div class="stk stk-${z}" style="--n:${Math.max(1, Math.min(n, STACK[z]))}">${Array.from({ length: Math.min(n, STACK[z]) }, (_, i) => `<i class="sb" style="--i:${i}"></i>`).join("")}</div>`;
    const zone = (z, label, n, extra = "") => STACK[z]
      ? `<div class="zone z-${z} zstk" data-kind="zone" data-zone="${z}" data-p="${pi}"><span class="zl">${esc(label)}</span>${n ? stack(z, n) : `<span class="stk-empty"></span>`}<b class="zn zbadge">${n}</b>${extra}</div>`
      : `<div class="zone z-${z}" data-kind="zone" data-zone="${z}" data-p="${pi}"><span class="zl">${esc(label)}</span><b class="zn">${n}</b>${extra}</div>`;
    const chips = (oshi && oshi.skills || []).map(sk => {
      const used = sk.kind === "sp" ? p.spUsed : sk.kind === "oshi" ? p.oshiTurn === g.s.turn : false;
      return `<span class="skc k-${esc(sk.kind)}${used ? " used" : ""}" title="${esc(sk.name)}">${sk.kind === "sp" ? "SP" : sk.kind === "stage" ? "◆" : "★"}</span>`;
    }).join("");
    const pd = g.s.pending[0];
    const lastCheer = pd && (pd.kind === "cheer" || pd.kind === "lifeCheer") && pd.p === pi ? pd.card : null;
    const cell = (cls, label, inner, empty) => `<div class="cell ${cls}${empty ? " empty" : ""}">${label ? `<span class="slbl">${esc(label)}</span>` : ""}${inner}${empty ? `<span class="emptyslot">${esc(empty)}</span>` : ""}</div>`;
    // 準備（配置）中は、選んだカードを置き場所に「予定」として出す
    const setupMine = pd && pd.kind === "setup" && pd.p === pi && !hide;
    const ghost = id => `<div class="ghost">${this.cimg(id)}<span class="gtag">${esc(t("planned"))}</span></div>`;
    const centerInner = p.center ? this.hHTML(p.center) : setupMine && this.setupCenter ? ghost(this.setupCenter) : "";
    const backInner = p.back.length ? p.back.map(h => this.hHTML(h)).join("") : setupMine ? [...this.sel].map(ghost).join("") : "";
    const right = isTop
      ? zone("deck", t("z_deck"), p.deck.length) + zone("holopower", t("z_holo"), p.holopower.length)
      : zone("holopower", t("z_holo"), p.holopower.length) + zone("deck", t("z_deck"), p.deck.length);
    const mat = `<div class="mat ${isTop ? "opp" : "me"}">
      ${cell("c-life", "", zone("life", t("z_life"), p.life.length))}
      ${cell("c-cheer", "", zone("cheerDeck", t("z_cheer"), p.cheerDeck.length, lastCheer ? `<div class="newcheer">${this.cimg(lastCheer)}</div>` : ""))}
      ${cell("c-collab", t("collab"), p.collab ? this.hHTML(p.collab) : "", p.collab ? "" : t("emptyCollab"))}
      ${cell("c-center", t("center"), centerInner, centerInner ? "" : t("emptyCenter"))}
      ${cell("c-oshi", t("oshiSlot"), `<div class="oshi" data-kind="oshi" data-p="${pi}">${oshi ? cardImgHTML(db, oshi.no, { art: p.art }) : ""}<div class="skchips">${chips}</div></div>`)}
      ${cell("c-rtop", "", right)}
      ${cell("c-back", t("back") + (p.back.length ? ` ${p.back.length}/5` : setupMine && this.sel.size ? ` ${this.sel.size}/5` : ""), `<div class="backrow">${backInner}</div>`, backInner ? "" : t("emptyBack"))}
      ${cell("c-arch", "", zone("archive", t("z_arch"), p.archive.length))}
    </div>`;
    const hand = hide
      ? `<div class="hand hidden-hand"><span class="slbl">${esc(t("hand"))} ${p.hand.length}</span>${p.hand.map(() => `<div class="cback"></div>`).join("")}</div>`
      : `<div class="hand"><span class="slbl">${esc(t("hand"))} ${p.hand.length}</span>${p.hand.map(id => `<div class="hc${this.sel.has(id) ? " sel" : ""}${this.setupCenter === id ? " selc" : ""}${this.pick && this.pick.cands.has("c:" + id) ? " cand" : ""}" data-kind="hand" data-id="${id}" data-p="${pi}">${this.cimg(id)}${this.setupCenter === id ? `<span class="htag c">${esc(t("center"))}</span>` : this.sel.has(id) && setupMine ? `<span class="htag b">${esc(t("back"))}</span>` : ""}</div>`).join("")}</div>`;
    const active = g.s.active === pi && !g.s.solo ? " active-side" : "";
    return `<div class="pside ${isTop ? "top" : "bottom"}${active}" data-p="${pi}">
      <div class="pname">${g.s.solo ? "" : `<span class="fstb${pi === g.s.first ? " first" : ""}">${esc(t(pi === g.s.first ? "firstSide" : "secondSide"))}</span>`}${esc(p.name)}${g.s.winner === pi ? " 🏆" : ""}</div>
      ${isTop ? hand + mat : mat + hand}
    </div>`;
  }

  hHTML(h) {
    const g = this.g, d = g.top(h), hp = g.hpOf(h);
    // 付いているエールは、色ごとに「色名＋枚数」のチップで見せる
    const byColor = {}; h.cheers.forEach(id => { const c = g.cheerColor(id); byColor[c] = (byColor[c] || 0) + 1; });
    const cheers = Object.entries(byColor).map(([c, n]) => `<span class="cheer-ic" title="${esc(t(c))}${esc(t("cheerWord"))} ×${n}"><i class="ci c-${c}"></i><b>${n}</b></span>`).join("");
    // 付いているツール・マスコット・ファン：種類ごとの色の札（同じファンはまとめて ×N）。押すとカードの詳細
    const supG = []; for (const id of h.support) { const d = g.def(id); const k = supG.find(x => x.no === d.no); if (k) k.n++; else supG.push({ no: d.no, name: d.name, sub: d.sub || "", n: 1 }); }
    const SUBL = { tool: t("sub_tool"), mascot: t("sub_mascot"), fan: t("sub_fan") };
    const sup = supG.map(x => `<span class="sup s-${esc(x.sub)}" data-sup="${esc(x.no)}" data-no="${esc(x.no)}" title="${esc(SUBL[x.sub] || "")}：${esc(x.name)}"><i data-s="${esc((SUBL[x.sub] || "").slice(0, 1))}">${esc(SUBL[x.sub] || "")}</i><b>${esc(x.name)}</b>${x.n > 1 ? `<em>×${x.n}</em>` : ""}</span>`).join("");
    const pd = g.s.pending[0];
    const owner = g.findH(h.hid) ? g.findH(h.hid).pi : -1;
    const pendCand = pd && owner === pd.p && (this.cpu === null || pd.p !== this.cpu) && (pd.kind === "cheer" || pd.kind === "lifeCheer" || (pd.kind === "center" && g.P(owner).back.includes(h)));
    const cand = (this.pick && this.pick.cands.has("h:" + h.hid)) || pendCand ? " cand" : "";
    const mods = g.s.mods.filter(m => m.hid === h.hid && m.turn === g.s.turn).reduce((s, m) => s + m.val, 0);
    // 能力で選んだホロメン：枠と「選んだ」の札（効果の処理中と、終わってしばらくの間）
    const pk = this.pickedNow();
    const pki = pk ? pk.hids.indexOf(h.hid) : -1;
    const picked = pki >= 0 ? ` picked` : "";
    const pkTag = pki >= 0 ? `<span class="pkb" title="${esc(pk.label)}">${esc(t("fxPicked"))}${pk.hids.length > 1 ? pki + 1 : ""}</span>` : "";
    return `<div class="hm${h.rest ? " rest" : ""}${cand}${picked}" data-kind="h" data-hid="${h.hid}">${pkTag}
      ${this.cimg(h.cards.at(-1))}
      ${h.cards.length > 1 ? `<span class="stack">×${h.cards.length}</span>` : ""}
      <span class="hpb${h.dmg ? " dmg" : ""}">${hp - h.dmg}/${hp}</span>
      ${mods ? `<span class="modb">${mods > 0 ? "+" : ""}${mods}</span>` : ""}
      ${d.alsoBloom ? `<span class="asb">${esc(t("alsoBloom", d.alsoBloom.join("・")))}</span>` : ""}
      <div class="cheers">${cheers}</div>
      ${sup ? `<div class="sups">${sup}</div>` : ""}
    </div>`;
  }

  /** 能力で選んだホロメン（効果の処理中、または終わってから5秒） */
  pickedNow() { const p = this.picked; if (!p || !p.hids.length) return null; if (p.until && Date.now() > p.until) { this.picked = null; return null; } return p; }
  /** 盤面のカードの画像（持ち主のデッキで選んだレアリティ） */
  cimg(id) { const c = this.g.s.cards[id]; return cardImgHTML(this.app.db, c.no, { art: (this.g.P(c.owner) || {}).art }); }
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
    if (s.step === "over") return `<b class="win">${esc(t("wins", g.P(s.winner).name))}</b> ${this.overButtons()}`;
    if (this.ask) return `${esc(this.ask.label)} <input id="askv" class="num" type="text" value="${esc(this.ask.def ?? "")}"> <button id="askok">${esc(t("ok"))}</button> <button id="askno" class="small">${esc(t("cancel"))}</button>`;
    if (this.fxManual) return `<span class="fxb">📝 <b>${esc(this.fx ? this.fx.label : "")}</b>｜${esc(t("fxManual"))}<br><span class="fxt">${esc(this.fxManual.text)}</span></span> <button id="fxdone">${esc(t("fxDone"))}</button>`;
    if (this.pick) return `${this.fx ? `<b>${esc(this.fx.label)}</b>｜` : ""}${esc(this.pick.label)} <button id="pkno" class="small">${esc(this.pick.onCancel ? t("fxSkip") : t("cancel"))}</button>`;
    if (this.fx) return `⚙ <b>${esc(this.fx.label)}</b> ${esc(t("fxRunning"))}`;
    const pd = s.pending[0];
    if (!pd) return this.cpu !== null && s.active === this.cpu ? esc(t("cpuThinking")) : "";
    if (pd.kind === "react") return `<b>${esc(g.P(pd.p).name)}</b>｜${esc(t("react_" + pd.ev))} ${esc(t("reactAsk"))}`;
    // マリガンの間は、どちらが先攻か・先攻の決定を出す
    const mullPhase = !s.solo && ["mulligan", "mullReturn"].includes(pd.kind);
    const side = pi => esc(t(pi === s.first ? "firstSide" : "secondSide"));
    let mhead = "";
    if (mullPhase) {
      const f = s.first, sec = 1 - s.first, fc = g.P(f).mullChoice;
      mhead = `<div class="mullinfo"><span class="fstb first">${esc(t("firstSide"))}</span><b>${esc(g.P(f).name)}</b> ${fc ? `→ ${esc(t("mc_" + fc))}` : `<span class="muted">${esc(t("mc_wait"))}</span>`}
        ｜<span class="fstb">${esc(t("secondSide"))}</span><b>${esc(g.P(sec).name)}</b> ${g.P(sec).mullChoice ? `→ ${esc(t("mc_" + g.P(sec).mullChoice))}` : `<span class="muted">${esc(t(fc ? "mc_now" : "mc_after"))}</span>`}</div>`;
    }
    if (this.cpu !== null && pd.p === this.cpu) return mhead + esc(t("cpuThinking"));
    const who = `<b>${esc(g.P(pd.p).name)}</b>${mullPhase ? `（${side(pd.p)}）` : ""}：`;
    switch (pd.kind) {
      case "mulligan": return `${mhead}${who}${esc(t("p_mulligan"))} <button id="mY">${esc(t("p_mullYes"))}</button> <button id="mN">${esc(t("p_mullNo"))}</button>`;
      case "mullReturn": return `${mhead}${who}${esc(t("p_mullReturn", pd.n))}（${this.sel.size}/${pd.n}） <button id="mrOk"${this.sel.size === pd.n ? "" : " disabled"}>${esc(t("ok"))}</button>`;
      case "setup": return `${who}${esc(t("p_setup"))}<div class="setupsteps"><span class="${this.setupCenter ? "done" : "now"}">① <b class="tc">${esc(t("center"))}</b> ${esc(t(this.setupCenter ? "su_centerOk" : "su_center"))}</span><span class="${this.setupCenter ? "now" : ""}">② <b class="tb">${esc(t("back"))}</b> ${esc(t("su_back", this.sel.size))}</span></div><button id="suOk"${this.setupCenter ? "" : " disabled"}>${esc(t("p_setupDone"))}</button>`;
      case "cheer": case "lifeCheer": {
        const c = g.cheerColor(pd.card);
        return `${who}<span class="cheerask"><span class="cheerpill c-${c}">${esc(t(c))}${esc(t("cheerWord"))}</span>${esc(t(pd.kind === "cheer" ? "p_cheer2" : "p_life2"))}</span>`;
      }
      case "center": return `${who}${esc(t("p_center"))}`;
    }
    return "";
  }
  /** 勝敗が付いた後の行き先：同じ設定でもう一度／対戦の準備（デッキを変える）／ホーム */
  overButtons() {
    return `<span class="overbtns"><button type="button" data-over="again">${esc(t("over_again"))}</button><button type="button" class="ghost" data-over="setup">${esc(t("over_setup"))}</button><button type="button" class="ghost" data-over="home">${esc(t("over_home"))}</button></span>`;
  }
  doOver(k) {
    clearTimeout(this.cpuTimer);
    if (this.app.closeModal) try { this.app.closeModal(); } catch (e) {}
    if (k === "again") { this.g = null; this.start(); return; }
    if (k === "setup") { this.g = null; this.render(); window.scrollTo(0, 0); return; }
    if (k === "home") { this.g = null; this.render(); this.app.goto("home"); }
  }
  /** 勝敗が付いたら一度だけ、結果と次の行き先を出す */
  showOver() {
    const g = this.g; if (!g || g.s.step !== "over" || this._overShown === this._gid) return;
    this._overShown = this._gid;
    const P0 = g.P(0), P1 = g.P(1), w = g.P(g.s.winner);
    const line = q => g.P(q) ? `<li><b>${esc(g.P(q).name)}</b>：${esc(t("lifeZone"))} ${g.P(q).life.length}</li>` : "";
    setTimeout(() => this.app.modal(`<div class="overbox"><h3 class="fxh">${esc(t("wins", w.name))}</h3>
      <p class="small muted">${esc(t("over_turns", g.s.turn))}</p><ul class="overlist">${line(0)}${line(1)}</ul>
      <div class="fxask overask">${this.overButtons()}</div></div>`, body => body.querySelectorAll("[data-over]").forEach(b => b.addEventListener("click", () => this.doOver(b.dataset.over)))), 600);
  }
  bindBanner() {
    const q = s => this.el.querySelector(s), g = this.g;
    this.el.querySelectorAll(".banner [data-over], #banner [data-over]").forEach(b => b.addEventListener("click", () => this.doOver(b.dataset.over)));
    if (q("#askok")) {
      const go = () => { const a = this.ask; this.ask = null; a.cb(q("#askv").value); };
      q("#askok").addEventListener("click", go);
      q("#askv").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
      q("#askno").addEventListener("click", () => { this.ask = null; this.render(); });
      q("#askv").focus(); q("#askv").select();
    }
    if (q("#pkno")) q("#pkno").addEventListener("click", () => { const p = this.pick; this.pick = null; if (p && p.onCancel) p.onCancel(); this.render(); });
    if (q("#fxdone")) q("#fxdone").addEventListener("click", () => { const m = this.fxManual; this.fxManual = null; this.render(); if (m) m.done(); });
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
  clearModes() { const p = this.pick; this.pick = null; if (p && p.onCancel) p.onCancel(); if (this.fxManual) { const m = this.fxManual; this.fxManual = null; m.done(); } this.ask = null; this.sel.clear(); this.setupCenter = null; this.closeMenu(); }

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
    // ホロメンに付いているカードの札：詳細を見る（対象選び・保留中はホロメンを押したのと同じ）
    { const sp = e.target.closest("[data-sup]"); if (sp && !this.pick && !pd) { this.showDetail(sp.dataset.sup); return; } }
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
    // 行動メニュー（効果の処理中は、手動の処理だけできる）
    if (this.fx && !this.fxManual) return;
    if (kind === "hand") return this.menu(e, tagManual(this.handActions(el.dataset.id), true));
    if (kind === "h") { const f = this.g.findH(el.dataset.hid); return this.menu(e, tagManual(this.hActions(el.dataset.hid), f && this.mine(f.pi))); }
    if (kind === "zone") {
      const z = el.dataset.zone;
      // 公開情報（アーカイブ）を見るのはルール上いつでもできる。それ以外のゾーン操作は手動扱い
      return this.menu(e, this.zoneActions(+el.dataset.p, z).map(a => a.sep ? a : Object.assign(a, z === "archive" && a.label === t("a_search") ? { info: true, label: t("a_viewArchive") } : { manual: true })));
    }
    if (kind === "oshi") return this.menu(e, this.oshiActions(+el.dataset.p));
    if (kind === "oshiSkill") return this.useOshi(+el.dataset.p, el.dataset.sk);
  }

  mine(pi) { return this.cpu === null || pi !== this.cpu; }

  handActions(id) {
    const g = this.g, d = g.def(id), pi = g.s.cards[id].owner;
    const A = [];
    const add = (label, fn, chk) => A.push({ label, fn, err: chk && !chk.ok ? t(chk.err) : null });
    if (d.type === "holomem") {
      add(t(d.bloom === "Debut" ? "a_debut" : d.bloom === "Spot" ? "a_spot" : "a_playBack"), () => this.act(g.playBack(id)), g.canPlayBack(id));
      if (d.bloom !== "Debut" && d.bloom !== "Spot" || !g.s.strict) {
        const tg = g.s.strict ? g.bloomTargets(id) : g.allH(pi).map(h => h.hid);
        add(t("a_bloom"), () => this.pickTarget(t("chooseTarget"), tg.map(x => "h:" + x), hid => this.act(g.bloom(id, hid), r => this.runKeywords(r.effects, "kw_bloom", pi, hid))), tg.length ? { ok: true } : { ok: false, err: "e_bloom" });
      }
    }
    if (d.type === "support") {
      if (g.supportNeedsTarget(id)) {
        const tg = g.allH(pi).filter(h => g.canSupport(id, h.hid).ok).map(h => h.hid);
        add(t("a_attach"), () => this.pickTarget(t("chooseTarget"), tg.map(x => "h:" + x), hid => this.act(g.useSupport(id, hid), () => this.effectToast(d.name, d.text))), tg.length ? { ok: true } : g.canSupport(id, (g.allH(pi)[0] || {}).hid));
      } else add(t("a_support"), () => this.useEvent(id), g.canSupport(id));
    }
    if (d.type === "cheer") A.push({ manual: true, label: t("a_attach") + `（${t("manual")}）`, fn: () => this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mMove(id, { hid, as: "cheer" }))) });
    if (false) add(t("a_attach") + `（${t("manual")}）`, () => this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mMove(id, { hid, as: "cheer" }))));
    A.push({ sep: true });
    if (d.type === "holomem") {
      A.push({ label: `${t("a_placeCenter")}（${t("manual")}）`, fn: () => this.act(g.mPlaceH(id, "center")) });
      A.push({ label: `${t("a_placeCollab")}（${t("manual")}）`, fn: () => this.act(g.mPlaceH(id, "collab")) });
      A.push({ label: `${t("a_bloom")}（${t("manual")}）`, fn: () => this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mMove(id, { hid, as: "stack" }))) });
    }
    if (d.type === "support") A.push({ label: `${t("a_attach")}（${t("manual")}）`, fn: () => this.pickTarget(t("chooseTarget"), g.allH(pi).map(h => "h:" + h.hid), hid => this.act(g.mMove(id, { hid, as: "support" }))) });
    for (const [k, z] of [["a_toArchive", "archive"], ["a_toDeckTop", "deckTop"], ["a_toDeckBottom", "deckBottom"], ["a_toHolopower", "holopower"]]) A.push({ label: t(k), fn: () => this.act(g.mMove(id, z)) });
    A.push({ sep: true }, { info: "detail", label: "ⓘ " + d.name, fn: () => this.showDetail(d.no) });
    return A;
  }

  oshiActions(pi) {
    const g = this.g, p = g.P(pi), d = g.def(p.oshi);
    const A = [];
    for (const sk of d.skills || []) {
      if (sk.kind === "stage") { A.push({ label: `◆ ${sk.name}（${t("stageSkill")}）`, fn: () => this.useOshi(pi, "stage") }); continue; }
      const chk = this.mine(pi) ? g.canOshi(pi, sk.kind) : { ok: false, err: "e_phase" };
      A.push({ label: `${sk.kind === "sp" ? "SP" : "★"} ${sk.name}［${t("holopower")} -${sk.cost}］`, fn: () => this.useOshi(pi, sk.kind), err: chk.ok ? null : t(chk.err) });
    }
    A.push({ sep: true }, { info: "detail", label: "ⓘ " + d.name, fn: () => this.showDetail(d.no) });
    return A;
  }

  hActions(hid) {
    const g = this.g, f = g.findH(hid), d = g.top(f.h), pi = f.pi;
    const A = [];
    const add = (label, fn, chk) => A.push({ label, fn, err: chk && !chk.ok ? t(chk.err) : null });
    const opp = g.opp(pi);
    if (this.mine(pi)) {
      add(t("a_collab"), () => this.act(g.collab(hid), r => this.runKeywords(r.effects, "kw_collab", pi, hid)), g.canCollab(hid));
      if (f.pos === "back") add(t("a_baton"), () => this.baton(hid), g.canBaton(hid));
      // アーカイブのこのホロメンを使ってBloom（「アーカイブにある時のみ使える」ギフト）
      for (const aid of [...new Set(g.P(pi).archive)]) if (g.archiveBloomOk(aid) && g.canBloom(aid, hid).ok) add(`${t("a_bloom")}：アーカイブの${g.def(aid).name}`, () => this.act(g.bloom(aid, hid), r => this.runKeywords(r.effects, "kw_bloom", pi, hid)), { ok: true });
      // マスコットの起動能力「[コラボポジション限定][ターンに1回]自分のメインステップで、サイコロを1回振れる:奇数の時、…バックポジションに移動する」
      for (const sid of f.h.support) { const tx = String(g.def(sid).text || "").normalize("NFKC"); const mm = tx.match(/◆〈([^〉]+)〉に付いていたら能力追加\s*\[コラボポジション限定\]\[ターンに1回\]自分のメインステップで、サイコロを1回振れる:奇数の時、このマスコットが付いているホロメンをバックポジションに移動する/);
        if (!mm || !g.hasName(g.top(f.h), mm[1])) continue; const key = `crow|${sid}|${g.s.turn}`; const used = (g.s.abilityUse || {})[key];
        add(`${g.def(sid).name}：サイコロを振る`, async () => { (g.s.abilityUse = g.s.abilityUse || {})[key] = 1; await this.runEffect(g.def(sid).name, "サイコロを1回振る:奇数の時、このホロメンをバックポジションに移動する。", { pi, hid }); this.render(); }, f.pos === "collab" && !used && g.s.step === "main" && g.s.active === pi ? { ok: true } : { ok: false, err: used ? "e_used" : "e_phase" }); }
      g.artsOf(f.h).forEach((a, i) => {
        const chk = g.canArts(hid, i);
        add(`${t("a_arts")}：${a.name} ${a.dmg}${a.plus ? "+" : ""}${a.borrowed ? `（${a.borrowed}）` : ""}`, () => this.doArts(hid, i), chk);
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
    A.push({ sep: true }, { info: "detail", label: "ⓘ " + d.name, fn: () => this.showDetail(d.no) });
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

  // ------------------------------------------------------------ テキストの自動処理
  fxOn() { return this.cfg.fx && this.app.edition === "ja"; }
  /** カードのテキストを自動で処理する。読めない文は「手動で処理」として表示する */
  async runEffect(label, text, ctx, steps) {
    const g = this.g;
    if (!text && !steps) return ctx;
    const prog = steps ? { steps, auto: 1 } : compile(text);
    if (!this.fxOn() || !prog.auto || this.fx) { this.effectToast(label, text); return ctx; }
    const cpu = this.cpuPoint(ctx.pi);
    if (ctx.lookBonus === undefined && g.stageLookBonus) {
      const fh = ctx.hid && g.findH(ctx.hid);
      ctx.lookBonus = g.stageLookBonus(ctx.pi, ctx.src || (fh ? { def: g.top(fh.h) } : null));
    }
    this.fx = { label, cpu }; g._quiet = true;
    this.closeMenu(); this.render();
    try { ctx = await runSteps(g, prog.steps, ctx, cpu ? this.autoUI() : this.fxUI(ctx.pi)); }
    catch (e) { console.error(e); this.app.toast("✕ " + e.message); }
    finally {
      g._quiet = false; this.fx = null; this.fxManual = null; this.pick = null;
      if (this.picked && !this.picked.until) { this.picked.until = Date.now() + 5000; setTimeout(() => { if (this.pickedNow() === null) this.render(); }, 5100); }
    }
    this.render();
    return ctx;
  }
  /** 「…時に使える」推しスキルを使うか聞いて、使うなら効果を処理し、止めていた続きを行う */
  async handleReact() {
    const g = this.g; const pd = g && g.s.pending[0];
    if (!pd || pd.kind !== "react" || this._reacting || this.fx) return;
    this._reacting = true;
    try {
      const cpu = this.cpuPoint(pd.p), ui = cpu ? this.autoUI() : this.fxUI(pd.p);
      const tf = pd.ctx && pd.ctx.target && g.findH(pd.ctx.target);
      const who = pd.ev === "down" && pd.ctx.down ? pd.ctx.down.name : tf ? g.top(tf.h).name : "";
      const what = t("react_" + pd.ev) + (who ? `（${who}）` : "");
      const labels = pd.opts.map(o => o.sup ? `${o.name} をアーカイブして軽減する` : `${o.kind === "sp" ? "SP" : "★"} ${o.name}（${t("holopower")}-${o.cost}）`);
      const ans = await ui.ask(`${g.P(pd.p).name}：${what}\n${t("reactAsk")}`, [...labels, t("reactNo")]);
      const k = labels.indexOf(ans);
      if (k >= 0) {
        const r = g.reactUse(pd.opts[k].kind);
        if (r.ok !== false) {
          const steps = compile(r.body).steps;
          await this.runEffect(pd.opts[k].sup ? r.name : `${pd.opts[k].kind === "sp" ? "SP" : "★"} ${r.name}`, r.body, Object.assign({ pi: r.pi }, r.ctx || {}), steps.some(st => st.t !== "manual") ? steps : undefined);
        }
      }
      const r2 = g.reactFinish();
      if (this._afterReact && r2 && r2.resumed === "arts") { const fn = this._afterReact; this._afterReact = null; await fn(r2); }
    } catch (e) { console.error(e); }
    finally { this._reacting = false; }
    this.render();
  }
  /** 推しステージスキルなど、エンジンが「選ぶ処理」を頼んできた効果を順に処理する */
  async drainFx() {
    const g = this.g;
    if (!g || this.fx || this._draining) return;
    this._draining = true;
    try {
      while (g.s.fxQueue && g.s.fxQueue.length && g.s.step !== "over") {
        const it = g.s.fxQueue.shift();
        if (it.delayId) { const st = delayedSteps(it.delayId); if (st) await this.runEffect("◆ " + it.label, null, Object.assign({ pi: it.p, hid: it.hid }, it.ctx || {}), st); continue; }
        if (it.ask) { const u = this.cpuPoint(it.p) ? this.autoUI() : this.fxUI(it.p); const y = await u.ask(`${it.label.replace(/（使えます）$/, "")}を使いますか？`, ["使う", "使わない"]); if (y !== "使う") continue; }
        await this.runEffect("◆ " + it.label, it.text, Object.assign({ pi: it.p, hid: it.hid }, it.ctx || {}));
      }
    } finally { this._draining = false; }
  }
  async runKeywords(effects, kw, pi, hid) {
    for (const k of effects || []) await this.runEffect(t(kw) + "「" + k.name + "」", k.text, { pi, hid });
  }
  async precheckText(text, ctx) {
    if (!this.fxOn() || !text) return true;
    const pc = await precheck(this.g, compile(text).steps, ctx, this.fxUI(ctx.pi));
    if (!pc.ok) this.app.toast("✕ " + t("fxCant") + "\n" + pc.text, 4000);
    return pc.ok;
  }
  async useEvent(id) {
    const g = this.g, d = g.def(id), pi = g.s.cards[id].owner;
    if (!(await this.precheckText(d.text, { pi }))) return;
    this.act(g.useSupport(id), () => this.runEffect(d.name, d.text, { pi, prechecked: true, usingCard: id }));
  }
  async artsFx(hid, i, tgt) {
    const g = this.g, f = g.findH(hid), a = g.artsOf(f.h)[i];
    const chk = g.canArts(hid, i, tgt); if (!chk.ok) return this.act(chk);
    if (!this.fxOn() || !a.text) {
      return this.act(g.arts(hid, i, tgt, 0), r => { this.artsToast(a, r); if (a.text) this.effectToast(a.name, a.text); });
    }
    const { pre, post } = splitArts(compile(a.text).steps);
    g.snapshot();                         // アーツと効果をまとめて1回で巻き戻せるように
    const label = `${t("a_arts")}「${a.name}」`;
    const tf0 = tgt && g.findH(tgt);
    let ctx = { pi: f.pi, hid, target: tgt, targetPos: tf0 ? tf0.pos : null, artsPlus: 0, artsName: a.name };
    if (pre.length) ctx = await this.runEffect(label, null, ctx, pre);
    if (g.s.step === "over" || !g.findH(hid)) return this.render();
    if (tgt && !g.findH(tgt)) { this.app.toast(t("fxTargetGone")); return this.render(); }
    g._quiet = true;
    const tgt2 = ctx.retarget || tgt;
    const r = g.arts(hid, i, tgt2, ctx.artsPlus || 0, { declared: true, anyTarget: !!ctx.retarget, splitFront: !!ctx.splitFront });
    g._quiet = false;
    if (r.ok === false) { this.app.toast("✕ " + t(r.err)); return this.render(); }
    const after = async r1 => {
      this.artsToast(a, r1);
      this.render();
      if (post.length && g.s.step !== "over") await this.runEffect(label, null, Object.assign(ctx, { down: r1.down, dealt: r1.dmg ? r1.dmg.total : 0, overkill: r1.overkill || 0, target: tgt2 }), post);
    };
    if (r.deferred) { this._afterReact = after; return this.render(); }
    await after(r);
  }
  artsToast(a, r) {
    if (!r || r.ok === false || !r.dmg) return;
    const d = r.dmg, parts = [d.base];
    if (d.tokkou) parts.push(`${t("tokkou")}+${d.tokkou}`);
    if (d.mod) parts.push(`${d.mod > 0 ? "+" : ""}${d.mod}`);
    if (d.bonus) parts.push(`${t("fxText")}+${d.bonus}`);
    this.app.toast(`${a.name}：${parts.join(" ")} = ${d.total}${r.down ? "｜" + t("fxDown") : ""}`, 3500);
  }
  /** 人が選ぶ画面 */
  /** 効果の選択画面の中で、手札・ステージ（自分・相手）を確認するためのタブ */
  peekHTML(pi) {
    const g = this.g, db = this.app.db, opp = g.opp(pi);
    const P = g.P(pi);
    const holo = (q, h, pos) => {
      const d = g.top(h), hp = g.hpOf(h);
      const cheers = {}; h.cheers.forEach(id => { const c = g.cheerColor(id); cheers[c] = (cheers[c] || 0) + 1; });
      const ch = Object.entries(cheers).map(([c, n]) => `<span class="dot c-${c}"></span>${n}`).join(" ");
      const sup = h.support.map(id => g.def(id).name).join("・");
      return `<div class="pkc${h.rest ? " rest" : ""}"><div class="pkpos">${esc(pos)}${h.rest ? "（" + esc(t("rested")) + "）" : ""}</div>${this.cimg(h.cards.at(-1))}
        <small><b>HP ${Math.max(0, hp - h.dmg)}/${hp}</b>${d.bloom ? "｜" + esc(d.bloom) : ""}</small><small>${esc(t("z_cheer"))} ${ch || "0"}</small>${sup ? `<small class="pksup">${esc(sup)}</small>` : ""}</div>`;
    };
    const stage = q => {
      const Q = g.P(q), out = [];
      if (Q.center) out.push(holo(q, Q.center, t("center")));
      if (Q.collab) out.push(holo(q, Q.collab, t("collab")));
      Q.back.forEach(h => out.push(holo(q, h, t("back"))));
      const info = `${esc(t("z_life"))} ${Q.life.length}｜${esc(t("z_deck"))} ${Q.deck.length}｜${esc(t("z_holo"))} ${Q.holopower.length}｜${esc(t("z_arch"))} ${Q.archive.length}｜${esc(t("hand"))} ${Q.hand.length}`;
      return `<p class="small muted">${info}</p><div class="pkgrid">${out.join("") || `<span class="muted">—</span>`}</div>`;
    };
    const hand = `<div class="pkgrid">${P.hand.map(id => `<div class="pkc">${this.cimg(id)}<small>${esc(g.def(id).name)}</small></div>`).join("") || `<span class="muted">—</span>`}</div>`;
    const tabs = [["fxsel", t("fxTabPick")], ["fxhand", `${t("hand")} ${P.hand.length}`], ["fxme", t("fxTabMine")]];
    if (opp !== null) tabs.push(["fxopp", t("fxTabOpp")]);
    return {
      tabs: `<div class="pktabs">${tabs.map(([k, l], i) => `<button type="button" data-p="${k}"${i ? "" : ' class="on"'}>${esc(l)}</button>`).join("")}</div>`,
      panels: `<div class="pkp" data-p="fxhand" hidden>${hand}</div><div class="pkp" data-p="fxme" hidden>${stage(pi)}</div>${opp !== null ? `<div class="pkp" data-p="fxopp" hidden>${stage(opp)}</div>` : ""}`,
      bind: body => body.querySelectorAll(".pktabs button").forEach(b => b.addEventListener("click", () => {
        body.querySelectorAll(".pktabs button").forEach(x => x.classList.toggle("on", x === b));
        body.querySelectorAll(".pkp").forEach(p => { p.hidden = p.dataset.p !== b.dataset.p; });
      })),
    };
  }
  fxUI(pi) {
    const g = this.g, db = this.app.db, dlg = document.getElementById("modal");
    const pk = () => (pi === 0 || pi === 1) ? this.peekHTML(pi) : null;
    const modalPromise = (html, bind, def) => new Promise(res => {
      let done = false;
      const finish = v => { if (done) return; done = true; dlg.removeEventListener("close", onClose); res(v); if (dlg.open) this.app.closeModal(); };
      const onClose = () => { if (!dlg.open) finish(def()); };
      this.app.modal(html, body => { dlg.addEventListener("close", onClose); bind(body, finish); });
    });
    const posName = { center: t("center"), collab: t("collab"), back: t("back") };
    const pickedLine = () => { const pk = this.pickedNow(); if (!pk) return ""; const names = pk.hids.map(h => g.findH(h)).filter(Boolean).map(f => `<b>${esc(g.top(f.h).name)}</b>（${esc(posName[f.pos] || "")}）`); return names.length ? `<p class="fxpk">${esc(t("fxPickedToast"))}：${names.join("、")}</p>` : ""; };
    const head = title => `<h3 class="fxh">${esc(title)}</h3>${this.fx ? `<p class="small muted">${esc(this.fx.label)}</p>` : ""}${pickedLine()}`;
    return {
      chooseCards: (title, ids, min, max, selectable) => {
        if (!ids.length || max <= 0) return Promise.resolve([]);
        const ok = new Set(selectable || ids);
        const sel = new Set();
        const cnt = selectable ? `<p class="small fxcnt">${esc(t("fxCount", ok.size, ids.length))}</p>` : "";
        const p = pk();
        const html = `${head(title)}${p ? p.tabs : ""}<div class="pkp" data-p="fxsel">${cnt}<div class="fxcards">${ids.map(id => `<button type="button" class="fxc${ok.has(id) ? "" : " dim"}" data-id="${id}"${ok.has(id) ? "" : " disabled"}>${this.cimg(id)}<small>${esc(g.def(id).name)}</small></button>`).join("")}</div></div>${p ? p.panels : ""}
          <div class="fxbar"><span id="fxn"></span><button type="button" id="fxok">${esc(t("ok"))}</button></div>`;
        return modalPromise(html, (body, finish) => {
          if (p) p.bind(body);
          const upd = () => { body.querySelector("#fxn").textContent = `${sel.size} / ${max >= 99 ? t("fxAny") : max}${min ? "（" + t("fxMin", min) + "）" : ""}`; body.querySelector("#fxok").disabled = sel.size < min || sel.size > max; };
          body.querySelectorAll(".fxc").forEach(b => b.addEventListener("click", () => {
            const id = b.dataset.id;
            if (sel.has(id)) sel.delete(id);
            else { if (max === 1) { sel.clear(); body.querySelectorAll(".fxc.on").forEach(x => x.classList.remove("on")); } if (sel.size < max) sel.add(id); }
            b.classList.toggle("on", sel.has(id)); upd();
          }));
          body.querySelector("#fxok").addEventListener("click", () => finish([...sel]));
          upd();
        }, () => [...ok].slice(0, min));
      },
      chooseHolos: (title, hids, n) => new Promise(res => {
        const got = [];
        const next = () => {
          const left = hids.filter(h => !got.includes(h) && g.findH(h));
          if (got.length >= n || !left.length) { this.render(); return res(got); }
          this.pick = { label: `${title}${n > 1 ? `（${got.length + 1}/${n}）` : ""}`, cands: new Set(left.map(h => "h:" + h)), onPick: hid => {
            got.push(hid);
            if (!this.picked || this.picked.fx !== this.fx) this.picked = { fx: this.fx, label: title, hids: [] };
            if (!this.picked.hids.includes(hid)) this.picked.hids.push(hid);
            this.picked.label = title;
            const f = g.findH(hid); if (f) this.app.toast(`${t("fxPickedToast")}：${g.top(f.h).name}`, 2200);
            next();
          }, onCancel: () => res(got) };
          this.render();
        };
        next();
      }),
      ask: (title, opts) => {
        const p = pk();
        return modalPromise(`${head(title)}${p ? p.tabs : ""}<div class="pkp" data-p="fxsel"></div>${p ? p.panels : ""}<div class="fxask">${opts.map((o, i) => `<button type="button" data-i="${i}"${i ? ' class="ghost"' : ""}>${esc(o)}</button>`).join("")}</div>`,
          (body, finish) => { if (p) p.bind(body); body.querySelectorAll(".fxask button").forEach(b => b.addEventListener("click", () => finish(opts[+b.dataset.i]))); },
          () => opts[opts.length - 1]);
      },
      manual: text => new Promise(res => { this.fxManual = { text, done: res }; this.render(); }),
      toast: msg => { this.app.toast(msg); return Promise.resolve(); },
    };
  }
  /** CPU が選ぶ（いちばん上の候補を選ぶ。分からない条件は満たしていない扱い） */
  autoUI() {
    return {
      chooseCards: (title, ids, min, max, selectable) => { const c = selectable || ids; return Promise.resolve(c.slice(0, Math.max(min, Math.min(max, c.length)))); },
      chooseHolos: (title, hids, n) => Promise.resolve(hids.slice(0, n)),
      ask: (title, opts) => Promise.resolve(opts.includes("満たしていない") ? "満たしていない" : opts.includes("はい") ? "はい" : opts[0]),
      manual: () => Promise.resolve(),
      toast: () => Promise.resolve(),
    };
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
    const g = this.g, f = g.findH(hid), a = g.artsOf(f.h)[i];
    const opp = g.opp(f.pi);
    const run = tgt => this.artsFx(hid, i, tgt);
    if (opp === null) return run(null);
    const q = g.P(opp);
    const forced = g.s.strict && g.forcedTarget(opp);
    // 狙える相手：ルールどおりならセンター・コラボ（効果でバックも狙えるときは、狙えるバックも）
    const cands = forced ? ["h:" + forced] : g.allH(opp).filter(h => !g.s.strict || g.canArts(hid, i, h.hid).ok || g.canArts(hid, i, h.hid).err !== "e_target").map(h => "h:" + h.hid);
    if (forced) this.app.toast(t("e_taunt"));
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
    const go = async x => {
      const ok = await this.precheckText(sk.text, { pi });
      if (!ok) return;
      this.act(g.useOshi(pi, kind, x), r => (r.paid && r.paid.length && this.app.toast(`${t("holopower")} ${r.paid.length}${t("cardsArchived")}`, 2200), this.runEffect(`${kind === "sp" ? "SP" : "★"} ${sk.name}`, sk.text, { pi, x, paidCards: r.paid || [], src: { oshi: true } })));
    };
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
    this.app.modal(`<h3>${title}</h3><div class="vlist">${ids.map(id => `<div class="vi">${this.cimg(id)}<div class="vb"><small>${esc(g.def(id).name)}</small>${btns(id)}</div></div>`).join("") || "-"}</div>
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
      <div class="vlist">${list.map(([z, id]) => `<div class="vi" data-id="${id}">${this.cimg(id)}<div class="vb"><small>${esc(g.def(id).name)}</small>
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
  menu(e, all) {
    this.closeMenu();
    // ルールどおりの対戦では、いまできる操作だけを出す（できない操作・手動の操作は出さない）
    let actions = all;
    if (this.g && this.g.s.strict && !this.fxManual && !this._showManual) {
      const hiddenManual = all.some(a => a.manual);
      actions = all.filter(a => a.sep || a.info || (!a.manual && !a.err));
      if (!actions.some(a => !a.sep && a.info !== "detail")) actions.unshift({ note: true, label: t("noAction") });
      if (hiddenManual) actions.push({ sep: true }, { label: "🛠 " + t("showManual"), small: true, fn: () => { this._showManual = true; this.menu(e, all); this._showManual = false; } });
      // 区切り線の整理
      actions = actions.filter((a, i, arr) => !(a.sep && (i === 0 || i === arr.length - 1 || arr[i - 1].sep)));
    }
    const m = document.createElement("div");
    m.className = "menu" + (window.innerWidth < 700 || (window.innerHeight < 540 && window.innerWidth > window.innerHeight) ? " sheet" : "");
    m.innerHTML = actions.map((a, i) => a.sep ? `<hr>` : a.note ? `<div class="mnote">${esc(a.label)}</div>` : `<button data-i="${i}" class="${a.err ? "dis" : ""}${a.small ? " msmall" : ""}${a.manual ? " mman" : ""}"${a.err ? ` title="${esc(a.err)}"` : ""}>${esc(a.label)}${a.err ? `<small>${esc(a.err)}</small>` : ""}</button>`).join("");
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
    if (!this.cfg.undo || !g || !g.canUndo() || this.fx) return;
    clearTimeout(this.cpuTimer);
    g.undo();
    while (g.canUndo() && (this.cpuPoint(this.whoNow()) || g.s.step === "over")) g.undo();
    this.clearModes(); this.render();
  }
  doRedo() {
    const g = this.g;
    if (!this.cfg.undo || !g || !g.canRedo() || this.fx) return;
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
    if (this.fx) return;
    if (pd && pd.kind === "react") { if (!this._reacting) this.cpuTimer = setTimeout(() => this.handleReact(), 450); return; }
    this.cpuTimer = setTimeout(async () => {
      if (!this.g || this.g !== g || this.fx) return;
      // CPU が進めなくなったときの見張り：何も変わらなければ、ステップを進める
      const sig = () => `${g.s.turn}|${g.s.step}|${g.s.pending.length}|${g.s.log.length}`;
      const before = sig();
      let r;
      try { r = runCpu(g, this.cpu); } catch (e) { console.error(e); r = { ok: false }; }
      if ((r && r.ok === false) || (!r && sig() === before)) {
        try { if (g.s.step === "main") g.endMain(); else if (g.s.step === "performance") g.endTurn(); else g.mNextStep(); } catch (e) { console.error(e); }
      }
      if (false) {}
      else if (r && r.effects && r.effects.length && this.fxOn()) {
        const f = r.effects[0].kind === "bloom" ? "kw_bloom" : "kw_collab";
        await this.runKeywords(r.effects, f, this.cpu, r.hid);
        return;   // runEffect の最後の render で次の CPU 行動が予約される
      }
      this.render();
    }, 450);
  }
}
