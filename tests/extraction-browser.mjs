// The interaction replays one archived response. No live request leaves Playwright.
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const engine = process.env.QA_BROWSER || 'chromium';
const base = new URL(process.env.QA_BASE_URL || 'http://127.0.0.1:8928/');
const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const browser = await playwright[engine].launch(
  process.env.QA_BROWSER_PATH ? {executablePath: process.env.QA_BROWSER_PATH} : {}
);
const report = JSON.parse(await readFile(new URL('../site/data/enquiry-extraction-v28.json', import.meta.url)));
const clipped = report.cases.find(row => row.id === 'E10');
async function checkWidth(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

try {
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({viewport: {width, height: 880}, hasTouch: width < 600, isMobile: width < 600});
    const errors = [];
    const submissions = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route('**/extract', async route => {
      submissions.push(route.request().postDataJSON());
      await route.fulfill({json: clipped.receipt.result, headers: {'Access-Control-Allow-Origin': '*'}});
    });
    await page.goto(new URL('extraction.html', base).href);
    await page.locator('#scope').waitFor();
    assert.equal(await page.locator('#ledger details').count(), 18);
    assert.equal(await page.locator('.scores tfoot td').last().innerText(), '90.2%');
    await page.locator('#scope').selectOption('issues');
    assert.equal(await page.locator('#ledger details:visible').count(), 6);
    await page.locator('#E10 summary').click();
    assert.match(await page.locator('#E10').innerText(), /Unexpected field or span/);
    await page.locator('#scores summary').first().click();
    await checkWidth(page);
    if (process.env.QA_SCREENSHOTS) {
      await page.locator('#scores').scrollIntoViewIfNeeded();
      await page.screenshot({path: process.env.QA_SCREENSHOTS + '/extract-' + engine + '-' + width + '.png'});
    }
    await page.locator('#scope').selectOption('all');
    assert.equal(submissions.length, 0);
    await page.getByText('Try a public enquiry →').click();
    const form = page.locator('#enquiry form');
    await form.locator('textarea').fill(clipped.text);
    await form.locator('input[type=checkbox]').check();
    await form.locator('button[type=submit]').click();
    const live = page.locator('#enquiry .excerpt-result');
    await live.getByText(/Check the separated suffix/).waitFor({timeout: 5000});
    assert.deepEqual(submissions, [{text: clipped.text}]);
    assert.match(await live.locator('li[data-context=uncertain]').first().innerText(), /FD 60 S/);
    await checkWidth(page);
    await page.getByRole('link', {name: 'Inspect 18 recorded extraction checks'}).click();
    await page.locator('#scope').waitFor();
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS', engine, width, 'extraction metrics, discrepancy filter, recorded E10 browser hold and return link');
  }
  const page = await browser.newPage({javaScriptEnabled: false, viewport: {width: 320, height: 740}});
  await page.goto(new URL('extraction.html', base).href);
  await page.locator('#E18 summary').click();
  assert.match(await page.locator('#E18').innerText(), /0.9 m x 2.1 m/);
  assert.equal(await page.locator('#scope').isVisible(), false);
  await checkWidth(page);
  console.log('PASS', engine, 'offline-ready static scores and all cases with JavaScript disabled');
} finally {
  await browser.close();
}
