// node --test engine.test.mjs  （エンジンのルール処理の試験）
import test from "node:test";
import assert from "node:assert/strict";
import { Game } from "./engine.js";
import { runCpu } from "./ai.js";
import { simulateProb } from "./probcore.js";
import { openPack, buildPools } from "./packcore.js";

const CARDS = [
  { no: "T-001", name: "そら", type: "oshi", color: ["white"], life: 5, skills: [{ kind: "oshi", name: "S1", cost: 1, limit: "turn", text: "" }, { kind: "sp", name: "SP", cost: 2, limit: "game", text: "" }] },
  { no: "T-002", name: "そら", type: "holomem", color: ["white"], hp: 60, bloom: "Debut", baton: ["any"], arts: [{ name: "A", cost: ["any"], dmg: 30, plus: false, tokkou: [] }] },
  { no: "T-003", name: "そら", type: "holomem", color: ["white"], hp: 150, bloom: "1st", baton: ["any"], arts: [{ name: "B", cost: ["white", "any"], dmg: 50, plus: false, tokkou: [] }] },
  { no: "T-004", name: "そら", type: "holomem", color: ["white"], hp: 190, bloom: "2nd", baton: ["any", "any"], arts: [{ name: "C", cost: ["white", "white", "any"], dmg: 100, plus: true, tokkou: [{ color: "red", val: 50 }] }] },
  { no: "T-005", name: "そら", type: "holomem", buzz: true, lifeLoss: 2, color: ["white"], hp: 240, bloom: "1st", baton: ["any"], arts: [{ name: "D", cost: ["white"], dmg: 60, plus: false, tokkou: [] }] },
  { no: "T-006", name: "あずき", type: "holomem", color: ["red"], hp: 70, bloom: "Debut", baton: ["any"], arts: [{ name: "E", cost: ["any"], dmg: 20, plus: false, tokkou: [] }] },
  { no: "T-007", name: "スタッフ", type: "support", sub: "staff", limited: true, text: "3枚引く" },
  { no: "T-008", name: "マイク", type: "support", sub: "tool", text: "+10" },
  { no: "T-009", name: "白エール", type: "cheer", color: ["white"] },
  { no: "T-010", name: "赤エール", type: "cheer", color: ["red"] },
  { no: "T-011", name: "スポット", type: "holomem", color: [], hp: 50, bloom: "Spot", baton: ["any"], arts: [] },
];
const db = { m: new Map(CARDS.map(c => [c.no, c])), get(no) { return this.m.get(no); } };
const DECK = { name: "d", oshi: "T-001", main: { "T-002": 12, "T-003": 10, "T-004": 6, "T-005": 2, "T-006": 8, "T-007": 4, "T-008": 4, "T-011": 4 }, cheer: { "T-009": 14, "T-010": 6 } };

function setupGame(opts = {}) {
  const g = new Game(db, [DECK, DECK], Object.assign({ first: 0, seed: 7 }, opts));
  g.start();
  while (g.s.pending.length) {
    const pd = g.s.pending[0];
    const p = g.P(pd.p);
    if (pd.kind === "mulligan") g.resolve({ mull: false });
    else if (pd.kind === "mullReturn") g.resolve({ ids: p.hand.slice(0, pd.n) });
    else if (pd.kind === "setup") {
      const c = p.hand.find(id => g.def(id).bloom === "Debut");
      g.resolve({ center: c, back: p.hand.filter(id => id !== c && ["Debut", "Spot"].includes(g.def(id).bloom)).slice(0, 2) });
    } else if (pd.kind === "cheer") g.resolve({ hid: g.P(pd.p).center.hid });
    else break;
  }
  return g;
}

test("準備：ライフ・手札・配置", () => {
  const g = setupGame();
  for (const p of g.s.players) {
    assert.equal(p.life.length, 5);
    assert.ok(p.center);
    assert.equal(p.deck.length + p.hand.length + g.allH(g.s.players.indexOf(p)).reduce((s, h) => s + h.cards.length, 0), 50);
  }
  assert.equal(g.s.step, "main");
  assert.equal(g.s.turn, 1);
  assert.equal(g.s.active, 0);
  // 先攻1ターン目もドローとエールは行う
  assert.equal(g.P(0).center.cheers.length, 1);
});

