#!/usr/bin/env python3
"""ホロカ シミュレーター用：公式カードリストから全カードの詳細データを取得して JSON にする

  python fetch_cards.py --mode daily   # 毎日：変化がありそうな弾だけ、少ない通信で確かめる（既定）
  python fetch_cards.py --mode weekly  # 毎週：新しい弾と発売120日以内の弾を取り直す
  python fetch_cards.py --all          # 全部の弾を取り直す（--mode full と同じ）
  python fetch_cards.py --edition ja   # 日本語版だけ

通信量を減らす工夫
  ・gzip 圧縮で受け取る（HTMLは1/5ほどになる）
  ・毎日の確認では、予約中・発売前後（45日以内）・新しく増えた弾だけを見る
  ・弾ごとに「保存済みの最後のページ」と「その次のページ」の2ページだけ読み、
    変わっていなければ残りのページは読まない（変わっていたら、その弾だけ全ページ取り直す）
  ・内容が変わらなければファイルを書き換えない（コミット・公開もしない）

出力（リポジトリ直下からの相対）
  data/<版>/cards.json   … アプリが読むファイル（カード・版（イラスト違い）・収録弾）
  data/<版>/sets/<弾>.json … 弾ごとの取得結果（次回の差分取得用）

標準ライブラリだけで動く。公式サイトへは1本ずつ、間隔を空けて問い合わせる。
"""
import argparse
import datetime
import gzip
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

SITES = {
    "ja": os.environ.get("HOLOCA_BASE", "https://hololive-official-cardgame.com"),
    "en": os.environ.get("HOLOCA_BASE_EN", "https://en.hololive-official-cardgame.com"),
}
UA = "Mozilla/5.0 (compatible; holoca-sim/1.0; personal use)"
DATA_VERSION = 1
WAIT_SEC = 0.6          # 1リクエストごとの待ち時間
MAX_PAGES = 80          # 1弾あたりのページ数の上限（1ページ15枚）
ROOT = Path(__file__).resolve().parent
CODE_RE = re.compile(r"^[A-Za-z0-9_-]{2,32}$")


# ================================================================ 通信
STATS = {"requests": 0, "bytes": 0, "raw": 0}


def fetch(url, retries=3, allow_404=False):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ja,en", "Accept-Encoding": "gzip"})
    for i in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()
                STATS["requests"] += 1
                STATS["bytes"] += len(body)
                if (r.headers.get("Content-Encoding") or "").lower() == "gzip":
                    body = gzip.decompress(body)
                STATS["raw"] += len(body)
                return body.decode("utf-8", errors="replace")
        except urllib.error.HTTPError as e:
            if e.code == 404 and allow_404:
                return ""
            if e.code < 500 or i == retries - 1:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if i == retries - 1:
                raise
        print(f"  通信エラー。再試行します（{i + 1}）", file=sys.stderr)
        time.sleep(2 * (i + 1))
    return ""


# ================================================================ 小さな DOM
VOID = {"img", "br", "hr", "input", "meta", "link", "source", "wbr", "area", "col", "embed", "param", "track"}


class Node:
    __slots__ = ("tag", "attrs", "children", "parent")

    def __init__(self, tag, attrs=None, parent=None):
        self.tag, self.attrs, self.children, self.parent = tag, dict(attrs or {}), [], parent

    # --- 探す
    def classes(self):
        return (self.attrs.get("class") or "").split()

    def iter(self):
        for c in self.children:
            if isinstance(c, Node):
                yield c
                yield from c.iter()

    def find_all(self, tag=None, cls=None):
        out = []
        for n in self.iter():
            if tag and n.tag != tag:
                continue
            if cls and not all(x in n.classes() for x in cls.split()):
                continue
            out.append(n)
        return out

    def find(self, tag=None, cls=None):
        r = self.find_all(tag, cls)
        return r[0] if r else None

    def elements(self):
        return [c for c in self.children if isinstance(c, Node)]

    # --- 文字
    def text(self):
        parts = []
        for c in self.children:
            if isinstance(c, Node):
                parts.append("\n" if c.tag == "br" else c.text())
            else:
                parts.append(c)
        return "".join(parts)


