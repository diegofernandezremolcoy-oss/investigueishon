let hubData = null;
let activeCategory = 'ALL';
let searchQuery = '';
let selectedId = null;
let hoveredId = null;
let viewMode = 'split';

// Force-directed graph physics state
let nodes = [];
let edges = [];
let animId = null;
let cam = { x: 0, y: 0, zoom: 1 };
let dragNode = null;
let isPanning = false;
let panStart = { x: 0, y: 0 };

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg, isErr = false) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.toggle('err', isErr);
  el.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    el.hidden = true;
  }, 3500);
}

async function runAction(id, action) {
  try {
    const res = await fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action }),
    });
    const data = await res.json();
    if (!res.ok) showToast(data.error || 'Error ejecutando acción', true);
    else {
      showToast(data.message || 'Listo');
      if (action === 'open') setTimeout(loadHub, 2200);
    }
  } catch (err) {
    showToast(err.message || 'No se pudo conectar al servidor del Hub', true);
  }
}

function getVisibleProjects() {
  if (!hubData) return [];
  const q = searchQuery.trim().toLowerCase();
  return hubData.projects.filter((p) => {
    if (activeCategory !== 'ALL' && p.category !== activeCategory) return false;
    if (q) {
      const hay = `${p.name} ${p.description} ${p.categoryLabel} ${(p.stack || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderStats() {
  const projs = hubData.projects;
  const running = projs.filter((p) => p.running).length;
  const withGit = projs.filter((p) => p.git?.githubUrl).length;
  const servers = projs.filter((p) => p.kind === 'server').length;

  $('statsBar').innerHTML = `
    <div class="stat-card"><div class="k">Proyectos catalogados</div><div class="v">${projs.length}</div></div>
    <div class="stat-card"><div class="k">Servidores activos ahora</div><div class="v" style="color:#34d399">${running} / ${servers}</div></div>
    <div class="stat-card"><div class="k">Conexiones en el grafo</div><div class="v" style="color:#60a5fa">${hubData.edges.length}</div></div>
    <div class="stat-card"><div class="k">Conectados a GitHub</div><div class="v" style="color:#fbbf24">${withGit}</div></div>
  `;
}

function renderCategories() {
  const counts = {};
  for (const p of hubData.projects) counts[p.category] = (counts[p.category] || 0) + 1;

  let html = `<button type="button" class="cat-pill ${activeCategory === 'ALL' ? 'active' : ''}" data-cat="ALL">Todos (${hubData.projects.length})</button>`;
  for (const c of hubData.categories) {
    html += `
      <button type="button" class="cat-pill ${activeCategory === c.id ? 'active' : ''}" data-cat="${escapeHtml(c.id)}" style="--c:${c.color}">
        <span class="dot"></span>${escapeHtml(c.label)} (${counts[c.id] || 0})
      </button>
    `;
  }
  $('catBar').innerHTML = html;
  $('catBar').querySelectorAll('.cat-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.cat;
      renderCategories();
      renderCards();
    });
  });
}

function renderInspector() {
  const box = $('inspector');
  const p = hubData?.projects.find((x) => x.id === selectedId);
  if (!p) {
    box.innerHTML = `
      <div class="inspector-empty">
        <h3>Inspector de Proyecto</h3>
        <p>Haz clic en cualquier nodo del grafo o tarjeta para ver detalles, conexiones, estado Git y abrirlo con 1 clic.</p>
      </div>
    `;
    return;
  }

  const neighborIds = new Set();
  for (const e of hubData.edges) {
    if (e.source === p.id) neighborIds.add(e.target);
    if (e.target === p.id) neighborIds.add(e.source);
  }
  const neighbors = hubData.projects.filter((x) => neighborIds.has(x.id));

  const statusHtml =
    p.kind === 'server'
      ? `<span class="live-pill ${p.running ? 'on' : 'off'}">● ${p.running ? `CORRIENDO :${p.port}` : `DETENIDO :${p.port}`}</span>`
      : `<span class="live-pill on">● ${p.kind === 'html' ? 'PANEL HTML' : p.kind === 'script' ? 'SCRIPT .BAT' : 'CARPETA'}</span>`;

  const openLabel =
    p.kind === 'server'
      ? p.running
        ? '🌐 Abrir en navegador'
        : '▶ Iniciar servidor'
      : p.kind === 'script'
        ? '▶ Ejecutar'
        : '↗ Abrir';

  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <span class="ins-cat" style="--c:${p.color}">${escapeHtml(p.categoryLabel)}</span>
      ${statusHtml}
    </div>
    <h3 class="ins-title">${escapeHtml(p.name)}</h3>
    <p class="ins-desc">${escapeHtml(p.description)}</p>
    <div class="tags">${(p.stack || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>
    <div class="ins-actions">
      <button type="button" class="btn btn-primary" data-act="open">${openLabel}</button>
      <button type="button" class="btn btn-ghost" data-act="folder">📂 Carpeta</button>
      ${p.hasSecondaryBat ? `<button type="button" class="btn btn-ghost" data-act="secondary">↻ Actualizar</button>` : ''}
      ${p.git?.githubUrl ? `<a class="btn btn-ghost" href="${escapeHtml(p.git.githubUrl)}" target="_blank" rel="noopener noreferrer">🐙 GitHub ↗</a>` : ''}
    </div>
    <div class="ins-meta">
      <div><strong>Ruta:</strong> ${escapeHtml(p.dir)}</div>
      ${p.url ? `<div><strong>URL local:</strong> ${escapeHtml(p.url)}</div>` : ''}
      ${p.git ? `<div><strong>Git:</strong> rama <code>${escapeHtml(p.git.branch)}</code> · ${p.git.dirtyCount === 0 ? 'limpio' : `${p.git.dirtyCount} cambios`}</div>` : ''}
      ${p.mtime ? `<div><strong>Último cambio:</strong> ${new Date(p.mtime).toLocaleString('es-CL')}</div>` : ''}
    </div>
    ${
      neighbors.length
        ? `<div>
            <div class="muted" style="margin-bottom:6px;font-size:0.76rem;">Conectado con (${neighbors.length}):</div>
            <div class="neighbors">
              ${neighbors.map((n) => `<button type="button" class="nb-chip" data-jump="${escapeHtml(n.id)}">${escapeHtml(n.name)}</button>`).join('')}
            </div>
          </div>`
        : ''
    }
  `;

  box.querySelectorAll('[data-act]').forEach((btn) => {
    btn.addEventListener('click', () => runAction(p.id, btn.dataset.act));
  });
  box.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedId = btn.dataset.jump;
      renderInspector();
      renderCards();
    });
  });
}

