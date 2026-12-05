'use strict';

/**
 * Products: normalisation of every field the catalogue stores, the public
 * product view, search/sort/pagination, and the create/update/delete writes.
 *
 * Split out of the single store.js. Reached only through src/store/index.js,
 * which re-exports everything, so call sites are unchanged.
 */

const db = require('../db');
const config = require('../config');
const security = require('../security');
const { categoryByIdOrSlug } = require('./catalog');

const MAX_PRODUCTS_PER_PAGE = 500;

/**
 * Parse a price typed by a human.
 *
 * Handles both conventions:
 *   "1299.50"   -> 1299.5    (dot = decimal separator)
 *   "1299,50"   -> 1299.5    (comma = decimal separator)
 *   "1.299,50"  -> 1299.5    (dot = thousands, comma = decimal)
 *   "1,299.50"  -> 1299.5    (comma = thousands, dot = decimal)
 *   "€399"      -> 399
 */
function normalizePrice(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= 1_000_000
      ? Math.round(value * 100) / 100
      : null;
  }

  let text = String(value).trim().replace(/[^\d.,-]/g, '');
  if (!text) return null;

  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');

  if (lastComma > -1 && lastDot > -1) {
    // Whichever comes last is the decimal separator.
    if (lastComma > lastDot) text = text.replace(/\./g, '').replace(',', '.');
    else text = text.replace(/,/g, '');
  } else if (lastComma > -1) {
    // A single comma with 1-2 trailing digits is a decimal comma, otherwise thousands.
    const decimals = text.length - lastComma - 1;
    text = decimals > 0 && decimals <= 2 ? text.replace(',', '.') : text.replace(/,/g, '');
  } else if ((text.match(/\./g) || []).length > 1) {
    text = text.replace(/\./g, '');
  }

  const n = Number.parseFloat(text);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return null;
  return Math.round(n * 100) / 100;
}

function normalizeWarranty(value) {
  const text = security.cleanText(value, 40);
  if (!text) return '';
  // "Vite" on its own says nothing — treat it as unknown rather than showing it.
  if (/^vite$|^vjet$|^years?$/i.test(text)) return '';
  // "2Vite" -> "2 vite"; "24" -> "24 muaj"
  const compact = text.replace(/^(\d+)\s*(vite|vjet|years?)$/i, '$1 vite');
  if (/^\d+$/.test(compact)) {
    const n = Number.parseInt(compact, 10);
    if (n <= 10) return `${n} vite`;
    if (n <= 36) return `${n} muaj`;
  }
  return compact.replace(/\s+/g, ' ');
}

function normalizeSpecs(raw) {
  // Accepts [{label,value}] from JSON or "Emri: Vlera" lines from a textarea.
  let list = [];
  if (Array.isArray(raw)) {
    list = raw.map((item) => ({
      label: security.cleanText(item && item.label, 60),
      value: security.cleanText(item && item.value, 160),
    }));
  } else if (typeof raw === 'string') {
    list = raw
      .split('\n')
      .map((line) => line.split(/:\s*(.+)/))
      .filter((parts) => parts.length > 1)
      .map((parts) => ({ label: parts[0], value: parts[1] }));
  }
  return list
    .map((item) => ({
      label: security.cleanText(item.label, 60),
      value: security.cleanText(item.value, 160),
    }))
    .filter((item) => item.label && item.value)
    .slice(0, 30);
}

/**
 * Only http(s) URLs are allowed for admin-entered links. Blocks
 * `javascript:`, `data:`, `vbscript:` and friends at the storage layer.
 */
