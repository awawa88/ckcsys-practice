#!/usr/bin/env python3
"""Prove known Ckcsys codes resolve correctly in the web lexicon and TSVs."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TABLES = ROOT / "tables"
LEX = ROOT / "assets" / "lexicon.js"

CASES = [
    ("616404", "唔好"),
    ("232232", "台山市"),
    ("460461", "加埋"),
    ("469051", "架生"),
    ("469590", "架撐"),
    ("680680", "睇睇"),
    ("0307", "我"),
    ("0", "的"),
    ("289449", "縱橫"),
]


def load_pairs(path: Path) -> list[tuple[str, str]]:
    pairs = []
    for i, line in enumerate(path.read_text(encoding="utf-8").splitlines()):
        if not line.strip():
            continue
        parts = line.split("\t")
        if i == 0 and parts[0] in {"srm", "code", "xh"}:
            continue
        if len(parts) >= 2:
            pairs.append((parts[0], parts[1]))
    return pairs


def load_lexicon() -> dict:
    text = LEX.read_text(encoding="utf-8")
    prefix = "window.CKC_LEXICON = "
    if not text.startswith(prefix):
        raise SystemExit(f"unexpected lexicon.js format: {LEX}")
    return json.loads(text[len(prefix):].rstrip().rstrip(";"))


def index(pairs: list[tuple[str, str]]) -> tuple[dict[str, set[str]], dict[str, set[str]]]:
    code_to_text: dict[str, set[str]] = {}
    text_to_code: dict[str, set[str]] = {}
    for code, text in pairs:
        code_to_text.setdefault(code, set()).add(text)
        text_to_code.setdefault(text, set()).add(code)
    return code_to_text, text_to_code


def main() -> int:
    failed = 0

    zimb = load_pairs(TABLES / "cht_zimb_VISTA.tsv")
    cimb = load_pairs(TABLES / "cht_cimb_VISTA.tsv")
    user = load_pairs(TABLES / "user_phrases.tsv")
    lex = load_lexicon()
    lex_pairs = [(a, b) for a, b, *rest in lex["chars"] + lex["phrases"] + lex["user"]]

    table_codes, table_texts = index(zimb + cimb + user)
    lex_codes, lex_texts = index(lex_pairs)

    print(f"tables: zimb={len(zimb)} cimb={len(cimb)} user={len(user)}")
    print(f"lexicon.js: chars={len(lex['chars'])} phrases={len(lex['phrases'])} user={len(lex['user'])}")

    for code, text in CASES:
        in_tables = text in table_codes.get(code, set())
        in_lex = text in lex_codes.get(code, set())
        ok = in_tables and in_lex
        status = "OK" if ok else "FAIL"
        if not ok:
            failed += 1
        print(
            f"{status}  {code} → {text}  "
            f"tables={sorted(table_codes.get(code, []))} "
            f"lexicon={sorted(lex_codes.get(code, []))} "
            f"codes_for_text={sorted(table_texts.get(text, []))}"
        )

    # Engine rule: any table code for the same text is accepted
    # 好 has short and full codes in zimb; typing either must pass.
    hao_codes = table_texts.get("好", set())
    if "4" in hao_codes and "4040" in hao_codes:
        print("OK  好 accepts both 4 and 4040")
    else:
        print(f"FAIL  好 codes were {sorted(hao_codes)}, expected to include 4 and 4040")
        failed += 1

    if failed:
        print(f"\n{failed} check(s) failed")
        return 1
    print("\nAll proof checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
