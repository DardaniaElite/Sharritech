'use strict';

/**
 * Image pipeline and upload validation.
 *
 * These are the tests that would have caught the two real defects found while
 * rebuilding this project:
 *   - a product photo framed so small it looked like a rendering bug
 *   - a shadow floating away from its product
 * Both came from arithmetic in the framing step, and both are asserted below.
 */

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-media-'));
process.env.DATA_DIR = dir;
process.env.UPLOAD_DIR = path.join(dir, 'uploads');
process.env.LOG_DIR = '';

const sharp = require('sharp');
const image = require('../src/image');
const uploads = require('../src/uploads');
const imagemodel = require('../src/imagemodel');

/** A product-ish image: a dark rectangle on a white field, off-centre. */
async function sampleImage({ width = 900, height = 700, format = 'png' } = {}) {
  const product = await sharp({
    create: { width: Math.round(width * 0.5), height: Math.round(height * 0.6), channels: 3, background: '#12345a' },
  }).png().toBuffer();

  const canvas = sharp({
    create: { width, height, channels: 3, background: '#ffffff' },
  }).composite([{ input: product, top: 20, left: 20 }]);

  return format === 'jpeg'
    ? canvas.jpeg({ quality: 90 }).toBuffer()
    : format === 'webp'
    ? canvas.webp().toBuffer()
    : canvas.png().toBuffer();
}

before(() => {
  fs.mkdirSync(process.env.UPLOAD_DIR, { recursive: true });
});

describe('magic-byte sniffing', () => {
  test('recognises the formats the shop accepts', async () => {
    assert.equal(uploads.sniff(await sampleImage({ format: 'png' })).mime, 'image/png');
    assert.equal(uploads.sniff(await sampleImage({ format: 'jpeg' })).mime, 'image/jpeg');
    assert.equal(uploads.sniff(await sampleImage({ format: 'webp' })).mime, 'image/webp');
  });

  test('rejects an HTML file renamed to .jpg', () => {
    const fake = Buffer.from('<html><script>alert(1)</script></html>'.padEnd(64, ' '));
    assert.equal(uploads.sniff(fake), null);
  });

  test('rejects an SVG, which would otherwise be an XSS vector', () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'.padEnd(80, ' ')
    );
    assert.equal(uploads.sniff(svg), null);
  });

  test('rejects a truncated buffer', () => {
    assert.equal(uploads.sniff(Buffer.from([0xff, 0xd8])), null);
    assert.equal(uploads.sniff(null), null);
  });
});

describe('dimension probe', () => {
  test('reads PNG dimensions from the header', async () => {
    const buffer = await sampleImage({ width: 300, height: 200, format: 'png' });
    const size = uploads.dimensions(buffer, uploads.sniff(buffer));
    assert.equal(size.width, 300);
    assert.equal(size.height, 200);
  });

  test('reads JPEG dimensions from the SOF marker', async () => {
    const buffer = await sampleImage({ width: 320, height: 240, format: 'jpeg' });
    const size = uploads.dimensions(buffer, uploads.sniff(buffer));
    assert.equal(size.width, 320);
    assert.equal(size.height, 240);
  });

  test('returns null rather than throwing on garbage', () => {
    assert.equal(uploads.dimensions(Buffer.from('nope'), { ext: '.jpg' }), null);
  });
});

