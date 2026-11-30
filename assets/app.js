(function () {
  "use strict";

  const SHAPES = [
    ["1", "橫"],
    ["2", "豎"],
    ["3", "點捺"],
    ["4", "叉"],
    ["5", "插"],
    ["6", "方塊"],
    ["7", "角"],
    ["8", "八"],
    ["9", "小"],
    ["0", "撇鈎"],
  ];

  const KEY_ORDER = ["7", "8", "9", "4", "5", "6", "1", "2", "3"];
  const SHAPE_MAP = Object.fromEntries(SHAPES);

  const SETS = [
    { id: "original", label: "練習單字" },
    { id: "original-phrases", label: "練習詞組" },
  ];

  const state = {
    mode: "type", // type | choose | timed | user
    setId: "original",
    sessionLen: 20,
    items: [],
    index: 0,
    typed: "",
    correct: 0,
    wrong: 0,
    streak: 0,
    revealed: false,
    locked: false,
    startedAt: 0,
    timedSeconds: 120,
    timedLeft: 0,
    timerId: 0,
    showKeypadStrokes: true,
    showColorStrokes: true,
    phraseLengths: new Set(["2", "3", "4", "5", "6+"]),
    view: "practice", // practice | chars | phrases
    listBuilt: { chars: false, phrases: false },
    listMeta: { chars: "", phrases: "" },
    promptToken: 0,
    codesForText: new Map(),
    textsForCode: new Map(),
  };

  const el = {};

  function $(id) {
    return document.getElementById(id);
  }

  function lexicon() {
    return window.CKC_LEXICON || { chars: [], phrases: [], user: [] };
  }

  function addMapping(code, text) {
    if (!code || !text) return;
    let list = state.codesForText.get(text);
    if (!list) {
      list = [];
      state.codesForText.set(text, list);
    }
    if (!list.includes(code)) list.push(code);
    let texts = state.textsForCode.get(code);
    if (!texts) {
      texts = [];
      state.textsForCode.set(code, texts);
    }
    if (!texts.includes(text)) texts.push(text);
  }

  function takeCodeDigits(code, n) {
    const s = String(code || "");
    if (n <= 0) return "";
    return s.length >= n ? s.slice(0, n) : s;
  }

  function composePhraseCodes(text) {
    const chars = Array.from(text || "");
    const n = chars.length;
    if (n < 2) return [];
    const lists = chars.map((ch) => (state.codesForText.get(ch) || []).filter((c) => /^\d+$/.test(String(c))));
    if (lists.some((list) => !list.length)) return [];
    const out = new Set();
    function addScheme(used, widths) {
      const parts = used.map((ch, i) => {
        const takes = new Set();
        for (const c of (state.codesForText.get(ch) || [])) {
          if (!/^\d+$/.test(String(c))) continue;
          const take = takeCodeDigits(c, widths[i]);
          if (take) takes.add(take);
        }
        return Array.from(takes);
      });
      if (parts.some((part) => !part.length)) return;
      let acc = [""];
      for (const opts of parts) {
        const next = [];
        for (const prefix of acc) {
          for (const piece of opts) next.push(prefix + piece);
        }
        acc = next;
      }
      acc.forEach((code) => out.add(code));
    }
    if (n === 2) addScheme(chars, [3, 3]);
    else if (n === 3) addScheme(chars, [2, 2, 2]);
    else if (n === 4) {
      addScheme(chars, [2, 2, 1, 1]);
      addScheme(chars, [2, 1, 1, 2]);
    } else if (n === 5) addScheme(chars, [2, 1, 1, 1, 1]);
    else {
      addScheme(chars.slice(0, 5), [2, 1, 1, 1, 1]);
      addScheme(chars.slice(0, 4).concat([chars[n - 1]]), [2, 1, 1, 1, 1]);
    }
    return Array.from(out);
  }

  function indexLexicon() {
    state.codesForText.clear();
    state.textsForCode.clear();
    const lex = lexicon();
    for (const row of lex.chars || []) addMapping(row[0], row[1]);
    for (const row of lex.phrases || []) addMapping(row[0], row[1]);
    for (const row of lex.user || []) addMapping(row[0], row[1]);
    const originals = window.CKC_ORIGINAL_PRACTICE_PHRASES || [];
    for (const text of originals) {
      for (const code of composePhraseCodes(text)) addMapping(code, text);
    }
  }

  function uniqueByText(rows, limit) {
    const seen = new Set();
    const out = [];
    for (const row of rows) {
      const text = row[1];
      if (seen.has(text)) continue;
      seen.add(text);
      out.push(row);
      if (limit && out.length >= limit) break;
    }
    return out;
  }

  function hasOfficialCharStill(ch) {
    return !!(ch && (window.CKC_ORIGINAL_COLOR_HANZI || {})[ch]);
  }

  function hasOfficialPhraseStill(text) {
    return !!(text && (window.CKC_ORIGINAL_COLOR_PHRASES || {})[text]);
  }


  function phraseLengthKey(text) {
    const n = Array.from(text || "").length;
    if (n <= 1) return "";
    if (n >= 6) return "6+";
    return String(n);
  }

  function phraseLengthAllowed(text) {
    const key = phraseLengthKey(text);
    if (!key) return false;
    if (!state.phraseLengths || state.phraseLengths.size === 0) return true;
    return state.phraseLengths.has(key);
  }

  function poolForSet(setId) {
    const lex = lexicon();
    const chars = lex.chars || [];
    const phrases = lex.phrases || [];
    const user = (lex.user || []).map((row) => [row[0], row[1], -1, "user"]);
    if (setId === "user") return user;
    const ranked = chars.slice().sort((a, b) => (a[2] || 0) - (b[2] || 0));
    if (setId === "original") {
      const raw = window.CKC_ORIGINAL_PRACTICE_CHARS || "";
      const allow = new Set(Array.from(raw));
      // Only quiz characters that have an official Flash still (722).
      // Never include 裂 / 編 / 臨 and the other no-SWF 題庫 chars, color on or off.
      return uniqueByText(ranked.filter((row) => allow.has(row[1]) && hasOfficialCharStill(row[1])));
    }
    if (setId === "original-phrases") {
      const list = window.CKC_ORIGINAL_PRACTICE_PHRASES || [];
      const rows = [];
      for (const text of list) {
        if (!text) continue;
        if (!phraseLengthAllowed(text)) continue;
        const codes = (state.codesForText.get(text) || []).filter((c) => /^\d+$/.test(String(c)));
        codes.sort((a, b) => b.length - a.length || String(a).localeCompare(String(b)));
        rows.push([codes[0] || "", text]);
      }
      return uniqueByText(rows);
    }
    {
      const raw = window.CKC_ORIGINAL_PRACTICE_CHARS || "";
      const allow = new Set(Array.from(raw));
      return uniqueByText(ranked.filter((row) => allow.has(row[1]) && hasOfficialCharStill(row[1])));
    }
  }

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function current() {
    return state.items[state.index] || null;
  }

  function acceptedCodes(item) {
    if (!item) return [];
    const fromMap = state.codesForText.get(item[1]) || [];
    const codes = fromMap.slice();
    if (!codes.includes(item[0])) codes.unshift(item[0]);
    return codes;
  }

  function isCorrectCode(item, typed) {
    if (!item || !typed) return false;
    return acceptedCodes(item).includes(typed);
  }

  function beep(ok) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = ok ? 880 : 220;
      g.gain.value = 0.04;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + (ok ? 0.08 : 0.16));
      setTimeout(() => ctx.close(), 300);
    } catch (_) {}
  }

  function setFeedback(text, cls) {
    el.feedback.textContent = text || "";
    el.feedback.className = "feedback" + (cls ? " " + cls : "");
  }

  function renderTyped() {
    if (!state.typed) {
      el.typed.textContent = "輸入縱橫碼";
      el.typed.classList.add("empty");
    } else {
      el.typed.textContent = state.typed;
      el.typed.classList.remove("empty");
    }
  }

  function updateStats() {
    const done = state.correct + state.wrong;
    $("stat-correct").textContent = String(state.correct);
    $("stat-wrong").textContent = String(state.wrong);
    $("stat-streak").textContent = String(state.streak);
    const acc = done ? Math.round((state.correct / done) * 100) + "%" : "—";
    $("stat-acc").textContent = acc;
    const total = state.items.length || 1;
    const pct = Math.min(100, (state.index / total) * 100);
    $("progress-bar").style.width = pct + "%";
    $("stat-progress").textContent = `${Math.min(state.index + (current() ? 1 : 0), state.items.length)} / ${state.items.length}`;
    if (state.mode === "timed") {
      const m = Math.floor(state.timedLeft / 60);
      const s = String(state.timedLeft % 60).padStart(2, "0");
      $("stat-time").textContent = `${m}:${s}`;
    } else if (state.startedAt) {
      const sec = Math.max(0, Math.round((Date.now() - state.startedAt) / 1000));
      const m = Math.floor(sec / 60);
      const ss = String(sec % 60).padStart(2, "0");
      $("stat-time").textContent = `${m}:${ss}`;
    } else {
      $("stat-time").textContent = "0:00";
    }
  }

  function showPromptGlyph(text) {
    state.promptToken += 1;
    const token = state.promptToken;
    const colorOn = !!(state.showColorStrokes && state.mode !== "choose");
    el.prompt.replaceChildren();
    el.prompt.textContent = text || "";
    el.prompt.classList.remove("is-colored");
    el.prompt.dataset.text = text || "";
    el.prompt.dataset.color = colorOn ? "1" : "0";
    el.prompt.dataset.flash = "0";
    // Legend and preference follow the toggle, not whether this one glyph has a still.
    if (el.promptWrap) el.promptWrap.classList.toggle("has-color", colorOn);
    const api = window.CKCColorHanzi;
    if (!api || !text) return;
    const apply = (ok) => {
      if (token !== state.promptToken) return;
      const shown = !!ok;
      el.prompt.classList.toggle("is-colored", shown && colorOn);
      el.prompt.dataset.color = colorOn ? "1" : "0";
      el.prompt.dataset.flash = shown ? "1" : "0";
      if (el.promptWrap) el.promptWrap.classList.toggle("has-color", colorOn);
    };
    try {
      const ret = api.renderInto(el.prompt, text, {
        color: colorOn,
        stillCurrent() {
          return token === state.promptToken;
        },
      });
      if (ret && typeof ret.then === "function") {
        ret.then(apply).catch(() => apply(false));
      } else {
        apply(ret);
      }
    } catch (e) {
      apply(false);
    }
  }

  function renderPrompt() {
    const item = current();
    el.results.classList.remove("is-open");
    el.stage.style.display = "";
    if (!item) {
      state.promptToken += 1;
      el.prompt.textContent = "完";
      el.prompt.classList.remove("is-colored");
      if (el.promptWrap) el.promptWrap.classList.remove("has-color");
      el.promptMeta.textContent = "本次練習已結束";
      showResults();
      return;
    }
    const text = item[1];
    const isPhrase = [...text].length > 1;
    el.prompt.classList.toggle("is-phrase", isPhrase);
    showPromptGlyph(text);
    const mode = state.mode === "choose" ? "請選出對應的字或詞" : "請輸入縱橫碼，按 Enter 或「確定」";
    el.promptMeta.textContent = `${mode} · 第 ${state.index + 1} 題`;
    state.typed = "";
    state.revealed = false;
    state.locked = false;
    renderTyped();
    setFeedback("");
    renderChoices();
    el.typed.hidden = state.mode === "choose";
    el.keypad.hidden = state.mode === "choose";
    el.choices.hidden = state.mode !== "choose";
    updateStats();
  }

  function distractors(item, n) {
    const pool = state.items.length > 8 ? state.items : poolForSet(state.setId);
    const others = pool.filter((row) => row[1] !== item[1]);
    return shuffle(others).slice(0, n);
  }

  function renderChoices() {
    el.choices.innerHTML = "";
    if (state.mode !== "choose") return;
    const item = current();
    if (!item) return;
    const opts = shuffle([item, ...distractors(item, 3)]);
    opts.forEach((row, i) => {
      const btn = document.createElement("button");
      btn.className = "choice";
      btn.type = "button";
      btn.textContent = row[1];
      btn.dataset.index = String(i);
      btn.addEventListener("click", () => choose(row, btn));
      el.choices.appendChild(btn);
    });
  }

  function finishIfNeeded() {
    if (state.mode === "timed" && state.timedLeft <= 0) {
      state.index = state.items.length;
      renderPrompt();
      return true;
    }
    return false;
  }

  function mark(ok) {
    if (ok) {
      state.correct += 1;
      state.streak += 1;
      beep(true);
    } else {
      state.wrong += 1;
      state.streak = 0;
      beep(false);
    }
    updateStats();
  }

  function advanceSoon() {
    window.setTimeout(() => {
      if (finishIfNeeded()) return;
      state.index += 1;
      if (state.index >= state.items.length) {
        renderPrompt();
        return;
      }
      renderPrompt();
    }, 750);
  }

  function submit() {
    const item = current();
    if (!item || state.locked || state.mode === "choose") return;
    const typed = state.typed.trim();
    if (!typed) return;
    state.locked = true;
    if (isCorrectCode(item, typed)) {
      const extras = acceptedCodes(item).filter((c) => c !== typed);
      setFeedback(extras.length ? `正確（亦可作 ${extras.join("、")}）` : "正確", "good");
      mark(true);
      advanceSoon();
    } else {
      setFeedback("不正確，請再輸入", "bad");
      mark(false);
      state.locked = false;
      state.typed = "";
      renderTyped();
    }
  }

  function choose(row, btn) {
    const item = current();
    if (!item || state.locked) return;
    state.locked = true;
    const ok = row[1] === item[1];
    btn.classList.add(ok ? "good" : "bad");
    if (!ok) {
      for (const node of el.choices.children) {
        if (node.textContent === item[1]) node.classList.add("good");
      }
    }
    setFeedback(ok ? "正確" : `不正確。答案是「${item[1]}」`, ok ? "good" : "bad");
    mark(ok);
    advanceSoon();
  }

  function reveal() {
    const item = current();
    if (!item || state.locked) return;
    state.revealed = true;
    setFeedback(`提示：${acceptedCodes(item).join("、")}`, "reveal");
  }

  function skip() {
    const item = current();
    if (!item || state.locked) return;
    state.locked = true;
    setFeedback(`已跳過。正確碼：${acceptedCodes(item).join("、")}`, "reveal");
    state.wrong += 1;
    state.streak = 0;
    updateStats();
    advanceSoon();
  }

  function typeDigit(d) {
    if (state.locked || state.mode === "choose") return;
    if (state.typed.length >= 12) return;
    state.typed += d;
    renderTyped();
  }

  function backspace() {
    if (state.locked || state.mode === "choose") return;
    state.typed = state.typed.slice(0, -1);
    renderTyped();
  }

  function startSession() {
    window.clearInterval(state.timerId);
    if (state.mode === "user") state.setId = "user";
    const pool = poolForSet(state.setId);
    if (!pool.length) {
      state.promptToken += 1;
      el.prompt.textContent = "沒有題目";
      el.prompt.classList.remove("is-colored");
      if (el.promptWrap) el.promptWrap.classList.remove("has-color");
      el.promptMeta.textContent = "此題庫沒有可用項目。請改選其他範圍。";
      return;
    }
    const n = state.mode === "timed" ? Math.max(state.sessionLen, 200) : state.sessionLen;
    const items = [];
    const shuffled = shuffle(pool);
    while (items.length < n) {
      items.push(...shuffled);
      if (items.length >= pool.length && pool.length < n && shuffled.length === pool.length) {
        // allow repeats only if the pool is smaller than the session
        if (items.length >= n) break;
      } else if (shuffled.length === pool.length && n <= pool.length) {
        break;
      }
    }
    state.items = items.slice(0, Math.min(n, items.length));
    state.index = 0;
    state.typed = "";
    state.correct = 0;
    state.wrong = 0;
    state.streak = 0;
    state.revealed = false;
    state.locked = false;
    state.startedAt = Date.now();
    if (state.mode === "timed") {
      state.timedLeft = state.timedSeconds;
      state.timerId = window.setInterval(() => {
        state.timedLeft -= 1;
        updateStats();
        if (state.timedLeft <= 0) {
          window.clearInterval(state.timerId);
          state.timedLeft = 0;
          state.index = state.items.length;
          renderPrompt();
        }
      }, 1000);
    }
    renderPrompt();
  }

  function showResults() {
    window.clearInterval(state.timerId);
    el.stage.style.display = "none";
    el.results.classList.add("is-open");
    const done = state.correct + state.wrong;
    const acc = done ? Math.round((state.correct / done) * 100) : 0;
    const elapsed = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
    const perMin = ((state.correct / elapsed) * 60).toFixed(1);
    $("result-summary").textContent = `答對 ${state.correct}，答錯 ${state.wrong}，正確率 ${acc}%`;
    $("result-speed").textContent = `用時 ${elapsed} 秒，約 ${perMin} 題／分鐘`;
    try {
      const key = "ckcsys-practice-web-stats";
      const prev = JSON.parse(localStorage.getItem(key) || "[]");
      prev.unshift({ at: new Date().toISOString(), mode: state.mode, setId: state.setId, correct: state.correct, wrong: state.wrong, acc, elapsed });
      localStorage.setItem(key, JSON.stringify(prev.slice(0, 30)));
    } catch (_) {}
  }

  function lookup(query) {
    const q = String(query || "").trim();
    if (!q) return { texts: [], codes: [] };
    if (/^\d+$/.test(q)) {
      return { texts: state.textsForCode.get(q) || [], codes: [q] };
    }
    return { texts: [q], codes: state.codesForText.get(q) || [] };
  }

  function addDigitKey(d) {
    const btn = document.createElement("button");
    btn.className = "key has-stroke";
    btn.type = "button";
    btn.dataset.digit = d;
    btn.setAttribute("aria-label", `${d} ${SHAPE_MAP[d] || ""}`.trim());
    btn.innerHTML = `<span class="digit">${d}</span><span class="shape"><img class="stroke" src="assets/strokes/${d}.svg?v=3" alt=""></span>`;
    btn.addEventListener("click", () => typeDigit(d));
    el.keypad.appendChild(btn);
  }

  function buildKeypad() {
    el.keypad.innerHTML = "";
    KEY_ORDER.forEach(addDigitKey);
    const del = document.createElement("button");
    del.className = "key danger key-backspace";
    del.type = "button";
    del.setAttribute("aria-label", "刪");
    del.innerHTML = `<span class="digit" aria-hidden="true"><svg class="backspace-icon" viewBox="0 0 24 16" fill="none" xmlns="http://www.w3.org/2000/svg" focusable="false"><path stroke="currentColor" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round" d="M7.85 1.65h13.05c.97 0 1.75.78 1.75 1.75v9.2c0 .97-.78 1.75-1.75 1.75H7.85c-.52 0-1.02-.23-1.36-.62L1.7 8l4.79-5.73c.34-.39.84-.62 1.36-.62z"/><path stroke="currentColor" stroke-width="1.55" stroke-linecap="round" d="M10.55 5.15l5.15 5.15M15.7 5.15l-5.15 5.15"/></svg></span><span class="shape" aria-hidden="true">Backspace</span>`;
    del.addEventListener("click", backspace);
    el.keypad.appendChild(del);
    addDigitKey("0");
    const ok = document.createElement("button");
    ok.className = "key action";
    ok.type = "button";
    ok.innerHTML = `<span class="digit">確定</span><span class="shape">Enter</span>`;
    ok.addEventListener("click", submit);
    el.keypad.appendChild(ok);
  }

  function buildLegend() {
    const box = $("legend");
    box.innerHTML = "";
    SHAPES.forEach(([d, name]) => {
      const div = document.createElement("div");
      div.innerHTML = `<b>${d}</b><span>${name}</span>`;
      box.appendChild(div);
    });
  }

  function syncModeButtons() {
    document.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.mode === state.mode ? "true" : "false");
    });
    const setSel = $("set-select");
    if (state.mode === "user") {
      setSel.value = "user";
      setSel.disabled = true;
    } else {
      setSel.disabled = false;
    }
  }

  function onKey(ev) {
    if (state.view !== "practice") return;
    if (ev.target && (ev.target.tagName === "INPUT" || ev.target.tagName === "SELECT" || ev.target.tagName === "TEXTAREA")) return;
    if (ev.key >= "0" && ev.key <= "9") {
      ev.preventDefault();
      typeDigit(ev.key);
      const keyBtn = el.keypad.querySelector(`[data-digit="${ev.key}"]`);
      if (keyBtn) {
        keyBtn.classList.add("is-down");
        window.setTimeout(() => keyBtn.classList.remove("is-down"), 80);
      }
    } else if (ev.key === "Backspace") {
      ev.preventDefault();
      backspace();
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      submit();
    } else if (ev.key === "?" || ev.key === "h") {
      reveal();
    }
  }


  function fullCodeForText(text) {
    const api = window.CKCColorHanzi;
    if (api && api.fullCodeForChar && text && Array.from(text).length === 1) {
      const preferred = api.fullCodeForChar(text);
      if (preferred) return preferred;
    }
    const list = state.codesForText.get(text) || [];
    const numeric = list.filter((c) => /^\d+$/.test(String(c)));
    numeric.sort((a, b) => b.length - a.length || String(a).localeCompare(String(b)));
    return numeric[0] || "";
  }

  function stillChars() {
    const pack = window.CKC_ORIGINAL_COLOR_HANZI || {};
    return Object.keys(pack).filter((ch) => ch && ch !== "?").sort((a, b) => a.localeCompare(b, "zh-Hant"));
  }

  function phraseTexts() {
    const list = window.CKC_ORIGINAL_PRACTICE_PHRASES || [];
    return list.slice();
  }

  function appendPhraseStill(parent, text) {
    const api = window.CKCColorHanzi;
    const entry = api && api.originalPhraseEntry ? api.originalPhraseEntry(text) : null;
    if (entry && api.originalSvgElement) {
      const svg = api.originalSvgElement(entry, { color: true });
      if (svg) {
        svg.classList.add("hanzi-phrase");
        parent.appendChild(svg);
        return true;
      }
    }
    Array.from(text || "").forEach((ch) => appendStillOrKai(parent, ch));
    return false;
  }

  function appendStillOrKai(parent, ch) {
    const api = window.CKCColorHanzi;
    const entry = api && api.originalEntry ? api.originalEntry(ch) : null;
    if (entry && api.originalSvgElement) {
      const svg = api.originalSvgElement(entry, { color: true });
      if (svg) {
        parent.appendChild(svg);
        return true;
      }
    }
    const span = document.createElement("span");
    span.className = "hanzi-fallback";
    span.textContent = ch;
    parent.appendChild(span);
    return false;
  }

  function setBrowseButtons() {
    const charBtn = $("btn-color-list");
    const phraseBtn = $("btn-color-phrases");
    if (charBtn) charBtn.setAttribute("aria-pressed", state.view === "chars" ? "true" : "false");
    if (phraseBtn) phraseBtn.setAttribute("aria-pressed", state.view === "phrases" ? "true" : "false");
  }

  function openBrowse(view) {
    if (view !== "chars" && view !== "phrases") return;
    state.view = view;
    el.layout.hidden = true;
    el.results.classList.remove("is-open");
    el.colorList.hidden = false;
    setBrowseButtons();
    const heading = $("color-list-heading");
    const filter = $("color-list-filter");
    if (view === "chars") {
      if (heading) heading.textContent = "全部彩色漢字";
      if (filter) filter.placeholder = "輸入漢字或編碼";
      el.colorListGrid.hidden = false;
      el.colorPhraseList.hidden = true;
      if (!state.listBuilt.chars) buildCharList();
      else if (state.listMeta.chars) el.colorListMeta.textContent = state.listMeta.chars;
    } else {
      if (heading) heading.textContent = "全部彩色詞組";
      if (filter) filter.placeholder = "輸入詞組或編碼";
      el.colorListGrid.hidden = true;
      el.colorPhraseList.hidden = false;
      if (!state.listBuilt.phrases) buildPhraseList();
      else if (state.listMeta.phrases) el.colorListMeta.textContent = state.listMeta.phrases;
    }
    if (filter) {
      filter.value = "";
    }
    applyBrowseFilter();
    window.scrollTo(0, 0);
  }

  function closeBrowse() {
    state.view = "practice";
    el.colorList.hidden = true;
    el.layout.hidden = false;
    setBrowseButtons();
    if (!current() && state.items.length) {
      el.stage.style.display = "none";
      el.results.classList.add("is-open");
    } else if (el.stage) {
      el.stage.style.display = "";
      const item = current();
      if (item) showPromptGlyph(item[1]);
    }
  }

  function buildCharList() {
    const grid = el.colorListGrid;
    grid.innerHTML = "";
    const api = window.CKCColorHanzi;
    const chars = stillChars();
    const practice = new Set(Array.from(window.CKC_ORIGINAL_PRACTICE_CHARS || ""));
    const missing = [...practice].filter((ch) => !((window.CKC_ORIGINAL_COLOR_HANZI || {})[ch])).length;
    el.colorListMeta.textContent =
      `共 ${chars.length} 個原圖。題庫「原練習軟件」${practice.size} 字之中，有 ${missing} 字沒有原圖（例如「臨」），不會出現在此列表。`;
    state.listMeta.chars = el.colorListMeta.textContent;
    const BATCH = 48;
    let i = 0;
    function chunk() {
      const end = Math.min(i + BATCH, chars.length);
      const frag = document.createDocumentFragment();
      for (; i < end; i++) {
        const ch = chars[i];
        const card = document.createElement("article");
        card.className = "color-card";
        card.dataset.ch = ch;
        const code = api && api.fullCodeForChar ? api.fullCodeForChar(ch) : fullCodeForText(ch);
        card.dataset.code = code;
        const glyph = document.createElement("div");
        glyph.className = "color-card-glyph";
        appendStillOrKai(glyph, ch);
        const name = document.createElement("div");
        name.className = "color-card-char";
        name.textContent = ch;
        const codeEl = document.createElement("div");
        codeEl.className = "color-card-code";
        codeEl.textContent = code || "—";
        card.append(glyph, name, codeEl);
        frag.appendChild(card);
      }
      grid.appendChild(frag);
      if (i < chars.length) {
        window.requestAnimationFrame(chunk);
      } else {
        state.listBuilt.chars = true;
        applyBrowseFilter();
      }
    }
    window.requestAnimationFrame(chunk);
  }

  function buildPhraseList() {
    const list = el.colorPhraseList;
    list.innerHTML = "";
    const phrases = phraseTexts();
    const pending = Number(window.CKC_ORIGINAL_PRACTICE_PHRASES_PENDING || 0);
    const pack = window.CKC_ORIGINAL_COLOR_PHRASES || {};
    let complete = 0;
    phrases.forEach((text) => {
      if (pack[text]) complete += 1;
    });
    const pendingNote = pending
      ? `另有 ${pending} 條詞組的原文尚待核對，暫不列出。`
      : "";
    el.colorListMeta.textContent =
      `共 ${phrases.length} 個詞組，其中 ${complete} 個有原練習軟件詞組原圖。${pendingNote}`;
    state.listMeta.phrases = el.colorListMeta.textContent;
    const BATCH = 24;
    let i = 0;
    function chunk() {
      const end = Math.min(i + BATCH, phrases.length);
      const frag = document.createDocumentFragment();
      for (; i < end; i++) {
        const text = phrases[i];
        const card = document.createElement("article");
        card.className = "color-phrase-card";
        card.dataset.ch = text;
        const code = fullCodeForText(text);
        card.dataset.code = code;
        const row = document.createElement("div");
        row.className = "color-phrase-row";
        appendPhraseStill(row, text);
        const meta = document.createElement("div");
        meta.className = "color-phrase-meta";
        const name = document.createElement("div");
        name.className = "color-phrase-text";
        name.textContent = text;
        const codeEl = document.createElement("div");
        codeEl.className = "color-phrase-code";
        codeEl.textContent = code || "—";
        meta.append(name, codeEl);
        card.append(row, meta);
        frag.appendChild(card);
      }
      list.appendChild(frag);
      if (i < phrases.length) {
        window.requestAnimationFrame(chunk);
      } else {
        state.listBuilt.phrases = true;
        applyBrowseFilter();
      }
    }
    window.requestAnimationFrame(chunk);
  }

  function applyBrowseFilter() {
    if (state.view !== "chars" && state.view !== "phrases") return;
    const filter = $("color-list-filter");
    const q = (filter && filter.value ? filter.value : "").trim();
    const container = state.view === "chars" ? el.colorListGrid : el.colorPhraseList;
    if (!container) return;
    let shown = 0;
    const cards = container.children;
    for (const card of cards) {
      let ok = true;
      if (q) {
        if (/^\d+$/.test(q)) ok = (card.dataset.code || "").includes(q);
        else ok = (card.dataset.ch || "").includes(q);
      }
      card.hidden = !ok;
      if (ok) shown += 1;
    }
    const empty = $("color-list-empty");
    if (!empty) return;
    const built = state.view === "chars" ? state.listBuilt.chars : state.listBuilt.phrases;
    if (!q || shown || !built) {
      empty.hidden = true;
      empty.textContent = "";
      return;
    }
    empty.hidden = false;
    const practice = new Set(Array.from(window.CKC_ORIGINAL_PRACTICE_CHARS || ""));
    const pack = window.CKC_ORIGINAL_COLOR_HANZI || {};
    if (state.view === "chars" && q.length === 1 && practice.has(q) && !pack[q]) {
      empty.textContent = `「${q}」在題庫中，但沒有原練習軟件的彩色原圖，故不在此列。`;
    } else {
      empty.textContent = "沒有符合的項目。";
    }
  }

  function init() {
    el.prompt = $("prompt");
    el.promptWrap = document.querySelector(".prompt-wrap");
    el.promptMeta = $("prompt-meta");
    el.typed = $("typed");
    el.feedback = $("feedback");
    el.keypad = $("keypad");
    el.choices = $("choices");
    el.stage = $("stage");
    el.results = $("results");
    el.layout = document.querySelector(".layout");
    el.colorList = $("color-list");
    el.colorListGrid = $("color-list-grid");
    el.colorPhraseList = $("color-phrase-list");
    el.colorListMeta = $("color-list-meta");

    indexLexicon();
    buildKeypad();
    buildLegend();

    const setSel = $("set-select");
    SETS.forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = s.label;
      setSel.appendChild(opt);
    });
    const LENGTH_KEY = "ckcsys-practice-phrase-lengths";
    const ALL_LENGTHS = ["2", "3", "4", "5", "6+"];
    const lengthBox = $("phrase-lengths");

    function syncPhraseLengthChecks() {
      if (!lengthBox) return;
      lengthBox.querySelectorAll('input[type="checkbox"]').forEach((box) => {
        box.checked = state.phraseLengths.has(box.value);
      });
    }

    function showPhraseLengthFilters() {
      if (!lengthBox) return;
      lengthBox.hidden = state.setId !== "original-phrases";
    }

    try {
      const savedLen = localStorage.getItem(LENGTH_KEY);
      if (savedLen) {
        const parts = savedLen.split(",").map((s) => s.trim()).filter((s) => ALL_LENGTHS.includes(s));
        if (parts.length) state.phraseLengths = new Set(parts);
      }
    } catch (e) {}
    syncPhraseLengthChecks();
    showPhraseLengthFilters();
    if (lengthBox) {
      lengthBox.addEventListener("change", (ev) => {
        const box = ev.target;
        if (!box || box.type !== "checkbox") return;
        const next = new Set();
        lengthBox.querySelectorAll('input[type="checkbox"]').forEach((el) => {
          if (el.checked) next.add(el.value);
        });
        if (!next.size) {
          box.checked = true;
          next.add(box.value);
        }
        state.phraseLengths = next;
        try { localStorage.setItem(LENGTH_KEY, ALL_LENGTHS.filter((k) => next.has(k)).join(",")); } catch (e) {}
        if (state.setId === "original-phrases") startSession();
      });
    }

    setSel.value = state.setId;
    setSel.addEventListener("change", () => {
      state.setId = setSel.value;
      showPhraseLengthFilters();
      startSession();
    });

    $("session-select").addEventListener("change", (ev) => {
      state.sessionLen = parseInt(ev.target.value, 10);
    });

    document.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mode = btn.dataset.mode;
        if (state.mode === "user") state.setId = "user";
        syncModeButtons();
        startSession();
      });
    });
    $("btn-start").addEventListener("click", startSession);

    const STROKE_KEY = "ckcsys-practice-keypad-strokes";
    function applyKeypadStrokes() {
      el.keypad.classList.toggle("strokes-off", !state.showKeypadStrokes);
      const btn = $("btn-strokes");
      if (btn) btn.setAttribute("aria-pressed", state.showKeypadStrokes ? "true" : "false");
    }
    try {
      const saved = localStorage.getItem(STROKE_KEY);
      if (saved === "0") state.showKeypadStrokes = false;
      if (saved === "1") state.showKeypadStrokes = true;
    } catch (e) {}
    applyKeypadStrokes();
    $("btn-strokes").addEventListener("click", () => {
      state.showKeypadStrokes = !state.showKeypadStrokes;
      try { localStorage.setItem(STROKE_KEY, state.showKeypadStrokes ? "1" : "0"); } catch (e) {}
      applyKeypadStrokes();
    });

    const COLOR_KEY = "ckcsys-practice-color-strokes";
    function applyColorButton() {
      const btn = $("btn-color-hanzi");
      if (btn) btn.setAttribute("aria-pressed", state.showColorStrokes ? "true" : "false");
    }
    try {
      const savedColor = localStorage.getItem(COLOR_KEY);
      if (savedColor === "1") state.showColorStrokes = true;
      if (savedColor === "0") state.showColorStrokes = false;
    } catch (e) {}
    applyColorButton();
    function keepUpcomingColorStills() {
      if (!state.showColorStrokes || state.setId !== "original") return;
      if (!state.items.length) return;
      const cur = state.items[state.index];
      const head = state.items.slice(0, state.index);
      const rest = state.items.slice(state.index + 1).filter((row) => hasOfficialCharStill(row[1]));
      // Stay on a no-SWF glyph if that is the current item; do not turn the toggle off.
      const tail = cur ? [cur, ...rest] : rest;
      state.items = head.concat(tail);
    }

    $("btn-color-hanzi").addEventListener("click", () => {
      state.showColorStrokes = !state.showColorStrokes;
      try { localStorage.setItem(COLOR_KEY, state.showColorStrokes ? "1" : "0"); } catch (e) {}
      applyColorButton();
      if (state.showColorStrokes) keepUpcomingColorStills();
      const item = current();
      if (item) showPromptGlyph(item[1]);
    });

    $("btn-reveal").addEventListener("click", reveal);
    $("btn-skip").addEventListener("click", skip);
    $("btn-again").addEventListener("click", startSession);
    $("help-toggle").addEventListener("click", () => {
      const panel = $("help");
      panel.hidden = !panel.hidden;
    });
    $("lookup-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const q = $("lookup-input").value;
      const res = lookup(q);
      const out = $("lookup-result");
      if (/^\d+$/.test(q.trim())) {
        out.textContent = res.texts.length ? `${q} → ${res.texts.join("、")}` : "字庫沒有這個碼。";
      } else if (q.trim()) {
        out.textContent = res.codes.length ? `${q} → ${res.codes.join("、")}` : "字庫沒有這個字或詞。";
      } else {
        out.textContent = "";
      }
    });

    const openChars = () => openBrowse("chars");
    const openPhrases = () => openBrowse("phrases");
    $("btn-color-list").addEventListener("click", () => {
      if (state.view === "chars") closeBrowse();
      else openBrowse("chars");
    });
    $("btn-color-phrases").addEventListener("click", () => {
      if (state.view === "phrases") closeBrowse();
      else openBrowse("phrases");
    });
    $("btn-color-list-back").addEventListener("click", closeBrowse);
    $("color-list-filter").addEventListener("input", applyBrowseFilter);

    document.addEventListener("keydown", onKey);
    syncModeButtons();
    startSession();

    window.CKCPractice = {
      lookup,
      isCorrectCode,
      acceptedCodes,
      indexLexicon,
      startSession,
      get state() {
        return state;
      },
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
