import fs from 'node:fs';
import path from 'node:path';
import {
  resilientFetchText,
  resilientFetchJson,
  sanitizeExternalUrl,
  assertSafeOutboundUrl,
} from './http_client.mjs';
import {
  extractJsonLdProducts,
  extractMicrodataAndMetaProducts,
  extractNextDataJson,
  parseClpNumber,
} from './structured_extractor.mjs';
import { annotateMultiStoreMatches } from './product_matcher.mjs';

export function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const TECH_KEYWORDS = [
  'notebook', 'laptop', 'macbook', 'audifon', 'auricular', 'airpods', 'headset',
  'celular', 'iphone', 'samsung', 'xiaomi', 'motorola', 'smartphone', 'telefono',
  'monitor', 'pantalla', 'televisor', 'smart tv', 'oled', 'qled', 'tablet', 'ipad',
  'teclado', 'mouse', 'gamer', 'consola', 'ps5', 'playstation', 'xbox', 'nintendo', 'switch',
  'tarjeta de video', 'rtx', 'radeon', 'procesador', 'ryzen', 'intel', 'ssd', 'nvme', 'disco',
  'ram', 'router', 'impresora', 'parlante', 'jbl', 'sony', 'bose', 'camara', 'smartwatch',
  'garmin', 'reloj inteligente', 'refrigerador', 'lavadora', 'microondas', 'aspiradora', 'freidora',
  'cafetera', 'aire acondicionado', 'estufa',
];

const SUPERMARKET_KEYWORDS = [
  'cafe', 'leche', 'arroz', 'fideos', 'pasta', 'aceite', 'azucar', 'harina', 'avena',
  'cereal', 'yogurt', 'queso', 'mantequilla', 'huevos', 'pan ', 'detergente', 'jabon',
  'shampoo', 'papel higienico', 'servilleta', 'cerveza', 'vino', 'bebida', 'coca cola',
  'jugo', 'agua mineral', 'chocolate', 'galleta', 'atun', 'pollo', 'carne', 'jamon',
  'palta', 'despensa', 'supermercado', 'pañal', 'mascota', 'alimento perro', 'alimento gato',
];

const APPAREL_KEYWORDS = [
  'jean', 'pantalon', 'zapatill', 'zapato', 'botin', 'bota', 'sandalia', 'polera',
  'poleron', 'chaqueta', 'parka', 'cortaviento', 'camisa', 'blusa', 'vestido',
  'falda', 'short', 'bermuda', 'buzo', 'jogger', 'sweater', 'chaleco', 'mochila',
];

/**
 * Detect which connector profile fits a category best when profile === 'auto'.
 */
export function detectCategoryProfile(category) {
  if (category.profile && category.profile !== 'auto') {
    return category.profile;
  }
  const text = normalizeText([category.label, ...(category.queries || [])].join(' '));
  if (SUPERMARKET_KEYWORDS.some((k) => text.includes(normalizeText(k)))) return 'supermarket';
  if (TECH_KEYWORDS.some((k) => text.includes(normalizeText(k)))) return 'tech';
  if (APPAREL_KEYWORDS.some((k) => text.includes(normalizeText(k)))) return 'retail';
  return 'general';
}

/**
 * 1. Knasta Chile aggregator (Paris, Falabella, ABC, Hites, Lider, Mercado Libre, Dafiti, etc.)
 */
