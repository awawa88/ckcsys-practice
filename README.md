# 縱橫碼練習 / Ckcsys Practice (web)

An original browser app for practising **縱橫碼** (CKC numeric codes), built for Andrew Lam. It uses Andrew’s own Ckcsys tables. It is **not** a port, unpack, or redistribution of the commercial Windows title *完全精通縱橫碼* (華通電腦顧問有限公司). None of that product’s lesson text, media, artwork, binaries, or tables are included here.

## Open it

From this directory:

```bash
python3 -m http.server 8080
```

Then open [http://127.0.0.1:8080/](http://127.0.0.1:8080/). A local server is the reliable way to load the page; opening `index.html` as a `file://` URL can work in some browsers because the lexicon is bundled as `assets/lexicon.js`.

Rebuild the bundled lexicon (needed if you edit the tables):

```bash
python3 tools/build_data.py
python3 tools/prove.py
```

## Practice

See a character or phrase, type its CKC digit code, then Enter / 確定.

The default 題庫, 原練習軟件, is the 951 unique characters that appear in the original practice app’s character drills (722) and teaching lists. Only the character selection is used; codes still come from the Ckcsys tables, and none of that product’s lesson text, media, or tables are included. If a character has more than one table code (short and full), any of those codes is accepted. 自訂詞 drills Andrew’s custom phrases.

The on-screen keypad follows the usual 縱橫碼 layout (7–8–9 / 4–5–6 / 1–2–3 / 0) and the public stroke-shape mnemonic: 一橫二豎三點捺，叉四插五方塊六，七角八八九是小，撇與左鈎都是零. There is also a lookup box for code ↔ text.

## Tables

| File | Role |
| --- | --- |
| `tables/cht_zimb_VISTA.tsv` | Single characters from Ckcsys (~24k) |
| `tables/cht_cimb_VISTA.tsv` | Phrases from Ckcsys (~403k). The bundled lexicon includes the first 20,000 rows plus a few pinned entries such as 縱橫. |
| `tables/user_phrases.tsv` | Andrew’s custom phrases |
| `assets/lexicon.js` | Generated browser data (`python3 tools/build_data.py`) |

Do not invent additional Chinese linguistics beyond these tables and ordinary CKC behaviour (four-corner digit codes, standard phrase-length patterns). Answers always follow the tables and `user_phrases.tsv`.


## Practice character font

The large practice glyph (`.prompt`) and the 看碼選字 choices (`.choice`) use a 楷體 stack: `"Kaiti TC", "STKaiti", "KaiTi", "DFKai-SB", "BiauKai", "LXGW WenKai TC", cursive`. System 楷體 is tried first. If none of those fonts is installed, the page loads **LXGW WenKai TC** (霞鶩文楷 TC) from Google Fonts as a webfont fallback (SIL Open Font License; see `licenses/OFL-LXGW-WenKai-TC.txt`). Body, brand, keypad, toolbar, and legend fonts are unchanged. This follows the 縱橫碼 convention of taking codes from a 楷體 form.

## 彩色漢字

A toolbar button **彩色漢字** (`#btn-color-hanzi`) paints the practice character with official 縱橫碼 teaching colours. It is **off by default**, remembered in `localStorage` under `ckcsys-practice-color-strokes`, and is separate from the keypad **筆形** toggle (`ckcsys-practice-keypad-strokes`).

Colours mark **where a 筆形 is first taken** (the four corners), not 筆形 type 0–9 and not 倉頡 letter groups:

| Position | Colour | Hex |
| --- | --- | --- |
| 左上 | red | `#FC0204` |
| 右上 | green | `#04FE04` |
| 左下 | blue | `#0402FC` |
| 右下 | orange | `#FC8244` |
| unused strokes | gray | `#808080` |

The palette was sampled from the public teaching images at [ckcsys.com/teach](https://www.ckcsys.com/teach/) (for example `Zi_G.gif`, `Ci-2zi.gif`). Those images are **not** copied into this repository.

Colouring uses the character’s **longest table code** (全碼; 的 uses `0760`, 好 uses `4040`, 我 uses `0307`) as ground truth, then groups AnimCJK stroke medians into 筆形 (叉, 插, 方, 角, 八, 小, and the simple 0–3 types). Those groups are assigned in official Z-order (左上, 右上, 左下, 右下), taking the largest matching group at each free corner. A 筆形 that occupies two corners is only taken once; already-taken 筆形 are not taken again, unless official 斷開 applies (for example 女 as two 叉 in 好). Phrases are coloured character by character from each character’s own 全碼. Stroke outlines come from AnimCJK ZhHant, with a Make Me a Hanzi / hanzi-writer-data fallback (Arphic PL Kaiti; see `licenses/ARPHICPL.txt`). A small offline pack lives in `assets/hanzi-data/pack.js` (rebuild with `python3 tools/build_hanzi_pack.py`). If a character has no stroke data or no table code, the prompt stays plain 楷體; the toggle still works for characters that can be coloured. Choices in 看碼選字 are never coloured, so the structure of the answer is not revealed.

This is a geometry-guided assignment constrained by the table 全碼, not a complete official encoder. It does not invent codes that could contradict the tables. Answers always come from Andrew’s tables. Known limits: a single outline cannot be two-toned, so when official 斷開 splits one stroke into two 筆形 (的’s 横折钩 is 7 then 0) the stroke keeps the first corner colour; some characters may still be grouped imperfectly.

## How to verify

1. Serve the folder (`python3 -m http.server 8080`) and open the app.
2. The practice character (and 看碼選字 choices) should look like 楷書. Body, title, keypad digits, and the 筆形口訣 should not switch to 楷體.
3. **筆形** is on by default: digit keys stay the original 64px height, and the stroke artwork fills the existing key (absolute inset `12px 2px 2px`, `object-fit: contain`). Toggling **筆形** off hides the artwork and recenters the digit. This setting is stored as `ckcsys-practice-keypad-strokes`.
4. **彩色漢字** is off by default. Turn it on and check the 筆形 breakdown, not a crude half-character paint: 小 / 中 / 人 / 一 / 口 / 日 / 國 are all 左上 red (one 筆形); 川 is left 撇 red, middle 竖 gray, right 竖 green; 盒 is the top 八 red and the bottom 横 of 皿 blue (the 口 in between stays gray); 懂 is 忄 red, 艹 green, bottom 横 orange; 的 is 白’s 撇 red, 日/方 blue, 勺’s 角 green, the 点 gray; 好 is 女 as two 叉 (red / blue) and 子 as two 钩 (green / orange); 我 is 撇 red, 点 green, 竖钩 blue, 斜钩 orange. Characters without stroke data stay 楷體. The setting is stored as `ckcsys-practice-color-strokes`.
5. Custom phrases such as 唔好 (`616404`) still accept the table codes. Run `python3 tools/prove.py` after rebuilding the lexicon.

## What this is not

The Windows installer that motivated the practice *flow* is third-party commercial software. This repository contains only a newly written web UI, this documentation, and Andrew’s Ckcsys data. Do not add that installer, its unpacked MSI/CAB, its Authorware course, exam passages, sounds, or bitmaps.

## GitHub

The public repository is [github.com/awawa88/ckcsys-practice](https://github.com/awawa88/ckcsys-practice). Official Flash 彩色漢字 stills stay in the local, gitignored files `assets/original-color-hanzi.js` and `assets/original-color-phrases.js` and are not published. Do not attach a license that claims 華通 material.

For a local preview, run `python3 serve.py --port 8088 --bind 0.0.0.0` and open http://127.0.0.1:8088/ .
