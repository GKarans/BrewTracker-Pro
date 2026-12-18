import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import assert from 'node:assert/strict';

// Every API response is synthetic and intercepted; no configured Supabase project is contacted.
process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:5200';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'synthetic-e2e-key';

const server = await createServer({ server: { host: '127.0.0.1', port: 5199, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function installSyntheticApi(page, apiRequests, testState) {
  let calibrationWritten = false;
  await page.route('**/*', async (route) => {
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
    if (path === '/auth/v1/token') return route.fulfill({ status: 200, headers, body: JSON.stringify({
      access_token: 'synthetic-access-token', refresh_token: 'synthetic-refresh-token', token_type: 'bearer',
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'synthetic-user', aud: 'authenticated', role: 'authenticated', email: 'operator@example.test', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: new Date().toISOString() },
    }) });
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { ...headers, 'content-type': '' }, body: '' });
    if (path === '/rest/v1/breweries') return route.fulfill({ status: 200, headers, body: JSON.stringify([{ id: 'synthetic-brewery', name: 'Test darītava', data_version: 1 }]) });
    if (path === '/rest/v1/operators') return route.fulfill({ status: 200, headers, body: JSON.stringify([
      { id: 'synthetic-operator', name: 'Guntars', is_active: true, created_at: '2026-01-01T00:00:00Z' },
      { id: 'synthetic-operator-2', name: 'Jēška', is_active: true, created_at: '2026-01-01T00:00:00Z' },
    ]) });
    if (path === '/rest/v1/rpc/create_operator_session') {
      const body = request.postDataJSON();
      return route.fulfill({ status: 200, headers, body: body.operator_pin === '0000' ? 'null' : JSON.stringify({ session_token: `synthetic-session-${body.target_operator_id}` }) });
    }
    if (path === '/rest/v1/rpc/revoke_operator_session') return route.fulfill({ status: 204, headers: { ...headers, 'content-type': '' }, body: '' });
    if (path === '/rest/v1/rpc/record_co2_calibration_log') { calibrationWritten = true; return route.fulfill({ status: 200, headers, body: '1' }); }
    if (path === '/rest/v1/rpc/validate_operator_session') {
      const sessionToken = request.postDataJSON().session_token;
      return route.fulfill({ status: 200, headers, body: JSON.stringify(sessionToken.endsWith('synthetic-operator-2') ? 'synthetic-operator-2' : 'synthetic-operator') });
    }
    if (path === '/rest/v1/fermenters') return route.fulfill({ status: 200, headers, body: JSON.stringify([
      { id: 'synthetic-tank-2', number: 2, type: 'fermenter', capacity_tons: 4, cleanliness_status: 'free_dirty', cleaning_version: 1 },
      { id: 'synthetic-tank-3', number: 3, type: 'fermenter', capacity_tons: 4, cleanliness_status: 'free_clean', cleaning_version: 1 },
      { id: 'synthetic-tank-9', number: 9, type: 'fermenter', capacity_tons: 4, cleanliness_status: 'occupied', cleaning_version: 1 },
      { id: 'synthetic-tank-11', number: 11, type: 'fermenter', capacity_tons: 4, cleanliness_status: 'occupied', cleaning_version: 1 },
    ]) });
    if (path === '/rest/v1/beer_types') return route.fulfill({ status: 200, headers, body: JSON.stringify([{ id: 'synthetic-beer', name: 'Test alus', fg_target: 1010, og_target: 1050, co2_target: 2.4, has_dry_hop: false }]) });
    if (path === '/rest/v1/batches') return route.fulfill({ status: 200, headers, body: JSON.stringify([
      { id: 'synthetic-batch-9', batch_number: '269901', brew_year: 2026, sequence_number: 1, fermenter_id: 'synthetic-tank-9', beer_type_id: 'synthetic-beer', volume_tons: 4, brew_date: '2026-12-10', status: 'active', fg_target: 1010, og_target: 1050, co2_target: 2.4, has_dry_hop: false, version: 1 },
      { id: 'synthetic-batch-11', batch_number: '269902', brew_year: 2026, sequence_number: 2, fermenter_id: 'synthetic-tank-11', beer_type_id: 'synthetic-beer', volume_tons: 4, brew_date: '2026-12-10', status: 'active', fg_target: 1010, og_target: 1050, co2_target: 2.4, has_dry_hop: false, version: 1 },
      { id: 'synthetic-history-a', batch_number: '269801', brew_year: 2026, sequence_number: 1, fermenter_id: 'synthetic-tank-9', beer_type_id: 'synthetic-beer', volume_tons: 4, brew_date: '2026-11-10', finished_at: '2026-11-20T12:00:00Z', fermenter_released_at: '2026-11-20T12:00:00Z', status: 'finished', fg_target: 1010, og_target: 1050, co2_target: 2.4, has_dry_hop: false, version: 2 },
      { id: 'synthetic-history-b', batch_number: '269802', brew_year: 2026, sequence_number: 2, fermenter_id: 'synthetic-tank-11', beer_type_id: 'synthetic-beer', volume_tons: 4, brew_date: '2026-11-12', finished_at: '2026-11-22T12:00:00Z', fermenter_released_at: '2026-11-22T12:00:00Z', status: 'finished', fg_target: 1010, og_target: 1050, co2_target: 2.4, has_dry_hop: false, version: 2 },
    ]) });
    if (path === '/rest/v1/process_actions') return route.fulfill({ status: 200, headers, body: JSON.stringify([
      { id: 'active-spund', batch_id: 'synthetic-batch-9', action_type: 'spund', performed_at: '2026-12-12T07:00:00Z' },
      { id: 'active-dh', batch_id: 'synthetic-batch-9', action_type: 'dry_hop', performed_at: '2026-12-13T07:00:00Z' },
      { id: 'active-cool', batch_id: 'synthetic-batch-9', action_type: 'cool', performed_at: '2026-12-15T12:00:00Z' },
      { id: 'history-a-dh', batch_id: 'synthetic-history-a', action_type: 'dry_hop', performed_at: '2026-11-18T07:00:00Z' },
      { id: 'history-b-dh', batch_id: 'synthetic-history-b', action_type: 'dry_hop', performed_at: '2026-11-20T07:00:00Z' },
    ]) });
    if (path === '/rest/v1/measurements') {
      const measurements = [
      { id: 'synthetic-measurement-active-early', batch_id: 'synthetic-batch-9', measured_at: '2026-12-11T07:16:00Z', created_at: '2026-12-11T07:18:00Z', gravity: 1040, ph: 5.0, temperature_c: 20, pressure_bar: 0.3, co2_vol: 2.2, operator_id: 'synthetic-operator', version: 1 },
      { id: 'synthetic-measurement-active', batch_id: 'synthetic-batch-9', measured_at: '2026-12-15T07:16:00Z', created_at: '2026-12-15T07:18:00Z', gravity: 1014, ph: 4.7, temperature_c: 20.5, pressure_bar: 0.8, co2_vol: 2.5, operator_id: 'synthetic-operator', version: 1 },
      { id: 'history-a-0', batch_id: 'synthetic-history-a', measured_at: '2026-11-10T09:00:00Z', created_at: '2026-11-10T09:02:00Z', gravity: 1050, ph: 5.2, temperature_c: 18, pressure_bar: 0.4, co2_vol: 2.2, operator_id: 'synthetic-operator' },
      { id: 'history-a-0-later', batch_id: 'synthetic-history-a', measured_at: '2026-11-10T15:00:00Z', created_at: '2026-11-10T15:02:00Z', gravity: 1048, ph: 5.1, temperature_c: 18, pressure_bar: 0.5, operator_id: 'synthetic-operator' },
      { id: 'history-a-1', batch_id: 'synthetic-history-a', measured_at: '2026-11-13T09:00:00Z', created_at: '2026-11-13T09:02:00Z', gravity: 1020, ph: 4.5, temperature_c: 18, pressure_bar: 0.8, operator_id: 'synthetic-operator' },
      { id: 'history-b-0', batch_id: 'synthetic-history-b', measured_at: '2026-11-12T09:00:00Z', created_at: '2026-11-12T09:02:00Z', gravity: 1052, ph: 5.1, temperature_c: 19, pressure_bar: 0.5, co2_vol: 2.3, operator_id: 'synthetic-operator' },
      { id: 'history-b-1', batch_id: 'synthetic-history-b', measured_at: '2026-11-15T09:00:00Z', created_at: '2026-11-15T09:02:00Z', gravity: 1018, ph: 4.4, temperature_c: 19, pressure_bar: 0.9, operator_id: 'synthetic-operator' },
      ];
      return route.fulfill({ status: 200, headers, body: JSON.stringify(testState.includeGapReading ? measurements : measurements.filter((item) => item.id !== 'synthetic-measurement-active-early')) });
    }
    if (path === '/rest/v1/audit_log') return route.fulfill({ status: 200, headers, body: JSON.stringify(calibrationWritten ? [
      { id: 1, operator_id: 'synthetic-operator-2', table_name: 'co2_calibration', new_data: { device_name: 'CBox tests', calibrated_at: '2026-12-16T10:00:00Z', note: 'Sintētiska pārbaude' }, created_at: '2026-12-16T10:05:00Z' },
    ] : []) });
    if (path.startsWith('/rest/v1/')) return route.fulfill({ status: 200, headers, body: '[]' });
    if (path.startsWith('/auth/v1/')) return route.fulfill({ status: 204, headers: { ...headers, 'content-type': '' }, body: '' });
    return route.fulfill({ status: 200, headers, body: '[]' });
  });
}

