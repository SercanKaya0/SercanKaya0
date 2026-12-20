// Draws every card in light and dark into cards/, and writes ../README.md.
// --preview also writes preview.html, which shows both modes side by side.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as icons from 'simple-icons';
import { Card, charW, contrast, esc, hash, mix, palette, pixelWord, rng } from './lib.mjs';
import { portrait } from './photo.mjs';

const here = new URL('./', import.meta.url);
const config = JSON.parse(await readFile(new URL('config.json', here), 'utf8'));
const real = await readFile(new URL('data/github.json', here), 'utf8').then(JSON.parse, (e) => {
  if (e.code === 'ENOENT') return null;
  throw e;
});
const data = real ?? sampleData();
const sample = !real;

function sampleData() {
  const rand = rng('sample'), start = new Date('2025-01-05T00:00:00Z');
  const weeks = Array.from({ length: 53 }, (_, w) => Array.from({ length: 7 }, (_, d) => {
    const level = Math.max(0, Math.floor(rand() * 7) - 2);
    return { date: new Date(+start + (w * 7 + d) * 864e5).toISOString().slice(0, 10), count: level * 2, level, weekday: d };
  }));
  return {
    stats: { commits: 500, prs: 40, issues: 12, stars: 30, repos: 20 },
    languages: { Swift: 60, Dart: 25, JavaScript: 15 },
    total: weeks.flat().reduce((s, d) => s + d.count, 0), weeks,
  };
}

const shortDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmt = (v) => v.toLocaleString('en-US');
const plural = (v, word) => `${fmt(v)} ${word}${v === 1 ? '' : 's'}`;

// ---------- icons ----------
// simple-icons has no logo for these, so they are simple line drawings (24x24).
const LINE_ICONS = {
  linkedin: 'M3 3h18v18H3zM7.5 10.5v6.5M7.5 7v.1M11.5 17v-6.500M11.500 13.500c0-4 5-4 5 0V17',
  realm: 'M4 6.500c0-4 16-4 16 0v11c0 4-16 4-16 0zM4 6.500c0 4 16 4 16 0M4 12c0 4 16 4 16 0',
  fallback: 'M8 6l-6 6 6 6M16 6l6 6-6 6',
};
function drawIcon(card, slug, x, y, size, bg) {
  const icon = icons['si' + slug[0].toUpperCase() + slug.slice(1)];
  const at = `transform="translate(${x} ${y}) scale(${size / 24})"`;
  if (icon) {
    const brand = '#' + icon.hex;
    card.add(`<path ${at} fill="${contrast(brand, bg) >= 2.2 ? brand : card.pal.text}" d="${icon.path}"/>`);
  } else {
    card.add(`<path ${at} fill="none" stroke="${card.pal.text}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="${LINE_ICONS[slug] ?? LINE_ICONS.fallback}"/>`);
  }
}

// ---------- cards ----------
const face = await portrait(fileURLToPath(new URL(config.photo.file, here)), config.photo.crop);

