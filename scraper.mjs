import fs from 'node:fs';
import path from 'node:path';

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'es-CL,es;q=0.9',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
};

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Fetch products from Knasta Chile (aggregates Falabella, Paris, ABC, Hites,
 * Lider, Mercado Libre, Zapatos.cl, etc.) via embedded __NEXT_DATA__.
 */
async function fetchKnasta(query, order = 'relevance') {
  const url = `https://knasta.cl/results?q=${encodeURIComponent(query)}&order=${encodeURIComponent(order)}`;
  const res = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Knasta HTTP ${res.status}`);
  const html = await res.text();
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return [];

  const parsed = JSON.parse(match[1]);
  const initialData = parsed?.props?.pageProps?.initialData;
  const products = initialData?.products || [];

  return products
    .filter((p) => p && p.current_price > 0 && p.url)
    .map((p) => {
      const habitual = p.descriptive?.habitual_price || p.last_variation_price || null;
      let discountPct = null;
      if (habitual && habitual > p.current_price) {
        discountPct = Math.round(((habitual - p.current_price) / habitual) * 100);
      } else if (typeof p.percent === 'number' && p.percent < 0) {
        discountPct = Math.abs(Math.round(p.percent));
      }

      return {
        id: p.kid || `${p.retail}#${p.product_id}`,
        title: p.title || p.seo_title || 'Sin título',
        brand: p.brand || '',
        store: normalizeStore(p.retail_label || p.retail || 'Tienda'),
        price: Number(p.current_price),
        internetPrice: p.price_internet ? Number(p.price_internet) : null,
        cardPrice: p.price_card ? Number(p.price_card) : null,
        habitualPrice: habitual ? Number(habitual) : null,
        discountPct,
        isBestPrice: Boolean(p.is_best_price),
        state: p.descriptive?.state || 'HABITUAL',
        rating: p.rating_average ? Number(p.rating_average) : null,
        ratingCount: p.rating_total ? Number(p.rating_total) : 0,
        image: p.image || p.thumbnail_image || '',
        url: p.url,
        source: 'Knasta',
        updatedDay: p.current_day || null,
      };
    });
}

/**
 * Fetch products directly from Hites Chile via schema.org ItemList JSON-LD.
 */
async function fetchHites(query) {
  const url = `https://www.hites.com/search?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Hites HTTP ${res.status}`);
  const html = await res.text();
  const matches = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];

  const items = [];
  for (const m of matches) {
    try {
      const data = JSON.parse(m[1]);
      if (data['@type'] === 'ItemList' && Array.isArray(data.itemListElement)) {
        for (const el of data.itemListElement) {
          const prod = el.item;
          if (!prod || !prod.offers) continue;
          const offer = Array.isArray(prod.offers) ? prod.offers[0] : prod.offers;
          const price = Number(offer?.price || offer?.lowPrice || 0);
          if (!price || !prod.url) continue;
          items.push({
            id: `hites-direct#${prod.sku || prod.identifier || prod.url}`,
            title: prod.name || 'Sin título',
            brand: typeof prod.brand === 'string' ? prod.brand : prod.brand?.name || '',
            store: 'Hites',
            price,
            internetPrice: price,
            cardPrice: null,
            habitualPrice: null,
            discountPct: null,
            isBestPrice: false,
            state: 'HABITUAL',
            rating: null,
            ratingCount: 0,
            image: Array.isArray(prod.image) ? prod.image[0] : prod.image || '',
            url: prod.url,
            source: 'Hites Directo',
            updatedDay: null,
          });
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return items;
}

/**
 * Fetch products from Chilean VTEX stores (Levi's CL, Ferouch, The Line, Reebok CL, etc.)
 */
async function fetchVtex(storeName, baseUrl, query, limit = 15) {
  const url = `${baseUrl.replace(/\/$/, '')}/api/catalog_system/pub/products/search/${encodeURIComponent(query)}?_from=0&_to=${limit - 1}`;
  const res = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok && res.status !== 206) throw new Error(`${storeName} HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data)) return [];

  const out = [];
  for (const p of data) {
    // Pick first available SKU with a valid price
    let bestOffer = null;
    let bestImg = '';
    for (const sku of p.items || []) {
      const img = sku.images?.[0]?.imageUrl || '';
      for (const seller of sku.sellers || []) {
        const offer = seller.commertialOffer;
        if (offer && offer.Price > 0) {
          if (!bestOffer || (offer.IsAvailable && !bestOffer.IsAvailable) || offer.Price < bestOffer.Price) {
            bestOffer = offer;
            bestImg = img || bestImg;
          }
        }
      }
    }
    if (!bestOffer || bestOffer.Price <= 0) continue;

    const price = Math.round(Number(bestOffer.Price));
    const listPrice = bestOffer.ListPrice && bestOffer.ListPrice > price ? Math.round(Number(bestOffer.ListPrice)) : null;
    const discountPct = listPrice ? Math.round(((listPrice - price) / listPrice) * 100) : null;
    const link = p.link?.startsWith('http') ? p.link : `${baseUrl.replace(/\/$/, '')}${p.link || ''}`;

    out.push({
      id: `vtex-${storeName.toLowerCase()}#${p.productId}`,
      title: p.productName || p.productTitle || 'Sin título',
      brand: p.brand || storeName,
      store: storeName,
      price,
      internetPrice: price,
      cardPrice: null,
      habitualPrice: listPrice,
      discountPct,
      isBestPrice: false,
      state: discountPct && discountPct >= 20 ? 'OPPORTUNITY' : 'HABITUAL',
      rating: null,
      ratingCount: 0,
      image: bestImg,
      url: link,
      source: `${storeName} Directo`,
      updatedDay: null,
    });
  }
  return out;
}