test("強制マリガン：Debut が来るまで引き直し、ホロメンを置いた後に回数分をデッキ下へ", () => {
  const noDebut = { name: "x", oshi: "T-001", main: { "T-002": 1, "T-007": 49 }, cheer: { "T-009": 20 } };
  let found = false;
  for (let seed = 1; seed < 400 && !found; seed++) {
    const g = new Game(db, [noDebut], { seed });
    g.start();
    if (!(g.P(0).mull > 0)) continue;
    // まずステージにホロメンを置く（戻すのはその後）
    assert.equal(g.s.pending[0].kind, "setup");
    const c = g.P(0).hand.find(id => g.def(id).bloom === "Debut");
    assert.ok(g.resolve({ center: c, back: [] }).ok);
    const pd = g.s.pending[0];
    if (pd && pd.kind === "mullReturn") {
      found = true;
      assert.ok(g.P(0).center);
      assert.equal(pd.n, Math.min(g.P(0).mull, g.P(0).hand.length));
      const before = g.P(0).hand.length;
      const ids = g.P(0).hand.filter(id => g.def(id).bloom !== "Debut").slice(0, pd.n);
      assert.ok(g.resolve({ ids }).ok);
      assert.deepEqual(g.P(0).deck.slice(-pd.n), ids);   // 戻したカードはデッキの下（この後ターンが始まってドローする）
    }
  }
  assert.ok(found);
});

test("先攻1ターン目：ブルーム不可・LIMITED不可・パフォーマンスなし", () => {
  const g = setupGame();
  const p = g.P(0);
  const first = p.hand.find(id => g.def(id).bloom === "1st");
  if (first) assert.equal(g.canBloom(first, p.center.hid).ok, false);
  const staff = g._newCard("T-007", 0); p.hand.push(staff);
  assert.equal(g.canSupport(staff).err, "e_limitedFirst");
  g.endMain();
  // パフォーマンスを飛ばして相手のターンへ
  assert.equal(g.s.active, 1);
});

test("ブルーム・コラボ・バトンタッチ・アーツ・ダウン・ライフ", () => {
  const g = setupGame();
  g.endMain();                       // P1 1ターン目 → P2
  while (g.s.pending.length) g.resolve({ hid: g.P(g.s.pending[0].p).center.hid });
  assert.equal(g.s.active, 1);
  g.endMain(); g.endTurn();          // P2 何もしない
  while (g.s.pending.length) g.resolve({ hid: g.P(g.s.pending[0].p).center.hid });
  assert.equal(g.s.active, 0); assert.equal(g.s.turn, 3);
  const p = g.P(0);
  // ブルーム（同じ名前の 1st）
  const st = g._newCard("T-003", 0); p.hand.push(st);
  const wrong = g._newCard("T-004", 0); p.hand.push(wrong);
  assert.equal(g.canBloom(wrong, p.center.hid).ok, false, "Debut→2nd は不可");
  if (g.top(p.center).name === "そら") {
    assert.ok(g.bloom(st, p.center.hid).ok);
    assert.equal(g.canBloom(wrong, p.center.hid).ok, false, "同じターンに2回は不可");
  }
  // コラボでホロパワー+1
  const back = p.back[0];
  if (back) {
    const hp = p.holopower.length;
    assert.ok(g.collab(back.hid).ok);
    assert.equal(p.holopower.length, hp + 1);
    assert.equal(g.canCollab(p.back[0] ? p.back[0].hid : "x").ok, false);
  }
  // アーツ（エールを足して、相手センターへ）
  for (let i = 0; i < 3; i++) p.center.cheers.push(g._newCard("T-009", 0));
  g.endMain();
  assert.equal(g.s.step, "performance");
  const tgt = g.P(1).center;
  tgt.dmg = g.hpOf(tgt) - 10;
  const lifeBefore = g.P(1).life.length;
  const opt = g.artsOptions(p.center.hid).find(o => o.ok);
  assert.ok(opt);
  const r = g.arts(p.center.hid, opt.i, tgt.hid);
  assert.ok(r.ok); assert.ok(r.down);
  assert.equal(g.P(1).life.length, lifeBefore - 1);
  assert.equal(g.s.pending[0].kind, "lifeCheer");
  assert.equal(g.canArts(p.center.hid, opt.i).ok, false, "同じホロメンは1回まで");
});

test("特攻とBuzzのライフ-2", () => {
  const g = setupGame();
  const p = g.P(0), q = g.P(1);
  const h = g._newH(g._newCard("T-004", 0), 0);
  const red = g._newH(g._newCard("T-006", 1), 1);
  q.back.push(red);
  p.back.push(h);
  const dm = g.artsDamage(h.hid, 0, red.hid, 0);
  assert.equal(dm.tokkou, 50); assert.equal(dm.total, 150);
  const buzz = g._newH(g._newCard("T-005", 1), 1);
  q.back.push(buzz);
  const before = q.life.length;
  g.mDamage(buzz.hid, 240);
  assert.equal(q.life.length, before - 2);
});

