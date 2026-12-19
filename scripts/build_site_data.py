#!/usr/bin/env python3
"""Build static JSON data bundle for the SubscriptionBench GitHub Pages site.

Reads the latest CSV reports from artifacts/reports/ and outputs
site/data/benchmark_data.json so the static web app can run with zero backend.
"""

from __future__ import annotations

import csv
import json
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPORTS_DIR = ROOT / "artifacts" / "reports"
OUT_PATH = ROOT / "site" / "data" / "benchmark_data.json"

NOV7_FAMILIES = {
    "gemini-3.8-flash@gemini-weekly",
    "gemini-4-argon@gemini-argon-wtu-weekly",
}

POOL_META = {
    "gemini-weekly": {
        "label": "Gemini Weekly (Primary)",
        "short_label": "gemini-weekly",
        "subscription": "Google AI Pro ($19.99/mo)",
        "subscription_price_usd": 19.99,
        "provider": "Google Antigravity",
        "description": (
            "Shared weekly quota pool for Gemini Helium, Gemini 4 Neon, Orchestrator (Neon), "
            "Gemini 4 Carbon, Gemini 4 Hydrogen, and legacy Gemini 3.8 Flash."
        ),
    },
    "gemini-argon-wtu-weekly": {
        "label": "Gemini Argon Weekly (Legacy)",
        "short_label": "argon-weekly",
        "subscription": "Google AI Pro ($19.99/mo)",
        "subscription_price_usd": 19.99,
        "provider": "Google Antigravity",
        "description": "Separate weekly pool used by Gemini 4 Argon during the Nov 7 baseline.",
    },
    "3p-weekly": {
        "label": "3rd-Party Weekly (Claude Bonus)",
        "short_label": "3p-weekly",
        "subscription": "Google AI Pro ($19.99/mo)",
        "subscription_price_usd": 19.99,
        "provider": "Google Antigravity (3P)",
        "description": (
            "Separate weekly bonus pool for Anthropic Claude Sonnet 5.5 and Opus 5.5 "
            "(~$20/mo implied API value)."
        ),
    },
    "codex-30d": {
        "label": "Codex 30-Day (Free Tier)",
        "short_label": "codex-30d",
        "subscription": "Codex Free ($0/mo)",
        "subscription_price_usd": 0.0,
        "provider": "OpenAI Codex (Free)",
        "description": "30-day free-tier baseline for GPT-6 Luna (1% integer quota increments).",
    },
}

FAMILY_COLORS = {
    "gemini-4-neon@gemini-weekly": "#2563eb",
    "gemini-pro-orchestrator-neon@gemini-weekly": "#9333ea",
    "gemini-4-carbon@gemini-weekly": "#e11d48",
    "gemini-helium@gemini-weekly": "#0d9488",
    "gemini-4-hydrogen@gemini-weekly": "#0891b2",
    "gemini-4-argon@gemini-argon-wtu-weekly": "#7c3aed",
    "gemini-3.8-flash@gemini-weekly": "#64748b",
    "claude-opus-5-5@3p-weekly": "#d97706",
    "claude-sonnet-5-5@3p-weekly": "#ea580c",
    "gpt-6-luna@codex-30d": "#16a34a",
}

EFFORT_ORDER = {
    "non-reasoning": 0,
    "low": 1,
    "medium": 2,
    "high": 3,
    "xhigh": 4,
    "max": 5,
}


def _float(val: str | None) -> float | None:
    if val is None or val == "":
        return None
    return float(val)


def _int(val: str | None) -> int | None:
    if val is None or val == "":
        return None
    return int(float(val))


