'use strict';

/**
 * Request validation.
 *
 * One schema per form, defined once and used by both the route and the tests.
 * The schemas do two jobs the old inline cleaning could not:
 *
 *  - **Coerce and normalise** (`"1.299,50"` -> 1299.5, `" ON "` -> true).
 *  - **Reject** with a message the admin can act on, instead of silently
 *    storing a half-valid product.
 *
 * Fields the user never touched are optional: the admin panel posts the whole
 * form, but the CSV import and the API only post what changed.
 */

const { z } = require('zod');

/* ------------------------------------------------------------- primitives */

/**
 * zod v4 note: a key that is absent from the body would otherwise fail an
 * object schema that expects a transformer, because transformers cannot receive
 * `undefined`. Every field therefore starts with `preprocess`, which turns a
 * missing value into the empty input the rest of the chain expects. That is what
 * lets the same schema serve the full admin form and a partial API payload.
 */
/**
 * Normalise any input to a clean string.
 *
 * Strips NUL and the other C0 control characters as well as DEL: they are how
 * log-injection and some parser-confusion attacks start, they are invisible in
 * the admin panel, and nothing legitimate needs them in a product name. Tab and
 * newline survive because the multi-line fields need them.
 */
const asString = (value) => {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
};

/** A trimmed, length-capped string. Missing values become ''. */
const optionalText = (max) =>
  z.preprocess(
    asString,
    z
      .string()
      .max(max, `Maksimumi ${max} karaktere.`)
      .transform((value) => value.replace(/\u0000/g, '').trim())
  );

/** Checkbox semantics: present ("1"/"on"/true) is true, absent is false. */
const checkbox = z.preprocess((value) => {
  if (value === null || value === undefined || value === '' || value === false) return false;
  return ['1', 'true', 'on', 'yes'].includes(String(value).toLowerCase());
}, z.boolean());

/** Albanian/Kosovan money: accepts `1.299,50`, `1299.50`, `€399`, `399€`. */
const price = z.preprocess((raw) => {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = String(raw).replace(/[€$\s]/g, '').trim();
  if (!value) return null;
  const hasComma = value.includes(',');
  const hasDot = value.includes('.');
  if (hasComma && hasDot) {
    // Whichever comes last is the decimal separator.
    value =
      value.lastIndexOf(',') > value.lastIndexOf('.')
        ? value.replace(/\./g, '').replace(',', '.')
        : value.replace(/,/g, '');
  } else if (hasComma) {
    value = value.replace(',', '.');
  }
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number)) return null;
  if (number < 0 || number > 9_999_999) return null;
  return Math.round(number * 100) / 100;
}, z.number().nullable());

/**
 * Images, as a repeated form field, a comma list or a JSON array.
 * Only same-site /uploads paths survive: this is what makes "change the photo"
 * safe — an admin cannot point a product at a `javascript:` URL.
 */
const imageList = z.preprocess((raw) => {
  const list = Array.isArray(raw) ? raw : String(raw === null || raw === undefined ? '' : raw).split(',');
  return list
    .map((value) => String(value).trim())
    .filter((value) => /^\/uploads\/[a-z0-9][a-z0-9._-]*$/i.test(value))
    .slice(0, 12);
}, z.array(z.string()));

/**
 * Specs, as newline-separated "Label: Value" or an array of {label,value}.
 *
 * The canonical shape is `{label, value}` — that is what the store, the views
 * and the CSV export all use. Accepting `{k,v}` as an input alias keeps the JSON
 * API friendly without leaking a second shape into storage.
 */
const specs = z.preprocess((raw) => {
  const toPair = (row) => ({
    label: String(row.label ?? row.k ?? '').slice(0, 60).trim(),
    value: String(row.value ?? row.v ?? '').slice(0, 160).trim(),
  });

  if (Array.isArray(raw)) {
    return raw
      .filter((row) => row && (row.label || row.k))
      .map(toPair)
      .slice(0, 30);
  }
  return String(raw === null || raw === undefined ? '' : raw)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const index = line.indexOf(':');
      return index > 0
        ? { label: line.slice(0, index).trim(), value: line.slice(index + 1).trim() }
        : { label: line.trim(), value: '' };
    })
    .filter((row) => row.label && row.value)
    .slice(0, 30);
}, z.array(z.object({ label: z.string(), value: z.string() })));

const stockState = z.preprocess(
  (value) => (['in', 'low', 'out'].includes(String(value)) ? String(value) : 'in'),
  z.enum(['in', 'low', 'out'])
);

/* ----------------------------------------------------------------- schema */

const product = z.object({
  name: z.preprocess(
    asString,
    z
      .string()
      .max(140)
      .trim()
      .refine((value) => value.length >= 1, 'Emri i produktit është i detyrueshëm.')
  ),
  nameEn: optionalText(140),
  nameDe: optionalText(140),
  brand: optionalText(60),
  categoryId: optionalText(80),
  price,
  oldPrice: price,
  currency: z.preprocess(
    (value) => {
      const raw = asString(value).trim().toUpperCase();
      return /^[A-Z]{3}$/.test(raw) ? raw : 'EUR';
    },
    z.string().length(3)
  ),
  warranty: optionalText(60),
  barcode: optionalText(64),
  description: optionalText(4000),
  specs,
  images: imageList,
  stock: stockState,
  featured: checkbox,
  hidden: checkbox,
});

