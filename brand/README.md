# SharriTech — brand identity

One line, two letters. A ridge that climbs into the letter **T**.

Everything in this folder is generated from one set of numbers by the scripts in
`brand/scripts/`, so the website header, the favicon and the exported logo files
cannot drift apart. Change the geometry in one place, run the builds, and every
asset updates.

---

## 1. The symbol

```
M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29
```

Six points on a 38 × 36 grid, one continuous 4.8-unit stroke:

| Segment | What it is |
|---|---|
| `4,29 → 11.4,16.6` | the minor peak, rising off the baseline |
| `11.4,16.6 → 17.8,24.8` | the descent into the saddle |
| `17.8,24.8 → 27,10.4` | the major ridge, climbing to the crest |
| `27,10.4 → 27,29` | straight down: this is the T's stem |

The crossbar — `x 13 → 39`, 4.8 high, 2.4 corner radius — sits at `y 6`, directly
under the crest, where a T's bar belongs.

**Why this and not something else.** The shop's original logo, Sharri Center, drew
an `S` as a mountain with a ridge line running out of it. That was the one
genuinely ownable thing about it. This mark keeps that idea, drops the plastic
bevel and the red, and resolves the ridge into the `T` of Tech. It is not a
generic mountain and not a generic letterform: the saddle is what makes it a
mountainside, and the stem is what makes it a letter.

**Why it survives reduction.** There is no gradient, no shadow and no second
accent. At 16 px the saddle still reads and the crossbar is still visible, which
is the whole test — see `logo/favicon.svg`.

## 2. Colour

| Token | Hex | RGB | HSL | Use |
|---|---|---|---|---|
| `--ink-950` midnight | `#070d18` | 7, 13, 24 | 219, 55, 6% | dark surfaces, splash |
| `--ink-900` graphite | `#0b1120` | 11, 17, 32 | 221, 49, 8% | text, the ridge |
| `--ink-700` slate | `#1e2a42` | 30, 42, 66 | 220, 38, 19% | dark borders |
| `--ink-500` steel | `#465873` | 70, 88, 115 | 216, 24, 36% | muted text |
| `--ink-100` mist | `#dde4ec` | 221, 228, 236 | 213, 28, 90% | hairlines |
| `--ink-50` paper | `#f2f5f9` | 242, 245, 249 | 216, 37, 96% | page background |
| `--mark-accent` tech cyan | `#0a7ea4` | 10, 126, 164 | 195, 89, 34% | the crossbar, on light |
| `--mark-accent-dark` | `#38b6df` | 56, 182, 223 | 195, 72, 55% | the crossbar, on midnight |

The UI accent scale is `--brand-50 … --brand-900` at hue 207, ranging
`#eef6fd → #0d3d6b`. It was moved from the previous brand blue (`#3566e8`, hue
224) so the interface and the logo share a direction. Button `#0d6ecb` keeps the
same darkness as the old value, so no existing pairing lost contrast.

### Verified pairings

Computed with the WCAG 2.1 relative-luminance formula, not estimated:

| Pair | Ratio | Grade |
|---|---|---|
| Ink `#0b1120` on white | 18.83:1 | AA |
| Muted `#465873` on white | 7.23:1 | AA |
| White on `#0d6ecb` (buttons) | 5.11:1 | AA |
| `#0d6ecb` on `#f2f5f9` | 4.67:1 | AA |
| Logo accent `#0a7ea4` on white | 4.63:1 | AA |
| `#38b6df` on `#070d18` | 8.27:1 | AA |

## 3. Typography

**Inter**, variable, weight 400–900. Chosen because it is a modern grotesk with
a genuinely complete Latin Extended set: `ë`, `Ë`, `ç`, `Ç`, `ä`, `ö`, `ü`, `ß`
and `€` are all present, which is not true of every fashionable geometric sans
and is the one thing this shop cannot compromise on.

The wordmark is Inter 800 with −32/1000 em tracking, converted to path outlines
in `logo/sharritech-logo.svg`. It is vector artwork, not text in a box, so it
renders identically everywhere and cannot fall back to a system font.

| Level | Size | Weight | Tracking |
|---|---|---|---|
| Display | 44 px | 700 | −0.025 em |
| Heading 1 | 30 px | 700 | −0.02 em |
| Heading 2 | 21 px | 650 | −0.015 em |
| Body | 15 px | 400 | 0 |
| Label | 12 px | 600 | 0.01 em |
| Caption | 11 px | 500 | 0.08 em, uppercase |

