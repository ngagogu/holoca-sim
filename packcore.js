// パック開封の抽選（画面に依存しない）

/** 弾 setCode に収録された版をレアリティ別に分ける */
export function buildPools(prints, setCode) {
  const pools = {};
  for (const p of prints) {
    if (!p.sets || !p.sets.includes(setCode)) continue;
    (pools[p.rare] = pools[p.rare] || []).push(p);
  }
  return pools;
}

function pickWeighted(weights, rng) {
  const ent = Object.entries(weights).filter(([, w]) => w > 0);
  const total = ent.reduce((s, [, w]) => s + w, 0);
  if (!total) return null;
  let x = rng() * total;
  for (const [k, w] of ent) { x -= w; if (x <= 0) return k; }
  return ent[ent.length - 1][0];
}

/**
 * 1パック開ける。
 * rates = { packSize, packsPerBox, slots:[{count, pick:{rare:weight}}], hits:{rare: 1BOXあたりの期待枚数}, hitReplaces }
 */
export function openPack(pools, rates, rng = Math.random) {
  const out = [];
  const take = rare => { const list = pools[rare]; return list && list.length ? list[Math.floor(rng() * list.length)] : null; };
  for (const slot of rates.slots || []) {
    const avail = Object.fromEntries(Object.entries(slot.pick).filter(([r]) => pools[r] && pools[r].length));
    for (let i = 0; i < slot.count; i++) {
      const r = pickWeighted(avail, rng);
      const c = r && take(r);
      if (c) out.push({ ...c, hit: false });
    }
  }
  const hits = [];
  for (const [rare, perBox] of Object.entries(rates.hits || {})) {
    if (!pools[rare] || !pools[rare].length) continue;
    let exp = perBox / (rates.packsPerBox || 12);
    while (exp > 0) {
      if (rng() < Math.min(1, exp)) hits.push({ ...take(rare), hit: true });
      exp -= 1;
    }
  }
  // 当たりの分だけ、置き換え対象（通常は C）を減らしてパックの枚数を保つ
  for (const h of hits) {
    let i = -1;
    for (let k = out.length - 1; k >= 0; k--) if (!out[k].hit && out[k].rare === (rates.hitReplaces || "C")) { i = k; break; }
    if (i >= 0) out.splice(i, 1);
  }
  const size = rates.packSize || 8;
  const result = out.concat(hits);
  return result.slice(Math.max(0, result.length - size));
}

export function effectiveRates(all, setCode) {
  const base = JSON.parse(JSON.stringify(all.default || {}));
  const ov = (all.sets || {})[setCode];
  if (ov) for (const [k, v] of Object.entries(ov)) base[k] = typeof v === "object" && !Array.isArray(v) ? Object.assign(base[k] || {}, v) : v;
  return base;
}