const category = z.object({
  name: z.preprocess(
    asString,
    z
      .string()
      .max(80)
      .trim()
      .refine((value) => value.length >= 1, 'Emri i kategorisë është i detyrueshëm.')
  ),
  nameEn: optionalText(80),
  nameDe: optionalText(80),
  description: optionalText(400),
  icon: optionalText(40),
  sortOrder: z.preprocess((value) => {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? n : 0;
  }, z.number().int()),
});

/**
 * Read a coordinate out of a form field, or null.
 *
 * Null rather than 0: 0 is a real coordinate, and a missing value that becomes
 * 0 would move a branch to the middle of the sea.
 */
function parseCoordinate(value, limit) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || Math.abs(parsed) > limit) return null;
  return parsed;
}

const settings = z.object({
  brandName: optionalText(60),
  tagline: optionalText(120),
  phone: optionalText(40),
  whatsapp: z.preprocess(
    (value) => asString(value).replace(/[^\d+]/g, ''),
    z.string().max(30)
  ),
  email: z.preprocess(
    asString,
    z
      .string()
      .max(120)
      .trim()
      .refine((value) => value === '' || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value), 'Email-i nuk është i vlefshëm.')
  ),
  address: optionalText(200),
  hours: optionalText(120),
  /* The shop has more than one location, and each needs its own address and
     opening hours: a visitor deciding whether to drive over needs to know which
     branch is open and where it is. `address` and `hours` above stay as the
     short summary used in the footer and the homepage. */
  locations: z.preprocess(
    (value) => {
      if (!Array.isArray(value)) return [];
      return value
        .filter((entry) => entry && typeof entry === 'object')
        .slice(0, 6)
        .map((entry) => ({
          name: String(entry.name ?? '').slice(0, 80).trim(),
          address: String(entry.address ?? '').slice(0, 200).trim(),
          phone: String(entry.phone ?? '').slice(0, 40).trim(),
          hours: String(entry.hours ?? '').slice(0, 120).trim(),
          /* Optional coordinates for the nearest-branch helper. Passed
             through here and range-checked again in the store, so a form
             that omits them does not blank out a saved branch. */
          lat: parseCoordinate(entry.lat, 90),
          lng: parseCoordinate(entry.lng, 180),
        }));
    },
    z.array(
      z.object({
        name: z.string(),
        address: z.string(),
        phone: z.string(),
        hours: z.string(),
        lat: z.number().nullable(),
        lng: z.number().nullable(),
      })
    )
  ),
  instagram: optionalText(200),
  facebook: optionalText(200),
  aboutSq: optionalText(2000),
  aboutEn: optionalText(2000),
  aboutDe: optionalText(2000),
  statsYears: z.preprocess((value) => {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) && n >= 0 && n < 100 ? n : 10;
  }, z.number().int()),
  /* Checkbox flags. An unticked box is absent from the body, and these are
     read as booleans by the store — they must reach it, so they are declared
     here rather than silently stripped as unknown keys. */
  cookieNotice: z.preprocess((value) => Boolean(value), z.boolean()),
  branchHelper: z.preprocess((value) => Boolean(value), z.boolean()),
});

/**
 * The public contact form. `message` keeps its newlines and a minimum length so
 * a one-character submission cannot reach the admin's inbox.
 */
const contactForm = z.object({
  name: z.preprocess(
    asString,
    z
      .string()
      .max(80)
      .trim()
      .refine((value) => value.length >= 2, 'Shkruani emrin tuaj.')
  ),
  email: z.preprocess(
    asString,
    z
      .string()
      .max(120)
      .trim()
      .refine((value) => value === '' || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value), 'Email-i nuk është i vlefshëm.')
  ),
  phone: optionalText(40),
  subject: optionalText(120),
  message: z.preprocess(
    asString,
    z
      .string()
      .max(2000, 'Mesazhi është shumë i gjatë (max 2000).')
      .transform((value) => value.replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim())
      .refine((value) => value.length >= 5, 'Mesazhi është shumë i shkurtër.')
  ),
  locale: z.preprocess(
    (value) => (['sq', 'en', 'de'].includes(String(value)) ? String(value) : 'sq'),
    z.enum(['sq', 'en', 'de'])
  ),
});

const login = z.object({
  username: z.preprocess(
    asString,
    z
      .string()
      .max(80)
      .trim()
      .refine((value) => value.length >= 1, 'Shkruani përdoruesin.')
  ),
  password: z.preprocess(
    asString,
    z.string().refine((value) => value.length >= 1, 'Shkruani fjalëkalimin.').max(200)
  ),
});

/**
 * Run a schema over a request body.
 *
 * Returns a discriminated result rather than throwing, because a form error
 * must re-render the page with the message, not show a 500 page.
 *
 * @template {import('zod').ZodTypeAny} S
 * @param {S} schema
 * @param {unknown} input
 * @returns {{ok: true, data: import('zod').infer<S>} | {ok: false, errors: Record<string,string>, message: string}}
 */
function validate(schema, input) {
  const parsed = schema.safeParse(input || {});
  if (parsed.success) return { ok: true, data: parsed.data };

  const errors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path.join('.') || '_form';
    if (!errors[field]) errors[field] = issue.message;
  }
  const first = parsed.error.issues[0];
  return {
    ok: false,
    errors,
    message: first ? first.message : 'Të dhënat nuk janë të vlefshme.',
  };
}

module.exports = {
  schemas: { product, category, settings, contactForm, login },
  validate,
  price,
  imageList,
  specs,
};
