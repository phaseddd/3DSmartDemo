#!/usr/bin/env python3
"""
P2: Render a top-down campus layout schematic from Web/public/data fixtures.

Reads:
  Web/public/data/campus.json
  Web/public/data/buildings.json
  Web/public/data/routes.json

Writes:
  Blender/references/campus_layout.png

Coordinate contract (fixtures): campus-local meters, 1 unit = 1 m,
origin SW [0,0,0], +X east, +Y north, +Z up. Diagram is plan view (XY).

Usage (from the repository root):
  python Blender/scripts/render_campus_layout.py
  python Blender/scripts/render_campus_layout.py --out Blender/references/campus_layout.png
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# Workspace root = parent of Blender/
ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "Web" / "public" / "data"
DEFAULT_OUT = ROOT / "Blender" / "references" / "campus_layout.png"

# Image geometry (px). Map area leaves room for title / legend / margins.
IMG_W = 1600
IMG_H = 1100
MARGIN_L = 70
MARGIN_R = 280  # legend column
MARGIN_T = 70
MARGIN_B = 50

ZONE_COLORS = {
    "ZON-A": (180, 200, 230, 110),  # admin — cool blue-gray
    "ZON-B": (160, 210, 190, 110),  # research — teal
    "ZON-C": (220, 190, 160, 110),  # production — warm sand
    "ZON-D": (230, 210, 170, 110),  # public — soft gold
    "ZON-E": (170, 210, 160, 110),  # ecology — green
}

ZONE_EDGE = {
    "ZON-A": (70, 110, 160),
    "ZON-B": (40, 130, 100),
    "ZON-C": (160, 100, 50),
    "ZON-D": (170, 130, 40),
    "ZON-E": (50, 130, 60),
}

BUILDING_FILL = (55, 70, 95, 220)
BUILDING_OUTLINE = (25, 35, 55)
# Kind styles: label used in Routes legend; map stroke uses real widthM.
# Pedestrian hue split from slow (RC-LAY-001 / F-LAY-008).
ROUTE_STYLES = {
    "main_loop": {"color": (40, 40, 45), "width": 12, "label": "Main loop 12m"},
    "fire": {"color": (200, 55, 45), "width": 8, "label": "Fire kind (see Emergency)"},
    "research": {"color": (50, 120, 160), "width": 8, "label": "Research spur 8m"},
    "logistics": {"color": (130, 90, 40), "width": 10, "label": "Logistics→dock 10m"},
    "slow": {"color": (40, 130, 70), "width": 4, "label": "Slow loop 4m"},
    "tour": {"color": (120, 70, 180), "width": 6, "label": "Tour/visitor 6m"},
    "patrol": {"color": (90, 90, 140), "width": 5, "label": "Patrol 5m"},
    "evac": {"color": (220, 120, 30), "width": 6, "label": "People evac 6m"},
    "pedestrian": {"color": (110, 180, 120), "width": 3, "label": "Pedestrian 3m"},
}

# Per-route id overrides for emergency distinction (RC-LAY-002) — used on draw + legend
ROUTE_ID_LABELS = {
    "RTE-FIRE-LOOP": "Fire ring",
    "RTE-FIRE-INGRESS": "Fire truck ingress (east)",
    "RTE-EMG-EAST": "EMG apron east",
    "RTE-EMG-WEST": "EMG apron west",
    "RTE-EVAC-ENE": "People evac (west)",
    "RTE-VISITOR-PARK": "Visitor→park",
    "RTE-LOGISTICS": "Logistics→dock",
}

# Distinct emergency stroke by route id (color + dash pattern in px gaps)
EMERGENCY_ROUTE_STYLES = {
    "RTE-FIRE-LOOP": {"color": (200, 40, 40), "dash": None, "label": "Fire ring"},
    "RTE-FIRE-INGRESS": {"color": (230, 90, 30), "dash": (14, 8), "label": "Fire truck east"},
    "RTE-EVAC-ENE": {"color": (240, 160, 20), "dash": (6, 6), "label": "People evac west"},
    "RTE-EMG-EAST": {"color": (180, 30, 90), "dash": (10, 5), "label": "EMG east apron"},
    "RTE-EMG-WEST": {"color": (140, 40, 120), "dash": (4, 8), "label": "EMG west apron"},
}

GATE_COLORS = {
    "main": (30, 100, 200),
    "logistics": (160, 100, 30),
    "emergency": (200, 40, 40),
}

EMG_ROUTE_TO_GATE = {
    "RTE-EMG-EAST": "GAT-EMG-01",
    "RTE-EMG-WEST": "GAT-EMG-02",
}


def load_json(name: str) -> dict:
    path = DATA / name
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def try_font(size: int) -> ImageFont.ImageFont:
    # Prefer CJK-capable faces first. segoeui.ttf loads but has no Chinese glyphs
    # (renders as tofu boxes) — never select it before msyh/simhei.
    candidates = [
        "C:/Windows/Fonts/msyh.ttc",  # Microsoft YaHei
        "C:/Windows/Fonts/msyhbd.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        "C:/Windows/Fonts/simsun.ttc",
        "C:/Windows/Fonts/NotoSansSC-Regular.otf",
        "C:/Windows/Fonts/arialuni.ttf",
        "C:/Windows/Fonts/segoeui.ttf",  # Latin-only fallback last
        "C:/Windows/Fonts/arial.ttf",
    ]
    for p in candidates:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def make_mapper(bounds_min: list, bounds_max: list):
    """Map campus meters (x east, y north) → image pixels (origin top-left)."""
    min_x, min_y = float(bounds_min[0]), float(bounds_min[1])
    max_x, max_y = float(bounds_max[0]), float(bounds_max[1])
    world_w = max_x - min_x
    world_h = max_y - min_y
    map_w = IMG_W - MARGIN_L - MARGIN_R
    map_h = IMG_H - MARGIN_T - MARGIN_B
    scale = min(map_w / world_w, map_h / world_h)
    # Center map area
    ox = MARGIN_L + (map_w - world_w * scale) / 2
    oy = MARGIN_T + (map_h - world_h * scale) / 2

    def to_px(x: float, y: float) -> tuple[int, int]:
        px = int(round(ox + (x - min_x) * scale))
        # Flip Y so north is up on the image
        py = int(round(oy + (max_y - y) * scale))
        return px, py

    def size_px(meters: float) -> int:
        return max(1, int(round(meters * scale)))

    return to_px, size_px, scale, (ox, oy, world_w * scale, world_h * scale)


def draw_rounded_rect(draw: ImageDraw.ImageDraw, box, fill, outline, width=1):
    draw.rectangle(box, fill=fill, outline=outline, width=width)


def poly_px(to_px, pts_xy):
    return [to_px(p[0], p[1]) for p in pts_xy]


def draw_polyline(draw: ImageDraw.ImageDraw, pts, fill, width: int, dash=None):
    """Draw solid or dashed polyline (dash = (on_px, off_px) or None)."""
    if len(pts) < 2:
        return
    if not dash:
        draw.line(pts, fill=fill, width=max(1, width), joint="curve")
        return
    on_len, off_len = dash
    # Flatten to segments and walk dash pattern along each edge
    phase = 0.0
    for i in range(len(pts) - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        seg_dx = x1 - x0
        seg_dy = y1 - y0
        seg_len = math.hypot(seg_dx, seg_dy)
        if seg_len < 1e-6:
            continue
        ux, uy = seg_dx / seg_len, seg_dy / seg_len
        dist = 0.0
        drawing = True
        # align phase into current on/off cycle
        cycle = on_len + off_len
        local = phase % cycle
        if local > on_len:
            drawing = False
            local = local - on_len
        else:
            drawing = True
        while dist < seg_len - 1e-9:
            remain = (on_len if drawing else off_len) - local
            step = min(remain, seg_len - dist)
            if step <= 0:
                break
            nx = x0 + ux * (dist + step)
            ny = y0 + uy * (dist + step)
            if drawing:
                draw.line(
                    [(x0 + ux * dist, y0 + uy * dist), (nx, ny)],
                    fill=fill,
                    width=max(1, width),
                )
            dist += step
            local = 0.0
            drawing = not drawing
        phase += seg_len


def point_and_tangent_on_polyline(pts, fraction: float = 0.56):
    """Return a stable point and forward unit tangent along a polyline."""
    segments = []
    total = 0.0
    for start, end in zip(pts, pts[1:]):
        length = math.hypot(end[0] - start[0], end[1] - start[1])
        if length > 1e-6:
            segments.append((start, end, length))
            total += length
    if not segments:
        return None
    target = max(0.0, min(1.0, fraction)) * total
    walked = 0.0
    for start, end, length in segments:
        if walked + length >= target:
            local = (target - walked) / length
            x = start[0] + (end[0] - start[0]) * local
            y = start[1] + (end[1] - start[1]) * local
            return x, y, (end[0] - start[0]) / length, (end[1] - start[1]) / length
        walked += length
    start, end, length = segments[-1]
    return end[0], end[1], (end[0] - start[0]) / length, (end[1] - start[1]) / length


def draw_direction_arrow(draw: ImageDraw.ImageDraw, pts, color) -> bool:
    """Draw one high-contrast forward arrow for a one-way route."""
    placement = point_and_tangent_on_polyline(pts)
    if placement is None:
        return False
    x, y, ux, uy = placement
    px, py = -uy, ux

    def triangle(size: float):
        return [
            (x + ux * size, y + uy * size),
            (x - ux * size * 0.7 + px * size * 0.65, y - uy * size * 0.7 + py * size * 0.65),
            (x - ux * size * 0.7 - px * size * 0.65, y - uy * size * 0.7 - py * size * 0.65),
        ]

    draw.polygon(triangle(8.5), fill=(255, 255, 255, 245))
    draw.polygon(triangle(6.0), fill=color + (255,))
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description="Render campus_layout.png from P2 fixtures")
    parser.add_argument(
        "--out",
        type=Path,
        default=DEFAULT_OUT,
        help="Output PNG path (default: Blender/references/campus_layout.png)",
    )
    parser.add_argument(
        "--report-json",
        type=Path,
        help="Optional machine-readable render/legibility report path",
    )
    args = parser.parse_args()

    campus = load_json("campus.json")
    buildings = load_json("buildings.json")
    routes = load_json("routes.json")

    assert campus.get("fictional") is True
    bmin = campus["bounds"]["min"]
    bmax = campus["bounds"]["max"]
    to_px, size_px, scale, map_rect = make_mapper(bmin, bmax)

    img = Image.new("RGB", (IMG_W, IMG_H), (245, 247, 250))
    draw = ImageDraw.Draw(img, "RGBA")

    font_title = try_font(22)
    font_h = try_font(14)
    font_s = try_font(11)
    font_xs = try_font(10)
    font_bld = try_font(9)

    # --- Title ---
    title = f"{campus['name']}  /  {campus.get('nameEn', 'Horizon Smart Industry Campus')}"
    draw.text((MARGIN_L, 18), title, fill=(25, 35, 55), font=font_title)
    subtitle = (
        f"P2 layout contract  |  extent {campus['bounds']['widthM']}×{campus['bounds']['depthM']} m  "
        f"|  1 unit = 1 m  |  +X east, +Y north  |  fictional: true  |  generated from fixtures"
    )
    draw.text((MARGIN_L, 46), subtitle, fill=(90, 100, 115), font=font_s)

    # --- Campus outer frame ---
    p0 = to_px(bmin[0], bmin[1])
    p1 = to_px(bmax[0], bmax[1])
    # After Y-flip, p1.y < p0.y
    frame = [min(p0[0], p1[0]), min(p0[1], p1[1]), max(p0[0], p1[0]), max(p0[1], p1[1])]
    draw.rectangle(frame, fill=(255, 255, 255, 255), outline=(40, 50, 65), width=2)

    # --- Zones ---
    for z in campus["zones"]:
        zid = z["id"]
        zmin, zmax = z["bounds"]["min"], z["bounds"]["max"]
        a = to_px(zmin[0], zmin[1])
        b = to_px(zmax[0], zmax[1])
        box = [min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])]
        fill = ZONE_COLORS.get(zid, (200, 200, 200, 90))
        edge = ZONE_EDGE.get(zid, (100, 100, 100))
        draw.rectangle(box, fill=fill, outline=edge, width=2)
        # Zone label at top-left of zone box
        label = f"{zid}  {z['name']}"
        draw.text((box[0] + 6, box[1] + 4), label, fill=edge, font=font_s)

    # --- Site features (under roads) ---
    feature_fill = {
        "plaza": (230, 220, 200, 160),
        "sunken_court": (190, 200, 210, 160),
        "water": (120, 170, 210, 180),
        "surface_parking": (180, 180, 185, 150),
        "charging": (120, 190, 160, 160),
        "pv_canopy": (100, 160, 120, 150),
        "bridge": (160, 140, 120, 200),
        "green": (150, 190, 140, 120),
        "loading_dock": (200, 120, 70, 190),  # RC-LAY-003 distinct dock fill
    }
    for feat in campus.get("siteFeatures") or []:
        b = feat.get("bounds")
        if not b:
            continue
        a = to_px(b["min"][0], b["min"][1])
        c = to_px(b["max"][0], b["max"][1])
        box = [min(a[0], c[0]), min(a[1], c[1]), max(a[0], c[0]), max(a[1], c[1])]
        is_boardwalk = feat.get("id", "").startswith("SIT-BOARDWALK")
        fill = (
            (214, 176, 105, 210)
            if is_boardwalk
            else feature_fill.get(feat.get("kind", ""), (200, 200, 200, 120))
        )
        draw.rectangle(box, fill=fill, outline=(80, 90, 100), width=1)
        if is_boardwalk:
            # Boardwalk is a low timber deck, not the same construction as a bridge.
            for offset in range(-int(box[3] - box[1]), int(box[2] - box[0]) + 1, 7):
                x0 = max(box[0], box[0] + offset)
                y0 = max(box[1], box[1] - offset)
                x1 = min(box[2], box[0] + offset + (box[3] - box[1]))
                y1 = min(box[3], box[1] - offset + (box[3] - box[1]))
                if x0 <= x1 and y0 <= y1:
                    draw.line([(x0, y0), (x1, y1)], fill=(120, 85, 45, 190), width=1)
        # Label all site features with short id for P3 readability
        short = feat.get("id", "").replace("SIT-", "")
        draw.text((box[0] + 2, box[1] + 2), short, fill=(35, 45, 55), font=font_xs)

    # --- Routes: stroke width from required widthM (meters → px); emergency id styles ---
    # Legend kind order (stable documentation order).
    kind_order = [
        "main_loop",
        "fire",
        "research",
        "logistics",
        "slow",
        "tour",
        "patrol",
        "evac",
        "pedestrian",
    ]
    # F-DES-HIER-001: draw order — base pavement first; emergency (fire/evac) last so
    # corridors stay continuous and dominant over tour/patrol/pedestrian overlays.
    kind_order_draw = [
        "main_loop",
        "research",
        "logistics",
        "slow",
        "tour",
        "patrol",
        "pedestrian",
        "evac",
        "fire",
    ]
    # Map-frame right edge (left of legend column) — labels must stay inside.
    map_right = frame[2] - 4
    map_left = frame[0] + 4
    map_top = frame[1] + 4
    map_bot = frame[3] - 4

    def clamp_label_xy(x: float, y: float, text: str, font) -> tuple[float, float]:
        tw = font.getlength(text) if hasattr(font, "getlength") else len(text) * 5
        th = 12
        x = max(map_left, min(x, map_right - tw))
        y = max(map_top, min(y, map_bot - th))
        return x, y

    def label_width(text: str, font) -> float:
        return font.getlength(text) if hasattr(font, "getlength") else len(text) * 5

    def emg_label_xy(
        marker_x: float,
        marker_y: float,
        text: str,
        font,
        campus_side: str,
        y_offset: float,
    ) -> tuple[float, float]:
        """Place an EMG callout in a fixed inside-map slot beside its gate."""
        tw = label_width(text, font)
        x = marker_x - tw - 16 if campus_side == "east" else marker_x + 16
        return clamp_label_xy(x, marker_y + y_offset, text, font)

    def draw_label_chip(
        x: float,
        y: float,
        text: str,
        font,
        color: tuple[int, int, int],
    ) -> tuple[int, int, int, int]:
        tw = label_width(text, font)
        box = (
            int(math.floor(x - 3)),
            int(math.floor(y - 2)),
            int(math.ceil(x + tw + 3)),
            int(math.ceil(y + 14)),
        )
        draw.rectangle(box, fill=(255, 255, 255, 238), outline=color + (190,), width=1)
        draw.text((x, y), text, fill=color, font=font)
        return box

    def text_box(
        x: float,
        y: float,
        text: str,
        font,
    ) -> tuple[int, int, int, int]:
        """Return the actual map callout bounds used by the draw operation."""
        tw = label_width(text, font)
        return (
            int(math.floor(x)),
            int(math.floor(y)),
            int(math.ceil(x + tw)),
            int(math.ceil(y + 12)),
        )

    def boxes_have_gap(
        a: tuple[int, int, int, int],
        b: tuple[int, int, int, int],
        gap: int,
    ) -> bool:
        return (
            a[2] + gap <= b[0]
            or b[2] + gap <= a[0]
            or a[3] + gap <= b[1]
            or b[3] + gap <= a[1]
        )

    emg_label_boxes: dict[str, tuple[int, int, int, int]] = {}
    callout_boxes: dict[str, tuple[int, int, int, int]] = {}
    one_way_arrow_routes: list[str] = []

    ordered = sorted(
        routes["routes"],
        key=lambda r: kind_order_draw.index(r["kind"])
        if r["kind"] in kind_order_draw
        else 99,
    )
    # F-DES-003: south main-gate stack — skip on-stroke labels for dense non-emg kinds;
    # only emergency + key service routes get mid labels (legend carries the rest).
    SOUTH_STACK_SKIP_LABEL = {
        "RTE-EVAC-ENE",
        "RTE-TOUR",
        "RTE-VISITOR-PARK",
        "RTE-PATROL",
        "RTE-PEDESTRIAN-MAIN",
        "RTE-MAIN-LOOP",
    }
    for r in ordered:
        rid = r["id"]
        style = ROUTE_STYLES.get(r["kind"], {"color": (80, 80, 80), "width": 2})
        color = style["color"]
        dash = None
        emg = EMERGENCY_ROUTE_STYLES.get(rid)
        if emg:
            color = emg["color"]
            dash = emg["dash"]
        pts = poly_px(to_px, r["controlPoints"])
        if len(pts) >= 2:
            if "widthM" not in r:
                raise SystemExit(f"route {rid} missing required widthM (layout contract)")
            width_m = float(r["widthM"])
            # Full road width in meters -> pixels (RC-LAY-004)
            stroke = max(2, size_px(width_m))
            draw_polyline(draw, pts, color + (230,), stroke, dash=dash)
            if r.get("oneWay") is True and draw_direction_arrow(draw, pts, color):
                one_way_arrow_routes.append(rid)
            # Wire ROUTE_ID_LABELS on map for emergency / key routes (RC-LAY-002)
            # F-DES-001: clamp so labels never invade legend column
            if rid in ROUTE_ID_LABELS and rid not in SOUTH_STACK_SKIP_LABEL and len(pts) >= 2:
                label = ROUTE_ID_LABELS[rid]
                if rid in EMG_ROUTE_TO_GATE:
                    gate_x, gate_y = pts[-1]
                    campus_side = "east" if rid.endswith("EAST") else "west"
                    lx, ly = emg_label_xy(
                        gate_x,
                        gate_y,
                        label,
                        font_xs,
                        campus_side,
                        -28,
                    )
                    emg_label_boxes[rid] = draw_label_chip(
                        lx,
                        ly,
                        label,
                        font_xs,
                        color,
                    )
                    callout_boxes[rid] = emg_label_boxes[rid]
                else:
                    mid = pts[len(pts) // 2]
                    lx, ly = clamp_label_xy(mid[0] + 4, mid[1] - 10, label, font_xs)
                    draw.text((lx, ly), label, fill=color, font=font_xs)
                    callout_boxes[rid] = text_box(lx, ly, label, font_xs)

    # --- Buildings ---
    for b in buildings["buildings"]:
        fp = b["footprint"]
        poly = poly_px(to_px, fp)
        draw.polygon(poly, fill=BUILDING_FILL, outline=BUILDING_OUTLINE)
        # twinId label at center
        cx, cy = to_px(b["center"][0], b["center"][1])
        bid = b["id"]
        # background chip for readability
        tw = font_bld.getlength(bid) if hasattr(font_bld, "getlength") else len(bid) * 5
        pad = 3
        chip = [cx - tw / 2 - pad, cy - 7, cx + tw / 2 + pad, cy + 8]
        draw.rectangle(chip, fill=(255, 255, 255, 210), outline=(40, 50, 65))
        draw.text((cx - tw / 2, cy - 6), bid, fill=(20, 30, 45), font=font_bld)

    # --- Gates (offset labels inward to avoid clipping legend / frame) ---
    for g in campus["gates"]:
        gx, gy = to_px(g["position"][0], g["position"][1])
        color = GATE_COLORS.get(g["kind"], (80, 80, 80))
        r = 8
        draw.ellipse([gx - r, gy - r, gx + r, gy + r], fill=color, outline=(20, 20, 20))
        label = f"{g['id']}"
        if g["id"] in EMG_ROUTE_TO_GATE.values():
            campus_side = "east" if g["id"] == "GAT-EMG-01" else "west"
            glx, gly = emg_label_xy(
                gx,
                gy,
                label,
                font_xs,
                campus_side,
                10,
            )
            emg_label_boxes[g["id"]] = draw_label_chip(
                glx,
                gly,
                label,
                font_xs,
                color,
            )
            callout_boxes[g["id"]] = emg_label_boxes[g["id"]]
        else:
            # Pull labels toward campus interior and clamp inside the map.
            lx_off = 12 if g["position"][0] < 600 else -90
            ly_off = -10 if g["position"][1] > 100 else 10
            glx, gly = clamp_label_xy(gx + lx_off, gy + ly_off, label, font_xs)
            draw.text((glx, gly), label, fill=color, font=font_xs)
            callout_boxes[g["id"]] = text_box(glx, gly, label, font_xs)

    # JD-DES-001: fail generation if either gate/apron pair loses its 4 px gap
    # or leaves the map frame. This protects the actual computed callout boxes.
    for route_id, gate_id in EMG_ROUTE_TO_GATE.items():
        route_box = emg_label_boxes.get(route_id)
        gate_box = emg_label_boxes.get(gate_id)
        if route_box is None or gate_box is None:
            raise SystemExit(f"missing EMG label box: {route_id} / {gate_id}")
        for box in (route_box, gate_box):
            if box[0] < map_left or box[1] < map_top or box[2] > map_right or box[3] > map_bot:
                raise SystemExit(f"EMG label outside map frame: {route_id} / {gate_id} {box}")
        if not boxes_have_gap(route_box, gate_box, 4):
            raise SystemExit(
                f"EMG gate/apron labels overlap: {route_id} {route_box} / {gate_id} {gate_box}"
            )

    callout_outside_frame = {
        label_id: box
        for label_id, box in callout_boxes.items()
        if box[0] < map_left or box[1] < map_top or box[2] > map_right or box[3] > map_bot
    }
    callout_overlaps = []
    callout_items = sorted(callout_boxes.items())
    for index, (left_id, left_box) in enumerate(callout_items):
        for right_id, right_box in callout_items[index + 1 :]:
            if not boxes_have_gap(left_box, right_box, 2):
                callout_overlaps.append(
                    {
                        "left": left_id,
                        "right": right_id,
                        "leftBox": left_box,
                        "rightBox": right_box,
                    }
                )

    # Explicitly anchor the fixture coordinate contract on the diagram.
    origin_label = "[0,0] SW"
    origin_x, origin_y = clamp_label_xy(frame[0] + 8, frame[3] - 18, origin_label, font_xs)
    draw.rectangle(
        text_box(origin_x, origin_y, origin_label, font_xs),
        fill=(255, 255, 255, 225),
    )
    draw.text((origin_x, origin_y), origin_label, fill=(40, 50, 65), font=font_xs)

    # --- North arrow ---
    nx, ny = frame[0] + 36, frame[3] - 50
    draw.polygon([(nx, ny - 28), (nx - 8, ny + 6), (nx + 8, ny + 6)], fill=(40, 50, 65))
    draw.text((nx - 10, ny + 10), "N", fill=(40, 50, 65), font=font_h)

    # --- Scale bar (200 m) ---
    bar_m = 200
    bar_px = size_px(bar_m)
    sx0 = frame[2] - 40 - bar_px
    sy0 = frame[3] - 28
    draw.rectangle([sx0, sy0, sx0 + bar_px, sy0 + 8], fill=(40, 50, 65), outline=(20, 20, 20))
    draw.line([(sx0, sy0 - 2), (sx0, sy0 + 10)], fill=(40, 50, 65), width=2)
    draw.line([(sx0 + bar_px, sy0 - 2), (sx0 + bar_px, sy0 + 10)], fill=(40, 50, 65), width=2)
    draw.text((sx0, sy0 - 18), f"{bar_m} m", fill=(40, 50, 65), font=font_s)

    # --- Legend (right column) ---
    lx = IMG_W - MARGIN_R + 20
    ly = MARGIN_T
    draw.text((lx, ly), "LEGEND", fill=(25, 35, 55), font=font_h)
    ly += 28

    draw.text((lx, ly), "Zones", fill=(60, 70, 85), font=font_s)
    ly += 18
    for z in campus["zones"]:
        zid = z["id"]
        fill = ZONE_COLORS.get(zid, (200, 200, 200, 120))
        edge = ZONE_EDGE.get(zid, (100, 100, 100))
        draw.rectangle([lx, ly, lx + 18, ly + 12], fill=fill, outline=edge)
        draw.text((lx + 24, ly - 1), f"{zid} {z['name']}", fill=(40, 50, 65), font=font_xs)
        ly += 18

    ly += 10
    draw.text((lx, ly), "Routes (stroke ∝ widthM)", fill=(60, 70, 85), font=font_s)
    ly += 18
    for kind in kind_order:
        style = ROUTE_STYLES.get(kind, {"color": (80, 80, 80), "width": 2, "label": kind})
        # RC-LAY-004: legend sample stroke proportional to widthM at map scale
        legend_stroke = max(2, size_px(float(style.get("width", 2))))
        # Cap legend stroke so it stays readable in column
        legend_stroke = min(legend_stroke, 14)
        draw.line(
            [(lx, ly + 6), (lx + 28, ly + 6)],
            fill=style["color"],
            width=legend_stroke,
        )
        draw.text((lx + 34, ly), style["label"], fill=(40, 50, 65), font=font_xs)
        ly += 16

    ly += 6
    draw.text((lx, ly), "Emergency routes", fill=(60, 70, 85), font=font_s)
    ly += 16
    # Visual key swatches (not text-only bullets) — RC-LAY-002
    for rid in [
        "RTE-FIRE-LOOP",
        "RTE-FIRE-INGRESS",
        "RTE-EVAC-ENE",
        "RTE-EMG-EAST",
        "RTE-EMG-WEST",
    ]:
        emg = EMERGENCY_ROUTE_STYLES[rid]
        label = ROUTE_ID_LABELS.get(rid, emg["label"])
        draw_polyline(
            draw,
            [(lx, ly + 6), (lx + 28, ly + 6)],
            emg["color"],
            3,
            dash=emg["dash"],
        )
        draw.text((lx + 34, ly), label, fill=(40, 50, 65), font=font_xs)
        ly += 15

    ly += 10
    draw.text((lx, ly), "Gates", fill=(60, 70, 85), font=font_s)
    ly += 18
    for kind, color in GATE_COLORS.items():
        draw.ellipse([lx + 2, ly + 1, lx + 14, ly + 13], fill=color, outline=(20, 20, 20))
        draw.text((lx + 20, ly), kind, fill=(40, 50, 65), font=font_xs)
        ly += 16

    ly += 10
    draw.text((lx, ly), "Site features", fill=(60, 70, 85), font=font_s)
    ly += 16
    site_legend = [
        ("plaza", (230, 220, 200), "plaza"),
        ("water", (120, 170, 210), "water"),
        ("bridge", (160, 140, 120), "bridge"),
        ("boardwalk", (214, 176, 105), "boardwalk (hatched)"),
        ("surface_parking", (180, 180, 185), "parking"),
        ("charging", (120, 190, 160), "charging"),
        ("pv_canopy", (100, 160, 120), "pv canopy"),
        ("sunken_court", (190, 200, 210), "sunken court"),
        ("loading_dock", (200, 120, 70), "loading dock"),  # RC-LAY-003
    ]
    for kind, rgb, label in site_legend:
        draw.rectangle([lx, ly, lx + 16, ly + 11], fill=rgb + (180,), outline=(80, 90, 100))
        draw.text((lx + 22, ly - 1), label, fill=(40, 50, 65), font=font_xs)
        ly += 15

    # F-DES-002: residual paper-white inside frame = public ROW / landscape (not free buildable)
    ly += 6
    draw.text((lx, ly), "Land residual", fill=(60, 70, 85), font=font_s)
    ly += 16
    paper = (248, 248, 250)
    draw.rectangle([lx, ly, lx + 16, ly + 11], fill=paper, outline=(80, 90, 100))
    draw.text((lx + 22, ly - 1), "white = ROW/landscape", fill=(40, 50, 65), font=font_xs)
    ly += 14
    draw.text(
        (lx, ly),
        "(unzonedLandSemantics)",
        fill=(90, 100, 115),
        font=font_xs,
    )
    ly += 16

    ly += 8
    draw.text((lx, ly), "Buildings (11)", fill=(60, 70, 85), font=font_s)
    ly += 16
    for b in buildings["buildings"]:
        draw.text(
            (lx, ly),
            f"{b['id']}  L{b['size'][0]}×W{b['size'][1]}",
            fill=(40, 50, 65),
            font=font_xs,
        )
        ly += 14
        if ly > IMG_H - 80:
            break

    ly += 8
    draw.rectangle([lx, ly, lx + 18, ly + 12], fill=BUILDING_FILL, outline=BUILDING_OUTLINE)
    draw.text((lx + 24, ly), "footprint", fill=(40, 50, 65), font=font_xs)

    # Footer provenance
    footer = (
        f"Source: Web/public/data/{{campus,buildings,routes}}.json  |  "
        f"script: Blender/scripts/render_campus_layout.py  |  "
        f"scale={scale:.4f} px/m  |  NOT a map/Earth/OSM screenshot"
    )
    draw.text((MARGIN_L, IMG_H - 28), footer, fill=(110, 120, 135), font=font_xs)

    out_path: Path = args.out if args.out.is_absolute() else ROOT / args.out
    out_path.parent.mkdir(parents=True, exist_ok=True)
    # Flatten alpha layer by compositing onto white already (RGB)
    img_rgb = img.convert("RGB")
    img_rgb.save(out_path, format="PNG", optimize=True)

    size_b = out_path.stat().st_size
    n_b = len(buildings["buildings"])
    n_r = len(routes["routes"])
    n_z = len(campus["zones"])
    n_g = len(campus["gates"])
    png_sha256 = hashlib.sha256(out_path.read_bytes()).hexdigest().upper()
    report = {
        "schemaVersion": 1,
        "output": str(out_path.resolve()),
        "pngSha256": png_sha256,
        "bytes": size_b,
        "width": IMG_W,
        "height": IMG_H,
        "mapFrame": [map_left, map_top, map_right, map_bot],
        "calloutBoxes": callout_boxes,
        "calloutOutsideFrame": callout_outside_frame,
        "calloutOverlaps": callout_overlaps,
        "originMark": origin_label,
        "oneWayArrowRouteIds": sorted(one_way_arrow_routes),
        "boardwalkStyle": "timber_hatch",
    }
    if args.report_json:
        report_path = args.report_json if args.report_json.is_absolute() else ROOT / args.report_json
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    try:
        display_path = out_path.relative_to(ROOT).as_posix()
    except ValueError:
        display_path = str(out_path.resolve())
    print(f"OK wrote {display_path}")
    print(f"  bytes={size_b}  size={IMG_W}x{IMG_H}  scale={scale:.4f} px/m")
    print(f"  zones={n_z} buildings={n_b} routes={n_r} gates={n_g}")
    for label_id in ("RTE-EMG-WEST", "GAT-EMG-02", "RTE-EMG-EAST", "GAT-EMG-01"):
        print(f"  label_box[{label_id}]={emg_label_boxes[label_id]}")
    print(
        f"  callouts={len(callout_boxes)} outside={len(callout_outside_frame)} "
        f"overlaps={len(callout_overlaps)} sha256={png_sha256}"
    )
    if size_b < 3000:
        print("WARN: PNG is unexpectedly small", file=sys.stderr)
        return 2
    if callout_outside_frame or callout_overlaps:
        print(
            f"FAIL: callout legibility outside={callout_outside_frame} overlaps={callout_overlaps}",
            file=sys.stderr,
        )
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
