# Staff sign-in and duty tracking

Two features the owner asked for, and the limits each one is built with. This is
the page to read before switching either one on.

---

## 1. Who is the owner, and who is a worker

There is one idea behind the whole thing: **an account already exists; signing
in does not create one.**

| | Customer | Staff |
| --- | --- | --- |
| Where | `/llogaria` | `/admin/login` |
| Can create an account themselves | Yes | **No** |
| Sign-in | email + password, or Google | password, or Google |
| After signing in | their orders | admin panel, or the duty page |
| Stored in | `customers` | `users` |

A worker is a `users` record with `role: courier`. An owner is `role: admin`.
Neither can be created by signing in — only by the owner, or by
`npm run admin:reset` for the first one.

### Why the Google door is strict

Customers can create a Google account in thirty seconds, so an OAuth identity
must never be enough on its own to become staff. `/admin/google` therefore
accepts an identity only when **all** of these are true:

1. the provider says the address is verified;
2. that address is already recorded on a `users` record;
3. the role on that record is `admin` or `courier`;
4. the account is not disabled;
5. if the account is already bound to a provider subject, it is the same one.

There is no "first sign-in creates the account" path, no matching on domain, and
no matching on display name. `src/store/users.js → findByVerifiedEmail` is the
only place that decides, and it is tested.

The QR code is not a way around this: it is only a shortcut to the same page.

### Turning it on

```
GOOGLE_CLIENT_ID=…
GOOGLE_CLIENT_SECRET=…
```

Add `https://<your-domain>/admin/google/kthimi` to the OAuth client's authorised
redirect URIs (customers use `/llogaria/google/kthimi`; both share the client).
Without the two variables the button does not render at all — a Google button
that cannot complete is worse than no button.

**The second factor still applies.** A Google sign-in goes through the same
device-trust challenge as a password: a new browser still needs a code or an
approval from a trusted device. Making the social door skip 2FA would make it
the weakest door, which is exactly backwards.

### Adding a worker

```bash
npm run staff:add -- --username arben --name "Arben" --email arben@sharritech.com --role courier
```

(or use **Admin → Llogaria**). The email is what makes the Google door work for
them; without it they sign in with the password you set.

---

## 2. Duty: what is recorded, and what is not

A worker opens `/dorezimi` and presses **Filloj detyrën**. From that moment:

| Recorded | Not recorded |
| --- | --- |
| When the shift started, when it ended | Anything before the shift starts |
| Stops the worker explicitly checked in at | A continuous trace of their day |
| Pickups and deliveries, each with a photo | Anything while the page is closed |
| The position attached to each of those | Browsing, app usage, contacts |
| A coarse heartbeat while the page is open and visible | Anything from the admin panel's side |

The trail is a ring buffer of the last 120 points at one a minute, and it is
**deleted when the shift ends**. What survives is the record a shop actually
needs: the stops, the dwell times, the two photos per order, and a summary. An
admin can also purge a shift deliberately (**Admin → Turne → Fshi pozicionet**),
which keeps the summary and drops the rest.

### The proof photo

A delivery cannot be confirmed without a photo taken at the stop. The photo goes
through the same pipeline as product images — magic-byte sniff, re-encode by
sharp, random filename, no client bytes on disk. The phone downscales to 1600 px
before sending; the server re-encodes anyway.

The photo is of the **doorstep and the parcel**, not the customer. That is
guidance, not enforcement — the server cannot tell what is in a picture — but a
customer's face on a permanent delivery record is a liability rather than a
feature.

### What the worker sees

The same numbers the owner will see, at the moment they clock off: hours on
duty, stops, pickups, deliveries, the longest stop, an estimated distance and
the number of photos. The distance is labelled as an estimate because it is
computed from points sampled every minute, not from an odometer.

### What the owner sees

**Admin → Turne**: who is on duty now, every shift, the stops with their dwell
times, and the proof photos with time, coordinates and reported accuracy. The
admin panel can read shifts and purge them; it cannot start, end or edit one,
because a time record the boss can rewrite is not a time record.

### Requirements and limits

- **Geolocation needs HTTPS.** On plain `http://` (including a LAN address) the
  browser will not provide a position, and the page says so instead of failing
  silently. `localhost` is exempt.
- **A phone in a pocket with the screen off records nothing.** That is
  deliberate: `document.hidden` stops the heartbeat. The stops and the photos are
  the record; the trail is a courtesy.
- **Accuracies are clamped to 500 m.** A reported accuracy worse than that is a
  guess, not a position.
- **The map is not embedded.** Shipping a map SDK would be a third-party request
  on the duty page and a licence; the page shows coordinates and links out.
- **Nothing here is a payroll system.** It records a shift; it does not compute
  pay, and it does not decide whether a worker was where they should be.

### Consent, plainly

The duty page says, before the start button, what will be recorded and that
closing the page stops it. The footer repeats it. In the EU/Kosovo context that
notice plus the shift being voluntary is the practical baseline; if the shop
grows past a handful of people, get the wording reviewed rather than trusting
this file.

---

## 3. The 360° view, and why most products do not have one

**One photo is not a turntable.** The shop's catalogue has exactly one
photograph per product — the legacy import kept one image per item, and nothing
in the repository has ever had a second angle. So the 360 button is not hidden
by a bug: there are no frames to rotate.

The viewer is built and working. It appears on a product page as soon as that
product has real frames, and not before.

### What counts as a turntable

- **At least eight frames.** Fewer does not read as rotation; the browser
  flickers between two photographs and the result is a lie about the product.
  The limit lives in `MIN_SPIN_FRAMES` in `src/store/products.js` and is
  enforced there, so a half-built spin never reaches a page.
- **One product, evenly spaced.** A frame every 15–45°. Twenty-four frames is
  smooth; twelve is enough; eight is the point where it stops looking broken.
- **Identical framing, identical exposure, identical background.** The camera
  stays put and the product turns. The viewer moves between frames by whole
  frame widths, so mismatched framing jerks.
- **One size and shape.** The upload script refuses a set with mixed
  dimensions.

### Uploading a set

```bash
npm run spin:add -- --product dwb-451052b --dir ~/photos/vivax-dwb
npm run spin:add -- --product dwb-451052b --files 01.jpg 02.jpg ... 24.jpg
npm run spin:add -- --product dwb-451052b --clear
```

`--product` takes an id or a slug. Files are sorted naturally, so `10.jpg` comes
after `9.jpg` rather than before it. Each frame goes through the same pipeline
as a normal product photo.

They are stored in a `spin` array on the product, separate from `images`,
because "photos of this product" and "frames of one rotation" are different
things: the first drives the thumbnail strip, the second drives the spin.

Scrub it by dragging, or with the arrow keys. The **Rrotullo** button starts and
stops automatic rotation, which is suppressed under `prefers-reduced-motion`
(dragging still works — that is the visitor's own movement, not the page's).
