// 確率計算（画面に依存しない）

function rng32(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; }

/** n枚の中に k枚ある時、m枚引いて1枚も無い確率 */
export function pNone(n, k, m) {
  if (m > n) return k > 0 ? 0 : 1;
  let p = 1;
  for (let i = 0; i < m; i++) p *= (n - k - i) / (n - i);
  return Math.max(0, p);
}

/** 条件の「対象」に当てはまるか */
export function matcher(db, key) {
  const [kind, val] = key.includes(":") ? [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)] : [key, ""];
  return no => {
    const c = db.get(no); if (!c) return false;
    switch (kind) {
      case "no": return no === val;
      case "name": return c.name === val;
      case "debut": return c.type === "holomem" && c.bloom === "Debut";
      case "1st": return c.type === "holomem" && c.bloom === "1st";
      case "2nd": return c.type === "holomem" && c.bloom === "2nd";
      case "spot": return c.type === "holomem" && c.bloom === "Spot";
      case "buzz": return !!c.buzz;
      case "support": return c.type === "support";
      case "limited": return !!c.limited;
      default: return false;
    }
  };
}

/**
 * @param deck {oshi, main:{no:n}, cheer:{no:n}}
 * @param o {trials, turns, conds:[{key, min, by, cheer?:color}], freeMull, seed}
 */
export function simulateProb(db, deck, o = {}) {
  const trials = o.trials || 10000, T = Math.max(0, o.turns ?? 5);
  const r = rng32(o.seed ?? (Date.now() & 0xffffffff));
  const main = [], cheer = [];
  for (const [no, n] of Object.entries(deck.main || {})) for (let i = 0; i < n; i++) main.push(no);
  for (const [no, n] of Object.entries(deck.cheer || {})) for (let i = 0; i < n; i++) cheer.push(no);
  const life = ((deck.oshi && db.get(deck.oshi)) || {}).life || 5;
  const isDebut = matcher(db, "debut");
  const conds = (o.conds || []).map(c => ({ ...c, m: c.cheer ? null : matcher(db, c.key) }));
  const nos = [...new Set(main)];
  const idx = new Map(nos.map((n, i) => [n, i]));
  const seenBy = nos.map(() => new Array(T + 1).fill(0));
  const condHit = conds.map(() => 0);
  let noDebut = 0, mullSum = 0, lose6 = 0;
  const N = main.length;

  const relevant = no => conds.some(c => c.m && c.m(no));
  const condsMetOpening = hand => conds.every(c => c.cheer || hand.filter(c.m).length >= c.min);

  for (let t = 0; t < trials; t++) {
    const d = shuffle(main.slice(), r);
    let pos = 7;
    let hand = d.slice(0, 7);
    let mull = 0, lost = false;
    if (!hand.some(isDebut)) noDebut++;
    // 任意マリガン（無料・1回）：Debut が無い、または指定時は条件を満たさない
    if (!hand.some(isDebut) || (o.freeMull && !condsMetOpening(hand))) {
      shuffle(d, r); hand = d.slice(0, 7);
    }
    while (!hand.some(isDebut)) {
      if (mull >= 6) { lost = true; break; }
      mull++; shuffle(d, r); hand = d.slice(0, 7);
    }
    mullSum += mull;
    if (lost) { lose6++; continue; }
    // 引き直し回数分をデッキ下へ（条件に関係ないカード・余分な Debut から）
    let rest = d.filter((_, i) => i >= 7);
    if (mull > 0) {
      const debutCount = hand.filter(isDebut).length;
      const scored = hand.map((no, i) => ({ no, i, s: (relevant(no) ? 10 : 0) + (isDebut(no) ? (debutCount <= 1 ? 100 : 3) : 0) }));
      scored.sort((a, b) => a.s - b.s);
      const back = new Set(scored.slice(0, mull).map(x => x.i));
      const ret = hand.filter((_, i) => back.has(i));
      hand = hand.filter((_, i) => !back.has(i));
      rest = rest.concat(ret);
    }
    // ターンごとの手札（1ターン目からドローあり）
    const seen = hand.slice();
    const firstSeen = new Map();
    seen.forEach(no => { if (!firstSeen.has(no)) firstSeen.set(no, 0); });
    const counts = [];
    const cnt = (list, m) => list.reduce((s, x) => s + (m(x) ? 1 : 0), 0);
    counts[0] = seen.slice();
    for (let k = 1; k <= T; k++) {
      if (k - 1 < rest.length) { const no = rest[k - 1]; seen.push(no); if (!firstSeen.has(no)) firstSeen.set(no, k); }
      counts[k] = seen.slice();
    }
    for (const [no, k] of firstSeen) { const row = seenBy[idx.get(no)]; for (let j = k; j <= T; j++) row[j]++; }
    // エール：ライフを除いた残りから1ターン1枚
    let ch = null;
    if (conds.some(c => c.cheer)) { const cd = shuffle(cheer.slice(), r); ch = cd.slice(life); }
    conds.forEach((c, ci) => {
      const by = Math.min(c.by ?? T, T);
      let ok;
      if (c.cheer) ok = ch.slice(0, by).filter(no => ((db.get(no) || {}).color || [])[0] === c.cheer).length >= c.min;
      else ok = cnt(counts[by], c.m) >= c.min;
      if (ok) condHit[ci]++;
    });
  }
  const debuts = main.filter(isDebut).length;
  const exactCard = {};
  for (const no of nos) {
    const k = main.filter(x => x === no).length;
    exactCard[no] = Array.from({ length: T + 1 }, (_, j) => 1 - pNone(N, k, 7 + j));
  }
  return {
    trials, turns: T, size: N,
    pNoDebutExact: pNone(N, debuts, 7),
    pNoDebut: noDebut / trials,
    expMull: mullSum / trials,
    pLose6: lose6 / trials,
    conds: condHit.map(x => x / trials),
    cardTable: Object.fromEntries(nos.map((no, i) => [no, seenBy[i].map(x => x / trials)])),
    exactCard,
  };
}
