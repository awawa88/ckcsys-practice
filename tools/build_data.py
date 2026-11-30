#!/usr/bin/env python3
"""Build a compact browser lexicon from Andrew's Ckcsys tables + user phrases."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TABLES = ROOT / "tables"
OUT = ROOT / "assets" / "lexicon.js"
PHRASE_LIMIT = 20000  # common-first slice; full cimb remains in tables/


def load_tsv(path: Path) -> list[list[str]]:
    rows = []
    text = path.read_text(encoding="utf-8")
    for i, line in enumerate(text.splitlines()):
        if not line.strip():
            continue
        parts = line.split("\t")
        if i == 0 and parts[0] in {"srm", "code", "xh"}:
            continue
        rows.append(parts)
    return rows


def main() -> None:
    chars = []
    for parts in load_tsv(TABLES / "cht_zimb_VISTA.tsv"):
        if len(parts) < 2:
            continue
        code, hz = parts[0], parts[1]
        if not code or not hz:
            continue
        try:
            pd = int(parts[2]) if len(parts) > 2 and parts[2] else 999999
        except ValueError:
            pd = 999999
        chars.append([code, hz, pd])

    PIN_TEXTS = {"縱橫", "香港", "我們", "你們", "他們"}
    phrases = []
    seen = set()
    all_cimb = load_tsv(TABLES / "cht_cimb_VISTA.tsv")
    for parts in all_cimb:
        if len(parts) < 2:
            continue
        code, hz = parts[0], parts[1]
        if not code or not hz:
            continue
        if len(phrases) < PHRASE_LIMIT:
            phrases.append([code, hz])
            seen.add((code, hz))
    # Always keep well-known proof phrases even if they sit past the common slice.
    for parts in all_cimb:
        if len(parts) < 2:
            continue
        code, hz = parts[0], parts[1]
        if hz in PIN_TEXTS and (code, hz) not in seen:
            phrases.append([code, hz])
            seen.add((code, hz))

    user = []
    for parts in load_tsv(TABLES / "user_phrases.tsv"):
        if len(parts) < 2:
            continue
        user.append([parts[0], parts[1]])

    payload = {
        "source": "Andrew Lam Ckcsys tables (cht_zimb_VISTA / cht_cimb_VISTA) plus user_phrases.tsv",
        "chars": chars,
        "phrases": phrases,
        "user": user,
        "phraseLimit": PHRASE_LIMIT,
        "phraseTableFull": "tables/cht_cimb_VISTA.tsv",
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    body = "window.CKC_LEXICON = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"
    OUT.write_text(body, encoding="utf-8")
    print(
        f"wrote {OUT} ({OUT.stat().st_size} bytes) "
        f"chars={len(chars)} phrases={len(phrases)} user={len(user)}"
    )


if __name__ == "__main__":
    main()
