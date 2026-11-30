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

  const KEY_ORDER = ["7", "8", "9", "4", "5", "6", "1", "2", "3", "0"];
  const SHAPE_MAP = Object.fromEntries(SHAPES);

  const SETS = [
    { id: "user", label: "自訂詞" },
    { id: "common500", label: "常用 500 字" },
    { id: "common1500", label: "常用 1500 字" },
    { id: "common3000", label: "常用 3000 字" },
    { id: "chars", label: "全部單字" },
    { id: "len1", label: "1 碼單字" },
    { id: "len2", label: "2 碼單字" },
    { id: "len3", label: "3 碼單字" },
    { id: "len4", label: "4 碼及以上單字" },
    { id: "phrases", label: "詞組（常用切片）" },
  ];

  const state = {
    mode: "type", // type | choose | timed | user
    setId: "common500",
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

  function indexLexicon() {
    state.codesForText.clear();
    state.textsForCode.clear();
    const lex = lexicon();
    for (const row of lex.chars || []) addMapping(row[0], row[1]);
    for (const row of lex.phrases || []) addMapping(row[0], row[1]);
    for (const row of lex.user || []) addMapping(row[0], row[1]);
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

  function poolForSet(setId) {
    const lex = lexicon();
    const chars = lex.chars || [];
    const phrases = lex.phrases || [];
    const user = (lex.user || []).map((row) => [row[0], row[1], -1, "user"]);
    if (setId === "user") return user;
    if (setId === "phrases") {
      return phrases.map((row) => [row[0], row[1], 0, "phrase"]);
    }
    const ranked = chars.slice().sort((a, b) => (a[2] || 0) - (b[2] || 0));
    if (setId === "common500") return uniqueByText(ranked, 500);
    if (setId === "common1500") return uniqueByText(ranked, 1500);
    if (setId === "common3000") return uniqueByText(ranked, 3000);
    if (setId === "chars") return chars;
    if (setId === "len1") return chars.filter((r) => String(r[0]).length === 1);
    if (setId === "len2") return chars.filter((r) => String(r[0]).length === 2);
    if (setId === "len3") return chars.filter((r) => String(r[0]).length === 3);
    if (setId === "len4") return chars.filter((r) => String(r[0]).length >= 4);
    return uniqueByText(ranked, 500);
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

  function renderPrompt() {
    const item = current();
    el.results.classList.remove("is-open");
    el.stage.style.display = "";
    if (!item) {
      el.prompt.textContent = "完";
      el.promptMeta.textContent = "本次練習已結束";
      showResults();
      return;
    }
    const text = item[1];
    const isPhrase = [...text].length > 1;
    el.prompt.textContent = text;
    el.prompt.classList.toggle("is-phrase", isPhrase);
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
      setFeedback(`不正確。正確碼：${acceptedCodes(item).join("、")}`, "bad");
      mark(false);
      advanceSoon();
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
      el.prompt.textContent = "沒有題目";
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

  function buildKeypad() {
    el.keypad.innerHTML = "";
    KEY_ORDER.forEach((d) => {
      const btn = document.createElement("button");
      btn.className = "key";
      btn.type = "button";
      btn.dataset.digit = d;
      btn.innerHTML = `<span class="digit">${d}</span><span class="shape">${SHAPE_MAP[d] || ""}</span>`;
      btn.addEventListener("click", () => typeDigit(d));
      el.keypad.appendChild(btn);
    });
    const del = document.createElement("button");
    del.className = "key danger";
    del.type = "button";
    del.innerHTML = `<span class="digit">刪</span><span class="shape">Backspace</span>`;
    del.addEventListener("click", backspace);
    el.keypad.appendChild(del);
    const ok = document.createElement("button");
    ok.className = "key action wide";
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
    $("timed-length").hidden = state.mode !== "timed";
  }

  function onKey(ev) {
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

  function init() {
    el.prompt = $("prompt");
    el.promptMeta = $("prompt-meta");
    el.typed = $("typed");
    el.feedback = $("feedback");
    el.keypad = $("keypad");
    el.choices = $("choices");
    el.stage = $("stage");
    el.results = $("results");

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
    setSel.value = state.setId;
    setSel.addEventListener("change", () => {
      state.setId = setSel.value;
    });

    $("session-select").addEventListener("change", (ev) => {
      state.sessionLen = parseInt(ev.target.value, 10);
    });
    $("timed-length").addEventListener("change", (ev) => {
      state.timedSeconds = parseInt(ev.target.value, 10);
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
