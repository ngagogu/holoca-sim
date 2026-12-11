"""公式カードリスト（view=text）の読み取りを、実際の HTML の抜粋で確かめる

  python -m unittest discover -s tests
"""
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "scripts"))
import fetch_cards as fc  # noqa: E402


def load(name, base):
    items = fc.parse_search_page((HERE / "fixtures" / name).read_text(encoding="utf-8"), base)
    return {c["no"] + "/" + p["rare"]: (c, p) for c, p in items}


class JaTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = load("ja_sample.html", fc.SITES["ja"])

    def test_count(self):
        self.assertEqual(len(self.d), 9)

    def test_oshi(self):
        c, p = self.d["hSD01-001/OSR"]
        self.assertEqual(c["type"], "oshi")
        self.assertEqual(c["color"], ["white"])
        self.assertEqual(c["life"], 5)
        oshi, sp = c["skills"]
        self.assertEqual((oshi["kind"], oshi["name"], oshi["cost"], oshi["limit"]), ("oshi", "リプレイスメント", 1, "turn"))
        self.assertEqual((sp["kind"], sp["cost"], sp["limit"]), ("sp", 2, "game"))
        self.assertTrue(sp["text"].startswith("相手のセンターホロメン"))
        self.assertEqual(p["img"], "/wp-content/images/cardlist/hSD01/hSD01-001_OSR.png")
        self.assertEqual(p["id"], "1")

    def test_debut(self):
        c, _ = self.d["hSD01-003/C"]
        self.assertEqual((c["type"], c["hp"], c["bloom"], c["baton"]), ("holomem", 60, "Debut", ["any"]))
        self.assertEqual(c["tags"], ["#JP", "#0期生", "#歌"])
        a = c["arts"][0]
        self.assertEqual((a["name"], a["dmg"], a["plus"], a["cost"], a["tokkou"]), ("(๑╹ᆺ╹)ぬんぬん", 30, False, ["any"], []))

    def test_buzz(self):
        c, _ = self.d["hSD01-006/RR"]
        self.assertTrue(c["buzz"])
        self.assertEqual(c["lifeLoss"], 2)
        self.assertEqual(len(c["arts"]), 2)
        a = c["arts"][1]
        self.assertEqual((a["dmg"], a["plus"], a["cost"]), (60, True, ["white", "green", "any"]))
        self.assertIn("AZKi", a["text"])

    def test_tokkou_gift(self):
        c, _ = self.d["hBP02-013/RR"]
        self.assertEqual(c["bloom"], "2nd")
        self.assertEqual(c["keywords"][0]["kind"], "gift")
        self.assertEqual(c["keywords"][0]["name"], "みんなと一緒！")
        self.assertEqual(c["arts"][0]["tokkou"], [{"color": "purple", "val": 50}])
        self.assertEqual(c["arts"][0]["dmg"], 80)

    def test_support(self):
        c, _ = self.d["hBP01-102/U"]
        self.assertEqual((c["type"], c["sub"], c.get("limited")), ("support", "item", True))
        self.assertIn("\n", c["text"])
        c, _ = self.d["hBP01-115/U"]
        self.assertEqual((c["sub"], c.get("limited")), ("tool", None))
        c, p = self.d["hSD01-016/C"]
        self.assertEqual((c["sub"], c.get("limited")), ("staff", True))
        self.assertEqual(len(c["products"]), 2)

    def test_cheer(self):
        c, _ = self.d["hY01-001/C"]
        self.assertEqual((c["type"], c["color"]), ("cheer", ["white"]))


class EnTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = load("en_sample.html", fc.SITES["en"])

    def test_tokkou_and_tags(self):
        c, p = self.d["hSD01-011/RR"]
        self.assertEqual(c["tags"], ["#JP", "#Gen 0", "#Singing"])
        self.assertEqual(c["arts"][0]["tokkou"], [{"color": "blue", "val": 50}])
        self.assertEqual(c["arts"][1]["name"], "Destiny Song")
        self.assertEqual(c["arts"][1]["dmg"], 100)
        self.assertTrue(p["img"].endswith("EN_hSD01-011_RR_02.png"))

    def test_multicolor(self):
        c, _ = self.d["hSD01-013/R"]
        self.assertEqual(c["color"], ["white", "green"])
        self.assertNotIn("any", c)

    def test_oshi_en(self):
        c, _ = self.d["hSD01-001/OSR"]
        self.assertEqual(c["type"], "oshi")
        self.assertEqual([(s["kind"], s["cost"], s["limit"]) for s in c["skills"]], [("oshi", 1, "turn"), ("sp", 2, "game")])

    def test_any_number(self):
        c, _ = self.d["hBP01-009/C"]
        self.assertTrue(c["any"])


if __name__ == "__main__":
    unittest.main()
