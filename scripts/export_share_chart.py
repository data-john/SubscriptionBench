#!/usr/bin/env python3
"""Generate a high-definition 16:9 publication PNG of the Antigravity Pareto chart.

Outputs:
  - artifacts/reports/antigravity_pareto_hd.png (2400x1350 @ 300 DPI — Ko-fi gallery, Reddit, X, YT)
  - site/og-image.png (1200x675 @ 150 DPI — OpenGraph social card)
"""

from __future__ import annotations

import json
import math
from collections import defaultdict
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.ticker import FixedFormatter, FixedLocator

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "site" / "data" / "benchmark_data.json"
HD_OUT = ROOT / "artifacts" / "reports" / "antigravity_pareto_hd.png"
OG_OUT = ROOT / "site" / "og-image.png"

EFFORT_SHORT = {
    "low": "Low",
    "medium": "Med",
    "high": "High",
    "xhigh": "xHigh",
    "max": "Max",
}


def compute_pareto(points: list[dict]) -> list[dict]:
    """Upper-right convex hull in log-X space (matches site/app.js)."""
    valid = [
        p
        for p in points
        if p.get("tasks_per_month_primary")
        and p["tasks_per_month_primary"] > 0
        and p.get("aa_intelligence") is not None
    ]
    sorted_pts = sorted(
        valid,
        key=lambda p: (-p["tasks_per_month_primary"], -p["aa_intelligence"]),
    )
    non_dominated: list[dict] = []
    max_y = float("-inf")
    for p in sorted_pts:
        if p["aa_intelligence"] > max_y + 1e-9:
            non_dominated.append(p)
            max_y = p["aa_intelligence"]

    non_dominated.sort(key=lambda p: p["tasks_per_month_primary"])
    hull: list[dict] = []
    for p in non_dominated:
        x = math.log(p["tasks_per_month_primary"])
        y = p["aa_intelligence"]
        while len(hull) >= 2:
            a, b = hull[-2], hull[-1]
            x1, y1 = math.log(a["tasks_per_month_primary"]), a["aa_intelligence"]
            x2, y2 = math.log(b["tasks_per_month_primary"]), b["aa_intelligence"]
            if (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1) >= -1e-9:
                hull.pop()
            else:
                break
        hull.append(p)
    return hull


