// Puts pictures of shots.ts side by side, before and after (`a-<name>.png` and `b-<name>.png`):
//   bun design/menu-lab/boards.ts <pictures dir> <board name> <name>=<label> [...]
import { chromium } from '@playwright/test';

const [dir, file, ...wanted] = process.argv.slice(2);
const data = async (name: string) =>
  `data:image/png;base64,${Buffer.from(await Bun.file(`${dir}/${name}.png`).arrayBuffer()).toString('base64')}`;
const css = `body{margin:0;padding:24px;background:#0d2028;color:#f2fbfb;font:700 28px Verdana,sans-serif;width:1872px}
.r{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px}img{width:100%;display:block;border-radius:12px}p{margin:0 0 10px}
span{color:#ffdc85}`;
const rows = await Promise.all(
  wanted.map(async (entry) => {
    const [name, label] = entry.split('=');
    const [before, after] = await Promise.all([data(`a-${name}`), data(`b-${name}`)]);
    return `<div class="r"><div><p>${label}: before</p><img src="${before}"></div><div><p>${label}: <span>after</span></p><img src="${after}"></div></div>`;
  }),
);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 400 } });
await page.setContent(`<style>${css}</style>${rows.join('')}`);
await page.waitForTimeout(300);
await page.screenshot({ path: `${dir}/${file}.png`, fullPage: true });
await browser.close();
