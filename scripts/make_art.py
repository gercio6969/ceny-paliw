"""Generuje ilustracje aplikacji (uruchamiane ręcznie: python scripts/make_art.py).

Płaska ilustracja wektorowa: droga z zakrętem prowadzi do horyzontu między falistymi
pagórkami ze świerkami, za nimi dwa łańcuchy gór (każda góra: strona w słońcu i w cieniu),
niebo z gradientem o zachodzie słońca (wersja nocna: księżyc i gwiazdy). Przy drodze stoi
pylon stacji z niebieską tablicą cen.

- web/art/road-day.svg, web/art/road-night.svg – ilustracja nagłówka,
- web/art/facets.svg – delikatne tło tablicy z cenami.

Wynik jest deterministyczny (stałe ziarno). Wymaga numpy (tylko tutaj, nie w aplikacji).

Autor: Gerard Modlewski
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / "web" / "art"
W, H = 520, 300
HORIZON = 172  # linia, na której droga znika za pagórkami


# ---------------------------------------------------------------- kolory


def rgb(h: str) -> np.ndarray:
    return np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], dtype=float)


def mix(a, b, t):
    return a + (b - a) * min(max(t, 0.0), 1.0)


def hx(c) -> str:
    c = np.clip(np.round(c), 0, 255).astype(int)
    return "#{:02x}{:02x}{:02x}".format(*c)


PAL = {
    "day": dict(
        sky=[(0.00, "#0A3D86"), (0.45, "#2F5FB0"), (0.78, "#C77A8C"), (1.00, "#FFB35C")],
        light=(400, 118),
        light_r=34,
        light_col="#FFD21F",
        glow_col="#FF9A55",
        far="#9A86BC",
        near="#55508F",
        hills=["#3A5C9C", "#2C4C8A", "#213E76", "#183262"],
        tree="#163A4F",
        road="#2B2E3A",
        line="#FFD21F",
        edge="#D8DCE8",
        sun_side=1.16,
        shade_side=0.84,
        stars=0,
        glow=0.0,
    ),
    "night": dict(
        sky=[(0.00, "#040B1C"), (0.50, "#0B1E43"), (0.85, "#173665"), (1.00, "#27497E")],
        light=(400, 70),
        light_r=17,
        light_col="#EEF2F8",
        glow_col="#5B7FC0",
        far="#3B5590",
        near="#25396E",
        hills=["#1D3461", "#172B53", "#122446", "#0D1C39"],
        tree="#0B1C2E",
        road="#171A22",
        line="#E5B91A",
        edge="#8A93A8",
        sun_side=1.25,
        shade_side=0.76,
        stars=55,
        glow=1.0,
    ),
}


def sky_color(y: float, p: dict) -> np.ndarray:
    t = min(max(y / HORIZON, 0), 1)
    stops = p["sky"]
    for (t0, c0), (t1, c1) in zip(stops, stops[1:], strict=False):
        if t <= t1:
            return mix(rgb(c0), rgb(c1), (t - t0) / (t1 - t0))
    return rgb(stops[-1][1])


# ---------------------------------------------------------------- narzędzia


def poly(pts, fill, opacity: float | None = None) -> str:
    d = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
    op = f' fill-opacity="{opacity:.2f}"' if opacity is not None else ""
    return f'<polygon points="{d}" fill="{fill}"{op}/>'


def path_closed(pts, fill) -> str:
    d = "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + " Z"
    return f'<path d="{d}" fill="{fill}"/>'


# ---------------------------------------------------------------- warstwy


def layer_sky(p) -> tuple[str, list[str]]:
    stops = "".join(
        f'<stop offset="{t * HORIZON / (HORIZON + 40):.3f}" stop-color="{c}"/>' for t, c in p["sky"]
    )
    lx, ly = p["light"]
    glow_op = 0.45 if p["glow"] else 0.75
    defs = (
        f'<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient>'
        f'<radialGradient id="glow" cx="{lx}" cy="{ly}" r="{p["light_r"] * 4.5}" '
        f'gradientUnits="userSpaceOnUse">'
        f'<stop offset="0" stop-color="{p["glow_col"]}" stop-opacity="{glow_op}"/>'
        f'<stop offset="1" stop-color="{p["glow_col"]}" stop-opacity="0"/></radialGradient>'
    )
    shapes = [
        f'<rect width="{W}" height="{HORIZON + 40}" fill="url(#sky)"/>',
        f'<rect width="{W}" height="{HORIZON + 40}" fill="url(#glow)"/>',
    ]
    return defs, shapes


def layer_light(p):
    lx, ly = p["light"]
    r = p["light_r"]
    out = [f'<circle cx="{lx}" cy="{ly}" r="{r}" fill="{p["light_col"]}"/>']
    if p["glow"]:  # księżyc: delikatne „morza”
        for dx, dy, rr in ((-5, -4, 4), (6, 3, 3), (-2, 7, 2.5)):
            out.append(f'<circle cx="{lx + dx}" cy="{ly + dy}" r="{rr}" fill="#D3DAE6"/>')
    return out


def layer_stars(rng, p):
    out = []
    for _ in range(p["stars"]):
        x, y = rng.uniform(0, W), rng.uniform(0, HORIZON - 60)
        r = rng.uniform(0.5, 1.3)
        out.append(
            f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.2f}" fill="#DCE6F7" '
            f'fill-opacity="{rng.uniform(0.5, 1):.2f}"/>'
        )
    return out


def mountain(rng, peak_x, peak_y, half_w, base_y, base_col, p, haze):
    """Góra z dwóch płaszczyzn: strona w słońcu i strona w cieniu."""
    light_on_right = p["light"][0] > peak_x
    ridge = (peak_x + rng.uniform(-0.2, 0.2) * half_w, base_y)
    left = [(peak_x - half_w, base_y), (peak_x, peak_y), ridge]
    right = [ridge, (peak_x, peak_y), (peak_x + half_w, base_y)]
    sky = sky_color((peak_y + base_y) / 2, p)
    lit = hx(mix(rgb(base_col) * p["sun_side"], sky, haze))
    shade = hx(mix(rgb(base_col) * p["shade_side"], sky, haze))
    return [
        poly(left, shade if light_on_right else lit),
        poly(right, lit if light_on_right else shade),
    ]


def ridge_y(x: float) -> float:
    """Linia najdalszych pagórków (na niej znika droga)."""
    return HORIZON - 6 - 10 * math.sin(x * 0.012 + 0.6) - 6 * math.sin(x * 0.031 + 1.7)


def layer_hills(p):
    """Cztery faliste warstwy pagórków, coraz ciemniejsze ku przodowi."""
    out = []
    bands = [
        (lambda x: ridge_y(x), p["hills"][0]),
        (lambda x: HORIZON + 14 - 9 * math.sin(x * 0.017 + 2.1), p["hills"][1]),
        (lambda x: HORIZON + 38 - 12 * math.sin(x * 0.013 - 0.4), p["hills"][2]),
        (lambda x: HORIZON + 70 - 10 * math.sin(x * 0.02 + 1.0), p["hills"][3]),
    ]
    for fn, col in bands:
        pts = [(x, fn(x)) for x in np.linspace(0, W, 60)] + [(W, H), (0, H)]
        out.append(path_closed(pts, col))
    return out


def tree(x, ground, size, p):
    """Świerk: trzy piętra, każde ze stroną jasną i cienistą."""
    base = rgb(p["tree"])
    lit_right = p["light"][0] > x
    trunk = [
        (x - size * 0.06, ground),
        (x + size * 0.06, ground),
        (x + size * 0.06, ground - size * 0.18),
        (x - size * 0.06, ground - size * 0.18),
    ]
    out = [poly(trunk, hx(base * 0.7))]
    for tier in range(3):
        bottom = ground - size * (0.12 + tier * 0.26)
        top = bottom - size * 0.5
        w = size * (0.42 - tier * 0.1)
        left = [(x - w, bottom), (x, top), (x, bottom)]
        right = [(x, bottom), (x, top), (x + w, bottom)]
        light, dark = base * 1.3, base * 0.95
        out.append(poly(left, hx(dark if lit_right else light)))
        out.append(poly(right, hx(light if lit_right else dark)))
    return out


# ---------------------------------------------------------------- droga i pylon


def road_point(t: float):
    """t=0 przy dolnej krawędzi, t=1 na linii pagórków. Zwraca (x, y, połowa szerokości)."""
    y = H - (H - (HORIZON - 2)) * (1 - (1 - t) ** 1.7)
    x = 250 + 46 * math.sin(t * math.pi * 1.15 + 0.2) * (1 - t) ** 0.8 + 18 * t
    half = 3 + 118 * (1 - t) ** 1.55
    return x, y, half


def layer_road(p):
    n = 60
    pts = [road_point(i / n) for i in range(n + 1)]
    left = [(x - h, y) for x, y, h in pts]
    right = [(x + h, y) for x, y, h in pts]
    out = [path_closed(left + right[::-1], p["road"])]
    edge = p["edge"]
    for side in (-1, 1):
        outer = [(x + side * h * 0.95, y) for x, y, h in pts]
        inner = [(x + side * (h * 0.95 - max(0.5, h * 0.05)), y) for x, y, h in pts]
        out.append(path_closed(outer + inner[::-1], edge))
    # Przerywana linia środkowa: odcinki coraz krótsze w głąb.
    segs = 13
    for i in range(0, segs * 2, 2):
        t0, t1 = i / (segs * 2), (i + 1) / (segs * 2)
        x0, y0, h0 = road_point(t0)
        x1, y1, h1 = road_point(t1)
        w0, w1 = max(0.5, h0 * 0.045), max(0.4, h1 * 0.045)
        out.append(poly([(x0 - w0, y0), (x0 + w0, y0), (x1 + w1, y1), (x1 - w1, y1)], p["line"]))
    return out


def layer_pylon(p):
    """Pylon stacji przy drodze: słup, niebieska tablica z białą ramką, trzy żółte ceny."""
    x, ground = 128, 236
    out = []
    pole = rgb("#2A2F3A") if p["glow"] == 0 else rgb("#141820")
    out.append(f'<rect x="{x - 4}" y="{ground - 52}" width="8" height="52" fill="{hx(pole)}"/>')
    top, bottom, left, right = ground - 118, ground - 50, x - 24, x + 24
    if p["glow"]:
        out.append(
            f'<rect x="{left - 8}" y="{top - 8}" width="{right - left + 16}" '
            f'height="{bottom - top + 16}" rx="10" fill="#4F86E0" fill-opacity=".14"/>'
        )
    out.append(
        f'<rect x="{left}" y="{top}" width="{right - left}" height="{bottom - top}" '
        f'rx="3" fill="#FFFFFF"/>'
    )
    out.append(
        f'<rect x="{left + 2.5}" y="{top + 2.5}" width="{right - left - 5}" '
        f'height="{bottom - top - 5}" rx="1.5" fill="#0B4EA2"/>'
    )
    for i in range(3):
        y = top + 10 + i * 19
        out.append(f'<rect x="{left + 7}" y="{y}" width="8" height="9" rx="1" fill="#FFFFFF"/>')
        out.append(f'<rect x="{right - 23}" y="{y}" width="16" height="9" rx="1" fill="#FFD21F"/>')
    return out


# ---------------------------------------------------------------- sceny


def landscape(name: str) -> str:
    p = PAL[name]
    rng = np.random.default_rng(20261215)
    defs, shapes = layer_sky(p)
    shapes += layer_stars(rng, p)
    shapes += layer_light(p)
    for px, py, hw in [(40, 92, 90), (150, 70, 110), (265, 98, 80), (350, 80, 105), (470, 88, 95)]:
        shapes += mountain(rng, px, py, hw, HORIZON + 4, p["far"], p, haze=0.38)
    for px, py, hw in [(95, 118, 85), (215, 124, 70), (430, 112, 95)]:
        shapes += mountain(rng, px, py, hw, HORIZON + 8, p["near"], p, haze=0.14)
    shapes += layer_hills(p)
    for x in [18, 34, 58, 300, 322, 352, 384, 480, 500]:
        shapes += tree(x, ridge_y(x) + 3, rng.uniform(16, 24), p)
    shapes += layer_road(p)
    for x, ground, size in [
        (30, 262, 46),
        (62, 250, 38),
        (440, 248, 40),
        (482, 266, 50),
        (196, 214, 22),
    ]:
        shapes += tree(x, ground, size, p)
    shapes += layer_pylon(p)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" '
        f'preserveAspectRatio="xMidYMid slice"><defs>{defs}</defs>' + "".join(shapes) + "</svg>\n"
    )


def facets() -> str:
    """Tło tablicy: kilka dużych, ledwo widocznych płaszczyzn – nie walczą z cyframi."""
    w, h = 460, 300
    base = rgb("#0B4EA2")
    planes = [
        ([(0, 0), (260, 0), (0, 190)], 1.05),
        ([(260, 0), (w, 0), (w, 120), (0, 190)], 1.0),
        ([(0, 190), (w, 120), (w, h), (0, h)], 0.95),
    ]
    out = [poly(pts, hx(base * k)) for pts, k in planes]
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" '
        f'preserveAspectRatio="none">' + "".join(out) + "</svg>\n"
    )


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "road-day.svg").write_text(landscape("day"), encoding="utf-8")
    (OUT / "road-night.svg").write_text(landscape("night"), encoding="utf-8")
    (OUT / "facets.svg").write_text(facets(), encoding="utf-8")
    for f in sorted(OUT.glob("*.svg")):
        print(f.name, f.stat().st_size, "B")


if __name__ == "__main__":
    main()
