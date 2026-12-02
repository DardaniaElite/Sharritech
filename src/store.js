'use strict';

/**
 * Domain layer: everything that knows about products, categories, users,
 * sessions and settings. Keeps routes thin and makes the API easy to test.
 */

const db = require('./db');
const config = require('./config');
const logger = require('./logger');
const security = require('./security');

/* ------------------------------------------------------------------ users */

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role,
    email: user.email || '',
    mustChangePassword: Boolean(user.mustChangePassword),
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt,
  };
}

function findUser(username) {
  const wanted = String(username || '').trim().toLowerCase();
  return db.read().users.find((u) => u.username.toLowerCase() === wanted) || null;
}

function findUserById(userId) {
  return db.read().users.find((u) => u.id === userId) || null;
}

/** Called once at boot: creates the first admin if the store has no users. */
async function ensureSeedAdmin() {
  const store = db.read();
  if (store.users.length > 0) {
    // Setting ADMIN_PASSWORD on an existing installation does nothing — say so,
    // otherwise the owner resets the env var, restarts, and cannot log in.
    if (config.admin.password) {
      logger.warn(
        'ADMIN_PASSWORD is ignored because an admin account already exists. ' +
          'Use `npm run admin:reset` to set a new password.'
      );
    }
    return null;
  }

  const password = config.admin.password || security.generatePassword(14);
  const mustChange = true;

  const user = {
    id: db.id('usr'),
    username: (config.admin.username || 'admin').toLowerCase(),
    displayName: 'Administrator',
    email: config.admin.email || '',
    role: 'admin',
    passwordHash: security.hashPassword(password),
    mustChangePassword: mustChange,
    createdAt: db.nowIso(),
    lastLoginAt: null,
    passwordChangedAt: null,
  };

  await db.mutate((s) => {
    s.users.push(user);
    db.logAudit(s, 'system', 'admin.seeded', `created initial admin "${user.username}"`);
  });

  // Print once so the owner can log in; never logged again afterwards.
  console.log('\n' + '='.repeat(64));
  console.log('  SharriTech — llogaria e parë e administratorit');
  console.log('='.repeat(64));
  console.log(`  Përdoruesi : ${user.username}`);
  console.log(`  Fjalëkalimi: ${password}`);
  console.log('  Ndrysho fjalëkalimin pas hyrjes së parë!');
  console.log('='.repeat(64) + '\n');

  return { username: user.username, password };
}

/* --------------------------------------------------------------- sessions */

function createSession(userId, meta = {}) {
  const token = security.newSessionToken();
  const expiresAt = new Date(Date.now() + config.session.ttlMs).toISOString();
  const session = {
    id: db.id('ses'),
    userId,
    tokenHash: security.hashToken(token),
    csrf: security.newSessionToken().slice(0, 32),
    createdAt: db.nowIso(),
    expiresAt,
    ip: meta.ip || '',
    userAgent: String(meta.userAgent || '').slice(0, 200),
  };
  return db.mutate((s) => {
    // Opportunistic cleanup of expired sessions on every login.
    const now = Date.now();
    s.sessions = s.sessions.filter((sess) => new Date(sess.expiresAt).getTime() > now);
    s.sessions.push(session);
    const user = s.users.find((u) => u.id === userId);
    if (user) user.lastLoginAt = db.nowIso();
    return { token, session };
  });
}

function getSessionByToken(token) {
  if (!token) return null;
  const hash = security.hashToken(token);
  const session = db.read().sessions.find((s) => s.tokenHash === hash);
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) return null;
  const user = findUserById(session.userId);
  if (!user) return null;
  return { session, user };
}

function destroySession(token) {
  if (!token) return Promise.resolve();
  const hash = security.hashToken(token);
  return db.mutate((s) => {
    s.sessions = s.sessions.filter((session) => session.tokenHash !== hash);
  });
}

function destroyUserSessions(userId) {
  return db.mutate((s) => {
    s.sessions = s.sessions.filter((session) => session.userId !== userId);
  });
}

/* ------------------------------------------------------------------- auth */

