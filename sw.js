// オフラインで使うためのサービスワーカー
// ・アプリ本体（HTML・JS・CSS）とカードリスト（data/*/cards.json）を端末に保存し、通信できないときは保存分で動かす
//   （通信できるときは新しいものを取りに行き、保存分も更新する）
// ・カード画像は公式サイトのものを、表示したとき・「この弾の画像を保存」を押したときに端末にだけ保存する
//   （GitHub などには上げない。古いものから消して、最大枚数を超えないようにする）
const VER = "v15";
const SHELL = "holoca-shell-" + VER;
const DATA = "holoca-data";
const IMG = "holoca-img";
const IMG_MAX = 1500;
const SHELL_FILES = [
  "./", "index.html", "style.css", "pack_rates.json", "manifest.webmanifest", "icon-192.png", "icon-512.png",
  "app.js", "i18n.js", "data.js", "deck.js", "engine.js", "effects.js", "ai.js", "probcore.js", "packcore.js",
  "prob.js", "pack.js", "board.js", "proxy.js", "bugreport.js", "offline.js", "home.js", "cards.js", "dela-display.woff2",
];
const IMG_HOSTS = ["hololive-official-cardgame.com", "en.hololive-official-cardgame.com"];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    // 1つ取れなくても他は保存する
    await Promise.allSettled(SHELL_FILES.map(f => c.add(new Request(f, { cache: "reload" }))));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("holoca-shell-") && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

/** 画像の保存キー：取り直し用の ?r=… などを外す */
const imgKey = url => { const u = new URL(url); return u.origin + u.pathname; };

let putCount = 0;
async function trimImages() {
  const c = await caches.open(IMG);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - IMG_MAX; i++) await c.delete(keys[i]);   // 古いものから
}

async function networkFirst(req, cacheName, timeoutMs) {
  const c = await caches.open(cacheName);
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), timeoutMs)),
    ]);
    if (res && res.ok) c.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = (await c.match(req, { ignoreSearch: true })) || (await caches.match(req, { ignoreSearch: true }));
    if (hit) return hit;
    if (req.mode === "navigate") { const idx = await caches.match("index.html"); if (idx) return idx; }
    throw err;
  }
}

async function imageCacheFirst(req) {
  const key = imgKey(req.url);
  const c = await caches.open(IMG);
  const hit = await c.match(key);
  if (hit) return hit;
  const res = await fetch(req);
  // 公式サイトの画像は「中身の読めない応答（opaque）」になるが、そのまま保存して表示に使える
  if (res && (res.ok || res.type === "opaque")) {
    const copy = res.clone();
    c.put(key, copy).then(() => { if (++putCount % 25 === 0) trimImages(); }).catch(async () => {
      // 容量がいっぱい：古い画像を1/4消して、もう一度だけ保存してみる
      const keys = await c.keys();
      for (const k of keys.slice(0, Math.ceil(keys.length / 4))) await c.delete(k);
    });
  }
  return res;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (IMG_HOSTS.includes(url.hostname) && url.pathname.startsWith("/wp-content/images/")) {
    e.respondWith(imageCacheFirst(req));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (/\/data\/[a-z]+\/cards\.json$/.test(url.pathname)) { e.respondWith(networkFirst(req, DATA, 8000)); return; }
  e.respondWith(networkFirst(req, SHELL, 4000));
});

// 画面からの依頼：この弾の画像をまとめて保存・保存した画像を消す
self.addEventListener("message", e => {
  const m = e.data || {};
  if (m.type === "trim") e.waitUntil(trimImages());
});
