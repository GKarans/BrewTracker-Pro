import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import assert from 'node:assert/strict';

const server = await createServer({ server: { host: '127.0.0.1', port: 5199, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1365, height: 900 }]) {
    const page = await browser.newPage({ viewport, serviceWorkers: 'block' });
    page.setDefaultTimeout(10000);
    await page.route('**/*', route => route.request().url().startsWith('http://127.0.0.1:5199/') ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
    const body = await page.locator('body').innerText();
    assert.ok(body.includes('BrewTracker Pro') || body.includes('Kas šobrīd strādā?'));
    const login = page.locator('#auth-form');
    if (await login.count()) {
      assert.ok(await login.locator('input[type=email]').count());
      assert.ok(await login.locator('input[type=password]').count());
    }
    // In the unauthenticated local environment verify the access gate. Once
    // a synthetic workspace is present, exercise the operational navigation.
    const appText = await page.locator('body').innerText();
    if (appText.includes('Tvertnes')) {
      await page.getByText('Tvertnes', { exact: true }).first().click();
      assert.match(await page.locator('body').innerText(), /Tvertne|Tvertnes|Apgaita/);
      const tasks = page.getByText('Darbi', { exact: true }).first();
      if (await tasks.count()) { await tasks.click(); assert.match(await page.locator('body').innerText(), /Darbi|darbi/); }
      const analysis = page.getByText('Analīze', { exact: true }).first();
      if (await analysis.count()) { await analysis.click(); assert.match(await page.locator('body').innerText(), /analīze|Analīze/); }
    }
    console.log(`Chrome walkthrough passed at ${viewport.width}x${viewport.height}`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
