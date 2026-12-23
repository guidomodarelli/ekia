// Draws the sheets of still poses in the local Chromium and writes one transparent PNG per sheet.
// Runs from reloop/, which owns playwright-core. Prints the number of each finished sheet.
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const { chromium } = createRequire(join(process.cwd(), 'package.json'))('playwright-core');

const { page: file, output, width, height, sheets, tabs, browser } = JSON.parse(readFileSync(0, 'utf8'));
// The same drawing on every computer: no graphics card, no font hinting and one color profile.
const DRAWING = ['--disable-gpu', '--disable-gpu-compositing', '--font-render-hinting=none', '--disable-lcd-text',
  '--force-color-profile=srgb', '--force-device-scale-factor=1'];
const TRANSPARENT = { color: { r: 0, g: 0, b: 0, a: 0 } };

async function openTab(chrome) {
  const context = await chrome.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const tab = await context.newPage();
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  await tab.goto(pathToFileURL(file).href);
  const session = await context.newCDPSession(tab);
  await session.send('Emulation.setDefaultBackgroundColorOverride', TRANSPARENT);
  if (errors.length) throw new Error(errors[0]);
  return { tab, session };
}

async function main() {
  const chrome = await chromium.launch({ executablePath: browser, args: DRAWING });
  try {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(tabs, sheets) }, async () => {
      const { tab, session } = await openTab(chrome);
      while (next < sheets) {
        const sheet = next++;
        // The page resolves once its fonts and images are ready to draw.
        await tab.evaluate((number) => window.showSheet(number), sheet);
        const { data } = await session.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
        writeFileSync(join(output, `${sheet}.png`), Buffer.from(data, 'base64'));
        console.log(sheet);
      }
    }));
  } finally {
    await chrome.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
