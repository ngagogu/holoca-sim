// ホロカの対戦エンジン（画面に依存しない。Node でも動く）
// ルールの自動処理：準備（ライフ・マリガン・配置）、ターン進行（リセット・手札・エール・メイン・パフォーマンス・エンド）、
// 配置・ブルーム・コラボ（ホロパワー）・バトンタッチ・サポート（LIMITED）・推しスキルのコスト、
// アーツ（エールの色・特攻）・ダメージ・ダウン・ライフ・勝敗。
// カードごとの効果テキストは自動処理しない（手動操作 m* で反映する）。

import { passiveBonus, passiveMods, triggered, abilityTexts, artsRules, condCheck, parseFilter } from "./effects.js";

const HIST_MAX = 400;   // 巻き戻せる操作の数

export const POS = ["center", "collab", "back"];

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function namesOfCard(c) {
  const s = new Set([c.name]);
  const ex = c.extra || "";
  if (/としても扱う|also regarded as/i.test(ex)) for (const m of ex.matchAll(/〈([^〉]+)〉/g)) s.add(m[1]);
  return s;
}

const LEVEL = { Debut: 0, "1st": 1, "2nd": 2 };

const NKs = x => String(x || "").normalize("NFKC").replace(/[\s゙゛]/g, "");
export class Game {
  /**
   * @param db     { get(no) } カード定義を返すもの
   * @param decks  [{name, oshi, main:{no:count}, cheer:{no:count}}]（1つなら一人回し）
   * @param opts   { strict, first: 0|1|null, seed, names:[...] }
   */
  constructor(db, decks, opts = {}) {
    this.db = db;
    this.hist = [];      // 巻き戻し用の履歴（古い順）
    this.future = [];    // やり直し用（元に戻した分）
    const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
    const s = this.s = {
      strict: opts.strict !== false, solo: decks.length === 1,
      turn: 0, active: 0, first: 0, step: "setup", winner: null,
      cards: {}, nid: 1, hid: 1, players: [], mods: [], pending: [], log: [], seed, rngN: 0,
    };
    decks.forEach((d, pi) => {
      const p = {
        name: (opts.names && opts.names[pi]) || d.name || `P${pi + 1}`,
        oshi: null, deck: [], cheerDeck: [], life: [], holopower: [], hand: [], archive: [],
        center: null, collab: null, back: [],
        mull: 0, freeMull: false, turns: 0, oshiTurn: -1, spUsed: false, batonTurn: -1, limitedTurn: -1, lifeLost: 0, ready: false,
        art: Object.assign({}, d.art || {}),   // デッキで選んだレアリティ（表示だけに使う）
      };
      if (d.oshi) p.oshi = this._newCard(d.oshi, pi);
      for (const [no, n] of Object.entries(d.main || {})) for (let i = 0; i < n; i++) p.deck.push(this._newCard(no, pi));
      for (const [no, n] of Object.entries(d.cheer || {})) for (let i = 0; i < n; i++) p.cheerDeck.push(this._newCard(no, pi));
      s.players.push(p);
    });
    s.first = opts.first === 0 || opts.first === 1 ? opts.first : (this._rand() < 0.5 ? 0 : 1);
    if (s.solo) s.first = 0;
  }

  // ------------------------------------------------------------ 基本
  _rand() { const r = mulberry32(this.s.seed + this.s.rngN * 7919)(); this.s.rngN++; return r; }
  _newCard(no, owner) { const id = "c" + this.s.nid++; this.s.cards[id] = { no, owner }; return id; }
  def(id) { const c = this.s.cards[id]; return c ? (this.db.get(c.no) || { no: c.no, name: c.no, type: "other" }) : null; }
  P(i) { return this.s.players[i]; }
  get me() { return this.s.active; }
  opp(i) { return this.s.solo ? null : 1 - i; }
  shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this._rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
  log(k, ...a) { const e = { k, a, t: this.s.turn }; if (this._quiet) e.fx = 1; this.s.log.push(e); }
  // ---- 巻き戻し：操作の直前の状態を保存しておき、元に戻す・やり直す・地点を選んで戻す
  _point() {
    const s = this.s, pd = s.pending[0];
    return { s: JSON.stringify(s), n: s.log.length, turn: s.turn, step: s.step, who: pd ? pd.p : s.active, pend: pd ? pd.kind : null };
  }
  snapshot() {
    if (this._quiet) return;
    this._savedFuture = this.future;
    this.hist.push(this._point());
    if (this.hist.length > HIST_MAX) this.hist.shift();
    this.future = [];
  }
  _dropSnapshot() { this.hist.pop(); this.future = this._savedFuture || []; }   // 失敗した操作の分を取り消す
  canUndo() { return this.hist.length > 0; }
  canRedo() { return this.future.length > 0; }
  undo() {
    if (!this.hist.length) return false;
    this.future.push(this._point());
    this.s = JSON.parse(this.hist.pop().s);
    return true;
  }
  redo() {
    if (!this.future.length) return false;
    this.hist.push(this._point());
    this.s = JSON.parse(this.future.pop().s);
    return true;
  }
  /** 履歴 k 番目（hist の添字）の地点へ戻る */
  rewindTo(k) {
    if (k < 0 || k >= this.hist.length) return false;
    while (this.hist.length > k) this.undo();
    return true;
  }
  /** 戻れる地点の一覧（新しい順）。label はその地点の「次に行った操作」のログ */
  points() {
    const out = [];
    for (let i = this.hist.length - 1; i >= 0; i--) {
      const h = this.hist[i];
      const next = i + 1 < this.hist.length ? this.hist[i + 1] : this._point();
      const log = this.s.log[h.n] || null;   // ログは追記だけなので、今のログで次の操作の記録を引ける
      out.push({ k: i, turn: h.turn, step: h.step, who: h.who, pend: h.pend, log, nextStep: next.step });
    }
    return out;
  }
  ok(v = {}) { return Object.assign({ ok: true }, v); }
  err(e) { return { ok: false, err: e }; }

  allH(pi) { const p = this.P(pi); return [p.center, p.collab, ...p.back].filter(Boolean); }
  findH(hid) {
    for (let pi = 0; pi < this.s.players.length; pi++) {
      const p = this.P(pi);
      if (p.center && p.center.hid === hid) return { pi, h: p.center, pos: "center" };
      if (p.collab && p.collab.hid === hid) return { pi, h: p.collab, pos: "collab" };
      const h = p.back.find(x => x.hid === hid);
      if (h) return { pi, h, pos: "back" };
    }
    return null;
  }
  top(h) {
    const d = this.def(h.cards[h.cards.length - 1]);
    // 「このターンの間、選んだホロメンは2ndホロメンとしても扱う」
    if (d && h.hid && this.s.mods.length) { const ab = this.s.mods.filter(m => m.alsoBloom && m.hid === h.hid && m.turn === this.s.turn).map(m => m.alsoBloom); if (ab.length) return Object.assign({}, d, { alsoBloom: ab }); }
    return d;
  }
  passive(h) { return passiveBonus(h.support.map(id => this.def(id)), this.top(h)); }
  hpOf(h) { return (this.top(h).hp || 0) + this.passive(h).hp + this.pmods(h).hp; }
  /** ギフトなどの常に働く修正（アーツ+・HP+・受けるダメージ-） */
  pmods(h, info) { try { return passiveMods(this, h, info); } catch { return { arts: 0, hp: 0, cutArts: 0, cutSpecial: 0, costDown: {}, batonDown: 0 }; } }
  /** きっかけで働く能力を、画面側の効果の処理に頼む */
  _trigger(h, ev, extra = {}) {
    let items = [];
    try { items = triggered(this, h, ev, extra); } catch { items = []; }
    for (const it of items) {
      (this.s.fxQueue = this.s.fxQueue || []).push(Object.assign(it, { ctx: Object.assign({}, extra.ctx || {}, it.srcId ? { srcId: it.srcId } : {}) }));
      if (it.ask) it.label += "（使えます）";
      this.log("trig", this.P(it.p).name, it.label);
    }
  }
  /** ステージのすべてのホロメン（とダウンしたホロメン）に、ほかのホロメンの出来事を知らせる */
  _triggerAll(ev, info = {}) {
    const seen = new Set();
    for (const q of [0, 1]) { if (!this.P(q)) continue; for (const h of this.allH(q)) { seen.add(h.hid); this._trigger(h, ev, info); } }
    for (const x of info.extra || []) if (!seen.has(x.h.hid)) this._trigger(x.h, ev, Object.assign({}, info, { sources: x.sources, pos: x.pos }));
  }
  cheerColor(id) { const d = this.def(id); return (d && d.color && d.color[0]) || "any"; }

  /** カードの場所を探す → {pi, zone, h?} */
  locate(id) {
    for (let pi = 0; pi < this.s.players.length; pi++) {
      const p = this.P(pi);
      if (p.oshi === id) return { pi, zone: "oshi" };
      for (const z of ["hand", "deck", "cheerDeck", "life", "holopower", "archive"]) if (p[z].includes(id)) return { pi, zone: z };
      for (const h of this.allH(pi)) {
        if (h.cards.includes(id)) return { pi, zone: "stack", h };
        if (h.cheers.includes(id)) return { pi, zone: "cheer", h };
        if (h.support.includes(id)) return { pi, zone: "support", h };
      }
    }
    return null;
  }
  /** このターンの記録（「このターンにエールがアーカイブされていた」「デッキから3枚以上アーカイブしていた」などの条件用） */
  _stat(pi, k, n = 1) { const P = this.P(pi); if (!P.ts || P.ts.turn !== this.s.turn) P.ts = { turn: this.s.turn }; P.ts[k] = (P.ts[k] || 0) + n; }
  turnStat(pi, k) { const P = this.P(pi); return P.ts && P.ts.turn === this.s.turn ? P.ts[k] || 0 : 0; }
  /** ホロパワーからアーカイブに置かれた時に働くギフト（hBP10-052 儒烏風亭らでん「自分のターンで、このホロメンがホロパワーからアーカイブに置かれた時、このホロメンを自分の手札に加える」） */
  _fromHolopower(id, pi) {
    if (this.s.active !== pi) return;
    const d = this.def(id);
    const k = (d.keywords || []).find(k => k.kind === "gift" && /^(?:自分のターンで、)?このホロメンがホロパワーからアーカイブに置かれた時、このホロメンを自分の手札に加える。?$/.test(String(k.text).trim()));
    if (!k) return;
    const p = this.P(pi), i = p.archive.indexOf(id); if (i < 0) return;
    p.archive.splice(i, 1); p.hand.push(id);
    this.log("trig", p.name, `${k.name}（${d.name}：アーカイブから手札へ）`);
  }
  _detach(id) {
    const L = this.locate(id);
    if (!L) return null;
    const p = this.P(L.pi);
    if (["hand", "deck", "cheerDeck", "life", "holopower", "archive"].includes(L.zone)) p[L.zone].splice(p[L.zone].indexOf(id), 1);
    else if (L.zone === "cheer") L.h.cheers.splice(L.h.cheers.indexOf(id), 1);
    else if (L.zone === "support") L.h.support.splice(L.h.support.indexOf(id), 1);
    else if (L.zone === "stack") {
      L.h.cards.splice(L.h.cards.indexOf(id), 1);
      if (!L.h.cards.length) this._removeHFromStage(L.h, "archive");
    }
    return L;
  }
  _newH(cardId, pi) {
    return { hid: "h" + this.s.hid++, owner: pi, cards: [cardId], cheers: [], support: [], dmg: 0, rest: false, entered: this.s.turn, bloomed: -1, arts: -1 };
  }
  _setPos(pi, h, pos) {
    const p = this.P(pi);
    if (p.center === h) p.center = null;
    if (p.collab === h) p.collab = null;
    p.back = p.back.filter(x => x !== h);
    if (pos === "center") p.center = h; else if (pos === "collab") p.collab = h; else p.back.push(h);
  }
  _removeHFromStage(h, dest = "archive") {
    const pi = h.owner, p = this.P(pi);
    if (p.center === h) p.center = null;
    if (p.collab === h) p.collab = null;
    p.back = p.back.filter(x => x !== h);
    for (const id of h.cards) this._put(id, pi, dest);
    // 「[コラボポジション限定]相手のターンで、自分のセンターホロメンに付いている〈ルーナイト〉をアーカイブする時、アーカイブするかわりに、自分のバックホロメンの〈姫森ルーナ〉に付け替えられる」
    if (this.s.active !== pi && p.center === h && p.collab) for (const k of this.top(p.collab).keywords || []) { const m = String(k.text).normalize("NFKC").match(/^\[コラボポジション限定\]相手のターンで、自分のセンターホロメンに付いている〈([^〉]+)〉をアーカイブする時、アーカイブするかわりに、自分のバックホロメンの〈([^〉]+)〉に付け替えられる/);
      if (!m) continue; const to = p.back.find(b => b !== h && this.hasName(this.top(b), m[2])); if (!to) continue;
      for (const id of h.support.filter(x => this.def(x).name === m[1])) { h.support.splice(h.support.indexOf(id), 1); to.support.push(id); this.log("mAttach", p.name, this.def(id).name, this.top(to).name); } }
    if (h.cheers.length) this._stat(pi, "cheerArchived", h.cheers.length);
    for (const id of [...h.cheers, ...h.support]) p.archive.push(id);
    h.cards = []; h.cheers = []; h.support = [];
  }
  _put(id, pi, dest) {
    const p = this.P(pi);
    if (dest === "hand") p.hand.push(id);
    else if (dest === "deckTop") p.deck.unshift(id);
    else if (dest === "deckBottom") p.deck.push(id);
    else if (dest === "holopower") p.holopower.unshift(id);
    else if (dest === "cheerDeckTop") p.cheerDeck.unshift(id);
    else if (dest === "cheerDeckBottom") p.cheerDeck.push(id);
    else if (dest === "life") p.life.unshift(id);
    else if (dest === "holopowerBottom") p.holopower.push(id);
    else p.archive.push(id);
  }
  isFirstTurnOf(pi) { return this.P(pi).turns <= 1; }
  firstPlayerFirstTurn() { return this.s.active === this.s.first && this.P(this.s.first).turns <= 1; }
  phase() {
    const st = this.s.step;
    if (st === "over") return "over";
    if (st === "setup") return "setup";
    if (st.startsWith("reset")) return "reset";
    return st === "pass" ? "end" : st;
  }