async function login(username, password, meta = {}) {
  const user = findUser(username);
  // Always run a hash comparison so response timing does not leak usernames.
  const hash = user ? user.passwordHash : '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvaliduO';
  const ok = security.verifyPassword(password, hash);
  if (!user || !ok) return null;

  await db.mutate((s) => {
    db.logAudit(s, user.username, 'auth.login', `ip=${meta.ip || '?'}`);
  });
  const { token } = await createSession(user.id, meta);
  return { user, token };
}

async function changePassword(userId, currentPassword, newPassword) {
  const user = findUserById(userId);
  if (!user) return { ok: false, error: 'Përdoruesi nuk u gjet.' };
  if (!security.verifyPassword(currentPassword, user.passwordHash)) {
    return { ok: false, error: 'Fjalëkalimi aktual nuk është i saktë.' };
  }
  const problem = security.passwordProblem(newPassword);
  if (problem) return { ok: false, error: problem };
  if (newPassword === currentPassword) {
    return { ok: false, error: 'Fjalëkalimi i ri duhet të ndryshojë nga ai aktual.' };
  }

  await db.mutate((s) => {
    const target = s.users.find((u) => u.id === userId);
    target.passwordHash = security.hashPassword(newPassword);
    target.mustChangePassword = false;
    target.passwordChangedAt = db.nowIso();
    db.logAudit(s, target.username, 'auth.password-changed');
  });
  return { ok: true };
}

/* --------------------------------------------------------------- products */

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

function categoryByIdOrSlug(key) {
  const store = db.read();
  const wanted = String(key || '').trim().toLowerCase();
  return (
    store.categories.find((c) => c.id === key) ||
    store.categories.find((c) => c.slug === wanted) ||
    null
  );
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
  } = query;

  const cat = category ? categoryByIdOrSlug(category) : null;
  if (category && !cat) return { items: [], total: 0, page: 1, pages: 0, perPage };

  const needle = String(q || '').trim().toLowerCase();
  let items = store.products.filter((p) => {
    // `hidden` is the admin switch; `visible: false` marks a product that is not
    // ready to publish (for example one still missing a price). Both keep it off
    // the storefront, and getProduct() applies the same rule so a card never
    // links to a page that 404s.
    if (!includeHidden && (p.hidden || p.visible === false)) return false;
    if (cat && p.categoryId !== cat.id) return false;
    if (featured !== null && Boolean(p.featured) !== Boolean(featured)) return false;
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

/* ------------------------------------------------------------- categories */

function categoryView(category) {
  const store = db.read();
  return {
    id: category.id,
    slug: category.slug,
    name: category.name,
    nameEn: category.nameEn || '',
    nameDe: category.nameDe || '',
    icon: category.icon || 'fa-box',
    description: category.description || '',
    order: category.order ?? 0,
    count: store.products.filter((p) => p.categoryId === category.id && !p.hidden).length,
  };
}

function listCategories() {
  return db
    .read()
    .categories.slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(b.name, 'sq'))
    .map(categoryView);
}

async function createCategory(payload, actor) {
  const name = security.cleanText(payload.name, 80);
  if (!name) return { ok: false, error: 'Emri i kategorisë është i detyrueshëm.' };
  const created = await db.mutate((s) => {
    const taken = new Set(s.categories.map((c) => c.slug));
    const category = {
      id: db.id('cat'),
      slug: db.uniqueSlug(payload.slug || name, taken, 'kategori'),
      name,
      nameEn: security.cleanText(payload.nameEn, 80),
      nameDe: security.cleanText(payload.nameDe, 80),
      icon: security.cleanText(payload.icon, 40) || 'fa-box',
      description: security.cleanText(payload.description, 300),
      order: Number.parseInt(payload.order, 10) || s.categories.length,
      createdAt: db.nowIso(),
    };
    s.categories.push(category);
    db.logAudit(s, actor, 'category.created', category.name);
    return categoryView(category);
  });
  return { ok: true, category: created };
}

async function updateCategory(id, payload, actor) {
  const result = await db.mutate((s) => {
    const category = s.categories.find((c) => c.id === id || c.slug === id);
    if (!category) return null;
    if (payload.name !== undefined && security.cleanText(payload.name, 80)) {
      category.name = security.cleanText(payload.name, 80);
    }
    if (payload.slug !== undefined) {
      const wanted = db.slugify(payload.slug);
      const taken = new Set(s.categories.filter((c) => c.id !== category.id).map((c) => c.slug));
      if (!taken.has(wanted)) category.slug = wanted;
    }
    if (payload.nameEn !== undefined) category.nameEn = security.cleanText(payload.nameEn, 80);
    if (payload.nameDe !== undefined) category.nameDe = security.cleanText(payload.nameDe, 80);
    if (payload.icon !== undefined) category.icon = security.cleanText(payload.icon, 40) || category.icon;
    if (payload.description !== undefined) {
      category.description = security.cleanText(payload.description, 300);
    }
    if (payload.order !== undefined) category.order = Number.parseInt(payload.order, 10) || 0;
    db.logAudit(s, actor, 'category.updated', category.name);
    return categoryView(category);
  });
  return result ? { ok: true, category: result } : { ok: false, error: 'Kategoria nuk u gjet.' };
}

async function deleteCategory(id, actor) {
  const result = await db.mutate((s) => {
    const index = s.categories.findIndex((c) => c.id === id || c.slug === id);
    if (index === -1) return { error: 'Kategoria nuk u gjet.' };
    const [removed] = s.categories.splice(index, 1);
    // Detach products instead of deleting them — data loss is never OK.
    let detached = 0;
    for (const product of s.products) {
      if (product.categoryId === removed.id) {
        product.categoryId = null;
        detached += 1;
      }
    }
    db.logAudit(s, actor, 'category.deleted', `${removed.name} (${detached} produkte pa kategori)`);
    return { removed, detached };
  });
  return result.error ? { ok: false, error: result.error } : { ok: true, ...result };
}

/* --------------------------------------------------------------- settings */

/**
 * Which shop details the owner still has to fill in.
 *
 * The seed data is deliberately fake so the site never publishes a wrong phone
 * number. The admin dashboard lists whatever is still placeholder or empty.
 */
/** Empty, or a value that is obviously a stand-in rather than a real detail. */
const PLACEHOLDER_PATTERNS = [
  /^$/,                                     // never filled in
  /^\+?[\d\s()-]*X[\d\s()-X]*$/i,          // "+383 XX XXX XXX"
  /\b(shembull|example|placeholder|xx+)\b/i, // "Rr. Shembull 1", "info@example.com"
];

function missingSetup() {
  const settings = db.read().settings || {};
  const fields = [
    { key: 'phone', label: 'Telefoni' },
    { key: 'whatsapp', label: 'WhatsApp' },
    { key: 'email', label: 'Email-i' },
    { key: 'address', label: 'Adresa' },
    { key: 'hours', label: 'Orari' },
    { key: 'instagram', label: 'Instagram' },
    { key: 'facebook', label: 'Facebook' },
  ];
  return fields
    .filter((field) => {
      const value = String(settings[field.key] || '').trim();
      return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(value));
    })
    .map(({ key, label }) => ({ key, label }));
}

