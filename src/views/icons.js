'use strict';

/**
 * Inline SVG icon set.
 *
 * The old site pulled Font Awesome from a CDN. Self-hosted inline SVG removes
 * the third-party dependency, keeps the CSP strict (no external style/script
 * origins) and renders instantly with no icon-font flash.
 */

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  cart: '<path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 2-1.6L21 8H6"/><circle cx="10" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/>',
  arrowRight: '<path d="M4 12h15"/><path d="M13 6l6 6-6 6"/>',
  arrowLeft: '<path d="M20 12H5"/><path d="M11 18l-6-6 6-6"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  chevronUp: '<path d="M6 15l6-6 6 6"/>',
  phone: '<path d="M6.5 3h3l1.5 4-2 1.5a12 12 0 0 0 5.5 5.5L16 12l4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.2 2 2 0 0 1 6.5 3z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5 12 13l8.5-6.5"/>',
  pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>',
  shield: '<path d="M12 3l7.5 3v6.2c0 4.2-3.1 7.4-7.5 8.8-4.4-1.4-7.5-4.6-7.5-8.8V6z"/><path d="M8.8 12.2l2.2 2.2 4.2-4.4"/>',
  truck: '<rect x="2.5" y="6.5" width="11" height="9" rx="1.5"/><path d="M13.5 9.5H17l3 3v3h-6.5"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/>',
  tag: '<path d="M11.6 3H20a1 1 0 0 1 1 1v8.4a1 1 0 0 1-.3.7l-7.6 7.6a1 1 0 0 1-1.4 0l-8.4-8.4a1 1 0 0 1 0-1.4l7.6-7.6a1 1 0 0 1 .7-.3z"/><circle cx="16.3" cy="7.7" r="1.5"/>',
  headset: '<path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="2.5" y="13.5" width="4" height="6" rx="1.6"/><rect x="17.5" y="13.5" width="4" height="6" rx="1.6"/><path d="M19.5 19.5v.5a2.5 2.5 0 0 1-2.5 2.5h-3"/>',
  chat: '<path d="M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H9l-4.5 3.5v-3.5H4A1.5 1.5 0 0 1 2.5 16V7A1.5 1.5 0 0 1 4 5.5z"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  star: '<path d="M12 3.5l2.6 5.6 6.1.8-4.5 4.3 1.2 6.1L12 17.4l-5.4 2.9 1.2-6.1L3.3 9.9l6.1-.8z"/>',
  tv: '<rect x="2.5" y="5" width="19" height="12.5" rx="2"/><path d="M9 21h6M12 17.5V21"/>',
  snowflake: '<path d="M12 2.5v19M4 7l16 9M20 7L4 17"/><path d="M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/>',
  droplet: '<path d="M12 3.5s6 6.1 6 10a6 6 0 0 1-12 0c0-3.9 6-10 6-10z"/>',
  flame: '<path d="M12 3s4.5 4.4 4.5 8.2A4.5 4.5 0 0 1 12 15.7a4.5 4.5 0 0 1-4.5-4.5C7.5 7.4 12 3 12 3z"/><path d="M12 21c3.6 0 6.5-2.4 6.5-5.4 0-1.4-.5-2.6-1.2-3.8M5.7 11.8c-.7 1.2-1.2 2.4-1.2 3.8C4.5 18.6 8.4 21 12 21"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12.5h15a3 3 0 1 1-3 3"/><path d="M3 17h7"/>',
  fan: '<circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1.4-6.5 4-6.5 2 0 3 1.8 3 3.5 0 2.3-3 3-7 3zM14 12c4 0 6.5 1.4 6.5 4 0 2-1.8 3-3.5 3-2.3 0-3-3-3-7zM10 12c0 4-1.4 6.5-4 6.5-2 0-3-1.8-3-3.5 0-2.3 3-3 7-3z"/>',
  mobile: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.4"/><path d="M10.5 18.5h3"/>',
  tablet: '<rect x="4" y="2.5" width="16" height="19" rx="2.4"/><path d="M10.5 18.5h3"/>',
  bike: '<circle cx="6" cy="17" r="3.2"/><circle cx="18" cy="17" r="3.2"/><path d="M9 17h5l-2.5-7H15l3 7M8.5 10h4"/>',
  scissors: '<circle cx="6" cy="6.5" r="2.5"/><circle cx="6" cy="17.5" r="2.5"/><path d="M8.2 8.2 20 18M20 6 8.2 15.8"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
  watch: '<rect x="7" y="6.5" width="10" height="11" rx="2.6"/><path d="M9 6.5 9.6 2.5h4.8L15 6.5M9 17.5l.6 4h4.8l.6-4"/>',
  box: '<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>',
  whatsapp: '<path d="M20.5 11.6a8.5 8.5 0 0 1-12.6 7.5L3.5 20.5l1.4-4.3a8.5 8.5 0 1 1 15.6-4.6z"/><path d="M8.6 8.4c.3-.1.7 0 .9.4l.7 1.3c.1.3.1.6-.1.8l-.5.6a6 6 0 0 0 2.9 2.9l.6-.5c.2-.2.5-.2.8-.1l1.3.7c.3.2.5.6.4.9-.2.9-1 1.6-1.9 1.7-.9.1-2.5-.5-4-2s-2.1-3.1-2-4c0-.9.8-1.7 1.7-1.9z"/>',
  instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><circle cx="12" cy="12" r="4"/><circle cx="17" cy="7" r="1.1"/>',
  facebook: '<path d="M14.5 8.5V6.8c0-.7.4-1.1 1.1-1.1h1.6V3.1c-.6-.1-1.4-.1-2.2-.1-2.2 0-3.6 1.3-3.6 3.7v1.8H9v2.9h2.4V21h3.1v-9.6h2.3l.4-2.9z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/><path d="M10.5 11v5.5M13.5 11v5.5"/>',
  edit: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="M14 6l4 4"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  logout: '<path d="M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14"/><path d="M17 8.5l4 3.5-4 3.5M10 12h11"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.2 7l2.6 1.5M17.2 15.5l2.6 1.5M4.2 17l2.6-1.5M17.2 8.5l2.6-1.5"/>',
  inbox: '<path d="M3.5 13.5 6 4.5h12l2.5 9v5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M3.5 13.5h4l1 2h7l1-2h4"/>',
  upload: '<path d="M12 16V4.5"/><path d="M7.5 9 12 4.5 16.5 9"/><path d="M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3"/>',
  image: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="10" r="1.6"/><path d="M4 17l5-4.5 3.5 3 3-2.5L20 17"/>',
  alert: '<path d="M12 3.5 22 20H2z"/><path d="M12 9.5v4.5M12 17.2v.3"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.4"/>',
  chart: '<path d="M4 20V4"/><path d="M4 20h16"/><rect x="7.5" y="12" width="3" height="5"/><rect x="13" y="8" width="3" height="9"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.4 3.6-5.2 7-5.2s6.2 1.8 7 5.2"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.4 2.5 3.6 5.4 3.6 8.5S14.4 18 12 20.5C9.6 18 8.4 15.1 8.4 12S9.6 6 12 3.5z"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 3C19.5 15.4 12 20 12 20z"/>',
  twitter: '<path d="M21 5.3a8 8 0 0 1-2.3.6 4 4 0 0 0 1.8-2.2 8 8 0 0 1-2.5 1 3.9 3.9 0 0 0-6.8 2.7c0 .3 0 .6.1.9A11.2 11.2 0 0 1 3.2 4.1a3.9 3.9 0 0 0 1.2 5.2 3.9 3.9 0 0 1-1.8-.5v.1a3.9 3.9 0 0 0 3.2 3.9 4 4 0 0 1-1.8.1 3.9 3.9 0 0 0 3.6 2.7A7.9 7.9 0 0 1 2 17.3a11.1 11.1 0 0 0 6 1.8c7.3 0 11.3-6 11.3-11.3v-.5A8 8 0 0 0 21 5.3z"/>',
  compare: '<path d="M5 7h9M17 7h2M5 17h4M12 17h7"/><path d="M9 4.5v5M14 14.5v5"/>',
  store: '<path d="M4 9.5V20h16V9.5"/><path d="M3 9.5 4.6 4h14.8L21 9.5a2.2 2.2 0 0 1-4.4 0 2.2 2.2 0 0 1-4.6 0 2.2 2.2 0 0 1-4.4 0A2.2 2.2 0 0 1 3 9.5z"/><path d="M9.5 20v-5.5h5V20"/>',
  chatBubble: '<path d="M20 11.5c0 4-3.6 7.2-8 7.2a9 9 0 0 1-2.6-.4L5 20l1.2-3.2A6.9 6.9 0 0 1 4 11.5C4 7.5 7.6 4.3 12 4.3s8 3.2 8 7.2z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/>',
  gift: '<rect x="3.5" y="9.5" width="17" height="11" rx="1.6"/><path d="M2.5 9.5h19M12 9.5V20.5"/><path d="M12 9.5S10.8 4 8 4a2.4 2.4 0 0 0 0 5.5zM12 9.5S13.2 4 16 4a2.4 2.4 0 0 1 0 5.5z"/>',
  share: '<circle cx="18" cy="5.5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="18.5" r="2.6"/><path d="M8.3 10.7 15.7 6.8M8.3 13.3l7.4 3.9"/>',
  link: '<path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l2.6-2.6a3.6 3.6 0 0 0-5.1-5.1l-1.3 1.3"/><path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-2.6 2.6a3.6 3.6 0 0 0 5.1 5.1l1.3-1.3"/>',
};

