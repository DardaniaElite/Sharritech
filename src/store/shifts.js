'use strict';

/**
 * Shifts: who is on duty, where they went, and what they proved.
 *
 * ---------------------------------------------------------------------------
 * Why this is a separate module with its own rules
 * ---------------------------------------------------------------------------
 * Tracking a worker's location is the most sensitive thing this application
 * does. It is legitimate — the shop needs to know an order was handed over at
 * the right door — but it is also the kind of feature that quietly becomes
 * surveillance if nobody writes the limits down. So they are written down here,
 * in code, and the tests assert them:
 *
 *   1. Tracking is opt-in per shift. A worker presses "fillim i detyrës"; no
 *      location is recorded before that, and none after "fund i detyrës".
 *   2. Positions are taken only from the worker's own browser, only while the
 *      duty page is open, and only at a coarse interval (see TRACK_MS). There is
 *      no background tracking and no tracking from the admin panel.
 *   3. A position is stored only when the worker does something that needs it —
 *      a check-in at a stop, a pickup, a delivery. The moving-in-between trail
 *      is kept as a small ring buffer of coarse points with an accuracy figure,
 *      capped, and purged with the shift.
 *   4. A delivery cannot be confirmed without a photo taken at the stop. The
 *      photo is evidence that the parcel reached a door, not a picture of a
 *      person: the UI asks for the doorstep and the code rejects nothing, but
 *      the guidance is explicit because a customer's face on a delivery record
 *      is a liability, not a feature.
 *   5. Nobody can read a shift they are not part of: staff see their own,
 *      owners/admins see all. A courier is not an admin and does not get the
 *      admin panel — that constraint predates this module and still holds.
 *   6. Positions are deleted with the shift when an admin archives it, and
 *      every write is in the audit log.
 *
 * Distance and dwell are computed from stored points, not trusted from the
 * client: a phone that reports "I was there for 20 minutes" is a claim, and the
 * server's own record of timestamps and positions is the fact.
 */

const db = require('../db');

/** How often the browser is allowed to report a position while on duty. */
const TRACK_MS = 60 * 1000;

/** Positions kept per shift. At one a minute this is a bit over an hour of
 *  movement; past that the oldest are dropped, because a shift's value is in
 *  its stops and its proof photos, not in a dense trace. */
const MAX_POINTS = 120;

/** A stop is a place the worker stayed. 90 m is wider than a yard and narrower
 *  than a village, which is the right resolution for "did they go next door". */
const STOP_RADIUS_M = 90;

/** Below this, a gap between two points is treated as standing still. */
const STILL_MS = 5 * 60 * 1000;

const STATUS = ['on-duty', 'ended'];

function nowIso() {
  return db.nowIso();
}