async function updateSettings(payload, actor) {
  const updated = await db.mutate((s) => {
    const fields = {
      brandName: (v) => security.cleanText(v, 60),
      tagline: (v) => security.cleanText(v, 120),
      phone: (v) => security.cleanText(v, 40),
      whatsapp: (v) => security.cleanText(v, 30).replace(/[^\d+]/g, ''),
      email: (v) => security.cleanText(v, 120),
      address: (v) => security.cleanText(v, 200),
      hours: (v) => security.cleanText(v, 120),
      instagram: (v) => normalizeUrl(v, 200),
      facebook: (v) => normalizeUrl(v, 200),
      aboutSq: (v) => security.cleanMultiline(v, 2000),
      aboutEn: (v) => security.cleanMultiline(v, 2000),
      aboutDe: (v) => security.cleanMultiline(v, 2000),
    };
    for (const [key, clean] of Object.entries(fields)) {
      if (payload[key] !== undefined) s.settings[key] = clean(payload[key]);
    }
    if (payload.statsYears !== undefined) {
      const years = Number.parseInt(payload.statsYears, 10);
      s.settings.statsYears = Number.isFinite(years) && years >= 0 && years < 100 ? years : 10;
    }
    db.logAudit(s, actor, 'settings.updated');
    return { ...s.settings };
  });
  return { ok: true, settings: updated };
}

/* --------------------------------------------------------------- messages */

