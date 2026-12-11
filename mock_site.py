"""試験用：公式サイトの代わりに fixtures を返す小さなサーバー（pipeline の通し試験用）

  python tests/mock_site.py 8901 ja   # 別ターミナルで
  HOLOCA_BASE=http://127.0.0.1:8901 python scripts/fetch_cards.py --edition ja --all
"""
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8901
ED = sys.argv[2] if len(sys.argv) > 2 else "ja"
FIX = (HERE / "fixtures" / f"{ED}_sample.html").read_text(encoding="utf-8")
ITEMS = ["<li class=\"ex-item\">" + x for x in FIX.split("<li class=\"ex-item\">")[1:]]

TOP = """<ul>
<li><a href="/cardlist/cardsearch/?expansion=hBP01"><div class="cat">BOOSTERS</div><div class="name">ブースターパック「ブルーミングレディアンス」</div><p>発売日：2024年09月20日</p></a></li>
<li><a href="/cardlist/cardsearch/?expansion=hSD01"><div class="cat">DECKS</div><div class="name">スタートデッキ「ときのそら＆AZKi」</div><p>発売日：2024年09月20日</p></a></li>
</ul>"""


class H(BaseHTTPRequestHandler):
    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path == "/cardlist/":
            body = TOP
        elif u.path == "/cardlist/cardsearch_ex":
            code, page = q.get("expansion_name", [""])[0], int(q.get("page", ["1"])[0])
            items = ITEMS if code == "hBP01" else [i for i in ITEMS if "hSD01" in i]
            chunk = items[(page - 1) * 4: page * 4]
            if not chunk and ED == "en":
                self.send_response(404)
                self.end_headers()
                return
            body = "".join(chunk)
        else:
            self.send_response(404)
            self.end_headers()
            return
        b = body.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def log_message(self, *a):
        pass


ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
