import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT_DIR = process.cwd();
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');
const CUSTOM_ICON_PATH = path.join(ROOT_DIR, 'icon.png');
const DEFAULT_BG_HEX = '#0f1f38';
const DEFAULT_BG_RGB = { r: 15, g: 31, b: 56, alpha: 1 };

function rgbToHex({ r, g, b }) {
  const toHex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Sample the 4 corners of a custom icon.png to match its outer background seamlessly.
 * Falls back to dark navy (#0f1f38) if corners are transparent.
 */
async function sampleCornerColor(imagePath) {
  const { data, info } = await sharp(imagePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const inset = Math.max(0, Math.min(4, Math.floor(Math.min(width, height) * 0.01)));
  const coords = [
    [inset, inset],
    [width - 1 - inset, inset],
    [inset, height - 1 - inset],
    [width - 1 - inset, height - 1 - inset],
  ];

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  for (const [x, y] of coords) {
    const idx = (y * width + x) * channels;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];
    if (a >= 200) {
      rSum += r;
      gSum += g;
      bSum += b;
      count += 1;
    }
  }

  if (count === 0) {
    return { ...DEFAULT_BG_RGB, hex: DEFAULT_BG_HEX };
  }

  const rgb = {
    r: Math.round(rSum / count),
    g: Math.round(gSum / count),
    b: Math.round(bSum / count),
    alpha: 1,
  };
  return { ...rgb, hex: rgbToHex(rgb) };
}

/**
 * Crisp 800x800 Shield + Checklist + Mini Rotor vector icon for Field Checklists Pro.
 * Rendered centered inside 1024x1024 on full-bleed #0f1f38 (zero white border).
 */
function buildDefaultEmblemSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
  <defs>
    <linearGradient id="shieldFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1c3a66" />
      <stop offset="100%" stop-color="#122645" />
    </linearGradient>
    <linearGradient id="accentBar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#38bdf8" />
      <stop offset="100%" stop-color="#34d399" />
    </linearGradient>
  </defs>

  <!-- Outer safety shield -->
  <path
    d="M400 72 L656 158 V392 C656 558 544 676 400 732 C256 676 144 558 144 392 V158 Z"
    fill="url(#shieldFill)"
    stroke="#38bdf8"
    stroke-width="24"
    stroke-linejoin="round"
  />

  <!-- Inner checklist card -->
  <rect x="236" y="256" width="328" height="332" rx="28" fill="#ffffff" />
  <rect x="312" y="228" width="176" height="50" rx="18" fill="url(#accentBar)" />

  <!-- Mini UAS Quad-Rotor emblem above clipboard -->
  <g stroke="#e2e8f0" stroke-width="14" stroke-linecap="round" fill="none">
    <line x1="336" y1="158" x2="464" y2="206" />
    <line x1="464" y1="158" x2="336" y2="206" />
  </g>
  <g fill="#f59e0b" stroke="#0f1f38" stroke-width="6">
    <circle cx="328" cy="154" r="24" />
    <circle cx="472" cy="154" r="24" />
    <circle cx="328" cy="208" r="24" />
    <circle cx="472" cy="208" r="24" />
  </g>
  <rect x="374" y="164" width="52" height="36" rx="12" fill="#38bdf8" stroke="#0f1f38" stroke-width="6" />

  <!-- Checklist Row 1 -->
  <rect x="276" y="316" width="54" height="54" rx="12" fill="#059669" />
  <path d="M291 344 L301 355 L319 332" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
  <rect x="352" y="330" width="172" height="24" rx="12" fill="#0f1f38" />

  <!-- Checklist Row 2 -->
  <rect x="276" y="396" width="54" height="54" rx="12" fill="#059669" />
  <path d="M291 424 L301 435 L319 412" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
  <rect x="352" y="410" width="144" height="24" rx="12" fill="#1e3a66" />

  <!-- Checklist Row 3 -->
  <rect x="276" y="476" width="54" height="54" rx="12" fill="#0284c7" />
  <path d="M291 504 L301 515 L319 492" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
  <rect x="352" y="490" width="160" height="24" rx="12" fill="#334155" />
</svg>`;
}

async function generateAssets() {
  await fs.mkdir(ASSETS_DIR, { recursive: true });

  const hasCustomIcon = await fileExists(CUSTOM_ICON_PATH);
  let bg = { ...DEFAULT_BG_RGB, hex: DEFAULT_BG_HEX };
  let centeredEmblemBuffer;

  if (hasCustomIcon) {
    bg = await sampleCornerColor(CUSTOM_ICON_PATH);
    console.log(`[icons] Custom icon.png detected; sampled corner background ${bg.hex}`);
    centeredEmblemBuffer = await sharp(CUSTOM_ICON_PATH)
      .resize(800, 800, {
        fit: 'contain',
        background: { r: bg.r, g: bg.g, b: bg.b, alpha: 0 },
      })
      .png()
      .toBuffer();
  } else {
    console.log(`[icons] Generating default Field Checklists Pro vector emblem on ${bg.hex}`);
    centeredEmblemBuffer = await sharp(Buffer.from(buildDefaultEmblemSvg()))
      .resize(800, 800)
      .png()
      .toBuffer();
  }

  // 1. Solid full-bleed background (1024x1024)
  const solidBg1024 = await sharp({
    create: {
      width: 1024,
      height: 1024,
      channels: 4,
      background: { r: bg.r, g: bg.g, b: bg.b, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  // 2. Full-bleed 1024x1024 icon & adaptive foreground (800x800 centered emblem on #0f1f38, ZERO white border)
  const fullBleedIcon1024 = await sharp(solidBg1024)
    .composite([{ input: centeredEmblemBuffer, gravity: 'center' }])
    .png()
    .toBuffer();

  // 3. Full-bleed 2732x2732 splash screen (#0f1f38 with centered 760x760 emblem)
  const splashEmblem = await sharp(centeredEmblemBuffer).resize(760, 760).png().toBuffer();
  const splash2732 = await sharp({
    create: {
      width: 2732,
      height: 2732,
      channels: 4,
      background: { r: bg.r, g: bg.g, b: bg.b, alpha: 1 },
    },
  })
    .composite([{ input: splashEmblem, gravity: 'center' }])
    .png()
    .toBuffer();

  await Promise.all([
    fs.writeFile(path.join(ASSETS_DIR, 'icon-only.png'), fullBleedIcon1024),
    fs.writeFile(path.join(ASSETS_DIR, 'icon-foreground.png'), fullBleedIcon1024),
    fs.writeFile(path.join(ASSETS_DIR, 'icon-background.png'), solidBg1024),
    fs.writeFile(path.join(ASSETS_DIR, 'splash.png'), splash2732),
    fs.writeFile(path.join(ASSETS_DIR, 'splash-dark.png'), splash2732),
  ]);

  console.log(`[icons] Wrote 5 full-bleed assets into ${ASSETS_DIR} (bg=${bg.hex})`);
}

generateAssets().catch((err) => {
  console.error('[icons] Failed to generate icons:', err);
  process.exit(1);
});
