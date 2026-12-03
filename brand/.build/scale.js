const fs = require('fs');

const lum = (hex) => {
  const c = hex.replace('#', '').match(/../g).map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x); return (l1 + 0.05) / (l2 + 0.05); };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hsl = (h) => {
  let [r, g, b] = rgb(h).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let hh = 0;
  if (d) { if (max === r) hh = ((g - b) / d) % 6; else if (max === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4; }
  hh = Math.round((hh * 60 + 360) % 360);
  const l = (max + min) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return [hh, Math.round(s * 100), Math.round(l * 100)];
};

// SharriTech palette: midnight graphite + one technology accent.
const PALETTE = {
  accent: {
    50: '#eef6fd', 100: '#d6eafb', 200: '#b0d7f6', 300: '#79bced',
    400: '#3f9ce0', 500: '#1780ce', 600: '#0d6ecb', 700: '#0b5aa6',
    800: '#0c4a84', 900: '#0d3d6b',
  },
  ink: {
    950: '#070d18', 900: '#0b1120', 800: '#141d30', 700: '#1e2a42',
    600: '#2c3b58', 500: '#465873', 400: '#64748b', 300: '#8a99ad',
    200: '#b8c3d1', 100: '#dde4ec', 50: '#f2f5f9',
  },
  teal: { 400: '#38b6df', 500: '#1fa3cf', 600: '#0a7ea4' },
};

console.log('ACCENT scale');
for (const [stop, hex] of Object.entries(PALETTE.accent)) {
  console.log(`  ${String(stop).padStart(3)} ${hex}  rgb(${rgb(hex).join(',').padEnd(12)}) hsl(${hsl(hex).join(',')})  white:${ratio(hex,'#ffffff').toFixed(2)}  darkness:${ratio(hex,'#0b1120').toFixed(2)}`);
}
console.log('\nKEY PAIRS');
const pairs = [
  ['white on accent-600', '#ffffff', '#0d6ecb'],
  ['accent-600 on white', '#0d6ecb', '#ffffff'],
  ['accent-600 on ink-50', '#0d6ecb', '#f2f5f9'],
  ['teal-400 on ink-950', '#38b6df', '#070d18'],
  ['ink-900 on white', '#0b1120', '#ffffff'],
  ['ink-500 on white', '#465873', '#ffffff'],
  ['accent-700 on accent-50', '#0b5aa6', '#eef6fd'],
];
for (const [label, fg, bg] of pairs) {
  const r = ratio(fg, bg);
  console.log(`  ${label.padEnd(24)} ${r.toFixed(2)}  ${r >= 4.5 ? 'AA' : r >= 3 ? 'AA-large' : 'FAIL'}`);
}
fs.writeFileSync('/tmp/palette.json', JSON.stringify(PALETTE, null, 2));
