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

## Practice modes

- **看字打碼** — see a character or phrase, type its CKC digit code, then Enter / 確定.
- **看碼選字** — see a code, pick the matching character or phrase from four choices.
- **計時測驗** — the same typing drill against a 1 / 2 / 5 minute clock, with score, accuracy, and items per minute.
- **自訂詞** — drill only Andrew’s custom phrases (for example 台山市 `232232`, 唔好 `616404`).

Item sets include common characters (ranked by the `pd` column in the character table), all single characters, items filtered by code length, and a common-first slice of the phrase table. If a character has more than one table code (short and full), any of those codes is accepted.

The on-screen keypad follows the usual 縱橫碼 layout (7–8–9 / 4–5–6 / 1–2–3 / 0) and the public stroke-shape mnemonic: 一橫二豎三點捺，叉四插五方塊六，七角八八九是小，撇與左鈎都是零. There is also a lookup box for code ↔ text.

## Tables

| File | Role |
| --- | --- |
| `tables/cht_zimb_VISTA.tsv` | Single characters from Ckcsys (~24k) |
| `tables/cht_cimb_VISTA.tsv` | Phrases from Ckcsys (~403k). The bundled lexicon includes the first 20,000 rows plus a few pinned entries such as 縱橫. |
| `tables/user_phrases.tsv` | Andrew’s custom phrases |
| `assets/lexicon.js` | Generated browser data (`python3 tools/build_data.py`) |

Do not invent additional Chinese linguistics beyond these tables and ordinary CKC behaviour (four-corner digit codes, standard phrase-length patterns). Answers always follow the tables and `user_phrases.tsv`.

## What this is not

The Windows installer that motivated the practice *flow* is third-party commercial software. This repository contains only a newly written web UI, this documentation, and Andrew’s Ckcsys data. Do not add that installer, its unpacked MSI/CAB, its Authorware course, exam passages, sounds, or bitmaps.

## GitHub

This folder is ready to push to an empty repository once a URL is available. Cursor cannot create the GitHub repository itself. Prefer a **private** repo. Do not attach a license that claims 華通 material.