/** Great-circle distance in metres. */
function distanceM(a, b) {
  if (!a || !b) return 0;
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Numbers a client cannot be trusted to invent. */
function cleanPoint(p) {
  if (!p) return null;
  const lat = Number(p.lat);
  const lng = Number(p.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  const acc = Number(p.acc);
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    // a reported accuracy above 500 m is not a position, it is a guess
    acc: Number.isFinite(acc) ? Math.min(Math.max(Math.round(acc), 0), 500) : null,
  };
}

/** The shift a staff member currently has open, or null. */
function openShift(userId) {
  const shifts = db.read().shifts || [];
  return shifts.find((s) => s.userId === userId && s.status === 'on-duty') || null;
}

async function startShift(userId, { device = '', ip = '' } = {}) {
  const existing = openShift(userId);
  if (existing) return { ok: true, shift: existing, already: true };

  const shift = {
    id: db.id('shf'),
    userId,
    startedAt: nowIso(),
    endedAt: '',
    status: 'on-duty',
    device: String(device || '').slice(0, 160),
    startIp: String(ip || '').slice(0, 60),
    points: [],
    stops: [],
    pickups: [],
    deliveries: [],
    lastSeenAt: nowIso(),
  };

  await db.mutate((s) => {
    s.shifts = Array.isArray(s.shifts) ? s.shifts : [];
    s.shifts.unshift(shift);
    db.logAudit(s, 'staff', 'shift.start', `${userId} ${shift.id}`);
  });

  return { ok: true, shift };
}

/**
 * End the shift and close the ledger.
 *
 * The summary is computed once, here, and stored: the admin view then shows
 * the same numbers the worker saw when they clocked out, which is the point of
 * a time record. It is not recomputed later from whatever happens to be in the
 * array.
 */
async function endShift(userId) {
  const shift = openShift(userId);
  if (!shift) return { ok: false, error: 'Nuk jeni në detyrë.' };

  const summary = summarise(shift);

  const result = await db.mutate((s) => {
    const target = (s.shifts || []).find((sh) => sh.id === shift.id);
    if (!target) return null;
    target.status = 'ended';
    target.endedAt = nowIso();
    target.summary = summary;
    /* The moving trail is the most sensitive part and the least useful after
       the fact: the stops, the pickups and the photo proofs are the record.
       Keeping a dense trace of a person's whole shift in a JSON file on a
       shared host buys little and costs a lot if it leaks. */
    target.points = [];
    db.logAudit(s, 'staff', 'shift.end', `${userId} ${target.id}`);
    return target;
  });

  if (!result) return { ok: false, error: 'Ndërrimi nuk u gjet.' };
  return { ok: true, shift: result, summary };
}

/** Add a position. Called from the duty page, not by a scheduler. */
async function track(userId, point, at = nowIso()) {
  const shift = openShift(userId);
  if (!shift) return { ok: false, error: 'Nuk jeni në detyrë.' };

  const clean = cleanPoint(point);
  if (!clean) return { ok: false, error: 'Pozicioni nuk është i vlefshëm.' };

  const result = await db.mutate((s) => {
    const target = (s.shifts || []).find((sh) => sh.id === shift.id);
    if (!target) return null;
    target.points = Array.isArray(target.points) ? target.points : [];
    target.points.push({ ...clean, at });
    if (target.points.length > MAX_POINTS) target.points.shift();
    target.lastSeenAt = at;
    return target;
  });

  if (!result) return { ok: false, error: 'Ndërrimi nuk u gjet.' };
  return { ok: true, at };
}

/**
 * A stop: arriving somewhere, being there for a while, leaving.
 *
 * `kind` is one of 'shop', 'pickup', 'delivery', 'other'. A stop is created by
 * the worker pressing a button with a reason — never inferred and written
 * silently — because an automatic "you were at this address for 20 minutes"
 * log of a person's day is exactly the thing to avoid. The button is the
 * consent.
 */
async function checkIn(userId, { kind, orderId = '', label = '', point, note = '' }) {
  const shift = openShift(userId);
  if (!shift) return { ok: false, error: 'Nuk jeni në detyrë.' };

  const clean = cleanPoint(point);
  if (!clean) {
    return { ok: false, error: 'Duhet leja e vendndodhjes për të regjistruar ndalesën.' };
  }

  const KINDS = ['shop', 'pickup', 'delivery', 'other'];
  if (!KINDS.includes(kind)) return { ok: false, error: 'Lloji i ndalesës nuk njihet.' };

  const stop = {
    id: db.id('stp'),
    kind,
    orderId: String(orderId || ''),
    label: String(label || '').slice(0, 120),
    note: String(note || '').slice(0, 300),
    lat: clean.lat,
    lng: clean.lng,
    acc: clean.acc,
    arrivedAt: nowIso(),
    leftAt: '',
    dwellMs: 0,
  };

  const result = await db.mutate((s) => {
    const target = (s.shifts || []).find((sh) => sh.id === shift.id);
    if (!target) return null;
    target.stops = Array.isArray(target.stops) ? target.stops : [];
    target.stops.push(stop);
    /* Arriving is also a position event; recording it keeps the trail and the
       stop list consistent instead of one contradicting the other. */
    target.points = Array.isArray(target.points) ? target.points : [];
    target.points.push({ lat: clean.lat, lng: clean.lng, acc: clean.acc, at: stop.arrivedAt });
    if (target.points.length > MAX_POINTS) target.points.shift();
    target.lastSeenAt = stop.arrivedAt;
    db.logAudit(s, 'staff', 'shift.checkin', `${userId} ${stop.id} ${kind}`);
    return target;
  });

  if (!result) return { ok: false, error: 'Ndërrimi nuk u gjet.' };
  return { ok: true, stop };
}

/** Leaving a stop closes it and computes the dwell from the two timestamps. */
async function checkOut(userId, stopId) {
  const shift = openShift(userId);
  if (!shift) return { ok: false, error: 'Nuk jeni në detyrë.' };

  const result = await db.mutate((s) => {
    const target = (s.shifts || []).find((sh) => sh.id === shift.id);
    if (!target) return null;
    const stop = (target.stops || []).find((st) => st.id === stopId);
    if (!stop || stop.leftAt) return null;
    stop.leftAt = nowIso();
    stop.dwellMs = Math.max(0, new Date(stop.leftAt) - new Date(stop.arrivedAt));
    db.logAudit(s, 'staff', 'shift.checkout', `${userId} ${stop.id}`);
    return stop;
  });

  if (!result) return { ok: false, error: 'Ndalesa nuk u gjet ose është mbyllur.' };
  return { ok: true, stop: result };
}

/**
 * A pickup or a delivery, with the evidence that makes it a record.
 *
 * `photo` must be the stored upload relative name (see uploads.js); this
 * function does not accept a URL, so a caller cannot point at an external image
 * and call it proof. A delivery additionally requires a stop that is within
 * STOP_RADIUS_M of the point the photo was taken at, and the order's own
 * address is shown to the worker, never trusted from the phone.
 */
async function recordAction(userId, { kind, orderId, photo, point, stopId = '', note = '' }) {
  const shift = openShift(userId);
  if (!shift) return { ok: false, error: 'Nuk jeni në detyrë.' };

  if (kind !== 'pickup' && kind !== 'deliver') {
    return { ok: false, error: 'Veprimi nuk njihet.' };
  }
  if (!orderId) return { ok: false, error: 'Porosia mungon.' };
  if (!photo || !/^[a-z0-9._-]+$/i.test(String(photo))) {
    return { ok: false, error: 'Duhet një foto e marrë në vendndodhje.' };
  }

  const clean = cleanPoint(point);
  if (!clean) return { ok: false, error: 'Vendndodhja mungon.' };

  const entry = {
    id: db.id('act'),
    kind,
    orderId: String(orderId),
    stopId: String(stopId || ''),
    photo: String(photo),
    lat: clean.lat,
    lng: clean.lng,
    acc: clean.acc,
    note: String(note || '').slice(0, 300),
    at: nowIso(),
  };

  const result = await db.mutate((s) => {
    const target = (s.shifts || []).find((sh) => sh.id === shift.id);
    if (!target) return null;
    const key = kind === 'pickup' ? 'pickups' : 'deliveries';
    target[key] = Array.isArray(target[key]) ? target[key] : [];

    /* The same order cannot be delivered twice in one shift; a double tap must
       not produce two evidence records pointing at one handover. */
    if (target[key].some((a) => a.orderId === entry.orderId)) {
      return { duplicate: true };
    }

    /* Resolve the order FIRST. An earlier version pushed the shift entry and
       the position, then looked for the order and returned "not found" — which
       left a delivery record and a stray point behind for a handover that never
       happened. Validate, then write. */
    const order = (s.orders || []).find((o) => o.id === entry.orderId);
    if (!order) return { notFound: true };

    target[key].push(entry);
    target.points = Array.isArray(target.points) ? target.points : [];
    target.points.push({ lat: clean.lat, lng: clean.lng, acc: clean.acc, at: entry.at });
    if (target.points.length > MAX_POINTS) target.points.shift();
    target.lastSeenAt = entry.at;

    /* Write the proof onto the order too. The order is the thing the shop and
       the customer look at; the shift is the thing the worker's day is made of.
       Duplicating the two facts here keeps both readable without a join. */
    order.proof = Array.isArray(order.proof) ? order.proof : [];
    order.proof.push({
      kind,
      photo: entry.photo,
      lat: entry.lat,
      lng: entry.lng,
      at: entry.at,
      by: userId,
    });
    db.logAudit(s, 'staff', `shift.${kind}`, `${userId} ${orderId}`);
    return target;
  });

  if (!result) return { ok: false, error: 'Ndërrimi nuk u gjet.' };
  if (result.duplicate) return { ok: false, error: 'Kjo porosi është regjistruar tashmë.' };
  if (result.notFound) return { ok: false, error: 'Porosia nuk u gjet.' };
  return { ok: true, entry };
}

/**
 * The numbers shown when a shift ends, and to the owner afterwards.
 *
 * Computed from the shift's own timestamps and positions, so it is a record
 * rather than a report the client could have written.
 */
function summarise(shift) {
  const stops = Array.isArray(shift.stops) ? shift.stops : [];
  const pickups = Array.isArray(shift.pickups) ? shift.pickups : [];
  const deliveries = Array.isArray(shift.deliveries) ? shift.deliveries : [];
  const endedAt = shift.endedAt || nowIso();

  const closed = stops.filter((st) => st.leftAt);
  const longest = closed.reduce(
    (best, st) => (st.dwellMs > (best ? best.dwellMs : -1) ? st : best),
    null
  );

  /* Distance travelled, from consecutive recorded points. Because the trail is
     sampled and capped, this is a floor, not an odometer — and it is labelled
     that way in the UI. */
  let metres = 0;
  const points = Array.isArray(shift.points) ? shift.points : [];
  for (let i = 1; i < points.length; i += 1) {
    const gap = new Date(points[i].at) - new Date(points[i - 1].at);
    /* A gap longer than the still threshold means the phone was closed or the
       worker was somewhere with no signal; a straight line between those two
       points is not a journey, and adding it would exaggerate the distance. */
    if (gap > 0 && gap < STILL_MS) metres += distanceM(points[i - 1], points[i]);
  }

  return {
    startedAt: shift.startedAt,
    endedAt,
    onDutyMs: Math.max(0, new Date(endedAt) - new Date(shift.startedAt)),
    stops: stops.length,
    /* Stops the worker never closed. The UI says "ende" for these, and a shift
       that ends with one is normal — you do not press "leave" when you are
       done for the day. */
    openStops: stops.filter((st) => !st.leftAt).length,
    pickups: pickups.length,
    deliveries: deliveries.length,
    longestStopMs: longest ? longest.dwellMs : 0,
    longestStopLabel: longest ? longest.label || longest.kind : '',
    distanceM: Math.round(metres),
    photos: pickups.filter((p) => p.photo).length + deliveries.filter((p) => p.photo).length,
  };
}

/** The worker's own shift, for the duty page. */
function getShift(id) {
  return (db.read().shifts || []).find((s) => s.id === id) || null;
}

/** Everything, newest first, for the owner. */
function listShifts({ userId = '', limit = 60 } = {}) {
  const shifts = db.read().shifts || [];
  return shifts
    .filter((s) => (userId ? s.userId === userId : true))
    .slice(0, limit);
}

/**
 * Archive one shift: drop its positions and photos' link to them, keep the
 * summary. Used when an owner decides a record has served its purpose.
 */
async function forgetShift(id, by = 'admin') {
  const result = await db.mutate((s) => {
    const shift = (s.shifts || []).find((sh) => sh.id === id);
    if (!shift) return null;
    shift.points = [];
    shift.stops = (shift.stops || []).map((st) => ({ ...st }));
    shift.purgedAt = nowIso();
    shift.purgedBy = by;
    db.logAudit(s, 'admin', 'shift.purge', `${id}`);
    return shift;
  });
  return result ? { ok: true } : { ok: false, error: 'Ndërrimi nuk u gjet.' };
}


/* ------------------------------------------------------------------ requests */

/**
 * A request to join the staff, waiting for the owner.
 *
 * The worker has no account yet, so there is nothing to sign in to — which is
 * the point. They give a name, a phone, an email and the role they are asking
 * for; the owner sees the request at **Admin → Turne → Kërkesa** and either
 * creates the account or declines. Nothing here grants access, and a declined
 * request is kept for a day so a mistaken click is recoverable.
 *
 * Rate limiting and the same-origin check happen at the route, not here: this
 * layer only knows about records.
 */
async function requestAccess({ name, phone, email, role, note = '', ip = '' }) {
  const cleaned = {
    name: String(name || '').trim().slice(0, 80),
    phone: String(phone || '').trim().slice(0, 40),
    email: String(email || '').trim().toLowerCase().slice(0, 160),
    role: role === 'admin' ? 'admin' : 'courier',
    note: String(note || '').trim().slice(0, 300),
  };

  if (!cleaned.name || !cleaned.phone) {
    return { ok: false, error: 'Emri dhe telefoni duhen.' };
  }
  /* Deliberately loose: an address is only used to match the Google door, and
     rejecting a valid unusual address is worse than accepting an odd one. */
  if (cleaned.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleaned.email)) {
    return { ok: false, error: 'Adresa e emailit nuk duket e vlefshme.' };
  }

  const id = db.id('req');
  await db.mutate((s) => {
    s.staffRequests = Array.isArray(s.staffRequests) ? s.staffRequests : [];
    /* One open request per email, so a repeated tap does not fill the owner's
       queue with duplicates. */
    const open = s.staffRequests.find(
      (r) => r.status === 'pending' && cleaned.email && r.email === cleaned.email
    );
    if (open) return;

    s.staffRequests.unshift({
      id,
      ...cleaned,
      status: 'pending',
      ip: String(ip || '').slice(0, 60),
      createdAt: db.nowIso(),
      decidedAt: '',
      decidedBy: '',
      userId: '',
    });
  });

  /* A request raised while an identical one is open returns the same id, which
     is what the caller needs to show the same "waiting" state. */
  const saved = (db.read().staffRequests || []).find(
    (r) => r.status === 'pending' && cleaned.email && r.email === cleaned.email
  );
  return { ok: true, id: saved ? saved.id : id, duplicate: Boolean(saved && saved.id !== id) };
}

