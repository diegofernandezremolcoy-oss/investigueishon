import { sanitizeExternalUrl } from './http_client.mjs';

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

export function parseClpNumber(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  if (!raw) return 0;
  const s = String(raw).trim();
  // Handle floats like "14990.0" or "10582.00" vs Chilean thousand-dot format "19.990"
  if (/^\d+\.\d{1,2}$/.test(s)) {
    return Math.round(Number(s));
  }
  const digits = s.replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

function isProductType(typeVal) {
  if (!typeVal) return false;
  const list = Array.isArray(typeVal) ? typeVal : [typeVal];
  return list.some((t) => /(^|\/)Product$/i.test(String(t)));
}

function isItemListType(typeVal) {
  if (!typeVal) return false;
  const list = Array.isArray(typeVal) ? typeVal : [typeVal];
  return list.some((t) => /(^|\/)ItemList$/i.test(String(t)));
}

function normalizeJsonLdProduct(prod, opts) {
  if (!prod || typeof prod !== 'object') return null;

  const { storeName, baseUrl, sourceLabel } = opts;
  const rawOffers = prod.offers;
  if (!rawOffers) return null;

  const offerList = Array.isArray(rawOffers)
    ? rawOffers
    : Array.isArray(rawOffers.offers)
      ? rawOffers.offers
      : [rawOffers];

  let bestPrice = 0;
  let highPrice = 0;

  for (const off of offerList) {
    if (!off || typeof off !== 'object') continue;
    const p = parseClpNumber(off.lowPrice ?? off.price);
    const hi = parseClpNumber(off.highPrice);
    if (p > 0 && (!bestPrice || p < bestPrice)) bestPrice = p;
    if (hi > highPrice) highPrice = hi;
  }

  if (!bestPrice && typeof rawOffers === 'object') {
    bestPrice = parseClpNumber(rawOffers.lowPrice ?? rawOffers.price);
    highPrice = Math.max(highPrice, parseClpNumber(rawOffers.highPrice));
  }

  if (!bestPrice || bestPrice <= 0) return null;

  const rawUrl = prod.url || offerList[0]?.url || '';
  const url = sanitizeExternalUrl(rawUrl, baseUrl);
  if (!url) return null;

  const title = decodeHtmlEntities(prod.name || '');
  if (!title) return null;

  const rawBrand = typeof prod.brand === 'string' ? prod.brand : prod.brand?.name || '';
  const brand = decodeHtmlEntities(rawBrand);

  const rawImg = Array.isArray(prod.image)
    ? typeof prod.image[0] === 'string'
      ? prod.image[0]
      : prod.image[0]?.url
    : typeof prod.image === 'string'
      ? prod.image
      : prod.image?.url || '';
  const image = sanitizeExternalUrl(rawImg, baseUrl);

  const habitualPrice = highPrice > bestPrice ? highPrice : null;
  const discountPct = habitualPrice ? Math.round(((habitualPrice - bestPrice) / habitualPrice) * 100) : null;

  const aggRating = prod.aggregateRating;
  const rating = aggRating?.ratingValue ? Number(aggRating.ratingValue) : null;
  const ratingCount = aggRating?.reviewCount || aggRating?.ratingCount ? parseClpNumber(aggRating.reviewCount || aggRating.ratingCount) : 0;

  const sku = prod.sku || prod.productID || prod.identifier || url;

  return {
    id: `${storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}#${sku}`,
    title,
    brand,
    store: storeName,
    price: bestPrice,
    internetPrice: bestPrice,
    cardPrice: null,
    habitualPrice,
    discountPct,
    isBestPrice: false,
    state: discountPct && discountPct >= 20 ? 'OPPORTUNITY' : 'HABITUAL',
    rating: rating && Number.isFinite(rating) ? rating : null,
    ratingCount,
    image,
    url,
    source: sourceLabel || `${storeName} Directo`,
    updatedDay: null,
  };
}

/**
 * Universal JSON-LD product extractor (inspired by scrapinghub/extruct).
 * Supports @graph, arrays, schema.org/ItemList, and standalone schema.org/Product blocks.
 */
export function extractJsonLdProducts(html, opts = {}) {
  if (!html) return [];
  const storeName = opts.storeName || 'Tienda';
  const baseUrl = opts.baseUrl || '';
  const sourceLabel = opts.sourceLabel || `${storeName} Directo`;

  const matches = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const items = [];

  const visitNode = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const child of node) visitNode(child);
      return;
    }
    if (typeof node !== 'object') return;

    if (Array.isArray(node['@graph'])) {
      visitNode(node['@graph']);
    }

    if (isItemListType(node['@type']) && Array.isArray(node.itemListElement)) {
      for (const el of node.itemListElement) {
        if (!el) continue;
        const candidate = el.item && typeof el.item === 'object' ? { url: el.url, name: el.name, ...el.item } : el;
        const mapped = normalizeJsonLdProduct(candidate, { storeName, baseUrl, sourceLabel });
        if (mapped) items.push(mapped);
      }
      return;
    }

    if (isProductType(node['@type'])) {
      const mapped = normalizeJsonLdProduct(node, { storeName, baseUrl, sourceLabel });
      if (mapped) items.push(mapped);
    }
  };

  for (const m of matches) {
    const rawBlock = m[1]?.trim();
    if (!rawBlock) continue;
    try {
      visitNode(JSON.parse(rawBlock));
    } catch {
      // Some stores emit trailing commas or unescaped control chars in JSON-LD
      try {
        const cleaned = rawBlock.replace(/[\u0000-\u001F]+/g, ' ');
        visitNode(JSON.parse(cleaned));
      } catch {
        // Ignore malformed JSON-LD block
      }
    }
  }

  return items;
}