async function fetchKnasta(query, order = 'relevance') {
  const url = `https://knasta.cl/results?q=${encodeURIComponent(query)}&order=${encodeURIComponent(order)}`;
  const { text: html } = await resilientFetchText(url, { timeoutMs: 14000 });
  const parsed = extractNextDataJson(html);
  const products = parsed?.props?.pageProps?.initialData?.products || [];

  return products
    .map((p) => {
      if (!p || !(p.current_price > 0)) return null;
      const safeUrl = sanitizeExternalUrl(p.url, 'https://knasta.cl');
      if (!safeUrl) return null;

      const price = Math.round(Number(p.current_price));
      const habitual = p.descriptive?.habitual_price || p.last_variation_price || null;
      let discountPct = null;
      if (habitual && habitual > price) {
        discountPct = Math.round(((habitual - price) / habitual) * 100);
      } else if (typeof p.percent === 'number' && p.percent < 0) {
        discountPct = Math.abs(Math.round(p.percent));
      }

      return {
        id: p.kid || `${p.retail}#${p.product_id}`,
        title: p.title || p.seo_title || 'Sin título',
        brand: p.brand || '',
        store: normalizeStore(p.retail_label || p.retail || 'Tienda'),
        price,
        internetPrice: p.price_internet ? Math.round(Number(p.price_internet)) : null,
        cardPrice: p.price_card ? Math.round(Number(p.price_card)) : null,
        habitualPrice: habitual ? Math.round(Number(habitual)) : null,
        discountPct,
        isBestPrice: Boolean(p.is_best_price),
        state: p.descriptive?.state || 'HABITUAL',
        rating: p.rating_average ? Number(p.rating_average) : null,
        ratingCount: p.rating_total ? Number(p.rating_total) : 0,
        image: sanitizeExternalUrl(p.image || p.thumbnail_image || '', 'https://knasta.cl'),
        url: safeUrl,
        source: 'Knasta',
        updatedDay: p.current_day || null,
      };
    })
    .filter(Boolean);
}

/**
 * 2. Falabella Chile Directo (Inciso 1.1: Falabella + Sodimac + Tottus + Marketplace via __NEXT_DATA__)
 * Extracts CMR/event card price, internet price, and crossed normal price directly.
 */
async function fetchFalabellaDirect(query, limit = 28) {
  const url = `https://www.falabella.com/falabella-cl/search?Ntt=${encodeURIComponent(query)}`;
  const { text: html } = await resilientFetchText(url, { timeoutMs: 15000 });
  const parsed = extractNextDataJson(html);
  const results = parsed?.props?.pageProps?.results;
  if (!Array.isArray(results) || !results.length) return [];

  const out = [];
  for (const item of results.slice(0, limit)) {
    if (!item || !Array.isArray(item.prices) || !item.prices.length) continue;

    let cardPrice = null;
    let internetPrice = null;
    let normalPrice = null;
    let fallbackPrice = null;

    for (const pr of item.prices) {
      const rawVal = Array.isArray(pr.price) ? pr.price[0] : pr.price;
      const val = parseClpNumber(rawVal);
      if (!val) continue;

      if (pr.type === 'cmrPrice' || pr.type === 'eventPrice') {
        cardPrice = cardPrice ? Math.min(cardPrice, val) : val;
      } else if (pr.type === 'internetPrice') {
        internetPrice = internetPrice ? Math.min(internetPrice, val) : val;
      } else if (pr.type === 'normalPrice' || pr.crossed) {
        normalPrice = normalPrice ? Math.max(normalPrice, val) : val;
      } else {
        fallbackPrice = fallbackPrice ? Math.min(fallbackPrice, val) : val;
      }
    }

    const effectivePrice = cardPrice || internetPrice || fallbackPrice;
    if (!effectivePrice || effectivePrice <= 0) continue;

    const safeUrl = sanitizeExternalUrl(item.url, 'https://www.falabella.com');
    if (!safeUrl) continue;

    const habitualCandidate = normalPrice || (cardPrice && internetPrice && internetPrice > cardPrice ? null : null);
    const habitualPrice = habitualCandidate && habitualCandidate > effectivePrice ? habitualCandidate : null;
    const discountPct = habitualPrice ? Math.round(((habitualPrice - effectivePrice) / habitualPrice) * 100) : null;

    // Detect Sodimac / Tottus / Falabella seller inside Falabella unified platform
    const rawSeller = String(item.sellerName || item.Zones || '').toLowerCase();
    let storeName = 'Falabella';
    if (rawSeller.includes('tottus') || safeUrl.includes('/tottus-cl/')) storeName = 'Tottus';
    else if (rawSeller.includes('sodimac') || safeUrl.includes('/sodimac-cl/')) storeName = 'Sodimac';

    const img = sanitizeExternalUrl(item.mediaUrls?.[0] || '', 'https://www.falabella.com');
    const rating = item.rating ? Number(item.rating) : null;
    const ratingCount = item.totalReviews ? parseClpNumber(item.totalReviews) : 0;

    out.push({
      id: `falabella-direct#${item.skuId || item.productId}`,
      title: item.displayName || 'Sin título',
      brand: item.brand || '',
      store: storeName,
      price: effectivePrice,
      internetPrice: internetPrice || effectivePrice,
      cardPrice,
      habitualPrice,
      discountPct,
      isBestPrice: Boolean(discountPct && discountPct >= 30),
      state: discountPct && discountPct >= 20 ? 'OPPORTUNITY' : 'HABITUAL',
      rating: rating && Number.isFinite(rating) ? rating : null,
      ratingCount,
      image: img,
      url: safeUrl,
      source: 'Falabella Directo',
      updatedDay: null,
    });
  }

  return out;
}

