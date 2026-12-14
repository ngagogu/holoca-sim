// node --test effects.test.mjs  （カードテキストの自動処理の試験）
import test from "node:test";
import assert from "node:assert/strict";
import { Game } from "./engine.js";
import { compile, runSteps, precheck, passiveBonus, sentences } from "./effects.js";

const CARDS = [
  { no: "O-1", name: "そら", type: "oshi", color: ["white"], life: 5, skills: [] },
  { no: "H-1", name: "そら", type: "holomem", color: ["white"], hp: 100, bloom: "Debut", tags: ["#歌"], baton: ["any"], arts: [{ name: "A", cost: ["any"], dmg: 30, tokkou: [] }] },
  { no: "H-2", name: "そら", type: "holomem", color: ["white"], hp: 150, bloom: "1st", tags: ["#歌"], baton: ["any"], arts: [{ name: "B", cost: ["any"], dmg: 50, tokkou: [] }] },
  { no: "H-3", name: "あずき", type: "holomem", color: ["red"], hp: 60, bloom: "Debut", tags: [], baton: ["any"], arts: [{ name: "E", cost: ["any"], dmg: 20, tokkou: [] }] },
  { no: "S-1", name: "マイク", type: "support", sub: "tool", text: "このツールが付いているホロメンのアーツ+20。" },
  { no: "S-2", name: "ファン", type: "support", sub: "fan", text: "◆〈そら〉に付いていたら能力追加\n\nこのファンが付いているホロメンのHP+30。" },
  { no: "C-1", name: "白エール", type: "cheer", color: ["white"] },
];
const db = { m: new Map(CARDS.map(c => [c.no, c])), get(no) { return this.m.get(no); } };
const DECK = { name: "d", oshi: "O-1", main: { "H-1": 20, "H-2": 14, "H-3": 10, "S-1": 4, "S-2": 2 }, cheer: { "C-1": 20 } };
const ui = {
  chooseCards: (t, ids, min, max, sel) => { const c = sel || ids; return Promise.resolve(c.slice(0, Math.max(min, Math.min(max, c.length)))); },
  chooseHolos: (t, h, n) => Promise.resolve(h.slice(0, n)),
  ask: (t, o) => Promise.resolve(o[0]),
  manual: () => Promise.resolve(), toast: () => Promise.resolve(),
};
function game() {
  const g = new Game(db, [DECK, DECK], { first: 0, seed: 5 });
  g.start();
  while (g.s.pending.length) {
    const pd = g.s.pending[0];
    if (pd.kind === "mulligan") g.resolve({ mull: false });
    else if (pd.kind === "setup") { const c = g.P(pd.p).hand.find(id => g.def(id).bloom === "Debut"); g.resolve({ center: c, back: [] }); }
    else g.resolve({ hid: g.allH(pd.p)[0].hid });
  }
  return g;
}
const run = (g, text, ctx = {}) => runSteps(g, compile(text).steps, Object.assign({ pi: 0, hid: g.P(0).center.hid }, ctx), ui);