async function login(page, apiRequests) {
  await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
  await page.locator('#auth-form input[name="email"]').fill('operator@example.test');
  await page.locator('#auth-form input[name="password"]').fill('synthetic-password');
  await page.locator('#auth-form button[type="submit"]').click();
  const operatorSelect = page.locator('#operator-unlock-form select[name="operatorId"]');
  await operatorSelect.selectOption('synthetic-operator');
  await page.locator('#operator-unlock-form input[name="pin"]').fill('0000');
  await page.locator('#operator-unlock-form button[type="submit"]').click();
  await page.getByRole('alert').getByText(/PIN nav pareizs/).waitFor();
  assert.equal(await operatorSelect.inputValue(), 'synthetic-operator', 'wrong PIN retry keeps selected operator');
  await page.locator('#operator-unlock-form input[name="pin"]').fill('1234');
  await page.locator('#operator-unlock-form button[type="submit"]').click();
  await page.getByRole('heading', { name: 'Kas jādara šodien?' }).waitFor();
  assert.ok(apiRequests.includes('POST /rest/v1/rpc/create_operator_session'));
}

try {
  for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 430, height: 780 }, { width: 1365, height: 900 }]) {
    const page = await browser.newPage({ viewport, serviceWorkers: 'block', hasTouch: viewport.width < 700 });
    page.setDefaultTimeout(10000);
    const pageErrors = [];
    const apiRequests = [];
    const testState = { includeGapReading: false };
    page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));
    page.on('dialog', (dialog) => dialog.accept());
    await installSyntheticApi(page, apiRequests, testState);
    await login(page, apiRequests);
    if (viewport.width <= 700) {
      const layout = await page.locator('.page-heading [data-action="new-batch"]').evaluate((button) => {
        const nav = document.querySelector('.bottom-nav');
        const rect = button.getBoundingClientRect();
        window.scrollBy(0, rect.top - nav.getBoundingClientRect().top + 8);
        const overlap = button.getBoundingClientRect();
        const navTop = nav.getBoundingClientRect().top;
        const hit = document.elementFromPoint(overlap.left + 20, Math.max(overlap.top + 8, navTop + 8));
        return {
          position: getComputedStyle(button).position,
          navColor: getComputedStyle(nav).backgroundColor,
          bottomBarHasHit: nav.contains(hit),
        };
      });
      assert.equal(layout.position, 'static', 'new batch button stays in dashboard flow');
      assert.match(layout.navColor, /^rgb\(/, 'mobile navigation is opaque when the page scrolls behind it');
      assert.ok(layout.bottomBarHasHit, 'the bottom navigation owns the overlap hit target');
    }
    const sessionButton = page.getByRole('button', { name: /Aktīvais operators: Guntars/ });
    await sessionButton.waitFor();
    if (viewport.width < 700) assert.ok((await sessionButton.boundingBox()).width >= 44);
    await sessionButton.click();
    await page.getByRole('heading', { name: 'Aktīvs: Guntars' }).waitFor();
    await page.getByRole('button', { name: 'Mainīt operatoru' }).click();
    await page.locator('#operator-unlock-form select[name="operatorId"]').selectOption('synthetic-operator-2');
    await page.locator('#operator-unlock-form input[name="pin"]').fill('1234');
    await page.locator('#operator-unlock-form button[type="submit"]').click();
    await page.getByRole('heading', { name: 'Kas jādara šodien?' }).waitFor();
    await page.getByRole('button', { name: /Aktīvais operators: Jēška/ }).waitFor();
    assert.ok(apiRequests.includes('POST /rest/v1/rpc/revoke_operator_session'), 'switch revoked the prior server session');
    assert.match(await page.locator('body').innerText(), /Brīva · netīra/);
    assert.match(await page.locator('body').innerText(), /Brīva · tīra/);
    assert.equal(await page.locator('[data-vessel-qr]').count(), 0, 'tank views no longer expose QR actions');
    assert.equal(await page.locator('.qr-code').count(), 0, 'QR generation is removed from the operator interface');
    await page.getByRole('button', { name: 'Sākt jaunu partiju' }).click();
    assert.equal(await page.locator('#batch-form [name="fermentationTemperature"]').count(), 1, 'new batch form accepts a planned fermentation temperature');
    assert.equal(await page.locator('select[name="fermenterNumber"] option[value="2"]').isDisabled(), true, 'dirty vessel cannot be selected for a new batch');
    await page.locator('[data-route="dashboard"]:visible').first().click();
    const roundChoices = page.locator('[data-round-select]');
    assert.equal(await roundChoices.count(), 2, 'active synthetic tanks can be selected for a round');
    await page.locator('[data-round-start]').click();
    await page.getByText('1 / 2 · Tvertne 9').waitFor();
    await page.locator('[data-round-skip]').click();
    await page.getByText('2 / 2 · Tvertne 11').waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText('2 / 2 · Tvertne 11').waitFor();
    await page.locator('[data-round-next]').click();
    await page.getByRole('heading', { name: /1 apmeklētas · 1 izlaistas no 2/ }).waitFor();
    await page.locator('[data-round-clear]').click();
    await page.locator('[data-open-batch="synthetic-batch-9"]').click();
    assert.equal(await page.locator('.measurement-history-table tbody tr').count(), 1, 'measurement history renders one compact row per reading');
    assert.equal(await page.locator('.measurement-cards').count(), 0, 'history does not duplicate each reading as a second card');
    if (viewport.width <= 700) {
      const shortcutRow = page.locator('.measurement-date-shortcuts');
      assert.equal(await shortcutRow.evaluate((el) => getComputedStyle(el).display), 'flex');
      await shortcutRow.getByRole('button', { name: 'Vakar' }).click();
      const yesterday = await page.locator('#measurement-form [name="measuredAt"]').inputValue();
      assert.match(await shortcutRow.locator('output').innerText(), /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/);
      await shortcutRow.getByRole('button', { name: 'Tagad' }).click();
      assert.notEqual(await page.locator('#measurement-form [name="measuredAt"]').inputValue(), yesterday);
    }
    const tableLayout = await page.locator('.measurement-history-table').evaluate((wrap) => {
      const table = wrap.querySelector('table');
      const [heading, value] = [table.tHead.rows[0].cells[0], table.tBodies[0].rows[0].cells[0]];
      wrap.scrollLeft = wrap.scrollWidth;
      const result = {
        group: getComputedStyle(table.tBodies[0]).display,
        firstCell: getComputedStyle(value).display,
        aligned: Math.abs(heading.getBoundingClientRect().left - value.getBoundingClientRect().left) < 1,
        scrolled: wrap.scrollLeft > 0,
        pageOverflows: document.documentElement.scrollWidth > window.innerWidth,
      };
      wrap.scrollLeft = 0;
      return result;
    });
    assert.equal(tableLayout.group, 'table-row-group');
    assert.equal(tableLayout.firstCell, 'table-cell');
    assert.ok(tableLayout.aligned, 'measurement header and value cells are aligned');
    assert.equal(tableLayout.pageOverflows, false, 'measurement table does not widen the page');
    if (viewport.width <= 700) assert.ok(tableLayout.scrolled, 'only the measurement table scrolls sideways');
    assert.equal(await page.locator('#measurement-form [name="co2MeasurementMethod"]').inputValue(), 'Taprite 2701-BCT');
    const editButton = page.locator('[data-edit-measurement="synthetic-measurement-active"]');
    await editButton.evaluate((button) => button.scrollIntoView({ block: 'center', inline: 'center' }));
    assert.equal(await editButton.evaluate((button) => { const nav=document.querySelector('.bottom-nav'); return !nav.getClientRects().length || button.getBoundingClientRect().bottom <= nav.getBoundingClientRect().top; }), true, 'measurement history actions remain above the fixed mobile navigation');
    await editButton.click();
    await page.locator('.measurement-edit-dialog [name="gravity"]').fill('');
    await page.locator('.measurement-edit-dialog [data-close-edit]').click();
    await page.locator('.measurement-edit-dialog').waitFor({ state: 'detached' });
    await editButton.evaluate((button) => button.scrollIntoView({ block: 'center', inline: 'center' }));
    await editButton.click();
    await page.keyboard.press('Escape');
    await page.locator('.measurement-edit-dialog').waitFor({ state: 'detached' });
    await editButton.evaluate((button) => button.scrollIntoView({ block: 'center', inline: 'center' }));
    await editButton.click();
    await page.mouse.click(1, 1);
    await page.locator('.measurement-edit-dialog').waitFor({ state: 'detached' });
    const [batchCsv] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-export-batch-csv="synthetic-batch-9"]').click(),
    ]);
    assert.match(batchCsv.suggestedFilename(), /269901.*\.csv$/i, 'batch CSV export names the selected batch');
    await page.locator('#measurement-form [name="gravity"]').fill('1050');
    await page.locator('#measurement-form [name="ph"]').fill('47');
    await page.locator('#measurement-form [name="temperature"]').fill('19.5');
    await page.locator('#measurement-form button.primary').click();
    await page.getByText('pH 47 nav derīgs. Vai domāji 4.7?').waitFor();
    assert.ok(!apiRequests.includes('POST /rest/v1/rpc/save_measurement_group'), 'invalid pH is rejected before any write');
    testState.includeGapReading = true;
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Kas jādara šodien?' }).waitFor();
    await page.locator('[data-route="dashboard"]:visible').first().click();
    await page.locator('[data-route="tasks"]:visible').first().click();
    assert.match(await page.locator('body').innerText(), /Darbi/);
    await page.locator('[data-route="analytics"]:visible').first().click();
    assert.match(await page.locator('body').innerText(), /analīze/);
    assert.match(await page.locator('body').innerText(), /Taprite 2701-BCT/);
    assert.equal(await page.locator('[data-analysis-batch]').count(), 0, 'analysis does not overlay individual historical batches');
    const gravityCard = page.locator('.analysis-metric-card').filter({ has: page.locator('h3', { hasText: 'Blīvums' }) });
    assert.equal(await gravityCard.locator('.batch-line.current').count(), 1, 'real readings from one active batch remain connected across multi-day gaps');
    assert.ok(await page.locator('.average-line').count() > 0, 'the completed-batch average is drawn separately');
    assert.equal(await page.locator('.batch-line.historical-overlay').count(), 0, 'unrelated batch points are not connected into the selected curve');
    assert.match(await page.locator('.analysis-metric-card').filter({ has: page.locator('h3', { hasText: 'Spiediens' }) }).innerText(), /2,26 vol pie 20,5 °C/);
    assert.ok(await page.locator('.analysis-metric-card').filter({ has: page.locator('h3', { hasText: 'CO₂' }) }).locator('.chart-reference-line.target').count() > 0, 'CO₂ chart shows the red target threshold');
    assert.ok(await page.locator('.analysis-metric-card').filter({ has: page.locator('h3', { hasText: 'CO₂' }) }).locator('.chart-point.over-target').count() > 0, 'measured CO₂ points above target are visibly highlighted');
    assert.ok(await page.locator('.analysis-metric-card').filter({ has: page.locator('h3', { hasText: 'Blīvums' }) }).locator('.chart-phase-marker.recorded').count() >= 3, 'gravity chart marks the recorded valve, dry hop, and cooling actions');
    assert.ok(await page.locator('.analysis-metric-card').filter({ has: page.locator('h3', { hasText: 'Blīvums' }) }).locator('.chart-phase-marker.average').count() > 0, 'gravity chart shows historical mean dry-hop timing when recorded in enough batches');
    assert.ok(await page.locator('.analysis-metric-card').filter({ has: page.locator('h3', { hasText: 'Blīvums' }) }).locator('.chart-day-marker.current-day, .chart-day-marker.average-day').count() >= 2, 'gravity chart marks the current and historical average measurement days');
    const plot = page.locator('.analysis-metric-card .chart-plot').first();
    const axisAligned = await page.locator('.analysis-metric-card').first().evaluate((card) => {
      const plot = card.querySelector('.chart-plot').getBoundingClientRect();
      const axis = card.querySelector('.chart-axis').getBoundingClientRect();
      return Math.abs(plot.left - axis.left) < 1 && Math.abs(plot.width - axis.width) < 1;
    });
    assert.equal(axisAligned, true, 'x-axis tick rail aligns with the plotted SVG data area');
    const plotBox = await plot.boundingBox();
    await page.evaluate(({ x, y }) => {
      const plot = document.querySelector('.analysis-metric-card .chart-plot');
      for (const [type, clientX] of [['pointerdown', x + plot.clientWidth * .1], ['pointermove', x + plot.clientWidth * .7], ['pointerup', x + plot.clientWidth * .7]]) {
        plot.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX, clientY: y + 30 }));
      }
    }, { x: plotBox.x, y: plotBox.y });
    await page.locator('.analysis-metric-card .chart-point.current').first().focus();
    assert.match(await page.locator('.analysis-metric-card .chart-readout').first().innerText(), /Partija #269901.*Blīvums/);
    await page.locator('[data-route="settings"]:visible').first().click();
    await page.locator('#calibration-log-form [name="deviceName"]').fill('CBox tests');
    await page.locator('#calibration-log-form [name="note"]').fill('Sintētiska pārbaude');
    await page.locator('#calibration-log-form button').click();
    await page.waitForTimeout(500);
    assert.ok(apiRequests.includes('POST /rest/v1/rpc/record_co2_calibration_log'), `calibration entry uses the audited operator-session RPC; requests=${apiRequests.filter((item) => item.includes('calibration'))}; errors=${pageErrors.join('; ')}; form=${await page.locator('#calibration-log-form .form-error').innerText()}`);
    await page.locator('#ui-preferences-form [name="highContrast"]').check();
    await page.locator('#ui-preferences-form [name="textScale"]').selectOption('large');
    await page.locator('#ui-preferences-form [name="idleLockMinutes"]').selectOption('5');
    await page.waitForFunction(() => document.documentElement.dataset.contrast === 'high' && document.documentElement.dataset.textScale === 'large');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('brewtracker-ui-preferences'))), { highContrast: true, textScale: 'large', idleLockMinutes: 5 }, 'readability and idle-lock preferences persist locally');
    const chart = await page.evaluate(async () => {
      const { enhanceAccessibleUi } = await import('/src/ui-foundation.js');
      const host = document.createElement('article');
      host.className = 'analysis-metric-card';
      host.innerHTML = '<div class="analysis-chart"><div class="chart-plot"><button class="chart-point" data-chart-point="Partija #test · 3. diena · Blīvums: 1014" aria-label="Mērījuma punkts"></button></div></div><p class="chart-readout" aria-live="polite">Uzej uz punkta</p>';
      document.querySelector('#app').append(host);
      enhanceAccessibleUi(host);
      host.querySelector('[data-chart-point]').focus();
      return { readout: host.querySelector('.chart-readout').textContent, hasRoundPoint: getComputedStyle(host.querySelector('.chart-point'), '::before').borderRadius };
    });
    assert.match(chart.readout, /Partija #test.*Blīvums: 1014/);
    await page.locator('[data-route="history"]:visible').first().click();
    await page.locator('[data-history-query]').waitFor();
    assert.match(await page.locator('.history-filter-count').innerText(), /Rādītas 2 no 2/);
    await page.getByRole('button', { name: /Aktīvais operators: Jēška/ }).click();
    await page.getByRole('button', { name: 'Iziet no kopīgā konta' }).click();
    await page.locator('#auth-form').waitFor();
    assert.ok(apiRequests.includes('POST /auth/v1/logout'));
    await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
    await page.locator('#auth-form input[name="email"]').fill('operator@example.test');
    await page.locator('#auth-form input[name="password"]').fill('synthetic-password');
    await page.locator('#auth-form button[type="submit"]').click();
    await page.locator('#operator-unlock-form select[name="operatorId"]').selectOption('synthetic-operator');
    await page.locator('#operator-unlock-form input[name="pin"]').fill('1234');
    await page.locator('#operator-unlock-form button[type="submit"]').click();
    await page.getByRole('heading', { name: 'Kas jādara šodien?' }).waitFor();
    assert.deepEqual(pageErrors, [], `Unhandled browser errors at ${viewport.width}px: ${pageErrors.join('; ')}`);
    console.log(`Chrome walkthrough passed synthetic PIN retry, session switch/sign-out, tasks and analytics at ${viewport.width}x${viewport.height}`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
