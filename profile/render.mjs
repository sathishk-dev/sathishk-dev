import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT, 'README.md');

const FONT_400_PATH = path.join(
  ROOT,
  'node_modules',
  '@fontsource',
  'jetbrains-mono',
  'files',
  'jetbrains-mono-latin-400-normal.woff2'
);
const FONT_700_PATH = path.join(
  ROOT,
  'node_modules',
  '@fontsource',
  'jetbrains-mono',
  'files',
  'jetbrains-mono-latin-700-normal.woff2'
);

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function escXml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function fmtDelay(seconds) {
  return `${Number(seconds.toFixed(2))}s`;
}

function fmtNum(n) {
  return Number(n ?? 0).toLocaleString('en-US');
}

function shortHash(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 7);
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapText(text, maxChars, maxLines = 2) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const next = line ? `${line} ${word}` : word;
    if (next.length <= maxChars) {
      line = next;
    } else {
      if (line) lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) {
        const rest = [line, ...words.slice(i + 1)].join(' ');
        if (rest.length > maxChars) {
          lines.push(rest.slice(0, Math.max(0, maxChars - 1)).trimEnd() + '…');
        } else {
          lines.push(rest);
        }
        return lines;
      }
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function fmtDateShort(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function fmtDateRange(start, end) {
  if (!start || !end) return 'No active days';
  if (start === end) return fmtDateShort(start);
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  if (sameYear) {
    return `${fmtDateShort(start)} – ${fmtDateShort(end)}`;
  }
  const opt = { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' };
  return `${s.toLocaleDateString('en-US', opt)} – ${e.toLocaleDateString('en-US', opt)}`;
}

// ---------------------------------------------------------------------------
// Font subsetting (JetBrains Mono embedded as base64 WOFF2)
// ---------------------------------------------------------------------------

let font400Buf = null;
let font700Buf = null;
const fontCache = new Map();

async function ensureFontsLoaded() {
  if (!font400Buf) font400Buf = await fs.readFile(FONT_400_PATH);
  if (!font700Buf) font700Buf = await fs.readFile(FONT_700_PATH);
}

async function buildFontFaceCss(chars400, chars700 = '') {
  await ensureFontsLoaded();
  const blocks = [];

  const embed = async (weight, buf, rawChars) => {
    const unique = [...new Set((' ' + rawChars).split(''))].sort().join('');
    if (!unique.trim()) return;
    const key = `${weight}:${unique}`;
    let b64 = fontCache.get(key);
    if (!b64) {
      const sub = await subsetFont(buf, unique, { targetFormat: 'woff2' });
      b64 = Buffer.from(sub).toString('base64');
      fontCache.set(key, b64);
    }
    blocks.push(
      `@font-face{font-family:'JBMono';font-style:normal;font-weight:${weight};src:url('data:font/woff2;base64,${b64}') format('woff2');}`
    );
  };

  await embed(400, font400Buf, chars400);
  if (chars700) {
    await embed(700, font700Buf, chars700);
  }
  return blocks.join('');
}

// ---------------------------------------------------------------------------
// Icon resolver (simple-icons with minimal 24x24 line-icon fallbacks)
// ---------------------------------------------------------------------------

const ICON_BY_SLUG = new Map();
for (const val of Object.values(simpleIcons)) {
  if (val && typeof val === 'object' && typeof val.slug === 'string' && typeof val.path === 'string') {
    ICON_BY_SLUG.set(val.slug, val.path);
  }
}

const FALLBACK_LINE_ICONS = {
  java: `<g fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3c1.5 1.5-1.5 3 0 4.5M13 2c1.5 1.5-1.5 3 0 4.5"/><path d="M6 10h9v5a4.5 4.5 0 0 1-9 0z"/><path d="M15 11h1.5a2.5 2.5 0 0 1 0 5H15"/><path d="M4 20h13"/></g>`,
  aws: `<g fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 14.5h11a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.2 6.8 3.5 3.5 0 0 0 6.5 14.5z"/><path d="M5 18.5c3.5 2 10.5 2 14-0.5"/><path d="M17.2 17.6l2.1.2-.5 2"/></g>`,
  linkedin: `<g fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10.5V16M8 7.5v.01M12 16v-5.5M12 12.5a2.2 2.2 0 0 1 4.4 0V16"/></g>`,
  globe: `<g fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"/></g>`,
  instagram: `<g fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r=".8" fill="CURRENT"/></g>`,
  mail: `<g fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></g>`,
  opensearch: `<g fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/><path d="M8 10.5a2.5 2.5 0 0 1 2.5-2.5"/></g>`,
  code: `<g fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/></g>`,
};

function getIconSvgInner(slug, color) {
  const pathData = ICON_BY_SLUG.get(slug);
  if (pathData) {
    return `<path d="${pathData}" fill="${color}"/>`;
  }
  const fb = FALLBACK_LINE_ICONS[slug] || FALLBACK_LINE_ICONS.code;
  return fb.replaceAll('CURRENT', color);
}

// ---------------------------------------------------------------------------
// 5x7 Pixel font
// ---------------------------------------------------------------------------

const PIXEL_FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  _: ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
};

function rasterizeWord(word) {
  const upper = word.toUpperCase();
  const rows = Array.from({ length: 7 }, () => []);
  for (let i = 0; i < upper.length; i += 1) {
    const glyph = PIXEL_FONT_5X7[upper[i]] || PIXEL_FONT_5X7[' '];
    for (let r = 0; r < 7; r += 1) {
      for (const bit of glyph[r]) rows[r].push(bit === '1');
      if (i < upper.length - 1) rows[r].push(false);
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Portrait processor (sharp -> 40x40 grid with 7 shades + bg removal)
// ---------------------------------------------------------------------------

async function buildPortraitGrid(photoPath, crop = {}) {
  const GRID = 40;
  const img = sharp(photoPath);
  const meta = await img.metadata();
  const w = meta.width;
  const h = meta.height;

  const sizePx = Math.round(Math.min(w, h) * (crop.size ?? 0.72));
  const left = Math.max(0, Math.min(w - sizePx, Math.round(w * (crop.x ?? 0.14))));
  const top = Math.max(0, Math.min(h - sizePx, Math.round(h * (crop.y ?? 0.04))));
  const bgTol = crop.bgTolerance ?? 22;

  const { data } = await sharp(photoPath)
    .extract({ left, top, width: sizePx, height: sizePx })
    .resize(GRID, GRID, { fit: 'cover' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const lum = Array.from(data);

  // Estimate background luminance from the top/upper-left/upper-right edges
  const borderSamples = [];
  for (let x = 0; x < GRID; x += 1) {
    borderSamples.push(lum[x]);
  }
  for (let y = 0; y < Math.floor(GRID * 0.65); y += 1) {
    borderSamples.push(lum[y * GRID]);
    borderSamples.push(lum[y * GRID + (GRID - 1)]);
  }
  borderSamples.sort((a, b) => a - b);
  const bgLum = borderSamples[Math.floor(borderSamples.length * 0.5)];

  // Border-seeded flood fill to isolate plain background
  const isBg = new Uint8Array(GRID * GRID);
  const queue = [];
  const trySeed = (x, y) => {
    const idx = y * GRID + x;
    if (isBg[idx]) return;
    if (Math.abs(lum[idx] - bgLum) <= bgTol) {
      isBg[idx] = 1;
      queue.push(idx);
    }
  };
  for (let x = 0; x < GRID; x += 1) trySeed(x, 0);
  for (let y = 0; y < Math.floor(GRID * 0.78); y += 1) {
    trySeed(0, y);
    trySeed(GRID - 1, y);
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const x = idx % GRID;
    const y = Math.floor(idx / GRID);
    const cur = lum[idx];
    const dirs = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ];
    for (const [nx, ny] of dirs) {
      if (nx < 0 || nx >= GRID || ny < 0 || ny >= GRID) continue;
      const nIdx = ny * GRID + nx;
      if (isBg[nIdx]) continue;
      if (Math.abs(lum[nIdx] - bgLum) <= bgTol && Math.abs(lum[nIdx] - cur) <= 14) {
        isBg[nIdx] = 1;
        queue.push(nIdx);
      }
    }
  }

  // Trim anti-aliased bright fringe pixels sitting between a bright background and dark hair/outline
  if (bgLum >= 235) {
    const trim = [];
    for (let y = 0; y < GRID; y += 1) {
      for (let x = 0; x < GRID; x += 1) {
        const idx = y * GRID + x;
        if (isBg[idx] || lum[idx] < 165) continue;
        let touchesBg = false;
        let touchesDark = false;
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          if (nx < 0 || nx >= GRID || ny < 0 || ny >= GRID) continue;
          const nIdx = ny * GRID + nx;
          if (isBg[nIdx]) touchesBg = true;
          else if (lum[nIdx] <= 90) touchesDark = true;
        }
        if (touchesBg && touchesDark) trim.push(idx);
      }
    }
    for (const idx of trim) isBg[idx] = 1;
  }

  // Percentile contrast stretch on foreground pixels
  const fg = [];
  for (let i = 0; i < lum.length; i += 1) {
    if (!isBg[i]) fg.push(lum[i]);
  }
  fg.sort((a, b) => a - b);
  const pLow = fg[Math.floor(fg.length * 0.04)] ?? 0;
  const pHigh = fg[Math.floor(fg.length * 0.96)] ?? 255;
  const span = Math.max(1, pHigh - pLow);

  // Store normalized brightness 0..1 (null for background)
  const grid = [];
  for (let y = 0; y < GRID; y += 1) {
    const row = [];
    for (let x = 0; x < GRID; x += 1) {
      const idx = y * GRID + x;
      if (isBg[idx]) {
        row.push(null);
      } else {
        const norm = Math.max(0, Math.min(1, (lum[idx] - pLow) / span));
        row.push(norm);
      }
    }
    grid.push(row);
  }
  return grid;
}

// ---------------------------------------------------------------------------
// Data loader (uses real profile/data/github.json or clearly flagged sample)
// ---------------------------------------------------------------------------

function buildSampleData(username) {
  const rand = seededRand(20261219);
  const end = new Date('2026-12-19T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364);
  // Align back to Sunday
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());

  const weeks = [];
  const cursor = new Date(start);
  let totalContributions = 0;
  let dayIdx = 0;

  // Deterministic sample pattern with a clear 18-day longest streak in autumn
  while (cursor <= end) {
    const week = { contributionDays: [] };
    for (let d = 0; d < 7; d += 1) {
      if (cursor > end) break;
      const iso = cursor.toISOString().slice(0, 10);
      let count = 0;
      const inLongest = dayIdx >= 250 && dayIdx <= 267;
      const inCurrent = cursor >= new Date('2026-12-14T00:00:00Z');
      if (inLongest) {
        count = 2 + Math.floor(rand() * 8);
      } else if (inCurrent) {
        count = 1 + Math.floor(rand() * 6);
      } else {
        const r = rand();
        if (r > 0.42) count = 1 + Math.floor(Math.pow(rand(), 1.8) * 11);
      }
      totalContributions += count;
      week.contributionDays.push({ date: iso, contributionCount: count, weekday: d });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      dayIdx += 1;
    }
    weeks.push(week);
  }

  const days = weeks.flatMap((w) => w.contributionDays);
  let longest = { count: 0, start: null, end: null };
  let rc = 0;
  let rs = null;
  for (const day of days) {
    if (day.contributionCount > 0) {
      if (rc === 0) rs = day.date;
      rc += 1;
      if (rc > longest.count) longest = { count: rc, start: rs, end: day.date };
    } else {
      rc = 0;
      rs = null;
    }
  }
  let idx = days.length - 1;
  let cc = 0;
  const ce = days[idx]?.date ?? null;
  let cs = ce;
  while (idx >= 0 && days[idx].contributionCount > 0) {
    cs = days[idx].date;
    cc += 1;
    idx -= 1;
  }

  return {
    isSample: true,
    username,
    stats: {
      commits: 412,
      pullRequests: 28,
      issues: 19,
      stars: 34,
      forks: 9,
      repos: 24,
      followers: 18,
    },
    languages: [
      { name: 'JavaScript', color: '#196127', size: 420000, percent: 42 },
      { name: 'TypeScript', color: '#26A641', size: 220000, percent: 22 },
      { name: 'Python', color: '#40C463', size: 170000, percent: 17 },
      { name: 'CSS', color: '#9BE9A8', size: 110000, percent: 11 },
      { name: 'HTML', color: '#4E6E59', size: 80000, percent: 8 },
    ],
    calendar: { totalContributions, weeks },
    streaks: {
      longest,
      current: { count: cc, start: cs, end: ce },
    },
  };
}

async function loadData(username) {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...parsed, isSample: false };
  } catch {
    return buildSampleData(username);
  }
}

// ---------------------------------------------------------------------------
// Common SVG shell & badges
// ---------------------------------------------------------------------------

function cardShell({ width, height, title, palette, fontCss, styleCss, body }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escXml(title)}">
  <title>${escXml(title)}</title>
  <style>
    ${fontCss}
    text { font-family: 'JBMono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    ${styleCss}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation: none !important; transition: none !important; }
    }
  </style>
  <rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="14" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>
  ${body}
</svg>
`;
}

function sampleBadge(x, y, palette) {
  return `<g transform="translate(${x}, ${y})">
    <rect x="0" y="0" width="90" height="22" rx="6" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
    <rect x="8" y="8" width="6" height="6" rx="1.5" fill="${palette.squares[3]}"/>
    <text x="19" y="15" font-size="10.5" fill="${palette.secondary}">Sample data</text>
  </g>`;
}

// ---------------------------------------------------------------------------
// Card 1: Header (1280 x 420)
// ---------------------------------------------------------------------------

async function renderHeader(config, palette, mode, portraitGrid) {
  const W = 1280;
  const H = 420;
  const eyebrow = `~/${config.username}`;
  const role = config.role;
  const location = config.location;

  const chars400 = eyebrow + role + location;
  const chars700 = eyebrow;
  const fontCss = await buildFontFaceCss(chars400, chars700);

  // Portrait 40x40 on left
  const pSize = 40;
  const pPitch = 8.5;
  const pSq = 7.1;
  const pX0 = 42;
  const pY0 = (H - pSize * pPitch) / 2;

  const pRects = [];
  for (let y = 0; y < pSize; y += 1) {
    for (let x = 0; x < pSize; x += 1) {
      const val = portraitGrid[y][x];
      let shadeIdx = 0;
      if (val !== null) {
        if (mode === 'light') {
          // Light mode: dark hair/features map to deep red (6), bright skin maps to soft tint (1)
          shadeIdx = 6 - Math.min(5, Math.floor(val * 6));
        } else {
          // Dark mode: dark hair/features map to deep maroon (1), bright skin maps to bright coral (6)
          shadeIdx = 1 + Math.min(5, Math.floor(val * 6));
        }
      }
      const fill = palette.portrait[shadeIdx];
      const cx = (pX0 + x * pPitch).toFixed(1);
      const cy = (pY0 + y * pPitch).toFixed(1);
      const delay = (x * 0.018 + y * 0.012).toFixed(2);
      if (val === null) {
        pRects.push(`<rect x="${cx}" y="${cy}" width="${pSq}" height="${pSq}" rx="1.6" fill="${fill}" opacity="0.62"/>`);
      } else {
        pRects.push(
          `<rect class="px" x="${cx}" y="${cy}" width="${pSq}" height="${pSq}" rx="1.6" fill="${fill}" style="animation-delay:${delay}s"/>`
        );
      }
    }
  }

  // Right side: 5x7 pixel font name in a field of random contribution squares
  const nameWords = config.name.trim().split(/\s+/).filter(Boolean);
  const line1 = rasterizeWord(nameWords[0] || '');
  const line2 = nameWords.length > 1 ? rasterizeWord(nameWords.slice(1).join(' ')) : null;

  const cols = 58;
  const rows = line2 ? 18 : 11;
  const gX0 = 428;
  const gY0 = 86;
  const gPitch = 13.6;
  const gSq = 11;

  const isLetter = Array.from({ length: rows }, () => Array(cols).fill(false));
  const placeLine = (bitmap, rowOffset, colOffset) => {
    for (let r = 0; r < bitmap.length; r += 1) {
      for (let c = 0; c < bitmap[r].length; c += 1) {
        if (bitmap[r][c] && rowOffset + r < rows && colOffset + c < cols) {
          isLetter[rowOffset + r][colOffset + c] = true;
        }
      }
    }
  };
  const col1 = Math.max(1, Math.floor((cols - line1[0].length) / 2));
  placeLine(line1, 1, col1);
  if (line2) {
    const col2 = Math.max(1, Math.floor((cols - line2[0].length) / 2));
    placeLine(line2, 10, col2);
  }

  const rand = seededRand(1337);
  const bgCellRects = [];
  const letterRects = [];
  const letterFinal = palette.squares[4];
  const letterMid = palette.squares[3];
  const sheenColor = mode === 'light' ? '#57EC74' : '#C2FFD0';

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const rx = (gX0 + c * gPitch).toFixed(1);
      const ry = (gY0 + r * gPitch).toFixed(1);
      const rndLvl = rand() < 0.42 ? 0 : 1 + Math.floor(rand() * 3);
      const rndColor = palette.squares[rndLvl];
      const delay = (c * 0.025).toFixed(2);
      if (isLetter[r][c]) {
        const finalCol = r % 2 === 0 ? letterFinal : letterMid;
        // Overlay random-graph base + animated letter square
        bgCellRects.push(
          `<rect class="bgc" x="${rx}" y="${ry}" width="${gSq}" height="${gSq}" rx="2.2" fill="${rndColor}" style="animation-delay:${delay}s"/>`
        );
        letterRects.push(
          `<rect class="ltr" x="${rx}" y="${ry}" width="${gSq}" height="${gSq}" rx="2.2" fill="${finalCol}" style="animation-delay:${delay}s"/>`
        );
      } else {
        bgCellRects.push(
          `<rect class="bgc" x="${rx}" y="${ry}" width="${gSq}" height="${gSq}" rx="2.2" fill="${rndColor}" style="animation-delay:${delay}s"/>`
        );
      }
    }
  }

  // Soft light sweep mask across the name grid
  const gridW = cols * gPitch;
  const gridH = rows * gPitch;

  const pinIcon = `<g transform="translate(${gX0}, 357)" fill="none" stroke="${palette.squares[3]}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 13s4.5-4.1 4.5-7.2a4.5 4.5 0 1 0-9 0C2.5 8.9 7 13 7 13z"/><circle cx="7" cy="5.8" r="1.5"/></g>`;

  const styleCss = `
    .px { transform-box: fill-box; transform-origin: center; animation: pPop 12s ease-in-out infinite; }
    @keyframes pPop {
      0%, 56% { opacity: 1; transform: scale(1); }
      62%, 66% { opacity: 0.1; transform: scale(0.55); }
      74%, 100% { opacity: 1; transform: scale(1); }
    }
    .bgc { opacity: 0.24; animation: bgReveal 12s ease-in-out infinite; }
    @keyframes bgReveal {
      0%, 50% { opacity: 0.22; }
      58%, 64% { opacity: 0.92; }
      74%, 100% { opacity: 0.22; }
    }
    .ltr { opacity: 1; transform-box: fill-box; transform-origin: center; animation: ltrWave 12s ease-in-out infinite; }
    @keyframes ltrWave {
      0%, 16% { opacity: 1; transform: scale(1); }
      22% { opacity: 1; transform: scale(1.1); filter: brightness(1.18); }
      28%, 50% { opacity: 1; transform: scale(1); filter: none; }
      58%, 63% { opacity: 0; transform: scale(0.35); }
      71% { opacity: 1; transform: scale(1.1); }
      76%, 100% { opacity: 1; transform: scale(1); }
    }
    .sweep { opacity: 0; animation: sheenMove 12s ease-in-out infinite; }
    @keyframes sheenMove {
      0%, 14% { transform: translateX(-220px); opacity: 0; }
      18% { opacity: 0.36; }
      32% { transform: translateX(${(gridW + 180).toFixed(0)}px); opacity: 0; }
      100% { transform: translateX(${(gridW + 180).toFixed(0)}px); opacity: 0; }
    }
  `;

  const body = `
    <defs>
      <clipPath id="nameClip">
        <rect x="${gX0}" y="${gY0}" width="${gridW.toFixed(0)}" height="${gridH.toFixed(0)}"/>
      </clipPath>
      <linearGradient id="sheenGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="${sheenColor}" stop-opacity="0"/>
        <stop offset="50%" stop-color="${sheenColor}" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="${sheenColor}" stop-opacity="0"/>
      </linearGradient>
    </defs>

    <!-- Portrait frame -->
    <rect x="${pX0 - 12}" y="${pY0 - 12}" width="${pSize * pPitch + 24}" height="${pSize * pPitch + 24}" rx="10" fill="${palette.card}" stroke="${palette.border}" stroke-width="1"/>
    <g>${pRects.join('')}</g>

    <!-- Subtle vertical divider -->
    <line x1="406" y1="40" x2="406" y2="${H - 40}" stroke="${palette.border}" stroke-width="1" stroke-dasharray="4 4"/>

    <!-- Eyebrow -->
    <g transform="translate(${gX0}, 52)">
      <rect x="0" y="0" width="8" height="8" rx="2" fill="${palette.squares[3]}"/>
      <rect x="11" y="0" width="8" height="8" rx="2" fill="${palette.squares[2]}"/>
      <rect x="22" y="0" width="8" height="8" rx="2" fill="${palette.squares[1]}"/>
      <text x="40" y="8" font-size="13" font-weight="700" fill="${palette.secondary}">${escXml(eyebrow)}</text>
    </g>

    <!-- Pixel name grid -->
    <g>${bgCellRects.join('')}</g>
    <g>${letterRects.join('')}</g>
    <g clip-path="url(#nameClip)" pointer-events="none">
      <g transform="translate(${gX0}, ${gY0})">
        <g transform="skewX(-18)">
          <rect class="sweep" x="0" y="-20" width="110" height="${(gridH + 40).toFixed(0)}" fill="url(#sheenGrad)" opacity="0"/>
        </g>
      </g>
    </g>

    <!-- Role & Location -->
    <text x="${gX0}" y="346" font-size="17" fill="${palette.text}">${escXml(role)}</text>
    ${pinIcon}
    <text x="${gX0 + 21}" y="370" font-size="14" fill="${palette.secondary}">${escXml(location)}</text>
  `;

  return cardShell({
    width: W,
    height: H,
    title: `${config.name} — ${config.role}`,
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 2: About — git log --graph panel (1280 x 268)
// ---------------------------------------------------------------------------

async function renderAbout(config, palette) {
  const W = 1280;
  const rows = config.about;
  const rowH = 44;
  const startY = 82;
  const H = Math.max(250, startY + rows.length * rowH + 26);

  const heading = '$ git log --graph --oneline --decorate';
  const refBadge = '(HEAD -> main)';
  const prepared = rows.map((r) => ({
    ...r,
    hash: shortHash(`${r.message}|${r.date}`),
  }));

  const chars400 =
    heading +
    refBadge +
    prepared.map((r) => `${r.hash}${r.message}${r.date}`).join('');
  const chars700 = heading + prepared.map((r) => r.hash).join('');
  const fontCss = await buildFontFaceCss(chars400, chars700);

  const graphX = 48;
  const lineTop = startY + 12;
  const lineBot = startY + (rows.length - 1) * rowH + 12;
  const lineLen = Math.max(1, lineBot - lineTop);

  const items = prepared.map((r, i) => {
    const cy = startY + i * rowH + 12;
    const delay = (i * 0.28).toFixed(2);
    const nodeColor = i === 0 ? palette.squares[3] : palette.squares[2];
    const msgX = r.head ? 286 : 152;
    const refPill = r.head
      ? `<g transform="translate(152, ${cy - 11})">
          <rect x="0" y="0" width="122" height="22" rx="5" fill="${palette.squares[0]}" stroke="${palette.squares[3]}" stroke-width="1"/>
          <text x="61" y="15" text-anchor="middle" font-size="11.5" font-weight="700" fill="${palette.squares[4]}">${escXml(refBadge)}</text>
        </g>`
      : '';
    return `<g class="commit" style="animation-delay:${delay}s">
      <rect x="${graphX - 6}" y="${cy - 6}" width="12" height="12" rx="3" fill="${nodeColor}" stroke="${palette.card}" stroke-width="2"/>
      <text x="74" y="${cy + 5}" font-size="14.5" font-weight="700" fill="${palette.squares[3]}">${escXml(r.hash)}</text>
      ${refPill}
      <text x="${msgX}" y="${cy + 5}" font-size="14.5" fill="${palette.text}">${escXml(r.message)}</text>
      <text x="${W - 36}" y="${cy + 5}" text-anchor="end" font-size="13" fill="${palette.secondary}">${escXml(r.date)}</text>
    </g>`;
  });

  const styleCss = `
    .branch {
      stroke-dasharray: ${lineLen};
      stroke-dashoffset: 0;
      animation: drawBranch 12s ease-in-out infinite;
    }
    @keyframes drawBranch {
      0%, 56% { stroke-dashoffset: 0; opacity: 1; }
      62%, 65% { stroke-dashoffset: ${lineLen}; opacity: 0.25; }
      80%, 100% { stroke-dashoffset: 0; opacity: 1; }
    }
    .commit { animation: rowIn 12s ease-in-out infinite; }
    @keyframes rowIn {
      0%, 56% { opacity: 1; transform: translateX(0); }
      62%, 65% { opacity: 0; transform: translateX(-10px); }
      72%, 100% { opacity: 1; transform: translateX(0); }
    }
  `;

  const body = `
    <!-- Header bar -->
    <rect x="24" y="20" width="8" height="8" rx="2" fill="${palette.squares[3]}"/>
    <rect x="35" y="20" width="8" height="8" rx="2" fill="${palette.squares[2]}"/>
    <rect x="46" y="20" width="8" height="8" rx="2" fill="${palette.squares[1]}"/>
    <text x="68" y="29" font-size="14" font-weight="700" fill="${palette.text}">${escXml(heading)}</text>
    <line x1="24" y1="50" x2="${W - 24}" y2="50" stroke="${palette.border}" stroke-width="1"/>

    <!-- Branch line -->
    <line class="branch" x1="${graphX}" y1="${lineTop}" x2="${graphX}" y2="${lineBot}" stroke="${palette.squares[2]}" stroke-width="2.5" stroke-linecap="round"/>

    <!-- Commits -->
    ${items.join('\n    ')}
  `;

  return cardShell({
    width: W,
    height: H,
    title: 'About — git log graph',
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 3: Stack — 8 square tiles per row, flipping in (1280 x 332)
// ---------------------------------------------------------------------------

async function renderStack(config, palette) {
  const W = 1280;
  const cols = 8;
  const tools = config.stack.slice(0, 16);
  const rows = Math.ceil(tools.length / cols);
  const tileW = 140;
  const tileH = 104;
  const gapX = 16;
  const gapY = 16;
  const gridW = cols * tileW + (cols - 1) * gapX;
  const startX = (W - gridW) / 2;
  const startY = 74;
  const H = startY + rows * tileH + (rows - 1) * gapY + 28;

  const heading = 'Tech Stack';
  const sub = `${tools.length} tools`;
  const chars400 = heading + sub + tools.map((t) => t.name).join('');
  const chars700 = heading;
  const fontCss = await buildFontFaceCss(chars400, chars700);

  const tiles = tools.map((t, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = startX + c * (tileW + gapX);
    const y = startY + r * (tileH + gapY);
    const delay = (idx * 0.08).toFixed(2);
    const iconColor = palette.squares[4];
    const iconInner = getIconSvgInner(t.icon, iconColor);
    return `<g transform="translate(${x}, ${y})"><g class="tile" style="animation-delay:${delay}s">
      <rect x="0" y="0" width="${tileW}" height="${tileH}" rx="10" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      <rect x="0" y="0" width="${tileW}" height="4" rx="2" fill="${palette.squares[2 + (idx % 3)]}" opacity="0.65"/>
      <g transform="translate(${(tileW - 34) / 2}, 22) scale(${(34 / 24).toFixed(3)})">
        ${iconInner}
      </g>
      <text x="${tileW / 2}" y="82" text-anchor="middle" font-size="12.5" fill="${palette.text}">${escXml(t.name)}</text>
    </g></g>`;
  });

  const styleCss = `
    .tile {
      transform-box: fill-box;
      transform-origin: center;
      animation: flipIn 12s ease-in-out infinite;
    }
    @keyframes flipIn {
      0%, 56% { opacity: 1; transform: scaleX(1); }
      62%, 66% { opacity: 0; transform: scaleX(0); }
      72% { opacity: 1; transform: scaleX(1.06); }
      76%, 100% { opacity: 1; transform: scaleX(1); }
    }
  `;

  const body = `
    <rect x="24" y="24" width="10" height="10" rx="2.5" fill="${palette.squares[3]}"/>
    <text x="44" y="34" font-size="16" font-weight="700" fill="${palette.text}">${escXml(heading)}</text>
    <text x="${W - 24}" y="34" text-anchor="end" font-size="13" fill="${palette.secondary}">${escXml(sub)}</text>
    <line x1="24" y1="52" x2="${W - 24}" y2="52" stroke="${palette.border}" stroke-width="1"/>
    ${tiles.join('\n    ')}
  `;

  return cardShell({
    width: W,
    height: H,
    title: 'Tech Stack',
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 4: Stats — towers of stacked blocks (630 x 330, log scale)
// ---------------------------------------------------------------------------

async function renderStats(data, palette) {
  const W = 630;
  const H = 330;
  const heading = 'GitHub Stats';
  const metrics = [
    { label: 'Commits', value: data.stats.commits },
    { label: 'PRs', value: data.stats.pullRequests },
    { label: 'Issues', value: data.stats.issues },
    { label: 'Stars', value: data.stats.stars },
    { label: 'Repos', value: data.stats.repos },
  ];
  const foot = `Followers: ${fmtNum(data.stats.followers)} · log scale`;
  const badgeText = data.isSample ? 'Sample data' : '';

  const chars400 =
    heading + foot + badgeText + metrics.map((m) => m.label + fmtNum(m.value)).join('');
  const chars700 = heading + metrics.map((m) => fmtNum(m.value)).join('');
  const fontCss = await buildFontFaceCss(chars400, chars700);

  const maxBlocks = 10;
  const maxVal = Math.max(10, ...metrics.map((m) => m.value));
  const logMax = Math.log10(maxVal + 1);

  const colW = 106;
  const gapX = 12;
  const totalW = metrics.length * colW + (metrics.length - 1) * gapX;
  const startX = (W - totalW) / 2;
  const baseY = 258;
  const bW = 54;
  const bH = 12;
  const bGap = 4;

  const towers = [];
  metrics.forEach((m, colIdx) => {
    const cx = startX + colIdx * (colW + gapX) + colW / 2;
    const count =
      m.value === 0 ? 0 : Math.max(1, Math.min(maxBlocks, Math.round((Math.log10(m.value + 1) / logMax) * maxBlocks)));

    // Empty ghost track
    for (let i = 0; i < maxBlocks; i += 1) {
      const y = baseY - (i + 1) * (bH + bGap);
      towers.push(`<rect x="${cx - bW / 2}" y="${y}" width="${bW}" height="${bH}" rx="3" fill="${palette.squares[0]}" opacity="0.55"/>`);
    }

    // Filled stacked blocks dropping in
    for (let i = 0; i < count; i += 1) {
      const y = baseY - (i + 1) * (bH + bGap);
      const shadeIdx = Math.min(4, 1 + Math.floor((i / Math.max(1, maxBlocks - 1)) * 4));
      const delay = (colIdx * 0.14 + i * 0.06).toFixed(2);
      towers.push(
        `<rect class="blk" x="${cx - bW / 2}" y="${y}" width="${bW}" height="${bH}" rx="3" fill="${palette.squares[shadeIdx]}" style="animation-delay:${delay}s"/>`
      );
    }

    const numY = baseY - count * (bH + bGap) - 10;
    const numDelay = (colIdx * 0.14 + count * 0.06).toFixed(2);
    towers.push(
      `<text class="num" x="${cx}" y="${numY}" text-anchor="middle" font-size="14" font-weight="700" fill="${palette.text}" style="animation-delay:${numDelay}s">${escXml(fmtNum(m.value))}</text>`
    );
    towers.push(
      `<text x="${cx}" y="${baseY + 20}" text-anchor="middle" font-size="12" fill="${palette.secondary}">${escXml(m.label)}</text>`
    );
  });

  const styleCss = `
    .blk { animation: dropIn 12s cubic-bezier(.22,.9,.32,1) infinite; }
    @keyframes dropIn {
      0%, 56% { opacity: 1; transform: translateY(0); }
      62%, 65% { opacity: 0; transform: translateY(-28px); }
      72% { opacity: 1; transform: translateY(2px); }
      76%, 100% { opacity: 1; transform: translateY(0); }
    }
    .num { animation: numPop 12s ease-in-out infinite; }
    @keyframes numPop {
      0%, 56% { opacity: 1; transform: translateY(0); }
      62%, 65% { opacity: 0; transform: translateY(-8px); }
      75%, 100% { opacity: 1; transform: translateY(0); }
    }
  `;

  const body = `
    <rect x="24" y="24" width="10" height="10" rx="2.5" fill="${palette.squares[3]}"/>
    <text x="44" y="34" font-size="16" font-weight="700" fill="${palette.text}">${escXml(heading)}</text>
    ${data.isSample ? sampleBadge(W - 114, 18, palette) : ''}
    <line x1="24" y1="52" x2="${W - 24}" y2="52" stroke="${palette.border}" stroke-width="1"/>
    ${towers.join('\n    ')}
    <line x1="24" y1="${H - 36}" x2="${W - 24}" y2="${H - 36}" stroke="${palette.border}" stroke-width="1"/>
    <text x="24" y="${H - 16}" font-size="11.5" fill="${palette.secondary}">${escXml(foot)}</text>
  `;

  return cardShell({
    width: W,
    height: H,
    title: 'GitHub Stats',
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 5: Languages — 10x10 grid (1 square = 1%) + legend (630 x 330)
// ---------------------------------------------------------------------------

function allocate100Squares(languages) {
  const top = languages.slice(0, 5);
  const restPct = languages.slice(5).reduce((s, l) => s + l.percent, 0);
  const entries = [...top.map((l) => ({ name: l.name, rawPct: l.percent }))];
  if (restPct > 0.5) entries.push({ name: 'Other', rawPct: restPct });

  const sumRaw = entries.reduce((s, e) => s + e.rawPct, 0) || 1;
  const exact = entries.map((e) => ({
    name: e.name,
    val: (e.rawPct / sumRaw) * 100,
  }));
  const floored = exact.map((e) => ({
    name: e.name,
    count: Math.floor(e.val),
    frac: e.val - Math.floor(e.val),
  }));
  let remainder = 100 - floored.reduce((s, e) => s + e.count, 0);
  const byFrac = [...floored].sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainder; i += 1) {
    byFrac[i % byFrac.length].count += 1;
  }
  return floored.filter((e) => e.count > 0);
}

async function renderLanguages(data, palette) {
  const W = 630;
  const H = 330;
  const heading = 'Top Languages';
  const note = '1 square = 1%';
  const badgeText = data.isSample ? 'Sample data' : '';

  const allocated = allocate100Squares(data.languages);
  const swatchColors = [
    palette.squares[4],
    palette.squares[3],
    palette.squares[2],
    palette.squares[1],
    palette.secondary,
    palette.border,
  ];
  const assigned = allocated.map((item, idx) => ({
    ...item,
    color: swatchColors[idx % swatchColors.length],
  }));

  const chars400 = heading + note + badgeText + assigned.map((a) => `${a.name}${a.count}%`).join('');
  const chars700 = heading + assigned.map((a) => `${a.count}%`).join('');
  const fontCss = await buildFontFaceCss(chars400, chars700);

  // Build 100 cell colors
  const cellColors = [];
  for (const a of assigned) {
    for (let k = 0; k < a.count; k += 1) cellColors.push(a.color);
  }
  while (cellColors.length < 100) cellColors.push(palette.squares[0]);

  const gX = 32;
  const gY = 74;
  const pitch = 22.5;
  const sq = 18;
  const cells = [];
  for (let i = 0; i < 100; i += 1) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const delay = (i * 0.015).toFixed(2);
    cells.push(
      `<rect class="sq" x="${(gX + c * pitch).toFixed(1)}" y="${(gY + r * pitch).toFixed(1)}" width="${sq}" height="${sq}" rx="4" fill="${cellColors[i]}" style="animation-delay:${delay}s"/>`
    );
  }

  // Legend on right
  const lX = 286;
  const lY = 88;
  const rowH = 38;
  const legend = assigned.map((a, idx) => {
    const y = lY + idx * rowH;
    const delay = (idx * 0.14).toFixed(2);
    return `<g class="leg" transform="translate(${lX}, ${y})" style="animation-delay:${delay}s">
      <rect x="0" y="2" width="14" height="14" rx="3.5" fill="${a.color}"/>
      <text x="24" y="14" font-size="14" fill="${palette.text}">${escXml(a.name)}</text>
      <text x="${W - lX - 32}" y="14" text-anchor="end" font-size="14" font-weight="700" fill="${palette.text}">${a.count}%</text>
      <line x1="0" y1="26" x2="${W - lX - 32}" y2="26" stroke="${palette.border}" stroke-width="1" opacity="0.6"/>
    </g>`;
  });

  const styleCss = `
    .sq { transform-box: fill-box; transform-origin: center; animation: cellPop 12s ease-in-out infinite; }
    @keyframes cellPop {
      0%, 56% { opacity: 1; transform: scale(1); }
      62%, 65% { opacity: 0.1; transform: scale(0.35); }
      71% { opacity: 1; transform: scale(1.08); }
      75%, 100% { opacity: 1; transform: scale(1); }
    }
    .leg { animation: legFade 12s ease-in-out infinite; }
    @keyframes legFade {
      0%, 56% { opacity: 1; }
      62%, 65% { opacity: 0.15; }
      74%, 100% { opacity: 1; }
    }
  `;

  const body = `
    <rect x="24" y="24" width="10" height="10" rx="2.5" fill="${palette.squares[3]}"/>
    <text x="44" y="34" font-size="16" font-weight="700" fill="${palette.text}">${escXml(heading)}</text>
    ${data.isSample ? sampleBadge(W - 114, 18, palette) : ''}
    <line x1="24" y1="52" x2="${W - 24}" y2="52" stroke="${palette.border}" stroke-width="1"/>
    ${cells.join('\n    ')}
    ${legend.join('\n    ')}
    <text x="32" y="${H - 16}" font-size="11.5" fill="${palette.secondary}">${escXml(note)}</text>
  `;

  return cardShell({
    width: W,
    height: H,
    title: 'Top Languages',
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 6: Streak — full year graph + longest streak highlight (1280 x 284)
// ---------------------------------------------------------------------------

async function renderStreak(data, palette) {
  const W = 1280;
  const H = 284;
  const heading = 'Contribution Streak';
  const badgeText = data.isSample ? 'Sample data' : '';
  const fmtDays = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
  const totalStr = fmtNum(data.calendar.totalContributions);
  const curStr = fmtDays(data.streaks.current.count);
  const curRange = fmtDateRange(data.streaks.current.start, data.streaks.current.end);
  const longStr = fmtDays(data.streaks.longest.count);
  const longRange = fmtDateRange(data.streaks.longest.start, data.streaks.longest.end);

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const chars400 =
    heading +
    badgeText +
    months.join('') +
    'LessMoreTotal contributionsCurrent streakLongest streakpast 1 year' +
    totalStr +
    curStr +
    curRange +
    longStr +
    longRange;
  const chars700 = heading + totalStr + curStr + longStr;
  const fontCss = await buildFontFaceCss(chars400, chars700);

  const weeks = data.calendar.weeks.slice(-53);
  const gX = 32;
  const gY = 96;
  const pitch = 15.6;
  const sq = 12;

  const flatCounts = weeks
    .flatMap((w) => w.contributionDays.map((d) => d.contributionCount))
    .filter((c) => c > 0)
    .sort((a, b) => a - b);

  // Quartile-based bucketing matches GitHub's own green density so normal 1-3 commit days still glow brightly
  const qVal = (p) => {
    if (flatCounts.length === 0) return 1;
    const pos = Math.min(flatCounts.length - 1, Math.floor(p * flatCounts.length));
    return flatCounts[pos];
  };
  const t1 = Math.max(1, qVal(0.25));
  const t2 = Math.max(t1 + 1, qVal(0.5));
  const t3 = Math.max(t2 + 1, qVal(0.78));

  const levelFor = (c) => {
    if (c <= 0) return 0;
    if (c <= t1) return 1;
    if (c <= t2) return 2;
    if (c <= t3) return 3;
    return 4;
  };

  const lStart = data.streaks.longest.start;
  const lEnd = data.streaks.longest.end;

  // Month labels
  const monthLabels = [];
  let lastMonth = -1;
  weeks.forEach((w, wi) => {
    const first = w.contributionDays[0];
    if (!first) return;
    const m = new Date(`${first.date}T00:00:00Z`).getUTCMonth();
    if (m !== lastMonth && wi < weeks.length - 1) {
      monthLabels.push(
        `<text x="${(gX + wi * pitch).toFixed(1)}" y="${gY - 12}" font-size="11" fill="${palette.secondary}">${months[m]}</text>`
      );
      lastMonth = m;
    }
  });

  // Collect longest streak day order for one-day-at-a-time pulse
  const streakOrder = new Map();
  let sIdx = 0;
  weeks.forEach((w) => {
    w.contributionDays.forEach((d) => {
      if (lStart && lEnd && d.date >= lStart && d.date <= lEnd) {
        streakOrder.set(d.date, sIdx++);
      }
    });
  });

  const cells = [];
  const streakHalo = palette.squares[4];
  weeks.forEach((w, wi) => {
    w.contributionDays.forEach((d) => {
      const di = d.weekday;
      const cx = (gX + wi * pitch).toFixed(1);
      const cy = (gY + di * pitch).toFixed(1);
      const lvl = levelFor(d.contributionCount);
      const fill = palette.squares[lvl];
      const inLongest = streakOrder.has(d.date);
      if (inLongest) {
        const order = streakOrder.get(d.date);
        const delay = (order * 0.08).toFixed(2);
        cells.push(
          `<rect class="stk" x="${cx}" y="${cy}" width="${sq}" height="${sq}" rx="2.5" fill="${fill}" stroke="${streakHalo}" stroke-width="1.6" style="animation-delay:${delay}s"/>`
        );
      } else {
        const delay = (wi * 0.015).toFixed(2);
        cells.push(
          `<rect class="day" x="${cx}" y="${cy}" width="${sq}" height="${sq}" rx="2.5" fill="${fill}" style="animation-delay:${delay}s"/>`
        );
      }
    });
  });

  // Legend below graph
  const legY = gY + 7 * pitch + 20;
  const legendSquares = palette.squares
    .map(
      (col, i) => `<rect x="${38 + i * 16}" y="${legY - 9}" width="11" height="11" rx="2.5" fill="${col}"/>`
    )
    .join('');

  // Right stats column
  const panelX = 898;
  const panelW = W - panelX - 28;
  const statBlock = (y, label, value, sub, highlight) => `
    <g transform="translate(${panelX}, ${y})">
      <rect x="0" y="0" width="${panelW}" height="64" rx="9" fill="${palette.squares[0]}" stroke="${highlight ? palette.squares[3] : palette.border}" stroke-width="${highlight ? 1.5 : 1}"/>
      <text x="16" y="24" font-size="11.5" fill="${palette.secondary}">${escXml(label)}</text>
      <text x="${panelW - 16}" y="26" text-anchor="end" font-size="18" font-weight="700" fill="${highlight ? palette.squares[4] : palette.text}">${escXml(value)}</text>
      <text x="16" y="48" font-size="11.5" fill="${palette.secondary}">${escXml(sub)}</text>
    </g>
  `;

  const styleCss = `
    .day { animation: dayIn 13s ease-in-out infinite; }
    @keyframes dayIn {
      0%, 54% { opacity: 1; }
      60%, 63% { opacity: 0.14; }
      72%, 100% { opacity: 1; }
    }
    .stk {
      transform-box: fill-box;
      transform-origin: center;
      animation: streakGlow 13s ease-in-out infinite;
    }
    @keyframes streakGlow {
      0%, 14% { opacity: 1; transform: scale(1); }
      20% { opacity: 1; transform: scale(1.26); }
      28%, 54% { opacity: 1; transform: scale(1); }
      60%, 63% { opacity: 0.14; transform: scale(0.75); }
      76% { opacity: 1; transform: scale(1.2); }
      82%, 100% { opacity: 1; transform: scale(1); }
    }
  `;

  const body = `
    <rect x="24" y="24" width="10" height="10" rx="2.5" fill="${palette.squares[3]}"/>
    <text x="44" y="34" font-size="16" font-weight="700" fill="${palette.text}">${escXml(heading)}</text>
    ${data.isSample ? sampleBadge(W - 114, 18, palette) : ''}
    <line x1="24" y1="52" x2="${W - 24}" y2="52" stroke="${palette.border}" stroke-width="1"/>

    <!-- Full year graph -->
    ${monthLabels.join('\n    ')}
    ${cells.join('\n    ')}

    <!-- Legend -->
    <g transform="translate(${gX}, 0)">
      <text x="0" y="${legY}" font-size="11" fill="${palette.secondary}">Less</text>
      ${legendSquares}
      <text x="124" y="${legY}" font-size="11" fill="${palette.secondary}">More</text>
      <rect x="200" y="${legY - 9}" width="11" height="11" rx="2.5" fill="${palette.squares[3]}" stroke="${streakHalo}" stroke-width="1.5"/>
      <text x="218" y="${legY}" font-size="11" fill="${palette.secondary}">Longest streak</text>
    </g>

    <!-- Divider -->
    <line x1="874" y1="68" x2="874" y2="${H - 22}" stroke="${palette.border}" stroke-width="1" stroke-dasharray="4 4"/>

    <!-- Side stats -->
    ${statBlock(66, 'Total contributions', totalStr, 'past 1 year', false)}
    ${statBlock(138, 'Current streak', curStr, curRange, false)}
    ${statBlock(210, 'Longest streak', longStr, longRange, true)}
  `;

  return cardShell({
    width: W,
    height: H,
    title: 'Contribution Streak',
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 7a: Projects Heading (1280 x 68)
// ---------------------------------------------------------------------------

function resolveProjects(config, data) {
  const fallbackByName = new Map(config.projects.map((p) => [p.name.toLowerCase(), p]));
  if (data.isSample) {
    return { projects: config.projects.slice(0, 4), isLivePinned: false };
  }

  const repoByName = new Map((data.repos || []).map((r) => [r.name.toLowerCase(), r]));
  const hydrate = (repo, fallback) => ({
    name: repo.name || fallback?.name || '',
    url: repo.url || fallback?.url || `https://github.com/${config.username}/${repo.name}`,
    description: repo.description || fallback?.description || 'Open-source repository on GitHub.',
    language: repo.primaryLanguage?.name || fallback?.language || 'Code',
    languageColor: repo.primaryLanguage?.color || fallback?.languageColor || '#26A641',
    tags:
      repo.topics && repo.topics.length > 0
        ? repo.topics.slice(0, 3)
        : fallback?.tags || [],
    stars: typeof repo.stars === 'number' ? repo.stars : undefined,
    forks: typeof repo.forks === 'number' ? repo.forks : undefined,
  });

  if (Array.isArray(data.pinnedRepos) && data.pinnedRepos.length > 0) {
    const pinned = data.pinnedRepos
      .slice(0, 4)
      .map((r) => hydrate(r, fallbackByName.get(r.name.toLowerCase())));
    return { projects: pinned, isLivePinned: true };
  }

  const hydrated = config.projects.slice(0, 4).map((p) => {
    const live = repoByName.get(p.name.toLowerCase());
    return live ? hydrate(live, p) : p;
  });
  return { projects: hydrated, isLivePinned: false };
}