  // ------------------------------------------------------------ 準備
  start() {
    const s = this.s;
    s.players.forEach((p, pi) => {
      this.shuffle(p.deck); this.shuffle(p.cheerDeck);
      const life = (this.def(p.oshi) || {}).life || 0;
      p.life = p.cheerDeck.splice(0, Math.min(life, p.cheerDeck.length));
      this._draw(pi, 7);
    });
    this.log("start", s.players[s.first].name);
    const order = s.solo ? [0] : [s.first, 1 - s.first];
    s.active = s.first;   // 準備中も「先攻」を手番として扱う（先攻から決める）
    for (const pi of order) s.pending.push({ kind: "mulligan", p: pi });
    for (const pi of order) s.pending.push({ kind: "setup", p: pi });
    this._autoPending();
    return this.ok();
  }
  _draw(pi, n) {
    const p = this.P(pi);
    for (let i = 0; i < n && p.deck.length; i++) p.hand.push(p.deck.shift());
  }
  hasDebut(pi) { return this.P(pi).hand.some(id => { const d = this.def(id); return d.type === "holomem" && d.bloom === "Debut"; }); }
  _redraw(pi) {
    const p = this.P(pi);
    p.deck.push(...p.hand); p.hand = [];
    this.shuffle(p.deck); this._draw(pi, 7);
  }
  /** Debut が無い手札の引き直しを自動で行う（1回目は任意マリガン扱い） */
  _forceMulligan(pi) {
    const p = this.P(pi);
    while (!this.hasDebut(pi)) {
      if (!p.freeMull) { p.freeMull = true; this._redraw(pi); this.log("mullFree", p.name); continue; }
      if (p.mull >= 6) { this._lose(pi, "mull"); return false; }
      p.mull++; this._redraw(pi); this.log("mullForced", p.name, p.mull);
    }
    return true;
  }
  _autoPending() {
    // 判断の要らない保留を自動で片付ける
    while (this.s.pending.length && this.s.step !== "over") {
      const pd = this.s.pending[0];
      if (pd.kind === "mulligan" && !this.hasDebut(pd.p)) {
        this.s.pending.shift();
        this.P(pd.p).mullChoice = "forced";
        if (!this._forceMulligan(pd.p)) return;
        continue;   // 引き直した枚数ぶん手札をデッキの下に戻すのは、ステージにホロメンを置いた後（setup の後）
      }
      break;
    }
    if (!this.s.pending.length && this.s.step !== "over") this._advance();
  }

  /** 保留中の選択に答える */
  resolve(choice) {
    const pd = this.s.pending[0];
    if (!pd) return this.err("e_phase");
    this.snapshot();
    const r = this._resolve(pd, choice || {});
    if (!r.ok) { this._dropSnapshot(); return r; }
    this._autoPending();
    return r;
  }
  _resolve(pd, ch) {
    const p = this.P(pd.p);
    switch (pd.kind) {
      case "mulligan": {
        this.s.pending.shift();
        p.mullChoice = ch.mull ? "mull" : "keep";
        if (ch.mull) {
          p.freeMull = true; this._redraw(pd.p); this.log("mullFree", p.name);
          if (!this._forceMulligan(pd.p)) return this.ok();
        }
        return this.ok();
      }
      case "mullReturn": {
        const ids = ch.ids || [];
        if (ids.length !== pd.n || !ids.every(id => p.hand.includes(id))) return this.err("e_target");
        for (const id of ids) { p.hand.splice(p.hand.indexOf(id), 1); p.deck.push(id); }
        this.s.pending.shift(); this.log("mullReturn", p.name, pd.n);
        return this.ok();
      }
      case "setup": {
        const c = ch.center, back = ch.back || [];
        const dc = c && this.def(c);
        if (!dc || !p.hand.includes(c) || dc.type !== "holomem" || dc.bloom !== "Debut") return this.err("e_target");
        if (back.length > 5 || back.includes(c)) return this.err("e_stage");
        for (const id of back) {
          const d = this.def(id);
          if (!p.hand.includes(id) || d.type !== "holomem" || !(d.bloom === "Debut" || d.bloom === "Spot")) return this.err("e_target");
        }
        for (const id of [c, ...back]) p.hand.splice(p.hand.indexOf(id), 1);
        p.center = this._newH(c, pd.p);
        p.back = back.map(id => this._newH(id, pd.p));
        p.ready = true;
        this.s.pending.shift(); this.log("setup", p.name, 1 + back.length);
        // マリガン（Debut が無い引き直し）をした枚数ぶん、ホロメンを置いた後に手札をデッキの下に戻す
        if (p.mull > 0 && p.hand.length) this.s.pending.unshift({ kind: "mullReturn", p: pd.p, n: Math.min(p.mull, p.hand.length) });
        return this.ok();
      }
      case "cheer": case "lifeCheer": {
        const f = this.findH(ch.hid);
        if (!f || f.pi !== pd.p) return this.err("e_target");
        f.h.cheers.push(pd.card);
        this.s.pending.shift();
        this._trigger(f.h, "cheered");
        this.log(pd.kind, p.name, this.s.cards[pd.card].no, this.top(f.h).name);
        if (pd.kind === "cheer") {
          this.s.step = "main";
          // アユンダ・リス：センターが〈アユンダ・リス〉なら、エールステップの後にもう1回エールステップ
          if (this.stageRe(pd.p, /^自分のセンターが〈([^〉]+)〉なら、自分のエールステップの後に、もう1回エールステップを開始する/, m => {
            const P = this.P(pd.p);
            return P.center && this.hasName(this.top(P.center), m[1]) && P.extraCheer !== this.s.turn && P.cheerDeck.length;
          })) {
            const P = this.P(pd.p); P.extraCheer = this.s.turn;
            this.log("stage", P.name, this.stageSkill(pd.p).name, "cheerstep+1");
            this.s.pending.push({ kind: "cheer", p: pd.p, card: P.cheerDeck.shift() });
          }
        }
        this._checkWin();
        return this.ok();
      }
      case "center": {
        const f = this.findH(ch.hid);
        if (!f || f.pi !== pd.p || f.pos !== "back") return this.err("e_target");
        this._setPos(pd.p, f.h, "center");
        this.s.pending.shift(); this.log("toCenter", p.name, this.top(f.h).name);
        return this.ok();
      }
    }
    return this.err("e_phase");
  }

  // ------------------------------------------------------------ ターン進行
  _advance() {
    const s = this.s;
    let guard = 0;
    while (!s.pending.length && s.step !== "over" && guard++ < 50) {
      const pi = s.active, p = this.P(pi);
      switch (s.step) {
        case "setup":
          // ゲーム開始前（デビュー配置の後）に働く推しステージスキル
          if (!s.solo) { this._stage("gameStart", s.first); this._stage("gameStart", 1 - s.first); } else this._stage("gameStart", 0);
          if (s.step === "over") return;
          s.turn = 1; s.active = s.first; this.P(s.first).turns = 1; s.step = "resetActive";
          this.log("turn", s.turn, this.P(s.first).name);
          break;
        case "resetActive":
          if (!this.isFirstTurnOf(pi)) for (const h of this.allH(pi)) {
            if (s.mods.some(m => m.noUnrest && m.hid === h.hid && m.until >= s.turn)) continue;
            // セシリア：自分の〈X〉全員は、リセットステップでアクティブにならない
            if (h.rest && this.stageRe(pi, /^自分の〈([^〉]+)〉全員は、リセットステップでアクティブにならない/, m => this.hasName(this.top(h), m[1]))) continue;
            h.rest = false;
          }
          s.step = "resetCenter"; break;
        case "resetCenter":
          this._needCenter(pi); s.step = "resetCollab"; break;
        case "resetCollab":
          if (p.collab) { const h = p.collab; this._setPos(pi, h, "back"); if (!this._noRestReset(pi, h)) h.rest = true; this.log("collabBack", p.name, this.top(h).name); }
          s.step = "draw"; break;
        case "draw":
          if (!p.deck.length) { this._lose(pi, "deck"); return; }
          this._draw(pi, 1); this.log("draw", p.name);
          s.step = "cheer"; break;
        case "cheer":
          if (p.cheerDeck.length && this.allH(pi).length) {
            const card = p.cheerDeck.shift();
            s.pending.push({ kind: "cheer", p: pi, card });
          } else s.step = "main";
          break;
        case "main": case "performance":
          return;
        case "end":
          this._stage("turnEnd", pi);
          if (s.step === "over") return;
          s.mods = s.mods.filter(m => m.until ? m.until > s.turn : m.turn !== s.turn);
          this._needCenter(pi);
          s.step = "pass"; break;
        case "pass":
          if (s.solo) { s.turn++; }
          else if (s.extraTurn && s.extraTurn.go && s.extraTurn.pi === pi) { s.turn++; s.extraTurn = null; this.log("extraTurn", this.P(pi).name); }   // 「このターンの後に、もう1回自分のターンを開始する」
          else { s.turn++; s.active = 1 - pi; }
          this.P(s.active).turns++;
          this.log("turn", s.turn, this.P(s.active).name);
          s.step = "resetActive"; break;
        default: return;
      }
    }
  }
  _needCenter(pi) {
    const p = this.P(pi);
    if (p.center || !p.back.length) return;
    const act = p.back.filter(h => !h.rest);
    const cand = act.length ? act : p.back;
    if (cand.length === 1) { this._setPos(pi, cand[0], "center"); this.log("toCenter", p.name, this.top(cand[0]).name); }
    else this.s.pending.push({ kind: "center", p: pi, cand: cand.map(h => h.hid) });
  }
  endMain() {
    if (this.s.pending.length || this.s.step !== "main") return this.err("e_phase");
    this.snapshot();
    this.s.step = this.firstPlayerFirstTurn() && (this.s.strict || this.s.solo) ? "end" : "performance";
    if (this.s.step === "end") this._advance();
    else {
      // 宝鐘マリン：コラボホロメンがいれば、このターンにBloomしたセンターの〈宝鐘マリン〉を手札の青ホロメンでもう1回Bloomできる
      const pi = this.s.active, P = this.P(pi);
      this.stageRe(pi, /^自分のパフォーマンスステップが開始する時、自分のコラボホロメンがいるなら、自分のこのターンにBloomしたセンターの〈([^〉]+)〉を、自分の手札の(白|緑|赤|青|紫|黄)ホロメンを使ってもう1回Bloomできる/, m => {
        if (P.collab && P.center && P.center.bloomed === this.s.turn && this.hasName(this.top(P.center), m[1])) {
          P.rebloom = { turn: this.s.turn, hid: P.center.hid, color: { 白: "white", 緑: "green", 赤: "red", 青: "blue", 紫: "purple", 黄: "yellow" }[m[2]] };
          this.log("stage", P.name, this.stageSkill(pi).name, "rebloom");
        }
        return true;
      });
      this._triggerAll("perfStart", { subjectOwner: pi });
      // 予約した効果：「次の（自分／相手）のパフォーマンスステップが開始する時」
      for (const d of this.s.delayed || []) {
        if (d.done || d.at || d.forPi !== pi || (d.turn === this.s.turn && d.inPerf)) continue;
        d.done = true;
        (this.s.fxQueue = this.s.fxQueue || []).push({ label: d.label, text: null, delayId: d.id, p: d.p, hid: d.ctx.hid, ctx: { chosen: d.ctx.chosen } });
        this.log("trig", this.P(d.p).name, d.label);
      }
    }
    return this.ok();
  }
  endTurn(opt = {}) {
    if (this.s.pending.length || !["main", "performance"].includes(this.s.step)) return this.err("e_phase");
    if (!opt.reactDone && this.s.step === "performance" && this.reactOptions(this.s.active, "perfEnd", { key: "pe" }).length) { this.snapshot(); this._offerReact(this.s.active, "perfEnd", { key: "pe" }, { t: "endTurn" }); return this.ok({ deferred: true }); }
    if (!opt.reactDone) this.snapshot();
    if (this.s.step === "performance") this._triggerAll("perfEnd", { subjectOwner: this.s.active });
    for (const d of this.s.delayed || []) { if (d.done || d.at !== "turnEnd" || d.turn !== this.s.turn) continue; d.done = true; (this.s.fxQueue = this.s.fxQueue || []).push({ label: d.label, text: null, delayId: d.id, p: d.p, hid: d.ctx.hid, ctx: { chosen: d.ctx.chosen } }); }
    this._triggerAll("endStart", { subjectOwner: this.s.active });
    if (this.s.extraTurn && this.s.extraTurn.pi === this.s.active && this.s.extraTurn.after === this.s.turn) { this.s.extraTurn.go = true; }
    this.s.step = "end"; this._advance();
    return this.ok();
  }

