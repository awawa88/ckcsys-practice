(function () {
  "use strict";

  // Official 縱橫碼「彩色漢字」palette (corner / first-taken position,
  // not 筆形 type 0–9, and not 倉頡 letter colours). Sampled from the
  // public teaching images at https://www.ckcsys.com/teach/ (e.g. Zi_G.gif,
  // Ci-2zi.gif). Those images are not shipped in this repository.
  const COLORS = {
    0: "#FC0204", // 左上
    1: "#04FE04", // 右上
    2: "#0402FC", // 左下
    3: "#FC8244", // 右下
  };
  const GRAY = "#808080";

  const cache = new Map();

  function pack() {
    return window.CKC_HANZI_PACK || {};
  }

  function codesFor(ch) {
    const api = window.CKCPractice;
    if (!api || !api.state || !api.state.codesForText) return [];
    return api.state.codesForText.get(ch) || [];
  }

  // Official exam datat 全碼, used when it has the same length as the
  // longest Ckcsys 全碼. Lexicographic min of equal-length codes was
  // showing 龔 as 308; official Ckcsys exam and Andrew both use 318.
  const OFFICIAL_FULL_SAME_LEN = {
    "以": "287", "冑": "520", "咎": "086", "四": "6", "榷": "4491",
    "甬": "1020", "確": "1401", "糾": "229", "繡": "2592", "聾": "314",
    "背": "1020", "裳": "973", "製": "0273", "龔": "318", "\u9157": "1267"
  };

  function fullCodeForChar(ch) {
    const numeric = codesFor(ch).filter((c) => /^\d+$/.test(String(c)));
    const official = OFFICIAL_FULL_SAME_LEN[ch];
    if (official && numeric.indexOf(official) !== -1) return official;
    numeric.sort((a, b) => b.length - a.length || String(a).localeCompare(String(b)));
    return numeric[0] || "";
  }

  async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }

  async function loadChar(ch) {
    if (cache.has(ch)) return cache.get(ch);
    const local = pack()[ch];
    if (local && local.strokes && local.medians) {
      cache.set(ch, local);
      return local;
    }
    const enc = encodeURIComponent(ch);
    const urls = [
      "https://cdn.jsdelivr.net/npm/hanzi-writer-data-acjk/animCJK/ZhHant/" + enc + ".json",
      "https://cdn.jsdelivr.net/npm/hanzi-writer-data/" + enc + ".json",
    ];
    for (let i = 0; i < urls.length; i++) {
      try {
        const data = await fetchJson(urls[i]);
        if (data && data.strokes && data.medians) {
          cache.set(ch, data);
          return data;
        }
      } catch (_) {}
    }
    cache.set(ch, null);
    return null;
  }

  // ---------- geometry ----------

  function dist(a, b) {
    const dx = a[0] - b[0];
    const dy = a[1] - b[1];
    return Math.hypot(dx, dy);
  }

  function bbox(pts) {
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0];
      const y = pts[i][1];
      if (x < minx) minx = x;
      if (y < miny) miny = y;
      if (x > maxx) maxx = x;
      if (y > maxy) maxy = y;
    }
    return [minx, miny, maxx, maxy];
  }

  function pathLen(pts) {
    let s = 0;
    for (let i = 1; i < pts.length; i++) s += dist(pts[i], pts[i - 1]);
    return s;
  }

  function centroid(pts) {
    let x = 0, y = 0;
    for (let i = 0; i < pts.length; i++) {
      x += pts[i][0];
      y += pts[i][1];
    }
    return [x / pts.length, y / pts.length];
  }

  function pointSegDist(p, a, b) {
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const l2 = abx * abx + aby * aby;
    if (l2 < 1e-9) return dist(p, a);
    let t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / l2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    return Math.hypot(p[0] - (a[0] + t * abx), p[1] - (a[1] + t * aby));
  }

  function pointPolyDist(p, pts) {
    let best = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = pointSegDist(p, pts[i], pts[i + 1]);
      if (d < best) best = d;
    }
    return best;
  }

  function segIntersect(p1, p2, p3, p4, endpointFrac) {
    const frac = endpointFrac == null ? 0.08 : endpointFrac;
    const x1 = p1[0], y1 = p1[1], x2 = p2[0], y2 = p2[1];
    const x3 = p3[0], y3 = p3[1], x4 = p4[0], y4 = p4[1];
    const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(den) < 1e-9) return null;
    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
    const u = ((x1 - x3) * (y1 - y2) - (y1 - y3) * (x1 - x2)) / den;
    if (t > 0 && t < 1 && u > 0 && u < 1) {
      if (t < frac || t > 1 - frac || u < frac || u > 1 - frac) return null;
      return true;
    }
    return null;
  }

  function mediansCross(m1, m2) {
    for (let i = 0; i < m1.length - 1; i++) {
      for (let j = 0; j < m2.length - 1; j++) {
        if (segIntersect(m1[i], m1[i + 1], m2[j], m2[j + 1])) return true;
      }
    }
    return false;
  }

  function connected(m1, m2, tol) {
    if (pointPolyDist(m1[0], m2) <= tol) return true;
    if (pointPolyDist(m1[m1.length - 1], m2) <= tol) return true;
    if (pointPolyDist(m2[0], m1) <= tol) return true;
    if (pointPolyDist(m2[m2.length - 1], m1) <= tol) return true;
    return false;
  }

  function headings(pts, minStep) {
    const stepMin = minStep == null ? 8 : minStep;
    let last = pts[0];
    const dirs = [];
    const idxs = [];
    for (let i = 1; i < pts.length; i++) {
      const step = dist(pts[i], last);
      if (step < stepMin && i !== pts.length - 1) continue;
      dirs.push(Math.atan2(pts[i][1] - last[1], pts[i][0] - last[0]));
      idxs.push(i);
      last = pts[i];
    }
    return { dirs: dirs, idxs: idxs };
  }

  function bendsOf(pts, minTurn) {
    const turnMin = minTurn == null ? 50 : minTurn;
    const h = headings(pts);
    const bends = [];
    for (let k = 1; k < h.dirs.length; k++) {
      // Positive modulo: JS % is signed, unlike Python's.
      let wrap = (h.dirs[k] - h.dirs[k - 1] + Math.PI) % (2 * Math.PI);
      if (wrap < 0) wrap += 2 * Math.PI;
      const turn = Math.abs(wrap - Math.PI);
      if ((turn * 180) / Math.PI >= turnMin) bends.push(h.idxs[k]);
    }
    return { bends: bends, dirs: h.dirs };
  }

  function deg(a) {
    return (a * 180) / Math.PI;
  }

  function hasType(f, t) {
    return f.types.indexOf(t) !== -1;
  }

  function featOf(median, cbb) {
    const bb = bbox(median);
    const minx = bb[0], miny = bb[1], maxx = bb[2], maxy = bb[3];
    const c = centroid(median);
    const w = Math.max(maxx - minx, 1);
    const h = Math.max(maxy - miny, 1);
    const length = pathLen(median);
    const dx = median[median.length - 1][0] - median[0][0];
    const dy = median[median.length - 1][1] - median[0][1];
    const ang = deg(Math.atan2(dy, dx));
    const bd = bendsOf(median);
    const cminx = cbb[0], cminy = cbb[1], cmaxx = cbb[2], cmaxy = cbb[3];
    const cw = Math.max(cmaxx - cminx, 1);
    const ch = Math.max(cmaxy - cminy, 1);
    const nx = (c[0] - cminx) / cw;
    const ny = (c[1] - cminy) / ch;
    const sw = w / cw;
    const sh = h / ch;
    const sl = length / Math.hypot(cw, ch);
    const firstAng = bd.dirs.length ? deg(bd.dirs[0]) : ang;
    const lastAng = bd.dirs.length ? deg(bd.dirs[bd.dirs.length - 1]) : ang;
    const hasBend = bd.bends.length >= 1;
    const short =
      sl < 0.18 && length < 0.28 * Math.max(cw, ch) && Math.max(w, h) < 0.35 * Math.max(cw, ch);
    const startHoriz = Math.abs(firstAng) < 32 || Math.abs(Math.abs(firstAng) - 180) < 32;
    const startVert = Math.abs(firstAng) >= 58 && Math.abs(firstAng) <= 122;
    const hookLeft = hasBend && ((lastAng >= 90 && lastAng <= 180) || (lastAng >= -180 && lastAng <= -90));
    const hookUp = hasBend && lastAng >= 45 && lastAng <= 135;

    const types = [];
    function add(t) {
      if (types.indexOf(t) === -1) types.push(t);
    }
    function drop(t) {
      const i = types.indexOf(t);
      if (i !== -1) types.splice(i, 1);
    }

    // 橫: must start (or stay) horizontal. A 捺 that flattens is not 橫.
    if (startHoriz && w >= h * 1.15) add(1);
    else if (!hasBend && w >= h * 1.7 && (Math.abs(ang) < 22 || Math.abs(Math.abs(ang) - 180) < 22)) add(1);

    // 豎 (not a short 點)
    if (h >= w * 1.55 && Math.abs(ang) >= 55 && Math.abs(ang) <= 125) {
      if (!(short && h < 0.28 * ch && w < 0.18 * cw && Math.abs(ang) < 70)) add(2);
    }
    if (startVert && h > w * 1.2 && !short) add(2);

    // 撇
    if (dx < 0 && dy < 0 && h >= 20 && !(w >= h * 2.2 && Math.abs(ang) < 28)) add(0);

    // 點 / 捺
    if (short) {
      add(3);
      drop(2);
      if (Math.abs(ang) >= 70 && Math.abs(ang) <= 110 && h > w * 1.4) add(2);
    }
    if (dx > 0 && dy < 0 && ang < -18 && ang > -85) {
      if (short || (!hookUp && sl < 0.55 && !startHoriz)) add(3);
    }

    // 横折 / 角
    if (hasBend && startHoriz && lastAng < -30) add(7);
    // 斜钩 / 右钩
    if (hookUp && dx > 0 && dy < 0 && sl > 0.25) {
      add(7);
      drop(3);
      drop(2);
    }
    // 左钩 (竖钩 / 横钩)
    if (hookLeft) {
      add(0);
      if (startHoriz) {
        add(7);
        add(1);
      }
    }

    if (!types.length) {
      if (Math.abs(ang) < 30 || Math.abs(Math.abs(ang) - 180) < 30) add(1);
      else if (Math.abs(ang) >= 60 && Math.abs(ang) <= 120) add(2);
      else if (ang < 0 && dx < 0) add(0);
      else add(3);
    }

    return {
      minx: minx, miny: miny, maxx: maxx, maxy: maxy,
      cx: c[0], cy: c[1], w: w, h: h, dx: dx, dy: dy,
      len: length, ang: ang, types: types,
      nx: nx, ny: ny, sw: sw, sh: sh, sl: sl,
      short: short, start: median[0], end: median[median.length - 1],
      startHoriz: startHoriz, hookLeft: hookLeft, hookUp: hookUp,
    };
  }

  function charBBox(medians) {
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (let i = 0; i < medians.length; i++) {
      const b = bbox(medians[i]);
      if (b[0] < minx) minx = b[0];
      if (b[1] < miny) miny = b[1];
      if (b[2] > maxx) maxx = b[2];
      if (b[3] > maxy) maxy = b[3];
    }
    return [minx, miny, maxx, maxy];
  }

  function groupBBox(idxs, fs) {
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    idxs.forEach(function (i) {
      const f = fs[i];
      if (f.minx < minx) minx = f.minx;
      if (f.miny < miny) miny = f.miny;
      if (f.maxx > maxx) maxx = f.maxx;
      if (f.maxy > maxy) maxy = f.maxy;
    });
    return [minx, miny, maxx, maxy];
  }

  function cornersOf(idxs, fs, cbb) {
    const bb = groupBBox(idxs, fs);
    const minx = bb[0], miny = bb[1], maxx = bb[2], maxy = bb[3];
    const cminx = cbb[0], cminy = cbb[1], cmaxx = cbb[2], cmaxy = cbb[3];
    const cw = Math.max(cmaxx - cminx, 1);
    const ch = Math.max(cmaxy - cminy, 1);
    const width = (maxx - minx) / cw;
    const height = (maxy - miny) / ch;
    const cx = ((minx + maxx) / 2 - cminx) / cw;
    const cy = ((miny + maxy) / 2 - cminy) / ch;
    const midX = (cminx + cmaxx) / 2;
    const midY = (cminy + cmaxy) / 2;
    const occ = {};

    function overlapFrac(q) {
      const qx0 = q === 0 || q === 2 ? cminx : midX;
      const qx1 = q === 0 || q === 2 ? midX : cmaxx;
      const qy0 = q === 0 || q === 1 ? midY : cminy;
      const qy1 = q === 0 || q === 1 ? cmaxy : midY;
      const ix0 = Math.max(minx, qx0);
      const ix1 = Math.min(maxx, qx1);
      const iy0 = Math.max(miny, qy0);
      const iy1 = Math.min(maxy, qy1);
      if (ix1 <= ix0 || iy1 <= iy0) return 0;
      const inter = (ix1 - ix0) * (iy1 - iy0);
      const area = Math.max((maxx - minx) * (maxy - miny), 1);
      return inter / area;
    }

    for (let q = 0; q < 4; q++) {
      const fr = overlapFrac(q);
      const inCent =
        ((cx < 0.5 && (q === 0 || q === 2)) || (cx >= 0.5 && (q === 1 || q === 3))) &&
        ((cy >= 0.5 && (q === 0 || q === 1)) || (cy < 0.5 && (q === 2 || q === 3)));
      if (fr >= 0.22 || (inCent && fr >= 0.1)) occ[q] = true;
    }

    if (width >= 0.52) {
      if (cy >= 0.58 || (cmaxy - maxy) / ch < 0.18) {
        occ[0] = true;
        occ[1] = true;
      }
      if (cy <= 0.42 || (miny - cminy) / ch < 0.18) {
        occ[2] = true;
        occ[3] = true;
      }
    }

    if (height >= 0.58) {
      if (cx <= 0.38 || (minx - cminx) / cw < 0.16) {
        occ[0] = true;
        occ[2] = true;
      }
      if (cx >= 0.62 || (cmaxx - maxx) / cw < 0.16) {
        occ[1] = true;
        occ[3] = true;
      }
    }

    if (idxs.length >= 2 && width >= 0.72 && height >= 0.72) {
      occ[0] = occ[1] = occ[2] = occ[3] = true;
    }

    // Centre 竖: a single mid-column 竖 takes no corner (川 middle).
    if (idxs.length === 1) {
      const f = fs[idxs[0]];
      if (hasType(f, 2) && f.nx >= 0.32 && f.nx <= 0.68 && f.sw < 0.28) {
        return [];
      }
    }

    const out = [];
    for (let q = 0; q < 4; q++) if (occ[q]) out.push(q);
    if (!out.length) {
      if (cy >= 0.5 && cx < 0.5) out.push(0);
      else if (cy >= 0.5) out.push(1);
      else if (cx < 0.5) out.push(2);
      else out.push(3);
    }
    return out;
  }

  function strokeKey(strokes) {
    return Array.from(strokes).sort(function (a, b) { return a - b; }).join(",");
  }

  function addGroup(list, typ, strokes) {
    list.push({ typ: typ, strokes: strokes, corners: [] });
  }

  function primarilyShu(f) {
    return (hasType(f, 2) || f.h > f.w * 1.3) && !f.startHoriz && f.h >= f.w;
  }

  function generateGroups(medians, fs, cbb) {
    const n = medians.length;
    const cminx = cbb[0], cminy = cbb[1], cmaxx = cbb[2], cmaxy = cbb[3];
    const cw = Math.max(cmaxx - cminx, 1);
    const ch = Math.max(cmaxy - cminy, 1);
    const joinTol = 0.09 * Math.max(cw, ch);
    const groups = [];
    const cross = [];
    for (let i = 0; i < n; i++) {
      cross[i] = [];
      for (let j = 0; j < n; j++) cross[i][j] = false;
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (mediansCross(medians[i], medians[j])) {
          cross[i][j] = cross[j][i] = true;
        }
      }
    }

    const isHeng = [];
    const isShu = [];
    for (let i = 0; i < n; i++) {
      const f = fs[i];
      isHeng[i] = hasType(f, 1) || (f.sw >= 0.25 && f.w >= f.h * 1.1);
      isShu[i] = hasType(f, 2) || (f.sh >= 0.3 && f.h >= f.w * 1.3 && !f.short);
    }

    const forks = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (cross[i][j]) {
          const g = { typ: 4, strokes: [i, j], corners: [] };
          groups.push(g);
          forks.push(g);
        }
      }
    }
    // merge adjacent 叉 at similar height (艹)
    for (let a = 0; a < forks.length; a++) {
      for (let b = a + 1; b < forks.length; b++) {
        const sa = forks[a].strokes;
        const sb = forks[b].strokes;
        const shared = sa.some(function (s) { return sb.indexOf(s) !== -1; });
        if (shared) continue;
        const ba = groupBBox(sa, fs);
        const bb = groupBBox(sb, fs);
        const cya = (ba[1] + ba[3]) / 2;
        const cyb = (bb[1] + bb[3]) / 2;
        if (Math.abs(cya - cyb) >= 0.22 * ch) continue;
        let hgap = 0;
        if (ba[2] < bb[0]) hgap = bb[0] - ba[2];
        else if (bb[2] < ba[0]) hgap = ba[0] - bb[2];
        if (hgap < 0.25 * cw) addGroup(groups, 4, sa.concat(sb));
      }
    }

    // 插: a 竖 piercing at least two 横, plus a surrounding 方 if present
    for (let v = 0; v < n; v++) {
      if (!(isShu[v] || fs[v].sh >= 0.45)) continue;
      const pierced = [];
      for (let h = 0; h < n; h++) {
        if (h !== v && (isHeng[h] || fs[h].sw >= 0.28) && cross[v][h]) pierced.push(h);
      }
      if (pierced.length >= 2) {
        const box = pierced.concat([v]);
        for (let k = 0; k < n; k++) {
          if (box.indexOf(k) !== -1) continue;
          if (isShu[k] && pierced.some(function (h) { return connected(medians[k], medians[h], joinTol); })) {
            box.push(k);
          }
        }
        addGroup(groups, 5, box);
      }
    }

    // 方
    for (let i = 0; i < n; i++) {
      if (!primarilyShu(fs[i]) || fs[i].nx > 0.62) continue;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        if (!isHeng[j] && fs[j].w < fs[j].h) continue;
        for (let k = 0; k < n; k++) {
          if (k === i || k === j) continue;
          if (!(connected(medians[i], medians[k], joinTol) &&
              (connected(medians[j], medians[k], joinTol) || connected(medians[i], medians[j], joinTol)))) {
            continue;
          }
          const strokes = [i, j, k];
          const bx = groupBBox(strokes, fs);
          if (bx[2] - bx[0] < 0.15 * cw || bx[3] - bx[1] < 0.15 * ch) continue;
          for (let t = 0; t < n; t++) {
            if (strokes.indexOf(t) !== -1) continue;
            const f = fs[t];
            if (f.cx > bx[0] + 8 && f.cx < bx[2] - 8 &&
                f.cy > bx[1] + 8 && f.cy < bx[3] - 8 && isHeng[t]) {
              strokes.push(t);
            }
          }
          addGroup(groups, 6, strokes);
        }
      }
    }

    // 八
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = fs[i], b = fs[j];
        let leftI, rightI;
        if (a.dx < 0 && b.dx > 0) {
          leftI = i;
          rightI = j;
        } else if (b.dx < 0 && a.dx > 0) {
          leftI = j;
          rightI = i;
        } else continue;
        const left = fs[leftI], right = fs[rightI];
        const dstarts = dist(left.start, right.start);
        const dOn = pointPolyDist(right.start, medians[leftI]);
        if (dstarts > 0.28 * Math.max(cw, ch) && dOn > 0.14 * Math.max(cw, ch)) continue;
        if (left.end[1] > left.start[1] + 20 && right.end[1] > right.start[1] + 20) continue;
        if (left.len < 0.12 * Math.max(cw, ch) && right.len < 0.12 * Math.max(cw, ch)) continue;
        if (dist(left.end, right.end) < Math.max(dist(left.start, right.start), 1) * 1.25) continue;
        if (right.dx < 0.15 * cw || left.dx > -0.1 * cw) continue;
        if (left.len < 0.18 * Math.max(cw, ch) || right.len < 0.16 * Math.max(cw, ch)) continue;
        addGroup(groups, 8, [leftI, rightI]);
      }
    }

    // 小: compact 竖 + two nearby 點/撇/捺
    for (let v = 0; v < n; v++) {
      if (!(isShu[v] || fs[v].sh >= 0.35)) continue;
      const lefts = [];
      const rights = [];
      for (let k = 0; k < n; k++) {
        if (k === v) continue;
        const f = fs[k];
        if (f.len > fs[v].len * 0.85 && f.h > fs[v].h * 0.8) continue;
        if (f.cy > fs[v].maxy + 10) continue;
        if (Math.abs(f.cx - fs[v].cx) > 0.42 * cw) continue;
        if (f.sw > 0.22 && f.w > f.h * 1.3) continue;
        const oy0 = Math.max(f.miny, fs[v].miny);
        const oy1 = Math.min(f.maxy, fs[v].maxy);
        if (oy1 - oy0 < 0.08 * fs[v].h && Math.abs(f.cy - fs[v].cy) > 0.45 * fs[v].h) continue;
        if (f.cx < fs[v].cx - 15) lefts.push(k);
        else if (f.cx > fs[v].cx + 15) rights.push(k);
      }
      if (!lefts.length || !rights.length) continue;
      function sideScore(k) {
        return Math.abs(fs[k].cx - fs[v].cx) * 1000 + Math.abs(fs[k].cy - fs[v].cy * 0.6 - fs[v].miny * 0.4);
      }
      const L = lefts.reduce(function (a, k) { return sideScore(k) < sideScore(a) ? k : a; });
      const R = rights.reduce(function (a, k) { return sideScore(k) < sideScore(a) ? k : a; });
      addGroup(groups, 9, [v, L, R]);
    }

    // 角: single bent stroke, or a clean 橫+豎 L
    for (let i = 0; i < n; i++) {
      if (hasType(fs[i], 7)) addGroup(groups, 7, [i]);
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (cross[i][j]) continue;
        if (!connected(medians[i], medians[j], joinTol * 0.8)) continue;
        function isPie(k) {
          const f = fs[k];
          return hasType(f, 0) && f.dx < 0 && f.dy < 0 && !hasType(f, 1);
        }
        if (isPie(i) || isPie(j)) continue;
        if ((isHeng[i] && isShu[j]) || (isHeng[j] && isShu[i])) addGroup(groups, 7, [i, j]);
      }
    }

    // primitive singles
    for (let i = 0; i < n; i++) {
      fs[i].types.forEach(function (t) {
        if (t === 0 || t === 1 || t === 2 || t === 3 || t === 7) addGroup(groups, t, [i]);
      });
    }

    const uniq = {};
    groups.forEach(function (g) {
      uniq[g.typ + ":" + strokeKey(g.strokes)] = g;
    });
    const out = [];
    Object.keys(uniq).forEach(function (k) {
      const g = uniq[k];
      g.corners = cornersOf(g.strokes, fs, cbb);
      g.strokeSet = {};
      g.strokes.forEach(function (s) { g.strokeSet[s] = true; });
      out.push(g);
    });
    return out;
  }

  function groupCenter(g, fs) {
    const b = groupBBox(g.strokes, fs);
    return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  }

  function setSubset(strokes, taken) {
    for (let i = 0; i < strokes.length; i++) {
      if (!taken[strokes[i]]) return false;
    }
    return true;
  }

  function setIntersects(strokes, otherSet) {
    for (let i = 0; i < strokes.length; i++) {
      if (otherSet[strokes[i]]) return true;
    }
    return false;
  }

  function betterFit(a, b) {
    // compare score tuples; true if a > b
    for (let i = 0; i < a.length; i++) {
      if (a[i] > b[i]) return true;
      if (a[i] < b[i]) return false;
    }
    return false;
  }

  function assignGroups(groups, code, nStrokes, fs, cbb) {
    code = String(code || "");
    if (!code) return null;
    if (code.length <= 1) {
      const all = [];
      for (let i = 0; i < nStrokes; i++) all.push(0);
      return all;
    }

    const digits = [];
    for (let i = 0; i < code.length; i++) digits.push(parseInt(code[i], 10));
    const occupied = [false, false, false, false];
    const taken = {};
    const strokeCorner = {};
    let remaining = groups.slice();
    let di = 0;

    function fit(g, corner) {
      const gc = groupCenter(g, fs);
      const cx = corner === 0 || corner === 2 ? cbb[0] : cbb[2];
      const cy = corner === 0 || corner === 1 ? cbb[3] : cbb[1];
      const d = Math.hypot(gc[0] - cx, gc[1] - cy);
      const diag = Math.hypot(cbb[2] - cbb[0], cbb[3] - cbb[1]) || 1;
      let size = 0;
      g.strokes.forEach(function (i) { size += fs[i].len; });
      const heightPref = corner === 0 || corner === 1 ? gc[1] : -gc[1];
      return [g.strokes.length, heightPref, size, -d / diag];
    }

    function canDuankai(typ, corner, current) {
      for (let i = 0; i < remaining.length; i++) {
        const g2 = remaining[i];
        if (g2 === current) continue;
        if (g2.typ !== typ || g2.corners.indexOf(corner) === -1) continue;
        if (setIntersects(g2.strokes, current.strokeSet)) return true;
      }
      return false;
    }

    function pickBest(cands, corner) {
      let best = cands[0];
      let bestS = fit(best, corner);
      for (let i = 1; i < cands.length; i++) {
        const s = fit(cands[i], corner);
        if (betterFit(s, bestS)) {
          best = cands[i];
          bestS = s;
        }
      }
      return best;
    }

    for (let corner = 0; corner < 4; corner++) {
      if (di >= digits.length) break;
      if (occupied[corner]) continue;
      const want = digits[di];
      const cands = remaining.filter(function (g) {
        return g.typ === want && g.corners.indexOf(corner) !== -1 && !setSubset(g.strokes, taken);
      });
      if (!cands.length) {
        // 斷開 of a long stroke already painted (的 横折钩 = 7 then 0)
        const already = groups.some(function (g) {
          return g.typ === want && g.corners.indexOf(corner) !== -1 && setSubset(g.strokes, taken);
        });
        if (already) {
          occupied[corner] = true;
          di += 1;
        }
        continue;
      }
      const best = pickBest(cands, corner);
      best.strokes.forEach(function (s) {
        if (strokeCorner[s] == null) strokeCorner[s] = corner;
        taken[s] = true;
      });
      occupied[corner] = true;
      const rest = digits.slice(di + 1);
      best.corners.forEach(function (c) {
        if (c === corner || occupied[c]) return;
        let laterOk = false;
        for (let r = 0; r < rest.length; r++) {
          if (canDuankai(rest[r], c, best)) {
            laterOk = true;
            break;
          }
        }
        if (!laterOk) occupied[c] = true;
      });
      di += 1;
      remaining = remaining.filter(function (g) { return g !== best; });
    }

    // relaxed pass for leftover digits
    if (di < digits.length) {
      for (let corner = 0; corner < 4; corner++) {
        if (di >= digits.length) break;
        if (occupied[corner]) continue;
        const want = digits[di];
        const cands = remaining.filter(function (g) {
          return g.typ === want && !setSubset(g.strokes, taken);
        });
        if (!cands.length) continue;
        const pref = cands.filter(function (g) { return g.corners.indexOf(corner) !== -1; });
        const pool = pref.length ? pref : cands;
        const best = pickBest(pool, corner);
        best.strokes.forEach(function (s) {
          if (strokeCorner[s] == null) strokeCorner[s] = corner;
          taken[s] = true;
        });
        occupied[corner] = true;
        di += 1;
        remaining = remaining.filter(function (g) { return g !== best; });
      }
    }

    const cols = [];
    for (let i = 0; i < nStrokes; i++) {
      cols.push(strokeCorner[i] == null ? null : strokeCorner[i]);
    }
    return cols;
  }

  function colorStrokes(data, code) {
    if (!data || !data.medians || !data.strokes) return null;
    const medians = data.medians;
    const cbb = charBBox(medians);
    const fs = medians.map(function (m) { return featOf(m, cbb); });
    const groups = generateGroups(medians, fs, cbb);
    const corners = assignGroups(groups, code, medians.length, fs, cbb);
    if (!corners) return null;
    return corners.map(function (c) { return c == null ? GRAY : COLORS[c]; });
  }

  function originalPack() {
    return window.CKC_ORIGINAL_COLOR_HANZI || {};
  }

  function originalEntry(ch) {
    const pack = originalPack();
    return pack[ch] || null;
  }

  function phrasePack() {
    return window.CKC_ORIGINAL_COLOR_PHRASES || {};
  }

  function originalPhraseEntry(text) {
    if (!text) return null;
    const pack = phrasePack();
    return pack[text] || null;
  }

  // Flash widgets are 2000×2200, but chrome sits in the unused margins.
  // Official black and group-translated color layers share one typographic
  // frame so 一, 口 and 川 stay in proportion.
  const ORIGINAL_VIEWBOX = "100 30 1720 1640";
  const INK = "#1c1915";

  function originalSvgElement(entry, opts) {
    if (!entry) return null;
    const colorOn = !opts || opts.color !== false;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "hanzi-glyph");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    if (colorOn) {
      const parts = entry.parts || [];
      if (!parts.length) return null;
      // Color layers were group-translated into the same space as the official
      // black glyph. Use that typographic frame and paint unused strokes in
      // black under the official va colors (not gray).
      svg.setAttribute("viewBox", entry.viewBox || entry.colorViewBox || ORIGINAL_VIEWBOX);
      if (entry.black) {
        const under = document.createElementNS("http://www.w3.org/2000/svg", "path");
        under.setAttribute("d", entry.black);
        under.setAttribute("fill", INK);
        under.setAttribute("fill-rule", "evenodd");
        svg.appendChild(under);
      }
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!part || !part.d) continue;
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", part.d);
        path.setAttribute("fill", part.color || INK);
        path.setAttribute("fill-rule", "evenodd");
        svg.appendChild(path);
      }
      return svg;
    }
    if (!entry.black) return null;
    svg.setAttribute("viewBox", entry.viewBox || ORIGINAL_VIEWBOX);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", entry.black);
    path.setAttribute("fill", INK);
    path.setAttribute("fill-rule", "evenodd");
    svg.appendChild(path);
    return svg;
  }

  function fallbackSpan(ch) {
    const s = document.createElement("span");
    s.className = "hanzi-fallback";
    s.textContent = ch;
    return s;
  }

  async function renderInto(el, text, opts) {
    const stillCurrent = (opts && opts.stillCurrent) || function () { return true; };
    const colorOn = !opts || opts.color !== false;
    const phrase = originalPhraseEntry(text);
    if (phrase) {
      if (!stillCurrent()) return false;
      const svg = originalSvgElement(phrase, { color: colorOn });
      if (svg) {
        svg.classList.add("hanzi-phrase");
        if (!stillCurrent()) return false;
        el.replaceChildren(svg);
        return true;
      }
    }
    const chars = Array.from(text || "");
    if (!chars.length) return false;
    const entries = chars.map(function (ch) {
      return { ch: ch, orig: originalEntry(ch) };
    });
    const hasFlash = entries.some(function (r) { return r.orig; });
    if (!hasFlash) return false;
    if (!stillCurrent()) return false;
    const row = document.createElement("span");
    row.className = "hanzi-row";
    entries.forEach(function (r) {
      if (r.orig) {
        const svg = originalSvgElement(r.orig, { color: colorOn });
        row.appendChild(svg || fallbackSpan(r.ch));
      } else {
        row.appendChild(fallbackSpan(r.ch));
      }
    });
    if (!stillCurrent()) return false;
    el.replaceChildren(row);
    return true;
  }

  window.CKCColorHanzi = {
    COLORS: COLORS,
    GRAY: GRAY,
    fullCodeForChar: fullCodeForChar,
    loadChar: loadChar,
    colorStrokes: colorStrokes,
    originalEntry: originalEntry,
    originalPhraseEntry: originalPhraseEntry,
    originalSvgElement: originalSvgElement,
    renderInto: renderInto,
  };
})();
