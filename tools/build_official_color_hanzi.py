#!/usr/bin/env python3
"""Extract official Flash 彩色漢字 stills using PlaceObject matrices only.

Va clips keep official relative placement (signed SWF translates). There is
no official matrix that parks the va group on shape 7, so one rigid
translation of the entire va group is applied so the official black glyph
(shape 7, or 渲’s DefineText) can underlay unused strokes in black.
This is not per-stroke correlation / FFT / shape-matching.

Reads only /tmp/ckcexam (from the original practice installer).
Does not copy SWF/IDE/BMP into the web repo.
"""
from __future__ import annotations

import json
import math
import re
import statistics
import struct
import subprocess
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from yaswfp.swfparser import parsefile

EXAM = Path("/tmp/ckcexam")
DEFAULT_OUT = Path("/workspace/ckcsys-practice-web/assets/original-color-hanzi.js")
PROOF_DIR = Path("/tmp/ckc-swf-color/proof")

# Flash character stage is 2000×2200 twips. Chrome sits in the unused
# margins. One typographic frame keeps 一 / 口 / 川 in proportion.
BLACK_VIEWBOX = "100 30 1720 1640"
VB_X, VB_Y, VB_W, VB_H = 100, 30, 1720, 1640
FONT_EM = 1024.0


def fmt_num(v: float | int) -> str:
    if isinstance(v, float):
        if math.isfinite(v) and abs(v - round(v)) < 0.05:
            return str(int(round(v)))
        return f"{v:.2f}".rstrip("0").rstrip(".")
    return str(int(v))


def sign_extend(v, bits: int | None) -> int:
    if v is None or not bits:
        return 0 if v is None else int(v)
    signb = 1 << (bits - 1)
    mask = (1 << bits) - 1
    v = int(v) & mask
    if v & signb:
        v -= 1 << bits
    return v


