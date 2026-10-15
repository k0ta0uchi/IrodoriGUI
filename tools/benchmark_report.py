"""
benchmark_report.py - HTML reports for tools/benchmark_backend.py.

Each report is one self-contained file (no CDN, works from file://):
- a 1200x675 SVG "share card" at the top (X / social size) that can be saved as PNG,
- inline SVG charts,
- dense detail tables (summary comparison, every run, conditions, system info).

Every renderer tolerates missing values and backends whose runs all failed.
"""

from __future__ import annotations

import html
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

BACKEND_LABELS = {"pytorch": "PyTorch", "speech_cpp": "speech.cpp"}
BACKEND_COLORS = {"pytorch": "#FF8A3D", "speech_cpp": "#C6F432"}
FALLBACK_COLORS = ["#5AC8FA", "#FF5C8A", "#B18CFF"]

# Same thresholds as calculate_extended_stats() in benchmark_backend.py
VRAM_DRIFT_LIMIT_MB = 15.0
RAM_DRIFT_LIMIT_MB = 25.0

FONT_STACK = "'Segoe UI', 'Yu Gothic UI', 'Hiragino Sans', 'Meiryo', system-ui, sans-serif"


# ==============================================================================
# Formatting helpers
# ==============================================================================

def esc(value: Any) -> str:
    return html.escape("" if value is None else str(value), quote=True)


def label_of(backend: str) -> str:
    return BACKEND_LABELS.get(backend, backend)


def color_of(backend: str, index: int = 0) -> str:
    return BACKEND_COLORS.get(backend, FALLBACK_COLORS[index % len(FALLBACK_COLORS)])


def num(value: Any) -> Optional[float]:
    if isinstance(value, bool) or value is None:
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if f == f else None  # drop NaN


def fmt(value: Any, digits: int = 2, unit: str = "", signed: bool = False) -> str:
    f = num(value)
    if f is None:
        return "—"
    text = f"{f:+.{digits}f}" if signed else f"{f:.{digits}f}"
    return f"{text}{unit}"


def realtime_factor(rtf: Any) -> Optional[float]:
    """RTF 0.2 -> generates 5x faster than real time."""
    f = num(rtf)
    return 1.0 / f if f and f > 0 else None


def rel_audio(path: Optional[str], html_path: Path) -> Optional[str]:
    if not path:
        return None
    p = Path(path)
    if not p.exists():
        return None
    try:
        return os.path.relpath(p, html_path.parent).replace("\\", "/")
    except ValueError:  # different drive
        return p.resolve().as_uri()


def backends_of(single: Dict[str, Any]) -> List[str]:
    return list((single or {}).get("results_by_backend", {}).keys())


def summary_of(single: Dict[str, Any], backend: str) -> Dict[str, Any]:
    return (single or {}).get("results_by_backend", {}).get(backend, {}).get("summary", {}) or {}


def runs_of(single: Dict[str, Any], backend: str) -> List[Dict[str, Any]]:
    return (single or {}).get("results_by_backend", {}).get(backend, {}).get("runs", []) or []


def scope_of(single: Dict[str, Any]) -> str:
    """'process' when memory was measured on the engine's own processes, else 'system' (PC-wide)."""
    if not single:
        return "system"
    if single.get("mem_scope") == "process":
        return "process"
    scopes = {summary_of(single, b).get("mem_scope") for b in backends_of(single)} - {None}
    return "process" if scopes == {"process"} else "system"


def scope_text(scope: str) -> str:
    return "エンジンのみ" if scope == "process" else "PC 全体"


def scope_note(scope: str) -> str:
    if scope == "process":
        return "メモリは各エンジンのプロセス（PyTorch = Python、speech.cpp = speech.exe）だけの使用量です。他のアプリの影響は含みません。"
    return "メモリは PC 全体の使用量です（他のアプリの影響を含みます）。"


def leak_label(diagnosis: Optional[str], scope: str = "system") -> Tuple[str, str]:
    """(text, css class)"""
    if not diagnosis or diagnosis == "N/A":
        return "判定不能", "muted"
    if diagnosis == "LEAK_FREE":
        return "リークなし", "good"
    if diagnosis.startswith("VRAM"):
        return "VRAM 増加傾向", "bad"
    if diagnosis.startswith("RAM"):
        return ("RAM 増加傾向", "bad") if scope == "process" else ("RAM 増加傾向 (PC 全体)", "warn")
    return diagnosis, "muted"


# ==============================================================================
# Headline (the "story" of the card)
# ==============================================================================

def headline(single: Dict[str, Any]) -> Dict[str, Any]:
    """Pick the one number worth sharing from a single benchmark result."""
    rows = []
    for b in backends_of(single):
        s = summary_of(single, b)
        warm = num(s.get("warm_avg_sec"))
        if warm is not None:
            rows.append((b, warm, s))

    if len(rows) >= 2:
        rows.sort(key=lambda r: r[1])
        fast, slow = rows[0], rows[-1]
        ratio = slow[1] / fast[1] if fast[1] > 0 else None
        if ratio is not None and ratio >= 1.05:
            return {
                "big": f"×{ratio:.2f}",
                "sub": f"{label_of(fast[0])} は {label_of(slow[0])} より {ratio:.2f} 倍速い",
                "note": "ウォーム平均の生成時間で比較",
                "winner": fast[0],
            }
        return {"big": "互角", "sub": "両エンジンの速度差は 5% 未満", "note": "ウォーム平均の生成時間で比較", "winner": fast[0]}

    if len(rows) == 1:
        b, _, s = rows[0]
        rt = realtime_factor(s.get("avg_rtf"))
        if rt is not None:
            return {
                "big": f"×{rt:.1f}",
                "sub": f"{label_of(b)} はリアルタイムの {rt:.1f} 倍速で生成",
                "note": "音声の長さ ÷ 生成にかかった時間",
                "winner": b,
            }
        return {"big": fmt(s.get("warm_avg_sec"), 2, "s"), "sub": f"{label_of(b)} の平均生成時間", "note": "", "winner": b}

    return {"big": "—", "sub": "すべての試行が失敗しました", "note": "詳細は下の試行一覧とサーバーログを確認してください", "winner": None}


# ==============================================================================
# SVG primitives
# ==============================================================================

def svg_text(x: float, y: float, text: str, size: int = 16, fill: str = "#E8ECF5", weight: int = 400,
             anchor: str = "start", extra: str = "") -> str:
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" font-weight="{weight}" fill="{fill}" '
        f'text-anchor="{anchor}" font-family="{esc(FONT_STACK)}" {extra}>{esc(text)}</text>'
    )