test("文の分割（カッコの中では切らない）", () => {
  assert.deepEqual(sentences("A。B（C。D）。E"), ["A。", "B(C。D)。", "E"]);
});
test("ドロー", async () => {
  const g = game(), n = g.P(0).hand.length;
  await run(g, "自分のデッキを2枚引く。");
  assert.equal(g.P(0).hand.length, n + 2);
});
test("デッキから探して手札に加え、シャッフル", async () => {
  const g = game(), n = g.P(0).hand.length;
  await run(g, "自分のデッキから、#歌を持つ1stホロメン1枚を公開し、手札に加える。そしてデッキをシャッフルする。");
  assert.equal(g.P(0).hand.length, n + 1);
  assert.equal(g.def(g.P(0).hand.at(-1)).no, "H-2");
});
test("上から見て選び、残りはデッキの下", async () => {
  const g = game(), top = g.P(0).deck.slice(0, 4), n = g.P(0).deck.length;
  await run(g, "自分のデッキの上から4枚を見る。その中から、ホロメン1枚を公開し、手札に加える。そして残ったカードを好きな順でデッキの下に戻す。");
  assert.equal(g.P(0).deck.length, n - 1);
  assert.ok(!top.includes(g.P(0).deck[0]) || top.length < 4);
});
test("エールデッキからエールを送る", async () => {
  const g = game(), h = g.P(0).center, n = h.cheers.length;
  await run(g, "自分のエールデッキから、白エール1枚を自分のセンターホロメンに送る。そしてエールデッキをシャッフルする。");
  assert.equal(h.cheers.length, n + 1);
});
test("このターンの間のアーツ+と、このアーツ+", async () => {
  const g = game(), h = g.P(0).center;
  await run(g, "このターンの間、自分のセンターホロメンのアーツ+20。");
  assert.equal(g.artsDamage(h.hid, 0, g.P(1).center.hid, 0).mod, 20);
  const ctx = await run(g, "このアーツ+30。");
  assert.equal(ctx.artsPlus, 30);
});
test("特殊ダメージ（ダウンしてもライフは減らない）", async () => {
  const g = game(), t = g.P(1).center, life = g.P(1).life.length;
  await run(g, "相手のセンターホロメンに特殊ダメージ200を与える。ただし、ダウンしても相手のライフは減らない。");
  assert.ok(!g.findH(t.hid));
  assert.equal(g.P(1).life.length, life);
});
test("推し名の条件", async () => {
  const g = game(), n = g.P(0).hand.length;
  await run(g, "自分の推しホロメンが〈そら〉なら、自分のデッキを1枚引く。");
  await run(g, "自分の推しホロメンが〈ぺこら〉なら、自分のデッキを1枚引く。");
  assert.equal(g.P(0).hand.length, n + 1);
});
test("任意のコスト（ホロパワー）", async () => {
  const g = game();
  g.P(0).holopower.push(g.P(0).deck.shift(), g.P(0).deck.shift());
  const n = g.P(0).hand.length;
  await run(g, "自分のホロパワー2枚をアーカイブできる:自分のデッキを2枚引く。");
  assert.equal(g.P(0).holopower.length, 0);
  assert.equal(g.P(0).hand.length, n + 2);
});
test("使用条件を満たさなければ使えない", async () => {
  const g = game();
  const pc = await precheck(g, compile("このカードは、自分の推しホロメンが〈ぺこら〉でなければ使えない。自分のデッキを2枚引く。").steps, { pi: 0 }, ui);
  assert.equal(pc.ok, false);
});
test("読めない文は手動", () => {
  const r = compile("相手のホロメンのアーツは、自分のコラボホロメンしか対象にできない。");
  assert.equal(r.manual, 1);
});
test("ツール・ファンの常時効果", () => {
  const b = passiveBonus([db.get("S-1"), db.get("S-2")], db.get("H-1"));
  assert.deepEqual(b, { arts: 20, hp: 30 });
  assert.deepEqual(passiveBonus([db.get("S-2")], db.get("H-3")), { arts: 0, hp: 0 });
});
test("効果の処理は1回で巻き戻せる", async () => {
  const g = game(), n = g.P(0).hand.length, h0 = g.hist.length;
  g.snapshot(); g._quiet = true;
  await run(g, "自分のデッキを1枚引く。自分のデッキを1枚引く。");
  g._quiet = false;
  assert.equal(g.hist.length, h0 + 1);
  g.undo();
  assert.equal(g.P(0).hand.length, n);
});
test("エールを1枚ずつ付け替えるコスト（らでん hBP04-025 のアーツ）", async () => {
  const g = game(), P = g.P(0);
  // バックを2人にして、センターにエール2枚
  const debs = P.deck.filter(id => g.def(id).bloom === "Debut").slice(0, 2);
  for (const id of debs) g.mPlaceH(id, "back");
  P.center.cheers.push(P.cheerDeck.shift(), P.cheerDeck.shift());
  const before = P.center.cheers.length;
  const ctx = await run(g, "自分の推しホロメンが〈そら〉の時、このホロメンのエール2枚を、自分のバックホロメン2人に1枚ずつ付け替えられる:このアーツ+30。");
  assert.equal(ctx.artsPlus, 30);
  assert.equal(P.center.cheers.length, before - 2);
  assert.deepEqual(P.back.map(h => h.cheers.length), [1, 1]);
});
test("推しスキルのコストでアーカイブしたホロパワーから手札に加える", async () => {
  const g = game(), P = g.P(0);
  const paid = [P.deck.shift(), P.deck.shift(), P.deck.shift()];
  P.archive.push(...paid);
  const n = P.hand.length;
  await run(g, "この能力でホロパワーからアーカイブしたカードの中から1枚を手札に加える。", { paidCards: paid });
  assert.equal(P.hand.length, n + 1);
  assert.ok(paid.includes(P.hand.at(-1)));
});
test("ブルームエフェクトの条件を盤面から判定する", async () => {
  const { parseCond } = await import("./effects.js");
  const g = game(), P = g.P(0), h = P.center;
  const X = c => { const f = parseCond(c); assert.ok(f, "読めない条件：" + c); return f; };
  const api = ctx => ({ g, ctx: Object.assign({ pi: 0, hid: h.hid }, ctx), pi: 0, hasName: (d, n) => d.name === n, oshiName: () => g.def(P.oshi).name });
  // DebutからBloomした
  const first = P.deck.find(id => g.def(id).bloom === "1st"); P.deck.splice(P.deck.indexOf(first), 1); h.cards.push(first);
  assert.equal(X("DebutからBloomした")(api({})), true);
  // エールの枚数
  const n = g.allH(0).reduce((a, x) => a + x.cheers.length, 0);
  assert.equal(X(`自分のステージにエールが${n}枚以上ある`)(api({})), true);
  assert.equal(X(`自分のステージにエールが${n + 1}枚以上ある`)(api({})), false);
  // サイコロ
  assert.equal(X("偶数")(api({ dice: 4 })), true);
  assert.equal(X("奇数")(api({ dice: 4 })), false);
  // AでB
  assert.equal(X("自分の推しホロメンが〈そら〉で、自分のライフが5以下")(api({})), true);
  // 手札
  assert.equal(X(`自分の手札が${P.hand.length}枚以下`)(api({})), true);
});