/**
 * 3. SoloTodo Ecosystem Connector (Inciso 1.1: powered by SoloTodo/storescraper across 130+ Chilean stores)
 * Queries SoloTodo's public browse + available_entities endpoints for real-time store offers.
 */
let soloTodoStoreCache = { fetchedAt: 0, queryString: '', byId: new Map() };

async function getSoloTodoChileanStores() {
  const SIX_HOURS = 6 * 60 * 60 * 1000;
  if (soloTodoStoreCache.queryString && Date.now() - soloTodoStoreCache.fetchedAt < SIX_HOURS) {
    return soloTodoStoreCache;
  }

  const { data: stores } = await resilientFetchJson(
    'https://publicapi.solotodo.com/stores/?countries=1&types=1',
    { timeoutMs: 10000 }
  );
  if (!Array.isArray(stores)) throw new Error('Catálogo de tiendas SoloTodo inválido');

  const byId = new Map();
  const activeIds = [];
  for (const st of stores) {
    if (st && st.id && st.name) {
      byId.set(st.id, normalizeStore(st.name));
      if (st.last_activation) activeIds.push(`stores=${encodeURIComponent(st.id)}`);
    }
  }

  soloTodoStoreCache = {
    fetchedAt: Date.now(),
    queryString: activeIds.join('&'),
    byId,
  };
  return soloTodoStoreCache;
}

async function fetchSoloTodo(query, maxProducts = 6) {
  const { queryString, byId } = await getSoloTodoChileanStores();
  if (!queryString) return [];

  const browseUrl = `https://publicapi.solotodo.com/products/browse/?search=${encodeURIComponent(query)}&page_size=${maxProducts}&ordering=relevance&${queryString}`;
  const { data: browse } = await resilientFetchJson(browseUrl, { timeoutMs: 12000 });
  const buckets = browse?.results || [];
  if (!buckets.length) return [];

  const productMeta = new Map();
  for (const b of buckets) {
    const entry = b?.product_entries?.[0];
    const prod = entry?.product;
    if (prod?.id) {
      productMeta.set(prod.id, {
        name: prod.name,
        brand: prod.brand?.name || '',
        slug: prod.slug || '',
      });
    }
  }

  const idsParam = [...productMeta.keys()].map((id) => `ids=${encodeURIComponent(id)}`).join('&');
  if (!idsParam) return [];

  const entUrl = `https://publicapi.solotodo.com/products/available_entities/?${idsParam}&${queryString}`;
  const { data: entData } = await resilientFetchJson(entUrl, { timeoutMs: 12000 });

  const out = [];
  for (const group of entData?.results || []) {
    const prod = group?.product;
    const baseInfo = productMeta.get(prod?.id) || {};
    const image = sanitizeExternalUrl(prod?.picture_url || '', 'https://www.solotodo.cl');
    const brand = prod?.brand?.name || baseInfo.brand || '';

    for (const ent of (group?.entities || []).slice(0, 8)) {
      const reg = ent?.active_registry;
      if (!reg || !reg.is_available) continue;

      const offerPrice = parseClpNumber(reg.offer_price);
      const normalPrice = parseClpNumber(reg.normal_price);
      const price = offerPrice || normalPrice;
      if (!price || price <= 0) continue;

      const storeName = byId.get(ent.store_id || ent.store) || 'Tienda Tech CL';
      const fallbackUrl = prod?.id ? `https://www.solotodo.cl/products/${prod.id}` : '';
      const safeUrl = sanitizeExternalUrl(ent.external_url || fallbackUrl, 'https://www.solotodo.cl');
      if (!safeUrl) continue;

      const cardPrice = offerPrice && normalPrice && offerPrice < normalPrice ? offerPrice : null;
      const internetPrice = normalPrice || price;
      const discountPct =
        cardPrice && normalPrice > cardPrice ? Math.round(((normalPrice - cardPrice) / normalPrice) * 100) : null;

      out.push({
        id: `solotodo#${ent.id}`,
        title: ent.name || prod?.name || baseInfo.name || 'Producto',
        brand,
        store: storeName,
        price,
        internetPrice,
        cardPrice,
        habitualPrice: normalPrice > price ? normalPrice : null,
        discountPct,
        isBestPrice: false,
        state: discountPct && discountPct >= 15 ? 'OPPORTUNITY' : 'HABITUAL',
        rating: null,
        ratingCount: 0,
        image,
        url: safeUrl,
        source: 'SoloTodo',
        updatedDay: reg.timestamp ? reg.timestamp.slice(0, 10) : null,
      });
    }
  }

  return out;
}