/**
 * Fetch products from Chilean Shopify stores (Block Store, Lippi, etc.)
 */
async function fetchShopify(storeName, baseUrl, query, limit = 10) {
  const origin = baseUrl.replace(/\/$/, '');
  const url = `${origin}/search/suggest.json?q=${encodeURIComponent(query)}&resources[type]=product&resources[limit]=${limit}`;
  const res = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`${storeName} HTTP ${res.status}`);
  const data = await res.json();
  const products = data?.resources?.results?.products || [];

  const out = [];
  for (const p of products) {
    const rawPrice = Number(String(p.price || '0').replace(/[^0-9.]/g, ''));
    const price = Math.round(rawPrice);
    if (!price) continue;

    const rawCompare = Number(String(p.compare_at_price_max || p.compare_at_price_min || '0').replace(/[^0-9.]/g, ''));
    const habitualPrice = rawCompare > price ? Math.round(rawCompare) : null;
    const discountPct = habitualPrice ? Math.round(((habitualPrice - price) / habitualPrice) * 100) : null;
    const img = p.featured_image?.url || p.image || '';
    const link = p.url?.startsWith('http') ? p.url : `${origin}${p.url || ''}`;

    out.push({
      id: `shopify-${storeName.toLowerCase()}#${p.id}`,
      title: p.title || 'Sin título',
      brand: p.vendor || storeName,
      store: storeName,
      price,
      internetPrice: price,
      cardPrice: null,
      habitualPrice,
      discountPct,
      isBestPrice: false,
      state: discountPct && discountPct >= 20 ? 'OPPORTUNITY' : 'HABITUAL',
      rating: null,
      ratingCount: 0,
      image: img.startsWith('//') ? `https:${img}` : img,
      url: link,
      source: `${storeName} Directo`,
      updatedDay: null,
    });
  }
  return out;
}

function normalizeStore(raw) {
  const s = String(raw || '').trim();
  const map = {
    abc: 'ABC (La Polar / Abcdin)',
    Abc: 'ABC (La Polar / Abcdin)',
    mercadolibre: 'Mercado Libre',
    Mercadolibre: 'Mercado Libre',
    falabella: 'Falabella',
    paris: 'Paris',
    ripley: 'Ripley',
    hites: 'Hites',
    lider: 'Lider',
    zapatos: 'Zapatos.cl',
    dafiti: 'Dafiti',
  };
  return map[s] || map[s.toLowerCase()] || s;
}

function dedupeProducts(list) {
  const seen = new Map();
  for (const item of list) {
    const key = (item.url || `${item.store}:${item.title}:${item.price}`).split('?')[0].toLowerCase();
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, item);
    } else if ((item.habitualPrice && !existing.habitualPrice) || item.price < existing.price) {
      seen.set(key, { ...existing, ...item });
    }
  }
  return [...seen.values()];
}

function computeStats(products) {
  if (!products.length) {
    return {
      count: 0,
      minPrice: null,
      maxPrice: null,
      avgPrice: null,
      medianPrice: null,
      cheapestItem: null,
      bestDeal: null,
      stores: [],
    };
  }

  const sorted = [...products].sort((a, b) => a.price - b.price);
  const prices = sorted.map((p) => p.price);
  const sum = prices.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(prices.length / 2);
  const medianPrice =
    prices.length % 2 === 0 ? Math.round((prices[mid - 1] + prices[mid]) / 2) : prices[mid];

  const withDiscount = products
    .filter((p) => p.discountPct && p.discountPct > 0)
    .sort((a, b) => b.discountPct - a.discountPct || a.price - b.price);

  const storeMap = new Map();
  for (const p of products) {
    const cur = storeMap.get(p.store) || { store: p.store, count: 0, minPrice: Infinity, avgSum: 0 };
    cur.count += 1;
    cur.avgSum += p.price;
    if (p.price < cur.minPrice) cur.minPrice = p.price;
    storeMap.set(p.store, cur);
  }

  const stores = [...storeMap.values()]
    .map((s) => ({
      store: s.store,
      count: s.count,
      minPrice: s.minPrice,
      avgPrice: Math.round(s.avgSum / s.count),
    }))
    .sort((a, b) => a.minPrice - b.minPrice);

  return {
    count: products.length,
    minPrice: sorted[0].price,
    maxPrice: sorted[sorted.length - 1].price,
    avgPrice: Math.round(sum / prices.length),
    medianPrice,
    cheapestItem: sorted[0],
    bestDeal: withDiscount[0] || sorted[0],
    stores,
  };
}