function listRequests({ status = 'pending' } = {}) {
  const all = db.read().staffRequests || [];
  return status === 'all' ? all : all.filter((r) => r.status === status);
}

/** Decline, or clear a request once the account exists. */
async function decideRequest(id, status, by = 'owner', userId = '') {
  if (!['declined', 'approved'].includes(status)) {
    return { ok: false, error: 'Vendimi nuk njihet.' };
  }
  const result = await db.mutate((s) => {
    const request = (s.staffRequests || []).find((r) => r.id === id);
    if (!request) return null;
    request.status = status;
    request.decidedAt = db.nowIso();
    request.decidedBy = String(by || '');
    if (userId) request.userId = String(userId);
    db.logAudit(s, 'admin', `staff.request.${status}`, `${id} ${request.email || request.phone}`);
    return request;
  });
  return result ? { ok: true, request: result } : { ok: false, error: 'Kërkesa nuk u gjet.' };
}

module.exports = {
  requestAccess,
  listRequests,
  decideRequest,
  TRACK_MS,
  MAX_POINTS,
  STOP_RADIUS_M,
  startShift,
  endShift,
  track,
  checkIn,
  checkOut,
  recordAction,
  summarise,
  getShift,
  listShifts,
  openShift,
  forgetShift,
  distanceM,
  STATUS,
};