/**
 * 4. Structured HTML Store Connector (Inciso 1.1 & 1.2: Hites, Jumbo, Santa Isabel, Bata & custom stores)
 * Uses universal JSON-LD + Microdata/OpenGraph fallback extraction.
 */
async function fetchStructuredHtmlStore({ storeName, searchUrl, baseUrl, sourceLabel }) {
  const { text: html } = await resilientFetchText(searchUrl, { timeoutMs: 14000 });
  const jsonLdItems = extractJsonLdProducts(html, { storeName, baseUrl, sourceLabel });
  if (jsonLdItems.length) return jsonLdItems;
  return extractMicrodataAndMetaProducts(html, { storeName, baseUrl, sourceLabel });
}

/**
 * 5. Chilean VTEX Stores (Levi's CL, Ferouch, The Line, Reebok CL, etc.)
 */
async function fetchVtex(storeName, baseUrl, query, limit = 15) {
  const origin = baseUrl.replace(/\/$/, '');
  const url = `${origin}/api/catalog_system/pub/products/search/${encodeURIComponent(query)}?_from=0&_to=${limit - 1}`;
  const { data } = await resilientFetchJson(url, { timeoutMs: 12000, allowStatus: [206] });
  if (!Array.isArray(data)) return [];

  const out = [];
  for (const p of data) {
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
    const safeUrl = sanitizeExternalUrl(p.link || '', origin);
    if (!safeUrl) continue;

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
      image: sanitizeExternalUrl(bestImg, origin),
      url: safeUrl,
      source: `${storeName} Directo`,
      updatedDay: null,
    });
  }
  return out;
}

/**
 * 6. Chilean Shopify Stores (Block Store, Lippi, Kaya Unite, etc.)
 */