function isRelevant(item, category) {
  const hay = normalizeText(`${item.title || ''} ${item.url || ''}`);

  // 1. Exclude unwanted gender/age terms if configured (e.g. mujer/niño for men's jeans)
  if (Array.isArray(category.excludeKeywords) && category.excludeKeywords.length) {
    for (const ex of category.excludeKeywords) {
      const rx = new RegExp(`(^|[^a-z])${normalizeText(ex)}([^a-z]|$)`);
      if (rx.test(hay)) return false;
    }
  }

  // 2. Require at least one core product stem (e.g. "jean", "zapatill")
  const terms = (category.queries || [category.label])
    .join(' ')
    .split(/\s+/)
    .map(normalizeText)
    .filter(
      (w) =>
        w.length >= 4 &&
        !['para', 'azul', 'negro', 'blanco', 'rojo', 'verde', 'gris', 'hombre', 'mujer', 'calle', 'urbana', 'urbanas'].includes(w)
    );

  if (!terms.length) return true;
  return terms.some((t) => hay.includes(t.slice(0, Math.min(t.length, 6))));
}

/**
 * Quote a single tracked category across Knasta + direct Chilean retail stores.
 */
export async function quoteCategory(category) {
  const queries = Array.isArray(category.queries) && category.queries.length
    ? category.queries
    : [category.label];

  const tasks = [];

  // 1. Knasta Chile (Paris, Falabella, ABC, Hites, Lider, Mercado Libre, etc.)
  for (const q of queries) {
    tasks.push(
      fetchKnasta(q, 'relevance').catch((err) => {
        console.warn(`[Knasta relevance "${q}"] ${err.message}`);
        return [];
      })
    );
    tasks.push(
      fetchKnasta(q, 'asc').catch((err) => {
        console.warn(`[Knasta asc "${q}"] ${err.message}`);
        return [];
      })
    );
  }

  // 2. Hites directo
  tasks.push(
    fetchHites(queries[0]).catch((err) => {
      console.warn(`[Hites "${queries[0]}"] ${err.message}`);
      return [];
    })
  );

  // 3. Direct Chilean VTEX stores (configured per category or default clothing/footwear set)
  const vtexStores = category.vtexStores || [
    { name: "Levi's Chile", url: 'https://www.levi.cl', query: queries[0] },
    { name: 'Ferouch', url: 'https://www.ferouch.cl', query: queries[0] },
    { name: 'The Line', url: 'https://www.theline.cl', query: queries[0] },
    { name: 'Reebok Chile', url: 'https://www.reebok.cl', query: queries[0] },
  ];

  for (const st of vtexStores) {
    tasks.push(
      fetchVtex(st.name, st.url, st.query || queries[0]).catch((err) => {
        console.warn(`[VTEX ${st.name}] ${err.message}`);
        return [];
      })
    );
  }

  // 4. Direct Chilean Shopify stores
  const shopifyStores = category.shopifyStores || [
    { name: 'Block Store', url: 'https://www.blockstore.cl', query: queries[0] },
    { name: 'Lippi', url: 'https://www.lippioutdoor.com', query: queries[0] },
  ];

  for (const st of shopifyStores) {
    tasks.push(
      fetchShopify(st.name, st.url, st.query || queries[0]).catch((err) => {
        console.warn(`[Shopify ${st.name}] ${err.message}`);
        return [];
      })
    );
  }

  const results = await Promise.all(tasks);
  const merged = dedupeProducts(results.flat()).filter((item) => isRelevant(item, category));
  const stats = computeStats(merged);

  // Build quick external search links for Mercado Libre, Falabella, Ripley, Paris, Knasta, Levi's/Block
  const primaryQ = encodeURIComponent(queries[0]);
  const mlSlug = encodeURIComponent(queries[0].trim().replace(/\s+/g, '-'));
  const directLinks = [
    { store: 'Mercado Libre', url: `https://listado.mercadolibre.cl/${mlSlug}` },
    { store: 'Falabella', url: `https://www.falabella.com/falabella-cl/search?Ntt=${primaryQ}` },
    { store: 'Paris', url: `https://www.paris.cl/search?q=${primaryQ}` },
    { store: 'Ripley', url: `https://simple.ripley.cl/search/${primaryQ}` },
    { store: 'Hites', url: `https://www.hites.com/search?q=${primaryQ}` },
    { store: 'Knasta', url: `https://knasta.cl/results?q=${primaryQ}` },
  ];

  return {
    id: category.id,
    label: category.label,
    queries,
    updatedAt: new Date().toISOString(),
    stats,
    directLinks,
    products: merged,
  };
}

export function loadJsonFile(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch {
    // ignore corrupt cache
  }
  return fallback;
}

export function saveJsonFile(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}
