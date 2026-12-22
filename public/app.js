let appState = null;
let activeCategoryId = null;

const $ = (id) => document.getElementById(id);

function formatCLP(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return '$' + Math.round(Number(n)).toLocaleString('es-CL');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeHref(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''), window.location.origin);
    if (u.protocol === 'https:' || u.protocol === 'http:') return escapeHtml(u.toString());
  } catch {
    // Block malformed or javascript:/data: URLs
  }
  return '#';
}

async function fetchQuotes() {
  const res = await fetch('/api/quotes');
  appState = await res.json();
  if (!activeCategoryId || !appState.config.categories.some((c) => c.id === activeCategoryId)) {
    activeCategoryId = appState.config.categories[0]?.id || null;
  }
  renderAll();
}

function renderAll() {
  if (!appState) return;

  // Header controls
  $('intervalSelect').value = String(appState.config.intervalMinutes || 15);
  $('toggleAutoBtn').textContent = appState.config.autoRefresh ? 'Auto: ON' : 'Auto: PAUSA';
  if ($('ntfyBtn')) {
    $('ntfyBtn').textContent = appState.config.ntfyTopic ? `🔔 ${appState.config.ntfyTopic}` : '🔔 Alertas';
  }
  $('liveDot').classList.toggle('loading', Boolean(appState.isRefreshing));
  $('refreshBtn').disabled = Boolean(appState.isRefreshing);
  $('refreshBtn').textContent = appState.isRefreshing ? 'Actualizando...' : '↻ Actualizar ahora';

  if (appState.lastUpdatedAt) {
    const dt = new Date(appState.lastUpdatedAt);
    $('lastUpdateText').textContent = `Actualizado: ${dt.toLocaleTimeString('es-CL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })}`;
  } else {
    $('lastUpdateText').textContent = 'Obteniendo precios...';
  }

  renderTabs();
  renderActiveCategory();
}

function renderTabs() {
  const bar = $('tabsBar');
  const cats = appState.config.categories || [];
  let html = '';

  for (const cat of cats) {
    const count = appState.results?.[cat.id]?.stats?.count ?? '…';
    const isActive = cat.id === activeCategoryId;
    html += `
      <button class="tab ${isActive ? 'active' : ''}" data-cat="${escapeHtml(cat.id)}">
        <span>${escapeHtml(cat.label)}</span>
        <span class="tab-count">${count}</span>
        ${cats.length > 1 ? `<span class="tab-remove" data-remove="${escapeHtml(cat.id)}" title="Quitar">×</span>` : ''}
      </button>
    `;
  }

  html += `<button class="tab tab-add" id="openAddBtn">+ Agregar producto</button>`;
  bar.innerHTML = html;

  bar.querySelectorAll('.tab[data-cat]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const rem = e.target.closest('.tab-remove');
      if (rem) {
        e.stopPropagation();
        deleteCategory(rem.dataset.remove);
        return;
      }
      activeCategoryId = btn.dataset.cat;
      $('storeFilter').value = 'ALL';
      $('searchInput').value = '';
      renderAll();
    });
  });

  $('openAddBtn').addEventListener('click', () => {
    $('addModal').style.display = 'flex';
    $('newProductInput').focus();
  });
}