test("バトンタッチ：コストを払って交代、ターンに1回", () => {
  const g = setupGame();
  const p = g.P(0);
  if (!p.back.length) return;
  p.center.cheers.push(g._newCard("T-009", 0));
  const b = p.back[0];
  const c = p.center;
  const n = c.cheers.length;
  assert.ok(g.baton(b.hid).ok);
  assert.equal(p.center, b);
  assert.equal(c.cheers.length, n - 1);
  assert.ok(c.rest === false && p.back.includes(c));
  assert.equal(g.canBaton(c.hid).err, "e_used");
});

test("勝敗：デッキ切れ・ステージ0", () => {
  const g = setupGame();
  g.P(1).deck = [];
  g.endMain();
  assert.equal(g.s.step, "over"); assert.equal(g.s.winner, 0);
  const g2 = setupGame();
  for (const h of g2.allH(1)) g2._removeHFromStage(h);
  g2._checkWin();
  assert.equal(g2.s.winner, 0);
});

test("元に戻す", () => {
  const g = setupGame();
  const n = g.P(0).hand.length;
  g.mDraw(0, 2);
  assert.equal(g.P(0).hand.length, n + 2);
  g.undo();
  assert.equal(g.P(0).hand.length, n);
});

test("CPU 同士で最後まで対戦できる", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const g = new Game(db, [DECK, DECK], { seed, first: seed % 2 });
    g.start();
    let steps = 0;
    while (g.s.step !== "over" && steps++ < 5000) {
      const who = g.s.pending.length ? g.s.pending[0].p : g.s.active;
      runCpu(g, who);
    }
    assert.equal(g.s.step, "over", "seed " + seed + " ended at turn " + g.s.turn);
    assert.ok(g.s.turn < 200);
  }
});

test("確率：初手に Debut が無い確率がほぼ理論値", () => {
  const deck = { oshi: "T-001", main: { "T-002": 4, "T-007": 46 }, cheer: { "T-009": 20 } };
  const r = simulateProb(db, deck, { trials: 20000, turns: 3, conds: [], seed: 3 });
  // C(46,7)/C(50,7)
  let p = 1; for (let i = 0; i < 7; i++) p *= (46 - i) / (50 - i);
  assert.ok(Math.abs(r.pNoDebutExact - p) < 1e-9);
  assert.ok(Math.abs(r.pNoDebut - p) < 0.015, r.pNoDebut + " vs " + p);
});

test("開封：1パック8枚、当たり枠", () => {
  const prints = [];
  for (let i = 1; i <= 40; i++) prints.push({ no: "X-" + i, rare: "C", img: "c" + i, sets: ["S"] });
  for (let i = 1; i <= 20; i++) prints.push({ no: "U-" + i, rare: "U", img: "u" + i, sets: ["S"] });
  for (let i = 1; i <= 10; i++) prints.push({ no: "R-" + i, rare: "R", img: "r" + i, sets: ["S"] });
  prints.push({ no: "RR-1", rare: "RR", img: "rr", sets: ["S"] }, { no: "SR-1", rare: "SR", img: "sr", sets: ["S"] });
  const rates = { packSize: 8, packsPerBox: 12, slots: [{ count: 5, pick: { C: 1 } }, { count: 2, pick: { U: 1 } }, { count: 1, pick: { R: 8, RR: 4 } }], hits: { SR: 12 }, hitReplaces: "C" };
  const pools = buildPools(prints, "S");
  let rnd = 0.1; const rng = () => (rnd = (rnd * 9301 + 49297) % 233280 / 233280);
  const pack = openPack(pools, rates, rng);
  assert.equal(pack.length, 8);
  assert.ok(pack.some(p => p.rare === "SR"), "期待値12/BOX→毎パック当たり");
});

test("巻き戻し：元に戻す・やり直す・地点指定", () => {
  const g = setupGame();
  const h0 = g.P(0).hand.length;
  g.mDraw(0, 1); g.mDraw(0, 2); g.mDraw(0, 3);
  assert.equal(g.P(0).hand.length, h0 + 6);
  g.undo(); assert.equal(g.P(0).hand.length, h0 + 3);
  g.undo(); assert.equal(g.P(0).hand.length, h0 + 1);
  assert.ok(g.canRedo());
  g.redo(); assert.equal(g.P(0).hand.length, h0 + 3);
  g.redo(); assert.equal(g.P(0).hand.length, h0 + 6);
  assert.equal(g.canRedo(), false);
  // 地点一覧（新しい順）。先頭は直前の操作の前
  const pts = g.points();
  assert.equal(pts[0].log.k, "mDraw"); assert.equal(pts[0].log.a[1], 3);
  const p2 = pts.find(p => p.log && p.log.k === "mDraw" && p.log.a[1] === 2);
  g.rewindTo(p2.k);
  assert.equal(g.P(0).hand.length, h0 + 1);
  assert.equal(g.future.length, 2);
  // 戻った後に別の操作をすると、先の履歴は消える
  g.mDraw(0, 1);
  assert.equal(g.canRedo(), false);
  // 失敗した操作は履歴に残らない
  const n = g.hist.length;
  assert.equal(g.resolve({ hid: "nope" }).ok, false);
  assert.equal(g.hist.length, n);
});