async function fetchShopify(storeName, baseUrl, query, limit = 10) {
  const origin = baseUrl.replace(/\/$/, '');
  const url = `${origin}/search/suggest.json?q=${encodeURIComponent(query)}&resources[type]=product&resources[limit]=${limit}`;
  const { data } = await resilientFetchJson(url, { timeoutMs: 12000 });
  const products = data?.resources?.results?.products || [];

  const out = [];
  for (const p of products) {
    const price = parseClpNumber(p.price);
    if (!price) continue;

    const rawCompare = parseClpNumber(p.compare_at_price_max || p.compare_at_price_min);
    const habitualPrice = rawCompare > price ? rawCompare : null;
    const discountPct = habitualPrice ? Math.round(((habitualPrice - price) / habitualPrice) * 100) : null;
    const img = sanitizeExternalUrl(p.featured_image?.url || p.image || '', origin);
    const safeUrl = sanitizeExternalUrl(p.url || '', origin);
    if (!safeUrl) continue;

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
      image: img,
      url: safeUrl,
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
    abcdin: 'ABC (La Polar / Abcdin)',
    lapolar: 'ABC (La Polar / Abcdin)',
    'la polar': 'ABC (La Polar / Abcdin)',
    mercadolibre: 'Mercado Libre',
    'mercado libre': 'Mercado Libre',
    falabella: 'Falabella',
    'falabella.com': 'Falabella',
    paris: 'Paris',
    ripley: 'Ripley',
    hites: 'Hites',
    lider: 'Lider',
    tottus: 'Tottus',
    jumbo: 'Jumbo',
    'santa isabel': 'Santa Isabel',
    sodimac: 'Sodimac',
    pcfactory: 'PC Factory',
    'pc factory': 'PC Factory',
    spdigital: 'SP Digital',
    'sp digital': 'SP Digital',
    zapatos: 'Zapatos.cl',
    dafiti: 'Dafiti',
  };
  return map[s] || map[s.toLowerCase()] || s;
}

function dedupeProducts(list) {
  const seen = new Map();
  for (const item of list) {
    const cleanUrl = (item.url || '').split('?')[0].replace(/\/$/, '').toLowerCase();
    const key = cleanUrl || `${item.store}:${item.title}:${item.price}`.toLowerCase();
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, item);
    } else {
      // Keep richest metadata and lowest detected valid price
      const merged = {
        ...existing,
        ...item,
        price: Math.min(existing.price, item.price),
        habitualPrice: item.habitualPrice || existing.habitualPrice,
        cardPrice: item.cardPrice || existing.cardPrice,
        internetPrice: item.internetPrice || existing.internetPrice,
        discountPct: Math.max(existing.discountPct || 0, item.discountPct || 0) || null,
        rating: item.rating || existing.rating,
        ratingCount: Math.max(existing.ratingCount || 0, item.ratingCount || 0),
        image: existing.image || item.image,
      };
      seen.set(key, merged);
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
  const hay = normalizeText(`${item.title || ''} ${item.brand || ''} ${item.url || ''}`);

  if (Array.isArray(category.excludeKeywords) && category.excludeKeywords.length) {
    for (const ex of category.excludeKeywords) {
      const rx = new RegExp(`(^|[^a-z])${normalizeText(ex)}([^a-z]|$)`);
      if (rx.test(hay)) return false;
    }
  }

  const terms = (category.queries || [category.label])
    .join(' ')
    .split(/\s+/)
    .map(normalizeText)
    .filter(
      (w) =>
        w.length >= 3 &&
        !['para', 'con', 'sin', 'por', 'del', 'las', 'los', 'azul', 'negro', 'blanco', 'rojo', 'verde', 'gris', 'hombre', 'mujer', 'calle', 'urbana', 'urbanas'].includes(w)
    );

  if (!terms.length) return true;
  return terms.some((t) => hay.includes(t.slice(0, Math.min(t.length, 6))));
}

/**
 * Quote a single tracked category across Chilean aggregators, direct retail,
 * SoloTodo tech ecosystem, and Chilean supermarkets.
 */