class DomBuilder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root")
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs, self.cur)
        self.cur.children.append(n)
        if tag not in VOID:
            self.cur = n

    def handle_startendtag(self, tag, attrs):
        self.cur.children.append(Node(tag, attrs, self.cur))

    def handle_endtag(self, tag):
        n = self.cur
        while n is not self.root and n.tag != tag:   # 閉じ忘れに強くする
            n = n.parent
        if n is not self.root:
            self.cur = n.parent

    def handle_data(self, data):
        self.cur.children.append(data)


def parse_html(s):
    b = DomBuilder()
    b.feed(s)
    b.close()
    return b.root


# ================================================================ 文字の整え
def clean(s):
    s = s.replace("\r", "")
    s = re.sub(r"[ \t　]+", " ", s)
    s = re.sub(r" *\n *", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def icon_name(img):
    return (img.attrs.get("src") or "").rsplit("/", 1)[-1].rsplit(".", 1)[0]


COLOR_WORDS = {"white", "green", "red", "blue", "purple", "yellow"}


def colors_of_type_icon(name):
    """type_white_green → ['white','green']、type_null → []"""
    if not name.startswith("type_"):
        return []
    return [c for c in name[5:].split("_") if c in COLOR_WORDS]


def arts_cost_of(name):
    """arts_white → 'white'、arts_null → 'any'"""
    if not name.startswith("arts_"):
        return None
    c = name[5:]
    return "any" if c == "null" else c


# ================================================================ カード種類
LABELS = {  # dt の表記 → キー
    "カードタイプ": "type", "Card Type": "type",
    "レアリティ": "rare", "Rarity": "rare",
    "収録商品": "products", "Card Set": "products",
    "色": "color", "Color": "color",
    "LIFE": "life",
    "タグ": "tags", "Tag": "tags",
    "HP": "hp",
    "Bloomレベル": "bloom", "Bloom Level": "bloom",
    "バトンタッチ": "baton", "Baton Pass": "baton",
    "能力テキスト": "text", "Ability Text": "text",
}
SUBTYPES = {
    "アイテム": "item", "Item": "item", "イベント": "event", "Event": "event",
    "ツール": "tool", "Tool": "tool", "マスコット": "mascot", "Mascot": "mascot",
    "ファン": "fan", "Fan": "fan", "スタッフ": "staff", "Staff": "staff",
}
KEYWORD_ICONS = {"collabEF": "collab", "bloomEF": "bloom", "gift": "gift"}


def classify(type_text):
    t = type_text.strip()
    low = t.lower()
    out = {"type": "other", "sub": "", "buzz": False, "limited": False}
    if t in ("推しホロメン", "Oshi") or low.startswith("oshi"):
        out["type"] = "oshi"
    elif "ホロメン" in t or "holomem" in low:
        out["type"] = "holomem"
        out["buzz"] = "buzz" in low
    elif t.startswith("サポート") or low.startswith("support"):
        out["type"] = "support"
        parts = re.split(r"[・･/]", t)
        for p in parts[1:]:
            p = p.strip()
            if p.upper() == "LIMITED":
                out["limited"] = True
            elif p in SUBTYPES:
                out["sub"] = SUBTYPES[p]
            elif p and not out["sub"]:
                out["sub"] = p.lower()
    elif t in ("エール", "Cheer") or low == "cheer":
        out["type"] = "cheer"
    return out


SKILL_KIND = {"推しスキル": "oshi", "Oshi Skill": "oshi", "SP推しスキル": "sp", "SP Oshi Skill": "sp",
              "推しステージスキル": "stage", "Oshi Stage Skill": "stage"}
COST_RE = re.compile(r"^\s*\[(?:ホロパワー|holo ?Power)\s*[:：]\s*-?\s*([0-9X]+)\]", re.I)
LIMIT_RE = re.compile(r"\[(ターンに1回|ゲームに1回|1/Turn|1/Game)\]", re.I)
ARTS_RE = re.compile(r"^(.*?)\s*([0-9]+|X)\s*(\+?)\s*$", re.S)


def parse_skill(div):
    ps = [p for p in div.elements() if p.tag == "p"]
    label = clean(ps[0].text()) if ps else ""
    body = ps[1] if len(ps) > 1 else div
    span = body.find("span")
    name = clean(span.text()) if span else ""
    raw = clean(body.text())
    cost = None
    m = COST_RE.search(raw)
    if m:
        cost = m.group(1)
        cost = cost if cost == "X" else int(cost)
    text = raw
    if name and name in text:
        text = text.split(name, 1)[1]
    lim = None
    m2 = LIMIT_RE.search(text)
    if m2:
        lim = "turn" if ("ターン" in m2.group(1) or "Turn" in m2.group(1)) else "game"
        if text.lstrip().startswith(m2.group(0)):
            text = text.lstrip()[len(m2.group(0)):]
    return {"kind": SKILL_KIND.get(label, "other"), "label": label, "name": name,
            "cost": cost, "limit": lim, "text": clean(text)}


def parse_keyword(div):
    out = []
    for p in [p for p in div.elements() if p.tag == "p"][1:]:
        span = p.find("span")
        kind = "other"
        name = ""
        if span is not None:
            img = span.find("img")
            if img is not None:
                kind = KEYWORD_ICONS.get(icon_name(img), "other")
            name = clean(span.text())
        full = clean(p.text())
        text = full[len(name):].strip() if name and full.startswith(name) else full
        out.append({"kind": kind, "name": name, "text": text})
    return out


def parse_arts(div):
    ps = [p for p in div.elements() if p.tag == "p"]
    body = ps[1] if len(ps) > 1 else div
    span = next((c for c in body.elements() if c.tag == "span"), None)
    if span is None:
        return None
    cost, tokkou, head = [], [], []
    for c in span.children:
        if isinstance(c, Node):
            if c.tag == "img":
                col = arts_cost_of(icon_name(c))
                if col:
                    cost.append(col)
            elif "tokkou" in c.classes():
                for img in c.find_all("img"):
                    m = re.match(r"tokkou_(\d+)_([a-z]+)", icon_name(img))
                    if m:
                        tokkou.append({"color": m.group(2), "val": int(m.group(1))})
            else:
                head.append(c.text())
        else:
            head.append(c)
    head = clean("".join(head))
    m = ARTS_RE.match(head)
    if m:
        name, dmg, plus = m.group(1).strip(), m.group(2), bool(m.group(3))
        dmg = 0 if dmg == "X" else int(dmg)
    else:
        name, dmg, plus = head, 0, False
    # span 以降が説明文
    rest, seen = [], False
    for c in body.children:
        if c is span:
            seen = True
            continue
        if seen:
            rest.append("\n" if isinstance(c, Node) and c.tag == "br" else (c.text() if isinstance(c, Node) else c))
    return {"name": name, "cost": cost, "dmg": dmg, "plus": plus, "tokkou": tokkou, "text": clean("".join(rest))}


def parse_item(li, base):
    """検索結果（view=text）の li 1つ → (カード情報, 版情報)"""
    a = li.find("a")
    img = li.find("div", "img")
    img = img.find("img") if img else None
    src = html.unescape(img.attrs.get("src", "")) if img else ""
    if src.startswith(base):
        src = src[len(base):]
    txt = li.find("div", "txt") or li
    no_el, name_el = txt.find("p", "number"), txt.find("p", "name")
    no = clean(no_el.text()) if no_el else ""
    name = clean(name_el.text()) if name_el else (img.attrs.get("alt", "") if img else "")
    fields = {}
    for dl in txt.find_all("dl"):
        cur = None
        for c in dl.elements():
            if c.tag == "dt":
                cur = LABELS.get(clean(c.text()), clean(c.text()))
            elif c.tag == "dd" and cur:
                fields[cur] = c
                cur = None
    card = {"no": no, "name": name}
    tinfo = classify(clean(fields["type"].text()) if "type" in fields else "")
    card["type"] = tinfo["type"]
    card["typeLabel"] = clean(fields["type"].text()) if "type" in fields else ""
    if tinfo["sub"]:
        card["sub"] = tinfo["sub"]
    if tinfo["limited"]:
        card["limited"] = True
    if tinfo["buzz"]:
        card["buzz"] = True
    if "color" in fields:
        cols = []
        for im in fields["color"].find_all("img"):
            cols += colors_of_type_icon(icon_name(im))
        card["color"] = cols
    if "life" in fields:
        m = re.search(r"\d+", fields["life"].text())
        card["life"] = int(m.group()) if m else 0
    if "hp" in fields:
        m = re.search(r"\d+", fields["hp"].text())
        card["hp"] = int(m.group()) if m else 0
    if "bloom" in fields:
        card["bloom"] = clean(fields["bloom"].text())
    if "baton" in fields:
        card["baton"] = [c for c in (arts_cost_of(icon_name(im)) for im in fields["baton"].find_all("img")) if c]
    if "tags" in fields:
        card["tags"] = re.findall(r"#[^\s#]+(?:\s(?!#)[^\s#]+)*", clean(fields["tags"].text()))
    if "text" in fields:
        card["text"] = clean(fields["text"].text())
    skills, keywords, arts, extra = [], [], [], []
    for div in txt.find_all("div"):
        cl = div.classes()
        if "skill" in cl:
            skills.append(parse_skill(div))
        elif "keyword" in cl:
            keywords += parse_keyword(div)
        elif "arts" in cl:
            a_ = parse_arts(div)
            if a_:
                arts.append(a_)
        elif "extra" in cl:
            ps = [p for p in div.elements() if p.tag == "p"]
            extra.append(clean((ps[1] if len(ps) > 1 else div).text()))
    if skills:
        card["skills"] = skills
    if keywords:
        card["keywords"] = keywords
    if arts:
        card["arts"] = arts
    if extra:
        card["extra"] = "\n".join(extra)
        ex = card["extra"]
        if re.search(r"何枚でも|any number", ex, re.I):
            card["any"] = True
        m = re.search(r"(?:ライフ|Life)\s*[-－−]\s*(\d+)", ex)
        if m:
            card["lifeLoss"] = int(m.group(1))
    if "products" in fields:
        card["products"] = [p for p in (clean(x) for x in fields["products"].text().split("\n")) if p]
    rare = clean(fields["rare"].text()) if "rare" in fields else ""
    if not rare:
        m = re.search(r"_([A-Za-z]+)(?:_?\d+)?\.(?:png|jpe?g|webp)$", src)
        rare = m.group(1).upper() if m else "?"
    m_id = re.search(r"[?&]id=(\d+)", html.unescape(a.attrs.get("href", ""))) if a else None
    pr = {"no": no, "rare": rare, "img": src, "id": m_id.group(1) if m_id else ""}
    return card, pr


def parse_search_page(fragment, base):
    root = parse_html(fragment)
    return [parse_item(li, base) for li in root.find_all("li", "ex-item")]


# ================================================================ 弾の一覧（holoca-hr と同じ読み方）
PRODUCT_RE = re.compile(
    r'href="/cardlist/cardsearch/\?expansion=([^"&]+)".*?'
    r'<div class="cat[^"]*">(.*?)</div>.*?'
    r'<div class="name[^"]*">(.*?)</div>(.*?)</a>',
    re.S,
)
DATE_JA_RE = re.compile(r"(\d{4})年(\d{1,2})月(\d{1,2})日")
DATE_EN_RE = re.compile(r"([A-Z][a-z]+)\.? (\d{1,2}), (\d{4})")
MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july",
     "august", "september", "october", "november", "december"], 1)}


