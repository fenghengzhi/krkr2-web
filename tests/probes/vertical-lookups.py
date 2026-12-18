"""Check the generated game fonts independently with native HarfBuzz."""
import hashlib
import json
import os
from pathlib import Path

import uharfbuzz as hb


root = Path("out/ci/vertical-lookups")
web = json.loads((root / "web.json").read_text())
native = Path(hb._harfbuzz.__file__)
report = {
    "commit": os.environ["GITHUB_SHA"], "complete": False,
    "uharfbuzz": hb.__version__, "harfbuzz": hb.version_string(),
    "librarySha256": hashlib.sha256(native.read_bytes()).hexdigest(),
    "scope": "Explicit vert on isolated glyphs. Two multi-character controls exercise context only in HarfBuzz.",
    "cells": [], "contexts": [],
}


def shape(font, text):
    buf = hb.Buffer()
    buf.add_str(text)
    # LTR isolates GSUB from the Unicode fallback for vertical presentation forms.
    buf.direction = "ltr"
    buf.script = "hani"
    buf.language = "ja"
    hb.shape(font, buf, {"vert": True, "vrt2": False, "kern": False})
    return [info.codepoint for info in buf.glyph_infos]


try:
    assert web["commit"] == report["commit"]
    assert [row["kind"] for row in web["cases"]] == ["flagged", "filtered", "reverse", "wrapped", "neighbours"]
    for item in web["cases"]:
        data = (root / item["file"]).read_bytes()
        assert hashlib.sha256(data).hexdigest() == item["sha256"]
        font = hb.Font(hb.Face(data))
        for ch in " A漢、（ぁ\ue001\ue004":
            glyph = font.get_nominal_glyph(ord(ch))
            actual = item["substitutions"][glyph]
            expected = shape(font, ch)
            report["cells"].append({"file": item["file"], "code": ord(ch), "nominal": glyph,
                                    "harfbuzz": expected, "web": actual, "match": expected == [actual]})
        if item["kind"] in ("reverse", "wrapped", "neighbours"):
            for text, expected in [("漢A", [3, 3]), ("A漢", [4, 3])]:
                result = shape(font, text)
                report["contexts"].append({"file": item["file"], "text": text,
                                           "harfbuzz": result, "expected": expected, "match": result == expected})
    assert len(report["cells"]) == 40 and len(report["contexts"]) == 6
    assert all(row["match"] for row in report["cells"] + report["contexts"])
    report["complete"] = True
finally:
    (root / "harfbuzz.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print("Vertical substitutions", len(report["cells"]), "cells,", len(report["contexts"]), "controls,", report["complete"])