function normalizeUrl(value, maxLength = 300) {
  const text = security.cleanText(value, maxLength);
  if (!text) return '';
  try {
    const url = new URL(text);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function normalizeStock(value) {
  if (value === undefined || value === null || value === '') return 'in';
  const raw = String(value).toLowerCase();
  if (['out', 'no', '0', 'false'].includes(raw)) return 'out';
  if (['low', 'ulët', 'ulet'].includes(raw)) return 'low';
  return 'in';
}

function normalizeImages(raw, fallbackImages = []) {
  const list = Array.isArray(raw) ? raw : [];
  const cleaned = list
    .map((img) => String(img || '').trim())
    .filter((img) => /^\/?uploads\/[a-z0-9._-]+$/i.test(img))
    .map((img) => `/uploads/${img.replace(/^\/?uploads\//i, '')}`);
  return cleaned.length ? Array.from(new Set(cleaned)).slice(0, config.uploads.maxFiles) : fallbackImages;
}


/**
 * Frames of a real turntable, in rotation order.
 *
 * Kept apart from `images` on purpose. `images` is "photos of this product" —
 * one per angle a photographer took, shown as thumbnails. A spin is a different
 * thing: eight or more frames of the SAME product from evenly spaced angles,
 * which is the only thing that can be scrubbed without lying about the object.
 *
 * So the normaliser refuses anything that is not a turntable. A product with
 * two photos is not rotatable, and a viewer built on two frames would flicker
 * between them and call it a circle. Below MIN_SPIN_FRAMES the list is dropped
 * and the 360 button does not render at all.
 */
const MIN_SPIN_FRAMES = 8;

function normalizeSpins(raw, fallback = []) {
  const list = Array.isArray(raw) ? raw : [];
  const cleaned = list
    .map((f) => String(f || '').trim())
    .filter((f) => /^\/?uploads\/[a-z0-9._-]+$/i.test(f))
    .map((f) => `/uploads/${f.replace(/^\/?uploads\//i, '')}`);
  const unique = Array.from(new Set(cleaned));
  return unique.length >= MIN_SPIN_FRAMES ? unique : fallback;
}

function productView(product, opts = {}) {
  const category = product.categoryId ? categoryByIdOrSlug(product.categoryId) : null;
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    nameEn: product.nameEn || '',
    nameDe: product.nameDe || '',
    brand: product.brand || '',
    categoryId: product.categoryId || null,
    categorySlug: category ? category.slug : null,
    categoryName: category ? category.name : '',
    price: product.price,
    oldPrice: product.oldPrice ?? null,
    currency: product.currency || 'EUR',
    warranty: product.warranty || '',
    barcode: product.barcode || '',
    description: product.description || '',
    specs: product.specs || [],
    images: product.images || [],
    image: (product.images && product.images[0]) || product.image || '',
    /* Empty unless the product has a real turntable; see normalizeSpins. */
    spin: Array.isArray(product.spin) && product.spin.length >= MIN_SPIN_FRAMES ? product.spin : [],
    stock: product.stock || 'in',
    featured: Boolean(product.featured),
    hidden: Boolean(product.hidden),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    ...(opts.includeLegacy ? { legacyUrl: product.legacyUrl || '' } : {}),
  };
}

/** Localised display name: falls back to the base (Albanian) name. */
function localizedName(product, locale) {
  if (locale === 'en' && product.nameEn) return product.nameEn;
  if (locale === 'de' && product.nameDe) return product.nameDe;
  return product.name;
}

function listProducts(query = {}) {
  const store = db.read();
  const {
    q = '',
    category = '',
    sort = 'newest',
    page = 1,
    perPage = 24,
    includeHidden = false,
    featured = null,
    inStock = false,
    priceMin = null,
    priceMax = null,
    brand = '',
  } = query;

  const cat = category ? categoryByIdOrSlug(category) : null;
  if (category && !cat) return { items: [], total: 0, page: 1, pages: 0, perPage };

  // Parse price filter bounds
  let minPrice = null;
  let maxPrice = null;
  if (priceMin !== null && priceMin !== undefined && priceMin !== '') {
    minPrice = Number(priceMin);
    if (!Number.isFinite(minPrice) || minPrice < 0) minPrice = null;
  }
  if (priceMax !== null && priceMax !== undefined && priceMax !== '') {
    maxPrice = Number(priceMax);
    if (!Number.isFinite(maxPrice) || maxPrice < 0) maxPrice = null;
  }
  // If both bounds are given and min > max, swap them
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    [minPrice, maxPrice] = [maxPrice, minPrice];
  }

  const brandFilter = brand ? String(brand).toLowerCase().split(',').map((b) => b.trim()).filter(Boolean) : [];

  const needle = String(q || '').trim().toLowerCase();
  let items = store.products.filter((p) => {
    // `hidden` is the admin switch; `visible: false` marks a product that is not
    // ready to publish (for example one still missing a price). Both keep it off
    // the storefront, and getProduct() applies the same rule so a card never
    // links to a page that 404s.
    if (!includeHidden && (p.hidden || p.visible === false)) return false;
    if (cat && p.categoryId !== cat.id) return false;
    if (featured !== null && Boolean(p.featured) !== Boolean(featured)) return false;
    // A buyer filtering for stock wants what can be collected today; "low" still
    // counts as available, only "out" is excluded.
    if (inStock && p.stock === 'out') return false;
    // Price range filter
    if (minPrice !== null && (p.price === null || p.price === undefined || p.price < minPrice)) return false;
    if (maxPrice !== null && (p.price === null || p.price === undefined || p.price > maxPrice)) return false;
    // Brand filter (comma-separated list, product matches if its brand is in the list)
    if (brandFilter.length) {
      const productBrand = String(p.brand || '').toLowerCase();
      if (!brandFilter.some((b) => productBrand === b || productBrand.includes(b))) return false;
    }
    if (!needle) return true;
    return [p.name, p.nameEn, p.nameDe, p.brand, p.barcode]
      .filter(Boolean)
      .some((field) => String(field).toLowerCase().includes(needle));
  });

  const sorters = {
    newest: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    oldest: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
    priceAsc: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity),
    priceDesc: (a, b) => (b.price ?? -1) - (a.price ?? -1),
    name: (a, b) => String(a.name).localeCompare(String(b.name), 'sq'),
  };
  items = items.slice().sort(sorters[sort] || sorters.newest);

  const total = items.length;
  const safePerPage = Math.min(Math.max(Number.parseInt(perPage, 10) || 24, 1), MAX_PRODUCTS_PER_PAGE);
  const pages = Math.max(Math.ceil(total / safePerPage), 1);
  const safePage = Math.min(Math.max(Number.parseInt(page, 10) || 1, 1), pages);
  const start = (safePage - 1) * safePerPage;

  return {
    items: items.slice(start, start + safePerPage).map((p) => productView(p)),
    total,
    page: safePage,
    pages,
    perPage: safePerPage,
  };
}