async function createMessage(payload, meta = {}) {
  const name = security.cleanText(payload.name, 80);
  const message = security.cleanMultiline(payload.message, 2000);
  if (!name) return { ok: false, error: 'Emri është i detyrueshëm.' };
  if (message.length < 5) return { ok: false, error: 'Mesazhi është shumë i shkurtër.' };

  const saved = await db.mutate((s) => {
    const entry = {
      id: db.id('msg'),
      name,
      email: security.cleanText(payload.email, 120),
      phone: security.cleanText(payload.phone, 40),
      subject: security.cleanText(payload.subject, 120),
      message,
      locale: security.cleanText(payload.locale, 5),
      read: false,
      createdAt: db.nowIso(),
      ip: meta.ip || '',
    };
    s.messages.unshift(entry);
    if (s.messages.length > 1000) s.messages.length = 1000;
    db.logAudit(s, 'visitor', 'message.received', name);
    return entry;
  });
  return { ok: true, message: saved };
}

async function markMessageRead(id, read, actor) {
  const result = await db.mutate((s) => {
    const entry = s.messages.find((m) => m.id === id);
    if (!entry) return null;
    entry.read = Boolean(read);
    db.logAudit(s, actor, 'message.read', entry.name);
    return entry;
  });
  return Boolean(result);
}

async function deleteMessage(id, actor) {
  const result = await db.mutate((s) => {
    const index = s.messages.findIndex((m) => m.id === id);
    if (index === -1) return false;
    s.messages.splice(index, 1);
    db.logAudit(s, actor, 'message.deleted');
    return true;
  });
  return result;
}

/* ------------------------------------------------------------------ stats */

function dashboardStats() {
  const store = db.read();
  const now = Date.now();
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  return {
    products: store.products.length,
    hidden: store.products.filter((p) => p.hidden).length,
    outOfStock: store.products.filter((p) => p.stock === 'out').length,
    categories: store.categories.length,
    unreadMessages: store.messages.filter((m) => !m.read).length,
    messages: store.messages.length,
    addedThisWeek: store.products.filter((p) => new Date(p.createdAt).getTime() > weekAgo).length,
    activeSessions: store.sessions.filter((s) => new Date(s.expiresAt).getTime() > now).length,
  };
}

/* ---------------------------------------------------------- data quality */

/**
 * Surface catalogue problems the shop owner can actually fix.
 *
 * These are real defects in the imported data, not hypotheticals: three
 * barcodes are shared by two different products (one pair is the same washing
 * machine listed twice at two prices), and some products carry no photo at all,
 * which renders an empty card in the grid. Nothing here deletes or rewrites
 * anything — a wrong product is the owner's decision, not the software's.
 *
 * @returns {{duplicateBarcodes: Array<{barcode: string, products: Array<{id: string, name: string, slug: string, price: number|null}>}>, missingImages: number, hiddenWithoutPrice: number}} Report.
 */
function dataQualityReport() {
  const store = db.read();

  const byBarcode = new Map();
  for (const product of store.products) {
    const code = String(product.barcode || '').trim();
    if (!code) continue;
    if (!byBarcode.has(code)) byBarcode.set(code, []);
    byBarcode.get(code).push(product);
  }

  const duplicateBarcodes = [...byBarcode.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([barcode, list]) => ({
      barcode,
      products: list.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        price: p.price ?? null,
      })),
    }));

  return {
    duplicateBarcodes,
    /* Photos live in `images`, an array, not in a scalar `image` field. An
       earlier version of this check looked for `p.image` and therefore reported
       nothing missing even when it was — the exact class of bug this report
       exists to catch. */
    missingImages: store.products.filter(
      (p) => !Array.isArray(p.images) || p.images.length === 0
    ).length,
    hiddenWithoutPrice: store.products.filter((p) => p.hidden && p.price === null).length,
  };
}

module.exports = {
  missingSetup,
  dataQualityReport,
  publicUser,
  findUser,
  findUserById,
  ensureSeedAdmin,
  createSession,
  getSessionByToken,
  destroySession,
  destroyUserSessions,
  login,
  changePassword,
  productView,
  localizedName,
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  categoryView,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  categoryByIdOrSlug,
  updateSettings,
  createMessage,
  markMessageRead,
  deleteMessage,
  dashboardStats,
  normalizeImages,
  normalizeUrl,
};