def _bool(val: str | None) -> bool:
    return str(val).strip().lower() in {"true", "1", "yes"}


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def main() -> None:
    measured_rows = read_csv(REPORTS_DIR / "aa_projections.csv")
    effort_rows = read_csv(REPORTS_DIR / "aa_effort_projections.csv")
    token_rows = read_csv(REPORTS_DIR / "aa_token_weighted_projections.csv")

    measured_by_cycle_config: dict[tuple[int, str], dict] = {}
    measured_clean: list[dict] = []

    for r in measured_rows:
        cycle_id = int(r["cycle_id"])
        pool = r["weekly_bucket"]
        implied_mo = _float(r["implied_pool_usd_per_month"])
        if implied_mo is None:
            continue
        sub_price = POOL_META.get(pool, {}).get("subscription_price_usd", 0.0)
        multiplier = (implied_mo / sub_price) if sub_price > 0 else None
        era = "nov7" if cycle_id <= 4 else "current"
        item = {
            "cycle_id": cycle_id,
            "date": r["cycle_started_at"][:10],
            "cycle_started_at": r["cycle_started_at"],
            "config_label": r["config_label"],
            "model_id": r["model_id"],
            "effort": r["effort"],
            "agent": r["agent"],
            "weekly_bucket": pool,
            "era": era,
            "resolved_valid": _int(r["resolved_valid"]),
            "attempted_valid": _int(r["attempted_valid"]),
            "weekly_burn_pp": _float(r["weekly_burn_pp"]),
            "uncached_input_tokens": _int(r["uncached_input_tokens"]),
            "cache_read_tokens": _int(r["cache_read_tokens"]),
            "cache_write_tokens": _int(r["cache_write_tokens"]),
            "output_tokens": _int(r["output_tokens"]),
            "aa_slug": r["aa_slug"],
            "aa_name": r["aa_name"],
            "aa_intelligence": _float(r["aa_intelligence"]),
            "aa_ii_cost_per_task": _float(r["aa_ii_cost_per_task"]),
            "aa_price_1m_in": _float(r["aa_price_1m_in"]),
            "aa_price_1m_out": _float(r["aa_price_1m_out"]),
            "aa_price_1m_cache": _float(r["aa_price_1m_cache"]),
            "api_cost_usd": _float(r["api_cost_usd"]),
            "implied_pool_usd_per_week": _float(r["implied_pool_usd_per_week"]),
            "implied_pool_usd_per_month": implied_mo,
            "implied_pool_se_pct": _float(r["implied_pool_se_pct"]),
            "implied_pool_ci_low": _float(r["implied_pool_ci_low"]),
            "implied_pool_ci_high": _float(r["implied_pool_ci_high"]),
            "api_multiplier": round(multiplier, 2) if multiplier is not None else None,
            "tasks_per_month_attempted": _float(r["tasks_per_month_attempted"]),
            "tasks_mo_ci_low": _float(r["tasks_mo_ci_low"]),
            "tasks_mo_ci_high": _float(r["tasks_mo_ci_high"]),
        }
        measured_clean.append(item)
        measured_by_cycle_config[(cycle_id, r["config_label"])] = item

    token_by_key: dict[tuple[str, str], dict] = {}
    for r in token_rows:
        token_by_key[(r["family_key"], r["effort"])] = {
            "weight_source": r["weight_source"],
            "w_in_pp_per_1m": _float(r["w_in_pp_per_1m"]),
            "w_cache_pp_per_1m": _float(r["w_cache_pp_per_1m"]),
            "w_out_pp_per_1m": _float(r["w_out_pp_per_1m"]),
            "uncached_in_tokens_per_task": _float(r["uncached_in_tokens_per_task"]),
            "cache_read_tokens_per_task": _float(r["cache_read_tokens_per_task"]),
            "output_tokens_per_task": _float(r["output_tokens_per_task"]),
            "burn_per_task_wk_pp": _float(r["burn_per_task_wk_pp"]),
            "token_weighted_tasks_per_month": _float(r["token_weighted_tasks_per_month"]),
            "harness_ratio_subbench_over_token": _float(r["harness_ratio_subbench_over_token"]),
        }

    projections: list[dict] = []
    for r in effort_rows:
        fk = r["family_key"]
        effort = r["effort"]
        source_cycle = int(r["source_cycle_id"])
        source_cfg = r["source_config_label"]
        source_m = measured_by_cycle_config.get((source_cycle, source_cfg), {})
        tok = token_by_key.get((fk, effort), {})
        era = "nov7" if fk in NOV7_FAMILIES else "current"
        implied_mo = source_m.get("implied_pool_usd_per_month")
        sub_price = POOL_META.get(r["weekly_bucket"], {}).get("subscription_price_usd", 0.0)
        multiplier = (implied_mo / sub_price) if (implied_mo and sub_price > 0) else None

        projections.append(
            {
                "id": f"{fk}:{effort}",
                "family_key": fk,
                "family_label": r["family_label"],
                "effort": effort,
                "effort_order": EFFORT_ORDER.get(effort, 99),
                "display_name": f"{r['family_label']} ({effort})",
                "aa_slug": r["aa_slug"],
                "aa_name": r["aa_name"],
                "weekly_bucket": r["weekly_bucket"],
                "era": era,
                "color": FAMILY_COLORS.get(fk, "#475569"),
                "measured": _bool(r["measured"]),
                "source_cycle_id": source_cycle,
                "source_config_label": source_cfg,
                "source_date": source_m.get("date"),
                "aa_intelligence": _float(r["aa_intelligence"]),
                "aa_ii_cost_per_task": _float(r["aa_ii_cost_per_task"]),
                "tasks_per_month_primary": _float(r["tasks_per_month_attempted"]),
                "tasks_mo_ci_low": _float(r["tasks_mo_ci_low"]),
                "tasks_mo_ci_high": _float(r["tasks_mo_ci_high"]),
                "measured_resolve_rate": _float(r["measured_resolve_rate"]),
                "implied_pool_usd_per_month": implied_mo,
                "implied_pool_ci_low": source_m.get("implied_pool_ci_low"),
                "implied_pool_ci_high": source_m.get("implied_pool_ci_high"),
                "api_multiplier": round(multiplier, 2) if multiplier is not None else None,
                "aa_price_1m_in": source_m.get("aa_price_1m_in"),
                "aa_price_1m_out": source_m.get("aa_price_1m_out"),
                "aa_price_1m_cache": source_m.get("aa_price_1m_cache"),
                "token_weighted_tasks_per_month": tok.get("token_weighted_tasks_per_month"),
                "weight_source": tok.get("weight_source"),
                "burn_per_task_wk_pp": tok.get("burn_per_task_wk_pp"),
                "harness_ratio": tok.get("harness_ratio_subbench_over_token"),
                "uncached_in_tokens_per_task": tok.get("uncached_in_tokens_per_task"),
                "cache_read_tokens_per_task": tok.get("cache_read_tokens_per_task"),
                "output_tokens_per_task": tok.get("output_tokens_per_task"),
            }
        )

    # Impute Dec 2026 values for stale Nov 2026 Gemini-weekly points using the
    # latest Dec 2026 measurements in the same family (or shared gemini-weekly pool).
    dec_family_src: dict[str, dict] = {}
    for p in projections:
        if (
            p["weekly_bucket"] == "gemini-weekly"
            and p["measured"]
            and (p["source_date"] or "") >= "2026-12-01"
        ):
            dec_family_src[p["family_key"]] = p

    dec_pool_vals = [
        p["implied_pool_usd_per_month"]
        for p in dec_family_src.values()
        if p["implied_pool_usd_per_month"]
    ]
    dec_pool_mean = (sum(dec_pool_vals) / len(dec_pool_vals)) if dec_pool_vals else None

    for p in projections:
        if p["weekly_bucket"] != "gemini-weekly" or p["era"] != "current":
            continue
        if (p["source_date"] or "") >= "2026-12-01":
            continue
        ref = dec_family_src.get(p["family_key"])
        target_pool = ref["implied_pool_usd_per_month"] if ref else dec_pool_mean
        if not target_pool or not p["aa_ii_cost_per_task"]:
            continue
        sub_price = POOL_META.get(p["weekly_bucket"], {}).get("subscription_price_usd", 0.0)
        p["measured"] = False
        p["source_cycle_id"] = ref["source_cycle_id"] if ref else p["source_cycle_id"]
        p["source_config_label"] = ref["source_config_label"] if ref else p["source_config_label"]
        p["source_date"] = ref["source_date"] if ref else "2026-12-13"
        p["implied_pool_usd_per_month"] = target_pool
        p["implied_pool_ci_low"] = ref["implied_pool_ci_low"] if ref else None
        p["implied_pool_ci_high"] = ref["implied_pool_ci_high"] if ref else None
        p["api_multiplier"] = round(target_pool / sub_price, 2) if sub_price > 0 else None
        p["tasks_per_month_primary"] = target_pool / p["aa_ii_cost_per_task"]
        p["tasks_mo_ci_low"] = (
            (ref["implied_pool_ci_low"] / p["aa_ii_cost_per_task"])
            if (ref and ref["implied_pool_ci_low"])
            else None
        )
        p["tasks_mo_ci_high"] = (
            (ref["implied_pool_ci_high"] / p["aa_ii_cost_per_task"])
            if (ref and ref["implied_pool_ci_high"])
            else None
        )
        p["measured_resolve_rate"] = None

    # Add Orchestrator (Neon) from the latest valid cycle if not matched in AA
    orch_rows = [
        r
        for r in measured_rows
        if r["model_id"] == "gemini-pro-orchestrator-neon"
        and (_float(r["weekly_burn_pp"]) or 0.0) > 0
        and (_int(r["attempted_valid"]) or 0) > 0
    ]
    neon_ref = next(
        (
            p
            for p in projections
            if p["family_key"] == "gemini-4-neon@gemini-weekly" and p["effort"] == "medium"
        ),
        None,
    )
    if orch_rows and neon_ref is not None:
        r = orch_rows[-1]
        orch_cycle_id = int(r["cycle_id"])
        orch_burn_pp = float(r["weekly_burn_pp"])
        orch_attempted = int(r["attempted_valid"])
        orch_resolved = int(r["resolved_valid"])
        neon_src = measured_by_cycle_config.get(
            (neon_ref["source_cycle_id"], neon_ref["source_config_label"])
        )
        if neon_src and neon_src.get("weekly_burn_pp") and neon_src.get("attempted_valid"):
            neon_burn_per_task = neon_src["weekly_burn_pp"] / neon_src["attempted_valid"]
            orch_burn_per_task = orch_burn_pp / orch_attempted
            burn_ratio = orch_burn_per_task / neon_burn_per_task
            orch_tasks_mo = neon_ref["tasks_per_month_primary"] / burn_ratio
            orch_api_cost = (
                (int(r["uncached_input_tokens"]) / 1e6) * neon_ref["aa_price_1m_in"]
                + (int(r["cache_read_tokens"]) / 1e6) * neon_ref["aa_price_1m_cache"]
                + (int(r["output_tokens"]) / 1e6) * neon_ref["aa_price_1m_out"]
            )
            orch_implied_mo = (orch_api_cost / (orch_burn_pp / 100.0)) * 4.33
            sub_price = POOL_META.get(r["weekly_bucket"], {}).get("subscription_price_usd", 0.0)
            orch_mult = (orch_implied_mo / sub_price) if sub_price > 0 else None
            fk = "gemini-pro-orchestrator-neon@gemini-weekly"
            projections.append(
                {
                    "id": f"{fk}:medium",
                    "family_key": fk,
                    "family_label": "Orchestrator (Neon)",
                    "effort": "medium",
                    "effort_order": EFFORT_ORDER["medium"],
                    "display_name": "Orchestrator (Neon)",
                    "aa_slug": "gemini-pro-orchestrator-neon",
                    "aa_name": "Orchestrator (Neon, Neon Med AA baseline)",
                    "weekly_bucket": r["weekly_bucket"],
                    "era": "current",
                    "color": FAMILY_COLORS[fk],
                    "measured": True,
                    "source_cycle_id": orch_cycle_id,
                    "source_config_label": r["config_label"],
                    "source_date": r["cycle_started_at"][:10],
                    "aa_intelligence": neon_ref["aa_intelligence"],
                    "aa_ii_cost_per_task": round(neon_ref["aa_ii_cost_per_task"] * burn_ratio, 4),
                    "tasks_per_month_primary": orch_tasks_mo,
                    "tasks_mo_ci_low": None,
                    "tasks_mo_ci_high": None,
                    "measured_resolve_rate": orch_resolved / orch_attempted,
                    "implied_pool_usd_per_month": orch_implied_mo,
                    "implied_pool_ci_low": None,
                    "implied_pool_ci_high": None,
                    "api_multiplier": round(orch_mult, 2) if orch_mult is not None else None,
                    "aa_price_1m_in": neon_ref["aa_price_1m_in"],
                    "aa_price_1m_out": neon_ref["aa_price_1m_out"],
                    "aa_price_1m_cache": neon_ref["aa_price_1m_cache"],
                    "token_weighted_tasks_per_month": None,
                    "weight_source": None,
                    "burn_per_task_wk_pp": None,
                    "harness_ratio": None,
                    "uncached_in_tokens_per_task": None,
                    "cache_read_tokens_per_task": None,
                    "output_tokens_per_task": None,
                }
            )

    projections.sort(key=lambda x: (-x["aa_intelligence"], -x["tasks_per_month_primary"]))

    aa_models_cache = ROOT / "data" / "cache" / "aa_models_latest.json"
    aa_tokens_cache = ROOT / "data" / "cache" / "aa_token_usage.json"
    aa_snapshot = "2026-12-18T19:57:54.695342+00:00"
    aa_token_snapshot = "2026-12-18T19:57:55.255252+00:00"
    if aa_models_cache.exists():
        aa_snapshot = json.loads(aa_models_cache.read_text(encoding="utf-8")).get(
            "fetched_at", aa_snapshot
        )
    if aa_tokens_cache.exists():
        aa_token_snapshot = json.loads(aa_tokens_cache.read_text(encoding="utf-8")).get(
            "fetched_at", aa_token_snapshot
        )

    payload = {
        "meta": {
            "generated_at": datetime.now(UTC).isoformat(),
            "aa_snapshot": aa_snapshot,
            "aa_token_snapshot": aa_token_snapshot,
            "aa_index_version": "Artificial Analysis Intelligence Index v5",
            "weeks_per_month": 4.33,
            "google_ai_pro_monthly_usd": 19.99,
            "measured_cycle_count": len(measured_clean),
            "projection_count": len(projections),
        },
        "pools": POOL_META,
        "family_colors": FAMILY_COLORS,
        "measured_cycles": measured_clean,
        "projections": projections,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(
        f"Wrote {OUT_PATH} ({len(measured_clean)} measured cycles, {len(projections)} projections)"
    )


if __name__ == "__main__":
    main()
