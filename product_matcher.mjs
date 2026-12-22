/**
 * Lightweight fuzzy product matcher & multi-store grouping (inspired by MiniSearch / RapidFuzz).
 * Zero external dependencies. Groups identical/equivalent models sold across different Chilean stores
 * (e.g. "Jeans Levi's 501 Original Hombre" in Falabella, Paris, Hites & Levi's CL).
 */

const STOP_WORDS = new Set([
  'hombre', 'mujer', 'unisex', 'adulto', 'calle', 'urbana', 'urbanas', 'urbano', 'urbanos',
  'original', 'nuevo', 'nueva', 'oferta', 'chile', 'color', 'talla', 'para', 'con', 'sin',
  'del', 'las', 'los', 'por', 'the', 'and', 'men', 'mens', 'women', 'pantalon', 'jeans',
  'jean', 'zapatilla', 'zapatillas', 'calzado', 'ropa', 'vestuario',
]);

function normalize(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalBrand(product) {
  const b = normalize(product.brand || '');
  if (b && b !== normalize(product.store || '') && b !== 'generico' && b !== 'sin marca') {
    return b.replace(/\s+chile$/, '').replace(/^levis$/, 'levi s').replace(/levi s/, 'levis');
  }
  return '';
}

function extractTokens(product) {
  const brand = canonicalBrand(product);
  const raw = normalize(`${brand} ${product.title || ''}`);
  const words = raw.split(' ').filter(Boolean);

  const modelCodes = new Set();
  const contentTokens = new Set();

  for (const w of words) {
    if (w === 'levi' || w === 'levis') {
      contentTokens.add('levis');
      continue;
    }
    if (STOP_WORDS.has(w)) continue;
    // Numeric or alphanumeric model codes (e.g. "501", "511", "574", "v2", "xm5", "9060")
    if (/\d/.test(w) && w.length >= 2 && w.length <= 10 && !/^\d+(cm|mm|kg|gr|ml|lt|oz|gb)$/.test(w)) {
      modelCodes.add(w);
    }
    if (w.length >= 3 || /\d/.test(w)) {
      contentTokens.add(w);
    }
  }

  return { brand, modelCodes, contentTokens };
}

function similarityScore(a, b) {
  // Never merge two listings from the exact same store into a "multi-store comparison"
  if (a.item.store === b.item.store) return 0;

  // If both have explicit brands, they must match
  if (a.brand && b.brand && a.brand !== b.brand && !a.brand.includes(b.brand) && !b.brand.includes(a.brand)) {
    return 0;
  }

  // If both have explicit model numbers (e.g. 501 vs 511, 574 vs 550), require at least one shared code!
  if (a.modelCodes.size > 0 && b.modelCodes.size > 0) {
    let sharedCode = false;
    for (const c of a.modelCodes) {
      if (b.modelCodes.has(c)) {
        sharedCode = true;
        break;
      }
    }
    if (!sharedCode) return 0;
  }

  if (!a.contentTokens.size || !b.contentTokens.size) return 0;

  let intersection = 0;
  for (const t of a.contentTokens) {
    if (b.contentTokens.has(t)) intersection += 1;
  }
  if (intersection < 2) return 0;

  const minSize = Math.min(a.contentTokens.size, b.contentTokens.size);
  const unionSize = a.contentTokens.size + b.contentTokens.size - intersection;
  const dice = (2 * intersection) / (a.contentTokens.size + b.contentTokens.size);
  const containment = intersection / minSize;
  const jaccard = intersection / unionSize;

  let bonus = 0;
  if (a.brand && b.brand) bonus += 0.12;
  if (a.modelCodes.size && b.modelCodes.size) bonus += 0.18;

  return Math.max(dice, jaccard * 0.5 + containment * 0.5) + bonus;
}

/**
 * Annotates products with multi-store comparison metadata (`otherStores`)
 * and returns a grouped view (`groupedProducts`) where identical models across
 * stores are consolidated under the cheapest store offer.
 */
export function annotateMultiStoreMatches(products, threshold = 0.76) {
  if (!Array.isArray(products) || products.length < 2) return products || [];

  const sorted = [...products].sort((a, b) => a.price - b.price);
  const indexed = sorted.map((item) => ({ item, ...extractTokens(item) }));
  const assignedCluster = new Array(indexed.length).fill(-1);
  const clusters = [];

  for (let i = 0; i < indexed.length; i += 1) {
    if (assignedCluster[i] !== -1) continue;
    const cluster = [indexed[i]];
    assignedCluster[i] = clusters.length;
    const storesInCluster = new Set([indexed[i].item.store]);

    for (let j = i + 1; j < indexed.length; j += 1) {
      if (assignedCluster[j] !== -1) continue;
      if (storesInCluster.has(indexed[j].item.store)) continue;

      const score = similarityScore(indexed[i], indexed[j]);
      if (score >= threshold) {
        assignedCluster[j] = clusters.length;
        storesInCluster.add(indexed[j].item.store);
        cluster.push(indexed[j]);
      }
    }
    clusters.push(cluster);
  }

  for (const cluster of clusters) {
    if (cluster.length < 2) continue;
    const offers = cluster
      .map((c) => ({
        store: c.item.store,
        price: c.item.price,
        url: c.item.url,
      }))
      .sort((a, b) => a.price - b.price);

    const maxClusterPrice = offers[offers.length - 1].price;
    const minClusterPrice = offers[0].price;

    for (let idx = 0; idx < cluster.length; idx += 1) {
      const cur = cluster[idx].item;
      cur.clusterId = `grp-${offers[0].store}-${minClusterPrice}-${offers.length}`;
      cur.isClusterLeader = idx === 0;
      cur.multiStoreCount = offers.length;
      cur.multiStoreSavings = idx === 0 && maxClusterPrice > minClusterPrice ? maxClusterPrice - minClusterPrice : 0;
      cur.otherStores = offers.filter((o) => o.store !== cur.store).slice(0, 4);
    }
  }

  return products;
}