def strip_tags(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s)).strip()


def parse_date(text):
    m = DATE_JA_RE.search(text)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m = DATE_EN_RE.search(text)
    if m and m.group(1).lower() in MONTHS:
        return f"{m.group(3)}-{MONTHS[m.group(1).lower()]:02d}-{int(m.group(2)):02d}"
    return ""


def parse_products(page_html):
    products, seen = [], set()
    for code, cat, name, rest in PRODUCT_RE.findall(page_html):
        code = html.unescape(code)
        if code in seen or not CODE_RE.match(code):
            continue
        seen.add(code)
        products.append({"code": code, "cat": strip_tags(cat), "name": strip_tags(name),
                         "date": parse_date(strip_tags(rest))})
    return products


# ================================================================ 取得と保存
def now_str():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M")


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, path)


def read_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


PER_PAGE = 15


def page_url(ed, code, page):
    return (f"{SITES[ed]}/cardlist/cardsearch_ex?keyword=&expansion_name={urllib.parse.quote(code)}"
            f"&view=text&page={page}")


def set_unchanged(ed, code, old):
    """保存済みの弾が変わっていないかを、2ページだけ読んで確かめる。
    最後のページの中身が同じで、その次のページに新しいカードが無ければ「変わっていない」。
    途中にカードが増えると最後のページの中身がずれるので、それも見つけられる。"""
    items = (old or {}).get("items") or []
    if not items:
        return False
    last = (len(items) - 1) // PER_PAGE + 1
    want = [{"card": it["card"], "print": it["print"]} for it in items[(last - 1) * PER_PAGE:]]
    got = [{"card": c, "print": p} for c, p in parse_search_page(fetch(page_url(ed, code, last), allow_404=True), SITES[ed])]
    if json.dumps(got, ensure_ascii=False, sort_keys=True) != json.dumps(want, ensure_ascii=False, sort_keys=True):   # 並び・テキストの変更も見つける
        return False
    time.sleep(WAIT_SEC)
    nxt = [p["img"] for _, p in parse_search_page(fetch(page_url(ed, code, last + 1), allow_404=True), SITES[ed])]
    known = {it["print"]["img"] for it in items}
    return all(x in known for x in nxt)     # 空、または同じページが返る＝続きは無い


