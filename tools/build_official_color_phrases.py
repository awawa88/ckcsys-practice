#!/usr/bin/env python3
"""Build gitignored official Flash 彩色詞組 pack from exec4 phrase SWFs.

Official PlaceObject matrices keep va relative placement. One rigid group
translation places the va group onto shape 7 so unused strokes underlay
in black. Not a per-stroke snap. Phrase texts are identified from the
official drill codes in exec4 datat + Ckcsys character 全碼 (same method
that produced the reviewed inventory). Unconfirmed drills 2008, 4009,
4012, 4058 are omitted. Artwork is not copied into the public repo.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, "/tmp/ckc-swf-color")

from build_official_color_hanzi import (  # noqa: E402
    parse_swf,
    path_bounds,
    write_svg,
    svg_to_png,
)

EXAM = Path("/tmp/ckcexam")
DEFAULT_OUT = Path("/workspace/ckcsys-practice-web/assets/original-color-phrases.js")
MAP_PATH = Path("/tmp/ckc-swf-color/phrase-id-map.json")
PROOF_DIR = Path("/tmp/ckc-swf-color/proof")
# Phrase stage is 7200×2600. Shared typographic frame so 2-char stills
# stay centered and shorter than 中華人民共和國, in proportion.
PHRASE_VIEWBOX = "0 50 7200 1700"
OMIT = {"2008", "4009", "4012", "4058"}


def entry_payload(parsed: dict) -> dict:
    parts = [{"d": p["d"], "color": p["color"]} for p in parsed["parts"]]
    return {
        "viewBox": PHRASE_VIEWBOX,
        "colorViewBox": PHRASE_VIEWBOX,
        "black": parsed["black"],
        "parts": parts,
    }


def choose_swf(info: dict) -> Path:
    paths = [Path(info["swf"])]
    for alt in info.get("alt_ids") or []:
        cand = Path(info["swf"]).with_name(f"{alt}.ide")
        if not cand.exists():
            hits = list(EXAM.glob(f"exec4-*/dataf/{alt}.ide"))
            if hits:
                cand = hits[0]
        if cand.exists() and cand not in paths:
            paths.append(cand)
    best = None
    best_key = None
    best_path = None
    for p in paths:
        parsed = parse_swf(p)
        n = len(parsed["parts"])
        ov = float(parsed.get("group_overlap") or 0)
        key = (-n, -ov, str(p))
        if best is None or key < best_key:
            best = parsed
            best_key = key
            best_path = p
    return best_path, best


def main() -> int:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT
    mapping = json.loads(MAP_PATH.read_text(encoding="utf-8"))
    phrases = mapping["phrases"]
    pack: dict[str, dict] = {}
    errors = []
    low = []
    text_black = []
    chosen = {}

    items = sorted(phrases.items(), key=lambda kv: (len(kv[0]), kv[0]))
    for i, (text, info) in enumerate(items, 1):
        try:
            path, parsed = choose_swf(info)
        except Exception as e:
            errors.append((text, info.get("id"), str(e)))
            print(f"  ERROR {text} {info.get('id')} {e}", flush=True)
            continue
        pack[text] = entry_payload(parsed)
        chosen[text] = (path, parsed)
        if parsed["black_source"] == "defineText":
            text_black.append((text, str(path)))
        ov = float(parsed.get("group_overlap") or 0)
        if ov < 0.92:
            low.append((text, ov, parsed.get("group_dx"), parsed.get("group_dy"), parsed["black_source"], str(path)))
        if i % 20 == 0 or i == len(items):
            print(f"... {i}/{len(items)} pack={len(pack)} errors={len(errors)} low={len(low)}", flush=True)

    print(f"pack phrases: {len(pack)}")
    print(f"errors: {len(errors)}")
    for e in errors:
        print("  ERROR", e)
    print(f"black from DefineText: {text_black}")
    if low:
        low.sort(key=lambda r: r[1])
        print(f"group-overlap below 0.92: {len(low)} (min={low[0][1]:.4f})")
        for row in low:
            print(f"  LOW-OVERLAP {row[0]} overlap={row[1]:.4f} dx={row[2]:.2f} dy={row[3]:.2f} black={row[4]}")
    else:
        print("group-overlap below 0.92: 0")

    # Proofs: 僅僅 plus a couple of other official phrase stills.
    PROOF_DIR.mkdir(parents=True, exist_ok=True)
    for text in ("僅僅", "一切", "一手", "中國", "中華人民共和國", "聯合國安全理事會"):
        if text not in chosen:
            print(f"PROOF missing {text}")
            continue
        path, parsed = chosen[text]
        print(
            f"==== {text} black={parsed['black_source']} file={path} "
            f"overlap={parsed.get('group_overlap'):.4f} "
            f"dx={parsed.get('group_dx'):.2f} dy={parsed.get('group_dy'):.2f} ===="
        )
        bb = path_bounds(parsed["black_pts"])
        print(f"  black bounds {tuple(round(v,1) for v in bb)}")
        payload = pack[text]
        underlay = [(parsed["black"], "#000000")] + [(p["d"], p["color"]) for p in parsed["parts"]]
        write_svg(PROOF_DIR / f"phrase-{text}-color-underlay.svg", payload["viewBox"], underlay)
        svg_to_png(
            PROOF_DIR / f"phrase-{text}-color-underlay.svg",
            PROOF_DIR / f"phrase-{text}-color-underlay.png",
            width=1200,
        )
        write_svg(PROOF_DIR / f"phrase-{text}-black.svg", payload["viewBox"], [(parsed["black"], "#000000")])
        svg_to_png(PROOF_DIR / f"phrase-{text}-black.svg", PROOF_DIR / f"phrase-{text}-black.png", width=1200)

    header = (
        "/* Original practice-app Flash 彩色詞組 composites.\n"
        "   Official PlaceObject matrices for va relative placement; one rigid group\n"
        "   translation places the va group onto shape 7 so unused strokes underlay in black.\n"
        "   Generated from exec4 phrase SWF widgets; this file is gitignored and must not be published. */\n"
        "(function(){\n"
        "\"use strict\";\n"
        "window.CKC_ORIGINAL_COLOR_PHRASES = "
    )
    body = json.dumps(pack, ensure_ascii=True, separators=(",", ":"))
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(header + body + ";\n})();\n", encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size} bytes, {len(pack)} keys)", flush=True)
    expected = 395
    if len(pack) != expected:
        print(f"WARNING: expected {expected} keys, got {len(pack)}")
        return 1
    if errors:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