function renderActiveCategory() {
  const data = appState.results?.[activeCategoryId];
  if (!data) {
    $('kpiGrid').innerHTML = '';
    $('storeStrip').innerHTML = '';
    $('historyCard').style.display = 'none';
    $('directLinks').innerHTML = '';
    $('productsGrid').innerHTML = `<div class="empty-state">Cargando cotizaciones en vivo...</div>`;
    return;
  }

  const activeCat = (appState.config.categories || []).find((c) => c.id === activeCategoryId);
  const targetPrice = activeCat?.targetPrice || null;
  if ($('targetPriceInput')) {
    $('targetPriceInput').value = targetPrice ? String(targetPrice) : '';
  }

  const { stats, products, directLinks } = data;
  const underTargetCount = targetPrice ? products.filter((p) => p.price <= targetPrice).length : 0;

  // KPIs
  const cheapest = stats.cheapestItem;
  const bestDeal = stats.bestDeal;
  $('kpiGrid').innerHTML = `
    <div class="kpi">
      <div class="kpi-label">Precio más bajo${targetPrice && stats.minPrice <= targetPrice ? ' · 🎯 ¡Meta cumplida!' : ''}</div>
      <div class="kpi-value green">${formatCLP(stats.minPrice)}</div>
      <div class="kpi-sub">
        ${cheapest ? `${escapeHtml(cheapest.store)} · <a href="${safeHref(cheapest.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(cheapest.title)}</a>` : 'Sin datos'}
      </div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Precio promedio / mediana</div>
      <div class="kpi-value">${formatCLP(stats.avgPrice)}</div>
      <div class="kpi-sub">Mediana: ${formatCLP(stats.medianPrice)} · Máx: ${formatCLP(stats.maxPrice)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Mejor oportunidad</div>
      <div class="kpi-value amber">${bestDeal?.discountPct ? `-${bestDeal.discountPct}%` : formatCLP(bestDeal?.price)}</div>
      <div class="kpi-sub">
        ${bestDeal ? `${formatCLP(bestDeal.price)} en ${escapeHtml(bestDeal.store)} · <a href="${safeHref(bestDeal.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(bestDeal.title)}</a>` : '—'}
      </div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Cobertura actual</div>
      <div class="kpi-value">${stats.count}</div>
      <div class="kpi-sub">${stats.stores.length} tiendas${stats.multiStoreGroups ? ` · ${stats.multiStoreGroups} modelos multi-tienda` : ''}${targetPrice ? ` · ${underTargetCount} bajo meta` : ''}</div>
    </div>
  `;

  // Populate store filter & chips
  const selectedStore = $('storeFilter').value || 'ALL';
  $('storeFilter').innerHTML =
    `<option value="ALL">Todas las tiendas (${stats.count})</option>` +
    stats.stores
      .map((s) => `<option value="${escapeHtml(s.store)}">${escapeHtml(s.store)} (${s.count})</option>`)
      .join('');
  if ([...$('storeFilter').options].some((o) => o.value === selectedStore)) {
    $('storeFilter').value = selectedStore;
  }

  $('storeStrip').innerHTML = stats.stores
    .map(
      (s) => `
      <div class="store-chip ${$('storeFilter').value === s.store ? 'selected' : ''}" data-store="${escapeHtml(s.store)}">
        <span>${escapeHtml(s.store)}</span>
        <span class="muted">(${s.count})</span>
        <strong>desde ${formatCLP(s.minPrice)}</strong>
      </div>
    `
    )
    .join('');

  $('storeStrip').querySelectorAll('.store-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const store = chip.dataset.store;
      $('storeFilter').value = $('storeFilter').value === store ? 'ALL' : store;
      renderProducts(products);
      $('storeStrip').querySelectorAll('.store-chip').forEach((c) => {
        c.classList.toggle('selected', c.dataset.store === $('storeFilter').value);
      });
    });
  });

  // Direct store links
  $('directLinks').innerHTML =
    `<span>Abrir búsqueda directa en:</span>` +
    (directLinks || [])
      .map((l) => `<a href="${safeHref(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.store)} ↗</a>`)
      .join('');

  renderHistoryChart(appState.history?.[activeCategoryId] || []);
  renderProducts(products);
}

function renderHistoryChart(points) {
  const card = $('historyCard');
  if (!points || points.length < 2) {
    card.style.display = 'none';
    return;
  }
  card.style.display = 'block';
  $('historyMeta').textContent = `${points.length} registros guardados`;

  const w = 900;
  const h = 110;
  const pad = 16;
  const mins = points.map((p) => p.minPrice);
  const avgs = points.map((p) => p.avgPrice);
  const allVals = [...mins, ...avgs];
  const minV = Math.min(...allVals) * 0.95;
  const maxV = Math.max(...allVals) * 1.05 || 1;

  const toXY = (val, i) => {
    const x = pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((val - minV) / (maxV - minV || 1)) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };

  const minLine = mins.map(toXY).join(' ');
  const avgLine = avgs.map(toXY).join(' ');

  $('historyChart').innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="110" preserveAspectRatio="none">
      <polyline fill="none" stroke="#3b82f6" stroke-width="2.5" points="${avgLine}" />
      <polyline fill="none" stroke="#10b981" stroke-width="2.5" points="${minLine}" />
    </svg>
    <div style="display:flex;gap:16px;font-size:0.78rem;color:#94a3b8;margin-top:4px;">
      <span><b style="color:#10b981">●</b> Precio mínimo (${formatCLP(mins[mins.length - 1])})</span>
      <span><b style="color:#3b82f6">●</b> Precio promedio (${formatCLP(avgs[avgs.length - 1])})</span>
    </div>
  `;
}

function renderProducts(allProducts) {
  const q = ($('searchInput').value || '').trim().toLowerCase();
  const store = $('storeFilter').value;
  const sort = $('sortSelect').value;
  const onlyDeals = $('onlyDealsCheck').checked;
  const groupModels = $('groupModelsCheck')?.checked || false;
  const activeCat = (appState?.config?.categories || []).find((c) => c.id === activeCategoryId);
  const targetPrice = activeCat?.targetPrice || null;

  let list = allProducts.filter((p) => {
    if (groupModels && store === 'ALL' && p.multiStoreCount > 1 && !p.isClusterLeader) return false;
    if (store !== 'ALL' && p.store !== store) return false;
    if (onlyDeals && !(p.discountPct > 0 || p.state === 'OPPORTUNITY' || p.isBestPrice)) return false;
    if (q) {
      const hay = `${p.title} ${p.brand} ${p.store}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sort === 'price_asc') list.sort((a, b) => a.price - b.price);
  else if (sort === 'price_desc') list.sort((a, b) => b.price - a.price);
  else if (sort === 'discount_desc') list.sort((a, b) => (b.discountPct || 0) - (a.discountPct || 0) || a.price - b.price);

  $('resultCount').textContent = `${list.length} de ${allProducts.length} productos`;

  if (!list.length) {
    $('productsGrid').innerHTML = `<div class="empty-state">No hay productos que coincidan con los filtros actuales.</div>`;
    return;
  }

  $('productsGrid').innerHTML = list
    .map(
      (p) => `
      <article class="card ${targetPrice && p.price <= targetPrice ? 'card-target-hit' : ''}">
        <div class="card-img-wrap">
          <span class="store-tag">${escapeHtml(p.store)}</span>
          ${p.discountPct ? `<span class="discount-tag">-${p.discountPct}%</span>` : ''}
          ${targetPrice && p.price <= targetPrice ? `<span class="best-tag">🎯 Bajo meta</span>` : p.isBestPrice ? `<span class="best-tag">★ Mejor precio</span>` : ''}
          ${p.image ? `<img src="${safeHref(p.image)}" alt="${escapeHtml(p.title)}" loading="lazy" />` : '<span class="muted">Sin imagen</span>'}
        </div>
        <div class="card-body">
          <div class="card-brand">${escapeHtml(p.brand || p.store)}${p.source && !p.source.startsWith(p.store) ? ` · <span class="source-hint">vía ${escapeHtml(p.source)}</span>` : ''}</div>
          <h3 class="card-title" title="${escapeHtml(p.title)}">${escapeHtml(p.title)}</h3>
          <div class="price-row">
            <span class="price-now">${formatCLP(p.price)}</span>
            ${p.habitualPrice && p.habitualPrice > p.price ? `<span class="price-old">${formatCLP(p.habitualPrice)}</span>` : ''}
          </div>
          <div class="price-extra">
            ${p.cardPrice && p.internetPrice && p.cardPrice !== p.internetPrice ? `Oferta/Tarjeta: ${formatCLP(p.cardPrice)} · Normal: ${formatCLP(p.internetPrice)}` : p.state === 'OPPORTUNITY' ? 'Oportunidad vs precio habitual' : '&nbsp;'}
          </div>
          ${
            Array.isArray(p.otherStores) && p.otherStores.length
              ? `<div class="multistore-box">
                  <span class="ms-label">También en ${p.otherStores.length} ${p.otherStores.length === 1 ? 'tienda' : 'tiendas'}${p.multiStoreSavings ? ` (ahorras hasta ${formatCLP(p.multiStoreSavings)})` : ''}:</span>
                  <div class="ms-links">
                    ${p.otherStores
                      .map(
                        (o) =>
                          `<a href="${safeHref(o.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(o.store)} ${formatCLP(o.price)}</a>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }
          <div class="card-footer">
            <span class="rating">${p.rating ? `★ ${p.rating.toFixed(1)} (${p.ratingCount})` : ''}</span>
            <a class="link-btn" href="${safeHref(p.url)}" target="_blank" rel="noopener noreferrer">Ver en tienda →</a>
          </div>
        </div>
      </article>
    `
    )
    .join('');
}

async function triggerManualRefresh() {
  $('refreshBtn').disabled = true;
  $('refreshBtn').textContent = 'Actualizando...';
  $('liveDot').classList.add('loading');
  try {
    await fetch('/api/refresh', { method: 'POST' });
    await fetchQuotes();
  } finally {
    $('refreshBtn').disabled = false;
  }
}

async function updateConfig(patch) {
  await fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  await fetchQuotes();
}

async function deleteCategory(id) {
  await fetch(`/api/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  await fetchQuotes();
}

// Event Listeners
$('refreshBtn').addEventListener('click', triggerManualRefresh);
$('intervalSelect').addEventListener('change', (e) => {
  updateConfig({ intervalMinutes: Number(e.target.value) });
});
$('toggleAutoBtn').addEventListener('click', () => {
  updateConfig({ autoRefresh: !appState?.config?.autoRefresh });
});

['searchInput', 'storeFilter', 'sortSelect', 'onlyDealsCheck', 'groupModelsCheck'].forEach((id) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener('input', () => {
    const prods = appState?.results?.[activeCategoryId]?.products || [];
    renderProducts(prods);
  });
});

if ($('saveTargetBtn')) {
  $('saveTargetBtn').addEventListener('click', async () => {
    if (!activeCategoryId) return;
    const raw = Number($('targetPriceInput')?.value || 0);
    await fetch(`/api/categories/${encodeURIComponent(activeCategoryId)}/target`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetPrice: raw > 0 ? raw : null }),
    });
    await fetchQuotes();
  });
}

if ($('ntfyBtn')) {
  $('ntfyBtn').addEventListener('click', async () => {
    const cur = appState?.config?.ntfyTopic || '';
    const next = window.prompt(
      'Ingresa tu tópico secreto de ntfy.sh para recibir alertas push gratis en el celular cuando una prenda baje de tu Precio Meta (déjalo vacío para desactivar):\n\nEjemplo: cotizador-diego-cl',
      cur
    );
    if (next === null) return;
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ntfyTopic: next.trim() }),
    });
    const data = await res.json();
    if (!res.ok) alert(data.error || 'Tópico inválido');
    else await fetchQuotes();
  });
}

$('cancelModalBtn').addEventListener('click', () => {
  $('addModal').style.display = 'none';
});

$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const label = $('newProductInput').value.trim();
  const profile = $('newProfileSelect')?.value || 'auto';
  const customUrl = ($('newCustomUrlInput')?.value || '').trim();
  const targetPrice = Number($('newTargetPriceInput')?.value || 0) || null;
  if (!label) return;
  $('submitAddBtn').disabled = true;
  $('submitAddBtn').textContent = 'Cotizando...';
  try {
    const res = await fetch('/api/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, profile, customUrl, targetPrice }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'No se pudo agregar.');
    } else {
      activeCategoryId = data.category.id;
      $('newProductInput').value = '';
      if ($('newCustomUrlInput')) $('newCustomUrlInput').value = '';
      if ($('newTargetPriceInput')) $('newTargetPriceInput').value = '';
      if ($('newProfileSelect')) $('newProfileSelect').value = 'auto';
      $('addModal').style.display = 'none';
      await fetchQuotes();
    }
  } finally {
    $('submitAddBtn').disabled = false;
    $('submitAddBtn').textContent = 'Agregar y cotizar';
  }
});

// Live countdown & periodic UI sync with server
setInterval(() => {
  if (!appState) return;
  if (!appState.config.autoRefresh || !appState.nextRefreshAt) {
    $('countdownText').textContent = 'Auto: pausado';
    return;
  }
  const diffSec = Math.max(0, Math.floor((new Date(appState.nextRefreshAt).getTime() - Date.now()) / 1000));
  const m = String(Math.floor(diffSec / 60)).padStart(2, '0');
  const s = String(diffSec % 60).padStart(2, '0');
  $('countdownText').textContent = `Próxima: ${m}:${s}`;
  if (diffSec === 0) {
    setTimeout(fetchQuotes, 3500);
  }
}, 1000);

// Poll server every 30s in case a background refresh completed
setInterval(fetchQuotes, 30000);

fetchQuotes();