function getProduct(idOrSlug) {
  const key = String(idOrSlug || '').trim();
  const store = db.read();
  const product =
    store.products.find((p) => p.id === key) ||
    store.products.find((p) => p.slug === key.toLowerCase());
  return product ? productView(product) : null;
}

async function createProduct(payload, actor) {
  const name = security.cleanText(payload.name, 140);
  if (!name) return { ok: false, error: 'Emri i produktit është i detyrueshëm.' };

  const result = await db.mutate((s) => {
    const taken = new Set(s.products.map((p) => p.slug));
    const slug = db.uniqueSlug(payload.slug || name, taken, 'produkt');
    const product = {
      id: db.id('prd'),
      slug,
      name,
      nameEn: security.cleanText(payload.nameEn, 140),
      nameDe: security.cleanText(payload.nameDe, 140),
      brand: security.cleanText(payload.brand, 60),
      categoryId: payload.categoryId && categoryByIdOrSlug(payload.categoryId)
        ? categoryByIdOrSlug(payload.categoryId).id
        : null,
      price: normalizePrice(payload.price),
      oldPrice: normalizePrice(payload.oldPrice),
      currency: 'EUR',
      warranty: normalizeWarranty(payload.warranty),
      barcode: security.cleanText(payload.barcode, 40),
      description: security.cleanMultiline(payload.description, 4000),
      specs: normalizeSpecs(payload.specs),
      images: normalizeImages(payload.images),
      spin: normalizeSpins(payload.spin, []),
      stock: normalizeStock(payload.stock),
      featured: Boolean(payload.featured),
      hidden: Boolean(payload.hidden),
      createdAt: db.nowIso(),
      updatedAt: db.nowIso(),
    };
    s.products.push(product);
    db.logAudit(s, actor, 'product.created', `${product.name} (${product.slug})`);
    return productView(product);
  });
  return { ok: true, product: result };
}

