import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import assert from 'node:assert/strict';

// The login journey uses a synthetic Supabase endpoint. All responses are
// intercepted in the browser; this test never contacts a configured project.
process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:5200';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'synthetic-e2e-key';

const server = await createServer({ server: { host: '127.0.0.1', port: 5199, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  const apiRequests = [];
  page.on('pageerror', error => pageErrors.push(error.stack || error.message));
  page.on('dialog', dialog => { console.error(`Browser dialog during synthetic login: ${dialog.message()}`); dialog.accept(); });
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === 'http://127.0.0.1:5199') return route.continue();
    if (url.origin !== 'http://127.0.0.1:5200') return route.abort();

    const headers = {
      'access-control-allow-origin': 'http://127.0.0.1:5199',
      'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
      'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'content-type': 'application/json',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const path = url.pathname;
    apiRequests.push(`${request.method()} ${path}`);

    if (path === '/auth/v1/token') {
      return route.fulfill({ status: 200, headers, body: JSON.stringify({
        access_token: 'synthetic-access-token', refresh_token: 'synthetic-refresh-token', token_type: 'bearer',
        expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 'synthetic-user', aud: 'authenticated', role: 'authenticated', email: 'operator@example.test', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: new Date().toISOString() },
      }) });
    }
    if (path === '/rest/v1/breweries') {
      return route.fulfill({ status: 200, headers, body: JSON.stringify([{ id: 'synthetic-brewery', name: 'Test darītava', data_version: 1 }]) });
    }
    if (path === '/rest/v1/operators') {
      return route.fulfill({ status: 200, headers, body: JSON.stringify([{ id: 'synthetic-operator', name: 'Test operators', is_active: true, created_at: '2026-01-01T00:00:00Z' }]) });
    }
    if (path === '/rest/v1/rpc/create_operator_session') {
      return route.fulfill({ status: 200, headers, body: JSON.stringify({ session_token: 'synthetic-operator-session' }) });
    }
    // Explicitly exercise valid no-content RPC/REST responses after PIN login.
    return route.fulfill({ status: 204, headers: { ...headers, 'content-type': '' }, body: '' });
  });

  await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
  await page.locator('#auth-form input[name="email"]').fill('operator@example.test');
  await page.locator('#auth-form input[name="password"]').fill('synthetic-password');
  await page.locator('#auth-form button[type="submit"]').click();
  await page.locator('#operator-unlock-form select[name="operatorId"]').selectOption('synthetic-operator');
  await page.locator('#operator-unlock-form input[name="pin"]').fill('1234');
  await page.locator('#operator-unlock-form button[type="submit"]').click();
  await page.getByRole('heading', { name: 'Kas jādara šodien?' }).waitFor().catch(async error => {
    console.error('Synthetic login page body:', (await page.locator('body').innerText()).slice(0, 1200));
    console.error('Synthetic login API requests:', apiRequests.join('\n'));
    console.error('Synthetic login page errors:', pageErrors.join('\n'));
    throw error;
  });
  assert.ok(apiRequests.includes('POST /rest/v1/rpc/create_operator_session'));
  assert.ok(apiRequests.some(request => request.startsWith('GET /rest/v1/')));
  assert.deepEqual(pageErrors, [], `Unhandled browser errors after synthetic PIN login: ${pageErrors.join('; ')}`);
  console.log('Chrome walkthrough passed synthetic email + operator PIN login with empty 204 data responses');
  await page.close();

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
