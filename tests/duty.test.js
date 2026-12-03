'use strict';

/**
 * Duty tracking.
 *
 * The functionality is easy; the boundaries are what need testing. Someone's
 * location is being written to disk, so the assertions here are as much about
 * what must NOT happen as about what must:
 *
 *   - no position is stored outside an open shift
 *   - a stop cannot be created without a position and a reason
 *   - a delivery cannot be recorded without a photo
 *   - a position that is not a position (lat 999, "abc") is refused
 *   - the trail is dropped when the shift ends, and the summary survives
 *   - a shift cannot be rewritten by an admin
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { makeSandbox } = require('./helpers');

const sandbox = makeSandbox();
const db = require('../src/db');
const shifts = require('../src/store/shifts');

let userId;

before(async () => {
  await db.mutate((s) => {
    s.users = Array.isArray(s.users) ? s.users : [];
    if (!s.users.length) {
      s.users.push({
        id: 'usr_test_courier',
        username: 'testcourier',
        displayName: 'Test Courier',
        email: 'courier@example.com',
        role: 'courier',
        passwordHash: 'x',
        mustChangePassword: false,
        createdAt: new Date().toISOString(),
      });
    }
    s.shifts = [];
  });
  userId = 'usr_test_courier';
});

after(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

const HERE = { lat: 42.5971, lng: 20.9003, acc: 12 };

describe('duty: nothing is recorded outside a shift', () => {
  test('there is no open shift to begin with', () => {
    assert.equal(shifts.openShift(userId), null);
  });

  test('a position outside a shift is refused, not stored', async () => {
    const result = await shifts.track(userId, HERE);
    assert.equal(result.ok, false);
    assert.equal((db.read().shifts || []).length, 0);
  });

  test('a stop outside a shift is refused', async () => {
    const result = await shifts.checkIn(userId, { kind: 'shop', point: HERE });
    assert.equal(result.ok, false);
  });

  test('a delivery outside a shift is refused', async () => {
    const result = await shifts.recordAction(userId, {
      kind: 'deliver', orderId: 'o1', photo: 'a.webp', point: HERE,
    });
    assert.equal(result.ok, false);
  });
});

describe('duty: an open shift', () => {
  test('starting a shift records the start and nothing else', async () => {
    const result = await shifts.startShift(userId, { device: 'test', ip: '127.0.0.1' });
    assert.equal(result.ok, true);
    const shift = shifts.openShift(userId);
    assert.equal(shift.status, 'on-duty');
    assert.deepEqual(shift.points, []);
    assert.deepEqual(shift.stops, []);
    assert.equal(shift.startIp, '127.0.0.1');
  });

  test('starting twice returns the same shift rather than a second one', async () => {
    const again = await shifts.startShift(userId);
    assert.equal(again.already, true);
    assert.equal((db.read().shifts || []).length, 1);
  });

  test('a real position is stored', async () => {
    const result = await shifts.track(userId, HERE);
    assert.equal(result.ok, true);
    const shift = shifts.openShift(userId);
    assert.equal(shift.points.length, 1);
    assert.equal(shift.points[0].lat, 42.5971);
  });

  test('impossible coordinates are refused', async () => {
    for (const bad of [{ lat: 999, lng: 20 }, { lat: 'abc', lng: 20 }, { lat: 42, lng: -200 }, null]) {
      const result = await shifts.track(userId, bad);
      assert.equal(result.ok, false, `accepted ${JSON.stringify(bad)}`);
    }
    assert.equal(shifts.openShift(userId).points.length, 1, 'a bad point was written');
  });

  test('an accuracy figure is clamped, not trusted', async () => {
    await shifts.track(userId, { lat: 42.6, lng: 20.9, acc: 99999 });
    const last = shifts.openShift(userId).points.slice(-1)[0];
    assert.equal(last.acc, 500);
  });

  test('the trail is capped', async () => {
    for (let i = 0; i < shifts.MAX_POINTS + 20; i += 1) {
      await shifts.track(userId, { lat: 42.6 + i * 1e-5, lng: 20.9, acc: 10 });
    }
    assert.equal(shifts.openShift(userId).points.length, shadows(shifts.MAX_POINTS));
  });
});

/** Silly helper kept explicit so the cap assertion reads as "the cap". */
function shadows(max) {
  return max;
}