async function updateProduct(id, payload, actor) {
  const result = await db.mutate((s) => {
    const product = s.products.find((p) => p.id === id || p.slug === id);
    if (!product) return null;
    const before = product.name;

    if (payload.name !== undefined) {
      const name = security.cleanText(payload.name, 140);
      if (name) product.name = name;
    }
    if (payload.slug !== undefined && security.cleanText(payload.slug, 80)) {
      const wanted = db.slugify(payload.slug);
      const taken = new Set(s.products.filter((p) => p.id !== product.id).map((p) => p.slug));
      if (!taken.has(wanted)) product.slug = wanted;
    }
    if (payload.nameEn !== undefined) product.nameEn = security.cleanText(payload.nameEn, 140);
    if (payload.nameDe !== undefined) product.nameDe = security.cleanText(payload.nameDe, 140);
    if (payload.brand !== undefined) product.brand = security.cleanText(payload.brand, 60);
    if (payload.categoryId !== undefined) {
      const cat = payload.categoryId ? categoryByIdOrSlug(payload.categoryId) : null;
      product.categoryId = cat ? cat.id : null;
    }
    if (payload.price !== undefined) product.price = normalizePrice(payload.price);
    if (payload.oldPrice !== undefined) product.oldPrice = normalizePrice(payload.oldPrice);
    if (payload.warranty !== undefined) product.warranty = normalizeWarranty(payload.warranty);
    if (payload.barcode !== undefined) product.barcode = security.cleanText(payload.barcode, 40);
    if (payload.description !== undefined) {
      product.description = security.cleanMultiline(payload.description, 4000);
    }
    if (payload.specs !== undefined) product.specs = normalizeSpecs(payload.specs);
    if (payload.images !== undefined) product.images = normalizeImages(payload.images, product.images);
    /* `null` or an empty list clears the turntable; anything shorter than a real
       turntable also clears it rather than storing a two-frame "spin". */
    if (payload.spin !== undefined) product.spin = normalizeSpins(payload.spin, []);
    if (payload.stock !== undefined) product.stock = normalizeStock(payload.stock);
    if (payload.featured !== undefined) product.featured = Boolean(payload.featured);
    if (payload.hidden !== undefined) product.hidden = Boolean(payload.hidden);

    product.updatedAt = db.nowIso();
    db.logAudit(
      s,
      actor,
      'product.updated',
      `${before}${before !== product.name ? ` → ${product.name}` : ''}`
    );
    return productView(product);
  });

  return result ? { ok: true, product: result } : { ok: false, error: 'Produkti nuk u gjet.' };
}

async function deleteProduct(id, actor) {
  const result = await db.mutate((s) => {
    const index = s.products.findIndex((p) => p.id === id || p.slug === id);
    if (index === -1) return null;
    const [removed] = s.products.splice(index, 1);
    db.logAudit(s, actor, 'product.deleted', removed.name);
    return removed;
  });
  return result ? { ok: true, product: result } : { ok: false, error: 'Produkti nuk u gjet.' };
}

module.exports = {
  MAX_PRODUCTS_PER_PAGE,
  normalizePrice,
  normalizeWarranty,
  normalizeSpecs,
  normalizeUrl,
  normalizeStock,
  normalizeImages,
  productView,
  localizedName,
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
};
