(() => {
  "use strict";

  const FRIENDLY_POOL = {
    "gemini-weekly": "Google AI Pro (Gemini)",
    "gemini-argon-wtu-weekly": "Google AI Pro (Argon · Legacy)",
    "3p-weekly": "Google AI Pro (Claude Bonus)",
    "codex-30d": "Codex Free",
  };

  // Legacy / retired Antigravity models (kept only for historical comparisons & raw run log)
  const LEGACY_FAMILY_KEYS = new Set([
    "gemini-3.8-flash@gemini-weekly",
    "gemini-4-argon@gemini-argon-wtu-weekly",
  ]);

  function isLegacyModel(r) {
    if (r.era === "nov7") return true;
    if (r.family_key && LEGACY_FAMILY_KEYS.has(r.family_key)) return true;
    const id = (r.model_id || r.id || "").toLowerCase();
    return id.includes("3.8-flash") || id.includes("argon");
  }

  const EFFORT_LABEL = {
    "non-reasoning": "Non-reasoning",
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "xHigh",
    max: "Max",
  };

  // Curated default set for the clean "Key Models" bar chart view (Dec 2026)
  const KEY_MODEL_IDS = new Set([
    "gemini-helium@gemini-weekly:low",
    "gemini-helium@gemini-weekly:medium",
    "gemini-helium@gemini-weekly:high",
    "gemini-4-neon@gemini-weekly:low",
    "gemini-4-neon@gemini-weekly:medium",
    "gemini-4-neon@gemini-weekly:high",
    "gemini-4-neon@gemini-weekly:xhigh",
    "gemini-pro-orchestrator-neon@gemini-weekly:medium",
    "gemini-4-hydrogen@gemini-weekly:low",
    "gemini-4-hydrogen@gemini-weekly:medium",
    "gemini-4-carbon@gemini-weekly:medium",
    "claude-sonnet-5-5@3p-weekly:medium",
    "claude-opus-5-5@3p-weekly:medium",
    "gpt-6-luna@codex-30d:high",
  ]);

  let barRenderRev = 0;

  const state = {
    data: null,
    theme: localStorage.getItem("subbench-theme") || "light",
    metric: "primary", // "primary" | "token"
    era: "current", // "current" | "compare" | "nov7"
    scope: "pro", // "pro" (All Antigravity) | "gemini" (Gemini Pool Only)
    includeCodexFree: false, // opt-in for GPT-6 Luna (Codex Free)
    xScale: "log", // "log" | "linear"
    showCurves: true,
    showCI: false,
    barMetric: "tasks", // "tasks" | "api"
    barFilter: "defaults", // "defaults" | "all"
    momMetric: "tasks", // "tasks" | "api"
    tableView: "projections", // "projections" | "measured"
    tableSearch: "",
    tableSort: { key: "aa_intelligence", dir: "desc" },
  };

  const CFG = window.SUBBENCH_CONFIG || {
    repoUrl: "https://github.com/data-john/SubscriptionBench",
    kofiUrl: "https://ko-fi.com/datajohn",
    subscriptionPriceUsd: 19.99,
  };

  function friendlyPool(pool) {
    return FRIENDLY_POOL[pool] || pool;
  }

  function friendlyEffort(effort) {
    return EFFORT_LABEL[effort] || effort;
  }

  function friendlyMeasuredName(r) {
    const clean = (r.aa_name || r.config_label).replace(", Default Fallback", "");
    const suffix = r.weekly_bucket === "codex-30d" ? " · Codex Free" : "";
    return `${clean}${suffix}`;
  }

  function friendlyProjectionLabel(r) {
    const planTag = r.weekly_bucket === "codex-30d" ? " · Free" : "";
    if (r.family_key === "gemini-pro-orchestrator-neon@gemini-weekly") {
      return `${r.family_label}${planTag}`;
    }
    return `${r.family_label} (${friendlyEffort(r.effort)})${planTag}`;
  }

  function applyConfigLinks() {
    const setHref = (id, url) => {
      const el = document.getElementById(id);
      if (el && url) el.href = url;
    };
    setHref("nav-github", CFG.repoUrl);
    setHref("footer-github", CFG.repoUrl);
    setHref("method-github", CFG.repoUrl);
    setHref("nav-kofi", CFG.kofiUrl);
    setHref("banner-kofi", CFG.kofiUrl);
    setHref("footer-kofi", CFG.kofiUrl);
  }

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("subbench-theme", theme);
    const btn = document.getElementById("theme-toggle");
    if (btn) btn.textContent = theme === "dark" ? "Light" : "Dark";
    if (state.data) {
      renderParetoChart();
      renderBarChart();
      renderMomChart();
    }
  }

  function getThemeColors() {
    const dark = state.theme === "dark";
    return {
      paper: "rgba(0,0,0,0)",
      plot: "rgba(0,0,0,0)",
      text: dark ? "#e2e8f0" : "#0f172a",
      muted: dark ? "#94a3b8" : "#64748b",
      grid: dark ? "#1e293b" : "#e2e8f0",
      surface: dark ? "#111827" : "#ffffff",
      pareto: dark ? "#f8fafc" : "#0f172a",
      paretoBaseline: dark ? "#94a3b8" : "#64748b",
      refLine: dark ? "#f59e0b" : "#dc2626",
    };
  }

  function tasksValue(row, metric = state.metric) {
    return metric === "token"
      ? row.token_weighted_tasks_per_month
      : row.tasks_per_month_primary;
  }

  function computePareto(points, metric = state.metric) {
    const valid = points.filter(
      (p) => tasksValue(p, metric) != null && tasksValue(p, metric) > 0 && p.aa_intelligence != null
    );
    const sorted = [...valid].sort((a, b) => {
      const dx = tasksValue(b, metric) - tasksValue(a, metric);
      if (Math.abs(dx) > 1e-9) return dx;
      return b.aa_intelligence - a.aa_intelligence;
    });
    // Standard single-model Pareto frontier (matching Artificial Analysis):
    // every model where no single other model has both higher intelligence and more tasks/mo.
    const nonDominated = [];
    let maxY = -Infinity;
    for (const p of sorted) {
      if (p.aa_intelligence > maxY + 1e-9) {
        nonDominated.push(p);
        maxY = p.aa_intelligence;
      }
    }
    return nonDominated.sort((a, b) => tasksValue(a, metric) - tasksValue(b, metric));
  }

  function fmtNum(v, decimals = 1) {
    if (v == null || Number.isNaN(v)) return "—";
    return Number(v).toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function fmtInt(v) {
    if (v == null || Number.isNaN(v)) return "—";
    return Math.round(v).toLocaleString("en-US");
  }

  function fmtUsd(v, decimals = 0) {
    if (v == null || Number.isNaN(v)) return "—";
    return (
      "$" +
      Number(v).toLocaleString("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    );
  }

  // Concise, non-technical hover tooltip (4 lines max)
  function buildCleanHover(p) {
    const tVal = tasksValue(p);
    const apiLine =
      p.implied_pool_usd_per_month != null
        ? `<br>API-equivalent pool: <b>~${fmtUsd(p.implied_pool_usd_per_month, p.implied_pool_usd_per_month < 10 ? 2 : 0)}/mo</b>`
        : "";
    return (
      `<b>${p.family_label} (${friendlyEffort(p.effort)})</b>` +
      `<br>${friendlyPool(p.weekly_bucket)}` +
      `<br>Intelligence: <b>${fmtNum(p.aa_intelligence, 1)}</b>  ·  Capacity: <b>~${fmtInt(tVal)} tasks/mo</b>` +
      apiLine
    );
  }

  function getFilteredProjections() {
    return state.data.projections.filter((p) => {
      const isCodex = p.weekly_bucket === "codex-30d";
      if (isCodex) {
        return state.includeCodexFree && state.era !== "nov7";
      }
      // Nov 7 baseline only had Flash and Argon; Today shows current Antigravity models only
      if (state.era === "nov7" && !isLegacyModel(p)) return false;
      if (state.era === "current" && isLegacyModel(p)) return false;
      if (
        state.scope === "gemini" &&
        p.weekly_bucket !== "gemini-weekly" &&
        p.weekly_bucket !== "gemini-argon-wtu-weekly"
      ) {
        return false;
      }
      return true;
    });
  }

  function renderParetoChart() {
    const colors = getThemeColors();
    const filtered = getFilteredProjections();
    const traces = [];

    const families = new Map();
    for (const p of filtered) {
      if (!families.has(p.family_key)) families.set(p.family_key, []);
      families.get(p.family_key).push(p);
    }

    for (const [fk, rows] of families.entries()) {
      const sorted = [...rows].sort((a, b) => a.effort_order - b.effort_order);
      const famLabel = sorted[0].family_label;
      const famColor = sorted[0].color;
      const isNov7 = sorted[0].era === "nov7";
      const legendName =
        sorted[0].weekly_bucket === "codex-30d"
          ? `${famLabel} (Codex Free)`
          : famLabel;

      if (state.showCurves && sorted.length > 1) {
        traces.push({
          type: "scatter",
          mode: "lines",
          name: legendName,
          legendgroup: fk,
          showlegend: false,
          x: sorted.map((r) => tasksValue(r)),
          y: sorted.map((r) => r.aa_intelligence),
          line: {
            color: famColor,
            width: isNov7 && state.era === "compare" ? 1.5 : 2,
            dash: isNov7 && state.era === "compare" ? "dot" : "solid",
          },
          opacity: isNov7 && state.era === "compare" ? 0.6 : 0.78,
          hoverinfo: "skip",
        });
      }

      const measured = sorted.filter((r) => r.measured);
      const scaled = sorted.filter((r) => !r.measured);

      if (measured.length > 0) {
        const errX =
          state.showCI && state.metric === "primary"
            ? {
                type: "data",
                symmetric: false,
                array: measured.map((r) =>
                  Math.max(0, (r.tasks_mo_ci_high ?? tasksValue(r)) - tasksValue(r))
                ),
                arrayminus: measured.map((r) =>
                  Math.max(0, tasksValue(r) - (r.tasks_mo_ci_low ?? tasksValue(r)))
                ),
                color: famColor,
                thickness: 1.4,
                width: 4,
              }
            : undefined;

        traces.push({
          type: "scatter",
          mode: "markers",
          name: legendName,
          legendgroup: fk,
          showlegend: true,
          x: measured.map((r) => tasksValue(r)),
          y: measured.map((r) => r.aa_intelligence),
          text: measured.map(buildCleanHover),
          hovertemplate: "%{text}<extra></extra>",
          error_x: errX,
          marker: {
            size: 11,
            color: famColor,
            line: { color: colors.surface, width: 1.5 },
            opacity: isNov7 && state.era === "compare" ? 0.72 : 0.96,
          },
        });
      }

      if (scaled.length > 0) {
        traces.push({
          type: "scatter",
          mode: "markers",
          name: legendName,
          legendgroup: fk,
          showlegend: measured.length === 0,
          x: scaled.map((r) => tasksValue(r)),
          y: scaled.map((r) => r.aa_intelligence),
          text: scaled.map(buildCleanHover),
          hovertemplate: "%{text}<extra></extra>",
          marker: {
            size: 9.5,
            color: colors.surface,
            line: { color: famColor, width: 2.2 },
            opacity: isNov7 && state.era === "compare" ? 0.65 : 0.92,
          },
        });
      }
    }

    const annotations = [];
    if (state.era === "compare") {
      const nov7Pts = filtered.filter((p) => p.era === "nov7");
      const nov7Frontier = computePareto(nov7Pts);
      if (nov7Frontier.length >= 2) {
        traces.push({
          type: "scatter",
          mode: "lines",
          name: "Nov 7 Frontier",
          x: nov7Frontier.map((p) => tasksValue(p)),
          y: nov7Frontier.map((p) => p.aa_intelligence),
          line: { color: colors.paretoBaseline, width: 2, dash: "dash" },
          hoverinfo: "skip",
        });
      }
    }

    const currentPoolPts =
      state.era === "nov7"
        ? filtered
        : filtered.filter((p) => p.era === "current");
    const currentFrontier = computePareto(
      currentPoolPts.length ? currentPoolPts : filtered
    );

    if (currentFrontier.length >= 2) {
      traces.push({
        type: "scatter",
        mode: "lines",
        name: state.era === "nov7" ? "Nov 7 Frontier" : "Best-Value Frontier",
        x: currentFrontier.map((p) => tasksValue(p)),
        y: currentFrontier.map((p) => p.aa_intelligence),
        line: { color: colors.pareto, width: 2.4 },
        hoverinfo: "skip",
      });

      const labelOffsets = {
        "gemini-4-neon@gemini-weekly:xhigh": { xanchor: "right", yanchor: "bottom", xshift: -8, yshift: 5 },
        "gemini-4-neon@gemini-weekly:high": { xanchor: "left", yanchor: "bottom", xshift: 8, yshift: 5 },
        "gemini-helium@gemini-weekly:xhigh": { xanchor: "left", yanchor: "bottom", xshift: 9, yshift: 2 },
        "gemini-4-neon@gemini-weekly:medium": { xanchor: "left", yanchor: "bottom", xshift: 8, yshift: 5 },
        "gemini-helium@gemini-weekly:medium": { xanchor: "left", yanchor: "bottom", xshift: 8, yshift: 6 },
        "gemini-4-neon@gemini-weekly:low": { xanchor: "right", yanchor: "middle", xshift: -10, yshift: 0 },
        "gemini-4-hydrogen@gemini-weekly:medium": { xanchor: "right", yanchor: "top", xshift: -8, yshift: -5 },
        "gemini-helium@gemini-weekly:low": { xanchor: "right", yanchor: "top", xshift: 2, yshift: -10 },
      };

      for (const p of currentFrontier) {
        const shortFam = p.family_label
          .replace("Gemini 4 ", "")
          .replace("Gemini 3.8 ", "")
          .replace("Gemini ", "")
          .replace("Claude ", "");
        const pos = labelOffsets[p.id] || {
          xanchor: "left",
          yanchor: "bottom",
          xshift: 7,
          yshift: 4,
        };
        annotations.push({
          x: state.xScale === "log" ? Math.log10(tasksValue(p)) : tasksValue(p),
          y: p.aa_intelligence,
          text: `${shortFam} ${friendlyEffort(p.effort)}`,
          showarrow: false,
          xanchor: pos.xanchor,
          yanchor: pos.yanchor,
          xshift: pos.xshift,
          yshift: pos.yshift,
          font: { size: 11, color: colors.text, family: "Inter, sans-serif" },
          bgcolor: colors.surface,
          opacity: 0.9,
        });
      }
    }

    const layout = {
      paper_bgcolor: colors.paper,
      plot_bgcolor: colors.plot,
      font: { color: colors.text, family: "Inter, sans-serif", size: 12 },
      margin: { t: 20, r: 24, b: 56, l: 56 },
      hovermode: "closest",
      hoverlabel: {
        bgcolor: colors.surface,
        bordercolor: colors.grid,
        font: { color: colors.text, family: "Inter, sans-serif", size: 12.5 },
      },
      xaxis: {
        title: {
          text:
            state.metric === "primary"
              ? "Estimated Tasks per Month"
              : "Theoretical Token-Only Tasks per Month",
          standoff: 12,
        },
        type: state.xScale,
        gridcolor: colors.grid,
        zerolinecolor: colors.grid,
        tickfont: { color: colors.muted },
      },
      yaxis: {
        title: {
          text: "Intelligence Score (Artificial Analysis v5)",
          standoff: 10,
        },
        gridcolor: colors.grid,
        zerolinecolor: colors.grid,
        tickfont: { color: colors.muted },
        range: state.includeCodexFree ? [6, 66] : [22, 66],
      },
      legend: {
        orientation: "h",
        yanchor: "top",
        y: -0.18,
        xanchor: "left",
        x: 0,
        font: { size: 11.5 },
      },
      annotations,
    };

    Plotly.react("pareto-chart", traces, layout, {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"],
    });
  }

  // Chart 2: Clean Interactive Bar Chart (Tasks / Month OR Equivalent API Value)
  function renderBarChart() {
    const colors = getThemeColors();
    const titleEl = document.getElementById("bar-title");
    const descEl = document.getElementById("bar-desc");
    const filterEl = document.getElementById("bar-filter-toggle");
    const footnoteEl = document.getElementById("bar-footnote-text");
    const chartEl = document.getElementById("bar-chart");
    const isApi = state.barMetric === "api";

    if (filterEl) {
      filterEl.classList.toggle("is-disabled", isApi);
      filterEl.setAttribute("aria-disabled", isApi ? "true" : "false");
      filterEl.title = isApi
        ? "Equivalent API value is shared across effort levels for each model family"
        : "";
      filterEl.querySelectorAll("button").forEach((btn) => {
        btn.disabled = isApi;
      });
    }

    const currentRows = state.data.projections.filter(
      (r) =>
        !isLegacyModel(r) &&
        (state.includeCodexFree || r.weekly_bucket !== "codex-30d")
    );

    let rows = [];
    let labels = [];
    let values = [];
    let barTexts = [];
    let hoverTemplates = [];
    let xAxisTitle = "";
    let shapes = [];
    let annotations = [];

    if (!isApi) {
      titleEl.textContent = "Monthly Task Capacity by Model";
      descEl.textContent =
        "Estimated coding tasks you can complete per month from each model's included subscription quota (at full weekly usage).";
      if (footnoteEl) {
        footnoteEl.textContent =
          "Tasks are standardized to Artificial Analysis v5 difficulty using latest Dec 2026 measurements. Separate Claude bonus quota (~$20/mo API value) is included in Google AI Pro alongside the main Gemini quota.";
      }

      rows = currentRows.filter(
        (r) => r.tasks_per_month_primary != null && r.tasks_per_month_primary > 0
      );
      if (state.barFilter === "defaults") {
        rows = rows.filter((r) => KEY_MODEL_IDS.has(r.id));
      }

      rows.sort((a, b) => a.tasks_per_month_primary - b.tasks_per_month_primary);

      labels = rows.map(friendlyProjectionLabel);
      values = rows.map((r) => r.tasks_per_month_primary);
      barTexts = rows.map(
        (r) =>
          `~${fmtInt(r.tasks_per_month_primary)} tasks  (Intel ${fmtNum(r.aa_intelligence, 1)})`
      );
      hoverTemplates = rows.map((r) => {
        const apiVal = r.implied_pool_usd_per_month;
        const apiStr =
          apiVal != null ? fmtUsd(apiVal, apiVal < 10 ? 2 : 0) + "/mo" : "—";
        const sourceTag = r.measured
          ? `Measured (${r.source_date})`
          : `Effort-scaled (${r.source_date})`;
        return (
          `<b>${friendlyProjectionLabel(r)}</b><br>` +
          `${friendlyPool(r.weekly_bucket)} · ${sourceTag}<br>` +
          `Capacity: <b>~${fmtInt(r.tasks_per_month_primary)} tasks/mo</b>  ·  Intelligence: <b>${fmtNum(r.aa_intelligence, 1)}</b><br>` +
          `API-equivalent pool: <b>~${apiStr}</b><extra></extra>`
        );
      });
      xAxisTitle = "Estimated Tasks per Month";
    } else {
      titleEl.textContent = "Equivalent Monthly API Value by Model";
      descEl.textContent =
        "What each current model family's included monthly quota would cost at standard API rates—compared against the $19.99/mo Google AI Pro price.";
      if (footnoteEl) {
        footnoteEl.textContent =
          "Equivalent API value reflects each model family's latest Dec 2026 quota pool value (shared across effort levels). Dashed line marks the $19.99/mo Google AI Pro subscription price.";
      }

      // One bar per current model family using the latest projection anchor
      const byFamily = new Map();
      for (const r of currentRows) {
        if (r.implied_pool_usd_per_month == null) continue;
        const prev = byFamily.get(r.family_key);
        const rank = (x) =>
          (x.measured ? 4 : 0) +
          (x.effort === "medium" ? 2 : x.effort === "high" ? 1 : 0);
        if (!prev || rank(r) > rank(prev)) {
          byFamily.set(r.family_key, r);
        }
      }

      rows = [...byFamily.values()].sort((a, b) => {
        const dv = a.implied_pool_usd_per_month - b.implied_pool_usd_per_month;
        if (Math.abs(dv) > 0.01) return dv;
        return (a.aa_intelligence ?? 0) - (b.aa_intelligence ?? 0);
      });

      labels = rows.map((r) => {
        const planTag = r.weekly_bucket === "codex-30d" ? " · Free" : "";
        const estTag = !r.measured ? " (Dec Est.)" : "";
        return `${r.family_label}${estTag}${planTag}`;
      });
      values = rows.map((r) => r.implied_pool_usd_per_month);
      barTexts = rows.map((r) => {
        const v = r.implied_pool_usd_per_month;
        const mult = r.api_multiplier ? `  (${r.api_multiplier.toFixed(1)}× Pro)` : "";
        return `${fmtUsd(v, v < 10 ? 2 : 0)}/mo${mult}`;
      });
      hoverTemplates = rows.map((r) => {
        const v = r.implied_pool_usd_per_month;
        const d = v < 10 ? 2 : 0;
        const sourceNote = r.measured
          ? `Measured Cycle ${r.source_cycle_id} (${r.source_date}, ${friendlyEffort(r.effort)})`
          : `Dec 2026 Gemini pool estimate (${r.source_date})`;
        return (
          `<b>${r.family_label}</b><br>` +
          `${friendlyPool(r.weekly_bucket)} · ${sourceNote}<br>` +
          `Equivalent API Value: <b>${fmtUsd(v, d)}/mo</b>` +
          (r.api_multiplier ? ` (<b>${r.api_multiplier.toFixed(1)}×</b> Pro)` : "") +
          `<br>Anchor (${friendlyEffort(r.effort)}): <b>~${fmtInt(r.tasks_per_month_primary)} tasks/mo</b>  ·  Intelligence: <b>${fmtNum(r.aa_intelligence, 1)}</b><extra></extra>`
        );
      });
      xAxisTitle = "Equivalent Monthly API Value (USD / month)";

      shapes = [
        {
          type: "line",
          layer: "below",
          x0: CFG.subscriptionPriceUsd,
          x1: CFG.subscriptionPriceUsd,
          y0: -0.5,
          y1: Math.max(labels.length - 0.5, 0.5),
          line: { color: colors.refLine, width: 1.6, dash: "dash" },
        },
      ];
      annotations = [
        {
          x: CFG.subscriptionPriceUsd,
          y: Math.max(labels.length - 0.5, 0.5),
          text: `$${CFG.subscriptionPriceUsd} Pro Price`,
          showarrow: false,
          xanchor: "left",
          yanchor: "bottom",
          xshift: 5,
          yshift: 2,
          font: { size: 11, color: colors.refLine, family: "Inter, sans-serif" },
        },
      ];
    }

    const isNarrow = chartEl.clientWidth > 0 && chartEl.clientWidth < 680;
    const rowStep = isApi ? 40 : 34;
    const height = Math.max(360, rows.length * rowStep + 96);
    chartEl.style.minHeight = `${height}px`;
    chartEl.style.height = `${height}px`;

    const displayBarTexts = isNarrow
      ? isApi
        ? rows.map((r) => {
            const v = r.implied_pool_usd_per_month;
            return `${fmtUsd(v, v < 10 ? 2 : 0)}/mo`;
          })
        : rows.map((r) => `~${fmtInt(r.tasks_per_month_primary)}`)
      : barTexts;

    const trace = {
      type: "bar",
      orientation: "h",
      y: labels,
      x: values,
      marker: {
        color: rows.map((r) => r.color),
        opacity: 0.92,
      },
      text: displayBarTexts,
      textposition: "outside",
      cliponaxis: false,
      hovertemplate: hoverTemplates,
    };

    const maxX = Math.max(...values, isApi ? 50 : 10);
    const layout = {
      datarevision: ++barRenderRev,
      height,
      paper_bgcolor: colors.paper,
      plot_bgcolor: colors.plot,
      font: { color: colors.text, family: "Inter, sans-serif", size: isNarrow ? 11 : 12 },
      margin: isNarrow
        ? { t: isApi ? 32 : 16, r: 68, b: 48, l: 150 }
        : { t: isApi ? 32 : 18, r: isApi ? 155 : 175, b: 48, l: 225 },
      hoverlabel: {
        bgcolor: colors.surface,
        bordercolor: colors.grid,
        font: { color: colors.text, family: "Inter, sans-serif", size: 12.5 },
      },
      xaxis: {
        title: { text: xAxisTitle, standoff: 10 },
        gridcolor: colors.grid,
        zerolinecolor: colors.grid,
        tickfont: { color: colors.muted },
        tickprefix: isApi ? "$" : "",
        tickangle: 0,
        nticks: isNarrow ? 4 : undefined,
        autorange: false,
        range: [0, maxX * (isNarrow ? 1.32 : 1.28)],
      },
      yaxis: {
        type: "category",
        categoryorder: "array",
        categoryarray: labels,
        automargin: true,
        tickfont: { size: isNarrow ? 11 : 12, color: colors.text },
      },
      shapes,
      annotations,
    };

    Plotly.react("bar-chart", [trace], layout, {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"],
    });
  }

  // Interactive Monthly Quota Planner
  function initPlanner() {
    const byId = {};
    for (const p of state.data.projections) byId[p.id] = p;

    const slots = [
      { key: "neon-xhigh", slider: "sl-neon-xhigh", val: "val-neon-xhigh", intelEl: "intel-neon-xhigh", proj: byId["gemini-4-neon@gemini-weekly:xhigh"] },
      { key: "neon-high", slider: "sl-neon-high", val: "val-neon-high", intelEl: "intel-neon-high", proj: byId["gemini-4-neon@gemini-weekly:high"] },
      { key: "neon-med", slider: "sl-neon-med", val: "val-neon-med", intelEl: "intel-neon-med", proj: byId["gemini-4-neon@gemini-weekly:medium"] },
      { key: "helium-med", slider: "sl-helium-med", val: "val-helium-med", intelEl: "intel-helium-med", proj: byId["gemini-helium@gemini-weekly:medium"] },
      { key: "helium-low", slider: "sl-helium-low", val: "val-helium-low", intelEl: "intel-helium-low", proj: byId["gemini-helium@gemini-weekly:low"] },
    ];
    const opusMed = byId["claude-opus-5-5@3p-weekly:medium"];

    slots.forEach((s) => {
      const el = document.getElementById(s.intelEl);
      if (el && s.proj) {
        el.textContent = `${fmtNum(s.proj.aa_intelligence, 1)} intel`;
      }
    });

    const presets = {
      "helium-neon": { util: 75, "neon-xhigh": 0, "neon-high": 20, "neon-med": 45, "helium-med": 25, "helium-low": 10 },
      "neon-frontier": { util: 75, "neon-xhigh": 50, "neon-high": 35, "neon-med": 15, "helium-med": 0, "helium-low": 0 },
      "high-volume": { util: 75, "neon-xhigh": 0, "neon-high": 0, "neon-med": 15, "helium-med": 45, "helium-low": 40 },
      "neon-only": { util: 75, "neon-xhigh": 10, "neon-high": 30, "neon-med": 60, "helium-med": 0, "helium-low": 0 },
    };

    const utilSlider = document.getElementById("sl-util");
    const utilLabel = document.getElementById("val-util");
    const chk3p = document.getElementById("chk-include-3p");

    function updatePlanner() {
      const utilFrac = Number(utilSlider.value) / 100;
      utilLabel.textContent = `${utilSlider.value}%`;

      const rawWeights = slots.map((s) => Number(document.getElementById(s.slider).value));
      const sumW = rawWeights.reduce((a, b) => a + b, 0);

      let totalTasks = 0;
      let weightedIntelSum = 0;
      let totalApiUsd = 0;
      const lines = [];

      slots.forEach((s, idx) => {
        const share = sumW > 0 ? rawWeights[idx] / sumW : 0;
        document.getElementById(s.val).textContent = `${Math.round(share * 100)}%`;
        if (share > 0 && s.proj) {
          const tasks = s.proj.tasks_per_month_primary * utilFrac * share;
          const apiUsd = tasks * s.proj.aa_ii_cost_per_task;
          totalTasks += tasks;
          weightedIntelSum += tasks * s.proj.aa_intelligence;
          totalApiUsd += apiUsd;
          lines.push(
            `<li><strong>${s.proj.family_label} (${friendlyEffort(s.proj.effort)})</strong>: ` +
              `<span class="tabular">~${fmtInt(tasks)} tasks</span> · ` +
              `<span class="tabular">${fmtUsd(apiUsd, 0)} API eq.</span></li>`
          );
        }
      });

      if (chk3p.checked && opusMed) {
        const tasks3p = opusMed.tasks_per_month_primary * utilFrac;
        const api3p = tasks3p * opusMed.aa_ii_cost_per_task;
        totalTasks += tasks3p;
        weightedIntelSum += tasks3p * opusMed.aa_intelligence;
        totalApiUsd += api3p;
        lines.push(
          `<li><strong>Claude Opus 5.5 (Bonus Quota)</strong>: ` +
            `<span class="tabular">~${fmtNum(tasks3p, 1)} tasks</span> · ` +
            `<span class="tabular">${fmtUsd(api3p, 0)} API eq.</span></li>`
        );
      }

      const avgIntel = totalTasks > 0 ? weightedIntelSum / totalTasks : 0;
      const mult = totalApiUsd / CFG.subscriptionPriceUsd;
      const netSavings = Math.max(0, totalApiUsd - CFG.subscriptionPriceUsd);

      document.getElementById("res-tasks").textContent = `~${fmtInt(totalTasks)}`;
      document.getElementById("res-intel").textContent = fmtNum(avgIntel, 1);
      document.getElementById("res-api-usd").textContent = fmtUsd(totalApiUsd, 0);
      document.getElementById("res-mult").textContent = `${mult.toFixed(1)}×`;

      document.getElementById("res-breakdown").innerHTML =
        `<div>At <strong>${utilSlider.value}%</strong> weekly usage, this mix saves roughly <strong>${fmtUsd(netSavings, 0)}/mo</strong> compared to direct API pricing.</div>` +
        `<ul>${lines.join("")}</ul>`;
    }

    document.querySelectorAll("#planner-presets button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#planner-presets button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const p = presets[btn.dataset.preset];
        if (!p) return;
        utilSlider.value = p.util;
        slots.forEach((s) => {
          document.getElementById(s.slider).value = p[s.key];
        });
        updatePlanner();
      });
    });

    utilSlider.addEventListener("input", updatePlanner);
    chk3p.addEventListener("change", updatePlanner);
    slots.forEach((s) => {
      document.getElementById(s.slider).addEventListener("input", () => {
        document.querySelectorAll("#planner-presets button").forEach((b) => b.classList.remove("active"));
        updatePlanner();
      });
    });

    updatePlanner();
  }

  // Sortable Data Table (inside collapsed deep-dive drawer)
  function renderMomChart() {
    const el = document.getElementById("mom-chart");
    if (!el || !state.data) return;

    const c = getThemeColors();
    const isApi = state.momMetric === "api";
    const byConfig = new Map();

    for (const r of state.data.measured_cycles) {
      if (!r.date || r.implied_pool_usd_per_month == null) continue;
      const month = r.date.slice(0, 7);
      if (month !== "2026-11" && month !== "2026-12") continue;
      if (!byConfig.has(r.config_label)) {
        byConfig.set(r.config_label, { label: friendlyMeasuredName(r), nov: null, dec: null });
      }
      const entry = byConfig.get(r.config_label);
      if (month === "2026-11" && (!entry.nov || r.cycle_id > entry.nov.cycle_id)) {
        entry.nov = r;
      } else if (month === "2026-12" && (!entry.dec || r.cycle_id > entry.dec.cycle_id)) {
        entry.dec = r;
      }
    }

    const pairs = [...byConfig.values()].filter((e) => e.nov && e.dec);
    if (!pairs.length) {
      el.innerHTML = `<p style="padding:20px;color:${c.muted}">No models have both November and December 2026 measurements yet.</p>`;
      return;
    }

    const xLabels = pairs.map((p) => p.label);
    const novVals = pairs.map((p) =>
      isApi ? p.nov.implied_pool_usd_per_month : p.nov.tasks_per_month_attempted
    );
    const decVals = pairs.map((p) =>
      isApi ? p.dec.implied_pool_usd_per_month : p.dec.tasks_per_month_attempted
    );
    const novText = novVals.map((v) => (isApi ? fmtUsd(v, 0) : fmtInt(v)));
    const decText = pairs.map((p, i) => {
      const pct = novVals[i] > 0 ? ((decVals[i] - novVals[i]) / novVals[i]) * 100 : 0;
      const sign = pct >= 0 ? "+" : "";
      const valStr = isApi ? fmtUsd(decVals[i], 0) : fmtInt(decVals[i]);
      return `${valStr} (${sign}${pct.toFixed(0)}%)`;
    });

    const traces = [
      {
        type: "bar",
        name: "Nov 2026",
        x: xLabels,
        y: novVals,
        text: novText,
        textposition: "outside",
        marker: { color: "#94a3b8", line: { width: 0 } },
        hovertemplate: pairs.map(
          (p, i) =>
            `<b>${p.label}</b><br>Nov 2026 (Cycle ${p.nov.cycle_id}, ${p.nov.date})<br>${isApi ? "API Value: " + fmtUsd(novVals[i], 0) + "/mo" : "Tasks/mo: " + fmtInt(novVals[i])}<extra></extra>`
        ),
      },
      {
        type: "bar",
        name: "Dec 2026",
        x: xLabels,
        y: decVals,
        text: decText,
        textposition: "outside",
        marker: { color: "#2563eb", line: { width: 0 } },
        hovertemplate: pairs.map(
          (p, i) =>
            `<b>${p.label}</b><br>Dec 2026 (Cycle ${p.dec.cycle_id}, ${p.dec.date})<br>${isApi ? "API Value: " + fmtUsd(decVals[i], 0) + "/mo" : "Tasks/mo: " + fmtInt(decVals[i])}<extra></extra>`
        ),
      },
    ];

    const maxY = Math.max(...novVals, ...decVals, 10);
    el.style.minHeight = "360px";
    el.style.height = "360px";

    const layout = {
      barmode: "group",
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: "Inter, system-ui, sans-serif", color: c.text, size: 12 },
      margin: { l: 64, r: 24, t: 36, b: 56 },
      yaxis: {
        title: { text: isApi ? "Implied Monthly API Value ($/mo)" : "Projected AA Tasks / Month", standoff: 10 },
        gridcolor: c.grid,
        zerolinecolor: c.grid,
        tickprefix: isApi ? "$" : "",
        range: [0, maxY * 1.18],
      },
      xaxis: { tickfont: { size: 12 } },
      legend: { orientation: "h", y: 1.12, x: 0 },
      height: 360,
    };

    Plotly.react("mom-chart", traces, layout, { responsive: true, displayModeBar: false });
  }

  function renderTable() {
    const thead = document.querySelector("#benchmark-table thead");
    const tbody = document.querySelector("#benchmark-table tbody");
    const q = state.tableSearch.trim().toLowerCase();

    const currentParetoIds = new Set(
      computePareto(
        state.data.projections.filter((p) => p.era === "current"),
        "primary"
      ).map((p) => p.id)
    );

    const columns =
      state.tableView === "projections"
        ? [
            { key: "family_label", label: "Model", align: "left" },
            { key: "effort", label: "Effort", align: "left" },
            { key: "weekly_bucket", label: "Subscription Pool", align: "left" },
            { key: "measured", label: "Source", align: "left" },
            { key: "aa_intelligence", label: "Intelligence", align: "right" },
            { key: "tasks_per_month_primary", label: "Tasks/mo", align: "right" },
            { key: "token_weighted_tasks_per_month", label: "Token-Only/mo", align: "right" },
            { key: "implied_pool_usd_per_month", label: "API Value/mo", align: "right" },
            { key: "api_multiplier", label: "× Pro", align: "right" },
          ]
        : [
            { key: "date", label: "Date", align: "left" },
            { key: "aa_name", label: "Model Tested", align: "left" },
            { key: "weekly_bucket", label: "Subscription Pool", align: "left" },
            { key: "aa_intelligence", label: "Intelligence", align: "right" },
            { key: "resolved_valid", label: "Tasks Solved", align: "right" },
            { key: "api_cost_usd", label: "Run API $", align: "right" },
            { key: "implied_pool_usd_per_month", label: "API Value/mo (95% CI)", align: "right" },
            { key: "tasks_per_month_attempted", label: "Tasks/mo (95% CI)", align: "right" },
          ];

    let rows =
      state.tableView === "projections"
        ? [...state.data.projections]
        : [...state.data.measured_cycles];

    if (q) {
      rows = rows.filter((r) =>
        `${JSON.stringify(r)} ${friendlyPool(r.weekly_bucket)}`.toLowerCase().includes(q)
      );
    }

    const { key, dir } = state.tableSort;
    rows.sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "number" && typeof bv === "number") {
        return dir === "asc" ? av - bv : bv - av;
      }
      return dir === "asc"
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });

    thead.innerHTML =
      "<tr>" +
      columns
        .map((c) => {
          const arrow =
            state.tableSort.key === c.key
              ? state.tableSort.dir === "asc"
                ? " ▲"
                : " ▼"
              : "";
          return `<th data-key="${c.key}" class="${c.align === "right" ? "num-col" : ""}">${c.label}${arrow}</th>`;
        })
        .join("") +
      "</tr>";

    thead.querySelectorAll("th").forEach((th) => {
      th.addEventListener("click", () => {
        const k = th.dataset.key;
        if (state.tableSort.key === k) {
          state.tableSort.dir = state.tableSort.dir === "asc" ? "desc" : "asc";
        } else {
          state.tableSort = { key: k, dir: "desc" };
        }
        renderTable();
      });
    });

    if (state.tableView === "projections") {
      tbody.innerHTML = rows
        .map((r) => {
          const isPareto = currentParetoIds.has(r.id);
          return (
            `<tr>` +
            `<td><span class="model-dot" style="background:${r.color}"></span><strong>${r.family_label}</strong>${isPareto ? '<span class="badge badge-pareto">Frontier</span>' : ""}</td>` +
            `<td>${friendlyEffort(r.effort)}</td>` +
            `<td>${friendlyPool(r.weekly_bucket)}</td>` +
            `<td>${
              r.measured
                ? `<span class="badge badge-measured">Measured</span>`
                : `<span class="badge badge-scaled">Effort-scaled</span>`
            }</td>` +
            `<td class="num-col"><strong>${fmtNum(r.aa_intelligence, 1)}</strong></td>` +
            `<td class="num-col"><strong>${fmtInt(r.tasks_per_month_primary)}</strong></td>` +
            `<td class="num-col">${fmtInt(r.token_weighted_tasks_per_month)}</td>` +
            `<td class="num-col">${fmtUsd(r.implied_pool_usd_per_month, r.implied_pool_usd_per_month < 10 ? 2 : 0)}</td>` +
            `<td class="num-col">${r.api_multiplier != null ? `${r.api_multiplier.toFixed(1)}×` : "—"}</td>` +
            `</tr>`
          );
        })
        .join("");
    } else {
      tbody.innerHTML = rows
        .map((r) => {
          const apiCell =
            r.implied_pool_usd_per_month != null
              ? `<strong>${fmtUsd(r.implied_pool_usd_per_month, r.implied_pool_usd_per_month < 10 ? 2 : 0)}</strong>` +
                (r.implied_pool_ci_low != null && r.implied_pool_ci_high != null
                  ? ` <span style="opacity:0.7">(${fmtUsd(r.implied_pool_ci_low, r.implied_pool_ci_low < 10 ? 2 : 0)}–${fmtUsd(r.implied_pool_ci_high, r.implied_pool_ci_high < 10 ? 2 : 0)})</span>`
                  : "")
              : "—";
          const tasksCell =
            r.tasks_per_month_attempted != null
              ? `<strong>${fmtInt(r.tasks_per_month_attempted)}</strong>` +
                (r.tasks_mo_ci_low != null && r.tasks_mo_ci_high != null
                  ? ` <span style="opacity:0.7">(${fmtInt(r.tasks_mo_ci_low)}–${fmtInt(r.tasks_mo_ci_high)})</span>`
                  : "")
              : "—";
          const legacyBadge = isLegacyModel(r)
            ? ' <span class="badge badge-scaled">Legacy</span>'
            : "";
          return (
            `<tr>` +
            `<td class="mono">${r.date}</td>` +
            `<td><strong>${friendlyMeasuredName(r)}</strong>${legacyBadge}</td>` +
            `<td>${friendlyPool(r.weekly_bucket)}</td>` +
            `<td class="num-col"><strong>${fmtNum(r.aa_intelligence, 1)}</strong></td>` +
            `<td class="num-col">${r.resolved_valid}/${r.attempted_valid}</td>` +
            `<td class="num-col">${fmtUsd(r.api_cost_usd, 3)}</td>` +
            `<td class="num-col">${apiCell}</td>` +
            `<td class="num-col">${tasksCell}</td>` +
            `</tr>`
          );
        })
        .join("");
    }
  }

  function downloadCurrentCsv() {
    const rows =
      state.tableView === "projections"
        ? state.data.projections
        : state.data.measured_cycles;
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    const csv = [
      keys.join(","),
      ...rows.map((r) =>
        keys
          .map((k) => {
            const val = r[k] == null ? "" : String(r[k]);
            return /[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
          })
          .join(",")
      ),
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `subscriptionbench_${state.tableView}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function wireControls() {
    const wireSegmented = (id, onChange) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.querySelectorAll("button").forEach((btn) => {
        btn.addEventListener("click", () => {
          el.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          onChange(btn.dataset.value);
        });
      });
    };

    wireSegmented("era-toggle", (v) => {
      state.era = v;
      renderParetoChart();
    });
    wireSegmented("scope-toggle", (v) => {
      state.scope = v;
      renderParetoChart();
    });
    wireSegmented("metric-toggle", (v) => {
      state.metric = v;
      renderParetoChart();
    });
    wireSegmented("scale-toggle", (v) => {
      state.xScale = v;
      renderParetoChart();
    });
    wireSegmented("bar-metric-toggle", (v) => {
      state.barMetric = v;
      renderBarChart();
    });
    wireSegmented("bar-filter-toggle", (v) => {
      state.barFilter = v;
      renderBarChart();
    });
    wireSegmented("mom-metric-toggle", (v) => {
      state.momMetric = v;
      renderMomChart();
    });
    wireSegmented("table-view-toggle", (v) => {
      state.tableView = v;
      state.tableSort =
        v === "projections"
          ? { key: "aa_intelligence", dir: "desc" }
          : { key: "date", dir: "desc" };
      renderTable();
    });

    const syncCodexToggle = (checked) => {
      state.includeCodexFree = checked;
      const a = document.getElementById("toggle-codex-free");
      const b = document.getElementById("toggle-codex-free-bar");
      if (a) a.checked = checked;
      if (b) b.checked = checked;
      renderParetoChart();
      renderBarChart();
    };
    const codexA = document.getElementById("toggle-codex-free");
    const codexB = document.getElementById("toggle-codex-free-bar");
    if (codexA) codexA.addEventListener("change", (e) => syncCodexToggle(e.target.checked));
    if (codexB) codexB.addEventListener("change", (e) => syncCodexToggle(e.target.checked));

    document.getElementById("toggle-curves").addEventListener("change", (e) => {
      state.showCurves = e.target.checked;
      renderParetoChart();
    });
    document.getElementById("toggle-ci").addEventListener("change", (e) => {
      state.showCI = e.target.checked;
      renderParetoChart();
    });

    document.getElementById("table-search").addEventListener("input", (e) => {
      state.tableSearch = e.target.value;
      renderTable();
    });
    document.getElementById("btn-download-csv").addEventListener("click", downloadCurrentCsv);

    document.getElementById("theme-toggle").addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      if (!state.data) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        renderBarChart();
      }, 150);
    });
  }

  async function init() {
    applyConfigLinks();
    applyTheme(state.theme);
    wireControls();

    const resp = await fetch("./data/benchmark_data.json");
    if (!resp.ok) {
      throw new Error(`Failed to load benchmark_data.json (${resp.status})`);
    }
    state.data = await resp.json();

    const snapDate = state.data.meta.aa_snapshot.slice(0, 10);
    const footerDateEl = document.getElementById("footer-date");
    if (footerDateEl) footerDateEl.textContent = snapDate;

    const projCount = state.data.projections.length;
    const measCount = state.data.measured_cycles.length;
    const drawerSubEl = document.getElementById("table-drawer-sub");
    if (drawerSubEl) {
      drawerSubEl.textContent = `Inspect all ${projCount} model/effort projections, ${measCount} empirical runs, confidence intervals, and download CSV`;
    }
    const btnProj = document.querySelector('#table-view-toggle button[data-value="projections"]');
    if (btnProj) btnProj.textContent = `All Models & Efforts (${projCount})`;
    const btnMeas = document.querySelector('#table-view-toggle button[data-value="measured"]');
    if (btnMeas) btnMeas.textContent = `Directly Measured Runs (${measCount})`;

    renderParetoChart();
    renderBarChart();
    renderMomChart();
    initPlanner();
    renderTable();
  }

  window.addEventListener("DOMContentLoaded", () => {
    init().catch((err) => {
      console.error(err);
      const el = document.getElementById("pareto-chart");
      if (el) {
        el.innerHTML = `<p style="padding:20px;color:#dc2626">Failed to load benchmark data: ${err.message}.</p>`;
      }
    });
  });
})();
