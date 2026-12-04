'use strict';

/**
 * Role-based access control.
 *
 * The shop runs on a small set of staff roles. Every screen and action declares
 * the permission it needs; a request is allowed only when the signed-in user's
 * role carries that permission. The admin role carries every permission, and
 * the courier role carries only the duty surface (which lives outside this
 * module, in `routes/duty.js`).
 *
 * Roles:
 *   - admin     — full access to the panel
 *   - editor    — catalogue content: products, categories, settings
 *   - inventory — stock movements, back-in-stock, product stock fields
 *   - orders    — orders, messages, customers
 *   - courier    — duty screen only (no panel access)
 */

const ROLES = ['admin', 'editor', 'inventory', 'orders', 'courier'];

const PERMISSIONS = {
  'catalog.read': ['admin', 'editor', 'inventory'],
  'catalog.write': ['admin', 'editor'],
  'inventory.read': ['admin', 'inventory'],
  'inventory.write': ['admin', 'inventory'],
  'orders.read': ['admin', 'orders'],
  'orders.write': ['admin', 'orders'],
  'messages.read': ['admin', 'orders'],
  'messages.write': ['admin', 'orders'],
  'users.read': ['admin'],
  'users.write': ['admin'],
  'settings.read': ['admin', 'editor'],
  'settings.write': ['admin'],
  'mail.read': ['admin'],
  'mail.write': ['admin'],
};

function can(role, permission) {
  const allowed = PERMISSIONS[permission];
  if (!allowed) return role === 'admin';
  return allowed.includes(role);
}

function hasAny(role, permissions) {
  return permissions.some((permission) => can(role, permission));
}

/** Express middleware: require a permission, otherwise 403. */
function requirePermission(permission) {
  return (req, res, next) => {
    const role = req.user && req.user.role;
    if (!role) return res.status(401).type('text').send('Ju duhet të hyni.');
    if (!can(role, permission)) {
      return res.status(403).type('text').send('Nuk keni leje për këtë veprim.');
    }
    return next();
  };
}

/**
 * Admin navigation, filtered by what the signed-in role may open.
 *
 * Items the role cannot use are omitted, so a courier or a limited staff member
 * never sees a link that would just 403 on click.
 */
const NAV_ITEMS = [
  { href: '/admin', label: 'Përmbledhje', icon: 'chart', key: 'dashboard', permission: null },
  { href: '/admin/produktet', label: 'Produktet', icon: 'box', key: 'products', permission: 'catalog.read' },
  { href: '/admin/kategorite', label: 'Kategoritë', icon: 'grid', key: 'categories', permission: 'catalog.read' },
  { href: '/admin/porosite', label: 'Porositë', icon: 'cart', key: 'orders', permission: 'orders.read' },
  { href: '/admin/turne', label: 'Turne', icon: 'clock', key: 'shifts', permission: 'users.read' },
  { href: '/dorezimi', label: 'Dorëzimi', icon: 'truck', key: 'courier', permission: null },
  { href: '/admin/mesazhet', label: 'Mesazhet', icon: 'inbox', key: 'messages', permission: 'messages.read' },
  { href: '/admin/email', label: 'Email-et', icon: 'mail', key: 'outbox', permission: 'mail.read' },
  { href: '/admin/cilesimet', label: 'Cilësimet', icon: 'cog', key: 'settings', permission: 'settings.read' },
  { href: '/admin/siguria', label: 'Siguria', icon: 'shield', key: 'security', permission: 'users.read' },
  { href: '/admin/llogaria', label: 'Llogaria', icon: 'user', key: 'account', permission: null },
];

function navFor(role) {
  const items = NAV_ITEMS.filter((item) => !item.permission || can(role, item.permission));
  return items.map((item) => ({ href: item.href, label: item.label, icon: item.icon, key: item.key }));
}

module.exports = {
  ROLES,
  PERMISSIONS,
  can,
  hasAny,
  requirePermission,
  navFor,
  NAV_ITEMS,
};
