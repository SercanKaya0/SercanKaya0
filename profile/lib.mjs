// Shared drawing helpers: colours, fonts, the SVG card wrapper, the pixel font.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);

// ---------- colours ----------
const BASE_ACCENT = '#E1141A';
const BASE = {
  light: {
    card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', muted: '#7A5E5A',
    ramp: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
  },
  dark: {
    card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', muted: '#A98F8B',
    ramp: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
  },
};

const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const hexToLin = (h) => [1, 3, 5].map((i) => toLin(parseInt(h.slice(i, i + 2), 16) / 255));

function toOklch(hex) {
  const [r, g, b] = hexToLin(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}

function fromOklch(L, C, H) {
  for (let c = C; ; c = Math.max(0, c - 0.004)) {
    const a = c * Math.cos(H), b = c * Math.sin(H);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (c === 0 || rgb.every((v) => v > -0.001 && v < 1.001)) {
      return '#' + rgb.map((v) => Math.round(255 * toGamma(Math.min(1, Math.max(0, v)))).toString(16).padStart(2, '0')).join('');
    }
  }
}

/** The palette for a mode. A different accent rotates every shade to its hue. */
export function palette(mode, accent = BASE_ACCENT) {
  const p = BASE[mode];
  if (accent.toUpperCase() === BASE_ACCENT) return { mode, ...p };
  const [, c0, h0] = toOklch(BASE_ACCENT);
  const [, c1, h1] = toOklch(accent);
  const shift = (hex) => { const [L, C, H] = toOklch(hex); return fromOklch(L, (C * c1) / c0, H + h1 - h0); };
  return { mode, card: shift(p.card), border: shift(p.border), text: shift(p.text), muted: shift(p.muted), ramp: p.ramp.map(shift) };
}

export function mix(stops, t) {
  const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x), f = x - i;
  const [a, b] = [stops[i], stops[i + 1]].map((h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)));
  return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, '0')).join('');
}