def nice_max(value: float) -> float:
    if value <= 0:
        return 1.0
    import math
    exp = math.floor(math.log10(value))
    base = 10 ** exp
    for step in (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10):
        if value <= step * base:
            return step * base
    return 10 * base


def hbar_chart(items: Sequence[Tuple[str, Optional[float], str, str]], width: int = 560,
               better: str = "low") -> str:
    """items: (label, value, color, display). Missing values render as '計測なし'."""
    row_h, label_w, pad = 46, 120, 8
    height = max(1, len(items)) * row_h + pad
    values = [v for _, v, _, _ in items if v is not None]
    vmax = nice_max(max(values)) if values else 1.0
    best = (min(values) if better == "low" else max(values)) if len(values) > 1 else None
    bar_w = width - label_w - 90
    parts = [f'<svg viewBox="0 0 {width} {height}" class="chart" role="img">']
    for i, (label, value, color, display) in enumerate(items):
        y = pad + i * row_h
        parts.append(svg_text(0, y + 25, label, 14, "#C9D1E3", 600))
        parts.append(f'<rect x="{label_w}" y="{y + 8}" width="{bar_w}" height="26" rx="6" fill="#1C2130"/>')
        if value is None:
            parts.append(svg_text(label_w + 10, y + 26, "計測なし", 13, "#6B7489"))
            continue
        w = max(3.0, bar_w * value / vmax)
        parts.append(f'<rect x="{label_w}" y="{y + 8}" width="{w:.1f}" height="26" rx="6" fill="{color}"/>')
        crown = " ★" if best is not None and value == best else ""
        parts.append(svg_text(label_w + w + 8, y + 26, display + crown, 14, "#FFFFFF", 700))
    parts.append("</svg>")
    return "".join(parts)


