// One picture with the options of a question: for each the game (`g<key>.png`) and the kit (`k<key>.png`):
//   bun design/menu-lab/options.ts <pictures dir> <board name> <title> <key>=<label> [...]
import { chromium } from '@playwright/test';

const [dir, file, title, ...wanted] = process.argv.slice(2);
const data = async (name: string) =>
  `data:image/png;base64,${Buffer.from(await Bun.file(`${dir}/${name}.png`).arrayBuffer()).toString('base64')}`;
const cells = await Promise.all(
  wanted.map(async (entry) => {
    const [key, label] = entry.split('=');
    return `<div><p>${label}</p><i style="aspect-ratio:1280/720;background:url(${await data(`g${key}`)}) 0 0/100%"></i>
<i style="aspect-ratio:1020/500;background:url(${await data(`k${key}`)}) 50% 52%/125.5%"></i></div>`;
  }),
);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 400 } });
await page.setContent(`<style>body{margin:0;padding:24px;background:#0d2028;color:#f2fbfb;font:700 30px Verdana,sans-serif;width:1872px}
h1{font-size:34px;margin:0 0 18px;color:#ffdc85}main{display:grid;grid-template-columns:1fr 1fr;gap:26px 20px}
i{display:block;border-radius:12px;margin-bottom:8px}p{margin:0 0 10px}</style><h1>${title}</h1><main>${cells.join('')}</main>`);
await page.waitForTimeout(300);
await page.screenshot({ path: `${dir}/${file}.png`, fullPage: true });
await browser.close();