function renderCards() {
  const list = getVisibleProjects();
  $('cardsCount').textContent = `${list.length} de ${hubData.projects.length} proyectos`;

  $('cardsGrid').innerHTML = list
    .map((p) => {
      const openLabel =
        p.kind === 'server' ? (p.running ? '🌐 Abrir' : '▶ Iniciar') : p.kind === 'script' ? '▶ Ejecutar' : '↗ Abrir';
      const badge =
        p.kind === 'server'
          ? `<span class="live-pill ${p.running ? 'on' : 'off'}">● ${p.running ? `:${p.port}` : 'off'}</span>`
          : '';
      return `
        <article class="card ${selectedId === p.id ? 'selected' : ''}" data-card="${escapeHtml(p.id)}" style="--c:${p.color}">
          <div class="card-top">
            <div>
              <div class="ins-cat" style="--c:${p.color};margin-bottom:4px;">${escapeHtml(p.categoryLabel)}</div>
              <h3>${escapeHtml(p.name)}</h3>
            </div>
            ${badge}
          </div>
          <p>${escapeHtml(p.description)}</p>
          <div class="tags">${(p.stack || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>
          <div class="card-actions">
            <button type="button" class="btn btn-primary btn-xs" data-act="open" data-id="${escapeHtml(p.id)}">${openLabel}</button>
            <button type="button" class="btn btn-ghost btn-xs" data-act="folder" data-id="${escapeHtml(p.id)}">📂 Carpeta</button>
            ${p.git?.githubUrl ? `<a class="btn btn-ghost btn-xs" href="${escapeHtml(p.git.githubUrl)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">🐙 GitHub</a>` : ''}
          </div>
        </article>
      `;
    })
    .join('');

  $('cardsGrid').querySelectorAll('.card').forEach((el) => {
    el.addEventListener('click', () => {
      selectedId = el.dataset.card;
      renderInspector();
      renderCards();
    });
  });
  $('cardsGrid').querySelectorAll('[data-act]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      selectedId = btn.dataset.id;
      renderInspector();
      runAction(btn.dataset.id, btn.dataset.act);
    });
  });
}