def line_chart(series: Sequence[Tuple[str, str, Sequence[Optional[float]]]], x_labels: Sequence[str],
               unit: str = "", width: int = 560, height: int = 260, digits: int = 2) -> str:
    """series: (name, color, values). Gaps (None) break the line; points are still drawn."""
    left, right, top, bottom = 52, 16, 16, 34
    plot_w, plot_h = width - left - right, height - top - bottom
    all_vals = [v for _, _, vals in series for v in vals if v is not None]
    if not all_vals:
        return f'<div class="empty-chart">表示できるデータがありません</div>'
    lo, hi = min(all_vals), max(all_vals)
    span = hi - lo
    if span < 1e-9:
        span = abs(hi) * 0.1 or 1.0
    y_lo = max(0.0, lo - span * 0.25) if lo >= 0 else lo - span * 0.25
    y_hi = hi + span * 0.25
    n = max(1, len(x_labels))

    def px(i: int) -> float:
        return left + (plot_w * (i / (n - 1)) if n > 1 else plot_w / 2)

    def py(v: float) -> float:
        return top + plot_h * (1 - (v - y_lo) / (y_hi - y_lo))

    parts = [f'<svg viewBox="0 0 {width} {height}" class="chart" role="img">']
    for k in range(5):
        v = y_lo + (y_hi - y_lo) * k / 4
        y = py(v)
        parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{width - right}" y2="{y:.1f}" stroke="#232938" stroke-width="1"/>')
        parts.append(svg_text(left - 8, y + 4, f"{v:.{digits}f}{unit}", 11, "#6B7489", anchor="end"))
    step = max(1, n // 12)
    for i, lbl in enumerate(x_labels):
        if i % step == 0 or i == n - 1:
            parts.append(svg_text(px(i), height - 10, lbl, 11, "#6B7489", anchor="middle"))
    for name, color, vals in series:
        path, pen_down = [], False
        for i, v in enumerate(vals):
            if v is None:
                pen_down = False
                continue
            path.append(f"{'L' if pen_down else 'M'}{px(i):.1f},{py(v):.1f}")
            pen_down = True
        if path:
            parts.append(f'<path d="{" ".join(path)}" fill="none" stroke="{color}" stroke-width="2.5" stroke-linejoin="round"/>')
        for i, v in enumerate(vals):
            if v is not None:
                parts.append(
                    f'<circle cx="{px(i):.1f}" cy="{py(v):.1f}" r="3.5" fill="{color}">'
                    f'<title>{esc(name)} #{i + 1}: {v:.{digits + 1}f}{esc(unit)}</title></circle>'
                )
    parts.append("</svg>")
    return "".join(parts)


def grouped_bar_chart(categories: Sequence[str], series: Sequence[Tuple[str, str, Sequence[Optional[float]]]],
                      unit: str = "", width: int = 560, height: int = 280, digits: int = 2) -> str:
    left, right, top, bottom = 48, 10, 24, 44
    plot_w, plot_h = width - left - right, height - top - bottom
    vals = [v for _, _, vs in series for v in vs if v is not None]
    if not vals:
        return f'<div class="empty-chart">表示できるデータがありません</div>'
    vmax = nice_max(max(vals))
    n_cat, n_ser = max(1, len(categories)), max(1, len(series))
    group_w = plot_w / n_cat
    bar_w = min(46.0, group_w * 0.7 / n_ser)
    parts = [f'<svg viewBox="0 0 {width} {height}" class="chart" role="img">']
    for k in range(5):
        v = vmax * k / 4
        y = top + plot_h * (1 - v / vmax)
        parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{width - right}" y2="{y:.1f}" stroke="#232938"/>')
        parts.append(svg_text(left - 6, y + 4, f"{v:.{digits if vmax < 10 else 0}f}{unit}", 11, "#6B7489", anchor="end"))
    for ci, cat in enumerate(categories):
        gx = left + group_w * ci + (group_w - bar_w * n_ser) / 2
        for si, (name, color, vs) in enumerate(series):
            v = vs[ci] if ci < len(vs) else None
            x = gx + si * bar_w
            if v is None:
                parts.append(svg_text(x + bar_w / 2, top + plot_h - 4, "×", 12, "#6B7489", anchor="middle"))
                continue
            h = plot_h * v / vmax
            parts.append(
                f'<rect x="{x + 2:.1f}" y="{top + plot_h - h:.1f}" width="{bar_w - 4:.1f}" height="{h:.1f}" rx="4" fill="{color}">'
                f'<title>{esc(name)} / {esc(cat)}: {v:.{digits}f}{esc(unit)}</title></rect>'
            )
            parts.append(svg_text(x + bar_w / 2, top + plot_h - h - 5, f"{v:.{digits}f}", 11, "#C9D1E3", 600, "middle"))
        parts.append(svg_text(left + group_w * ci + group_w / 2, height - 22, cat, 12, "#C9D1E3", 600, "middle"))
    parts.append("</svg>")
    return "".join(parts)


def legend(backends: Sequence[str]) -> str:
    return '<div class="legend">' + "".join(
        f'<span><i style="background:{color_of(b, i)}"></i>{esc(label_of(b))}</span>' for i, b in enumerate(backends)
    ) + "</div>"


# ==============================================================================
# Share card (1200 x 675 SVG)
# ==============================================================================

def share_card_svg(single: Dict[str, Any], system_info: Dict[str, Any], timestamp: str,
                   extra_tiles: Optional[List[Tuple[str, str, str]]] = None) -> str:
    """The X-sized summary card. extra_tiles: (label, value, color) shown after the speed tiles."""
    W, H = 1200, 675
    head = headline(single)
    backends = backends_of(single)
    cond = single.get("input_conditions", {}) if single else {}

    parts = [
        f'<svg id="share-card" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">',
        "<defs>"
        '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A0C12"/><stop offset="1" stop-color="#161B2B"/></linearGradient>'
        '<radialGradient id="glow" cx="0.18" cy="0.42" r="0.55"><stop offset="0" stop-color="#C6F432" stop-opacity="0.20"/><stop offset="1" stop-color="#C6F432" stop-opacity="0"/></radialGradient>'
        '<linearGradient id="big" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#E9FF7A"/><stop offset="1" stop-color="#8CF5C8"/></linearGradient>'
        '<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#FFFFFF" stroke-opacity="0.035"/></pattern>'
        "</defs>",
        f'<rect width="{W}" height="{H}" fill="url(#bg)"/>',
        f'<rect width="{W}" height="{H}" fill="url(#grid)"/>',
        f'<rect width="{W}" height="{H}" fill="url(#glow)"/>',
        f'<rect x="0" y="0" width="{W}" height="6" fill="#C6F432"/>',
        svg_text(64, 70, "IRODORI-TTS  ENGINE BENCHMARK", 20, "#8A93A8", 700, extra='letter-spacing="4"'),
        svg_text(W - 64, 70, timestamp[:16].replace("T", " "), 18, "#8A93A8", 600, "end"),
    ]
    sys_line = " · ".join(x for x in (system_info.get("gpu"), system_info.get("cpu"), system_info.get("os")) if x)
    if sys_line:
        parts.append(svg_text(64, 104, sys_line[:95], 17, "#C9D1E3", 500))

    # Headline
    parts.append(svg_text(60, 268, head["big"], 150 if len(head["big"]) <= 6 else 96, "url(#big)", 800,
                          extra='letter-spacing="-4"'))
    parts.append(svg_text(64, 322, head["sub"], 30, "#FFFFFF", 700))
    if head["note"]:
        parts.append(svg_text(64, 356, head["note"], 17, "#8A93A8", 500))

    # Right: latency bars
    rx, rw = 680, 456
    parts.append(svg_text(rx, 160, "生成時間（ウォーム平均・短いほど速い）", 17, "#8A93A8", 600))
    warm = [(b, num(summary_of(single, b).get("warm_avg_sec"))) for b in backends]
    known = [v for _, v in warm if v is not None]
    vmax = max(known) if known else 1.0
    for i, (b, v) in enumerate(warm[:3]):
        y = 196 + i * 78
        parts.append(svg_text(rx, y + 4, label_of(b), 22, color_of(b, i), 800))
        parts.append(f'<rect x="{rx}" y="{y + 16}" width="{rw}" height="30" rx="8" fill="#FFFFFF" fill-opacity="0.06"/>')
        if v is None:
            parts.append(svg_text(rx + 12, y + 38, "計測失敗", 17, "#6B7489", 600))
            continue
        w = max(8.0, (rw - 110) * v / vmax)
        parts.append(f'<rect x="{rx}" y="{y + 16}" width="{w:.1f}" height="30" rx="8" fill="{color_of(b, i)}"/>')
        parts.append(svg_text(rx + w + 12, y + 39, f"{v:.2f} 秒", 22, "#FFFFFF", 800))

    # Bottom tiles
    tiles: List[Tuple[str, str, str]] = []
    winner = head.get("winner")
    if winner:
        s = summary_of(single, winner)
        rt = realtime_factor(s.get("avg_rtf"))
        tiles.append(("リアルタイム比", f"×{rt:.1f}" if rt else "—", "#C6F432"))
        tiles.append(("処理速度", f"{fmt(s.get('chars_per_sec'), 1)} 字/秒", "#8CF5C8"))
        tiles.append(("VRAM 使用量", fmt(s.get("avg_peak_vram_gb"), 1, " GB"), "#5AC8FA"))
    tiles.extend(extra_tiles or [])
    if len(tiles) < 4:
        ok = sum(int(summary_of(single, b).get("successful_runs") or 0) for b in backends)
        total = sum(int(summary_of(single, b).get("total_runs") or 0) for b in backends)
        tiles.append(("成功した試行", f"{ok}/{total}", "#FFFFFF"))
    tiles = tiles[:4]
    tile_w = (W - 128 - 24 * (len(tiles) - 1)) / max(1, len(tiles))
    for i, (lbl, val, col) in enumerate(tiles):
        x = 64 + i * (tile_w + 24)
        parts.append(f'<rect x="{x:.1f}" y="420" width="{tile_w:.1f}" height="150" rx="18" fill="#FFFFFF" fill-opacity="0.05" stroke="#FFFFFF" stroke-opacity="0.08"/>')
        parts.append(svg_text(x + 24, 462, lbl + (f"（{label_of(winner)}）" if i < 3 and winner else ""), 16, "#8A93A8", 600))
        parts.append(svg_text(x + 24, 532, val, 46 if len(val) <= 9 else 34, col, 800))

    sample = (cond.get("text") or "")
    if sample:
        sample = sample if len(sample) <= 34 else sample[:33] + "…"
        parts.append(svg_text(64, 626, f"「{sample}」 {cond.get('text_length', len(cond.get('text', '')))} 文字", 16, "#6B7489", 500))
    parts.append(svg_text(W - 64, 626, "#IrodoriTTS  #speechcpp  #音声合成", 17, "#8A93A8", 700, "end"))
    parts.append("</svg>")
    return "".join(parts)


# ==============================================================================
# Tables
# ==============================================================================

# key, label, unit, digits, better ("low" / "high" / None)
SUMMARY_METRICS: List[Tuple[str, str, str, int, Optional[str]]] = [
    ("warm_avg_sec", "ウォーム平均", " s", 3, "low"),
    ("cold_start_sec", "本測定 1 回目", " s", 3, "low"),
    ("median_elapsed_sec", "中央値 P50", " s", 3, "low"),
    ("p90_elapsed_sec", "P90", " s", 3, "low"),
    ("p95_elapsed_sec", "P95", " s", 3, "low"),
    ("min_elapsed_sec", "最速", " s", 3, "low"),
    ("max_elapsed_sec", "最遅", " s", 3, "low"),
    ("std_dev_sec", "ばらつき (標準偏差)", " s", 3, "low"),
    ("avg_rtf", "RTF (生成時間 ÷ 音声長)", "", 3, "low"),
    ("__realtime", "リアルタイム比", "×", 1, "high"),
    ("chars_per_sec", "処理速度", " 字/秒", 1, "high"),
    ("avg_audio_duration_sec", "平均音声長", " s", 2, None),
    ("avg_peak_vram_gb", "VRAM 使用量 (ピーク・{scope})", " GB", 2, "low"),
    ("avg_vram_delta_gb", "合成中の VRAM 増加", " GB", 2, "low"),
    ("avg_peak_ram_gb", "RAM 使用量 (ピーク・物理・{scope})", " GB", 2, "low"),
    # Commit also counts GPU-backed allocations (speech.exe: ~= its VRAM), so it is not RAM and gets no ★
    ("avg_peak_private_gb", "コミット量 (GPU 確保分を含む・参考)", " GB", 2, None),
    ("avg_ram_delta_gb", "合成中の RAM 増加", " GB", 2, "low"),
    ("vram_drift_mb_per_run", "VRAM 残留ドリフト", " MB/回", 1, "low"),
    ("ram_drift_mb_per_run", "RAM 残留ドリフト", " MB/回", 1, "low"),
    ("avg_rms_dbfs", "平均音量 (RMS)", " dBFS", 1, None),
    ("__silence_pct", "無音率", " %", 1, None),
    ("clipping_count", "クリッピング回数", " 回", 0, "low"),
]


def metric_value(summary: Dict[str, Any], key: str) -> Optional[float]:
    if key == "__realtime":
        return realtime_factor(summary.get("avg_rtf"))
    if key == "__silence_pct":
        v = num(summary.get("avg_silence_ratio"))
        return v * 100 if v is not None else None
    if key == "clipping_count" and not summary.get("successful_runs"):
        return None
    return num(summary.get(key))


def summary_table(single: Dict[str, Any]) -> str:
    backends = backends_of(single)
    scope = scope_of(single)
    head = "".join(f'<th style="color:{color_of(b, i)}">{esc(label_of(b))}</th>' for i, b in enumerate(backends))
    rows = []
    succ = "".join(
        f'<td>{summary_of(single, b).get("successful_runs", 0)}/{summary_of(single, b).get("total_runs", 0)}</td>'
        for b in backends
    )
    rows.append(f"<tr><th>成功した試行</th>{succ}</tr>")
    for key, label, unit, digits, better in SUMMARY_METRICS:
        vals = [metric_value(summary_of(single, b), key) for b in backends]
        known = [v for v in vals if v is not None]
        best = None
        if better and len(known) > 1:
            best = min(known) if better == "low" else max(known)
        cells = []
        for v in vals:
            if v is None:
                cells.append('<td class="muted">—</td>')
                continue
            text = f"{unit}{v:.{digits}f}" if unit == "×" else f"{v:.{digits}f}{unit}"
            cls = ' class="best"' if best is not None and v == best else ""
            cells.append(f"<td{cls}>{esc(text)}</td>")
        rows.append(f"<tr><th>{esc(label.format(scope=scope_text(scope)))}</th>{''.join(cells)}</tr>")
    leak = "".join(
        '<td><span class="pill {1}">{0}</span></td>'.format(*leak_label(summary_of(single, b).get("leak_diagnosis"), scope))
        for b in backends
    )
    rows.append(f"<tr><th>メモリリーク判定</th>{leak}</tr>")
    return f'<table class="grid"><thead><tr><th>指標</th>{head}</tr></thead><tbody>{"".join(rows)}</tbody></table>'


def runs_table(single: Dict[str, Any], html_path: Path) -> str:
    rows = []
    for i, b in enumerate(backends_of(single)):
        for r in runs_of(single, b):
            mem = r.get("mem_profile") or {}
            aq = r.get("audio_quality") or {}
            ok = r.get("success")
            status = '<span class="pill good">成功</span>' if ok else (
                '<span class="pill muted">スキップ</span>' if r.get("skipped") else '<span class="pill bad">失敗</span>'
            )
            src = rel_audio(r.get("audio_path"), html_path) if ok else None
            audio = f'<audio controls preload="none" src="{esc(src)}"></audio>' if src else ""
            sil = num(aq.get("silence_ratio"))
            rows.append(
                "<tr>"
                f'<td><b style="color:{color_of(b, i)}">{esc(label_of(b))}</b></td>'
                f'<td>{r.get("run_index", "")}</td><td>{status}</td>'
                f'<td>{fmt(r.get("elapsed_sec"), 3) if ok else "—"}</td>'
                f'<td>{fmt(r.get("audio_duration_sec"), 2) if ok else "—"}</td>'
                f'<td>{fmt(r.get("rtf"), 3)}</td>'
                f'<td>{fmt(mem.get("peak_vram_gb"), 2)}</td>'
                f'<td>{fmt(mem.get("vram_delta_gb"), 2, signed=True)}</td>'
                f'<td>{fmt(mem.get("peak_ram_gb"), 2)}</td>'
                f'<td>{fmt(aq.get("rms_dbfs"), 1)}</td>'
                f'<td>{fmt(sil * 100 if sil is not None else None, 1)}</td>'
                f'<td>{esc(r.get("route") or "")}</td>'
                f'<td class="err">{esc(r.get("error") or "")}</td>'
                f"<td>{audio}</td>"
                "</tr>"
            )
    return (
        '<div class="scroll"><table class="grid runs"><thead><tr>'
        "<th>エンジン</th><th>#</th><th>結果</th><th>生成時間 s</th><th>音声長 s</th><th>RTF</th>"
        "<th>VRAM GB</th><th>VRAM 増加 GB</th><th>RAM GB</th><th>RMS dBFS</th><th>無音率 %</th><th>経路</th><th>エラー</th><th>音声</th>"
        f'</tr></thead><tbody>{"".join(rows) or "<tr><td colspan=14>試行なし</td></tr>"}</tbody></table></div>'
    )


def kv_table(pairs: Sequence[Tuple[str, Any]]) -> str:
    rows = "".join(f"<tr><th>{esc(k)}</th><td>{esc(v if v not in (None, '') else '—')}</td></tr>" for k, v in pairs)
    return f'<table class="kv">{rows}</table>'


def conditions_block(single: Dict[str, Any], system_info: Dict[str, Any]) -> str:
    cond = single.get("input_conditions", {}) if single else {}
    configs = single.get("backend_configs", {}) if single else {}
    left = kv_table([
        ("入力テキスト", cond.get("text")),
        ("文字数", cond.get("text_length")),
        ("参照音声", cond.get("ref_wav") or "なし"),
        ("キャプション", cond.get("caption") or "なし"),
        ("ウォームアップ / 本測定", f"{cond.get('warmup_runs', '—')} 回 / {cond.get('measured_runs', '—')} 回"),
        ("エンジン設定", json.dumps(configs, ensure_ascii=False) if configs else "サーバー設定のまま"),
        ("メモリ計測", scope_note(scope_of(single))),
    ])
    right = kv_table([
        ("GPU", system_info.get("gpu")),
        ("VRAM", system_info.get("gpu_memory")),
        ("CPU", system_info.get("cpu")),
        ("RAM", system_info.get("ram")),
        ("OS", system_info.get("os")),
        ("Python", system_info.get("python")),
    ])
    return f'<div class="two"><div><h3>計測条件</h3>{left}</div><div><h3>実行環境</h3>{right}</div></div>'


# ==============================================================================
# Chart sections
# ==============================================================================

def speed_charts(single: Dict[str, Any]) -> str:
    backends = backends_of(single)
    if not backends:
        return ""

    def bars(key: str, unit: str, digits: int, better: str, transform=None) -> str:
        items = []
        for i, b in enumerate(backends):
            v = num(summary_of(single, b).get(key))
            if transform and v is not None:
                v = transform(v)
            items.append((label_of(b), v, color_of(b, i), f"{v:.{digits}f}{unit}" if v is not None else ""))
        return hbar_chart(items, better=better)

    scope = scope_of(single)
    mem_hint = "エンジンのプロセスのみ" if scope == "process" else "PC 全体の使用量"
    max_runs = max((len(runs_of(single, b)) for b in backends), default=0)
    per_run = line_chart(
        [
            (label_of(b), color_of(b, i), [num(r.get("elapsed_sec")) if r.get("success") else None for r in runs_of(single, b)])
            for i, b in enumerate(backends)
        ],
        [f"#{k + 1}" for k in range(max_runs)],
        "s",
        width=1140,
        height=280,
    )
    return f"""
<div class="cards">
  <div class="card"><h3>生成時間（ウォーム平均）<small>短いほど速い</small></h3>{bars("warm_avg_sec", " 秒", 2, "low")}</div>
  <div class="card"><h3>リアルタイム比<small>音声長 ÷ 生成時間・大きいほど速い</small></h3>{bars("avg_rtf", " 倍", 1, "high", lambda v: 1 / v if v > 0 else None)}</div>
  <div class="card"><h3>処理速度<small>1 秒あたりの文字数</small></h3>{bars("chars_per_sec", " 字/秒", 1, "high")}</div>
  <div class="card"><h3>VRAM 使用量<small>ピーク・{mem_hint}・小さいほど軽い</small></h3>{bars("avg_peak_vram_gb", " GB", 2, "low")}</div>
  <div class="card"><h3>RAM 使用量<small>ピーク・物理メモリ・{mem_hint}</small></h3>{bars("avg_peak_ram_gb", " GB", 2, "low")}</div>
  <div class="card"><h3>合成中の VRAM 増加<small>合成直前からの増え幅</small></h3>{bars("avg_vram_delta_gb", " GB", 2, "low")}</div>
  <div class="card wide"><h3>試行ごとの生成時間<small>ばらつき・初回の遅さを確認</small></h3>{legend(backends)}{per_run}</div>
</div>"""


def scaling_section(scaling: List[Dict[str, Any]]) -> str:
    if not scaling:
        return ""
    backends: List[str] = []
    for item in scaling:
        for b in backends_of(item):
            if b not in backends:
                backends.append(b)
    cats = [str(item.get("suite_name", "")).replace("Scale: ", "").split(" ")[0] for item in scaling]
    lens = [item.get("input_conditions", {}).get("text_length", 0) for item in scaling]
    cats = [f"{c} {n}字" for c, n in zip(cats, lens)]
    time_series = [(label_of(b), color_of(b, i), [num(summary_of(it, b).get("warm_avg_sec")) for it in scaling]) for i, b in enumerate(backends)]
    cps_series = [(label_of(b), color_of(b, i), [num(summary_of(it, b).get("chars_per_sec")) for it in scaling]) for i, b in enumerate(backends)]
    rtf_series = [
        (label_of(b), color_of(b, i), [realtime_factor(summary_of(it, b).get("avg_rtf")) for it in scaling])
        for i, b in enumerate(backends)
    ]
    rows = []
    for it, cat in zip(scaling, cats):
        for i, b in enumerate(backends):
            s = summary_of(it, b)
            rt = realtime_factor(s.get("avg_rtf"))
            rows.append(
                f'<tr><td>{esc(cat)}</td><td><b style="color:{color_of(b, i)}">{esc(label_of(b))}</b></td>'
                f'<td>{s.get("successful_runs", 0)}/{s.get("total_runs", 0)}</td>'
                f'<td>{fmt(s.get("warm_avg_sec"), 3)}</td><td>{fmt(s.get("avg_audio_duration_sec"), 2)}</td>'
                f'<td>{fmt(s.get("avg_rtf"), 3)}</td><td>{"×" + format(rt, ".1f") if rt else "—"}</td>'
                f'<td>{fmt(s.get("chars_per_sec"), 1)}</td><td>{fmt(s.get("avg_peak_vram_gb"), 2)}</td></tr>'
            )
    return f"""
<section>
  <h2><span>02</span>テキストの長さと速度</h2>
  <p class="lead">短文から長文まで 4 段階。長くなっても速度が落ちないかを見ます。</p>
  {legend(backends)}
  <div class="cards">
    <div class="card"><h3>生成時間<small>秒・短いほど速い</small></h3>{grouped_bar_chart(cats, time_series, "s")}</div>
    <div class="card"><h3>リアルタイム比<small>倍・大きいほど速い</small></h3>{grouped_bar_chart(cats, rtf_series, "×", digits=1)}</div>
    <div class="card wide"><h3>処理速度<small>字/秒・大きいほど速い</small></h3>{grouped_bar_chart(cats, cps_series, "", width=1140, digits=1)}</div>
  </div>
  <div class="scroll"><table class="grid"><thead><tr><th>長さ</th><th>エンジン</th><th>成功</th><th>生成時間 s</th><th>音声長 s</th><th>RTF</th><th>リアルタイム比</th><th>字/秒</th><th>ピークVRAM GB</th></tr></thead>
  <tbody>{"".join(rows)}</tbody></table></div>
</section>"""


def leak_section(leak: Dict[str, Any], html_path: Path) -> str:
    if not leak:
        return ""
    backends = backends_of(leak)
    scope = scope_of(leak)
    max_runs = max((len(runs_of(leak, b)) for b in backends), default=0)
    labels = [f"#{k + 1}" for k in range(max_runs)]

    def series(field: str, scale: float = 1.0):
        out = []
        for i, b in enumerate(backends):
            vals = []
            for r in runs_of(leak, b):
                v = num((r.get("mem_profile") or {}).get(field)) if r.get("success") else None
                vals.append(v * scale if v is not None else None)
            out.append((label_of(b), color_of(b, i), vals))
        return out

    verdicts = "".join(
        '<div class="verdict"><b style="color:{c}">{n}</b><span class="pill {cls}">{t}</span>'
        '<small>VRAM {v} / RAM {r}</small></div>'.format(
            c=color_of(b, i), n=esc(label_of(b)),
            t=leak_label(summary_of(leak, b).get("leak_diagnosis"), scope)[0], cls=leak_label(summary_of(leak, b).get("leak_diagnosis"), scope)[1],
            v=fmt(summary_of(leak, b).get("vram_drift_mb_per_run"), 1, " MB/回", signed=True),
            r=fmt(summary_of(leak, b).get("ram_drift_mb_per_run"), 1, " MB/回", signed=True),
        )
        for i, b in enumerate(backends)
    )
    return f"""
<section>
  <h2><span>03</span>連続稼働とメモリ</h2>
  <p class="lead">同じ文を連続で合成し、合成後に残るメモリが増え続けないかを確認します。VRAM 15 MB/回・RAM 25 MB/回を超える増加で警告します。
  {esc(scope_note(scope))}</p>
  <div class="verdicts">{verdicts}</div>
  {legend(backends)}
  <div class="cards">
    <div class="card"><h3>合成後に残った VRAM<small>GB・横ばいなら正常</small></h3>{line_chart(series("residual_vram_gb"), labels, "", digits=2)}</div>
    <div class="card"><h3>合成後に残った RAM<small>GB・横ばいなら正常</small></h3>{line_chart(series("residual_ram_gb"), labels, "", digits=2)}</div>
    <div class="card wide"><h3>試行ごとの生成時間<small>秒・後半に遅くならないか</small></h3>{line_chart([(n, c, [v for v in vs]) for n, c, vs in [(label_of(b), color_of(b, i), [num(r.get("elapsed_sec")) if r.get("success") else None for r in runs_of(leak, b)]) for i, b in enumerate(backends)]], labels, "s", width=1140, height=280)}</div>
  </div>
  <details><summary>連続稼働テストの全試行</summary>{summary_table(leak)}{runs_table(leak, html_path)}</details>
</section>"""


def determinism_section(det: Dict[str, Any]) -> str:
    if not det:
        return ""
    cards = []
    for i, (b, d) in enumerate(det.items()):
        if not d.get("tested", True) or d.get("hash1") is None:
            pill = '<span class="pill muted">判定不能（合成に失敗）</span>'
        elif d.get("deterministic_match"):
            pill = '<span class="pill good">完全一致</span>'
        else:
            pill = '<span class="pill warn">不一致</span>'
        cards.append(
            f'<div class="card"><h3 style="color:{color_of(b, i)}">{esc(label_of(b))}</h3>{pill}'
            + kv_table([
                ("Seed", d.get("seed")),
                ("1 回目のハッシュ", d.get("hash1")),
                ("2 回目のハッシュ", d.get("hash2")),
                ("生成時間", f"{fmt(d.get('r1_elapsed_sec'), 2)} s / {fmt(d.get('r2_elapsed_sec'), 2)} s"),
            ])
            + "</div>"
        )
    return f"""
<section>
  <h2><span>04</span>同じ Seed での再現性</h2>
  <p class="lead">Seed を固定して 2 回合成し、出力 WAV がバイト単位で一致するかを調べます。</p>
  <div class="cards">{"".join(cards)}</div>
</section>"""


# ==============================================================================
# Page shell
# ==============================================================================

CSS = """
:root{--bg:#07090E;--panel:#10141E;--panel2:#161B28;--line:#232938;--text:#E8ECF5;--mute:#8A93A8;--lime:#C6F432;--good:#3DDC97;--bad:#FF5C6C;--warn:#FFB547}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font-family:%FONT%;line-height:1.6}
main{max-width:1240px;margin:0 auto;padding:28px 16px 80px}
header.top{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-bottom:18px}
header.top h1{margin:0;font-size:22px;letter-spacing:.02em}
header.top p{margin:2px 0 0;color:var(--mute);font-size:13px}
.hero{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:14px}
.hero svg{display:block;width:100%;height:auto;border-radius:12px}
.toolbar{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.toolbar button{background:var(--lime);color:#0A0C12;border:0;border-radius:10px;padding:9px 16px;font-weight:800;font-size:13px;cursor:pointer;font-family:inherit}
.toolbar button.ghost{background:transparent;color:var(--text);border:1px solid var(--line)}
.toolbar span{color:var(--mute);font-size:12.5px;align-self:center}
section{margin-top:40px}
h2{font-size:20px;margin:0 0 6px;display:flex;align-items:center;gap:10px}
h2 span{font-size:12px;color:#0A0C12;background:var(--lime);border-radius:6px;padding:2px 7px;font-weight:800}
h3{font-size:14.5px;margin:0 0 10px;display:flex;flex-wrap:wrap;align-items:baseline;gap:8px}
h3 small{color:var(--mute);font-weight:500;font-size:12px}
.lead{color:var(--mute);font-size:13.5px;margin:0 0 14px}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px;min-width:0}
.card.wide{grid-column:1/-1}
.chart{width:100%;height:auto;display:block}
.empty-chart{color:var(--mute);font-size:13px;padding:30px 0;text-align:center}
.legend{display:flex;gap:16px;font-size:13px;color:var(--mute);margin:4px 0 10px;flex-wrap:wrap}
.legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:14px}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px 16px}
.kpi b{display:block;font-size:26px;line-height:1.2}
.kpi small{color:var(--mute);font-size:12px}
table{border-collapse:collapse;width:100%;font-size:13px}
.grid th,.grid td{border-bottom:1px solid var(--line);padding:8px 10px;text-align:right;white-space:nowrap}
.grid th:first-child,.grid td:first-child{text-align:left}
.grid thead th{color:var(--mute);font-weight:600;font-size:12px;position:sticky;top:0;background:var(--panel2)}
.grid tbody th{text-align:left;color:var(--mute);font-weight:500}
.grid td.best{color:var(--lime);font-weight:800}
.grid td.best::after{content:" ★";font-size:11px}
.grid td.err{text-align:left;white-space:normal;color:var(--bad);font-size:12px;min-width:180px}
.grid audio{height:30px;width:200px}
.runs td,.runs th{text-align:left}
.kv th{color:var(--mute);font-weight:500;text-align:left;padding:6px 12px 6px 0;vertical-align:top;white-space:nowrap;width:1%}
.kv td{padding:6px 0;word-break:break-all}
.scroll{overflow-x:auto;background:var(--panel);border:1px solid var(--line);border-radius:14px;margin-top:14px}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.two>div{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px;min-width:0}
.pill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;border:1px solid}
.pill.good{color:var(--good);border-color:rgba(61,220,151,.45);background:rgba(61,220,151,.1)}
.pill.bad{color:var(--bad);border-color:rgba(255,92,108,.45);background:rgba(255,92,108,.1)}
.pill.warn{color:var(--warn);border-color:rgba(255,181,71,.45);background:rgba(255,181,71,.1)}
.pill.muted{color:var(--mute);border-color:var(--line)}
.verdicts{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.verdict{display:flex;align-items:center;gap:10px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:10px 14px}
.verdict small{color:var(--mute)}
details{margin-top:14px}
summary{cursor:pointer;color:var(--mute);font-size:13.5px;padding:6px 0}
.samples{display:flex;gap:14px;flex-wrap:wrap}
.samples .card{flex:1 1 300px}
.samples audio{width:100%;margin-top:6px}
footer{margin-top:48px;color:var(--mute);font-size:12px;text-align:center}
@media (max-width:820px){.cards,.two{grid-template-columns:1fr}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
""".replace("%FONT%", FONT_STACK)

SCRIPT = """
(function(){
  const card = document.getElementById('share-card');
  const status = document.getElementById('share-status');
  function toPng(){
    return new Promise((resolve, reject) => {
      const xml = new XMLSerializer().serializeToString(card);
      const url = URL.createObjectURL(new Blob([xml], {type:'image/svg+xml;charset=utf-8'}));
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 2400; canvas.height = 1350;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 2400, 1350);
        URL.revokeObjectURL(url);
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('PNG 変換に失敗しました')), 'image/png');
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('画像の読み込みに失敗しました')); };
      img.src = url;
    });
  }
  function say(t){ if(status) status.textContent = t; }
  document.getElementById('save-png')?.addEventListener('click', async () => {
    try{
      const blob = await toPng();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = document.body.dataset.reportId + '_card.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      say('PNG を保存しました（2400×1350）');
    }catch(e){ say(String(e)); }
  });
  document.getElementById('copy-png')?.addEventListener('click', async () => {
    try{
      const blob = await toPng();
      await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
      say('画像をクリップボードにコピーしました。X の投稿欄に貼り付けできます');
    }catch(e){ say('コピーできませんでした。「PNG を保存」を使ってください'); }
  });
  document.getElementById('copy-text')?.addEventListener('click', async () => {
    try{ await navigator.clipboard.writeText(document.body.dataset.shareText); say('投稿文をコピーしました'); }
    catch(e){ say('コピーできませんでした'); }
  });
})();
"""


def share_text(single: Dict[str, Any], system_info: Dict[str, Any]) -> str:
    head = headline(single)
    lines = [f"Irodori-TTS ベンチマーク: {head['sub']}"]
    for b in backends_of(single):
        s = summary_of(single, b)
        rt = realtime_factor(s.get("avg_rtf"))
        if s.get("warm_avg_sec") is not None:
            lines.append(f"・{label_of(b)}: {fmt(s.get('warm_avg_sec'), 2)}秒 / リアルタイムの{rt:.1f}倍速" if rt else f"・{label_of(b)}: {fmt(s.get('warm_avg_sec'), 2)}秒")
    if system_info.get("gpu"):
        lines.append(f"GPU: {system_info['gpu']}")
    lines.append("#IrodoriTTS #speechcpp #音声合成")
    return "\n".join(lines)


def page(report_id: str, title: str, subtitle: str, card_svg: str, share: str, body: str, footer_note: str = "") -> str:
    return f"""<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title><style>{CSS}</style></head>
<body data-report-id="{esc(report_id)}" data-share-text="{esc(share)}">
<main>
<header class="top"><div><h1>{esc(title)}</h1><p>{esc(subtitle)}</p></div><p>{esc(report_id)}</p></header>
<div class="hero">{card_svg}
  <div class="toolbar">
    <button id="save-png" type="button">PNG を保存</button>
    <button id="copy-png" class="ghost" type="button">画像をコピー</button>
    <button id="copy-text" class="ghost" type="button">投稿文をコピー</button>
    <span id="share-status">このカードは X の画像サイズ（16:9）です</span>
  </div>
</div>
{body}
<footer>Generated by tools/benchmark_backend.py · {esc(footer_note)}</footer>
</main><script>{SCRIPT}</script></body></html>"""


def sample_players(single: Dict[str, Any], html_path: Path) -> str:
    cards = []
    for i, b in enumerate(backends_of(single)):
        src = None
        for r in runs_of(single, b):
            if r.get("success"):
                src = rel_audio(r.get("audio_path"), html_path)
                if src:
                    break
        body = f'<audio controls preload="none" src="{esc(src)}"></audio>' if src else '<p class="lead">再生できる音声がありません</p>'
        cards.append(f'<div class="card"><h3 style="color:{color_of(b, i)}">{esc(label_of(b))}</h3>{body}</div>')
    return f'<div class="samples">{"".join(cards)}</div>' if cards else ""


def failures_note(single: Dict[str, Any]) -> str:
    notes = []
    for b in backends_of(single):
        s = summary_of(single, b)
        if s.get("total_runs") and not s.get("successful_runs"):
            errors = {str(r.get("error")) for r in runs_of(single, b) if r.get("error")}
            notes.append(f"<li><b>{esc(label_of(b))}</b>: 全試行が失敗 — {esc(' / '.join(sorted(errors))[:300])}</li>")
    return f'<div class="panel" style="border-color:rgba(255,92,108,.5)"><ul style="margin:0;padding-left:18px">{"".join(notes)}</ul></div>' if notes else ""


# ==============================================================================
# Public renderers
# ==============================================================================

def generate_html_report(results: Dict[str, Any], html_path: Path) -> Path:
    """One benchmark run (one text, N runs per backend)."""
    system_info = results.get("system_info") or {}
    ts = results.get("timestamp", "")
    card = share_card_svg(results, system_info, ts)
    body = f"""
{failures_note(results)}
<section>
  <h2><span>01</span>速度の比較</h2>
  <p class="lead">{esc(results.get("suite_name", ""))}。ウォームアップ後の本測定の結果です。★ は各指標で最も良い値です。</p>
  {speed_charts(results)}
</section>
<section>
  <h2><span>02</span>指標の一覧</h2>
  <div class="scroll">{summary_table(results)}</div>
</section>
<section>
  <h2><span>03</span>出力音声</h2>
  {sample_players(results, html_path)}
</section>
<section>
  <h2><span>04</span>全試行の記録</h2>
  {runs_table(results, html_path)}
</section>
<section>
  <h2><span>05</span>条件と環境</h2>
  {conditions_block(results, system_info)}
</section>"""
    doc = page(results.get("benchmark_id", "benchmark"), "Irodori-TTS エンジン ベンチマーク",
               f"{results.get('suite_name', '')} · {ts[:19].replace('T', ' ')}", card, share_text(results, system_info), body,
               scope_note(scope_of(results)))
    html_path.write_text(doc, encoding="utf-8")
    return html_path


def generate_full_suite_html(suite: Dict[str, Any], html_path: Path) -> Path:
    """All four phases on one page."""
    p1 = suite.get("phase1_standard") or {}
    p2 = suite.get("phase2_scaling") or []
    p3 = suite.get("phase3_leak") or {}
    p4 = suite.get("phase4_determinism") or {}
    system_info = suite.get("system_info") or p1.get("system_info") or {}
    ts = suite.get("timestamp", "")

    extra: List[Tuple[str, str, str]] = []
    # The card verdict uses VRAM drift only: RAM is PC-wide and moves with browsers and other apps
    # PC-wide RAM moves with browsers and other apps, so it only counts when measured per process
    use_ram = scope_of(p3) == "process"
    drifts = []
    for b in backends_of(p3):
        s3 = summary_of(p3, b)
        v = num(s3.get("vram_drift_mb_per_run"))
        if v is not None:
            drifts.append(v <= VRAM_DRIFT_LIMIT_MB)
        r = num(s3.get("ram_drift_mb_per_run"))
        if use_ram and r is not None:
            drifts.append(r <= RAM_DRIFT_LIMIT_MB)
    if drifts:
        ok = all(drifts)
        extra.append(("メモリリーク" if use_ram else "VRAM リーク", "なし" if ok else "要確認", "#3DDC97" if ok else "#FFB547"))
    det_tested = [d for d in p4.values() if d.get("tested", True) and d.get("hash1")]
    if det_tested:
        all_match = all(d.get("deterministic_match") for d in det_tested)
        extra.append(("同一 Seed 再現性", "完全一致" if all_match else "不一致あり", "#3DDC97" if all_match else "#FFB547"))
    # Keep the speed tiles first, then one verdict tile
    card = share_card_svg(p1, system_info, ts, extra_tiles=extra[:1])

    verdict_kpis = []
    for label, value, color in extra:
        verdict_kpis.append(f'<div class="kpi"><small>{esc(label)}</small><b style="color:{color}">{esc(value)}</b></div>')
    longest = p2[-1] if p2 else None
    if longest:
        for i, b in enumerate(backends_of(longest)):
            rt = realtime_factor(summary_of(longest, b).get("avg_rtf"))
            verdict_kpis.append(
                f'<div class="kpi"><small>最長文のリアルタイム比（{esc(label_of(b))}）</small>'
                f'<b style="color:{color_of(b, i)}">{"×" + format(rt, ".1f") if rt else "—"}</b></div>'
            )

    body = f"""
<div class="kpis">{"".join(verdict_kpis[:4])}</div>
{failures_note(p1)}
<section>
  <h2><span>01</span>標準性能</h2>
  <p class="lead">通常の長さの文で、ウォームアップ後に繰り返し計測した結果です。★ は各指標で最も良い値です。</p>
  {speed_charts(p1)}
  <div class="scroll">{summary_table(p1)}</div>
  <h3 style="margin-top:18px">出力音声</h3>
  {sample_players(p1, html_path)}
  <details><summary>標準性能テストの全試行</summary>{runs_table(p1, html_path)}</details>
</section>
{scaling_section(p2)}
{leak_section(p3, html_path)}
{determinism_section(p4)}
<section>
  <h2><span>05</span>条件と環境</h2>
  {conditions_block(p1, system_info)}
</section>"""
    doc = page(suite.get("suite_id", "full_suite"), "Irodori-TTS エンジン総合ベンチマーク",
               f"標準性能・長さ別・連続稼働・再現性 · {ts[:19].replace('T', ' ')}", card, share_text(p1, system_info), body,
               scope_note(scope_of(p1)))
    html_path.write_text(doc, encoding="utf-8")
    return html_path


def main() -> None:
    """Re-render a report from its JSON: python tools/benchmark_report.py result.json [out.html]"""
    import sys

    if len(sys.argv) < 2:
        print("usage: python tools/benchmark_report.py <result.json> [out.html]")
        raise SystemExit(2)
    src = Path(sys.argv[1])
    data = json.loads(src.read_text(encoding="utf-8"))
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else src.with_suffix(".html")
    if "phase1_standard" in data:
        generate_full_suite_html(data, out)
    else:
        generate_html_report(data, out)
    print(out)


if __name__ == "__main__":
    main()