test("推しステージスキルは推しスキルとして使えない", () => {
  const g = setupGame();
  const d = g.def(g.P(0).oshi);
  d.skills = [{ kind: "stage", name: "ST", cost: null, text: "" }, ...d.skills.filter(s => s.kind !== "stage")];
  for (let i = 0; i < 3; i++) g.P(0).holopower.push(g._newCard("T-007", 0));
  assert.equal(g.canOshi(0, "stage").ok, false);
  assert.ok(g.canOshi(0, "oshi").ok, "ステージスキルを押しても推しスキルは使える");
  d.skills = d.skills.filter(s => s.kind !== "stage");
});

test("マリガンは先攻から決め、決めた内容が残る", async () => {
  const { Game } = await import("./engine.js");
  const cards = [
    { no: "O", name: "o", type: "oshi", color: ["white"], life: 5, skills: [] },
    { no: "D", name: "d", type: "holomem", color: ["white"], hp: 100, bloom: "Debut", arts: [] },
    { no: "C", name: "c", type: "cheer", color: ["white"] },
  ];
  const db = { m: new Map(cards.map(c => [c.no, c])), get(no) { return this.m.get(no); } };
  const deck = { oshi: "O", main: { D: 50 }, cheer: { C: 20 } };
  const g = new Game(db, [deck, deck], { first: 1, seed: 1 });
  g.start();
  assert.equal(g.s.pending[0].kind, "mulligan");
  assert.equal(g.s.pending[0].p, 1);          // 先攻（プレイヤー2）が先
  g.resolve({ mull: false });
  assert.equal(g.P(1).mullChoice, "keep");
  assert.equal(g.s.pending[0].p, 0);          // 次に後攻
  g.resolve({ mull: true });
  assert.equal(g.P(0).mullChoice, "mull");
});

test("推しステージスキル：ゲーム開始前にデッキの上から10枚をホロパワーに（らでん）", async () => {
  const { Game } = await import("./engine.js");
  const cards = [
    { no: "R", name: "儒烏風亭らでん", type: "oshi", color: ["blue"], life: 5, skills: [{ kind: "stage", name: "知識あふれる文化人", text: "ゲーム開始前に、自分のデッキの上から10枚をホロパワーにする（ホロパワーは1枚ずつ置く）。" }] },
    { no: "O", name: "o", type: "oshi", color: ["white"], life: 5, skills: [] },
    { no: "D", name: "d", type: "holomem", color: ["blue"], hp: 100, bloom: "Debut", arts: [] },
    { no: "C", name: "c", type: "cheer", color: ["blue"] },
  ];
  const db = { m: new Map(cards.map(c => [c.no, c])), get(no) { return this.m.get(no); } };
  const g = new Game(db, [{ oshi: "R", main: { D: 50 }, cheer: { C: 20 } }, { oshi: "O", main: { D: 50 }, cheer: { C: 20 } }], { first: 0, seed: 2 });
  g.start();
  while (g.s.pending.length) {
    const pd = g.s.pending[0];
    if (pd.kind === "mulligan") g.resolve({ mull: false });
    else if (pd.kind === "setup") g.resolve({ center: g.P(pd.p).hand[0], back: [] });
    else g.resolve({ hid: g.allH(pd.p)[0].hid });
  }
  assert.equal(g.P(0).holopower.length, 10);
  assert.equal(g.P(1).holopower.length, 0);
  assert.ok(g.s.log.some(e => e.k === "stage"));
  // 50 - 7（手札）- 10 - 1（1ターン目のドロー）+ 1（センターに出した分は手札から）
  assert.equal(g.P(0).deck.length, 50 - 7 - 10 - 1);
});