describe('image optimisation', () => {
  test('writes a WebP plus a matching thumbnail', async () => {
    const buffer = await sampleImage();
    const result = await image.optimizeBuffer(buffer, 'test-basic');

    assert.match(result.path, /^\/uploads\/test-basic\.webp$/);
    assert.match(result.thumb, /^\/uploads\/test-basic-t\.webp$/);

    const main = path.join(process.env.UPLOAD_DIR, 'test-basic.webp');
    const thumb = path.join(process.env.UPLOAD_DIR, 'test-basic-t.webp');
    assert.ok(fs.existsSync(main));
    assert.ok(fs.existsSync(thumb));

    assert.equal((await sharp(main).metadata()).format, 'webp');
    assert.equal((await sharp(thumb).metadata()).format, 'webp');
  });

  test('the main image is a square canvas, so cards never crop', async () => {
    const result = await image.optimizeBuffer(await sampleImage({ width: 1200, height: 400 }), 'test-square');
    const meta = await sharp(path.join(process.env.UPLOAD_DIR, 'test-square.webp')).metadata();
    assert.equal(meta.width, meta.height, 'wide source still produces a square canvas');
    assert.ok(meta.width <= image.MAX_W);
    assert.ok(fs.existsSync(path.join(process.env.UPLOAD_DIR, 'test-square-t.webp')));
  });

  test('never exceeds the canvas ceiling', async () => {
    const big = await sampleImage({ width: 2600, height: 2400 });
    await image.optimizeBuffer(big, 'test-big');
    const meta = await sharp(path.join(process.env.UPLOAD_DIR, 'test-big.webp')).metadata();
    assert.ok(meta.width <= image.MAX_W && meta.height <= image.MAX_H);
  });

  test('a large source keeps its detail instead of being cut to the old size', async () => {
    /* The catalogue was built while every photo was 1400px wide, so 1400 was
       the ceiling. Larger replacement photos would have been crushed back down
       to it — more bytes downloaded, no more detail shown. */
    const big = await sampleImage({ width: 2400, height: 2400 });
    await image.optimizeBuffer(big, 'test-large');
    const meta = await sharp(path.join(process.env.UPLOAD_DIR, 'test-large.webp')).metadata();
    assert.ok(meta.width > 1400, `a 2400px source came out at ${meta.width}px`);
  });

  test('refuses a buffer that is not an image', async () => {
    await assert.rejects(
      () => image.optimizeBuffer(Buffer.from('this is not an image at all'), 'test-bad'),
      (err) => {
        assert.ok(err);
        return true;
      }
    );
  });

  test('strips EXIF metadata instead of copying it through', async () => {
    // Build a JPEG with an EXIF block, then check the output has none.
    const withExif = await sharp(await sampleImage({ format: 'jpeg' }))
      .withMetadata({ exif: { IFD0: { Copyright: 'someone' } } })
      .jpeg()
      .toBuffer();
    await image.optimizeBuffer(withExif, 'test-exif');
    const meta = await sharp(path.join(process.env.UPLOAD_DIR, 'test-exif.webp')).metadata();
    assert.equal(meta.exif, undefined, 'no EXIF survives re-encoding');
  });
});

describe('product framing', () => {
  test('the product is centred and fills the frame', async () => {
    // An off-centre subject must end up centred, with room around it.
    const result = await imagemodel.normalize(await sampleImage({ width: 800, height: 800 }));
    const { data, info } = await sharp(result.main)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const inkRows = [];
    const inkCols = new Array(info.width).fill(0);
    for (let y = 0; y < info.height; y += 1) {
      let count = 0;
      for (let x = 0; x < info.width; x += 1) {
        if (data[y * info.width + x] < 245) {
          count += 1;
          inkCols[x] += 1;
        }
      }
      if (count > info.width * 0.01) inkRows.push(y);
    }

    const top = inkRows[0];
    const bottom = inkRows[inkRows.length - 1];
    const midRow = (top + bottom) / 2;
    // Vertically centred within a few percent of the canvas.
    assert.ok(
      Math.abs(midRow - info.height / 2) < info.height * 0.12,
      `subject is vertically centred (mid ${midRow.toFixed(0)} of ${info.height})`
    );
    // And it occupies a useful share of the height, not a speck.
    assert.ok((bottom - top) / info.height > 0.4, 'subject fills the frame');
  });

  test('the contact shadow sits just under the product, not far below', async () => {
    const result = await imagemodel.normalize(await sampleImage({ width: 900, height: 900 }));
    const { data, info } = await sharp(result.main)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const rowsWithInk = [];
    for (let y = 0; y < info.height; y += 1) {
      let count = 0;
      for (let x = 0; x < info.width; x += 1) {
        if (data[y * info.width + x] < 250) count += 1;
      }
      if (count > 3) rowsWithInk.push(y);
    }

    // Find the largest vertical gap; a detached shadow shows up as a big one.
    let biggestGap = 0;
    for (let i = 1; i < rowsWithInk.length; i += 1) {
      biggestGap = Math.max(biggestGap, rowsWithInk[i] - rowsWithInk[i - 1]);
    }
    assert.ok(
      biggestGap < info.height * 0.1,
      `no gap between product and shadow (largest gap ${biggestGap}px of ${info.height})`
    );
  });

  test('a tiny source does not produce a giant empty canvas', async () => {
    const tiny = await sampleImage({ width: 120, height: 120 });
    const result = await imagemodel.normalize(tiny);
    const meta = await sharp(result.main).metadata();
    // 120 * 2x upscale cap -> should stay small, not balloon to 1400.
    assert.ok(meta.width <= 600, `canvas is ${meta.width}px, not an empty 1400px box`);
    assert.equal(meta.width, meta.height);
  });

  test('normalize returns null for something that is not an image', async () => {
    await assert.rejects(() => imagemodel.normalize(Buffer.from('not an image')));
  });
});

