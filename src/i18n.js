'use strict';

/**
 * Minimum viable i18n: one flat dictionary per language, `t(lang, key, vars?)`.
 * Keep keys short and grouped by page. Missing keys fall back to Albanian,
 * then to the key itself so nothing ever renders blank.
 */

const DICT = {
  sq: {
    'brand.tagline': 'Elektronikë & Pajisje Shtëpiake',
    'nav.home': 'Kryefaqja',
    'nav.products': 'Produktet',
    'nav.categories': 'Kategoritë',
    'nav.about': 'Rreth nesh',
    'nav.contact': 'Kontakt',
    'nav.admin': 'Admin',
    'nav.search': 'Kërko produkte…',
    'nav.menu': 'Menu',
    'common.all': 'Të gjitha',
    'common.view': 'Shiko produktin',
    'common.details': 'Detajet',
    'common.warranty': 'Garancioni',
    'common.barcode': 'Barkodi',
    'common.price': 'Çmimi',
    'common.inStock': 'Në stok',
    'common.outOfStock': 'Nuk ka stok',
    'common.share': 'Ndaj',
    'common.callUs': 'Telefono',
    'common.whatsapp': 'WhatsApp',
    'common.back': 'Kthehu',
    'common.loading': 'Duke u ngarkuar…',
    'common.nothing': 'Asnjë produkt nuk u gjet.',
    'common.results': 'produkte',
    'common.noResults': 'Nuk u gjet asnjë produkt. Provoni një fjalë tjetër.',
    'home.hero.kicker': 'Shpërndarës zyrtar • Kosovë',
    'home.hero.title': 'Pajisje shtëpiake që i besoni',
    'home.hero.text': 'Marka kryesore, garanci e plotë dhe dorëzim i shpejtë në të gjithë vendin. Zgjidhni online, na telefononi, ne kujdesemi për pjesën tjetër.',
    'home.hero.cta': 'Shiko produktet',
    'home.hero.cta2': 'Kategoritë',
    'home.stat.products': 'Produkte në ofertë',
    'home.stat.categories': 'Kategori',
    'home.stat.brands': 'Marka',
    'home.stat.years': 'Vite përvojë',
    'home.categories.title': 'Kategoritë',
    'home.categories.sub': 'Gjithçka për shtëpinë tuaj, në një vend.',
    'home.featured.title': 'Më të kërkuarat',
    'home.featured.sub': 'Zgjedhje nga koleksioni ynë.',
    'home.trust.warranty.title': 'Garanci e plotë',
    'home.trust.warranty.text': 'Garanci zyrtare nga prodhuesi për çdo produkt.',
    'home.trust.delivery.title': 'Dorëzim i shpejtë',
    'home.trust.delivery.text': 'Dorëzim 24–48 orë në të gjithë Kosovën.',
    'home.trust.price.title': 'Çmime të drejta',
    'home.trust.price.text': 'Çmime transparente, pa befasi në arkë.',
    'home.trust.support.title': 'Mbështetje e vërtetë',
    'home.trust.support.text': 'Njerëz që ju përgjigjen, jo robotë.',
    'cat.title': 'Kategoritë',
    'cat.all.title': 'Të gjitha produktet',
    'cat.empty': 'Kjo kategori është ende bosh.',
    'cat.count': 'produkte',
    'filters.sort': 'Rendit',
    'filters.sort.newest': 'Më të rejat',
    'filters.sort.priceAsc': 'Çmimi: më i ulët',
    'filters.sort.priceDesc': 'Çmimi: më i lartë',
    'filters.sort.name': 'Emri A–Z',
    'filters.search': 'Kërko në këtë listë…',
    'product.specs': 'Specifikimet',
    'product.related': 'Mund t’ju interesojë',
    'product.contactTitle': 'Interesoheni për këtë produkt?',
    'product.contactText': 'Na telefononi ose shkruani — do t’ju përgjigjemi shpejt.',
    'contact.title': 'Na kontaktoni',
    'contact.sub': 'Për çmime, gatishmëri stoku, servis ose dorëzim.',
    'contact.phone': 'Telefon',
    'contact.email': 'Email',
    'contact.address': 'Adresa',
    'contact.hours': 'Orari',
    'contact.name': 'Emri juaj',
    'contact.message': 'Mesazhi',
    'contact.send': 'Dërgo',
    'contact.sent': 'Faleminderit! Mesazhi u ruajt.',
    'contact.subject': 'Subjekti',
    'about.title': 'Rreth SharriTech',
    'about.body': 'SharriTech është dyqan i pajisjeve elektronike dhe shtëpiake. Ofrojmë marka kryesore, garanci zyrtare dhe këshillim të sinqertë për të zgjedhur produktin e duhur. Qëllimi ynë është i thjeshtë: çmim i drejtë, shërbim i shpejtë dhe besim afatgjatë.',
    'footer.rights': 'Të gjitha të drejtat e rezervuara.',
    'footer.quick': 'Lidhje të shpejta',
    'footer.contact': 'Kontakt',
    'footer.follow': 'Na ndiqni',
    'pagination.prev': 'Përpara',
    'pagination.next': 'Pas',
  },
  en: {
    'brand.tagline': 'Electronics & Home Appliances',
    'nav.home': 'Home',
    'nav.products': 'Products',
    'nav.categories': 'Categories',
    'nav.about': 'About',
    'nav.contact': 'Contact',
    'nav.admin': 'Admin',
    'nav.search': 'Search products…',
    'nav.menu': 'Menu',
    'common.all': 'All',
    'common.view': 'View product',
    'common.details': 'Details',
    'common.warranty': 'Warranty',
    'common.barcode': 'Barcode',
    'common.price': 'Price',
    'common.inStock': 'In stock',
    'common.outOfStock': 'Out of stock',
    'common.share': 'Share',
    'common.callUs': 'Call',
    'common.whatsapp': 'WhatsApp',
    'common.back': 'Back',
    'common.loading': 'Loading…',
    'common.nothing': 'No products found.',
    'common.results': 'products',
    'common.noResults': 'No products found. Try a different word.',
    'home.hero.kicker': 'Authorised retailer • Kosovo',
    'home.hero.title': 'Home appliances you can trust',
    'home.hero.text': 'Leading brands, full warranty and fast delivery nationwide. Pick online, call us, and we take care of the rest.',
    'home.hero.cta': 'Browse products',
    'home.hero.cta2': 'Categories',
    'home.stat.products': 'Products in stock',
    'home.stat.categories': 'Categories',
    'home.stat.brands': 'Brands',
    'home.stat.years': 'Years of experience',
    'home.categories.title': 'Categories',
    'home.categories.sub': 'Everything for your home, in one place.',
    'home.featured.title': 'Most wanted',
    'home.featured.sub': 'A selection from our collection.',
    'home.trust.warranty.title': 'Full warranty',
    'home.trust.warranty.text': 'Official manufacturer warranty on every product.',
    'home.trust.delivery.title': 'Fast delivery',
    'home.trust.delivery.text': 'Delivered in 24–48 hours across Kosovo.',
    'home.trust.price.title': 'Fair prices',
    'home.trust.price.text': 'Transparent pricing, no surprises at checkout.',
    'home.trust.support.title': 'Real support',
    'home.trust.support.text': 'People who answer, not robots.',
    'cat.title': 'Categories',
    'cat.all.title': 'All products',
    'cat.empty': 'This category is still empty.',
    'cat.count': 'products',
    'filters.sort': 'Sort',
    'filters.sort.newest': 'Newest',
    'filters.sort.priceAsc': 'Price: low to high',
    'filters.sort.priceDesc': 'Price: high to low',
    'filters.sort.name': 'Name A–Z',
    'filters.search': 'Search in this list…',
    'product.specs': 'Specifications',
    'product.related': 'You may also like',
    'product.contactTitle': 'Interested in this product?',
    'product.contactText': 'Call or message us — we reply quickly.',
    'contact.title': 'Contact us',
    'contact.sub': 'For pricing, stock availability, service or delivery.',
    'contact.phone': 'Phone',
    'contact.email': 'Email',
    'contact.address': 'Address',
    'contact.hours': 'Opening hours',
    'contact.name': 'Your name',
    'contact.message': 'Message',
    'contact.send': 'Send',
    'contact.sent': 'Thank you! Your message was saved.',
    'contact.subject': 'Subject',
    'about.title': 'About SharriTech',
    'about.body': 'SharriTech is an electronics and home-appliance store. We offer leading brands, official warranty and honest advice on picking the right product. Our goal is simple: fair price, fast service and long-term trust.',
    'footer.rights': 'All rights reserved.',
    'footer.quick': 'Quick links',
    'footer.contact': 'Contact',
    'footer.follow': 'Follow us',
    'pagination.prev': 'Previous',
    'pagination.next': 'Next',
  },
  de: {
    'brand.tagline': 'Elektronik & Haushaltsgeräte',
    'nav.home': 'Start',
    'nav.products': 'Produkte',
    'nav.categories': 'Kategorien',
    'nav.about': 'Über uns',
    'nav.contact': 'Kontakt',
    'nav.admin': 'Admin',
    'nav.search': 'Produkte suchen…',
    'nav.menu': 'Menü',
    'common.all': 'Alle',
    'common.view': 'Produkt ansehen',
    'common.details': 'Details',
    'common.warranty': 'Garantie',
    'common.barcode': 'Barcode',
    'common.price': 'Preis',
    'common.inStock': 'Auf Lager',
    'common.outOfStock': 'Nicht verfügbar',
    'common.share': 'Teilen',
    'common.callUs': 'Anrufen',
    'common.whatsapp': 'WhatsApp',
    'common.back': 'Zurück',
    'common.loading': 'Wird geladen…',
    'common.nothing': 'Keine Produkte gefunden.',
    'common.results': 'Produkte',
    'common.noResults': 'Keine Produkte gefunden. Versuchen Sie ein anderes Wort.',
    'home.hero.kicker': 'Offizieller Händler • Kosovo',
    'home.hero.title': 'Haushaltsgeräte, denen Sie vertrauen',
    'home.hero.text': 'Führende Marken, volle Garantie und schnelle Lieferung landesweit. Online auswählen, anrufen – wir kümmern uns um den Rest.',
    'home.hero.cta': 'Produkte ansehen',
    'home.hero.cta2': 'Kategorien',
    'home.stat.products': 'Produkte im Angebot',
    'home.stat.categories': 'Kategorien',
    'home.stat.brands': 'Marken',
    'home.stat.years': 'Jahre Erfahrung',
    'home.categories.title': 'Kategorien',
    'home.categories.sub': 'Alles für Ihr Zuhause an einem Ort.',
    'home.featured.title': 'Am beliebtesten',
    'home.featured.sub': 'Eine Auswahl aus unserem Sortiment.',
    'home.trust.warranty.title': 'Volle Garantie',
    'home.trust.warranty.text': 'Offizielle Herstellergarantie auf jedes Produkt.',
    'home.trust.delivery.title': 'Schnelle Lieferung',
    'home.trust.delivery.text': 'Lieferung in 24–48 Stunden im ganzen Kosovo.',
    'home.trust.price.title': 'Faire Preise',
    'home.trust.price.text': 'Transparente Preise, keine Überraschungen.',
    'home.trust.support.title': 'Echter Support',
    'home.trust.support.text': 'Menschen, die antworten – keine Roboter.',
    'cat.title': 'Kategorien',
    'cat.all.title': 'Alle Produkte',
    'cat.empty': 'Diese Kategorie ist noch leer.',
    'cat.count': 'Produkte',
    'filters.sort': 'Sortieren',
    'filters.sort.newest': 'Neueste',
    'filters.sort.priceAsc': 'Preis: aufsteigend',
    'filters.sort.priceDesc': 'Preis: absteigend',
    'filters.sort.name': 'Name A–Z',
    'filters.search': 'In dieser Liste suchen…',
    'product.specs': 'Spezifikationen',
    'product.related': 'Das könnte Ihnen gefallen',
    'product.contactTitle': 'Interesse an diesem Produkt?',
    'product.contactText': 'Rufen Sie an oder schreiben Sie uns – wir antworten schnell.',
    'contact.title': 'Kontakt',
    'contact.sub': 'Für Preise, Verfügbarkeit, Service oder Lieferung.',
    'contact.phone': 'Telefon',
    'contact.email': 'E-Mail',
    'contact.address': 'Adresse',
    'contact.hours': 'Öffnungszeiten',
    'contact.name': 'Ihr Name',
    'contact.message': 'Nachricht',
    'contact.send': 'Senden',
    'contact.sent': 'Danke! Ihre Nachricht wurde gespeichert.',
    'contact.subject': 'Betreff',
    'about.title': 'Über SharriTech',
    'about.body': 'SharriTech ist ein Fachgeschäft für Elektronik und Haushaltsgeräte. Wir bieten führende Marken, offizielle Garantie und ehrliche Beratung. Unser Ziel ist einfach: fairer Preis, schneller Service und langfristiges Vertrauen.',
    'footer.rights': 'Alle Rechte vorbehalten.',
    'footer.quick': 'Schnellzugriff',
    'footer.contact': 'Kontakt',
    'footer.follow': 'Folgen Sie uns',
    'pagination.prev': 'Zurück',
    'pagination.next': 'Weiter',
  },
};