test("推しステージスキル：スバルのコスト・トワのもう1回・ぼたんの回数・リスのエール・めらの効果", async () => {
  const { Game } = await import("./engine.js");
  const mk = (oshiName, stage, holoName, arts) => {
    const cards = [
      { no: "OS", name: oshiName, type: "oshi", color: ["white"], life: 5, skills: [{ kind: "stage", name: "st", text: stage }] },
      { no: "OO", name: "o", type: "oshi", color: ["white"], life: 5, skills: [] },
      { no: "H", name: holoName, type: "holomem", color: ["white"], hp: 500, bloom: "Debut", arts },
      { no: "C", name: "c", type: "cheer", color: ["white"] },
    ];
    const db = { m: new Map(cards.map(c => [c.no, c])), get(no) { return this.m.get(no); } };
    const g = new Game(db, [{ oshi: "OS", main: { H: 50 }, cheer: { C: 20 } }, { oshi: "OO", main: { H: 50 }, cheer: { C: 20 } }], { first: 1, seed: 3 });
    g.start();
    let k = 0;
    while (k++ < 200 && g.s.step !== "over") {
      const pd = g.s.pending[0];
      if (pd) {
        if (pd.kind === "mulligan") g.resolve({ mull: false });
        else if (pd.kind === "setup") g.resolve({ center: g.P(pd.p).hand[0], back: [g.P(pd.p).hand[1]] });
        else g.resolve({ hid: g.P(pd.p).center.hid });
        continue;
      }
      if (g.s.active === 0 && g.s.step === "main") break;
      if (g.s.step === "main") g.endMain(); else g.endTurn();
    }
    return g;
  };
  // スバル：白-1
  let g = mk("大空スバル", "自分の〈大空スバル〉全員のアーツに必要な白-1。", "大空スバル", [{ name: "A", cost: ["white", "white"], dmg: 10 }]);
  assert.deepEqual(g.artsCost(0, g.P(0).center, g.top(g.P(0).center).arts[0]), ["white"]);
  // リス：エールステップがもう1回（センターにエールが2枚）
  g = mk("アユンダ・リス", "自分のセンターが〈アユンダ・リス〉なら、自分のエールステップの後に、もう1回エールステップを開始する。", "アユンダ・リス", []);
  assert.equal(g.P(0).center.cheers.length, 2);
  // トワ：異なるアーツ名ならもう1回
  g = mk("常闇トワ", "自分のセンターの〈常闇トワ〉は、アーツを使った後、そのホロメンが持つ異なるアーツ名のアーツをもう1回使える。", "常闇トワ",
    [{ name: "A", cost: [], dmg: 10 }, { name: "B", cost: [], dmg: 10 }]);
  g.endMain();
  const me = g.P(0).center.hid, opp = g.P(1).center.hid;
  assert.equal(g.arts(me, 0, opp).ok, true);
  assert.equal(g.canArts(me, 0, opp).ok, false);    // 同じアーツ名はだめ
  assert.equal(g.arts(me, 1, opp).ok, true);        // 異なるアーツ名はもう1回
  assert.equal(g.canArts(me, 0, opp).ok, false);
  // めら：コラボした時、画面に効果の処理を頼む
  g = mk("熱千めら", "自分のホロメンがコラボした時、自分のセンターが〈熱千めら〉なら、自分のデッキを1枚引き、手札1枚をアーカイブする。", "熱千めら", []);
  assert.equal(g.collab(g.P(0).back[0].hid).ok, true);
  assert.equal(g.s.fxQueue.length, 1);
});

test("推しステージスキル：マリンはパフォーマンスの開始時にもう1回Bloomできる", async () => {
  const { Game } = await import("./engine.js");
  const cards = [
    { no: "OS", name: "宝鐘マリン", type: "oshi", color: ["red"], life: 5, skills: [{ kind: "stage", name: "st", text: "自分のパフォーマンスステップが開始する時、自分のコラボホロメンがいるなら、自分のこのターンにBloomしたセンターの〈宝鐘マリン〉を、自分の手札の青ホロメンを使ってもう1回Bloomできる。" }] },
    { no: "OO", name: "o", type: "oshi", color: ["white"], life: 5, skills: [] },
    { no: "D", name: "宝鐘マリン", type: "holomem", color: ["blue"], hp: 100, bloom: "Debut", arts: [] },
    { no: "F", name: "宝鐘マリン", type: "holomem", color: ["blue"], hp: 150, bloom: "1st", arts: [] },
    { no: "C", name: "c", type: "cheer", color: ["blue"] },
  ];
  const db = { m: new Map(cards.map(c => [c.no, c])), get(no) { return this.m.get(no); } };
  const g = new Game(db, [{ oshi: "OS", main: { D: 25, F: 25 }, cheer: { C: 20 } }, { oshi: "OO", main: { D: 50 }, cheer: { C: 20 } }], { first: 1, seed: 4 });
  g.start();
  let k = 0;
  while (k++ < 300 && g.s.step !== "over") {
    const pd = g.s.pending[0];
    if (pd) {
      if (pd.kind === "mulligan") g.resolve({ mull: false });
      else if (pd.kind === "setup") { const H = g.P(pd.p).hand.filter(id => g.def(id).bloom === "Debut"); g.resolve({ center: H[0], back: H.slice(1, 3) }); }
      else g.resolve({ hid: g.P(pd.p).center.hid });
      continue;
    }
    if (g.s.active === 0 && g.s.step === "main" && g.P(0).turns >= 2) break;
    if (g.s.step === "main") g.endMain(); else g.endTurn();
  }
  const P = g.P(0);
  const firsts = () => P.hand.filter(id => g.def(id).bloom === "1st");
  while (firsts().length < 2) P.hand.push(P.deck.splice(P.deck.findIndex(id => g.def(id).bloom === "1st"), 1)[0]);
  assert.equal(g.bloom(firsts()[0], P.center.hid).ok, true);
  assert.equal(g.collab(P.back[0].hid).ok, true);
  assert.equal(g.canBloom(firsts()[0], P.center.hid).ok, false);   // メインでは2回目はできない
  g.endMain();
  assert.equal(g.bloom(firsts()[0], P.center.hid).ok, true);        // パフォーマンスの開始時に、もう1回
  assert.equal(g.canBloom(firsts()[0], P.center.hid).ok, false);    // 1度だけ
});