export async function quoteCategory(category) {
  const queries =
    Array.isArray(category.queries) && category.queries.length ? category.queries : [category.label];
  const primaryQuery = queries[0];
  const effectiveProfile = detectCategoryProfile(category);

  const tasks = [];
  const pushSafe = (label, promise) => {
    tasks.push(
      promise.catch((err) => {
        console.warn(`[${label}] ${err.message}`);
        return [];
      })
    );
  };

  // 1. Knasta Chile (multicategory aggregator)
  for (const q of queries) {
    pushSafe(`Knasta relevance "${q}"`, fetchKnasta(q, 'relevance'));
    pushSafe(`Knasta asc "${q}"`, fetchKnasta(q, 'asc'));
  }

  // 2. Falabella Chile Directo (Falabella + Tottus + Sodimac + Marketplace with CMR prices)
  pushSafe(`Falabella Directo "${primaryQuery}"`, fetchFalabellaDirect(primaryQuery));

  // 3. Hites Directo (via universal JSON-LD / Microdata extractor)
  if (effectiveProfile !== 'supermarket') {
    pushSafe(
      `Hites "${primaryQuery}"`,
      fetchStructuredHtmlStore({
        storeName: 'Hites',
        searchUrl: `https://www.hites.com/search?q=${encodeURIComponent(primaryQuery)}`,
        baseUrl: 'https://www.hites.com',
        sourceLabel: 'Hites Directo',
      })
    );
  }

  // 4. SoloTodo Tech/Electro Ecosystem (130+ Chilean stores: PC Factory, SP Digital, Winpy, Ripley, Paris, etc.)
  if (effectiveProfile === 'tech' || effectiveProfile === 'general' || effectiveProfile === 'all') {
    pushSafe(`SoloTodo "${primaryQuery}"`, fetchSoloTodo(primaryQuery));
  }

  // 5. Chilean Supermarkets (Jumbo & Santa Isabel direct JSON-LD, inspired by maogaz/scrap-chilean-supermarkets)
  if (effectiveProfile === 'supermarket' || effectiveProfile === 'all') {
    pushSafe(
      `Jumbo "${primaryQuery}"`,
      fetchStructuredHtmlStore({
        storeName: 'Jumbo',
        searchUrl: `https://www.jumbo.cl/busqueda?ft=${encodeURIComponent(primaryQuery)}`,
        baseUrl: 'https://www.jumbo.cl',
        sourceLabel: 'Jumbo Directo',
      })
    );
    pushSafe(
      `Santa Isabel "${primaryQuery}"`,
      fetchStructuredHtmlStore({
        storeName: 'Santa Isabel',
        searchUrl: `https://www.santaisabel.cl/busqueda?ft=${encodeURIComponent(primaryQuery)}`,
        baseUrl: 'https://www.santaisabel.cl',
        sourceLabel: 'Santa Isabel Directo',
      })
    );
  }

  // 6. Apparel, Footwear & Retail specialty stores (VTEX + Shopify + Bata CL)
  if (effectiveProfile === 'retail' || effectiveProfile === 'general' || effectiveProfile === 'all' || category.vtexStores) {
    const defaultRetailVtex = [
      { name: "Levi's Chile", url: 'https://www.levi.cl', query: primaryQuery },
      { name: 'Ferouch', url: 'https://www.ferouch.cl', query: primaryQuery },
      { name: "O'Neill Chile", url: 'https://www.oneill.cl', query: primaryQuery },
      { name: 'The Line', url: 'https://www.theline.cl', query: primaryQuery },
      { name: 'Reebok Chile', url: 'https://www.reebok.cl', query: primaryQuery },
    ];

    const defaultRetailShopify = [
      { name: 'Lee Chile', url: 'https://www.leejeans.cl', query: primaryQuery },
      { name: 'Wrangler Chile', url: 'https://www.wrangler.cl', query: primaryQuery },
      { name: 'Block Store', url: 'https://www.blockstore.cl', query: primaryQuery },
      { name: 'Lippi', url: 'https://www.lippioutdoor.com', query: primaryQuery },
      { name: 'Kaya Unite', url: 'https://www.kayaunite.com', query: primaryQuery },
    ];

    const mergeByOrigin = (customList, defaults) => {
      const map = new Map();
      for (const st of customList || []) {
        if (st?.url) map.set(st.url.replace(/\/$/, '').toLowerCase(), st);
      }
      for (const st of defaults) {
        const key = st.url.replace(/\/$/, '').toLowerCase();
        if (!map.has(key)) map.set(key, st);
      }
      return [...map.values()];
    };

    const vtexStores =
      effectiveProfile === 'retail' || effectiveProfile === 'all'
        ? mergeByOrigin(category.vtexStores, defaultRetailVtex)
        : category.vtexStores || [];

    for (const st of vtexStores) {
      pushSafe(`VTEX ${st.name}`, fetchVtex(st.name, st.url, st.query || primaryQuery));
    }

    const shopifyStores =
      effectiveProfile === 'retail' || effectiveProfile === 'all'
        ? mergeByOrigin(category.shopifyStores, defaultRetailShopify)
        : category.shopifyStores || [];

    for (const st of shopifyStores) {
      pushSafe(`Shopify ${st.name}`, fetchShopify(st.name, st.url, st.query || primaryQuery));
    }

    if (effectiveProfile === 'retail' || effectiveProfile === 'all') {
      pushSafe(
        `Bata CL "${primaryQuery}"`,
        fetchStructuredHtmlStore({
          storeName: 'Bata',
          searchUrl: `https://www.bata.com/cl/search?q=${encodeURIComponent(primaryQuery)}`,
          baseUrl: 'https://www.bata.com',
          sourceLabel: 'Bata Directo',
        })
      );
    }
  }

  // 7. Optional user-supplied custom store URLs (extracted via JSON-LD / Microdata / OpenGraph with SSRF check)
  if (Array.isArray(category.customStores)) {
    for (const cs of category.customStores) {
      if (!cs?.url) continue;
      const targetUrl = cs.url.includes('{q}')
        ? cs.url.replace(/\{q\}/g, encodeURIComponent(primaryQuery))
        : cs.url;
      try {
        const parsed = assertSafeOutboundUrl(targetUrl);
        const storeName = cs.name || parsed.hostname.replace(/^www\./, '');
        pushSafe(
          `Custom ${storeName}`,
          fetchStructuredHtmlStore({
            storeName,
            searchUrl: parsed.toString(),
            baseUrl: parsed.origin,
            sourceLabel: `${storeName} (Extractor 1.2)`,
          })
        );
      } catch (err) {
        console.warn(`[Custom Store bloqueada] ${err.message}`);
      }
    }
  }

  const results = await Promise.all(tasks);
  const merged = annotateMultiStoreMatches(
    dedupeProducts(results.flat()).filter((item) => isRelevant(item, category))
  );
  const stats = computeStats(merged);
  stats.multiStoreGroups = merged.filter((p) => p.isClusterLeader && p.multiStoreCount > 1).length;

  // Build quick external search links adapted to the active profile
  const primaryQ = encodeURIComponent(primaryQuery);
  const mlSlug = encodeURIComponent(primaryQuery.trim().replace(/\s+/g, '-'));
  const directLinks = [
    { store: 'Falabella', url: `https://www.falabella.com/falabella-cl/search?Ntt=${primaryQ}` },
    { store: 'Paris', url: `https://www.paris.cl/search?q=${primaryQ}` },
    { store: 'Ripley', url: `https://simple.ripley.cl/search/${primaryQ}` },
    { store: 'Mercado Libre', url: `https://listado.mercadolibre.cl/${mlSlug}` },
    { store: 'Knasta', url: `https://knasta.cl/results?q=${primaryQ}` },
  ];

  if (effectiveProfile === 'tech' || effectiveProfile === 'all') {
    directLinks.unshift({ store: 'SoloTodo', url: `https://www.solotodo.cl/search?search=${primaryQ}` });
    directLinks.push({ store: 'PC Factory', url: `https://www.pcfactory.cl/buscar?valor=${primaryQ}` });
  } else if (effectiveProfile === 'supermarket') {
    directLinks.unshift(
      { store: 'Jumbo', url: `https://www.jumbo.cl/busqueda?ft=${primaryQ}` },
      { store: 'Santa Isabel', url: `https://www.santaisabel.cl/busqueda?ft=${primaryQ}` },
      { store: 'Lider', url: `https://www.lider.cl/supermercado/search?query=${primaryQ}` }
    );
  } else {
    directLinks.push({ store: 'Hites', url: `https://www.hites.com/search?q=${primaryQ}` });
  }

  return {
    id: category.id,
    label: category.label,
    profile: effectiveProfile,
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