const DEFAULT_LOCALE = 'sq';

function isLocale(lang) {
  return Object.prototype.hasOwnProperty.call(DICT, lang);
}

function normalizeLocale(raw) {
  if (!raw) return DEFAULT_LOCALE;
  const base = String(raw).toLowerCase().split(/[-_]/)[0];
  return isLocale(base) ? base : DEFAULT_LOCALE;
}

/**
 * Pick the best locale from an Accept-Language header, then from ?lang=.
 */
function negotiate(acceptLanguage) {
  if (!acceptLanguage) return DEFAULT_LOCALE;
  const parts = String(acceptLanguage)
    .split(',')
    .map((chunk) => {
      const [tag, q] = chunk.trim().split(';q=');
      return { tag: normalizeLocale(tag), q: q ? Number.parseFloat(q) : 1 };
    })
    .filter((p) => isLocale(p.tag))
    .sort((a, b) => b.q - a.q);
  return parts.length ? parts[0].tag : DEFAULT_LOCALE;
}

function interpolate(str, vars) {
  if (!vars) return str;
  return str.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
  );
}

function t(lang, key, vars) {
  const locale = normalizeLocale(lang);
  const value = (DICT[locale] && DICT[locale][key]) || DICT[DEFAULT_LOCALE][key] || key;
  return interpolate(value, vars);
}

/** A bound translator for templates. */
function translator(lang) {
  const locale = normalizeLocale(lang);
  return (key, vars) => t(locale, key, vars);
}

module.exports = { DICT, DEFAULT_LOCALE, isLocale, normalizeLocale, negotiate, t, translator };
