'use strict';

/**
 * Categories, the dashboard counters and everything else that describes the
 * shape of the catalogue rather than an individual product.
 *
 * Split out of the single store.js. Reached only through src/store/index.js,
 * which re-exports everything, so call sites are unchanged.
 */

const db = require('../db');
const security = require('../security');

/**
 * Resolve a category by id or by slug.
 *
 * Most of the catalogue refers to a category by id, while every public URL uses
 * the slug, so both lookups are needed in the same breath.
 *
 * @param {string} key Category id or slug.
 * @returns {object|null} The raw category, or null.
 */
function categoryByIdOrSlug(key) {
  const store = db.read();
  const wanted = String(key || '').trim().toLowerCase();
  return (
    store.categories.find((c) => c.id === key) ||
    store.categories.find((c) => c.slug === wanted) ||
    null
  );
}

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

module.exports = {
  categoryByIdOrSlug,
  categoryView,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
};