test("ギフト：受けるダメージ-・挑発・ダウンした時に手札へ戻す", async () => {
  const { Game } = await import("./engine.js");
  const cards = [
    { no: "O", name: "o", type: "oshi", color: ["white"], life: 5, skills: [] },
    { no: "A", name: "あ", type: "holomem", color: ["white"], hp: 100, bloom: "Debut", arts: [{ name: "X", cost: [], dmg: 60 }] },
    { no: "G", name: "ぎ", type: "holomem", color: ["white"], hp: 100, bloom: "Debut", arts: [],
      keywords: [{ kind: "gift", name: "かたい", text: "このホロメンが受けるダメージ-20。" }] },
    { no: "T", name: "た", type: "holomem", color: ["white"], hp: 50, bloom: "Debut", arts: [],
      keywords: [{ kind: "gift", name: "まもる", text: "[コラボポジション限定]相手のホロメンのアーツは、自分のコラボホロメンしか対象にできない。" },
                 { kind: "gift", name: "もどる", text: "相手のターンで、このホロメンがダウンした時、このホロメンを手札に戻す。" }] },
    { no: "C", name: "c", type: "cheer", color: ["white"] },
  ];
  const db = { m: new Map(cards.map(c => [c.no, c])), get(no) { return this.m.get(no); } };
  const g = new Game(db, [{ oshi: "O", main: { A: 50 }, cheer: { C: 20 } }, { oshi: "O", main: { G: 25, T: 25 }, cheer: { C: 20 } }], { first: 0, seed: 7 });
  g.start();
  let k = 0;
  while (g.s.pending.length && k++ < 50) {
    const pd = g.s.pending[0];
    if (pd.kind === "mulligan") g.resolve({ mull: false });
    else if (pd.kind === "setup") {
      const P = g.P(pd.p);
      if (pd.p === 1) {
        for (const no of ["G", "T"]) if (!P.hand.some(id => g.def(id).no === no)) { const i = P.deck.findIndex(id => g.def(id).no === no); P.hand.push(P.deck.splice(i, 1)[0]); }
        g.resolve({ center: P.hand.find(id => g.def(id).no === "G"), back: [P.hand.find(id => g.def(id).no === "T")] });
      } else g.resolve({ center: P.hand[0], back: [] });
    } else g.resolve({ hid: g.allH(pd.p)[0].hid });
  }
  const Q = g.P(1);
  // T をコラボへ（手動で配置）
  g.mMoveH(Q.back[0].hid, "collab");
  g.s.active = 0; g.s.step = "performance"; g.s.turn = 3; g.P(0).turns = 2;
  const me = g.P(0).center.hid;
  assert.equal(g.canArts(me, 0, Q.center.hid).err, "e_taunt");      // 挑発：センターは狙えない
  const tHid = Q.collab.hid, tCards = Q.collab.cards.slice();
  const r = g.arts(me, 0, tHid);
  assert.equal(r.down, true);
  // ダウンした時の能力が画面の処理待ちに入る
  assert.ok((g.s.fxQueue || []).some(x => /手札に戻す/.test(x.text)));
  // 受けるダメージ-20（G）
  while (g.s.pending.length) g.resolve({ hid: g.allH(g.s.pending[0].p)[0].hid });
  g.P(0).center.arts = -1; g.P(0).center.artsNames = [];
  const r2 = g.arts(me, 0, Q.center.hid);
  assert.equal(r2.err, undefined, "arts2 " + r2.err);
  assert.equal(Q.center.dmg, 40);
});