def fetch_set(ed, code):
    base = SITES[ed]
    items, seen = [], set()
    for page in range(1, MAX_PAGES + 1):
        got = parse_search_page(fetch(page_url(ed, code, page), allow_404=True), base)
        new = [(c, p) for c, p in got if p["img"] not in seen]
        if not new:          # 最終ページを超えると空（英語版は404）か、同じページが返る
            break
        for c, p in new:
            seen.add(p["img"])
            items.append({"card": c, "print": p})
        print(f"[{ed}] {code}: {page}ページ目（計{len(items)}枚）")
        time.sleep(WAIT_SEC)
    return items


def days_since(date_str, today):
    """発売日からの日数（発売前は負の数、日付が無い・読めないときは None）"""
    try:
        return (today - datetime.date.fromisoformat(date_str)).days
    except (TypeError, ValueError):
        return None


def build_edition(ed, mode="daily", only=None):
    """mode: daily（少ない通信で確認）/ weekly（発売120日以内を取り直す）/ full（全部）。変わったら True を返す"""
    out_dir = ROOT / "data" / ed
    base = SITES[ed]
    products = parse_products(fetch(f"{base}/cardlist/"))
    if not products:
        raise RuntimeError(f"[{ed}] 弾の一覧を読めませんでした（公式サイトの構造が変わった可能性）")
    today = datetime.date.today()
    checked = refetched = 0
    for p in products:
        if only and p["code"] not in only:
            continue
        path = out_dir / "sets" / f"{p['code']}.json"
        old = read_json(path)
        have = bool(old and old.get("v") == DATA_VERSION)
        age = days_since(p["date"], today)
        if mode == "full" or only or not have:
            action = "fetch"
        elif mode == "weekly":
            action = "fetch" if age is None or age <= 120 else "skip"
        else:   # daily：予約中（日付なし・発売前）と発売45日以内だけ、2ページで確かめる
            action = "check" if age is None or age <= 45 else "skip"
        if action == "skip":
            continue
        try:
            if action == "check":
                checked += 1
                if set_unchanged(ed, p["code"], old):
                    print(f"[{ed}] {p['code']}：変化なし（2ページだけ確認）")
                    time.sleep(WAIT_SEC)
                    continue
                print(f"[{ed}] {p['code']}：変化あり → 取り直します")
            refetched += 1
            items = fetch_set(ed, p["code"])
        except Exception as e:  # 1弾の失敗で全体を止めない
            print(f"[{ed}] {p['code']} の取得に失敗：{e}", file=sys.stderr)
            continue
        old_items = (old or {}).get("items")
        if (items or not old) and items != old_items:
            write_json(path, {"v": DATA_VERSION, "code": p["code"], "fetched_at": now_str(), "items": items})
    print(f"[{ed}] 確認{checked}弾・取り直し{refetched}弾")
    return merge_edition(ed, products)


