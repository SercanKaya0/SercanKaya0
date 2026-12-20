// Turns the photo into a 40x40 grid of shades (0 = background, 1-7 = dark to bright).
import sharp from 'sharp';

const GRID = 40, SS = 5, S = GRID * SS;

export async function portrait(file, { left, top, size }) {
  const crop = () => sharp(file).rotate().extract({ left, top, width: size, height: size }).resize(S, S).removeAlpha();
  const rgb = await crop().blur(1.2).raw().toBuffer();

  // Flood in from the top and the upper sides through smoothly changing
  // colour: that is the plain backdrop, even when it is a gradient.
  const bg = new Uint8Array(S * S), queue = [];
  const dist = (a, b) => Math.hypot(rgb[a * 3] - rgb[b * 3], rgb[a * 3 + 1] - rgb[b * 3 + 1], rgb[a * 3 + 2] - rgb[b * 3 + 2]);
  const seed = (p) => { if (!bg[p]) { bg[p] = 1; queue.push(p); } };
  for (let i = 0; i < S; i++) { seed(i); if (i < S * 0.6) { seed(i * S); seed(i * S + S - 1); } }
  while (queue.length) {
    const p = queue.pop(), x = p % S, y = (p / S) | 0;
    for (const [q, ok] of [[p - 1, x > 0], [p + 1, x < S - 1], [p - S, y > 0], [p + S, y < S - 1]]) {
      if (ok && !bg[q] && dist(p, q) < 7) { bg[q] = 1; queue.push(q); }
    }
  }

  const lum = await crop().greyscale().toColourspace('b-w').raw().toBuffer();
  const cells = [];
  for (let gy = 0; gy < GRID; gy++) for (let gx = 0; gx < GRID; gx++) {
    let sum = 0, fg = 0;
    for (let y = gy * SS; y < (gy + 1) * SS; y++) for (let x = gx * SS; x < (gx + 1) * SS; x++) {
      if (!bg[y * S + x]) { fg++; sum += lum[y * S + x]; }
    }
    cells.push(fg > (SS * SS) / 2 ? sum / fg : null);
  }

  // Half even brightness steps, half equal-sized groups: keeps the face's
  // modelling without losing the beard and eyes to one flat shade.
  const sorted = cells.filter((v) => v !== null).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.02)], hi = sorted[Math.floor(sorted.length * 0.98)];
  return cells.map((v) => {
    if (v === null) return 0;
    const linear = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    const rank = sorted.findIndex((s) => s >= v) / sorted.length;
    return 1 + Math.min(6, Math.floor((0.5 * linear + 0.5 * rank) * 7));
  });
}