test("ギフト：条件つきの常時能力・攻撃側で変わる軽減・ダメージを受けない・アーツのコスト", async () => {
  const cards = [
    { no: "O", name: "o", type: "oshi", color: ["white"], life: 5, skills: [] },
    { no: "A", name: "あ", type: "holomem", color: ["white"], hp: 100, bloom: "Debut", arts: [{ name: "X", cost: ["white", "any"], dmg: 60 }],
      keywords: [{ kind: "gift", name: "やすい", text: "自分のステージにホロメンが1人以上いるなら、このホロメンのアーツに必要な無色-1。" }] },
    { no: "B", name: "べ", type: "holomem", color: ["white"], hp: 100, bloom: "1st", arts: [{ name: "Y", cost: [], dmg: 50 }] },
    { no: "G", name: "ぎ", type: "holomem", color: ["white"], hp: 100, bloom: "Debut", arts: [],
      keywords: [{ kind: "gift", name: "かたい", text: "このホロメンが相手のDebutホロメンから受けるアーツダメージ-30。" }] },
    { no: "I", name: "い", type: "holomem", color: ["white"], hp: 100, bloom: "Debut", arts: [],
      keywords: [{ kind: "gift", name: "むてき", text: "[バックポジション限定]このホロメンは相手からダメージを受けない。" }] },
    { no: "C", name: "c", type: "cheer", color: ["white"] },
  ];
  const db = { m: new Map(cards.map(c => [c.no, c])), get(no) { return this.m.get(no); } };
  const g = new Game(db, [{ oshi: "O", main: { A: 40, B: 10 }, cheer: { C: 20 } }, { oshi: "O", main: { G: 25, I: 25 }, cheer: { C: 20 } }], { first: 0, seed: 3 });
  g.start();
  let k = 0;
  while (g.s.pending.length && k++ < 50) {
    const pd = g.s.pending[0];
    if (pd.kind === "mulligan") g.resolve({ mull: false });
    else if (pd.kind === "setup") {
      const P = g.P(pd.p);
      if (pd.p === 1) {
        for (const no of ["G", "I"]) if (!P.hand.some(id => g.def(id).no === no)) { const i = P.deck.findIndex(id => g.def(id).no === no); P.hand.push(P.deck.splice(i, 1)[0]); }
        g.resolve({ center: P.hand.find(id => g.def(id).no === "G"), back: [P.hand.find(id => g.def(id).no === "I")] });
      } else { const c = P.hand.find(id => g.def(id).no === "A") || (() => { const i = P.deck.findIndex(id => g.def(id).no === "A"); P.hand.push(P.deck.splice(i, 1)[0]); return P.hand[P.hand.length - 1]; })(); g.resolve({ center: c, back: [] }); }
    } else g.resolve({ hid: g.allH(pd.p)[0].hid });
  }
  const P = g.P(0), Q = g.P(1);
  // コスト：白+無色 → 条件を満たすので 白 だけ
  assert.deepEqual(g.artsCost(0, P.center, g.top(P.center).arts[0]), ["white"]);
  // 攻撃側が Debut なので -30
  g.s.active = 0; g.s.step = "performance"; g.s.turn = 3; P.turns = 2;
  P.center.cheers = P.center.cheers.length ? P.center.cheers : [g.P(0).cheerDeck.shift()];
  const r = g.arts(P.center.hid, 0, Q.center.hid);
  assert.equal(r.err, undefined, "arts " + r.err);
  assert.equal(Q.center.dmg, 30);
  // バックの I は特殊ダメージを受けない
  g.mDamage(Q.back[0].hid, 50, { special: true });
  assert.equal(Q.back[0].dmg, 0);
});

