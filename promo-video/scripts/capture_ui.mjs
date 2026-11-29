import puppeteer from 'puppeteer-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../public/assets');
const BASE_URL = 'http://localhost:3000';
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: 'new',
    defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 2 },
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--enable-webgl'],
  });

  try {
    const context = browser.defaultBrowserContext();
    const page = await context.newPage();
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.evaluateOnNewDocument(() => {
      try {
        localStorage.setItem('yf_language', 'en');
      } catch {
        // ignore
      }
    });

    const shot = async (name) => {
      // Remove Next.js dev indicator overlay if present so captures look 100% production clean
      await page.evaluate(() => {
        document.querySelectorAll('nextjs-portal').forEach((el) => el.remove());
      });
      const dest = path.join(ASSETS_DIR, name);
      await page.screenshot({ path: dest, type: 'png' });
      console.log('CAPTURED:', name);
    };

    // 1. Landing Page — Bold Hero Intro Section ("Manage your assets smarter.")
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle2', timeout: 30000 });
    await sleep(1600);
    await page.evaluate(() => {
      const h2 = document.querySelector('h2');
      if (h2) {
        h2.scrollIntoView({ behavior: 'instant', block: 'center' });
      } else {
        window.scrollTo(0, 960);
      }
    });
    await sleep(1200);
    await shot('capture_landing_hero.png');

    // 2. Dashboard — Scroll squarely to Economic Cycle Wheel + Phase Shift Bar + Benefiting Sectors
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle2', timeout: 35000 });
    await sleep(3200);
    await page.evaluate(() => {
      const headings = Array.from(document.querySelectorAll('h1, h2, h3, span, div'));
      const cycleEl = headings.find((el) =>
        /VÒNG TRÒN VĨ MÔ|MACRO CYCLE|LA BÀN 4 PHA/i.test(el.textContent || '') &&
        (el.textContent || '').length < 90
      );
      if (cycleEl) {
        cycleEl.scrollIntoView({ behavior: 'instant', block: 'start' });
        window.scrollBy(0, -18);
      } else {
        window.scrollTo(0, 1720);
      }
    });
    await sleep(1500);
    await shot('capture_dashboard_macro.png');

    // 3. Market Overview (Live Index Chart + Heatmap)
    await page.goto(`${BASE_URL}/market?tab=overview`, { waitUntil: 'networkidle2', timeout: 35000 });
    await sleep(4200);
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(800);
    await shot('capture_market_overview.png');

    // 4. Sector Money Flow (11 Sectors)
    await page.goto(`${BASE_URL}/market?tab=flow`, { waitUntil: 'networkidle2', timeout: 35000 });
    await sleep(3800);
    await page.evaluate(() => window.scrollTo(0, 90));
    await sleep(800);
    await shot('capture_sector_flow.png');

    // 5. RRG Rotation Matrix (4 Quadrants)
    await page.goto(`${BASE_URL}/market?tab=rrg`, { waitUntil: 'networkidle2', timeout: 35000 });
    await sleep(3800);
    await page.evaluate(() => window.scrollTo(0, 110));
    await sleep(800);
    await shot('capture_rrg_matrix.png');

    // 6. Minervini 8/8 Stage 2 Screener
    await page.goto(`${BASE_URL}/market?tab=screener`, { waitUntil: 'networkidle2', timeout: 35000 });
    await sleep(4500);
    await page.evaluate(() => window.scrollTo(0, 110));
    await sleep(800);
    await shot('capture_minervini_screener.png');

    // 7. Stock Strategy Deep Dive (Click MSB or first leader row in Screener)
    const clickedStock = await page.evaluate(() => {
      const cells = Array.from(document.querySelectorAll('button, tr, td, span'));
      const msb = cells.find((el) => el.textContent?.trim() === 'MSB');
      if (msb) {
        msb.click();
        return 'MSB';
      }
      const firstRow = document.querySelector('tbody tr');
      if (firstRow) {
        firstRow.click();
        return 'FIRST_ROW';
      }
      return null;
    });
    console.log('Selected detail stock:', clickedStock);
    await sleep(4800);
    await page.evaluate(() => {
      window.scrollTo(0, 260);
    });
    await sleep(1000);
    await shot('capture_stock_strategy.png');

    // 8. Minervini Mathematical Expectancy & -7% Stop Calculator (Click Expectancy tab directly inside MSB Stage 2!)
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const tabBtn = btns.find((b) => /Kỳ Vọng & Cắt Lỗ|Expectancy/i.test(b.textContent || ''));
      if (tabBtn) tabBtn.click();
    });
    await sleep(3600);
    await page.evaluate(() => {
      const sec = document.querySelector('#stock-orderbook-section');
      if (sec) sec.scrollIntoView({ behavior: 'instant', block: 'start' });
      else window.scrollTo(0, 820);
      window.scrollBy(0, -16);
    });
    await sleep(900);
    await shot('capture_expectancy_rr.png');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