function header(pal) {
  const c = new Card(1280, 420, pal, `${config.name}: ${config.role}, ${config.location}`, 14);
  const [e, , , accent] = pal.ramp;
  // Dark mode: bright skin glows. Light mode: dark hair and beard carry the ink.
  const shades = pal.mode === 'dark'
    ? ['#000', ...Array.from({ length: 7 }, (_, i) => mix([mix([pal.ramp[0], pal.ramp[1]], 0.55), pal.ramp[2], accent, pal.ramp[4], mix([pal.ramp[4], pal.text], 0.45)], i / 6))]
    : ['#000', ...Array.from({ length: 7 }, (_, i) => mix([mix([pal.ramp[4], pal.text], 0.45), pal.ramp[4], accent, pal.ramp[2], pal.ramp[1]], i / 6))];
  const P = 9, fx = 40, fy = 30;
  c.squares(face.flatMap((v, i) => (v ? [] : [[fx + (i % 40) * P, fy + Math.floor(i / 40) * P]])), 7.5, e);
  face.forEach((v, i) => {
    if (!v) return;
    const x = i % 40, y = Math.floor(i / 40);
    c.rect(fx + x * P, fy + y * P, 7.8, 7.8, shades[v], { r: 2, cls: c.anim('pop', (x + y) * 25) });
  });

  const lit = pixelWord(config.name);
  const cols = Math.max(...lit.map(([x]) => x)) + 5, rows = 11;
  const left = 450, width = 790, pitch = Math.min(24, width / cols), s = pitch * 0.84;
  const top = 52, r = 3, rand = rng(config.username);
  const all = Array.from({ length: cols * rows }, (_, i) => [i % cols, Math.floor(i / cols)]);
  for (const [x, y] of all) c.rect(left + x * pitch, top + y * pitch, s, s, e, { r });
  const wipe = (x) => x * 35;
  for (const [x, y] of all) {
    const level = Math.max(0, Math.floor(rand() * 7) - 2);
    if (level) c.rect(left + x * pitch, top + y * pitch, s, s, pal.ramp[level], { r, cls: c.anim('noise', wipe(x)), extra: ' opacity="0"' });
  }
  let clip = '';
  for (const [gx, gy] of lit) {
    const x = left + (gx + 2) * pitch, y = top + (gy + 2) * pitch;
    c.rect(x, y, s, s, accent, { r, cls: c.anim('pop', 1400 + wipe(gx + 2)) });
    clip += `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${s.toFixed(2)}" height="${s.toFixed(2)}" rx="${r}"/>`;
  }
  c.defs = `<clipPath id="n">${clip}</clipPath><linearGradient id="s"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
  c.add(`<g clip-path="url(#n)"><rect x="${left - 220}" y="${top}" width="200" height="${rows * pitch}" fill="url(#s)" style="--to:${width + 260}px"${c.anim('sweep', 0)}/></g>`);

  const base = top + rows * pitch + 46;
  c.text(left, base, config.role, { size: 26, bold: true });
  c.rect(left, base + 24, 13, 13, accent);
  c.text(left + 24, base + 36, config.location, { size: 19, fill: pal.muted });
  return c;
}

function about(pal) {
  const rows = config.about, step = 44, y0 = 96;
  const c = new Card(1280, y0 + (rows.length - 1) * step + 44, pal, 'About: ' + rows.map((r) => `${r.message} (${r.date})`).join('; '));
  c.heading('about', 'git log --graph');
  const x = 56;
  c.add(`<rect x="${x - 1.5}" y="${y0}" width="3" height="${(rows.length - 1) * step}" fill="${pal.ramp[3]}"${c.anim('grow', 0)}/>`);
  rows.forEach((row, i) => {
    const y = y0 + i * step, at = 100 + i * 260;
    c.rect(x - 8, y - 8, 16, 16, i ? pal.ramp[3] : pal.card, { r: 4, cls: c.anim('pop', at), extra: i ? '' : ` stroke="${pal.ramp[3]}" stroke-width="3"` });
    c.add(`<g${c.anim('fade', at + 80)}>`);
    c.text(90, y + 7, hash(row.message), { size: 20, fill: pal.muted });
    let tx = 90 + charW(20) * 8;
    if (!i) {
      c.text(tx, y + 7, '(HEAD -> main)', { size: 20, bold: true, fill: pal.mode === 'dark' ? pal.ramp[4] : pal.ramp[3] });
      tx += charW(20) * 15;
    }
    c.text(tx, y + 7, row.message, { size: 20 });
    c.text(1240, y + 7, row.date, { size: 18, fill: pal.muted, anchor: 'end' });
    c.add('</g>');
  });
  return c;
}

function stack(pal) {
  const items = config.stack, w = 139, h = 118, gap = 12.5;
  const rows = Math.ceil(items.length / 8);
  const c = new Card(1280, 72 + rows * (h + gap) + 27, pal, 'Stack: ' + items.map((t) => t.name).join(', '));
  c.heading('stack', `ls ~/stack | wc -l  ${items.length}`);
  const tile = mix([pal.card, pal.ramp[0]], 0.75);
  items.forEach((item, i) => {
    const x = 40 + (i % 8) * (w + gap), y = 72 + Math.floor(i / 8) * (h + gap);
    c.add(`<g${c.anim('flip', i * 110)}>`);
    c.rect(x, y, w, h, tile, { r: 10, extra: ` stroke="${pal.border}" stroke-width="1.5"` });
    drawIcon(c, item.icon, x + w / 2 - 22, y + 22, 44, tile);
    c.text(x + w / 2, y + 97, item.name, { size: 17, bold: true, anchor: 'middle' });
    c.add('</g>');
  });
  return c;
}

function stats(pal) {
  const s = data.stats;
  const towers = [['commits', s.commits], ['PRs', s.prs], ['issues', s.issues], ['stars', s.stars], ['repos', s.repos]];
  const c = new Card(630, 420, pal, 'Stats: ' + towers.map(([k, v]) => `${fmt(v)} ${k}`).join(', '));
  c.heading('stats', 'log scale', sample);
  const floor = 356, bh = 18, bw = 78, col = 550 / towers.length;
  const logMax = Math.log10(Math.max(1000, ...towers.map(([, v]) => v)) + 1);
  towers.forEach(([label, v], i) => {
    const blocks = v ? Math.max(1, Math.round((Math.log10(v + 1) / logMax) * 12)) : 0;
    const cx = 40 + col * (i + 0.5);
    for (let b = 0; b < blocks; b++) {
      const fill = mix([pal.ramp[2], pal.ramp[3], pal.ramp[4]], b / 11);
      c.rect(cx - bw / 2, floor - (b + 1) * bh, bw, bh - 3, fill, { cls: c.anim('drop', i * 130 + b * 90) });
    }
    c.rect(cx - bw / 2, floor + 1, bw, 3, pal.border, { r: 1 });
    c.text(cx, floor - blocks * bh - 12, fmt(v), { size: 24, bold: true, anchor: 'middle', cls: c.anim('fade', i * 130 + blocks * 90 + 150) });
    c.text(cx, floor + 32, label, { size: 18, fill: pal.muted, anchor: 'middle' });
  });
  return c;
}

/** Whole percentages that add up to exactly 100 (largest remainder). */
function languageShares() {
  const sorted = Object.entries(data.languages).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((s, [, v]) => s + v, 0);
  if (!total) return [];
  const top = sorted.slice(0, 5), rest = sorted.slice(5).reduce((s, [, v]) => s + v, 0);
  if (rest) top.push(['Other', rest]);
  const out = top.map(([name, v]) => ({ name, exact: (v / total) * 100, pct: Math.floor((v / total) * 100) }));
  let left = 100 - out.reduce((s, o) => s + o.pct, 0);
  for (const o of [...out].sort((a, b) => (b.exact - b.pct) - (a.exact - a.pct))) if (left-- > 0) o.pct++;
  return out.filter((o) => o.pct);
}

function languages(pal) {
  const shares = languageShares();
  const c = new Card(630, 420, pal, 'Languages: ' + shares.map((l) => `${l.name} ${l.pct}%`).join(', '));
  c.heading('languages', '1 square = 1%', sample);
  const scale = pal.mode === 'dark'
    ? [pal.ramp[3], mix([pal.ramp[4], pal.text], 0.55), pal.ramp[2], pal.ramp[4], pal.muted, pal.ramp[1]]
    : [pal.ramp[3], pal.ramp[4], pal.ramp[2], mix([pal.ramp[4], pal.text], 0.7), pal.muted, pal.ramp[1]];
  const cells = shares.flatMap((l, i) => Array(l.pct).fill(scale[i]));
  const P = 31, S = 27, x0 = 40, y0 = 76;
  for (let i = 0; i < 100; i++) {
    const x = x0 + (i % 10) * P, y = y0 + Math.floor(i / 10) * P;
    c.rect(x, y, S, S, pal.ramp[0], { r: 5 });
    if (cells[i]) c.rect(x, y, S, S, cells[i], { r: 5, cls: c.anim('pop', i * 25) });
  }
  shares.forEach((l, i) => {
    const y = y0 + 34 + i * 48;
    c.rect(378, y - 14, 16, 16, scale[i], { r: 4 });
    c.text(406, y, l.name, { size: 19 });
    c.text(590, y, `${l.pct}%`, { size: 19, bold: true, anchor: 'end' });
  });
  return c;
}

function streaks(days) {
  let longest = [], run = [];
  for (const d of days) {
    if (d.count) { run.push(d); if (run.length >= longest.length) longest = [...run]; } else run = [];
  }
  // Today may simply not have happened yet, so an empty last day does not end a streak.
  const current = [];
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].count) current.unshift(days[i]);
    else if (i !== days.length - 1) break;
  }
  return { longest, current };
}

function streak(pal) {
  const days = data.weeks.flat(), { longest, current } = streaks(days);
  const span = (r) => (!r.length ? 'no days yet' : r.length === 1 ? shortDate(r[0].date) : `${shortDate(r[0].date)} - ${shortDate(r.at(-1).date)}`);
  const c = new Card(1280, 300, pal, `Streak: ${plural(data.total, 'contribution')} in the last year, current streak ${plural(current.length, 'day')}, longest streak ${plural(longest.length, 'day')}`);
  c.heading('streak', 'the last 12 months', sample);
  const P = 16, S = 13, x0 = 40, y0 = 108;
  const inLongest = new Map(longest.map((d, i) => [d.date, i]));
  const glow = pal.mode === 'dark' ? pal.text : pal.ramp[4];
  const monthOf = (week) => new Date(week[0].date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  data.weeks.forEach((week, w) => {
    const m = monthOf(week), starts = !w || m !== monthOf(data.weeks[w - 1]);
    // Skip a month with under three weeks showing: its label would hit the next one.
    if (starts && data.weeks.slice(w, w + 3).filter((x) => monthOf(x) === m).length === 3) c.text(x0 + w * P, y0 - 14, m, { size: 16, fill: pal.muted });
  });
  data.weeks.forEach((week, w) => {
    for (const d of week) {
      const x = x0 + w * P, y = y0 + d.weekday * P;
      c.rect(x, y, S, S, pal.ramp[0]);
      if (d.level) c.rect(x, y, S, S, pal.ramp[d.level], { cls: c.anim('pop', w * 28 + d.weekday * 15) });
      if (inLongest.has(d.date)) {
        c.add(`<rect x="${x - 1}" y="${y - 1}" width="${S + 2}" height="${S + 2}" rx="4" fill="${pal.ramp[3]}" stroke="${glow}" stroke-width="2"${c.anim('pop', 1900 + Math.min(inLongest.get(d.date) * 180, 2400))}/>`);
      }
    }
  });
  c.rect(x0, 247, 13, 13, pal.ramp[3], { extra: ` stroke="${glow}" stroke-width="2"` });
  c.text(x0 + 24, 259, 'longest streak', { size: 16, fill: pal.muted });
  [['contributions', fmt(data.total), 'last 12 months'], ['current streak', plural(current.length, 'day'), span(current)], ['longest streak', plural(longest.length, 'day'), span(longest)]]
    .forEach(([label, value, note], i) => {
      const y = 78 + i * 72;
      c.add(`<g${c.anim('fade', 400 + i * 250)}>`);
      c.text(940, y, label, { size: 17, fill: pal.muted });
      c.text(940, y + 31, value, { size: 28, bold: true });
      c.text(1240, y + 30, note, { size: 16, fill: pal.muted, anchor: 'end' });
      c.add('</g>');
    });
  return c;
}

function projectsHeading(pal) {
  return new Card(1280, 80, pal, 'Projects').heading('projects', 'click a card to open the repo');
}

function wrap(text, max) {
  const lines = [''];
  for (const word of text.split(' ')) {
    if (lines.at(-1) && lines.at(-1).length + 1 + word.length > max) lines.push(word);
    else lines[lines.length - 1] += (lines.at(-1) ? ' ' : '') + word;
  }
  return lines;
}

const project = (p) => (pal) => {
  const c = new Card(630, 230, pal, `${p.name}: ${p.description}`);
  c.rect(40, 36, 16, 16, pal.ramp[3], { cls: c.anim('pop', 0) });
  c.add(`<g${c.anim('fade', 100)}>`).text(70, 52, p.name, { size: 24, bold: true }).add('</g>');
  const lines = wrap(p.description, Math.floor(550 / charW(19)));
  if (lines.length > 2) throw new Error(`The description of ${p.name} is too long for two lines`);
  lines.forEach((l, i) => c.add(`<g${c.anim('fade', 250 + i * 150)}>`).text(40, 96 + i * 28, l, { size: 19, fill: pal.muted }).add('</g>'));
  c.add(`<circle cx="48" cy="182" r="8" fill="${p.color}" stroke="${pal.border}"${c.anim('pop', 550)}/>`);
  c.text(66, 188, p.language, { size: 18 });
  let x = 590;
  [...p.tags].reverse().forEach((t, i) => {
    const w = charW(16) * t.length + 22;
    x -= w;
    c.add(`<g${c.anim('pop', 650 + (p.tags.length - i) * 120)}>`);
    c.rect(x, 166, w, 32, pal.ramp[0], { r: 7 });
    c.text(x + w / 2, 187, t, { size: 16, anchor: 'middle' });
    c.add('</g>');
    x -= 10;
  });
  return c;
};

const link = (l, i) => (pal) => {
  const c = new Card(296, 88, pal, l.label);
  const w = 34 + 14 + charW(24) * l.label.length, x = (296 - w) / 2;
  c.add(`<g${c.anim('flip', i * 200)}>`);
  drawIcon(c, l.icon, x, 27, 34, pal.card);
  c.text(x + 48, 52, l.label, { size: 24, bold: true });
  c.add('</g>');
  return c;
};

function footer(pal) {
  const c = new Card(1280, 130, pal, 'git push origin main: Everything up-to-date');
  c.text(40, 52, '$', { size: 20, bold: true, fill: pal.ramp[3] });
  c.text(64, 52, 'git push origin main', { size: 20 });
  const N = 60, P = 20;
  for (let i = 0; i < N; i++) {
    c.rect(40 + i * P, 80, 16, 16, pal.ramp[0]);
    c.rect(40 + i * P, 80, 16, 16, mix([pal.ramp[2], pal.ramp[3], pal.ramp[4]], i / N), { cls: c.anim('pop', i * 35) });
  }
  c.text(1236, 52, 'Everything up-to-date', { size: 20, bold: true, anchor: 'end', cls: c.anim('fade', N * 35 + 200) });
  return c;
}

// ---------- write everything ----------
const cards = {
  header, about, stack, stats, languages, streak, projects: projectsHeading,
  ...Object.fromEntries(config.projects.map((p, i) => [`project-${i + 1}`, project(p)])),
  ...Object.fromEntries(config.links.map((l, i) => [`link-${i + 1}`, link(l, i)])),
  footer,
};

const out = new URL('cards/', here);
await mkdir(out, { recursive: true });
for (const f of await readdir(out)) if (f.endsWith('.svg')) await rm(new URL(f, out));
const alt = {};
for (const [name, draw] of Object.entries(cards)) for (const mode of ['light', 'dark']) {
  const card = draw(palette(mode, config.accent));
  alt[name] = card.title;
  await writeFile(new URL(`${name}-${mode}.svg`, out), await card.render());
}

const picture = (name, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt[name])}"></picture>`;
const anchor = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const row = (...items) => `<p align="center">\n${items.join('\n')}\n</p>`;
const projectCards = config.projects.map((p, i) => anchor(p.url, picture(`project-${i + 1}`, '49%')));
const pairs = [];
for (let i = 0; i < projectCards.length; i += 2) pairs.push(row(...projectCards.slice(i, i + 2)));

await writeFile(new URL('../README.md', here), [
  '<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->',
  row(picture('header', '100%')),
  row(picture('about', '100%')),
  row(picture('stack', '100%')),
  row(picture('stats', '49%'), picture('languages', '49%')),
  row(picture('streak', '100%')),
  row(picture('projects', '100%')),
  ...pairs,
  row(...config.links.map((l, i) => anchor(l.url, picture(`link-${i + 1}`, '23%')))),
  row(picture('footer', '100%')),
].join('\n\n') + '\n');

if (process.argv.includes('--preview')) {
  const readme = await readFile(new URL('../README.md', here), 'utf8');
  const column = (mode, bg, fg) => `<section style="background:${bg};color:${fg}"><h2>${mode}</h2><article>${readme
    .replace(/<source[^>]*>/g, '').replaceAll('-light.svg', `-${mode}.svg`).replaceAll('profile/cards/', 'cards/')}</article></section>`;
  await writeFile(new URL('preview.html', here), `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Profile preview</title><style>
body{margin:0;display:flex;flex-wrap:wrap;font:16px/1.5 -apple-system,sans-serif}section{flex:1 0 846px;padding:24px;box-sizing:border-box}
article{width:846px;max-width:100%;margin:auto}h2{width:846px;max-width:100%;margin:0 auto 16px;font-size:16px}p{margin:0 0 16px}img{max-width:100%;vertical-align:middle}</style>
${column('dark', '#0d1117', '#f0f6fc')}${column('light', '#ffffff', '#1f2328')}</html>\n`);
}
console.log(`Drew ${Object.keys(cards).length} cards in light and dark${sample ? ' with SAMPLE DATA' : ''}.`);
