(function () {
  "use strict";

  const PAGE_STEP = 60;

  const state = {
    data: window.STEAM_DEALS_DATA || null,
    view: "cards",
    preset: "priority",
    visibleLimit: PAGE_STEP,
  };

  const els = {
    regionLabel: document.getElementById("regionLabel"),
    lastUpdatedText: document.getElementById("lastUpdatedText"),
    refreshBtn: document.getElementById("refreshBtn"),
    exportCsvBtn: document.getElementById("exportCsvBtn"),
    toast: document.getElementById("toast"),
    kpiTotal: document.getElementById("kpiTotal"),
    kpiAvgDiscount: document.getElementById("kpiAvgDiscount"),
    kpiMaxDiscount: document.getElementById("kpiMaxDiscount"),
    kpiGems: document.getElementById("kpiGems"),
    kpiMinPrice: document.getElementById("kpiMinPrice"),
    kpiAvgPrice: document.getElementById("kpiAvgPrice"),
    searchInput: document.getElementById("searchInput"),
    minDiscountSelect: document.getElementById("minDiscountSelect"),
    minReviewSelect: document.getElementById("minReviewSelect"),
    maxPriceSelect: document.getElementById("maxPriceSelect"),
    sortSelect: document.getElementById("sortSelect"),
    viewCardsBtn: document.getElementById("viewCardsBtn"),
    viewTableBtn: document.getElementById("viewTableBtn"),
    resultsCount: document.getElementById("resultsCount"),
    dealsContainer: document.getElementById("dealsContainer"),
    loadMoreWrap: document.getElementById("loadMoreWrap"),
    loadMoreBtn: document.getElementById("loadMoreBtn"),
    showAllBtn: document.getElementById("showAllBtn"),
    historyBody: document.getElementById("historyBody"),
    presetBtns: Array.from(document.querySelectorAll(".preset-btn")),
  };

  function formatClp(value) {
    if (value === null || value === undefined) return "—";
    return "CLP$ " + Number(value).toLocaleString("es-CL");
  }

  function formatNumber(value) {
    if (value === null || value === undefined) return "0";
    return Number(value).toLocaleString("es-CL");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(message, isError = false) {
    els.toast.textContent = message;
    els.toast.classList.toggle("error", isError);
    els.toast.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      els.toast.classList.add("hidden");
    }, 6000);
  }

  function reviewClass(pct) {
    if (pct === null || pct === undefined) return "review-mixed";
    if (pct >= 90) return "review-great";
    if (pct >= 75) return "review-good";
    if (pct >= 50) return "review-mixed";
    return "review-bad";
  }

  function trendBadge(game) {
    if (game.price_trend === "down") {
      return `<span class="trend-pill trend-down" title="Bajó desde ${formatClp(game.prev_price_clp)}">↓ Bajó</span>`;
    }
    if (game.price_trend === "up") {
      return `<span class="trend-pill trend-up" title="Subió desde ${formatClp(game.prev_price_clp)}">↑ Subió</span>`;
    }
    if (game.price_trend === "new") {
      return `<span class="trend-pill trend-new">🆕 Hoy</span>`;
    }
    return "";
  }

  function getFilteredGames() {
    if (!state.data || !Array.isArray(state.data.games)) return [];
    const query = els.searchInput.value.trim().toLowerCase();
    const minDiscount = Number(els.minDiscountSelect.value || 0);
    const minReview = Number(els.minReviewSelect.value || 0);
    const maxPrice = Number(els.maxPriceSelect.value || 0);
    const sortBy = els.sortSelect.value;

    let games = state.data.games.filter((g) => {
      if (query && !g.title.toLowerCase().includes(query)) return false;
      if (g.discount_pct < minDiscount) return false;
      if (minReview > 0 && ((g.positive_pct ?? -1) < minReview)) return false;
      if (maxPrice > 0 && g.final_price_clp > maxPrice) return false;
      return true;
    });

    games.sort((a, b) => {
      if (sortBy === "discount") {
        return (b.discount_pct - a.discount_pct) || ((b.positive_pct || 0) - (a.positive_pct || 0));
      }
      if (sortBy === "reviews") {
        return ((b.positive_pct || 0) - (a.positive_pct || 0)) || ((b.review_count || 0) - (a.review_count || 0));
      }
      if (sortBy === "price_asc") {
        return (a.final_price_clp - b.final_price_clp) || (b.priority_score - a.priority_score);
      }
      if (sortBy === "savings") {
        return ((b.savings_clp || 0) - (a.savings_clp || 0)) || (b.priority_score - a.priority_score);
      }
      return (b.priority_score - a.priority_score) || (b.discount_pct - a.discount_pct);
    });

    return games;
  }

  function renderSummary() {
    if (!state.data) return;
    const s = state.data.summary || {};
    els.regionLabel.textContent = state.data.region || "Chile (CLP$)";
    els.lastUpdatedText.textContent = state.data.updated_at_display || "—";
    els.kpiTotal.textContent = formatNumber(s.total_games || 0);
    els.kpiAvgDiscount.textContent = `Descuento promedio: -${s.avg_discount || 0}%`;
    els.kpiMaxDiscount.textContent = `-${s.max_discount || 0}%`;
    els.kpiGems.textContent = formatNumber(s.gems_count || 0);
    els.kpiMinPrice.textContent = formatClp(s.min_price_clp);
    els.kpiAvgPrice.textContent = `Promedio: ${formatClp(s.avg_price_clp)}`;
  }

  function renderDeals(resetLimit = false) {
    if (resetLimit) state.visibleLimit = PAGE_STEP;
    const allGames = getFilteredGames();
    const games = allGames.slice(0, state.visibleLimit);
    els.resultsCount.textContent = `Mostrando ${games.length} de ${allGames.length} coincidencias (catálogo total: ${(state.data?.games || []).length} juegos en oferta)`;

    const remaining = allGames.length - games.length;
    if (remaining > 0) {
      els.loadMoreWrap.classList.remove("hidden");
      els.loadMoreBtn.textContent = `Mostrar ${Math.min(PAGE_STEP, remaining)} más (quedan ${remaining})`;
    } else {
      els.loadMoreWrap.classList.add("hidden");
    }

    if (allGames.length === 0) {
      els.dealsContainer.className = "deals-grid";
      els.dealsContainer.innerHTML = `<div class="empty-state">No hay juegos que coincidan con los filtros actuales. Prueba bajar el descuento o reseñas mínimas.</div>`;
      return;
    }

    if (state.view === "cards") {
      els.dealsContainer.className = "deals-grid";
      els.dealsContainer.innerHTML = games
        .map((g, idx) => {
          const revLabel =
            g.positive_pct !== null && g.positive_pct !== undefined
              ? `${g.positive_pct}% · ${escapeHtml(g.review_summary)}`
              : escapeHtml(g.review_summary || "Sin reseñas");
          const revCount = g.review_count ? `${formatNumber(g.review_count)} reseñas` : "Sin conteo";
          const fallbackImg = escapeHtml(g.capsule_img || "");
          return `
            <article class="deal-card">
              <div class="card-media">
                <img src="${escapeHtml(g.header_img)}" alt="${escapeHtml(g.title)}" loading="lazy"
                  onerror="if(this.dataset.fb){this.src=this.dataset.fb;this.dataset.fb='';}" data-fb="${fallbackImg}" />
                <span class="score-badge">#${idx + 1} · ★ ${g.priority_score}</span>
                <span class="discount-badge">-${g.discount_pct}%</span>
              </div>
              <div class="card-body">
                <div class="card-title-row">
                  <h3 class="card-title">${escapeHtml(g.title)}</h3>
                  ${trendBadge(g)}
                </div>
                <div class="review-row">
                  <span class="review-pill ${reviewClass(g.positive_pct)}">${revLabel}</span>
                  <span class="review-count">${revCount}</span>
                </div>
                <div class="price-footer">
                  <div class="price-block">
                    <span class="price-orig">${formatClp(g.original_price_clp)}</span>
                    <span class="price-final">${formatClp(g.final_price_clp)}</span>
                  </div>
                  <a class="steam-link" href="${escapeHtml(g.url)}" target="_blank" rel="noopener noreferrer">Ver en Steam ↗</a>
                </div>
              </div>
            </article>
          `;
        })
        .join("");
    } else {
      els.dealsContainer.className = "";
      els.dealsContainer.innerHTML = `
        <div class="table-wrap">
          <table class="deals-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Juego</th>
                <th>Puntaje</th>
                <th>Descuento</th>
                <th>Reseñas</th>
                <th>Precio original</th>
                <th>Precio actual</th>
                <th>Ahorro</th>
                <th>Enlace</th>
              </tr>
            </thead>
            <tbody>
              ${games
                .map((g, idx) => {
                  const revText =
                    g.positive_pct !== null && g.positive_pct !== undefined
                      ? `${g.positive_pct}% (${formatNumber(g.review_count)})`
                      : "Sin reseñas";
                  return `
                    <tr>
                      <td>${idx + 1}</td>
                      <td><strong>${escapeHtml(g.title)}</strong> ${trendBadge(g)}</td>
                      <td><strong>${g.priority_score}</strong></td>
                      <td><span class="review-pill review-great">-${g.discount_pct}%</span></td>
                      <td><span class="review-pill ${reviewClass(g.positive_pct)}">${revText}</span></td>
                      <td style="text-decoration:line-through;color:var(--muted)">${formatClp(g.original_price_clp)}</td>
                      <td><strong>${formatClp(g.final_price_clp)}</strong></td>
                      <td>${formatClp(g.savings_clp)}</td>
                      <td><a class="steam-link" href="${escapeHtml(g.url)}" target="_blank" rel="noopener noreferrer">Steam ↗</a></td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `;
    }
  }

  function renderHistory() {
    const snapshots = (state.data?.snapshots || []).slice().reverse();
    if (snapshots.length === 0) {
      els.historyBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--muted)">Aún no hay historial registrado.</td></tr>`;
      return;
    }
    els.historyBody.innerHTML = snapshots
      .map(
        (s) => `
          <tr>
            <td><strong>${escapeHtml(s.date)}</strong></td>
            <td>${escapeHtml(s.updated_at)}</td>
            <td>${formatNumber(s.total_games)}</td>
            <td>-${s.max_discount}%</td>
            <td>${formatNumber(s.gems_count)}</td>
            <td>${formatClp(s.avg_price_clp)}</td>
            <td>${escapeHtml(s.top_game || "—")}</td>
          </tr>
        `
      )
      .join("");
  }

  function applyPreset(preset) {
    state.preset = preset;
    els.presetBtns.forEach((btn) => btn.classList.toggle("active", btn.dataset.preset === preset));
    els.searchInput.value = "";

    if (preset === "priority") {
      els.minDiscountSelect.value = "0";
      els.minReviewSelect.value = "0";
      els.maxPriceSelect.value = "0";
      els.sortSelect.value = "priority";
    } else if (preset === "gems") {
      els.minDiscountSelect.value = "30";
      els.minReviewSelect.value = "85";
      els.maxPriceSelect.value = "0";
      els.sortSelect.value = "priority";
    } else if (preset === "acclaimed") {
      els.minDiscountSelect.value = "10";
      els.minReviewSelect.value = "90";
      els.maxPriceSelect.value = "0";
      els.sortSelect.value = "reviews";
    } else if (preset === "mega") {
      els.minDiscountSelect.value = "75";
      els.minReviewSelect.value = "70";
      els.maxPriceSelect.value = "0";
      els.sortSelect.value = "discount";
    } else if (preset === "cheap") {
      els.minDiscountSelect.value = "20";
      els.minReviewSelect.value = "80";
      els.maxPriceSelect.value = "5000";
      els.sortSelect.value = "price_asc";
    } else {
      els.minDiscountSelect.value = "0";
      els.minReviewSelect.value = "0";
      els.maxPriceSelect.value = "0";
      els.sortSelect.value = "priority";
    }
    renderDeals(true);
  }

  async function refreshNow() {
    if (window.location.protocol === "file:") {
      showToast(
        "Abriste el panel como archivo local. Para actualizar en vivo desde el botón, abre el panel con iniciar_panel.bat (o ejecuta actualizar_precios.bat y recarga).",
        true
      );
      return;
    }

    els.refreshBtn.disabled = true;
    els.refreshBtn.textContent = "Actualizando Steam...";
    try {
      const resp = await fetch("/api/refresh", { method: "POST" });
      if (!resp.ok) throw new Error("Error HTTP " + resp.status);
      const fresh = await resp.json();
      state.data = fresh;
      renderSummary();
      renderDeals();
      renderHistory();
      showToast(`Actualizado: ${fresh.summary.total_games} juegos analizados (${fresh.updated_at_display}).`);
    } catch (err) {
      showToast("No se pudo actualizar en vivo: " + err.message, true);
    } finally {
      els.refreshBtn.disabled = false;
      els.refreshBtn.innerHTML = '<span class="btn-icon">↻</span> Actualizar ahora';
    }
  }

  function exportCsv() {
    const games = getFilteredGames();
    if (!games.length) {
      showToast("No hay juegos para exportar con los filtros actuales.", true);
      return;
    }
    const headers = [
      "Ranking",
      "Titulo",
      "PuntajePrioridad",
      "DescuentoPct",
      "PrecioOriginalCLP",
      "PrecioActualCLP",
      "AhorroCLP",
      "ResenasPositivasPct",
      "TotalResenas",
      "ResumenResenas",
      "URL",
    ];
    const rows = games.map((g, i) => [
      i + 1,
      `"${String(g.title).replace(/"/g, '""')}"`,
      g.priority_score,
      g.discount_pct,
      g.original_price_clp ?? "",
      g.final_price_clp ?? "",
      g.savings_clp ?? "",
      g.positive_pct ?? "",
      g.review_count ?? "",
      `"${String(g.review_summary || "").replace(/"/g, '""')}"`,
      g.url,
    ]);
    const csv = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ofertas-steam-${state.data?.date || "hoy"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function init() {
    // Si se sirve por HTTP, intentar cargar data/deals.json más reciente
    if (window.location.protocol !== "file:") {
      try {
        const resp = await fetch("data/deals.json?t=" + Date.now());
        if (resp.ok) {
          state.data = await resp.json();
        }
      } catch (_) {
        // Fallback a window.STEAM_DEALS_DATA
      }
    }

    renderSummary();
    renderDeals();
    renderHistory();

    els.presetBtns.forEach((btn) =>
      btn.addEventListener("click", () => applyPreset(btn.dataset.preset))
    );
    [els.searchInput, els.minDiscountSelect, els.minReviewSelect, els.maxPriceSelect, els.sortSelect].forEach(
      (el) => el.addEventListener("input", () => renderDeals(true))
    );
    els.loadMoreBtn.addEventListener("click", () => {
      state.visibleLimit += PAGE_STEP;
      renderDeals(false);
    });
    els.showAllBtn.addEventListener("click", () => {
      state.visibleLimit = 99999;
      renderDeals(false);
    });
    els.viewCardsBtn.addEventListener("click", () => {
      state.view = "cards";
      els.viewCardsBtn.classList.add("active");
      els.viewTableBtn.classList.remove("active");
      renderDeals();
    });
    els.viewTableBtn.addEventListener("click", () => {
      state.view = "table";
      els.viewTableBtn.classList.add("active");
      els.viewCardsBtn.classList.remove("active");
      renderDeals();
    });
    els.refreshBtn.addEventListener("click", refreshNow);
    els.exportCsvBtn.addEventListener("click", exportCsv);
  }

  init();
})();
