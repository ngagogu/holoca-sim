"""試験用の cards.json を作る（実カードの抜粋＋架空のカードで、デッキが組める量にする）

  python tests/make_demo.py OUT_DIR
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "scripts"))
import fetch_cards as fc  # noqa: E402

out = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/site")
for ed in ("ja", "en"):
    items = fc.parse_search_page((HERE / "fixtures" / f"{ed}_sample.html").read_text(encoding="utf-8"), fc.SITES[ed])
    cards, prints = {}, []
    for c, p in items:
        c.pop("products", None)
        cards.setdefault(c["no"], c)
        prints.append(dict(p, sets=["hBP01", "hSD01"]))
    W = "白" if ed == "ja" else "White "
    def add(no, rare, **kw):
        cards[no] = dict(no=no, **kw)
        prints.append({"no": no, "rare": rare, "img": f"/nonexistent/{no}_{rare}.png", "id": "", "sets": ["hBP01", "hSD01"]})
    names = ["そら", "あずき"] if ed == "ja" else ["Sora", "AZKi"]
    add("hZZ-001", "OSR", name=names[0], type="oshi", color=["white"], life=5,
        skills=[{"kind": "oshi", "label": "", "name": "Replace", "cost": 1, "limit": "turn", "text": "cheer reattach"},
                {"kind": "sp", "label": "", "name": "Enemy", "cost": 2, "limit": "game", "text": "swap"}])
    add("hZZ-002", "C", name=names[0], type="holomem", color=["white"], hp=90, bloom="Debut", baton=["any"], tags=["#JP"],
        arts=[{"name": "Nun", "cost": ["any"], "dmg": 30, "plus": False, "tokkou": [], "text": ""}],
        keywords=[{"kind": "collab", "name": "Dance", "text": "center arts +20"}])
    add("hZZ-003", "U", name=names[0], type="holomem", color=["white"], hp=150, bloom="1st", baton=["any"],
        arts=[{"name": "Sunny", "cost": ["white", "any"], "dmg": 50, "plus": False, "tokkou": [], "text": ""}])
    add("hZZ-004", "RR", name=names[0], type="holomem", color=["white"], hp=200, bloom="2nd", baton=["any", "any"],
        arts=[{"name": "Dream", "cost": ["white", "white", "any"], "dmg": 100, "plus": True, "tokkou": [{"color": "red", "val": 50}], "text": "roll"}])
    add("hZZ-005", "C", name=names[1], type="holomem", color=["red"], hp=70, bloom="Debut", baton=["any"],
        arts=[{"name": "Map", "cost": ["any"], "dmg": 20, "plus": False, "tokkou": [], "text": ""}])
    add("hZZ-006", "R", name=names[1], type="holomem", color=["red"], hp=160, bloom="1st", baton=["any"],
        arts=[{"name": "Journey", "cost": ["red", "any"], "dmg": 60, "plus": False, "tokkou": [{"color": "white", "val": 50}], "text": ""}])
    add("hZZ-007", "C", name="Staff", type="support", sub="staff", limited=True, text="Draw 3.\n\nLIMITED")
    add("hZZ-008", "U", name="Mic", type="support", sub="tool", text="Arts +10")
    add("hZZ-009", "C", name=W + "Cheer" if ed == "en" else "白エール2", type="cheer", color=["white"])
    add("hZZ-010", "C", name="Red Cheer" if ed == "en" else "赤エール", type="cheer", color=["red"])
    add("hZZ-011", "C", name="Spot", type="holomem", color=[], hp=60, bloom="Spot", baton=["any"], arts=[])
    for rare in ("S", "SR", "UR", "SEC", "OUR", "SY", "HR"):
        prints.append({"no": "hZZ-004", "rare": rare, "img": f"/nonexistent/hZZ-004_{rare}.png", "id": "", "sets": ["hBP01"]})
    for i in range(12, 40):
        add(f"hZZ-{i:03d}", "C" if i % 3 else "U", name=f"Mob{i}", type="holomem", color=["green"], hp=80, bloom="Debut", baton=["any"],
            arts=[{"name": "Hit", "cost": ["any"], "dmg": 20, "plus": False, "tokkou": [], "text": ""}])
    data = {"v": 1, "edition": ed, "site": fc.SITES[ed], "generated_at": "demo",
            "products": [{"code": "hBP01", "cat": "BOOSTERS", "name": "Demo Booster", "date": "2024-09-20", "count": len(prints)},
                         {"code": "hSD01", "cat": "DECKS", "name": "Demo Start Deck", "date": "2024-09-20", "count": len(prints)}],
            "cards": list(cards.values()), "prints": prints}
    (out / "data" / ed).mkdir(parents=True, exist_ok=True)
    (out / "data" / ed / "cards.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
print("ok", out)