def merge_edition(ed, products):
    """弾ごとの取得結果を1つの cards.json にまとめる"""
    out_dir = ROOT / "data" / ed
    cards, prints, order = {}, {}, []
    for p in products:
        data = read_json(out_dir / "sets" / f"{p['code']}.json")
        if not data:
            continue
        p["count"] = len(data.get("items", []))
        for it in data.get("items", []):
            c, pr = it["card"], it["print"]
            if not c.get("no"):
                continue
            if c["no"] not in cards:
                cards[c["no"]] = c
                order.append(c["no"])
            key = pr["img"]
            if key not in prints:
                prints[key] = dict(pr, sets=[p["code"]])
            elif p["code"] not in prints[key]["sets"]:
                prints[key]["sets"].append(p["code"])
    for c in cards.values():
        c.pop("products", None)   # 収録商品名は長いので持たない（sets で分かる）
    order.sort(key=lambda n: (re.sub(r"-\d+$", "", n), int(re.search(r"(\d+)$", n).group(1)) if re.search(r"\d+$", n) else 0))
    new = {
        "v": DATA_VERSION, "edition": ed, "site": SITES[ed], "generated_at": now_str(),
        "products": products,
        "cards": [cards[n] for n in order],
        "prints": list(prints.values()),
    }
    # 中身（作成日時以外）が同じなら書き換えない：コミットも公開も起きない
    old = read_json(out_dir / "cards.json")
    strip = lambda d: {k: v for k, v in (d or {}).items() if k != "generated_at"}
    if old and strip(old) == strip(new):
        print(f"[{ed}] cards.json：変更なし（カード{len(cards)}種）")
        return False
    write_json(out_dir / "cards.json", new)
    print(f"[{ed}] cards.json：更新（カード{len(cards)}種・版{len(prints)}枚・弾{len(products)}）")
    return True


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--all", action="store_true", help="全部の弾を取り直す（--mode full と同じ）")
    ap.add_argument("--mode", choices=["daily", "weekly", "full"], default="daily", help="確認の深さ（既定：daily）")
    ap.add_argument("--edition", choices=["ja", "en", "both"], default="both")
    ap.add_argument("--only", nargs="*", help="指定した弾コードだけ取り直す（例：hSD01 hBP01）")
    args = ap.parse_args()
    mode = "full" if args.all else args.mode
    eds = ["ja", "en"] if args.edition == "both" else [args.edition]
    failed, changed = [], False
    for ed in eds:
        try:
            changed |= bool(build_edition(ed, mode=mode, only=set(args.only) if args.only else None))
        except Exception as e:
            print(f"[{ed}] 失敗：{e}", file=sys.stderr)
            failed.append(ed)
    print(f"通信：{STATS['requests']}回・受信{STATS['bytes'] / 1024:.0f}KB（展開後{STATS['raw'] / 1024:.0f}KB）・{'変更あり' if changed else '変更なし'}")
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write(f"changed={'true' if changed else 'false'}\n")
    if failed and len(failed) == len(eds):
        sys.exit(1)


if __name__ == "__main__":
    main()