// -------- Force-Directed Interactive Graph (Canvas) --------
function initGraphPhysics() {
  const catIndex = {};
  hubData.categories.forEach((c, i) => {
    catIndex[c.id] = i;
  });
  const totalCats = Math.max(1, hubData.categories.length);

  const prevById = new Map(nodes.map((n) => [n.id, n]));
  nodes = hubData.projects.map((p, idx) => {
    const old = prevById.get(p.id);
    if (old) return { ...old, proj: p };
    const angle = ((catIndex[p.category] || 0) / totalCats) * Math.PI * 2 + (idx % 5) * 0.25;
    const radius = 120 + (idx % 4) * 35;
    return {
      id: p.id,
      proj: p,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      vx: 0,
      vy: 0,
      r: p.kind === 'server' || p.id === 'panel-udec' ? 14 : 10,
    };
  });

  const byId = new Map(nodes.map((n) => [n.id, n]));
  edges = hubData.edges
    .map((e) => ({ a: byId.get(e.source), b: byId.get(e.target) }))
    .filter((e) => e.a && e.b);
}

function stepPhysics() {
  const repulsion = 3600;
  const springLen = 105;
  const springK = 0.018;
  const gravity = 0.008;

  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i];
    if (a === dragNode) continue;
    a.vx -= a.x * gravity;
    a.vy -= a.y * gravity;

    for (let j = i + 1; j < nodes.length; j += 1) {
      const b = nodes[j];
      const dx = a.x - b.x || 0.01;
      const dy = a.y - b.y || 0.01;
      const distSq = dx * dx + dy * dy + 25;
      const dist = Math.sqrt(distSq);
      const force = repulsion / distSq;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      if (a !== dragNode) {
        a.vx += fx;
        a.vy += fy;
      }
      if (b !== dragNode) {
        b.vx -= fx;
        b.vy -= fy;
      }
    }
  }

  for (const e of edges) {
    const dx = e.b.x - e.a.x;
    const dy = e.b.y - e.a.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const diff = (dist - springLen) * springK;
    const fx = (dx / dist) * diff;
    const fy = (dy / dist) * diff;
    if (e.a !== dragNode) {
      e.a.vx += fx;
      e.a.vy += fy;
    }
    if (e.b !== dragNode) {
      e.b.vx -= fx;
      e.b.vy -= fy;
    }
  }

  for (const n of nodes) {
    if (n === dragNode) continue;
    n.vx *= 0.84;
    n.vy *= 0.84;
    n.x += n.vx;
    n.y += n.vy;
  }
}

