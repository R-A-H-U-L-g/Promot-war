/*
 * 16:9 screenshot capture for the Planora landing page.
 *
 * Why this exists: the Arena sandbox has no browser binary (Playwright's
 * Chromium CDN, Google's storage and apt mirrors are all firewalled), so real
 * pixel captures have to run on a machine that has a browser. This script uses
 * your *installed* Google Chrome when present, and falls back to Playwright's
 * own Chromium otherwise.
 *
 * Usage
 *   node scripts/screenshot.js [url] [outDir]
 *
 *   node scripts/screenshot.js http://localhost:8000/index.html
 *   node scripts/screenshot.js https://planora.vercel.app ./shots
 *
 * Setup (first time only, in the folder where you run it)
 *   npm i playwright            # library only
 *   # nothing else if Google Chrome is installed; otherwise:
 *   npx playwright install chromium
 *
 * Output (2 files, exactly 16:9 — 3840x2160 at 2x scale)
 *   01-home-hero-16x9.png       top of the landing page, hero in frame
 *   02-home-features-16x9.png   scrolled so "Everything you need..." fills the frame
 */

const path = require('path');
const fs = require('fs');

let playwright;
try {
  playwright = require('playwright');
} catch (err) {
  console.error('\nPlaywright is not installed here. Run:\n  npm i playwright\n');
  process.exit(1);
}

// 1920x1080 = 16:9; deviceScaleFactor 2 gives crisp 3840x2160 (still 16:9).
const WIDTH = 1920;
const HEIGHT = 1080;
const SCALE = 2;

const url = process.argv[2] || 'http://localhost:8000/index.html';
const outDir = path.resolve(process.argv[3] || path.join(__dirname, '..', 'screenshots'));
fs.mkdirSync(outDir, { recursive: true });

(async () => {
  let browser;
  try {
    browser = await playwright.chromium.launch({ channel: 'chrome' });
    console.log('using: system Google Chrome');
  } catch (err) {
    browser = await playwright.chromium.launch();
    console.log('using: Playwright Chromium');
  }

  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: SCALE,
    reducedMotion: 'reduce',
    colorScheme: 'light',
  });
  const page = await context.newPage();

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(() => (document.fonts && document.fonts.ready) || true);

  // Freeze entrance animations so nothing is caught mid-fade / mid-translate.
  await page.addStyleTag({
    content: '*,*::before,*::after{animation:none!important;transition:none!important}',
  });

  const settle = (ms) => new Promise((r) => setTimeout(r, ms));

  // --- shot 1: hero -----------------------------------------------------------------
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle(500);
  const shot1 = path.join(outDir, '01-home-hero-16x9.png');
  await page.screenshot({ path: shot1 });
  console.log('saved', shot1);

  // --- shot 2: features section filling the frame -----------------------------------
  await page.evaluate(() => {
    const el = document.getElementById('featuresSection') || document.getElementById('howSection');
    if (!el) return window.scrollTo(0, window.innerHeight);
    const y = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 70);
    window.scrollTo(0, y);
  });
  await settle(400);
  const shot2 = path.join(outDir, '02-home-features-16x9.png');
  await page.screenshot({ path: shot2 });
  console.log('saved', shot2);

  await browser.close();

  const size = (f) => (fs.statSync(f).size / 1024).toFixed(0) + ' KB';
  console.log(`\nDone — both files are 16:9 (${WIDTH * SCALE}x${HEIGHT * SCALE}px):`);
  console.log('  ' + path.basename(shot1) + '  ' + size(shot1));
  console.log('  ' + path.basename(shot2) + '  ' + size(shot2));
})().catch((err) => {
  console.error('\nCapture failed:', err.message);
  console.error('Is the site running at ' + url + ' ?');
  process.exit(1);
});