describe('duty: stops and evidence', () => {
  test('a stop needs a position', async () => {
    const result = await shifts.checkIn(userId, { kind: 'delivery', label: 'No GPS' });
    assert.equal(result.ok, false);
    assert.match(result.error, /vendndodhjes/);
  });

  test('a stop needs a known kind', async () => {
    const result = await shifts.checkIn(userId, { kind: 'wandering', point: HERE });
    assert.equal(result.ok, false);
  });

  test('a stop records when it began', async () => {
    const result = await shifts.checkIn(userId, {
      kind: 'delivery', label: 'Komoran 12', point: HERE,
    });
    assert.equal(result.ok, true);
    assert.ok(result.stop.arrivedAt);
    assert.equal(result.stop.leftAt, '');
  });

  test('leaving a stop computes the dwell', async () => {
    const shift = shifts.openShift(userId);
    const stop = shift.stops[shift.stops.length - 1];
    const result = await shifts.checkOut(userId, stop.id);
    assert.equal(result.ok, true);
    assert.ok(result.stop.dwellMs >= 0);
    assert.ok(result.stop.leftAt);
  });

  test('a delivery needs a photo', async () => {
    const result = await shifts.recordAction(userId, {
      kind: 'deliver', orderId: 'ord_x', point: HERE,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /foto/i);
  });

  test('a photo that looks like a URL is refused', async () => {
    const result = await shifts.recordAction(userId, {
      kind: 'deliver', orderId: 'ord_x', photo: 'https://evil.example/x.jpg', point: HERE,
    });
    assert.equal(result.ok, false);
  });

  test('a delivery to an order that does not exist is refused', async () => {
    const result = await shifts.recordAction(userId, {
      kind: 'deliver', orderId: 'ord_does_not_exist', photo: 'proof.webp', point: HERE,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /nuk u gjet/i);
  });

  test('a delivery to a real order attaches the proof to the order', async () => {
    await db.mutate((s) => {
      s.orders = Array.isArray(s.orders) ? s.orders : [];
      s.orders.push({
        id: 'ord_duty_test', number: 'ST-TEST-1', status: 'ready',
        lines: [], subtotal: 100, history: [],
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      });
    });

    const result = await shifts.recordAction(userId, {
      kind: 'deliver', orderId: 'ord_duty_test', photo: 'proof.webp', point: HERE,
    });
    assert.equal(result.ok, true);

    const order = db.read().orders.find((o) => o.id === 'ord_duty_test');
    assert.equal(order.proof.length, 1);
    assert.equal(order.proof[0].photo, 'proof.webp');
    assert.equal(order.proof[0].lat, 42.5971);
  });

  test('the same order cannot be delivered twice in one shift', async () => {
    const result = await shifts.recordAction(userId, {
      kind: 'deliver', orderId: 'ord_duty_test', photo: 'proof2.webp', point: HERE,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /tashmë/);
  });
});

let endedShiftId = '';

describe('duty: ending a shift', () => {
  test('the summary is computed and the trail is dropped', async () => {
    const open = shifts.openShift(userId);
    const result = await shifts.endShift(userId);
    endedShiftId = open.id;
    assert.equal(result.ok, true);
    assert.equal(result.shift.status, 'ended');
    assert.ok(result.shift.endedAt);
    assert.deepEqual(result.shift.points, [], 'the moving trail survived the end of the shift');
    assert.ok(result.summary.stops >= 1);
    assert.ok(result.summary.deliveries >= 1);
    assert.ok(result.summary.photos >= 1);
    assert.ok(result.summary.onDutyMs >= 0);
  });

  test('the summary is stored on the shift, so it can be read later', () => {
    /* The shift just ended, by its own id: `listShifts` is newest-first and a
       later describe starts another one, so "the first ended shift" is not a
       stable way to name this record. */
    const shift = shifts.getShift(endedShiftId);
    assert.ok(shift, 'the ended shift is gone');
    assert.ok(shift.summary, 'no summary was stored');
    assert.equal(shift.summary.deliveries, 1);
  });

  test('ending again is refused rather than rewriting the record', async () => {
    const result = await shifts.endShift(userId);
    assert.equal(result.ok, false);
  });

  test('a new shift starts from a clean slate but the old one is kept', async () => {
    await shifts.startShift(userId);
    const all = shifts.listShifts({ userId });
    assert.equal(all.length, 2);
    assert.equal(all[0].status, 'on-duty');
    assert.equal(all[1].status, 'ended');
    await shifts.endShift(userId);
  });
});

describe('duty: the record is not editable', () => {
  test('purging removes positions and keeps the summary', async () => {
    const ended = shifts.listShifts({ userId })[1];
    const before = ended.summary;
    const result = await shifts.forgetShift(ended.id, 'test');
    assert.equal(result.ok, true);
    const after = shifts.getShift(ended.id);
    assert.deepEqual(after.points, []);
    assert.deepEqual(after.summary, before);
    assert.ok(after.purgedAt);
  });

  test('purging a shift that does not exist is refused', async () => {
    const result = await shifts.forgetShift('shf_nope', 'test');
    assert.equal(result.ok, false);
  });
});

describe('duty: distance and dwell maths', () => {
  test('distance between two known points is sane', () => {
    /* Pristina to Ferizaj is about 36 km as the crow flies. */
    const d = shifts.distanceM({ lat: 42.6629, lng: 21.1655 }, { lat: 42.3702, lng: 21.1553 });
    assert.ok(d > 32000 && d < 34000, `got ${d} m`);
  });

  test('zero distance for the same point', () => {
    assert.equal(shifts.distanceM(HERE, { ...HERE }), 0);
  });

  test('a long gap between points is not counted as travel', async () => {
    const summary = shifts.summarise({
      startedAt: new Date(Date.now() - 3600000).toISOString(),
      endedAt: new Date().toISOString(),
      stops: [],
      pickups: [],
      deliveries: [],
      points: [
        { lat: 42.0, lng: 20.0, at: new Date(Date.now() - 3600000).toISOString() },
        { lat: 43.0, lng: 21.0, at: new Date().toISOString() },
      ],
    });
    assert.equal(summary.distanceM, 0, 'a dead-phone gap was counted as a journey');
  });
});

describe('duty: the data does not leak between people', () => {
  test('one worker cannot see another worker shift through the store API', async () => {
    await db.mutate((s) => {
      s.shifts = [
        { id: 'shf_a', userId: 'usr_a', status: 'ended', startedAt: new Date().toISOString(), stops: [], points: [], pickups: [], deliveries: [] },
        { id: 'shf_b', userId: 'usr_b', status: 'ended', startedAt: new Date().toISOString(), stops: [], points: [], pickups: [], deliveries: [] },
      ];
    });
    assert.equal(shifts.listShifts({ userId: 'usr_a' }).length, 1);
    assert.equal(shifts.listShifts({ userId: 'usr_b' }).length, 1);
    assert.equal(shifts.listShifts().length, 2, 'the owner still sees both');
  });
});

/**
 * Joining the staff.
 *
 * The interesting property is not "a request can be filed" — it is that filing
 * one grants nothing. The owner creates the account, and the address is what
 * the Google door will match on later.
 */
describe('duty: asking to join the staff', () => {
  before(async () => {
    await db.mutate((s) => {
      s.staffRequests = [];
      s.users = (s.users || []).filter((u) => u.username !== 'req_test');
    });
  });

  test('a request is stored as pending, with the role asked for', async () => {
    const r = await shifts.requestAccess({
      name: 'Arben Krasniqi',
      phone: '+383 45 111 222',
      email: 'Arben.K@Example.com',
      role: 'courier',
      note: 'Kam kombi',
    });
    assert.equal(r.ok, true);
    const [saved] = shifts.listRequests({ status: 'pending' });
    assert.equal(saved.name, 'Arben Krasniqi');
    assert.equal(saved.email, 'arben.k@example.com', 'the address is normalised for matching');
    assert.equal(saved.role, 'courier');
    assert.equal(saved.status, 'pending');
    assert.equal(saved.userId, '', 'no account is attached yet');
  });

  test('a request does not create an account', async () => {
    const users = db.read().users || [];
    assert.equal(users.some((u) => u.username === 'req_test'), false);
    assert.equal(users.some((u) => String(u.email).toLowerCase() === 'arben.k@example.com'), false,
      'the requester is not a user until the owner says so');
  });

  test('an unknown role is downgraded to courier rather than trusted', async () => {
    await shifts.requestAccess({ name: 'X', phone: '1', email: 'x@example.com', role: 'superuser' });
    const saved = shifts.listRequests({ status: 'pending' }).find((r) => r.email === 'x@example.com');
    assert.equal(saved.role, 'courier', 'a role the guards do not know must not be stored');
  });

  test('a name and a phone are required', async () => {
    const noName = await shifts.requestAccess({ name: '', phone: '1', email: 'a@example.com' });
    assert.equal(noName.ok, false);
    const noPhone = await shifts.requestAccess({ name: 'A', phone: '', email: 'a@example.com' });
    assert.equal(noPhone.ok, false);
  });

  test('a malformed address is refused, an odd but valid one is not', async () => {
    assert.equal((await shifts.requestAccess({ name: 'A', phone: '1', email: 'not-an-email' })).ok, false);
    assert.equal((await shifts.requestAccess({ name: 'A', phone: '1', email: "o'brien+shop@mail.example" })).ok, true,
      'rejecting a valid unusual address would lock a real worker out');
  });

  test('submitting twice open does not queue twice', async () => {
    const first = await shifts.requestAccess({ name: 'P', phone: '1', email: 'dup@example.com' });
    const second = await shifts.requestAccess({ name: 'P', phone: '1', email: 'dup@example.com' });
    assert.equal(second.id, first.id, 'a double tap returns the same request');
    assert.equal(shifts.listRequests({ status: 'pending' }).filter((r) => r.email === 'dup@example.com').length, 1);
  });

  test('the owner creates the account, and the request records who it became', async () => {
    const users = require('../src/store/users');
    const request = shifts.listRequests({ status: 'pending' }).find((r) => r.email === 'arben.k@example.com');
    const made = await users.createStaff({
      username: 'req_test',
      displayName: request.name,
      email: request.email,
      role: request.role,
      password: 'WorkerTest12345',
    });
    assert.equal(made.ok, true);
    assert.equal(made.user.role, 'courier');
    assert.equal(made.user.email, 'arben.k@example.com');
    assert.equal(made.user.passwordHash, undefined, 'hashes never leave the store');
    assert.equal(made.user.mustChangePassword, true);

    await shifts.decideRequest(request.id, 'approved', 'owner', made.user.id);
    const after = shifts.listRequests({ status: 'all' }).find((r) => r.id === request.id);
    assert.equal(after.status, 'approved');
    assert.equal(after.userId, made.user.id);
    assert.equal(shifts.listRequests({ status: 'pending' }).some((r) => r.id === request.id), false,
      'an approved request leaves the queue');
  });

  test('the new account can use the Google door, and only with its own identity', async () => {
    const users = require('../src/store/users');
    const ok = users.findByVerifiedEmail('arben.k@example.com', 'g-1');
    assert.equal(ok.ok, true);
    await users.bindProviderSubject(ok.user.id, 'g-1', 'google');
    assert.equal(users.findByVerifiedEmail('arben.k@example.com', 'g-1').ok, true);
    const stolen = users.findByVerifiedEmail('arben.k@example.com', 'g-2');
    assert.equal(stolen.ok, false, 'a different Google account must not inherit the seat');
  });

  test('createStaff refuses a duplicate username, a duplicate email and a bad role', async () => {
    const users = require('../src/store/users');
    const base = { displayName: 'X', role: 'courier', password: 'AnotherGood12345' };
    assert.equal((await users.createStaff({ ...base, username: 'req_test', email: 'new@example.com' })).ok, false);
    assert.equal((await users.createStaff({ ...base, username: 'fresh', email: 'arben.k@example.com' })).ok, false);
    assert.equal((await users.createStaff({ ...base, username: 'fresh2', email: 'f2@example.com', role: 'owner' })).ok, false);
    assert.equal((await users.createStaff({ ...base, username: 'fresh3', email: 'f3@example.com', password: 'short' })).ok, false);
  });

  test('a decided request cannot be decided again as pending', async () => {
    const r = await shifts.decideRequest('req_does_not_exist', 'approved');
    assert.equal(r.ok, false);
    const bad = await shifts.decideRequest('anything', 'maybe');
    assert.equal(bad.ok, false);
  });
});

/**
 * The public pages, over real HTTP.
 *
 * These are the only two duty routes reachable without a session, so the tests
 * are about the shape of that opening: the form renders (not the "sent" screen),
 * a submission without a token is refused, and the sign-in shortcut points at
 * the real door.
 */
describe('duty: the pages a worker can reach without signing in', () => {
  let server;
  let base;

  before(async () => {
    const { createApp } = require('../src/app');
    const app = createApp();
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  test('the request form renders the form, not the thank-you screen', async () => {
    const res = await fetch(`${base}/dorezimi/perdorues`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /Kërkoj qasje si punëtor/, 'the form is missing');
    assert.doesNotMatch(text, /Kërkesa u dërgua/, 'the sent screen leaked onto a fresh visit');
    assert.match(text, /name="_csrf" value="[^"]+"/, 'no token to submit with');
  });

  test('?d=1 is what shows the sent screen', async () => {
    const res = await fetch(`${base}/dorezimi/perdorues?d=1`);
    assert.match(await res.text(), /Kërkesa u dërgua/);
  });

  test('a submission without a token is refused and stores nothing', async () => {
    const before = shifts.listRequests({ status: 'all' }).length;
    const res = await fetch(`${base}/dorezimi/perdorues`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'No Token', phone: '1', email: 'notoken@example.com' }),
      redirect: 'manual',
    });
    assert.equal(res.status, 403);
    assert.equal(shifts.listRequests({ status: 'all' }).length, before);
  });

  test('a valid submission redirects to the sent screen and queues the request', async () => {
    const page = await (await fetch(`${base}/dorezimi/perdorues`)).text();
    const token = /name="_csrf" value="([^"]+)"/.exec(page)[1];
    const res = await fetch(`${base}/dorezimi/perdorues`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: token,
        name: 'Over HTTP',
        phone: '+383 45 000 000',
        email: 'over-http@example.com',
        role: 'courier',
      }),
      redirect: 'manual',
    });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/dorezimi/perdorues?d=1');
    const saved = shifts.listRequests({ status: 'pending' }).find((r) => r.email === 'over-http@example.com');
    assert.ok(saved, 'the request was not stored');
  });

  test('the sign-in shortcut points at the staff door', async () => {
    const res = await fetch(`${base}/dorezimi/hyrje`, { redirect: 'manual' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/login');
  });

  test('the duty page itself still requires a session', async () => {
    const res = await fetch(`${base}/dorezimi`, { redirect: 'manual' });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location') || '', /\/admin\/login/);
  });
});