function drawGraph() {
  const canvas = $('graphCanvas');
  if (!canvas || viewMode === 'cards') return;

  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
  }

  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, rect.width, rect.height);

  const visibleSet = new Set(getVisibleProjects().map((p) => p.id));
  const focusId = hoveredId || selectedId;
  const focusNeighbors = new Set();
  if (focusId) {
    focusNeighbors.add(focusId);
    for (const e of edges) {
      if (e.a.id === focusId) focusNeighbors.add(e.b.id);
      if (e.b.id === focusId) focusNeighbors.add(e.a.id);
    }
  }

  ctx.translate(rect.width / 2 + cam.x, rect.height / 2 + cam.y);
  ctx.scale(cam.zoom, cam.zoom);

  // Edges
  for (const e of edges) {
    const bothVis = visibleSet.has(e.a.id) && visibleSet.has(e.b.id);
    const isFocus = focusId && (e.a.id === focusId || e.b.id === focusId);
    ctx.beginPath();
    ctx.moveTo(e.a.x, e.a.y);
    ctx.lineTo(e.b.x, e.b.y);
    ctx.strokeStyle = isFocus
      ? 'rgba(148, 210, 255, 0.72)'
      : bothVis
        ? 'rgba(148, 163, 184, 0.22)'
        : 'rgba(148, 163, 184, 0.05)';
    ctx.lineWidth = isFocus ? 2 : 1.1;
    ctx.stroke();
  }

  // Nodes
  for (const n of nodes) {
    const vis = visibleSet.has(n.id);
    const dimmed = !vis || (focusId && !focusNeighbors.has(n.id));
    const isSel = n.id === selectedId;
    const isHov = n.id === hoveredId;

    // Live running glow ring
    if (n.proj.running && vis) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r + 6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r + (isSel || isHov ? 2.5 : 0), 0, Math.PI * 2);
    ctx.fillStyle = n.proj.color;
    ctx.globalAlpha = dimmed ? 0.22 : 1;
    ctx.fill();

    if (isSel || isHov) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    // Label
    ctx.font = `${isSel || isHov ? '700' : '500'} 11.5px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = dimmed ? 'rgba(226,232,240,0.28)' : '#e2e8f0';
    ctx.fillText(n.proj.name, n.x, n.y + n.r + 15);
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

function animate() {
  stepPhysics();
  drawGraph();
  animId = requestAnimationFrame(animate);
}

function screenToWorld(clientX, clientY) {
  const rect = $('graphCanvas').getBoundingClientRect();
  return {
    x: (clientX - rect.left - rect.width / 2 - cam.x) / cam.zoom,
    y: (clientY - rect.top - rect.height / 2 - cam.y) / cam.zoom,
  };
}

function hitNode(wx, wy) {
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const n = nodes[i];
    const dx = wx - n.x;
    const dy = wy - n.y;
    if (dx * dx + dy * dy <= (n.r + 7) * (n.r + 7)) return n;
  }
  return null;
}

function wireCanvas() {
  const canvas = $('graphCanvas');
  canvas.addEventListener('mousedown', (e) => {
    const w = screenToWorld(e.clientX, e.clientY);
    const hit = hitNode(w.x, w.y);
    if (hit) {
      dragNode = hit;
      selectedId = hit.id;
      renderInspector();
      renderCards();
    } else {
      isPanning = true;
      panStart = { x: e.clientX - cam.x, y: e.clientY - cam.y };
    }
  });

  window.addEventListener('mousemove', (e) => {
    const w = screenToWorld(e.clientX, e.clientY);
    if (dragNode) {
      dragNode.x = w.x;
      dragNode.y = w.y;
      dragNode.vx = 0;
      dragNode.vy = 0;
      return;
    }
    if (isPanning) {
      cam.x = e.clientX - panStart.x;
      cam.y = e.clientY - panStart.y;
      return;
    }
    const hit = hitNode(w.x, w.y);
    hoveredId = hit ? hit.id : null;
    canvas.style.cursor = hit ? 'pointer' : 'grab';
  });

  window.addEventListener('mouseup', () => {
    dragNode = null;
    isPanning = false;
  });

  canvas.addEventListener('dblclick', (e) => {
    const w = screenToWorld(e.clientX, e.clientY);
    const hit = hitNode(w.x, w.y);
    if (hit) runAction(hit.id, 'open');
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      cam.zoom = Math.max(0.45, Math.min(2.4, cam.zoom * factor));
    },
    { passive: false }
  );
}

function setViewMode(mode) {
  viewMode = mode;
  document.querySelectorAll('.vt-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('graphStage').style.display = mode === 'cards' ? 'none' : 'grid';
  $('graphStage').classList.toggle('full-height', mode === 'graph');
  $('cardsSection').style.display = mode === 'graph' ? 'none' : 'block';
}

async function loadHub() {
  const res = await fetch('/api/projects');
  hubData = await res.json();
  if (!selectedId && hubData.projects.length) {
    selectedId = hubData.projects[0].id;
  }
  renderStats();
  renderCategories();
  renderInspector();
  renderCards();
  initGraphPhysics();
  if (!animId) animate();
}

// Event listeners
$('searchInput').addEventListener('input', (e) => {
  searchQuery = e.target.value;
  renderCards();
});
$('rescanBtn').addEventListener('click', async () => {
  await loadHub();
  showToast('Proyectos y puertos actualizados');
});
$('resetViewBtn').addEventListener('click', () => {
  cam = { x: 0, y: 0, zoom: 1 };
});
document.querySelectorAll('.vt-btn').forEach((b) => {
  b.addEventListener('click', () => setViewMode(b.dataset.mode));
});
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    $('searchInput').focus();
  }
});

wireCanvas();
loadHub();
setInterval(loadHub, 20000);
