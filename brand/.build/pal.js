const sharp = require('/home/user/Sharritech/node_modules/sharp');
const { execSync } = require('child_process');

// Real WCAG contrast, computed, not guessed.
function lum(hex) {
  const c = hex.replace('#', '').match(/../g).map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a, b) => {
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};
const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbToHsl = ([r, g, b]) => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h = Math.round(((h * 60) + 360) % 360);
  const l = (max + min) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return [h, Math.round(s * 100), Math.round(l * 100)];
};

const CANDIDATES = {
  'current blue': '#3566e8',
  'kyan deep': '#0e72d6',
  'kyan teal': '#0a7ea4',
  'kyan bright': '#1170e6',
};

console.log('accent      white-on-accent  accent-on-white  accent-on-#0b1120  rgb                 hsl');
for (const [name, hex] of Object.entries(CANDIDATES)) {
  console.log(
    name.padEnd(12),
    ratio(hex, '#ffffff').toFixed(2).padStart(8),
    ratio(hex, '#ffffff').toFixed(2).padStart(16),
    ratio(hex, '#0b1120').toFixed(2).padStart(17),
    '  ', hexToRgb(hex).join(',').padEnd(14), rgbToHsl(hexToRgb(hex)).join(',')
  );
}