class BitReader:
    def __init__(self, data: bytes, byte_offset: int = 0):
        self.data = data
        self.pos = byte_offset * 8

    def ub(self, n: int) -> int:
        if n == 0:
            return 0
        v = 0
        for _ in range(n):
            byte = self.data[self.pos // 8]
            bit = (byte >> (7 - (self.pos % 8))) & 1
            v = (v << 1) | bit
            self.pos += 1
        return v

    def sb(self, n: int) -> int:
        if n == 0:
            return 0
        v = self.ub(n)
        if v & (1 << (n - 1)):
            v -= 1 << n
        return v

    def fb(self, n: int) -> float:
        return self.sb(n) / 65536.0

    def align(self) -> None:
        if self.pos % 8:
            self.pos += 8 - (self.pos % 8)

    def byte_pos(self) -> int:
        self.align()
        return self.pos // 8


def parse_rect(br: BitReader) -> tuple[int, int, int, int]:
    n = br.ub(5)
    xmin, xmax, ymin, ymax = br.sb(n), br.sb(n), br.sb(n), br.sb(n)
    br.align()
    return xmin, xmax, ymin, ymax


def parse_matrix(br: BitReader) -> dict:
    has_scale = br.ub(1)
    sx = sy = 1.0
    if has_scale:
        n = br.ub(5)
        sx = br.fb(n)
        sy = br.fb(n)
    has_rot = br.ub(1)
    r0 = r1 = 0.0
    if has_rot:
        n = br.ub(5)
        r0 = br.fb(n)
        r1 = br.fb(n)
    ntr = br.ub(5)
    tx = br.sb(ntr) if ntr else 0
    ty = br.sb(ntr) if ntr else 0
    br.align()
    return dict(sx=sx, sy=sy, r0=r0, r1=r1, tx=float(tx), ty=float(ty), has_rot=bool(has_rot))


def iter_swf_tags(blob: bytes):
    assert blob[:3] in (b"FWS", b"CWS", b"ZWS")
    br = BitReader(blob, 8)
    parse_rect(br)
    pos = br.byte_pos() + 4  # FrameRate + FrameCount
    while pos + 2 <= len(blob):
        code_len = struct.unpack_from("<H", blob, pos)[0]
        pos += 2
        tag = code_len >> 6
        length = code_len & 0x3F
        if length == 0x3F:
            length = struct.unpack_from("<I", blob, pos)[0]
            pos += 4
        yield tag, blob[pos:pos + length]
        pos += length
        if tag == 0:
            break


def parse_shape_records(data: bytes, start: int):
    br = BitReader(data, start)
    nfill = br.ub(4)
    nline = br.ub(4)
    x = y = 0
    cmds: list[tuple] = []
    pts: list[tuple[float, float]] = []
    while True:
        typ = br.ub(1)
        if typ == 0:
            flags = br.ub(5)
            if flags == 0:
                break
            new_styles = flags & 0x10
            line_chg = flags & 0x08
            fill1 = flags & 0x04
            fill0 = flags & 0x02
            moveto = flags & 0x01
            if moveto:
                nb = br.ub(5)
                x = br.sb(nb)
                y = br.sb(nb)
                cmds.append(("M", x, y))
                pts.append((x, y))
            if fill0:
                br.ub(nfill)
            if fill1:
                br.ub(nfill)
            if line_chg:
                br.ub(nline)
            if new_styles:
                break
        else:
            straight = br.ub(1)
            if straight:
                nb = br.ub(4) + 2
                gen = br.ub(1)
                if gen:
                    dx, dy = br.sb(nb), br.sb(nb)
                else:
                    vert = br.ub(1)
                    if vert:
                        dx, dy = 0, br.sb(nb)
                    else:
                        dx, dy = br.sb(nb), 0
                x += dx
                y += dy
                cmds.append(("L", x, y))
                pts.append((x, y))
            else:
                nb = br.ub(4) + 2
                cdx, cdy = br.sb(nb), br.sb(nb)
                adx, ady = br.sb(nb), br.sb(nb)
                cx, cy = x + cdx, y + cdy
                x, y = cx + adx, cy + ady
                cmds.append(("Q", cx, cy, x, y))
                pts.append((cx, cy))
                pts.append((x, y))
    return cmds, pts


def cmds_to_path(cmds: list[tuple]) -> str:
    parts: list[str] = []
    for c in cmds:
        if c[0] in ("M", "L"):
            parts.append(f"{c[0]} {fmt_num(c[1])} {fmt_num(c[2])}")
        elif c[0] == "Q":
            parts.append(
                f"Q {fmt_num(c[1])} {fmt_num(c[2])} {fmt_num(c[3])} {fmt_num(c[4])}"
            )
    return " ".join(parts)



def parse_fill_styles(br: BitReader, rgba: bool) -> list[str | None]:
    br.align()
    data = br.data
    pos = br.byte_pos()
    count = data[pos]
    pos += 1
    if count == 0xFF:
        count = struct.unpack_from("<H", data, pos)[0]
        pos += 2
    br.pos = pos * 8
    fills: list[str | None] = []
    for _ in range(count):
        typ = br.ub(8)
        color = None
        if typ == 0x00:
            r, g, b = br.ub(8), br.ub(8), br.ub(8)
            if rgba:
                br.ub(8)
            color = f"#{r:02X}{g:02X}{b:02X}"
        elif typ in (0x10, 0x12, 0x13):
            parse_matrix(br)
            packed = br.ub(8)
            ngrad = packed & 0x0F
            for _g in range(ngrad):
                br.ub(8)
                br.ub(8); br.ub(8); br.ub(8)
                if rgba:
                    br.ub(8)
        elif typ in (0x40, 0x41, 0x42, 0x43):
            br.align()
            br.pos = (br.byte_pos() + 2) * 8
            parse_matrix(br)
        fills.append(color)
    br.align()
    return fills


def parse_line_styles(br: BitReader, rgba: bool) -> None:
    br.align()
    data = br.data
    pos = br.byte_pos()
    count = data[pos]
    pos += 1
    if count == 0xFF:
        count = struct.unpack_from("<H", data, pos)[0]
        pos += 2
    br.pos = pos * 8
    for _ in range(count):
        br.ub(16)
        br.ub(8); br.ub(8); br.ub(8)
        if rgba:
            br.ub(8)
    br.align()


def parse_define_shape_raw(payload: bytes, rgba: bool = False):
    """Parse a DefineShape/2/3 payload when yaswfp fails."""
    sid = struct.unpack_from("<H", payload, 0)[0]
    br = BitReader(payload, 2)
    parse_rect(br)
    fills = parse_fill_styles(br, rgba)
    parse_line_styles(br, rgba)
    cmds, pts = parse_shape_records(payload, br.byte_pos())
    d = cmds_to_path(cmds)
    fill = next((c for c in fills if c), None)
    return sid, d, pts, fill

def extract_text_glyph_black(path: Path) -> tuple[str, list[tuple[float, float]]] | None:
    """Official black 楷體 glyph from DefineFont + DefineText + PlaceObject."""
    blob = path.read_bytes()
    fonts: dict[int, list[tuple[str, list]]] = {}
    texts: list[dict] = []
    places: list[tuple[int, dict]] = []

    for tag, payload in iter_swf_tags(blob):
        if tag == 10 and len(payload) >= 4:
            font_id = struct.unpack_from("<H", payload, 0)[0]
            first_off = struct.unpack_from("<H", payload, 2)[0]
            n = first_off // 2
            if n <= 0:
                continue
            glyphs = []
            for i in range(n):
                off = struct.unpack_from("<H", payload, 2 + i * 2)[0]
                cmds, pts = parse_shape_records(payload, 2 + off)
                glyphs.append((cmds_to_path(cmds), pts))
            fonts[font_id] = glyphs
        elif tag == 11 and len(payload) >= 4:
            cid = struct.unpack_from("<H", payload, 0)[0]
            br = BitReader(payload, 2)
            parse_rect(br)
            tmat = parse_matrix(br)
            pos = br.byte_pos()
            glyph_bits = payload[pos]
            advance_bits = payload[pos + 1]
            pos += 2
            records = []
            while pos < len(payload):
                flags = payload[pos]
                if flags == 0:
                    break
                has_font = (flags >> 3) & 1
                has_color = (flags >> 2) & 1
                has_y = (flags >> 1) & 1
                has_x = flags & 1
                pos += 1
                rec: dict = {"xoff": 0, "yoff": 0, "height": FONT_EM, "font": None, "glyphs": []}
                if has_font:
                    rec["font"] = struct.unpack_from("<H", payload, pos)[0]
                    pos += 2
                if has_color:
                    pos += 3
                if has_x:
                    rec["xoff"] = struct.unpack_from("<h", payload, pos)[0]
                    pos += 2
                if has_y:
                    rec["yoff"] = struct.unpack_from("<h", payload, pos)[0]
                    pos += 2
                if has_font:
                    rec["height"] = struct.unpack_from("<H", payload, pos)[0]
                    pos += 2
                gcount = payload[pos]
                pos += 1
                br2 = BitReader(payload, pos)
                for _ in range(gcount):
                    rec["glyphs"].append((br2.ub(glyph_bits), br2.sb(advance_bits)))
                pos = br2.byte_pos()
                records.append(rec)
            texts.append({"cid": cid, "matrix": tmat, "records": records})
        elif tag == 26 and len(payload) >= 3:
            flags = payload[0]
            pos = 3
            has_char = (flags >> 1) & 1
            has_matrix = (flags >> 2) & 1
            cid = None
            mat = dict(sx=1, sy=1, r0=0, r1=0, tx=0, ty=0)
            if has_char:
                cid = struct.unpack_from("<H", payload, pos)[0]
                pos += 2
            if has_matrix:
                br = BitReader(payload, pos)
                mat = parse_matrix(br)
            if cid is not None:
                places.append((cid, mat))

    if not texts:
        return None
    layers_d: list[str] = []
    layers_pts: list[tuple[float, float]] = []
    for text in texts:
        pmat = dict(sx=1, sy=1, r0=0, r1=0, tx=0, ty=0)
        for cid, mat in places:
            if cid == text["cid"]:
                pmat = mat
                break
        tmat = text["matrix"]
        # Compose text matrix then place matrix (official, no invented snap).
        for rec in text["records"]:
            font_id = rec["font"]
            if font_id not in fonts:
                continue
            scale = rec["height"] / FONT_EM
            x_cursor = rec["xoff"]
            y_cursor = rec["yoff"]
            for idx, adv in rec["glyphs"]:
                if idx >= len(fonts[font_id]):
                    continue
                d, pts = fonts[font_id][idx]
                # glyph -> text record (EM scale + offsets) -> text matrix -> place matrix
                def apply(x, y):
                    x = x * scale + x_cursor
                    y = y * scale + y_cursor
                    x, y = xform(x, y, (tmat["sx"], tmat["r1"], tmat["r0"], tmat["sy"], tmat["tx"], tmat["ty"]))
                    x, y = xform(x, y, (pmat["sx"], pmat["r1"], pmat["r0"], pmat["sy"], pmat["tx"], pmat["ty"]))
                    return x, y

                td, tpts = transform_path_fn(d, apply)
                layers_d.append(td)
                layers_pts.extend(tpts)
                x_cursor += adv
    if not layers_d:
        return None
    # Combine subpaths into one official black path
    return " ".join(layers_d), layers_pts


def shape_to_path(shape) -> tuple[str, list[tuple[float, float]]]:
    recs = shape.Shapes.ShapeRecords
    parts: list[str] = []
    pts: list[tuple[float, float]] = []
    x = y = 0.0
    for r in recs:
        name = r.name
        if name == "EndShapeRecord":
            break
        if name == "StyleChangeRecord":
            if getattr(r, "StateMoveTo", 0):
                x, y = r.MoveDeltaX, r.MoveDeltaY
                parts.append(f"M {fmt_num(x)} {fmt_num(y)}")
                pts.append((x, y))
        elif name == "StraightEdgeRecord":
            if getattr(r, "GeneralLineFlag", 0):
                dx, dy = r.DeltaX, r.DeltaY
            elif getattr(r, "VertLineFlag", 0):
                dx, dy = 0, r.DeltaY
            else:
                dx, dy = getattr(r, "DeltaX", 0), 0
            x += dx
            y += dy
            parts.append(f"L {fmt_num(x)} {fmt_num(y)}")
            pts.append((x, y))
        elif name == "CurvedEdgeRecord":
            cx, cy = x + r.ControlDeltaX, y + r.ControlDeltaY
            x = cx + r.AnchorDeltaX
            y = cy + r.AnchorDeltaY
            parts.append(f"Q {fmt_num(cx)} {fmt_num(cy)} {fmt_num(x)} {fmt_num(y)}")
            pts.append((cx, cy))
            pts.append((x, y))
    return " ".join(parts), pts


def path_bounds(pts: list[tuple[float, float]]) -> tuple[float, float, float, float]:
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def fill_hex(shape) -> str | None:
    fills = shape.Shapes.FillStyles.FillStyles
    if not fills:
        return None
    c = fills[0].Color
    return f"#{int(c[0]):02X}{int(c[1]):02X}{int(c[2]):02X}"


def shape_id(tag) -> int | None:
    return getattr(tag, "ShapeId", None) or getattr(tag, "CharacterId", None) or getattr(tag, "CharacterID", None)


def matrix_params(m) -> tuple[float, float, float, float, float, float, dict]:
    """Return (sx, r1, r0, sy, tx, ty, meta). Translate/scale are official signed values."""
    sx = sy = 1.0
    r0 = r1 = 0.0
    nscale = getattr(m, "NScaleBits", None)
    if getattr(m, "HasScale", 0) and getattr(m, "ScaleX", None) is not None:
        sx = sign_extend(m.ScaleX, nscale) / 65536.0
        sy = sign_extend(m.ScaleY, nscale) / 65536.0
    if getattr(m, "HasRotate", 0):
        nrot = getattr(m, "NRotateBits", None)
        rs0 = getattr(m, "RotateSkew0", None)
        rs1 = getattr(m, "RotateSkew1", None)
        r0 = sign_extend(rs0, nrot) / 65536.0 if rs0 is not None else 0.0
        r1 = sign_extend(rs1, nrot) / 65536.0 if rs1 is not None else 0.0
    ntr = getattr(m, "NTranslateBits", 0) or 0
    raw_tx, raw_ty = m.TranslateX, m.TranslateY
    tx = sign_extend(raw_tx, ntr)
    ty = sign_extend(raw_ty, ntr)
    meta = {
        "rawTx": raw_tx,
        "rawTy": raw_ty,
        "nTranslateBits": ntr,
        "hasScale": bool(getattr(m, "HasScale", 0)),
        "hasRotate": bool(getattr(m, "HasRotate", 0)),
    }
    return sx, r1, r0, sy, float(tx), float(ty), meta


def xform(x: float, y: float, mat) -> tuple[float, float]:
    sx, r1, r0, sy, tx, ty = mat
    return x * sx + y * r1 + tx, x * r0 + y * sy + ty


def transform_path(d: str, mat) -> tuple[str, list[tuple[float, float]]]:
    def apply(x, y):
        return xform(x, y, mat)
    return transform_path_fn(d, apply)


def transform_path_fn(d: str, apply) -> tuple[str, list[tuple[float, float]]]:
    tokens = d.split()
    out: list[str] = []
    pts: list[tuple[float, float]] = []
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if tok in ("M", "L"):
            x, y = float(tokens[i + 1]), float(tokens[i + 2])
            xp, yp = apply(x, y)
            out.extend([tok, fmt_num(xp), fmt_num(yp)])
            pts.append((xp, yp))
            i += 3
        elif tok == "Q":
            coords = [float(tokens[i + k]) for k in range(1, 5)]
            out.append("Q")
            for a, b in ((coords[0], coords[1]), (coords[2], coords[3])):
                xp, yp = apply(a, b)
                out.extend([fmt_num(xp), fmt_num(yp)])
                pts.append((xp, yp))
            i += 5
        else:
            raise ValueError(f"unexpected path token {tok!r} in {d[:80]}")
    return " ".join(out), pts


GROUP_SCALE = 1.0
GROUP_PAD = 8
GROUP_OVERLAP_WARN = 0.92


def raster_mask(d: str, bounds: tuple[float, float, float, float], scale: float = GROUP_SCALE, pad: float = GROUP_PAD):
    x0, y0, x1, y1 = bounds
    x0 -= pad
    y0 -= pad
    x1 += pad
    y1 += pad
    vw, vh = x1 - x0, y1 - y0
    pw = max(1, int(round(vw * scale)))
    ph = max(1, int(round(vh * scale)))
    svg = (
        '<?xml version="1.0"?>'
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{pw}" height="{ph}" '
        f'viewBox="{x0} {y0} {vw} {vh}">'
        f'<path d="{d}" fill="black" fill-rule="evenodd"/></svg>'
    )
    with tempfile.TemporaryDirectory() as td:
        sp = Path(td) / "t.svg"
        pp = Path(td) / "t.png"
        sp.write_text(svg, encoding="utf-8")
        subprocess.run(
            ["rsvg-convert", "-o", str(pp), str(sp)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        im = Image.open(pp)
        if im.mode in ("RGBA", "LA"):
            mask = np.array(im)[:, :, -1] >= 32
        else:
            mask = np.array(im.convert("L")) <= 223
    return mask, (x0, y0)


def _overlap_at(bm, bx0, by0, vm, vx0, vy0, dx, dy) -> float:
    """Fraction of va-union pixels that land on the black glyph at (dx, dy)."""
    # va pixel (i,j) is at (vx0+j, vy0+i); after +dx,+dy it is at
    # (vx0+dx+j, vy0+dy+i). That maps to black pixel
    # (y = vy0+dy+i - by0, x = vx0+dx+j - bx0).
    ox = int(round((vx0 + dx) - bx0))
    oy = int(round((vy0 + dy) - by0))
    h, w = vm.shape
    bh, bw = bm.shape
    y0 = max(0, oy)
    x0 = max(0, ox)
    y1 = min(bh, oy + h)
    x1 = min(bw, ox + w)
    if y1 <= y0 or x1 <= x0:
        return 0.0
    vy0c = y0 - oy
    vx0c = x0 - ox
    region = vm[vy0c:vy0c + (y1 - y0), vx0c:vx0c + (x1 - x0)]
    hit = np.logical_and(region, bm[y0:y1, x0:x1]).sum()
    return float(hit) / max(1, int(vm.sum()))


def group_translation(black_d: str, black_pts, va_d: str, va_pts) -> tuple[float, float, float]:
    """One rigid translation of the official va group onto the black glyph.

    Correlates the UNION of va layers against the black glyph. Relative
    positions of va1–va4 are unchanged. Not a per-stroke snap. If the FFT
    lock is weak, also try bbox-min / box-center / centroid of the same
    union and keep the translation with the highest overlap.
    """
    bb = path_bounds(black_pts)
    vb = path_bounds(va_pts)
    bm, (bx0, by0) = raster_mask(black_d, bb)
    vm, (vx0, vy0) = raster_mask(va_d, vb)
    H = bm.shape[0] + vm.shape[0] - 1
    W = bm.shape[1] + vm.shape[1] - 1
    fa = np.fft.rfft2(bm.astype(np.float32), s=(H, W))
    fb = np.fft.rfft2(vm[::-1, ::-1].astype(np.float32), s=(H, W))
    corr = np.fft.irfft2(fa * fb, s=(H, W)).real
    iy, ix = np.unravel_index(int(np.argmax(corr)), corr.shape)
    peak = float(corr[iy, ix])
    dx_px = ix - (vm.shape[1] - 1)
    dy_px = iy - (vm.shape[0] - 1)
    dx = (bx0 + dx_px / GROUP_SCALE) - vx0
    dy = (by0 + dy_px / GROUP_SCALE) - vy0
    overlap = peak / max(1, int(vm.sum()))
    best = (dx, dy, overlap, "fft")
    if overlap < GROUP_OVERLAP_WARN:
        alts = [
            ("bbox-min", bb[0] - vb[0], bb[1] - vb[1]),
            ("box-ctr", ((bb[0] + bb[2]) - (vb[0] + vb[2])) / 2.0, ((bb[1] + bb[3]) - (vb[1] + vb[3])) / 2.0),
            ("centroid",
             (sum(p[0] for p in black_pts) / len(black_pts)) - (sum(p[0] for p in va_pts) / len(va_pts)),
             (sum(p[1] for p in black_pts) / len(black_pts)) - (sum(p[1] for p in va_pts) / len(va_pts))),
        ]
        for name, adx, ady in alts:
            ov = _overlap_at(bm, bx0, by0, vm, vx0, vy0, adx, ady)
            if ov > best[2]:
                best = (adx, ady, ov, name)
    # best[3] is diagnostic only; callers unpack the first three
    return best[0], best[1], best[2]


def apply_group_translation(parsed: dict) -> dict:
    parts = parsed.get("parts") or []
    if not parts or not parsed.get("black_pts"):
        parsed["group_dx"] = 0.0
        parsed["group_dy"] = 0.0
        parsed["group_overlap"] = 1.0 if not parts else 0.0
        return parsed
    va_d = " ".join(p["d"] for p in parts)
    va_pts = [pt for p in parts for pt in p["pts"]]
    dx, dy, overlap = group_translation(parsed["black"], parsed["black_pts"], va_d, va_pts)

    def apply(x, y):
        return x + dx, y + dy

    for part in parts:
        part["d"], part["pts"] = transform_path_fn(part["d"], apply)
    parsed["group_dx"] = dx
    parsed["group_dy"] = dy
    parsed["group_overlap"] = overlap
    return parsed


def parse_swf(path: Path) -> dict:
    swf = parsefile(str(path))
    shapes: dict[int, dict] = {}
    sprites: dict[int, list] = {}
    places: list = []

    for tag in swf.tags:
        name = tag.name
        if name in ("DefineShape", "DefineShape2", "DefineShape3"):
            if type(tag).__name__ == "FailingObject" and getattr(tag, "raw_payload", None):
                sid, d, pts, fill = parse_define_shape_raw(
                    tag.raw_payload, rgba=(name == "DefineShape3")
                )
                shapes[sid] = {"d": d, "pts": pts, "fill": fill}
                continue
            sid = shape_id(tag)
            if sid is None:
                continue
            d, pts = shape_to_path(tag)
            shapes[sid] = {"d": d, "pts": pts, "fill": fill_hex(tag)}
        elif name == "DefineSprite":
            sid = getattr(tag, "CharacterID", None) or getattr(tag, "CharacterId", None)
            sprites[int(sid)] = list(tag.ControlTags)
        elif name.startswith("PlaceObject"):
            places.append(tag)

    def sprite_shape_id(sprite_id: int) -> int | None:
        tags = sprites.get(sprite_id) or []
        for st in tags:
            if st.name.startswith("PlaceObject"):
                return st.CharacterId
        return None

    # Official black glyph = the unnamed PlaceObject at the origin whose
    # character is a black-filled shape. That is shape 7 in 720 drills,
    # and shape 6 in 輯 (where shape 7 is the red va1 clip). 渲 has no
    # black shape and uses the official DefineText glyph instead.
    black_d = black_pts = None
    black_source = None
    for tag in places:
        if getattr(tag, "Name", None):
            continue
        sx, r1, r0, sy, tx, ty, meta = matrix_params(tag.Matrix)
        if abs(tx) > 0.5 or abs(ty) > 0.5:
            continue
        sh = shapes.get(tag.CharacterId)
        if not sh or not sh["d"] or not sh["pts"] or sh.get("fill") != "#000000":
            continue
        if (
            abs(sx - 1) > 1e-6
            or abs(sy - 1) > 1e-6
            or abs(r0) > 1e-6
            or abs(r1) > 1e-6
        ):
            black_d, black_pts = transform_path(sh["d"], (sx, r1, r0, sy, tx, ty))
        else:
            black_d, black_pts = sh["d"], sh["pts"]
        black_source = f"shape{tag.CharacterId}"
        break
    if not black_d:
        extracted = extract_text_glyph_black(path)
        if extracted:
            black_d, black_pts = extracted
            black_source = "defineText"
        else:
            raise ValueError(f"{path}: missing origin black shape and DefineText glyph")

    seen_va: set[str] = set()
    parts = []
    for tag in places:
        nm = getattr(tag, "Name", None)
        if not nm or not str(nm).startswith("va"):
            continue
        nm = str(nm)
        # 擴 places each va clip twice; keep the first official placement.
        if nm in seen_va:
            continue
        seen_va.add(nm)
        cid = tag.CharacterId
        shape_cid = sprite_shape_id(cid)
        if shape_cid is None:
            if cid in shapes:
                shape_cid = cid
            else:
                raise ValueError(f"{path}: {nm} cid={cid} has no sprite/shape")
        sh = shapes.get(shape_cid)
        if not sh or not sh["d"]:
            raise ValueError(f"{path}: {nm} shape {shape_cid} missing")
        sx, r1, r0, sy, tx, ty, meta = matrix_params(tag.Matrix)
        mat = (sx, r1, r0, sy, tx, ty)
        d, pts = transform_path(sh["d"], mat)
        parts.append({
            "name": nm,
            "d": d,
            "pts": pts,
            "color": sh["fill"] or "#000000",
            "matrix": {
                "sx": sx, "r1": r1, "r0": r0, "sy": sy, "tx": tx, "ty": ty,
                **meta,
            },
        })

    def va_key(p):
        try:
            return int(str(p["name"])[2:] or 0)
        except ValueError:
            return 99

    parts.sort(key=va_key)
    parsed = {
        "black": black_d,
        "black_pts": black_pts,
        "black_source": black_source,
        "parts": parts,
    }
    return apply_group_translation(parsed)


def inventory() -> dict[str, list[Path]]:
    chars: dict[str, list[Path]] = defaultdict(list)
    folders = sorted(EXAM.glob("exec1-*/dataf")) + sorted(EXAM.glob("exec2-*/dataf"))
    for folder in folders:
        for p in sorted(folder.glob("*.ide")):
            try:
                ch = bytes.fromhex(p.stem).decode("big5")
            except Exception as e:
                raise RuntimeError(f"cannot decode {p}: {e}") from e
            chars[ch].append(p)
    return chars


def color_viewbox(pts: list[tuple[float, float]], vw: float = VB_W, vh: float = VB_H, pad: float = 20) -> str:
    """Fixed typographic frame (same size as the black stills) centered on the
    official va composite. Not a snap onto shape 7. Expand only if the official
    artwork would not fit."""
    x0, y0, x1, y1 = path_bounds(pts)
    x0 -= pad
    y0 -= pad
    x1 += pad
    y1 += pad
    w, h = vw, vh
    if (x1 - x0) > w:
        w = x1 - x0
    if (y1 - y0) > h:
        h = y1 - y0
    cx = (x0 + x1) / 2
    cy = (y0 + y1) / 2
    return f"{fmt_num(cx - w / 2)} {fmt_num(cy - h / 2)} {fmt_num(w)} {fmt_num(h)}"


def entry_payload(parsed: dict) -> dict:
    parts = [{"d": p["d"], "color": p["color"]} for p in parsed["parts"]]
    # Color layers have been group-translated into shape-7 space, so the
    # same typographic frame is used for color-on and color-off.
    return {
        "viewBox": BLACK_VIEWBOX,
        "colorViewBox": BLACK_VIEWBOX,
        "black": parsed["black"],
        "parts": parts,
    }


def same_entry(a: dict, b: dict) -> bool:
    if a["black"] != b["black"]:
        return False
    if len(a["parts"]) != len(b["parts"]):
        return False
    for pa, pb in zip(a["parts"], b["parts"]):
        if pa["d"] != pb["d"] or pa["color"] != pb["color"]:
            return False
    return True


def write_svg(path: Path, viewbox: str, layers: list[tuple[str, str]], bg: str | None = "#FFFFFF") -> None:
    vx, vy, vw, vh = viewbox.split()
    parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}" width="{max(1, int(round(float(vw))))}" height="{max(1, int(round(float(vh))))}">',
    ]
    if bg:
        parts.append(f'<rect x="{vx}" y="{vy}" width="{vw}" height="{vh}" fill="{bg}"/>')
    for d, color in layers:
        parts.append(f'<path d="{d}" fill="{color}" fill-rule="evenodd"/>')
    parts.append("</svg>")
    path.write_text("\n".join(parts) + "\n", encoding="utf-8")


def svg_to_png(svg: Path, png: Path, width: int = 800) -> None:
    subprocess.run(["rsvg-convert", "-w", str(width), "-o", str(png), str(svg)], check=True)


def main() -> int:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT
    chars = inventory()
    n_files = sum(len(v) for v in chars.values())
    skipped = []
    if "?" in chars:
        skipped.append(("?", [str(p) for p in chars["?"]], "mis-decoded exec2-2/dataf/3F.ide"))
        del chars["?"]

    pack: dict[str, dict] = {}
    parsed_by_char: dict[str, dict] = {}
    chosen_path: dict[str, Path] = {}
    dup_diff = []
    errors = []
    n_no_va = []
    rotates = []
    text_black = []
    color_sizes = []

    for ch in sorted(chars, key=lambda c: (len(c), c)):
        paths = chars[ch]
        parsed_list = []
        for p in paths:
            try:
                parsed_list.append((p, parse_swf(p)))
            except Exception as e:
                errors.append((ch, str(p), str(e)))
        if not parsed_list:
            continue
        parsed_list.sort(key=lambda item: (-len(item[1]["parts"]), str(item[0])))
        pth, chosen = parsed_list[0]
        payload = entry_payload(chosen)
        for p, other in parsed_list[1:]:
            if not same_entry(payload, entry_payload(other)):
                dup_diff.append((ch, str(pth), str(p), len(chosen["parts"]), len(other["parts"])))
        pack[ch] = payload
        parsed_by_char[ch] = chosen
        chosen_path[ch] = pth
        if chosen["black_source"] == "defineText":
            text_black.append((ch, str(pth)))
        if not chosen["parts"]:
            n_no_va.append(ch)
        for part in chosen["parts"]:
            if part["matrix"]["hasRotate"]:
                rotates.append((ch, part["name"], part["matrix"]))
        if chosen["parts"]:
            pts = [pt for part in chosen["parts"] for pt in part["pts"]]
            b = path_bounds(pts)
            color_sizes.append((ch, b[2] - b[0], b[3] - b[1], pack[ch]["colorViewBox"]))

    print(f"ide files (exec1/exec2 dataf): {n_files}")
    print(f"unique Big5 encodings: {len(chars) + len(skipped)}")
    print(f"skipped: {skipped}")
    print(f"pack characters: {len(pack)}")
    print(f"errors: {len(errors)}")
    for e in errors:
        print("  ERROR", e)
    print(f"black from DefineText (no shape 7): {text_black}")
    print(f"duplicate content differences: {len(dup_diff)}")
    for d in dup_diff:
        print("  DUP-DIFF", d)
    print(f"characters with no va parts: {n_no_va}")
    print(f"parts with rotation: {len(rotates)}")
    overlaps = [(ch, parsed_by_char[ch].get("group_overlap", 0), parsed_by_char[ch].get("group_dx"), parsed_by_char[ch].get("group_dy"), parsed_by_char[ch].get("black_source")) for ch in parsed_by_char]
    low = [row for row in overlaps if row[1] < GROUP_OVERLAP_WARN]
    if overlaps:
        vals = [row[1] for row in overlaps]
        print(
            f"group-overlap min/median/max {min(vals):.4f}/{statistics.median(vals):.4f}/{max(vals):.4f}; "
            f"below {GROUP_OVERLAP_WARN}: {len(low)}"
        )
        for row in sorted(low, key=lambda r: r[1]):
            print(f"  LOW-OVERLAP {row[0]} overlap={row[1]:.4f} dx={row[2]:.2f} dy={row[3]:.2f} black={row[4]}")
    if color_sizes:
        ws = [s[1] for s in color_sizes]
        hs = [s[2] for s in color_sizes]
        print(
            f"color union size w min/med/max {min(ws):.1f}/{statistics.median(ws):.1f}/{max(ws):.1f} "
            f"h min/med/max {min(hs):.1f}/{statistics.median(hs):.1f}/{max(hs):.1f}"
        )
        expanded = [s for s in color_sizes if not s[3].endswith(f"{VB_W} {VB_H}") and f" {VB_W} {VB_H}" not in f" {s[3]}"]
        # more reliable check
        def vb_wh(vb):
            parts = vb.split()
            return float(parts[2]), float(parts[3])
        expanded = [s for s in color_sizes if vb_wh(s[3]) != (VB_W, VB_H)]
        print(f"color viewBoxes larger than {VB_W}x{VB_H}: {len(expanded)}")
        for s in expanded:
            print("  EXPAND", s)

    PROOF_DIR.mkdir(parents=True, exist_ok=True)
    for ch in ("弓", "己", "一", "口", "川", "渲", "輯"):
        parsed = parsed_by_char.get(ch)
        if not parsed:
            print(f"PROOF missing {ch}")
            continue
        print(f"==== {ch} black={parsed['black_source']} file={chosen_path[ch]} ====")
        bb = path_bounds(parsed["black_pts"])
        print(f"  black bounds {tuple(round(v,1) for v in bb)}")
        for part in parsed["parts"]:
            b = path_bounds(part["pts"])
            m = part["matrix"]
            print(
                f"  {part['name']} {part['color']} "
                f"tx={m['tx']} ty={m['ty']} (raw {m['rawTx']},{m['rawTy']} bits={m['nTranslateBits']}) "
                f"sx={m['sx']:.6f} sy={m['sy']:.6f} "
                f"bounds=({b[0]:.1f},{b[1]:.1f})-({b[2]:.1f},{b[3]:.1f})"
            )
        payload = pack[ch]
        print(
            f"  group dx={parsed.get('group_dx'):.2f} dy={parsed.get('group_dy'):.2f} "
            f"overlap={parsed.get('group_overlap'):.4f}"
        )
        underlay = [(parsed["black"], "#000000")] + [(p["d"], p["color"]) for p in parsed["parts"]]
        write_svg(PROOF_DIR / f"{ch}-color-underlay.svg", payload["viewBox"], underlay)
        svg_to_png(PROOF_DIR / f"{ch}-color-underlay.svg", PROOF_DIR / f"{ch}-color-underlay.png")
        write_svg(PROOF_DIR / f"{ch}-black.svg", payload["viewBox"], [(parsed["black"], "#000000")])
        svg_to_png(PROOF_DIR / f"{ch}-black.svg", PROOF_DIR / f"{ch}-black.png")

    chars_js = Path("/workspace/ckcsys-practice-web/assets/original-practice-chars.js").read_text(encoding="utf-8")
    m = re.search(r'CKC_ORIGINAL_PRACTICE_CHARS = "(.+)"', chars_js)
    practice = list(m.group(1)) if m else []
    missing = [ch for ch in practice if ch not in pack]
    print(f"practice chars: {len(practice)}")
    print(f"practice with Flash: {len(practice) - len(missing)}")
    print(f"practice without Flash: {len(missing)}")
    miss_path = Path("/tmp/ckc-swf-color/practice-without-flash.txt")
    miss_path.write_text("".join(missing) + "\n", encoding="utf-8")
    print(f"wrote {miss_path}")
    print("missing examples:", "".join(missing[:40]), "臨" in missing, "渲" in missing)

    header = (
        "/* Original practice-app Flash 彩色漢字 composites.\n"
        "   Official PlaceObject matrices for va relative placement; one rigid group\n"
        "   translation places the va group onto shape 7 so unused strokes underlay in black.\n"
        "   Generated from SWF widgets; this file is gitignored and must not be published. */\n"
        "(function(){\n"
        "\"use strict\";\n"
        "window.CKC_ORIGINAL_COLOR_HANZI = "
    )
    body = json.dumps(pack, ensure_ascii=True, separators=(",", ":"))
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(header + body + ";\n})();\n", encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size} bytes, {len(pack)} keys)")
    if len(pack) != 722:
        print(f"WARNING: expected 722 keys, got {len(pack)}")
        return 1
    if errors:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