const ALIASES = {
  'fa-tv': 'tv',
  'fa-snowflake': 'snowflake',
  'fa-icicles': 'snowflake',
  'fa-soap': 'box',
  'fa-utensils': 'grid',
  'fa-fire': 'flame',
  'fa-fire-burner': 'flame',
  'fa-wind': 'wind',
  'fa-tint': 'droplet',
  'fa-fan': 'fan',
  'fa-mobile-alt': 'mobile',
  'fa-mobile-screen': 'mobile',
  'fa-tablet-alt': 'tablet',
  'fa-tablet-screen-button': 'tablet',
  'fa-bicycle': 'bike',
  'fa-cut': 'scissors',
  'fa-scissors': 'scissors',
  'fa-th': 'grid',
  'fa-table-cells-large': 'grid',
  'fa-clock': 'watch',
  'fa-box': 'box',
  'fa-square-poll-vertical': 'box',
  'fa-broom': 'wind',
  'fa-glass-water': 'droplet',
  'fa-shopping-cart': 'cart',
  'fa-shield-alt': 'shield',
  'fa-truck-fast': 'truck',
  'fa-tags': 'tag',
  'fa-headset': 'headset',
};

/**
 * @param {string} name  icon key or legacy Font Awesome class
 * @param {object} opts  { size, className, stroke }
 */
function icon(name, opts = {}) {
  const key = ALIASES[name] || ALIASES[`fa-${name}`] || name;
  const body = ICONS[key];
  if (!body) return '';
  const size = opts.size || 20;
  const cls = opts.className ? ` class="${opts.className}"` : '';
  const stroke = opts.stroke || 1.6;
  return (
    `<svg${cls} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`
  );
}

/**
 * The raw path data for one icon.
 *
 * Filled stars need the same shape drawn with fill instead of stroke, so the
 * rating row builds its own svg and only borrows the geometry from here rather
 * than growing a second hardcoded copy of the star.
 */
function iconPath(name) {
  const key = ALIASES[name] || ALIASES[`fa-${name}`] || name;
  return ICONS[key] || '';
}

module.exports = { icon, iconPath, ICONS, ALIASES };