  // ------------------------------------------------------------ 勝敗
  _lose(pi, why) {
    if (this.s.step === "over" || this.s.solo) { if (this.s.solo) this.log("lose", this.P(pi).name, why); return; }
    this.s.step = "over"; this.s.winner = 1 - pi; this.s.pending = [];
    this.log("lose", this.P(pi).name, why);
  }
  // ------------------------------------------------------------ 推しステージスキル（条件を満たすと自動で働く）
  stageSkill(pi) {
    const d = this.def(this.P(pi).oshi);
    return (d && (d.skills || []).find(s => s.kind === "stage" || /ステージスキル|Stage Skill/i.test(s.label || ""))) || null;
  }
  hasName(d, n) { return !!d && (d.name === n || (d.extra || "").includes("〈" + n + "〉")); }
  /** 起きたこと（trigger）に合う推しステージスキルを処理する。対応していない文は何もしない */
  _stage(trigger, pi, ctx = {}) {
    if (pi === null || pi === undefined || this.s.step === "over") return;
    const sk = this.stageSkill(pi); if (!sk) return;
    const txt = String(sk.text || "").normalize("NFKC");
    const p = this.P(pi), done = what => this.log("stage", p.name, sk.name, what);
    const topToHolo = n => { let k = 0; for (; k < n && p.deck.length; k++) p.holopower.unshift(p.deck.shift()); return k; };
    let m;
    if (trigger === "gameStart" && (m = txt.match(/^ゲーム開始前に、自分のデッキの上から(\d+)枚をホロパワーにする/))) {
      done(`holopower+${topToHolo(+m[1])}`);
    }
    if (trigger === "baton" && (m = txt.match(/^自分の〈([^〉]+)〉がバトンタッチした時、自分のデッキの上から(\d+)枚をホロパワーにする/))) {
      if (ctx.h && this.hasName(this.top(ctx.h), m[1])) done(`holopower+${topToHolo(+m[2])}`);
    }
    if (trigger === "turnEnd") {
      if ((m = txt.match(/^自分のターンが終了する時、自分のセンターホロメンとコラボホロメンが〈([^〉]+)〉なら、自分のデッキの上から(\d+)枚をホロパワーにする。(?:さらに、自分のステージに2ndホロメンがいるなら、自分のデッキを(\d+)枚引く。)?/))) {
        if (p.center && p.collab && this.hasName(this.top(p.center), m[1]) && this.hasName(this.top(p.collab), m[1])) {
          let what = `holopower+${topToHolo(+m[2])}`;
          if (m[3] && this.allH(pi).some(h => this.top(h).bloom === "2nd")) { this._draw(pi, +m[3]); what += ` draw${m[3]}`; }
          done(what);
        }
      }
      if ((m = txt.match(/^自分のターンが終了する時、自分のセンターホロメンが〈([^〉]+)〉で、自分のコラボホロメンがいるなら、手札が(\d+)枚になるまで、自分のデッキを引く/))) {
        if (p.center && p.collab && this.hasName(this.top(p.center), m[1]) && p.hand.length < +m[2]) { const n = Math.min(+m[2] - p.hand.length, p.deck.length); if (n) { this._draw(pi, n); done(`draw${n}`); } }
      }
      if ((m = txt.match(/^自分のターンが終了する時、自分のライフの上から(\d+)枚をエールデッキの下に戻す。(?:自分のライフが(\d+)以下で、自分のコラボが〈([^〉]+)〉なら、戻さない。)?/))) {
        const keep = m[2] && p.life.length <= +m[2] && p.collab && this.hasName(this.top(p.collab), m[3]);
        if (!keep) { let k = 0; for (; k < +m[1] && p.life.length; k++) p.cheerDeck.push(p.life.shift()); if (k) { p.lifeLost = (p.lifeLost || 0) + k; done(`life-${k}`); } }
      }
    }
    // 熱千めら：選ぶ処理（手札をアーカイブ）があるので、画面側で効果として処理する
    if (trigger === "collab" && (m = txt.match(/^自分のホロメンがコラボした時、自分のセンターが〈([^〉]+)〉なら、(自分のデッキを\d+枚引き、手札\d+枚をアーカイブする。)/))) {
      if (p.center && this.hasName(this.top(p.center), m[1])) { done("effect"); (this.s.fxQueue = this.s.fxQueue || []).push({ p: pi, label: sk.name, text: m[2] }); }
    }
    if (trigger === "collab" && (m = txt.match(/^自分のホロメンがコラボした時、自分のセンターが〈([^〉]+)〉なら、自分のエールデッキの上から(\d+)枚を自分のコラボホロメンに送る/))) {
      if (p.center && p.collab && this.hasName(this.top(p.center), m[1])) {
        let k = 0; for (; k < +m[2] && p.cheerDeck.length; k++) p.collab.cheers.push(p.cheerDeck.shift());
        if (k) done(`cheer+${k}`);
      }
    }
    if (trigger === "toDeck" && (m = txt.match(/^自分のターンで、自分の〈([^〉]+)〉が自分の能力でステージからデッキに戻った時、自分のデッキを(\d+)枚引く/))) {
      if (this.s.active === pi && ctx.def && this.hasName(ctx.def, m[1])) { this._draw(pi, +m[2]); done(`draw${m[2]}`); }
    }
    if (trigger === "attach" && (m = txt.match(/^自分の(#\S+?)を持つツールを、〈([^〉]+)〉に付けた時、自分のデッキを(\d+)枚引く/))) {
      const sd = ctx.card && this.def(ctx.card);
      if (sd && sd.sub === "tool" && (sd.tags || []).includes(m[1]) && ctx.h && this.hasName(this.top(ctx.h), m[2])) { this._draw(pi, +m[3]); done(`draw${m[3]}`); }
    }
    if (trigger === "support" && (m = txt.match(/^自分が〈([^〉]+)〉を使った時、自分のエールデッキの上から(\d+)枚を自分の〈([^〉]+)〉に送る。(?:さらに、自分のステージに2ndホロメンがいるなら、自分のデッキを(\d+)枚引く。)?/))) {
      const sd = ctx.card && this.def(ctx.card);
      const to = this.allH(pi).find(h => this.hasName(this.top(h), m[3]));
      if (sd && sd.name === m[1]) {
        let what = "";
        if (to) { let k = 0; for (; k < +m[2] && p.cheerDeck.length; k++) to.cheers.push(p.cheerDeck.shift()); if (k) what += `cheer+${k}`; }
        if (m[4] && this.allH(pi).some(h => this.top(h).bloom === "2nd")) { this._draw(pi, +m[4]); what += ` draw${m[4]}`; }
        if (what) done(what.trim());
      }
    }
    this._checkWin();
  }
  /** 推しステージスキルの文が re に合い、check(m) が真なら true */
  stageRe(pi, re, check = () => true) {
    const sk = this.stageSkill(pi); if (!sk) return false;
    const m = String(sk.text || "").normalize("NFKC").match(re);
    return !!m && !!check(m);
  }
  /** アーツに必要なエール（推しステージスキルで減ることがある：大空スバル） */
  artsCost(pi, h, a) {
    let cost = (a.cost || []).slice();
    const sk = this.stageSkill(pi);
    const m = sk && String(sk.text || "").normalize("NFKC").match(/^自分の〈([^〉]+)〉全員のアーツに必要な(白|緑|赤|青|紫|黄|◇)-(\d+)/);
    if (m && this.hasName(this.top(h), m[1])) {
      const col = { 白: "white", 緑: "green", 赤: "red", 青: "blue", 紫: "purple", 黄: "yellow", "◇": "any" }[m[2]];
      for (let k = 0; k < +m[3]; k++) { const i = cost.indexOf(col); if (i >= 0) cost.splice(i, 1); }
    }
    // 一伊那尓栖：相手のステージのホロメン全員が相手の推しと異なる色なら、〈一伊那尓栖〉のアーツはエールを必要としない
    if (this.stageRe(pi, /^相手のステージのホロメン全員が、相手の推しホロメンと異なる色を持つなら、自分の〈([^〉]+)〉全員のアーツは、エールを必要とせずに使える/, m => {
      if (!this.hasName(this.top(h), m[1])) return false;
      const o = this.opp(pi); if (o === null) return false;
      const oc = (this.def(this.P(o).oshi) || {}).color || [], hs = this.allH(o);
      return hs.length > 0 && hs.every(x => !(this.top(x).color || []).some(c => oc.includes(c)));
    })) return [];
    // 相手のギフト・ツール：「[センターポジション限定]相手のセンターホロメンのバトンタッチに必要な無色が5つ以上なら、相手のセンターホロメンのアーツに必要な無色+2」
    { const o = this.opp(pi), fh = this.findH(h.hid);
      if (o !== null && fh && fh.pos === "center") for (const oh of this.allH(o)) { const fo = this.findH(oh.hid);
        for (const k of this.top(oh).keywords || []) { const m = String(k.text).normalize("NFKC").match(/^\[センターポジション限定\]相手のセンターホロメンのバトンタッチに必要な無色が(\d+)つ以上なら、相手のセンターホロメンのアーツに必要な無色\+(\d+)/); if (m && fo.pos === "center" && (this.top(h).baton || []).length >= +m[1]) for (let k2 = 0; k2 < +m[2]; k2++) cost.push("any"); } } }
    // このターンの間「アーツに必要な無色-N」「エールを必要とせずに使える」
    if (this.s.mods.some(x => x.costFree && x.hid === h.hid && x.turn === this.s.turn)) return [];
    const down = this.s.mods.filter(x => x.costDown && x.kind === "arts" && x.hid === h.hid && x.turn === this.s.turn).reduce((n, x) => n + x.costDown, 0);
    for (let k = 0; k < down; k++) { const i = cost.indexOf("any"); if (i >= 0) cost.splice(i, 1); }
    // 「このターンの間、このホロメンのアーツに必要な赤-2」（色の指定あり）
    for (const x of this.s.mods.filter(x => x.costDownColor && x.hid === h.hid && x.turn === this.s.turn)) for (let k = 0; k < x.costDownColor.n; k++) { const i = cost.indexOf(x.costDownColor.c); if (i >= 0) cost.splice(i, 1); }
    // 「このゲームの間、自分の〈X〉全員のアーツに必要な無色-N」
    for (const gm of this.s.gameMods || []) {
      if (gm.pi !== pi) continue;
      const nm = gm.name.match(/〈([^〉]+)〉/);
      if (nm && !this.hasName(this.top(h), nm[1])) continue;
      for (let k = 0; k < gm.v; k++) { const i = cost.indexOf("any"); if (i >= 0) cost.splice(i, 1); }
    }
    // 常時能力（ギフトなど）による増減
    const pm = this.pmods(h);
    if (pm.allColorless) cost = cost.map(() => "any");
    for (const [c, n] of Object.entries((pm.costDownArts || {})[a.name] || {})) for (let k = 0; k < n; k++) { const i = cost.indexOf(c); if (i >= 0) cost.splice(i, 1); }
    for (const [c, n] of Object.entries(pm.costDown || {})) {
      if (n > 0) for (let k = 0; k < n; k++) { const i = cost.indexOf(c); if (i >= 0) cost.splice(i, 1); }
      else for (let k = 0; k < -n; k++) cost.push(c);
    }
    // 「お互いのアーカイブのエール1色につき、このアーツに必要な無色-1」
    if (/お互いのアーカイブのエール1色につき、このアーツに必要な無色-1/.test(String(a.text || "").normalize("NFKC"))) { const cols = new Set(); for (const q of [pi, this.opp(pi)]) if (q !== null) for (const id of this.P(q).archive) if (this.def(id).type === "cheer") cols.add(this.cheerColor(id)); for (let k = 0; k < cols.size; k++) { const i = cost.indexOf("any"); if (i >= 0) cost.splice(i, 1); } }
    // アーツの文による増減
    const r = artsRules(this, pi, h.hid, a);
    for (const [c, n] of Object.entries(r.costDown)) for (let k = 0; k < n; k++) { const i = cost.indexOf(c); if (i >= 0) cost.splice(i, 1); }
    for (let k = 0; k < r.freeAny; k++) { const i = cost.indexOf("any"); cost.splice(i >= 0 ? i : cost.length - 1, 1); }
    return cost;
  }
  /** 推しの能力（推しスキル・指定の色の〈名前〉の能力）で、デッキの上から公開する枚数の増え方（博衣こより） */
  stageLookBonus(pi, src) {
    const sk = this.stageSkill(pi); if (!sk) return 0;
    const m = String(sk.text || "").normalize("NFKC").match(/^自分のステージの〈([^〉]+)〉1枚につき、自分の推しスキルと自分の(白|緑|赤|青|紫|黄)の〈([^〉]+)〉の能力で、デッキの上から公開する枚数\+(\d+)/);
    if (!m) return 0;
    const col = { 白: "white", 緑: "green", 赤: "red", 青: "blue", 紫: "purple", 黄: "yellow" }[m[2]];
    const ok = src && (src.oshi || (src.def && (src.def.color || []).includes(col) && this.hasName(src.def, m[3])));
    if (!ok) return 0;
    let n = 0;
    for (const h of this.allH(pi)) for (const id of [...h.cards, ...h.support]) if (this.def(id).name === m[1]) n++;
    return n * +m[4];
  }

  /** 獅白ぼたん：このターンに N 回目のアーツを使う時、そのアーツ+ */
  stageArtsCount(pi, h) {
    const sk = this.stageSkill(pi); if (!sk) return 0;
    const m = String(sk.text || "").normalize("NFKC").match(/自分の〈([^〉]+)〉がこのターンに(\d+)回目のアーツを使う時、そのアーツ\+(\d+)/);
    if (!m || !this.hasName(this.top(h), m[1])) return 0;
    const P = this.P(pi), used = P.nameArtsTurn === this.s.turn ? P.nameArts : 0;
    return used + 1 === +m[2] ? +m[3] : 0;
  }
  /** 推しステージスキルによる、ホロメンのアーツ+（常に働くもの） */
  stageArts(pi, h) {
    const sk = this.stageSkill(pi); if (!sk) return 0;
    const txt = String(sk.text || "").normalize("NFKC");
    // AZKi：自分のホロパワー1枚につき、センターの〈AZKi〉のアーツ+20
    const az = txt.match(/^自分のホロパワー1枚につき、自分のセンターホロメンの〈([^〉]+)〉のアーツ\+(\d+)/);
    if (az) return this.P(pi).center === h && this.hasName(this.top(h), az[1]) ? this.P(pi).holopower.length * +az[2] : 0;
    const m = txt.match(/^自分のステージの〈([^〉]+)〉全員のアーツ\+(\d+)。(?:自分のアーカイブに(#\S+?)を持つサポートが(\d+)枚以上あるなら、かわりに、自分のステージの〈[^〉]+〉全員のアーツ\+(\d+)。)?/);
    if (!m || !this.hasName(this.top(h), m[1])) return 0;
    if (m[3] && this.P(pi).archive.filter(id => { const d = this.def(id); return d.type === "support" && (d.tags || []).includes(m[3]); }).length >= +m[4]) return +m[5];
    return +m[2];
  }

  _checkWin() {
    if (this.s.step === "over" || this.s.step === "setup") return;
    for (let pi = 0; pi < this.s.players.length; pi++) {
      const p = this.P(pi);
      if (!p.ready) continue;
      if (p.lifeLost > 0 && p.life.length === 0) { this._lose(pi, "life"); return; }
      if (!this.allH(pi).length) { this._lose(pi, "stage"); return; }
    }
  }

  // ------------------------------------------------------------ 判定
  _mainCheck(pi) {
    if (!this.s.strict) return null;
    if (this.s.pending.length) return "e_phase";
    if (pi !== this.s.active || this.s.step !== "main") return "e_phase";
    return null;
  }
  stageCount(pi) { return this.allH(pi).length; }
  canPlayBack(id) {
    const L = this.locate(id); if (!L || L.zone !== "hand") return this.err("e_target");
    const d = this.def(id);
    if (d.type !== "holomem") return this.err("e_target");
    if (this.s.strict) {
      const e = this._mainCheck(L.pi); if (e) return this.err(e);
      if (!(d.bloom === "Debut" || d.bloom === "Spot")) return this.err("e_target");
    }
    if (this.stageCount(L.pi) >= 6) return this.err("e_stage");
    return this.ok();
  }
  /** アーカイブのこのホロメンを使ってBloomできるか（「自分のアーカイブにホロメンが10枚以上あるなら…アーカイブのこのホロメンを使ってBloomできる」） */
  archiveBloomOk(id) {
    const L = this.locate(id); if (!L || L.zone !== "archive") return false;
    for (const k of this.def(id).keywords || []) { const m = String(k.text).normalize("NFKC").match(/^自分のメインステップで、自分のアーカイブにホロメンが(\d+)枚以上あるなら、自分のホロメンを、アーカイブのこのホロメンを使ってBloomできる/); if (m && this.P(L.pi).archive.filter(x => this.def(x).type === "holomem").length >= +m[1]) return true; }
    return false;
  }
  /** Bloomレベルを無視してBloomできるか */
  _ignoreLevel(pi, id, h) {
    const d = this.def(id), cur = this.top(h), P = this.P(pi);
    for (const k of cur.keywords || []) { const m = String(k.text).normalize("NFKC").match(/^自分のライフが(\d+)以下の間、このホロメンは、自分の手札の(2nd|1st)〈([^〉]+)〉に、Bloomレベルを無視してBloomできる/); if (m && P.life.length <= +m[1] && d.bloom === m[2] && this.hasName(d, m[3])) return true; }
    for (const k of d.keywords || []) { const m = String(k.text).normalize("NFKC").match(/^自分の推しホロメンが〈([^〉]+)〉で、前の相手のターンに自分のホロメンがダウンしていたなら、自分のメインステップに、自分のDebutホロメンを、手札のこのホロメンを使ってBloomレベルを無視してBloomできる/);
      if (m && cur.bloom === "Debut" && this.hasName(this.def(P.oshi), m[1]) && this.s.log.some(e => e.t === this.s.turn - 1 && e.k === "down" && e.a[0] === P.name)) return true; }
    return false;
  }
  canBloom(id, hid) {
    const L = this.locate(id), f = this.findH(hid);
    if (!L || !f || L.pi !== f.pi || (L.zone !== "hand" && !(L.zone === "archive" && this.archiveBloomOk(id)))) return this.err("e_target");
    const d = this.def(id), cur = this.top(f.h);
    if (d.type !== "holomem") return this.err("e_target");
    if (!this.s.strict) return this.ok();
    const P = this.P(L.pi), rb = P.rebloom;
    const reb = rb && rb.turn === this.s.turn && rb.hid === hid && this.s.step === "performance" && !this.s.pending.length && L.pi === this.s.active && (d.color || []).includes(rb.color);
    if (!reb) {
      const e = this._mainCheck(L.pi); if (e) return this.err(e);
      if (this.isFirstTurnOf(L.pi)) return this.err("e_first");
      if (f.h.entered === this.s.turn || f.h.bloomed === this.s.turn) return this.err("e_bloom");
    }
    const a = LEVEL[cur.bloom], b = LEVEL[d.bloom];
    if (a === undefined || b === undefined || b === 0) return this.err("e_bloom");
    if (!(b === a + 1 || (b === a && a >= 1)) && !(b > a && this._ignoreLevel(L.pi, id, f.h))) return this.err("e_bloom");
    const nA = namesOfCard(cur), nB = namesOfCard(d);
    if (![...nB].some(n => nA.has(n))) return this.err("e_bloom");
    if ((d.hp || 0) <= f.h.dmg) return this.err("e_bloom");
    return this.ok();
  }
  bloomTargets(id) { const L = this.locate(id); if (!L) return []; return this.allH(L.pi).filter(h => this.canBloom(id, h.hid).ok).map(h => h.hid); }
  canCollab(hid) {
    const f = this.findH(hid); if (!f) return this.err("e_target");
    const p = this.P(f.pi);
    if (!this.s.strict) return f.pos !== "collab" ? this.ok() : this.err("e_collab");
    const e = this._mainCheck(f.pi); if (e) return this.err(e);
    if (f.pos !== "back" || p.collab) return this.err("e_collab");
    if (f.h.rest) return this.err("e_rest");
    if (!p.deck.length) return this.err("e_collab");
    return this.ok();
  }
  batonCost(pi) {
    const p = this.P(pi); if (!p.center) return [];
    const cost = (this.top(p.center).baton || []).slice();
    // このターンの間「バトンタッチに必要な無色-N」
    let down = this.s.mods.filter(x => x.costDown && x.kind === "baton" && x.hid === p.center.hid && x.turn === this.s.turn).reduce((n, x) => n + x.costDown, 0);
    // 相手のツール：「■[センターポジション・コラボポジション限定]相手のセンターホロメンのバトンタッチに必要な無色+1」
    { const o = this.opp(pi); if (o !== null) for (const oh of this.allH(o)) { const fo = this.findH(oh.hid); if (!["center", "collab"].includes(fo.pos)) continue; for (const id of oh.support) if (/相手のセンターホロメンのバトンタッチに必要な無色\+(\d+)/.test(String(this.def(id).text || "").normalize("NFKC"))) down -= +String(this.def(id).text).normalize("NFKC").match(/相手のセンターホロメンのバトンタッチに必要な無色\+(\d+)/)[1]; } }
    const pd = (this.pmods(p.center).batonDown || 0) + this.s.mods.filter(x => x.batonUp && x.hid === p.center.hid && (x.until ? x.until >= this.s.turn : x.turn === this.s.turn)).reduce((n, x) => n - x.batonUp, 0);
    for (let k = 0; k < down + Math.max(0, pd); k++) { const i = cost.indexOf("any"); if (i >= 0) cost.splice(i, 1); }
    for (let k = 0; k < -Math.min(0, pd); k++) cost.push("any");
    return cost;
  }
  canBaton(hid) {
    const f = this.findH(hid); if (!f) return this.err("e_target");
    const p = this.P(f.pi);
    if (f.pos !== "back" || !p.center) return this.err("e_baton");
    if (!this.s.strict) return this.ok();
    const e = this._mainCheck(f.pi); if (e) return this.err(e);
    if (p.batonTurn === this.s.turn) return this.err("e_used");
    if (f.h.rest || p.center.rest) return this.err("e_rest");
    if (!this.payable(p.center.cheers, this.batonCost(f.pi))) return this.err("e_cheerCost");
    if ((this.s.moveLock || []).some(x => x.pi === f.pi && x.turn === this.s.turn)) return this.err("e_moveLock");
    return this.ok();
  }
  /** エール（id の配列）で cost（色の配列、any=◇）を払えるか */
  /** エールが何色として扱えるか（FUWAMOCO：〈フワワ〉〈モココ〉に付いている赤エールは青エールとしても扱う） */
  cheerColorsOf(id) {
    const c = this.cheerColor(id);
    const L = this.locate(id);
    if (L && L.h && L.zone === "cheer") {
      let extra = null;
      this.stageRe(L.pi, /^自分の\[?((?:〈[^〉]+〉と?)+)\]?に付いている(白|緑|赤|青|紫|黄)エールすべては、(白|緑|赤|青|紫|黄)エールとしても扱う/, m => {
        const names = [...m[1].matchAll(/〈([^〉]+)〉/g)].map(x => x[1]), CJ = { 白: "white", 緑: "green", 赤: "red", 青: "blue", 紫: "purple", 黄: "yellow" };
        if (c === CJ[m[2]] && names.some(n => this.hasName(this.top(L.h), n))) extra = CJ[m[3]];
        return true;
      });
      if (extra) return [c, extra];
      // 「このホロメンに付いている青エールすべては、紫エールとしても扱う」（ギフト）
      for (const k of this.top(L.h).keywords || []) { const mm = String(k.text).normalize("NFKC").match(/このホロメンに付いている(白|緑|赤|青|紫|黄)エールすべては、(白|緑|赤|青|紫|黄)エールとしても扱う/); const CJ = { 白: "white", 緑: "green", 赤: "red", 青: "blue", 紫: "purple", 黄: "yellow" }; if (mm && CJ[mm[1]] === c) return [c, CJ[mm[2]]]; }
    }
    // 「このファンを赤エールとしても扱う」（アーツのエールとして数える）
    const sc = this.supAsCheer(id); if (sc) return [sc];
    return [c];
  }
  /** アーツを使う時、エールとしても扱うファン・マスコット（扱える色。扱えなければ null） */
  supAsCheer(id) {
    const d = this.def(id); if (!d || d.type !== "support" || !d.text) return null;
    const mm = String(d.text).normalize("NFKC").match(/この(?:ファン|マスコット)が付いているホロメンがアーツを使う時、(?:自分の推しホロメンが〈([^〉]+)〉なら、)?この(?:ファン|マスコット)を(白|緑|赤|青|紫|黄)エールとしても扱う/);
    if (!mm) return null;
    const L = this.locate(id); if (!L || !L.h) return null;
    if (mm[1] && !this.hasName(this.def(this.P(L.pi).oshi), mm[1])) return null;
    return { 白: "white", 緑: "green", 赤: "red", 青: "blue", 紫: "purple", 黄: "yellow" }[mm[2]];
  }
  artsPool(h) { return [...h.cheers, ...h.support.filter(id => this.supAsCheer(id))]; }
  payable(cheerIds, cost) { return !!this.autoPay(cheerIds, cost); }
  /** 支払いに使うエールを自動で選ぶ（色指定を先に、◇は残りから。2色として扱えるエールは後回し） */
  autoPay(cheerIds, cost) {
    const pool = [...cheerIds], out = [];
    // 「自分のパフォーマンスステップの間、自分のセンターの〈虎金妃笑虎〉の黄エールすべては、2枚として扱う」
    { const L = cheerIds.length && this.locate(cheerIds[0]); if (L && L.h && this.s.step === "performance" && this.s.active === L.pi && this.P(L.pi).center === L.h && this.stageRe(L.pi, /^自分のパフォーマンスステップの間、自分のセンターの〈([^〉]+)〉の黄エールすべては、2枚として扱う/, m => this.hasName(this.top(L.h), m[1]))) for (const id of cheerIds) if (this.cheerColor(id) === "yellow") pool.push(id); }
    const cols = new Map(pool.map(id => [id, this.cheerColorsOf(id)]));
    for (const c of cost.filter(x => x !== "any")) {
      let i = pool.findIndex(id => cols.get(id).length === 1 && cols.get(id)[0] === c);
      if (i < 0) i = pool.findIndex(id => cols.get(id).includes(c));
      if (i < 0) return null; out.push(pool.splice(i, 1)[0]);
    }
    for (let k = 0; k < cost.filter(x => x === "any").length; k++) { if (!pool.length) return null; out.push(pool.pop()); }
    return out;
  }
  canSupport(id, hid) {
    const L = this.locate(id); if (!L || L.zone !== "hand") return this.err("e_target");
    const d = this.def(id);
    if (d.type !== "support") return this.err("e_target");
    const attach = ["tool", "mascot", "fan"].includes(d.sub);
    if (attach) {
      const f = hid && this.findH(hid);
      if (!f || f.pi !== L.pi) return this.err("e_target");
      if (this.s.strict && (d.sub === "tool" || d.sub === "mascot")) {
        const gift = (this.top(f.h).keywords || []).some(k => k.kind === "gift" && new RegExp(d.sub === "mascot" ? "マスコット|mascot" : "ツール|tool", "i").test(k.text));
        if (!gift && f.h.support.some(x => this.def(x).sub === d.sub)) return this.err("e_tool");
      }
    }
    if (!this.s.strict) return this.ok();
    const e = this._mainCheck(L.pi); if (e) return this.err(e);
    if (d.limited) {
      if (this.firstPlayerFirstTurn()) { const mm = String(d.text || "").normalize("NFKC").match(/このカードは、自分の推しホロメンが〈([^〉]+)〉なら、自分が先攻で最初のターンでも使える/); if (!(mm && this.hasName(this.def(this.P(L.pi).oshi), mm[1]))) return this.err("e_limitedFirst"); }
      { const P = this.P(L.pi), mx = P.limitedMax && P.limitedMax.turn === this.s.turn ? P.limitedMax.n : 1; if (P.limitedTurn === this.s.turn && (P.limitedCount || 0) >= mx) return this.err("e_limited"); }
    }
    return this.ok();
  }
  supportNeedsTarget(id) { const d = this.def(id); return d && d.type === "support" && ["tool", "mascot", "fan"].includes(d.sub); }
  /** 推しスキルのホロパワーと回数の変更（「モコちゃん!」の[ホロパワー:-3]を-2に、[ターンに1回]を[ターンに2回]に） */
  oshiCostAdj(pi, sk) {
    let cost = null, times = 1;
    for (const m of this.s.mods) if (m.oshiCost && m.pi === pi && m.turn === this.s.turn && m.name === sk.name) cost = m.oshiCost;
    for (const h of this.allH(pi)) { const f = this.findH(h.hid);
      for (const k of this.top(h).keywords || []) { const m = String(k.text).normalize("NFKC").match(/^(?:\[(センター|コラボ)ポジション限定\])?自分の(?:SP)?推しスキル「([^」]+)」の\[ホロパワー:-(\d+)\]を\[ホロパワー:-(\d+)\]に変更する/); if (m && m[2] === sk.name && (!m[1] || { センター: "center", コラボ: "collab" }[m[1]] === f.pos)) cost = +m[4]; }
      for (const id of h.support) { const m = String(this.def(id).text || "").normalize("NFKC").match(/このツールが付いているホロメンがセンターホロメンの時、自分の推しスキル「([^」]+)」の\[ターンに1回\]を\[ターンに(\d+)回\]に変更する/); if (m && f.pos === "center" && NKs(m[1]) === NKs(sk.name)) times = +m[2]; } }
    return { cost, times };
  }
  canOshi(pi, kind, x) {
    const p = this.P(pi), d = this.def(p.oshi);
    const sk = (d.skills || []).find(s => s.kind === kind);
    if (!sk || (kind !== "oshi" && kind !== "sp")) return this.err("e_target");
    const adj = this.oshiCostAdj(pi, sk);
    const cost = sk.cost === "X" ? (x ?? 0) : (adj.cost ?? (sk.cost || 0));
    if (p.holopower.length < cost) return this.err("e_holopower");
    if (!this.s.strict) return this.ok({ cost, sk });
    if (kind === "sp" && p.spUsed) return this.err("e_used");
    if (kind === "oshi" && p.oshiTurn === this.s.turn && (p.oshiCount || 0) >= adj.times) return this.err("e_used");
    return this.ok({ cost, sk });
  }
  /** 使えるアーツ（「このホロメンは、自分のステージの#ENを持つホロメン全員のアーツを、すべて使える」を含む） */
  artsOf(h) {
    const own = this.top(h).arts || [];
    const f = this.findH(h.hid); if (!f) return own;
    const g = (this.top(h).keywords || []).map(k => String(k.text).normalize("NFKC").match(/このホロメンは、自分のステージの(#\S+?)を持つホロメン全員のアーツを、すべて使える/)).find(Boolean);
    if (!g) return own;
    const extra = [];
    for (const o of this.allH(f.pi)) { if (o === h || !(this.top(o).tags || []).includes(g[1])) continue; for (const a of this.top(o).arts || []) if (!own.some(x => x.name === a.name) && !extra.some(x => x.name === a.name)) extra.push(Object.assign({}, a, { borrowed: this.top(o).name })); }
    return [...own, ...extra];
  }
  artsOptions(hid) {
    const f = this.findH(hid); if (!f) return [];
    const d = this.top(f.h);
    return this.artsOf(f.h).map((a, i) => {
      let r = this.canArts(hid, i);
      return { i, name: a.name, dmg: a.dmg, plus: a.plus, cost: a.cost, ok: r.ok, err: r.err };
    });
  }
  /** 相手の能力で「アーツの対象はコラボホロメンだけ」になっているか（なっていれば、その hid） */
  forcedTarget(defPi) {
    const P = this.P(defPi);
    if (!P.collab) return null;
    for (const h of this.allH(defPi)) {
      const f = this.findH(h.hid);
      for (const ab of abilityTexts(this, h)) {
        for (const s of String(ab.text || "").normalize("NFKC").split(/(?<=。)|\n/)) {
          const m = s.trim().match(/^(?:\[(センター|コラボ|バック)ポジション限定\])?(?:(.+?)(?:間|なら)、)?相手のホロメンのアーツは、自分のコラボホロメンしか対象にできない。$/);
          if (!m) continue;
          if (m[1] && { センター: "center", コラボ: "collab", バック: "back" }[m[1]] !== f.pos) continue;
          if (m[2] && condCheck(this, defPi, h.hid, m[2].replace(/の$/, "")) !== true) continue;
          return P.collab.hid;
        }
      }
    }
    return null;
  }
  canArts(hid, i, targetHid, opt = {}) {
    const f = this.findH(hid); if (!f) return this.err("e_target");
    const a = this.artsOf(f.h)[i]; if (!a) return this.err("e_target");
    if (targetHid) {
      const g = this.findH(targetHid);
      const nth = (f.h.artsNamesTurn === this.s.turn ? (f.h.artsNames || []).length : 0) + 1;
      if (g && g.pos === "back" && this.s.mods.some(m => m.backTargetName && m.pi === f.pi && m.turn === this.s.turn && this.hasName(this.top(f.h), m.backTargetName) && m.nth === nth) && this.top(g.h).bloom !== "Debut") opt = Object.assign({}, opt, { anyTarget: true });
      const backOk = m => m.backTarget && m.hid === hid && m.turn === this.s.turn && (!m.need || (m.need === "damaged" ? g.h.dmg > 0 : m.need === "notDebut" ? this.top(g.h).bloom !== "Debut" : this.top(g.h).bloom === m.need));
      const pb = g && g.pos === "back" && this.s.strict ? (this.pmods(f.h).backTarget || artsRules(this, f.pi, hid, a).backTarget) : null;
      const pbOk = pb && (pb === true || (pb === "notDebut" ? this.top(g.h).bloom !== "Debut" : this.top(g.h).bloom === pb));
      const anyOk = opt.anyTarget && g && g.pi !== f.pi;
      if (!g || g.pi === f.pi || (this.s.strict && g.pos === "back" && !pbOk && !anyOk && !this.s.mods.some(backOk))) return this.err("e_target");
      const forced = this.s.strict && this.forcedTarget(g.pi);
      if (forced && forced !== targetHid) return this.err("e_taunt");
      if (this.s.strict && /このアーツは、相手のセンターホロメンしか対象にできない/.test(String(a.text || "").normalize("NFKC")) && g.pos !== "center") return this.err("e_target");
      // 「[コラボポジション限定]自分のセンターホロメンに#恐竜を持つツールが付いているなら、相手のホロメンのアーツは、自分のセンターホロメンしか対象にできない」
      if (this.s.strict && g.pos !== "center" && this._onlyCenterTarget(g.pi)) return this.err("e_taunt");

    }
    if (!this.s.strict) return this.ok();
    // 宣言済みのアーツ：先に処理した効果（特殊ダメージなど）で相手のライフが減り、相手がエールを付ける待ちになっていても、アーツのダメージは与える
    const pend = opt.declared ? this.s.pending.filter(pd => pd.p === f.pi) : this.s.pending;
    if (pend.length || f.pi !== this.s.active || this.s.step !== "performance") return this.err("e_phase");
    if (f.pos === "back") return this.err("e_target");
    if (f.h.rest) return this.err("e_rest");
    const rules = artsRules(this, f.pi, hid, a);
    if (rules.blocked) return this.err("e_artsCond");
    for (const id of f.h.support) if (/このホロメンのアーツは、自分のコラボホロメンがいなければ使えない/.test(String(this.def(id).text || "").normalize("NFKC")) && !this.P(f.pi).collab) return this.err("e_artsCond");
    for (const k of this.top(f.h).keywords || []) if (/^■?このホロメンのアーツは、自分のコラボホロメンがいなければ使えない/.test(String(k.text).normalize("NFKC")) && !this.P(f.pi).collab) return this.err("e_artsCond");
    if (f.h.arts === this.s.turn) {
      const used = f.h.artsNamesTurn === this.s.turn ? (f.h.artsNames || []) : [];
      // 常闇トワ：センターの〈常闇トワ〉は、アーツの後に、異なるアーツ名のアーツをもう1回使える
      const towa = f.pos === "center" && used.length === 1 && !used.includes(a.name)
        && this.stageRe(f.pi, /^自分のセンターの〈([^〉]+)〉は、アーツを使った後、そのホロメンが持つ異なるアーツ名のアーツをもう1回使える/, m => this.hasName(this.top(f.h), m[1]));
      // アーツの文「このアーツを使った後、同じアーツ／異なるアーツをもう1回使える」・効果「このターンの間、同じアーツをもう1回使える」
      const last = used[used.length - 1];
      const lastA = this.artsOf(f.h).find(x => x.name === last);
      const lr = lastA ? artsRules(this, f.pi, hid, lastA) : {};
      const textAgain = used.length === 1 && ((lr.again === "same" && a.name === last) || (lr.again === "diff" && a.name !== last));
      const modAgain = used.length === 1 && a.name === last && this.s.mods.some(m => m.again && m.hid === hid && m.turn === this.s.turn);
      if (!towa && !textAgain && !modAgain) return this.err("e_used");
    }
    // アーツを使うと決めた時点で必要なエールを確かめる（その後の効果のコストでエールが減っても、そのアーツは使える）
    if (!opt.declared && !this.payable(this.artsPool(f.h), this.artsCost(f.pi, f.h, a))) return this.err("e_cheerCost");
    return this.ok();
  }
  artsDamage(hid, i, targetHid, bonus = 0) {
    const f = this.findH(hid), g = this.findH(targetHid);
    const a = this.artsOf(f.h)[i];
    let dmg = a.dmg || 0, tk = 0;
    const allCol = g && this.s.mods.some(m => m.allColor && m.hid === g.h.hid && (m.until ? m.until >= this.s.turn : m.turn === this.s.turn));
    const allCol2 = g && ["center", "collab"].includes(g.pos) && this.P(f.pi).center && (this.top(this.P(f.pi).center).keywords || []).some(k => /^\[センターポジション限定\]相手のセンターホロメンとコラボホロメンは、すべての色を持つホロメンとして扱う/.test(String(k.text).normalize("NFKC")));
    const tcol = g ? (allCol || allCol2 ? ["white", "green", "red", "blue", "purple", "yellow"] : (this.top(g.h).color || [])) : [];
    for (const x of a.tokkou || []) if (tcol.includes(x.color)) tk += x.val;
    for (const m of this.s.mods) if (m.tokkouMod && m.hid === hid && m.turn === this.s.turn && tcol.includes(m.tokkouMod.color)) tk += m.tokkouMod.val;
    let mod = this.s.mods.filter(m => (m.until ? m.until >= this.s.turn : m.turn === this.s.turn) && (m.hid === hid)).reduce((s, m) => s + (m.val || 0), 0) + this.passive(f.h).arts + this.pmods(f.h).arts + this.stageArts(f.pi, f.h) + this.stageArtsCount(f.pi, f.h);
    // 「次の相手のターン終了時まで、お互いのステージのホロメン全員のアーツ+40」
    for (const ga of this.s.globalArts || []) if (ga.until >= this.s.turn && (ga.hids || []).includes(hid)) mod += ga.v;
    return { base: dmg, tokkou: tk, mod, bonus, total: Math.max(0, dmg + tk + mod + bonus) };
  }

  // ------------------------------------------------------------ メインの行動
  playBack(id) {
    const r = this.canPlayBack(id); if (!r.ok) return r;
    this.snapshot();
    const L = this._detach(id);
    const h = this._newH(id, L.pi); this.P(L.pi).back.push(h);
    this.log("playBack", this.P(L.pi).name, this.def(id).name);
    this._triggerAll("anyEnter", { subjectH: h, subjectOwner: L.pi, subjectPos: "back", subjectHid: h.hid, ctx: { chosen: [h.hid] } });
    return this.ok({ hid: h.hid });
  }
  bloom(id, hid) {
    const r = this.canBloom(id, hid); if (!r.ok) return r;
    this.snapshot();
    const f = this.findH(hid); const L0 = this._detach(id);
    if (L0 && L0.zone === "archive") this._stat(f.pi, "bloomFromArchive");
    const from = this.top(f.h).name;
    const P0 = this.P(f.pi);
    if (P0.rebloom && P0.rebloom.turn === this.s.turn && this.s.step === "performance") P0.rebloom = null;   // マリンのもう1回は1度だけ
    const LV = { Debut: 0, Spot: 0, "1st": 1, "2nd": 2 }, lv0 = LV[this.top(f.h).bloom] ?? 0;
    f.h.cards.push(id); f.h.bloomed = this.s.turn;
    const d = this.def(id);
    this._trigger(f.h, "bloom");
    if ((LV[d.bloom] ?? 0) > lv0) this._trigger(f.h, "levelUp");
    this.log("bloom", this.P(f.pi).name, from, d.name, d.bloom);
    return this.ok({ hid, effects: (d.keywords || []).filter(k => k.kind === "bloom") });
  }
  collab(hid) {
    const r = this.canCollab(hid); if (!r.ok) return r;
    this.snapshot();
    const f = this.findH(hid), p = this.P(f.pi);
    if (p.deck.length) p.holopower.unshift(p.deck.shift());
    if (p.collab) this._setPos(f.pi, p.collab, "back");
    this._setPos(f.pi, f.h, "collab");
    this.log("collab", p.name, this.top(f.h).name);
    this._stage("collab", f.pi, { h: f.h });
    this._trigger(f.h, "collab");
    this._trigger(f.h, "toCollab");
    this._triggerAll("anyCollab", { subjectH: f.h, subjectOwner: f.pi, subjectPos: "collab", subjectHid: f.h.hid, ctx: { chosen: [f.h.hid] } });
    return this.ok({ hid, effects: (this.top(f.h).keywords || []).filter(k => k.kind === "collab") });
  }
  baton(hid, payIds) {
    const r = this.canBaton(hid); if (!r.ok) return r;
    const f = this.findH(hid), p = this.P(f.pi);
    const cost = this.batonCost(f.pi);
    const pay = payIds || this.autoPay(p.center.cheers, cost) || [];
    if (this.s.strict && (pay.length !== cost.length || !this.payable(pay, cost) || !pay.every(id => p.center.cheers.includes(id)))) return this.err("e_cheerCost");
    this.snapshot();
    const c = p.center;
    for (const id of pay) { c.cheers.splice(c.cheers.indexOf(id), 1); p.archive.push(id); }
    if (pay.length) this._stat(f.pi, "cheerArchived", pay.length);
    this._setPos(f.pi, c, "back");
    this._setPos(f.pi, f.h, "center");
    p.batonTurn = this.s.turn;
    this.log("baton", p.name, this.top(c).name, this.top(f.h).name, pay.length);
    this._stage("baton", f.pi, { h: c });
    this._trigger(c, "batonBack");
    return this.ok();
  }
  useSupport(id, hid) {
    const r = this.canSupport(id, hid); if (!r.ok) return r;
    this.snapshot();
    const L = this._detach(id), p = this.P(L.pi), d = this.def(id);
    if (d.limited) { p.limitedCount = p.limitedTurn === this.s.turn ? (p.limitedCount || 0) + 1 : 1; p.limitedTurn = this.s.turn; }
    if (this.supportNeedsTarget(id)) {
      const f = this.findH(hid); f.h.support.push(id);
      this.log("attach", p.name, d.name, this.top(f.h).name, id);
      if (d.text) this._trigger(f.h, "attached", { zone: L.zone, sources: [{ src: d.sub, name: d.name, text: d.text, card: d, id }] });
      this._trigger(f.h, "gotSupport", { supName: d.name });
      this._stage("attach", L.pi, { h: f.h, card: id });
    } else {
      p.archive.push(id);
      this.log("support", p.name, d.name, id);
    }
    this._stage("support", L.pi, { card: id });
    return this.ok({ text: d.text });
  }
  useOshi(pi, kind, x) {
    const r = this.canOshi(pi, kind, x); if (!r.ok) return r;
    this.snapshot();
    const p = this.P(pi);
    const paid = [];
    for (let i = 0; i < r.cost && p.holopower.length; i++) { const id = p.holopower.shift(); p.archive.push(id); paid.push(id); }   // 新しく置かれたもの（先頭）から
    if (kind === "sp") p.spUsed = true; else { p.oshiCount = p.oshiTurn === this.s.turn ? (p.oshiCount || 0) + 1 : 1; p.oshiTurn = this.s.turn; }
    this.log("oshi", p.name, r.sk.name, r.cost, paid.map(id => this.def(id).name).join("・"));
    for (const id of paid) this._fromHolopower(id, pi);
    this._triggerAll("oshiUsed", { subjectOwner: pi, kind, skill: r.sk.name });
    return this.ok({ text: r.sk.text, name: r.sk.name, paid });
  }

  // ------------------------------------------------------------ 「…時に使える」推しスキル（その時に使うかを聞く）
  /** ev: damage（相手からダメージを受ける時）／down（ダウンした時）／kill（ダウンさせた時）／dealtBack（相手のバックにダメージを与えた時）／special（特殊ダメージを与えた時）／arts（アーツを使った時）／perfEnd */
  reactOptions(pi, ev, info = {}) {
    if (this.s.solo || pi === null || pi === undefined) return [];
    const p = this.P(pi), d = p && this.def(p.oshi); if (!d) return [];
    const out = [];
    // 「相手のターンで、このファン（マスコット）が付いているホロメンがダメージを受ける時、このファンをアーカイブできる:…受けるダメージ-30」
    if (ev === "damage" && info.h && this.s.active !== pi) for (const id of info.h.support) {
      const m = String(this.def(id).text || "").normalize("NFKC").match(/相手のターンで、この(?:ファン|マスコット)が付いているホロメンがダメージを受ける時、この(?:ファン|マスコット)をアーカイブできる:この(?:ファン|マスコット)が付いていたホロメン(?:の|が)?受けるダメージ-(\d+)/);
      if (m && (p.reactNo || {})["sup:" + id] !== `${this.s.turn}|${ev}|${info.key || ""}`) out.push({ kind: "sup:" + id, name: this.def(id).name, cost: 0, body: `そのホロメン1人が受けるダメージ-${m[1]}。`, sup: true });
    }
    for (const sk of d.skills || []) {
      if (sk.kind !== "oshi" && sk.kind !== "sp") continue;
      const t = String(sk.text || "").normalize("NFKC").replace(/\s+/g, "");
      let m = t.match(/^(.*?)時に使える:(.+)$/);
      const rd = t.match(/^自分のホロメン1人が相手からアーツダメージを受ける時、自分のステージの(.+?)1人を選べる:そのダメージを、選んだホロメンがかわりに受ける。/);
      if (rd && ev === "damage" && this.s.active !== pi) m = [t, "相手のターンで、自分のホロメンが相手からダメージを受ける", `REDIRECT:${rd[1]}`];
      if (!m) continue;
      if ((p.reactNo || {})[sk.kind] === `${this.s.turn}|${ev}|${info.key || ""}`) continue;
      if (!this.reactFits(pi, m[1], ev, info)) continue;
      const c = this.canOshi(pi, sk.kind); if (!c.ok || c.cost === undefined) continue;
      if (sk.kind === "sp" && p.spUsed) continue;
      if (sk.kind === "oshi" && p.oshiTurn === this.s.turn) continue;
      out.push({ kind: sk.kind, name: sk.name, cost: c.cost, body: m[2] });
    }
    return out;
  }
  /** 「自分の〈A〉が付いている〈B〉」「#Promiseを持つホロメン」「紫センターホロメン」などが、そのホロメンに当てはまるか */
  reactSubject(phrase, h, pos) {
    if (!h) return false;
    const d = this.top(h);
    let ph = phrase.replace(/^ステージの/, "");
    const am = ph.match(/^〈([^〉]+)〉が付いている〈([^〉]+)〉$/);
    if (am) return this.hasName(d, am[2]) && h.support.some(id => this.def(id).name === am[1]);
    const pm = ph.match(/^(.*?)(センター|コラボ|バック)ホロメン$/);
    if (pm) { if ((pos ?? (this.findH(h.hid) || {}).pos) !== pm[2].replace("センター", "center").replace("コラボ", "collab").replace("バック", "back")) return false; ph = pm[1] + "ホロメン"; }
    if (ph === "ホロメン") return d.type === "holomem";
    const f = parseFilter(ph) || parseFilter(ph + "ホロメン");
    return !!f && f(d);
  }
  reactFits(pi, cond, ev, info) {
    let c = cond;
    if (/^相手のターンで、/.test(c)) { if (this.s.active === pi) return false; c = c.replace(/^相手のターンで、/, ""); }
    if (/^自分のターンで、/.test(c)) { if (this.s.active !== pi) return false; c = c.replace(/^自分のターンで、/, ""); }
    const pre = c.match(/^(.+?)で、(自分の.+)$/);
    if (pre) { if (condCheck(this, pi, null, pre[1]) !== true) return false; c = pre[2]; }
    let m;
    switch (ev) {
      case "damage": return !!(m = c.match(/^自分の(.+?)が相手からダメージを受ける$/)) && this.reactSubject(m[1], info.h);
      case "dealtFront": return !!(m = c.match(/^自分の(.+?)が相手のセンターホロメンかコラボホロメンにダメージを与えた$/)) && this.reactSubject(m[1], info.h);
      case "down": return !!(m = c.match(/^自分の(.+?)がダウンした$/)) && this.reactSubject(m[1], info.h, info.pos);
      case "kill": return !!(m = c.match(/^自分の(.+?)が相手の(センター)?ホロメンをダウンさせた$/)) && (!m[2] || info.targetPos === "center") && this.reactSubject(m[1], info.h);
      case "dealtBack": return !!(m = c.match(/^(?:この推しホロメンか)?自分の(.+?)が相手のバックホロメンにダメージを与えた$/)) && this.reactSubject(m[1], info.h);
      case "special": return /^相手のホロメン1人に特殊ダメージを与えた$/.test(c);
      case "arts": return !!(m = c.match(/^自分の(.+?)がアーツを使った$/)) && this.reactSubject(m[1], info.h);
      case "perfEnd": return /^自分のパフォーマンスステップが終了する$/.test(c) && this.s.active === pi;
    }
    return false;
  }
  /** 使うかを聞く（resume があれば、答えの後でその続きを行う） */
  _offerReact(pi, ev, info, resume = null) {
    const opts = this.reactOptions(pi, ev, info);
    if (!opts.length) return false;
    if (this.s.pending.some(pd => pd.kind === "react" && pd.p === pi && pd.ev === ev && pd.key === (info.key || ""))) return false;
    const pd = { kind: "react", p: pi, ev, key: info.key || "", opts, ctx: info.ctx || {}, resume };
    if (resume) this.s.pending.unshift(pd); else this.s.pending.push(pd);
    return true;
  }
  /** 推しスキルを使う（ホロパワーを払う）。効果の文は画面側で処理する */
  reactUse(kind) {
    const pd = this.s.pending.find(x => x.kind === "react"); if (!pd) return this.err("e_phase");
    const o = pd.opts.find(x => x.kind === kind); if (!o) return this.err("e_target");
    const p = this.P(pd.p), paid = [];
    if (o.sup) { const sid = o.kind.slice(4); const L = this.locate(sid); if (L) { this._detach(sid); p.archive.push(sid); this.log("mMove", p.name, this.def(sid).name, "archive"); } pd.used = kind; return this.ok({ body: o.body, name: o.name, ctx: pd.ctx, pi: pd.p, paid }); }
    for (let i = 0; i < o.cost && p.holopower.length; i++) { const id = p.holopower.shift(); p.archive.push(id); paid.push(id); }
    if (kind === "sp") p.spUsed = true; else p.oshiTurn = this.s.turn;
    this.log("oshi", p.name, o.name, o.cost, paid.map(id => this.def(id).name).join("・"));
    for (const id of paid) this._fromHolopower(id, pd.p);
    this._triggerAll("oshiUsed", { subjectOwner: pd.p, kind, skill: o.name });
    pd.used = kind;
    return this.ok({ body: o.body, name: o.name, ctx: pd.ctx, pi: pd.p, paid });
  }
  /** 答えた後：待ちを外して、止めていた続き（アーツのダメージ・ライフが減る・ターン終了）を行う */
  reactFinish() {
    const i = this.s.pending.findIndex(x => x.kind === "react"); if (i < 0) return this.err("e_phase");
    const pd = this.s.pending.splice(i, 1)[0];
    if (!pd.used) { const p = this.P(pd.p); for (const o of pd.opts) (p.reactNo = p.reactNo || {})[o.kind] = `${this.s.turn}|${pd.ev}|${pd.key}`; }
    else if (String(pd.used).startsWith("sup:")) { /* ファン・マスコットは何度でも */ }
    const rs = pd.resume; if (!rs) return this.ok({ resumed: null });
    if (rs.t === "arts" && this.s.redirect) { const to = this.s.redirect; this.s.redirect = null; if (this.findH(to)) rs.targetHid = to; }
    if (rs.t === "arts") { const r = this.arts(rs.hid, rs.i, rs.targetHid, rs.bonus, Object.assign({}, rs.opt, { reactDone: true, declared: true })); return Object.assign(r, { resumed: "arts" }); }
    if (rs.t === "lifeLoss") { const n = Math.max(0, rs.loss - (this.s.lifeReduce || 0)); this.s.lifeReduce = 0; this._lifeLossNow(rs.pi, n); this._checkWin(); return this.ok({ resumed: "lifeLoss" }); }
    if (rs.t === "endTurn") return Object.assign(this.endTurn({ reactDone: true }), { resumed: "endTurn" });
    return this.ok();
  }
  /** リセットステップでお休みしない（ギフト・このゲームの間の効果） */
  _noRestReset(pi, h) {
    const d = this.top(h);
    for (const k of d.keywords || []) {
      const t = String(k.text).normalize("NFKC");
      if (/このホロメンはリセットステップでお休みしない/.test(t)) return true;
      const m = t.match(/自分のリセットステップで、自分のセンターホロメンが〈([^〉]+)〉の時、このホロメンはバックポジションに移動してもお休みしない/);
      if (m && this.P(pi).center && this.hasName(this.top(this.P(pi).center), m[1])) return true;
    }
    if ((this.s.gameMods || []).some(gm => gm.pi === pi && gm.noRestReset && this.hasName(d, gm.noRestReset))) return true;
    return false;
  }
  /** 「このターンの間、自分のライフは相手の能力で減らない」「相手のパフォーマンスステップの間、自分のライフは相手の能力で減らない」 */
  _lifeLocked(pi) {
    if (this.s.active === pi) return false;
    if ((this.s.lifeLock || []).some(x => x.pi === pi && x.turn === this.s.turn)) return true;
    if (this.s.step === "performance") for (const h of this.allH(pi)) { const f = this.findH(h.hid);
      for (const k of this.top(h).keywords || []) { const m = String(k.text).normalize("NFKC").match(/^\[バックポジション限定\]自分のステージに〈([^〉]+)〉が(\d+)人以上いるなら、相手のパフォーマンスステップの間、自分のライフは相手の能力で減らない/); if (m && f.pos === "back" && this.allH(pi).filter(x => this.hasName(this.top(x), m[1])).length >= +m[2]) return true; } }
    return false;
  }
  _lifeLossNow(pi, loss) {
    const p = this.P(pi);
    if (loss > 0) this._stat(pi, "lifeLost", loss);
    for (let i = 0; i < loss; i++) {
      p.lifeLost++;
      if (!p.life.length) break;
      const card = p.life.shift();
      if (this.allH(pi).length) this.s.pending.push({ kind: "lifeCheer", p: pi, card });
      else p.archive.push(card);
    }
  }

  // ------------------------------------------------------------ パフォーマンス
  arts(hid, i, targetHid, bonus = 0, opt = {}) {
    const r = this.canArts(hid, i, targetHid, opt); if (!r.ok) return r;
    const g = this.findH(targetHid);
    if (!g && !this.s.solo) return this.err("e_target");
    if (!opt.reactDone) this.snapshot();
    const f = this.findH(hid);
    if (!g) {   // 一人回し：相手がいないので数値だけ記録
      const dm = this.artsDamage(hid, i, null, bonus);
      this._artsUsed(f, i);
      this.log("arts", this.P(f.pi).name, this.top(f.h).name, this.artsOf(f.h)[i].name, "-", dm.total, 0);
      return this.ok({ dmg: dm, down: false, text: this.artsOf(f.h)[i].text });
    }
    if (!opt.reactDone) {
      const ro = this.reactOptions(g.pi, "damage", { h: g.h });
      if (ro.length) {
        this.s.pending.unshift({ kind: "react", p: g.pi, ev: "damage", key: g.h.hid, opts: ro, ctx: { chosen: [g.h.hid], target: g.h.hid }, resume: { t: "arts", hid, i, targetHid, bonus, opt } });
        return this.ok({ deferred: true });
      }
    }
    const dm = this.artsDamage(hid, i, targetHid, bonus);
    this._artsUsed(f, i);
    const a = this.artsOf(f.h)[i];
    // 受ける側の軽減（ギフト・マスコットなど）と「このターンの間、受けるダメージ+」
    const dmods = this.pmods(g.h, { attacker: f.h }), amods = this.pmods(f.h);
    let noCut = amods.noCut || artsRules(this, f.pi, hid, a).noCut;
    if (!noCut && (this.top(f.h).keywords || []).some(k => /このホロメンのアーツの対象が自分のアーカイブのエールと同色の相手のホロメンなら、このホロメンのアーツダメージは軽減されない/.test(String(k.text).normalize("NFKC")))) { const ac = new Set(this.P(f.pi).archive.filter(id => this.def(id).type === "cheer").map(id => this.cheerColor(id))); if ((this.top(g.h).color || []).some(c => ac.has(c))) noCut = true; }
    const cut = noCut ? Math.min(0, dmods.cutArts) : dmods.cutArts;
    const taken = this.s.mods.filter(m => m.taken && m.hid === g.h.hid && (m.turn === this.s.turn || m.until >= this.s.turn)).reduce((s2, m) => s2 + m.val, 0);
    let total = Math.max(0, dm.total - cut + taken);
    // 次の相手のターンの間：「センターポジションで最初に受けるアーツダメージ-300」「1stホロメンから受けるアーツダメージ-100」
    for (const m of this.s.mods) {
      if (!m.nextCut || m.until < this.s.turn || m.from > this.s.turn) continue;
      if (m.hid && m.hid !== g.h.hid) continue;
      if (m.name && !(g.h.owner === m.pi && this.hasName(this.top(g.h), m.name))) continue;
      if (m.center && g.pos !== "center") continue;
      if (m.fromBloom && this.top(f.h).bloom !== m.fromBloom) continue;
      if (m.firstOnly && m.used) continue;
      total = Math.max(0, total - m.nextCut); if (m.firstOnly) m.used = true;
    }
    // 「このホロメンがアーツダメージを受ける時、受けるダメージが30~50なら、そのダメージを受けない」
    if (total > 0 && this._artsBand(g.h, total)) total = 0;
    if (dmods.immuneArts && !noCut) total = 0;
    if (dmods.capArts && total >= dmods.capArts && !noCut) total = 0;
    if (total !== dm.total) dm.total = total;
    this.log("arts", this.P(f.pi).name, this.top(f.h).name, a.name, this.top(g.h).name, dm.total, dm.tokkou);
    const tpos = g.pos;
    const left0 = this.hpOf(g.h) - g.h.dmg;
    // 「このアーツダメージは、アーツの対象のホロメンのかわりに、相手のセンターホロメンとコラボホロメンに与える」
    if (opt.splitFront) {
      const P2 = this.P(g.pi); let anyDown = false;
      for (const h2 of [P2.center, P2.collab].filter(Boolean)) { if (this._damage(h2, dm.total, { byArts: true, attacker: f.h })) anyDown = true; }
      this._trigger(f.h, "arts");
      return this.ok({ dmg: dm, down: anyDown, text: a.text, overkill: 0 });
    }
    const down = this._damage(g.h, dm.total, { byArts: true, attacker: f.h });
    this._trigger(f.h, "arts");
    if (dm.total > 0 && !down) this._trigger(f.h, "artsHit", { ctx: { chosen: [targetHid], target: targetHid } });
    if (down) this._trigger(f.h, "kill", { targetPos: tpos });
    if (down && tpos === "center") for (const md of this.s.mods) if (md.killSwap && md.pi === f.pi && md.turn === this.s.turn && this.hasName(this.top(f.h), md.killSwap)) { (this.s.fxQueue = this.s.fxQueue || []).push({ label: "相手はバックホロメン1人を選び、センターと交代", text: "KILLSWAP", hid: f.h.hid, p: f.pi, ctx: {} }); break; }
    if (this.findH(hid)) {
      this._triggerAll("anyArts", { subjectH: f.h, subjectOwner: f.pi, subjectHid: f.h.hid, ctx: { chosen: [f.h.hid] } });
      if (down) this._triggerAll("anyKill", { subjectH: f.h, subjectOwner: f.pi, subjectHid: f.h.hid, ctx: { chosen: [f.h.hid] } });
    }
    // 「…時に使える」推しスキル（自分の番の出来事）
    if (this.findH(hid)) {
      this._offerReact(f.pi, "arts", { h: f.h, key: hid + "|" + i, ctx: { hid } });
      if (down) this._offerReact(f.pi, "kill", { h: f.h, targetPos: tpos, key: targetHid, ctx: { hid } });
      if (!down && tpos === "back" && dm.total > 0) this._offerReact(f.pi, "dealtBack", { h: f.h, key: targetHid, ctx: { chosen: [targetHid], hid } });
    }
    if (this.findH(hid) && (tpos === "center" || tpos === "collab") && dm.total > 0) this._offerReact(f.pi, "dealtFront", { h: f.h, key: targetHid + "|front", ctx: { lastDealt: dm.total, hid } });
    return this.ok({ dmg: dm, down, text: a.text, overkill: down ? Math.max(0, dm.total - left0) : 0 });
  }
  _onlyCenterTarget(q) {
    const P = this.P(q); if (!P.collab) return false;
    for (const k of this.top(P.collab).keywords || []) { const m = String(k.text).normalize("NFKC").match(/^\[コラボポジション限定\]自分のセンターホロメンに(#\S+?)を持つツールが付いているなら、相手のホロメンのアーツは、自分のセンターホロメンしか対象にできない/); if (m && P.center && P.center.support.some(id => this.def(id).sub === "tool" && (this.def(id).tags || []).includes(m[1]))) return true; }
    return false;
  }
  /** 「[センターポジション限定]このホロメンがアーツダメージを受ける時、受けるダメージが30~50なら、そのダメージを受けない」 */
  _artsBand(h, n) {
    const f = this.findH(h.hid); if (!f) return false;
    for (const k of this.top(h).keywords || []) { const m = String(k.text).normalize("NFKC").match(/^(?:\[(センター|コラボ)ポジション限定\])?このホロメンがアーツダメージを受ける時、受けるダメージが(\d+)~(\d+)なら、そのダメージを受けない/); if (m && (!m[1] || { センター: "center", コラボ: "collab" }[m[1]] === f.pos) && n >= +m[2] && n <= +m[3]) return true; }
    return false;
  }
  /** アーツを使った記録（トワのもう1回・ぼたんの回数） */
  _artsUsed(f, i) {
    const a = this.artsOf(f.h)[i], P = this.P(f.pi), t = this.s.turn;
    if (f.h.artsNamesTurn !== t) { f.h.artsNamesTurn = t; f.h.artsNames = []; }
    f.h.artsNames.push(a.name);
    f.h.arts = t;
    // 角巻わため：〈角巻わため〉がアーツを使った時、デッキの上からホロパワーへ
    this.stageRe(f.pi, /^自分の〈([^〉]+)〉がアーツを使った時、自分のデッキの上から(\d+)枚をホロパワーにする/, m => {
      if (!this.hasName(this.top(f.h), m[1])) return false;
      let k = 0; for (; k < +m[2] && P.deck.length; k++) P.holopower.unshift(P.deck.shift());
      if (k) this.log("stage", P.name, this.stageSkill(f.pi).name, `holopower+${k}`);
      return true;
    });
    // 獅白ぼたん：このターンの〈獅白ぼたん〉のアーツの回数
    this.stageRe(f.pi, /^自分の〈([^〉]+)〉がこのターンに(\d+)回目のアーツを使った時、自分のデッキを(\d+)枚引く/, m => {
      if (!this.hasName(this.top(f.h), m[1])) return false;
      if (P.nameArtsTurn !== t) { P.nameArtsTurn = t; P.nameArts = 0; }
      P.nameArts++;
      if (P.nameArts === +m[2]) { this._draw(f.pi, +m[3]); this.log("stage", P.name, this.stageSkill(f.pi).name, `draw${m[3]}`); }
      return true;
    });
  }
  /** 「相手のメインステップの間、このホロメンのHPは相手の能力で減らず、変動しない」 */
  _hpLocked(h, owner) {
    if (this.s.step !== "main" || this.s.active === owner) return false;
    const f = this.findH(h.hid); if (!f) return false;
    const RE = /^(?:\[(センター|コラボ)ポジション(?:・(?:センター|コラボ)ポジション)?限定\])?相手のメインステップの間、(このホロメン|このツールが付いているホロメン|自分のセンターホロメンの〈([^〉]+)〉|自分のお休みしている〈([^〉]+)〉(?:全員)?)のHPは相手の能力で減らず/;
    const PJ = { センター: "center", コラボ: "collab" };
    for (const k of this.top(h).keywords || []) { const m = String(k.text).normalize("NFKC").replace(/^■/, "").match(RE); if (m && m[2] === "このホロメン" && (!m[1] || PJ[m[1]] === f.pos)) return true; }
    for (const id of h.support) { const m = String(this.def(id).text || "").normalize("NFKC").split(/\n+/).map(x => x.replace(/^■/, "")).map(x => x.match(RE)).find(Boolean); if (m && m[2] === "このツールが付いているホロメン") return true; }
    for (const o of this.allH(owner)) { const fo = this.findH(o.hid);
      for (const k of this.top(o).keywords || []) { const m = String(k.text).normalize("NFKC").match(RE); if (!m || (m[1] && PJ[m[1]] !== fo.pos)) continue;
        if (m[3] && f.pos === "center" && this.hasName(this.top(h), m[3])) return true;
        if (m[4] && h.rest && this.hasName(this.top(h), m[4])) return true; } }
    return false;
  }
  _damage(h, n, opt = {}) {
    if (n > 0 && opt.special) { const pm = this.pmods(h); n = pm.immuneSpecial ? 0 : Math.max(0, n - pm.cutSpecial); }
    if (n > 0 && !opt.byArts && this._hpLocked(h, h.owner)) { this.log("hpLocked", this.P(h.owner).name, this.top(h).name); n = 0; }
    h.dmg = Math.max(0, h.dmg + n);
    if (n > 0) this._trigger(h, "damaged", { byArts: !!opt.byArts, n });
    if (n > 0) this._triggerAll("anyDamaged", { subjectH: h, subjectOwner: h.owner, subjectHid: h.hid, byArts: !!opt.byArts, ctx: { chosen: [h.hid] } });
    if (n > 0 && opt.special && opt.attacker && opt.attacker.owner !== h.owner && this.findH(opt.attacker.hid)) this._trigger(opt.attacker, "specialDealt", { n });
    if (n > 0 && opt.special && h.owner !== this.s.active && !opt.noReact && !opt.multi) this._offerReact(this.s.active, "special", { key: h.hid + "|" + this.s.log.length, ctx: { chosen: [h.hid] } });
    if (n > 0 && h.dmg >= this.hpOf(h)) { this._down(h, opt); return true; }
    return false;
  }
  _down(h, opt = {}) {
    const pi = h.owner, p = this.P(pi), d = this.top(h);
    this.log("down", p.name, d.name, d.no);
    // ダウンした時に働く能力：場を離れる前に能力の文を取っておく
    const f0 = this.findH(h.hid);
    const sources = abilityTexts(this, h);
    const downCards = [...h.cards, ...h.support];
    const downInfo = { hid: h.hid, stack: [...h.cards], cheers: [...h.cheers], support: [...h.support], pos: f0 && f0.pos, name: d.name };
    this._trigger(h, "down", { sources, pos: f0 && f0.pos, ctx: { downCards, downName: d.name, down: downInfo } });
    // 能力の特殊ダメージでダウンさせた時も「このホロメンが相手のホロメンをダウンさせた時」が働く（アーツは arts() で扱う）
    if (opt.attacker && !opt.byArts && opt.attacker.owner !== pi && this.findH(opt.attacker.hid)) this._trigger(opt.attacker, "kill", { targetPos: f0 && f0.pos });
    this._removeHFromStage(h, "archive");
    if (opt.noLife) { this._checkWin(); return; }
    let loss = d.lifeLoss || 1;
    // 「このターンの間、…がダウンさせた時、相手のライフ-1／デッキを引く」
    const att = opt.attacker;
    if (att && att.owner !== pi) for (const m of this.s.mods) {
      if (!m.downMod || m.turn !== this.s.turn || m.pi !== att.owner) continue;
      if (m.center && !(f0 && f0.pos === "center")) continue;
      if (m.byArts && !opt.byArts) continue;
      if (m.hid ? m.hid !== att.hid : !(m.filter && (parseFilter(m.filter) || (() => false))(this.top(att)))) continue;
      if (m.life) { loss += m.life; this.log("lifeLoss", p.name, m.life); }
      if (m.draw) { this._draw(m.pi, m.draw); this.log("mDraw", this.P(m.pi).name, m.draw); }
    }
    const fake = { hid: downInfo.hid, owner: pi, cards: downInfo.stack, cheers: downInfo.cheers, support: downInfo.support, dmg: 0 };
    this._triggerAll("anyDown", { subjectH: fake, subjectOwner: pi, subjectPos: downInfo.pos, subjectHid: downInfo.hid, extra: [{ h: fake, sources, pos: downInfo.pos }], ctx: { down: downInfo } });
    if (opt.attacker && !opt.byArts && opt.attacker.owner !== pi && this.findH(opt.attacker.hid)) this._offerReact(opt.attacker.owner, "kill", { h: opt.attacker, targetPos: downInfo.pos, key: downInfo.hid, ctx: { hid: opt.attacker.hid } });
    if (!opt.byArts && this._lifeLocked(pi)) { this.log("lifeLocked", p.name); loss = 0; }
    if (this._offerReact(pi, "down", { h: fake, pos: downInfo.pos, key: downInfo.hid, ctx: { down: downInfo } }, { t: "lifeLoss", pi, loss })) return;
    this._lifeLossNow(pi, loss);
    this._checkWin();
  }

  // ------------------------------------------------------------ 手動操作（効果の反映用。ルールのチェックはしない）
  _m(fn) {
    this.snapshot();
    const r = fn();
    if (r && r.ok === false) { if (!this._quiet) this._dropSnapshot(); return r; }
    this._checkWin();
    return r || this.ok();
  }
  mDraw(pi, n = 1) { return this._m(() => { this._draw(pi, n); this.log("mDraw", this.P(pi).name, n); }); }
  mMove(id, dest, pi) {
    return this._m(() => {
      const L = this.locate(id); if (!L) return this.err("e_target");
      if (typeof dest === "object") {
        const f = this.findH(dest.hid); if (!f) return this.err("e_target");
        this._detach(id);
        if (dest.as === "cheer") f.h.cheers.push(id); else if (dest.as === "stack") f.h.cards.push(id); else f.h.support.push(id);
        if (dest.as === "cheer") this._trigger(f.h, "cheered");
        else if (dest.as !== "stack") { const d = this.def(id); if (d && d.text) this._trigger(f.h, "attached", { zone: L.zone, sources: [{ src: d.sub, name: d.name, text: d.text, card: d, id }] }); if (d) this._trigger(f.h, "gotSupport", { supName: d.name }); }
        this.log("mAttach", this.P(f.pi).name, this.def(id).name, this.top(f.h).name);
        return;
      }
      const owner = pi ?? this.s.cards[id].owner;
      this._detach(id); this._put(id, owner, dest);
      if (dest === "archive" && L.zone === "cheer") this._stat(L.pi, "cheerArchived");
      if (dest === "archive" && L.zone === "deck") this._stat(L.pi, "deckArchived");
      if (dest === "archive" && L.zone === "holopower") this._fromHolopower(id, L.pi);
      this.log("mMove", this.P(owner).name, this.def(id).name, dest);
    });
  }
  mPlaceH(id, pos) {
    return this._m(() => {
      const L = this.locate(id); if (!L) return this.err("e_target");
      const pi = this.s.cards[id].owner, p = this.P(pi);
      if (pos === "back" && this.stageCount(pi) >= 6 && this.s.strict) return this.err("e_stage");
      this._detach(id);
      const h = this._newH(id, pi);
      if (pos === "center" && p.center) this._setPos(pi, p.center, "back");
      if (pos === "collab" && p.collab) this._setPos(pi, p.collab, "back");
      this._setPos(pi, h, pos);
      this.log("mPlace", p.name, this.def(id).name, pos);
    });
  }
  mMoveH(hid, pos) {
    return this._m(() => {
      const f = this.findH(hid); if (!f) return this.err("e_target");
      const p = this.P(f.pi);
      const occ = pos === "center" ? p.center : pos === "collab" ? p.collab : null;
      if (occ && occ !== f.h) this._setPos(f.pi, occ, f.pos === "back" ? "back" : f.pos);
      this._setPos(f.pi, f.h, pos);
      this.log("mMoveH", p.name, this.top(f.h).name, pos);
    });
  }
  mRemoveH(hid, dest) {
    return this._m(() => {
      const f = this.findH(hid); if (!f) return this.err("e_target");
      const name = this.top(f.h).name;
      this._removeHFromStage(f.h, dest);
      this.log("mRemoveH", this.P(f.pi).name, name, dest);
    });
  }
  mDamage(hid, n, opt = {}) {
    if (opt.noLife !== undefined || opt.special === undefined) opt = Object.assign({ special: n > 0 }, opt);
    return this._m(() => {
      const f = this.findH(hid); if (!f) return this.err("e_target");
      this.log("mDamage", this.P(f.pi).name, this.top(f.h).name, n);
      this._damage(f.h, n, opt);
    });
  }
  mRest(hid, v) { return this._m(() => { const f = this.findH(hid); if (f) { f.h.rest = v === undefined ? !f.h.rest : !!v; this.log("mRest", this.P(f.pi).name, this.top(f.h).name, f.h.rest); } }); }
  mShuffle(pi, zone = "deck") { return this._m(() => { this.shuffle(this.P(pi)[zone]); this.log("mShuffle", this.P(pi).name, zone); }); }
  mMod(hid, val, until) { return this._m(() => { const f = this.findH(hid); if (f) { const m = { hid, val, turn: this.s.turn }; if (until) m.until = until; this.s.mods.push(m); this.log("mMod", this.P(f.pi).name, this.top(f.h).name, val); } }); }
  mDice(pi) {
    this.snapshot();
    let v = 1 + Math.floor(this._rand() * 6);
    const fix = (this.s.diceFix || []).find(x => x.pi === pi && x.turn === this.s.turn);   // 「サイコロの目の数すべてを6として扱う」など
    if (fix) v = fix.double ? v * 2 : fix.v;
    this.log("dice", this.P(pi).name, v);
    return this.ok({ value: v });
  }
  /** ライフを直接減らす（減ったライフはエールとしてホロメンに付ける） */
  mLifeLoss(pi, n) {
    return this._m(() => {
      const p = this.P(pi);
      if (this._lifeLocked(pi)) { this.log("lifeLocked", p.name); return; }
      for (let i = 0; i < n && p.life.length; i++) {
        p.lifeLost++;
        const card = p.life.shift();
        if (this.allH(pi).length) this.s.pending.push({ kind: "lifeCheer", p: pi, card }); else p.archive.push(card);
      }
      this.log("lifeLoss", p.name, n);
      this._checkWin();
    });
  }
  /** 残りHPを N にする */
  mSetHP(hid, n) { return this._m(() => { const f = this.findH(hid); if (!f) return this.err("e_target"); f.h.dmg = Math.max(0, this.hpOf(f.h) - n); this.log("mDamage", this.P(f.pi).name, this.top(f.h).name, 0); }); }
  /** ホロメンをステージからデッキ（上か下）に戻す。重なっているカードもデッキへ、エールとサポートはアーカイブへ */
  mReturnHToDeck(hid, where = "bottom", byEffect = true) {
    return this._m(() => {
      const f = this.findH(hid); if (!f) return this.err("e_target");
      const p = this.P(f.pi), d = this.top(f.h), cards = f.h.cards.slice();
      const fake = { hid: f.h.hid, owner: f.pi, cards: cards.slice(), cheers: [], support: [], dmg: 0 }, fpos = f.pos;
      if (f.h.cheers.length) this._stat(f.pi, "cheerArchived", f.h.cheers.length);
      for (const id of [...f.h.cheers, ...f.h.support]) p.archive.push(id);
      f.h.cheers = []; f.h.support = [];
      f.h.cards = [];
      this._triggerAll("anyToDeck", { subjectH: fake, subjectOwner: f.pi, subjectPos: fpos, subjectHid: fake.hid });
      this._removeHFromStage(f.h, "archive");
      if (where === "top") p.deck.unshift(...cards.reverse()); else p.deck.push(...cards);
      this.log("toDeck", p.name, d.name, d.no);
      if (byEffect) this._stage("toDeck", f.pi, { def: d });
    });
  }
  /** 効果によるBloom（ターンの制限は見ないが、名前とBloomレベルは確かめる） */
  mBloomFx(id, hid) {
    return this._m(() => {
      const f = this.findH(hid), d = this.def(id); if (!f || !d) return this.err("e_target");
      const top = this.top(f.h);
      const a = LEVEL[top.bloom], b = LEVEL[d.bloom];
      const nameOk = d.name === top.name || (d.extra || "").includes("〈" + top.name + "〉") || (top.extra || "").includes("〈" + d.name + "〉");
      if (!nameOk || a === undefined || b === undefined || b === 0 || !(b === a + 1 || (b === a && a >= 1))) return this.err("e_bloom");
      this._detach(id);
      f.h.cards.push(id); f.h.bloomed = this.s.turn;
      this.log("bloom", this.P(f.pi).name, d.name, top.name);
      this._trigger(f.h, "bloom");
    });
  }
  mCheerTop(pi, hid) {
    return this._m(() => {
      const p = this.P(pi), f = this.findH(hid);
      if (!p.cheerDeck.length || !f) return this.err("e_target");
      const id = p.cheerDeck.shift(); f.h.cheers.push(id);
      this._trigger(f.h, "cheered");
      this.log("mAttach", p.name, this.def(id).name, this.top(f.h).name);
    });
  }
  mLifeToH(pi, hid) {
    return this._m(() => {
      const p = this.P(pi), f = this.findH(hid);
      if (!p.life.length || !f) return this.err("e_target");
      const id = p.life.shift(); f.h.cheers.push(id); p.lifeLost++;
      this.log("lifeCheer", p.name, this.s.cards[id].no, this.top(f.h).name);
    });
  }
  /** 準備やターンの進行を手動で進める（一人回し向け） */
  mNextStep() {
    if (this.s.pending.length) return this.err("e_phase");
    if (this.s.step === "main") return this.endMain();
    if (this.s.step === "performance") return this.endTurn();
    this.snapshot(); this._advance(); return this.ok();
  }
}