## 4. Logo rules

- **Clear space** — 0.5 × symbol height on all four sides, including around the
  tagline. Nothing enters that box.
- **Minimum size** — symbol 16 px high, which puts the lockup at 124 px wide
  (the lockup is 7.72 × the symbol's height; 16 × 7.72 ≈ 124). Below 16 px the
  saddle fills in and the mark starts to read as an M.
- **Colour** — the ridge is always ink or white. The crossbar is the only element
  allowed to be the accent. Never two accents, never a gradient.
- **Backgrounds** — graphite or white. On photography, use the white lockup and
  keep it over an area with at least 4.5:1 underlying contrast.

## 5. Motion

The reveal animates the construction rather than decorating the result:

| t | Event |
|---|---|
| 0.15 s | crossbar slides in from the left (0.55 s) |
| 0.38 s | ridge draws along its 60.53-unit length (1.05 s) |
| 1.15 s | wordmark rises 6 units and fades in (0.62 s) |
| 1.78 s | a 1.2% settle — the smallest amount of life that is not a bounce |
| 2.40 s | resting |

A fully-dashed path still paints a round cap, so the stroke is hidden for the
first two percent: the reveal begins from nothing, not from a dot.

`prefers-reduced-motion: reduce` disables all of it. The hover state redraws the
ridge and slides the crossbar 1.4 px; on reduced motion the animation is skipped
and only the position change remains.

Files: `motion/sharritech-reveal{,-dark,-light}.svg` (2.4 s),
`motion/sharritech-compact.svg` (1.15 s splash), `motion/sharritech-compact-loop.svg`
(6 s promotional loop), `motion/sharritech-reveal.webm` and `.gif` as previews.

## 6. Generated assets

```
brand/
├── logo/            9 SVG · 9 PNG · favicon 16/32/48/64/180/192/512
├── motion/          reveal + compact SVGs, WebM, GIF, frame sequence
├── social/          avatar SVG + 1024 PNG
├── mockups/         header, footer, mobile, packaging, social (SVG + PNG)
├── presentation/    index.html, directions/, directions.png, brand-system.png
└── scripts/         build-logo, build-motion, build-previews, build-video,
                     build-directions, build-direction-marks, build-system,
                     build-mockups, build-ico, verify-motion
```

Rebuild everything:

```bash
node brand/scripts/build-logo.js        # also writes .build/wordmark.json
node brand/scripts/build-motion.js
node brand/scripts/build-previews.js
node brand/scripts/build-video.js
node brand/scripts/build-directions.js        # the comparison sheet
node brand/scripts/build-direction-marks.js   # the three marks, as SVG
node brand/scripts/build-system.js
node brand/scripts/build-mockups.js
node brand/scripts/verify-motion.js     # filmstrip, for looking at the timing
node brand/scripts/build-ico.js         # favicon.ico -> logo/ and public/
```

`verify-motion.js` exists because SVG CSS animation cannot be sampled by a
rasteriser. It re-evaluates the same easing curves in JavaScript and emits one
PNG per frame, which is how the stray-cap bug and the timing were caught.

`build-logo.js` must run before anything that reads `.build/wordmark.json`, and
`build-directions.js` / `build-direction-marks.js` read it too, so the order
above is the order that works from an empty checkout.

### The presentation page

`presentation/index.html` is self-contained: inline CSS, relative `<img>`s to
`../logo`, `../motion`, `../mockups` and `./directions`. It is a design document,
not a site route — open it from disk, or serve the `brand/` directory. To look
at it in the sandbox preview, copy `brand/` somewhere writable and serve that
directory; don't publish the storefront's data directory to do it.

## 7. Where it is used in the site

| Location | Source | Notes |
|---|---|---|
| Header, drawer, footer | `src/views/layout.js` → `MARK_TEMPLATE` | inline SVG, two paths |
| Hover / focus | `public/css/site.css` → `.brand:hover` | ridge redraw, bar slide |
| Browser tab | `public/favicon.svg` | copied from `logo/favicon.svg` |
| Apple home screen | `public/apple-touch-icon.png` | 180 px, from `favicon-180.png` |
| PWA / Android | `public/icon-192.png`, `public/icon-512.png` | served by `src/app.js` |
| Exported site | `scripts/build-static.js` | pulls all five icons from `public/` |

The inline mark is drawn twice on purpose — ridge and crossbar as separate
elements — because the hover animation redraws one while the other holds still.
A single merged path cannot do that. Both come from the coordinates above.