describe('upload persistence and removal', () => {
  test('persist() re-encodes and returns a local /uploads path', async () => {
    const before = fs.readdirSync(process.env.UPLOAD_DIR).length;
    const publicPath = await uploads.persist(await sampleImage({ format: 'png' }));
    assert.match(publicPath, /^\/uploads\/[a-z0-9-]+\.webp$/);
    assert.ok(fs.readdirSync(process.env.UPLOAD_DIR).length >= before + 2, 'main + thumb written');
  });

  test('persist() refuses a file that is not an image', async () => {
    await assert.rejects(
      () => uploads.persist(Buffer.from('<svg onload=alert(1)>'.padEnd(64))),
      (err) => err.status === 400
    );
  });

  test('remove() deletes the main file and its thumbnail', async () => {
    const publicPath = await uploads.persist(await sampleImage({}));
    const main = path.join(process.env.UPLOAD_DIR, path.basename(publicPath));
    const thumb = main.replace(/\.webp$/, '-t.webp');
    assert.ok(fs.existsSync(main) && fs.existsSync(thumb));

    assert.equal(uploads.remove(publicPath), true);
    assert.ok(!fs.existsSync(main));
    assert.ok(!fs.existsSync(thumb));
  });

  test('remove() cannot be used for path traversal', () => {
    // Every one of these must be refused without touching the filesystem.
    for (const attack of [
      '/uploads/../../etc/passwd',
      '/uploads/..%2f..%2fetc/passwd',
      '/etc/passwd',
      '/uploads/sub/dir/file.webp',
      '',
      null,
    ]) {
      assert.equal(uploads.remove(attack), false, `refused: ${attack}`);
    }
  });

  test('remove() on a file that does not exist is a safe no-op', () => {
    assert.equal(uploads.remove('/uploads/does-not-exist.webp'), false);
  });
});

describe('thumbnail lookup', () => {
  test('thumbFor() returns the thumbnail when one exists', async () => {
    const publicPath = await uploads.persist(await sampleImage({}));
    assert.match(image.thumbFor(publicPath), /-t\.webp$/);
  });

  test('thumbFor() falls back to the main image when there is no thumbnail', () => {
    image.invalidateListing();
    assert.equal(image.thumbFor('/uploads/nothing-here.webp'), '/uploads/nothing-here.webp');
  });
});

describe('pixel bombs', () => {
  /* A few hundred bytes of PNG header can declare a 30000x30000 canvas; decoding
     it needs gigabytes. This was previously answered with a 500 because sharp's
     own limit throws a bare Error. It must be a 400 that names the problem. */
  test('a header that declares an impossible canvas is rejected as a bad upload', async () => {
    const tiny = await sharp({
      create: { width: 1, height: 1, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();

    const bomb = Buffer.from(tiny);
    bomb.writeUInt32BE(30000, 16); // IHDR width
    bomb.writeUInt32BE(30000, 20); // IHDR height

    await assert.rejects(
      () => uploads.persist(bomb),
      (err) => {
        assert.equal(err.status, 400, 'a bad upload is the client’s fault, not a 500');
        assert.match(err.message, /30000×30000/, 'the message states the real size');
        return true;
      }
    );
  });

  test('an unreadable image is reported as a bad upload, not a server error', async () => {
    // Correct PNG magic bytes, garbage afterwards: passes sniffing, fails decode.
    const broken = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(64, 0x00),
    ]);
    await assert.rejects(
      () => uploads.persist(broken),
      (err) => err.status === 400
    );
  });
});