/**
 * Fallback Microdata & OpenGraph extractor (inspired by extruct + microlinkhq/metascraper).
 * Extracts schema.org/Product microdata cards or single-product OG price metatags.
 */
export function extractMicrodataAndMetaProducts(html, opts = {}) {
  if (!html) return [];
  const storeName = opts.storeName || 'Tienda';
  const baseUrl = opts.baseUrl || '';
  const sourceLabel = opts.sourceLabel || `${storeName} Directo`;
  const items = [];

  // 1. HTML Microdata product blocks (itemtype="...schema.org/Product")
  const blocks = html.split(/itemtype=["']https?:\/\/schema\.org\/Product["']/i).slice(1);
  for (const rawChunk of blocks.slice(0, 40)) {
    const chunk = rawChunk.slice(0, 6000);
    const nameMatch =
      chunk.match(/itemprop=["']name["'][^>]*content=["']([^"']+)["']/i) ||
      chunk.match(/itemprop=["']name["'][^>]*>([^<]+)</i);
    const priceMatch =
      chunk.match(/itemprop=["'](?:lowPrice|price)["'][^>]*content=["']([^"']+)["']/i) ||
      chunk.match(/itemprop=["'](?:lowPrice|price)["'][^>]*>([^<]+)</i);
    const urlMatch = chunk.match(/itemprop=["']url["'][^>]*href=["']([^"']+)["']/i) || chunk.match(/href=["']([^"']+)["']/i);
    const imgMatch =
      chunk.match(/itemprop=["']image["'][^>]*src=["']([^"']+)["']/i) ||
      chunk.match(/itemprop=["']image["'][^>]*content=["']([^"']+)["']/i);
    const brandMatch =
      chunk.match(/itemprop=["']brand["'][^>]*content=["']([^"']+)["']/i) ||
      chunk.match(/itemprop=["']brand["'][^>]*>([^<]+)</i);

    const price = parseClpNumber(priceMatch?.[1]);
    const title = decodeHtmlEntities(nameMatch?.[1] || '');
    const url = sanitizeExternalUrl(urlMatch?.[1] || '', baseUrl);
    if (price > 0 && title && url) {
      items.push({
        id: `${storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-md#${url}`,
        title,
        brand: decodeHtmlEntities(brandMatch?.[1] || ''),
        store: storeName,
        price,
        internetPrice: price,
        cardPrice: null,
        habitualPrice: null,
        discountPct: null,
        isBestPrice: false,
        state: 'HABITUAL',
        rating: null,
        ratingCount: 0,
        image: sanitizeExternalUrl(imgMatch?.[1] || '', baseUrl),
        url,
        source: sourceLabel,
        updatedDay: null,
      });
    }
  }

  if (items.length) return items;

  // 2. OpenGraph / Product meta fallback for direct product URLs (metascraper pattern)
  const getMeta = (key) => {
    const rx = new RegExp(
      `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
      'i'
    );
    const m = html.match(rx);
    return decodeHtmlEntities(m?.[1] || m?.[2] || '');
  };

  const ogTitle = getMeta('og:title');
  const ogPrice = parseClpNumber(getMeta('product:price:amount') || getMeta('og:price:amount'));
  const ogUrl = sanitizeExternalUrl(getMeta('og:url') || baseUrl, baseUrl);
  const ogImage = sanitizeExternalUrl(getMeta('og:image'), baseUrl);
  const ogBrand = getMeta('product:brand') || '';

  if (ogTitle && ogPrice > 0 && ogUrl) {
    items.push({
      id: `${storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-og#${ogUrl}`,
      title: ogTitle,
      brand: ogBrand,
      store: storeName,
      price: ogPrice,
      internetPrice: ogPrice,
      cardPrice: null,
      habitualPrice: null,
      discountPct: null,
      isBestPrice: false,
      state: 'HABITUAL',
      rating: null,
      ratingCount: 0,
      image: ogImage,
      url: ogUrl,
      source: sourceLabel,
      updatedDay: null,
    });
  }

  return items;
}

export function extractNextDataJson(html) {
  if (!html) return null;
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}