async function renderProjectsHeader(projects, isLivePinned, palette) {
  const W = 1280;
  const H = 68;
  const heading = 'Featured Projects';
  const sub = isLivePinned
    ? `${projects.length} pinned repositories · live`
    : `${projects.length} selected repositories`;
  const chars400 = heading + sub;
  const chars700 = heading;
  const fontCss = await buildFontFaceCss(chars400, chars700);

  const squares = Array.from({ length: 8 }, (_, i) => {
    const shade = palette.squares[1 + (i % 4)];
    const delay = (i * 0.08).toFixed(2);
    return `<rect class="msq" x="${W - 154 + i * 16}" y="28" width="11" height="11" rx="2.5" fill="${shade}" style="animation-delay:${delay}s"/>`;
  }).join('');

  const styleCss = `
    .msq { transform-box: fill-box; transform-origin: center; animation: mPop 11s ease-in-out infinite; }
    @keyframes mPop {
      0%, 58% { opacity: 1; transform: scale(1); }
      65%, 69% { opacity: 0.2; transform: scale(0.45); }
      76%, 100% { opacity: 1; transform: scale(1); }
    }
  `;

  const body = `
    <rect x="24" y="29" width="10" height="10" rx="2.5" fill="${palette.squares[3]}"/>
    <text x="44" y="39" font-size="16" font-weight="700" fill="${palette.text}">${escXml(heading)}</text>
    <text x="234" y="39" font-size="13" fill="${palette.secondary}">${escXml(sub)}</text>
    ${squares}
  `;

  return cardShell({
    width: W,
    height: H,
    title: heading,
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 7b: Project Card (630 x 176)
// ---------------------------------------------------------------------------

async function renderProject(project, idx, palette) {
  const W = 630;
  const H = 176;
  const descLines = wrapText(project.description, 56, 2);
  const tags = (project.tags || []).slice(0, 3);
  const hasStats = typeof project.stars === 'number';
  const starsStr = hasStats ? fmtNum(project.stars) : '';
  const forksStr = hasStats ? fmtNum(project.forks ?? 0) : '';

  const chars400 =
    project.name + descLines.join('') + project.language + tags.join('') + starsStr + forksStr;
  const chars700 = project.name;
  const fontCss = await buildFontFaceCss(chars400, chars700);

  // Tag pills positioned right-to-left near bottom right
  let tx = W - 26;
  const tagEls = [...tags].reverse().map((tag) => {
    const pw = Math.max(46, Math.round(tag.length * 7.1 + 18));
    tx -= pw;
    const x = tx;
    tx -= 8;
    return `<g transform="translate(${x}, 126)">
      <rect x="0" y="0" width="${pw}" height="24" rx="6" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      <text x="${pw / 2}" y="16" text-anchor="middle" font-size="11" fill="${palette.secondary}">${escXml(tag)}</text>
    </g>`;
  });

  // Live star & fork counts beside language dot when real data is available
  let statsSvg = '';
  if (hasStats) {
    const langEnd = 42 + project.language.length * 7.8 + 16;
    const starIcon = `<path transform="translate(${langEnd.toFixed(1)}, 130) scale(0.58)" fill="${palette.squares[3]}" d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01z"/>`;
    const starTextX = langEnd + 18;
    const forkX = starTextX + starsStr.length * 7.6 + 14;
    const forkIcon = `<g transform="translate(${forkX.toFixed(1)}, 130) scale(0.58)" fill="none" stroke="${palette.secondary}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="5" r="2.5"/><circle cx="18" cy="5" r="2.5"/><circle cx="12" cy="19" r="2.5"/><path d="M6 7.5v2a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4v-2M12 13.5v3"/></g>`;
    const forkTextX = forkX + 18;
    statsSvg = `
      ${starIcon}
      <text x="${starTextX.toFixed(1)}" y="142" font-size="12" fill="${palette.secondary}">${escXml(starsStr)}</text>
      ${forkIcon}
      <text x="${forkTextX.toFixed(1)}" y="142" font-size="12" fill="${palette.secondary}">${escXml(forksStr)}</text>
    `;
  }

  const stripSquares = Array.from({ length: 6 }, (_, i) => {
    const d = (idx * 0.16 + i * 0.06).toFixed(2);
    return `<rect class="psq" x="${W - 102 + i * 13}" y="28" width="9" height="9" rx="2" fill="${palette.squares[i % 5]}" style="animation-delay:${d}s"/>`;
  }).join('');

  const langDot = project.languageColor || palette.squares[3];
  const styleCss = `
    .psq { transform-box: fill-box; transform-origin: center; animation: pSq 12s ease-in-out infinite; }
    @keyframes pSq {
      0%, 58% { opacity: 1; transform: scale(1); }
      65%, 69% { opacity: 0.15; transform: scale(0.4); }
      76%, 100% { opacity: 1; transform: scale(1); }
    }
    .pbody { animation: pFade 12s ease-in-out infinite; }
    @keyframes pFade {
      0%, 58% { opacity: 1; transform: translateY(0); }
      64%, 68% { opacity: 0.25; transform: translateY(4px); }
      76%, 100% { opacity: 1; transform: translateY(0); }
    }
  `;

  const body = `
    <g class="pbody" style="animation-delay:${(idx * 0.12).toFixed(2)}s">
      <!-- Repo square badge -->
      <rect x="24" y="24" width="16" height="16" rx="4" fill="${palette.squares[3]}"/>
      <rect x="28" y="28" width="8" height="8" rx="1.5" fill="${palette.card}"/>
      <text x="50" y="38" font-size="16" font-weight="700" fill="${palette.text}">${escXml(project.name)}</text>
      ${stripSquares}

      <line x1="24" y1="54" x2="${W - 24}" y2="54" stroke="${palette.border}" stroke-width="1"/>

      ${descLines
        .map((ln, i) => `<text x="24" y="${80 + i * 22}" font-size="13.5" fill="${palette.secondary}">${escXml(ln)}</text>`)
        .join('\n      ')}

      <!-- Language dot + live stars/forks + tags -->
      <rect x="24" y="132" width="11" height="11" rx="3" fill="${langDot}" stroke="${palette.border}" stroke-width="0.8"/>
      <text x="42" y="142" font-size="12.5" fill="${palette.text}">${escXml(project.language)}</text>${statsSvg}
      ${tagEls.join('\n      ')}
    </g>
  `;

  return cardShell({
    width: W,
    height: H,
    title: `${project.name}: ${project.description}`,
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 8: Link Button (305 x 82)
// ---------------------------------------------------------------------------

async function renderLink(link, idx, palette) {
  const W = 305;
  const H = 82;
  const chars400 = link.label + link.value;
  const chars700 = link.label;
  const fontCss = await buildFontFaceCss(chars400, chars700);

  const iconInner = getIconSvgInner(link.icon, palette.squares[4]);
  const delay = (idx * 0.14).toFixed(2);

  const styleCss = `
    .btnSq { transform-box: fill-box; transform-origin: center; animation: bPop 11s ease-in-out infinite; }
    @keyframes bPop {
      0%, 58% { opacity: 1; transform: scale(1); }
      65%, 69% { opacity: 0.25; transform: scale(0.7); }
      75% { opacity: 1; transform: scale(1.08); }
      80%, 100% { opacity: 1; transform: scale(1); }
    }
  `;

  const body = `
    <g transform="translate(20, 19)"><g class="btnSq" style="animation-delay:${delay}s">
      <rect x="0" y="0" width="44" height="44" rx="10" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      <g transform="translate(10, 10) scale(1)">
        ${iconInner}
      </g>
    </g></g>
    <text x="78" y="37" font-size="14.5" font-weight="700" fill="${palette.text}">${escXml(link.label)}</text>
    <text x="78" y="57" font-size="11" fill="${palette.secondary}">${escXml(link.value)}</text>
    <rect x="${W - 22}" y="26" width="6" height="6" rx="1.5" fill="${palette.squares[2]}"/>
    <rect x="${W - 22}" y="38" width="6" height="6" rx="1.5" fill="${palette.squares[3]}"/>
    <rect x="${W - 22}" y="50" width="6" height="6" rx="1.5" fill="${palette.squares[1]}"/>
  `;

  return cardShell({
    width: W,
    height: H,
    title: `${link.label} — ${link.value}`,
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 9: Footer (1280 x 84)
// ---------------------------------------------------------------------------

async function renderFooter(palette) {
  const W = 1280;
  const H = 84;
  const cmd = '$ git push origin main';
  const done = 'Everything up-to-date';
  const chars400 = cmd + done;
  const chars700 = cmd + done;
  const fontCss = await buildFontFaceCss(chars400, chars700);

  const count = 38;
  const barX = 278;
  const pitch = 20;
  const sq = 14;
  const blocks = Array.from({ length: count }, (_, i) => {
    const shade = palette.squares[1 + Math.min(3, Math.floor((i / count) * 4))];
    const delay = (i * 0.04).toFixed(2);
    return `<rect x="${barX + i * pitch}" y="35" width="${sq}" height="${sq}" rx="3" fill="${palette.squares[0]}"/>
      <rect class="fb" x="${barX + i * pitch}" y="35" width="${sq}" height="${sq}" rx="3" fill="${shade}" style="animation-delay:${delay}s"/>`;
  }).join('');

  const styleCss = `
    .fb { transform-box: fill-box; transform-origin: center; animation: fBar 11s ease-in-out infinite; }
    @keyframes fBar {
      0%, 54% { opacity: 1; transform: scale(1); }
      60%, 63% { opacity: 0; transform: scale(0.35); }
      69% { opacity: 1; transform: scale(1.1); }
      74%, 100% { opacity: 1; transform: scale(1); }
    }
    .done { animation: dShow 11s ease-in-out infinite; }
    @keyframes dShow {
      0%, 54% { opacity: 1; }
      60%, 72% { opacity: 0; }
      80%, 100% { opacity: 1; }
    }
  `;

  const body = `
    <text x="28" y="47" font-size="14" font-weight="700" fill="${palette.text}">${escXml(cmd)}</text>
    ${blocks}
    <text class="done" x="${W - 28}" y="47" text-anchor="end" font-size="13.5" font-weight="700" fill="${palette.squares[4]}">${escXml(done)}</text>
  `;

  return cardShell({
    width: W,
    height: H,
    title: 'git push origin main — Everything up-to-date',
    palette,
    fontCss,
    styleCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// README generator
// ---------------------------------------------------------------------------

function pictureTag(name, widthAttr, alt) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg"><img src="profile/cards/${name}-light.svg" width="${widthAttr}" alt="${escXml(alt)}"></picture>`;
}

function linkedPicture(name, url, widthAttr, alt) {
  return `<a href="${escXml(url)}">${pictureTag(name, widthAttr, alt)}</a>`;
}

function buildReadme(config, projects) {
  const projectPairs = [];
  for (let i = 0; i < projects.length; i += 2) {
    const a = projects[i];
    const b = projects[i + 1];
    const pair = [
      linkedPicture(`project-${i + 1}`, a.url, '410', `${a.name} — ${a.description}`),
      b ? linkedPicture(`project-${i + 2}`, b.url, '410', `${b.name} — ${b.description}`) : '',
    ]
      .filter(Boolean)
      .join(' ');
    projectPairs.push(`<p align="center">${pair}</p>`);
  }

  const linkRow = config.links
    .map((l, i) => linkedPicture(`link-${i + 1}`, l.url, '172', `${l.label}: ${l.value}`))
    .join(' ');

  return `<p align="center">${pictureTag('header', '100%', `${config.name} — ${config.role} (${config.location})`)}</p>

<p align="center">${linkRow}</p>

<p align="center">${pictureTag('about', '100%', 'About me as a git log graph')}</p>

<p align="center">${pictureTag('stack', '100%', `Tech stack: ${config.stack.map((t) => t.name).join(', ')}`)}</p>

<p align="center">${pictureTag('stats', '410', 'GitHub stats')} ${pictureTag('languages', '410', 'Top languages')}</p>

<p align="center">${pictureTag('streak', '100%', 'Contribution calendar and streaks')}</p>

<p align="center">${pictureTag('projects-header', '100%', 'Featured Projects')}</p>

${projectPairs.join('\n\n')}

<p align="center">${pictureTag('footer', '100%', 'git push origin main — Everything up-to-date')}</p>
`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const data = await loadData(config.username);
  const { projects, isLivePinned } = resolveProjects(config, data);
  const photoPath = path.join(ROOT, config.photo);
  const portraitGrid = await buildPortraitGrid(photoPath, config.photoCrop);

  await fs.mkdir(CARDS_DIR, { recursive: true });

  const written = [];
  const writeCard = async (name, mode, svg) => {
    const file = path.join(CARDS_DIR, `${name}-${mode}.svg`);
    await fs.writeFile(file, svg, 'utf8');
    written.push({ file, name: `${name}-${mode}.svg`, bytes: Buffer.byteLength(svg, 'utf8') });
  };

  for (const mode of ['light', 'dark']) {
    const palette = config.theme[mode];
    await writeCard('header', mode, await renderHeader(config, palette, mode, portraitGrid));
    await writeCard('about', mode, await renderAbout(config, palette));
    await writeCard('stack', mode, await renderStack(config, palette));
    await writeCard('stats', mode, await renderStats(data, palette));
    await writeCard('languages', mode, await renderLanguages(data, palette));
    await writeCard('streak', mode, await renderStreak(data, palette));
    await writeCard('projects-header', mode, await renderProjectsHeader(projects, isLivePinned, palette));
    for (let i = 0; i < projects.length; i += 1) {
      await writeCard(`project-${i + 1}`, mode, await renderProject(projects[i], i, palette));
    }
    for (let i = 0; i < config.links.length; i += 1) {
      await writeCard(`link-${i + 1}`, mode, await renderLink(config.links[i], i, palette));
    }
    await writeCard('footer', mode, await renderFooter(palette));
  }

  const readme = buildReadme(config, projects);
  await fs.writeFile(README_PATH, readme, 'utf8');

  const totalKB = (written.reduce((s, w) => s + w.bytes, 0) / 1024).toFixed(1);
  console.log(
    `Rendered ${written.length} SVG cards (${totalKB} KB total) using ${data.isSample ? 'SAMPLE data' : 'fetched GitHub data'}.`
  );
  console.log(`Updated ${path.relative(ROOT, README_PATH)}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