test("効果：ライフを直接減らす・お休み・相手のエールを戻す・手札がN枚になるまで引く", async () => {
  const { compile, runSteps } = await import("./effects.js");
  const g = setupGame();
  const ui = { chooseCards: async (t, ids, min) => ids.slice(0, Math.max(min, 1)), chooseHolos: async (t, ids, n) => ids.slice(0, n), ask: async (q, o) => o[0], manual: async () => {}, toast: async () => {} };
  const lifeBefore = g.P(1).life.length;
  await runSteps(g, compile("相手のライフ-1。").steps, { pi: 0, hid: g.P(0).center.hid }, ui);
  assert.equal(g.P(1).life.length, lifeBefore - 1);
  assert.ok(g.s.pending.some(p => p.kind === "lifeCheer" && p.p === 1));
  while (g.s.pending.length) g.resolve({ hid: g.allH(g.s.pending[0].p)[0].hid });
  await runSteps(g, compile("このホロメンをお休みさせる。").steps, { pi: 0, hid: g.P(0).center.hid }, ui);
  assert.equal(g.P(0).center.rest, true);
  const oc = g.P(1).center, n0 = oc.cheers.length, cd0 = g.P(1).cheerDeck.length;
  await runSteps(g, compile("相手のセンターホロメンのエール1枚をエールデッキの下に戻す。").steps, { pi: 0, hid: g.P(0).center.hid }, ui);
  if (n0) { assert.equal(oc.cheers.length, n0 - 1); assert.equal(g.P(1).cheerDeck.length, cd0 + 1); }
  g.P(0).hand.splice(2);
  await runSteps(g, compile("手札が6枚になるまで、自分のデッキを引く。").steps, { pi: 0, hid: g.P(0).center.hid }, ui);
  assert.equal(g.P(0).hand.length, 6);
  // [センターポジション限定] と「かわりに」
  const ctx = { pi: 0, hid: g.P(0).center.hid, artsPlus: 0 };
  g.P(0).hand.splice(0);
  await runSteps(g, compile("[センターポジション限定]このアーツ+20。自分の手札が0枚なら、このアーツ+30。自分の手札が0枚なら、かわりに、このアーツ+70。").steps, ctx, ui);
  assert.equal(ctx.artsPlus, 90);
});

test("コスト：ホロパワー1～2枚（全角の～）・手札・エール・重なっているホロメンを払ってから効果", async () => {
  const { compile, runSteps } = await import("./effects.js");
  const g = setupGame();
  const P = g.P(0);
  for (let i = 0; i < 3; i++) P.holopower.push(P.deck.shift());
  const ui = { chooseCards: async (t, ids, min, max, sel) => (sel || ids).slice(0, Math.max(min, 1)), chooseHolos: async (t, ids, n) => ids.slice(0, n), ask: async (q, o) => o.includes("2") ? "2" : o[0], manual: async () => { throw new Error("manual"); }, toast: async () => {} };
  // らでん hBP10-051：2枚アーカイブして +100
  let ctx = await runSteps(g, compile("自分のホロパワー1～2枚をアーカイブできる:アーカイブしたホロパワー1枚につき、このアーツ+50。").steps, { pi: 0, hid: P.center.hid, artsPlus: 0 }, ui);
  assert.equal(ctx.artsPlus, 100);
  assert.equal(P.holopower.length, 1);
  // 手札の条件つきコスト（払えないときは効果も起きない）
  const h0 = P.hand.length;
  ctx = await runSteps(g, compile("自分の手札のサポート2枚をアーカイブできる:このアーツ+40。").steps, { pi: 0, hid: P.center.hid, artsPlus: 0 }, ui);
  const sup = h0 >= 0 && P.hand.filter(id => g.def(id).type === "support").length;
  assert.ok(ctx.artsPlus === 0 || ctx.artsPlus === 40);
  if (ctx.artsPlus === 40) assert.equal(P.hand.length, h0 - 2);
  // このホロメンのエールを好きな枚数アーカイブ → 枚数×40
  P.center.cheers.push(P.cheerDeck.shift(), P.cheerDeck.shift());
  const n = P.center.cheers.length;
  ctx = await runSteps(g, compile("このホロメンのエールを好きな枚数アーカイブできる:アーカイブしたエール1枚につき、このアーツ+40。").steps, { pi: 0, hid: P.center.hid, artsPlus: 0 }, { ...ui, chooseCards: async (t, ids) => ids.slice() });
  assert.equal(ctx.artsPlus, 40 * n);
  assert.equal(P.center.cheers.length, 0);
});

test("条件・数える：アーカイブのエール・お互いのステージのエール・選んだホロメン", async () => {
  const { parseCond, countExpr } = await import("./effects.js");
  const g = setupGame();
  const P = g.P(0);
  P.archive.push(P.cheerDeck.shift(), P.cheerDeck.shift());
  const ctx = { pi: 0, hid: P.center.hid, chosen: [P.center.hid] };
  assert.equal(countExpr(g, ctx, "自分のアーカイブのエール1枚"), 2);
  const st = g.allH(0).reduce((a, h) => a + h.cheers.length, 0) + g.allH(1).reduce((a, h) => a + h.cheers.length, 0);
  assert.equal(countExpr(g, ctx, "お互いのステージのエール1枚"), st);
  assert.equal(countExpr(g, ctx, "選んだホロメンのエール1枚"), P.center.cheers.length);
  const X = { g, ctx, pi: 0 };
  assert.equal(parseCond("選んだホロメンがBuzzホロメンか2ndホロメン")(X), ["2nd"].includes(g.top(P.center).bloom) || !!g.top(P.center).buzz);
  assert.equal(parseCond("自分のステージのホロメンが6人以下")(X), true);
  assert.equal(parseCond("自分のライフが相手以下")(X), true);
});