def render_chart(data: dict, out_path: Path, dpi: int) -> None:
    plt.rcParams.update(
        {
            "font.family": "DejaVu Sans",
            "axes.edgecolor": "#cbd5e1",
            "axes.linewidth": 0.9,
        }
    )

    fig, ax = plt.subplots(figsize=(8.0, 4.5), dpi=dpi)
    fig.patch.set_facecolor("#ffffff")
    ax.set_facecolor("#f8fafc")

    # Current Antigravity models only (exclude Codex Free and legacy Nov 7 era)
    pts = [
        p
        for p in data["projections"]
        if p["weekly_bucket"] != "codex-30d" and p.get("era") != "nov7"
    ]

    # Group by family
    families: dict[str, list[dict]] = defaultdict(list)
    for p in pts:
        families[p["family_key"]].append(p)

    # Order legend cleanly
    family_order = [
        "gemini-4-neon@gemini-weekly",
        "gemini-helium@gemini-weekly",
        "gemini-4-hydrogen@gemini-weekly",
        "gemini-4-carbon@gemini-weekly",
        "gemini-pro-orchestrator-neon@gemini-weekly",
        "claude-opus-5-5@3p-weekly",
        "claude-sonnet-5-5@3p-weekly",
    ]
    featured_families = {
        "gemini-4-neon@gemini-weekly",
        "gemini-helium@gemini-weekly",
    }

    # Plot Today's Pareto frontier (solid dark line)
    today_frontier = compute_pareto(pts)
    if len(today_frontier) >= 2:
        ax.plot(
            [p["tasks_per_month_primary"] for p in today_frontier],
            [p["aa_intelligence"] for p in today_frontier],
            color="#0f172a",
            linestyle="-",
            linewidth=2.2,
            alpha=0.92,
            zorder=3,
        )

    # Plot each model family curve + points
    legend_handles: list[Line2D] = []
    for fk in family_order:
        rows = families.get(fk)
        if not rows:
            continue
        rows = sorted(rows, key=lambda r: r["effort_order"])
        color = rows[0]["color"]
        label = rows[0]["family_label"]
        is_featured = fk in featured_families
        line_w = 2.0 if is_featured else 1.4
        line_alpha = 0.88 if is_featured else 0.58
        pt_alpha = 0.98 if is_featured else 0.78
        z_base = 5 if is_featured else 3

        if len(rows) > 1:
            ax.plot(
                [r["tasks_per_month_primary"] for r in rows],
                [r["aa_intelligence"] for r in rows],
                color=color,
                linewidth=line_w,
                alpha=line_alpha,
                zorder=z_base,
            )

        measured = [r for r in rows if r["measured"]]
        scaled = [r for r in rows if not r["measured"]]

        if measured:
            ax.scatter(
                [r["tasks_per_month_primary"] for r in measured],
                [r["aa_intelligence"] for r in measured],
                s=54 if is_featured else 42,
                color=color,
                edgecolors="#ffffff",
                linewidths=1.1,
                alpha=pt_alpha,
                zorder=z_base + 2,
            )
        if scaled:
            ax.scatter(
                [r["tasks_per_month_primary"] for r in scaled],
                [r["aa_intelligence"] for r in scaled],
                s=46 if is_featured else 36,
                facecolors="#ffffff",
                edgecolors=color,
                linewidths=1.8 if is_featured else 1.4,
                alpha=pt_alpha,
                zorder=z_base + 1,
            )

        legend_handles.append(
            Line2D(
                [0],
                [0],
                marker="o",
                color=color,
                label=label,
                markersize=5.8,
                linewidth=line_w,
                markeredgecolor="#ffffff",
                markeredgewidth=0.6,
            )
        )

    # Crisp non-overlapping labels on Pareto frontier + key Helium/Hydrogen highlights
    pts_by_id = {p["id"]: p for p in pts}

    frontier_annotations = {
        "gemini-4-neon@gemini-weekly:xhigh": ("Neon xHigh", (7, 5), "left", "bottom", False),
        "gemini-4-neon@gemini-weekly:high": ("Neon High", (8, 5), "left", "bottom", False),
        "gemini-4-neon@gemini-weekly:medium": ("Neon Med", (9, 5), "left", "bottom", False),
        "gemini-helium@gemini-weekly:low": ("Helium Low", (10, 9), "center", "bottom", True),
    }
    for p in today_frontier:
        if p["id"] not in frontier_annotations:
            continue
        short_name, (dx, dy), ha, va, multiline = frontier_annotations[p["id"]]
        tasks = round(p["tasks_per_month_primary"])
        label_text = (
            f"{short_name}\n({tasks:,}/mo)" if multiline else f"{short_name} ({tasks:,}/mo)"
        )
        ax.annotate(
            label_text,
            xy=(p["tasks_per_month_primary"], p["aa_intelligence"]),
            xytext=(dx, dy),
            textcoords="offset points",
            ha=ha,
            va=va,
            fontsize=7.6,
            fontweight="bold",
            color="#0f172a",
            bbox=dict(
                boxstyle="round,pad=0.2",
                facecolor="#ffffff",
                edgecolor="none",
                alpha=0.88,
            ),
            zorder=9,
        )

    # Secondary callouts highlighting Helium Medium (measured), Helium xHigh & Hydrogen Low baseline
    extra_annotations = [
        (
            "gemini-helium@gemini-weekly:medium",
            "Helium Med",
            (11, 8),
            "left",
            "#0f766e",
            "bold",
            False,
        ),
        (
            "gemini-helium@gemini-weekly:xhigh",
            "Helium xHigh",
            (-16, -48),
            "center",
            "#0f766e",
            "semibold",
            True,
        ),
        (
            "gemini-4-hydrogen@gemini-weekly:low",
            "Hydrogen Low",
            (-9, -2),
            "right",
            "#475569",
            "normal",
            False,
        ),
    ]
    for pid, short_name, (dx, dy), ha, txt_color, weight, use_arrow in extra_annotations:
        p = pts_by_id.get(pid)
        if not p:
            continue
        tasks = round(p["tasks_per_month_primary"])
        arrow_kw = (
            dict(
                arrowprops=dict(
                    arrowstyle="-",
                    color="#0d9488",
                    lw=0.9,
                    alpha=0.65,
                    shrinkA=2,
                    shrinkB=4,
                )
            )
            if use_arrow
            else {}
        )
        ax.annotate(
            f"{short_name} ({tasks:,}/mo)",
            xy=(p["tasks_per_month_primary"], p["aa_intelligence"]),
            xytext=(dx, dy),
            textcoords="offset points",
            ha=ha,
            va="center",
            fontsize=7.2,
            fontweight=weight,
            color=txt_color,
            bbox=dict(
                boxstyle="round,pad=0.18",
                facecolor="#ffffff",
                edgecolor="none",
                alpha=0.86,
            ),
            zorder=8,
            **arrow_kw,
        )

    # Axes & Grid
    ax.set_xscale("log")
    ax.set_xlim(1.25, 3600)
    ax.set_ylim(18.0, 63.5)

    xticks = [2, 5, 10, 25, 50, 100, 250, 500, 1000, 2000]
    ax.xaxis.set_major_locator(FixedLocator(xticks))
    tick_labels = [f"{t:,}" if t >= 1000 else str(t) for t in xticks]
    ax.xaxis.set_major_formatter(FixedFormatter(tick_labels))
    ax.xaxis.set_minor_locator(FixedLocator([]))

    ax.grid(True, which="major", color="#e2e8f0", linewidth=0.8, zorder=1)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)

    ax.tick_params(axis="both", labelsize=8.3, colors="#475569")
    ax.set_xlabel(
        "Estimated Tasks per Month (Google AI Pro · Log Scale)",
        fontsize=9.2,
        fontweight="semibold",
        color="#334155",
        labelpad=7,
    )
    ax.set_ylabel(
        "Intelligence Score (Artificial Analysis v5)",
        fontsize=9.2,
        fontweight="semibold",
        color="#334155",
        labelpad=7,
    )

    # Title & Subtitle
    fig.text(
        0.075,
        0.935,
        "Google AI Pro Antigravity: Intelligence vs. Monthly Capacity",
        fontsize=12.8,
        fontweight="bold",
        color="#0f172a",
    )
    fig.text(
        0.075,
        0.888,
        (
            "Gemini Helium hits 1,995 tasks/mo (Low) & 460/mo (Med) "
            "while Neon still leads frontier tiers  ·  Dec 18, 2026"
        ),
        fontsize=8.1,
        color="#475569",
    )

    # Legend (compact 2-column box in lower-left, clear of Claude curves)
    legend_handles.append(Line2D([0], [0], color="#0f172a", linewidth=2.1, label="Pareto Frontier"))
    ax.legend(
        handles=legend_handles,
        loc="lower left",
        ncol=2,
        frameon=True,
        facecolor="#ffffff",
        edgecolor="#e2e8f0",
        framealpha=0.95,
        fontsize=6.5,
        handlelength=1.4,
        handletextpad=0.5,
        columnspacing=0.85,
        borderpad=0.42,
        borderaxespad=0.45,
        labelspacing=0.35,
    )

    # Footer watermark / metadata
    fig.text(
        0.075,
        0.022,
        (
            "SubscriptionBench  ·  data-john.github.io/SubscriptionBench  ·  "
            "Filled = directly measured, hollow = effort-scaled"
        ),
        fontsize=7.1,
        color="#64748b",
    )

    fig.subplots_adjust(left=0.095, right=0.968, top=0.84, bottom=0.165)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=dpi, facecolor="#ffffff")
    plt.close(fig)
    print(f"Saved {out_path} ({dpi} DPI)")


def main() -> None:
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    render_chart(data, HD_OUT, dpi=300)
    render_chart(data, OG_OUT, dpi=150)


if __name__ == "__main__":
    main()