export function contrast(a, b) {
  const [x, y] = [a, b].map((h) => { const [r, g, bl] = hexToLin(h); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; });
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// ---------- small utilities ----------
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 7);
export const n = (v) => +v.toFixed(2);
/** Seeded, so a render with the same data writes the same bytes. */
export function rng(seed) {
  let a = parseInt(createHash('sha1').update(seed).digest('hex').slice(0, 8), 16);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const charW = (size) => size * 0.6; // JetBrains Mono advance width

// ---------- fonts ----------
const RANGES = {
  latin: (c) => c < 0x100 || (c >= 0x2000 && c <= 0x206f),
  'latin-ext': (c) => c >= 0x100 && c < 0x2000,
};
const fontFiles = {};
async function fontFace(weight, chars) {
  let css = '';
  for (const [set, test] of Object.entries(RANGES)) {
    const text = [...chars].filter((c) => test(c.codePointAt(0))).sort().join('');
    if (!text) continue;
    const key = `${set}-${weight}`;
    fontFiles[key] ??= await readFile(require.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-${key}-normal.woff2`));
    const out = await subsetFont(fontFiles[key], text, { targetFormat: 'woff2' });
    const range = [...text].map((c) => 'U+' + c.codePointAt(0).toString(16)).join(',');
    css += `@font-face{font-family:J;font-weight:${weight};src:url(data:font/woff2;base64,${out.toString('base64')}) format("woff2");unicode-range:${range}}`;
  }
  return css;
}

// ---------- the card ----------
// Every element is drawn finished. Animations only take it away and bring it
// back, so reduced motion (or no animation support) leaves a complete card.
const KEYFRAMES = {
  pop: '0%{opacity:0;transform:scale(0)}3%{opacity:1;transform:scale(1)}94%{opacity:1;transform:scale(1)}97%,100%{opacity:0;transform:scale(0)}',
  fade: '0%{opacity:0}3%,94%{opacity:1}97%,100%{opacity:0}',
  flip: '0%{opacity:0;transform:scaleX(0)}4%,94%{opacity:1;transform:scaleX(1)}97%,100%{opacity:0;transform:scaleX(0)}',
  drop: '0%{opacity:0;transform:translateY(-60px)}4%,94%{opacity:1;transform:translateY(0)}97%,100%{opacity:0;transform:translateY(0)}',
  grow: '0%{transform:scaleY(0)}14%,94%{transform:scaleY(1);opacity:1}97%,100%{transform:scaleY(1);opacity:0}',
  noise: '0%{opacity:0}2%,9%{opacity:1}12%,100%{opacity:0}',
  sweep: '0%,26%{transform:translateX(0)}38%,100%{transform:translateX(var(--to))}',
};

export class Card {
  constructor(w, h, pal, title, seconds = 12) {
    Object.assign(this, { w, h, pal, title, seconds, body: [], defs: '', anims: new Set(), delays: new Set(), chars: {} });
  }
  add(s) { this.body.push(s); return this; }
  /** class attribute for an animation starting after `ms` */
  anim(name, ms = 0) {
    const d = Math.round(ms / 20);
    this.anims.add(name); this.delays.add(d);
    return ` class="a ${name} d${d}"`;
  }
  rect(x, y, w, h, fill, { r = 3, cls = '', extra = '' } = {}) {
    return this.add(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${fill}"${cls}${extra}/>`);
  }
  text(x, y, str, { size = 20, bold = false, fill = this.pal.text, anchor = 'start', cls = '' } = {}) {
    const w = bold ? 700 : 400;
    this.chars[w] ??= new Set();
    for (const c of String(str)) this.chars[w].add(c);
    const a = anchor === 'start' ? '' : ` text-anchor="${anchor}"`;
    return this.add(`<text x="${n(x)}" y="${n(y)}" font-size="${size}"${bold ? ' font-weight="700"' : ''}${a} fill="${fill}" xml:space="preserve"${cls}>${esc(str)}</text>`);
  }
  /** Many static squares of one colour as a single path. */
  squares(cells, s, fill) {
    return this.add(`<path fill="${fill}" d="${cells.map(([x, y]) => `M${n(x)} ${n(y)}h${s}v${s}h-${s}z`).join('')}"/>`);
  }
  heading(title, command, sample = false) {
    this.rect(40, 33, 14, 14, this.pal.ramp[3]);
    this.text(66, 47, title, { size: 22, bold: true });
    this.text(66 + charW(22) * (title.length + 1), 47, command, { size: 18, fill: this.pal.muted });
    if (sample) this.text(this.w - 40, 47, 'Sample data', { size: 16, fill: this.pal.muted, anchor: 'end' });
    return this;
  }
  async render() {
    let css = '';
    for (const [w, set] of Object.entries(this.chars)) css += await fontFace(w, set);
    css += 'text{font-family:J,ui-monospace,Menlo,Consolas,monospace}';
    if (this.anims.size) {
      css += `.a{animation:${this.seconds}s cubic-bezier(.2,.8,.3,1) infinite both;transform-box:fill-box;transform-origin:center}`;
      for (const a of this.anims) css += `.${a}{animation-name:${a}}@keyframes ${a}{${KEYFRAMES[a]}}`;
      if (this.anims.has('grow')) css += '.grow{transform-origin:top}';
      for (const d of [...this.delays].sort((x, y) => x - y)) if (d) css += `.d${d}{animation-delay:${n(d * 0.02)}s}`;
      css += '@media (prefers-reduced-motion:reduce){.a{animation:none}}';
    }
    const { w, h, pal } = this;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img"><title>${esc(this.title)}</title>`
      + `<style>${css}</style>${this.defs ? `<defs>${this.defs}</defs>` : ''}`
      + `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="16" fill="${pal.card}" stroke="${pal.border}" stroke-width="2"/>`
      + this.body.join('') + '</svg>\n';
  }
}

// ---------- 5x7 pixel font ----------
const GLYPHS = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110', D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01110', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '11111 00100 00100 00100 00100 00100 11111', J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10101 10011 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 11011 10001', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
};
/** Lit [column, row] pairs for a word, each letter 5 wide with a 1-square gap. */
export function pixelWord(word) {
  const letters = [...word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').toUpperCase()];
  if (letters.length > 8) throw new Error(`"${word}" is too long for the header, use up to 8 letters`);
  return letters.flatMap((ch, i) => {
    if (!GLYPHS[ch]) throw new Error(`No pixel letter for "${ch}"`);
    return GLYPHS[ch].split(' ').flatMap((row, y) => [...row].flatMap((b, x) => (b === '1' ? [[i * 6 + x, y]] : [])));
  });
}
