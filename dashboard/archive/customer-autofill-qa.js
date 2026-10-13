const { chromium } = require('./qa-browser');

const url = 'file:///Users/tata/WorkBuddy/%E5%B7%A5%E4%BD%9C%E7%A9%BA%E9%97%B4/dashboard/index.html';
const out = '/Users/tata/WorkBuddy/工作空间/dashboard/qa';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const results = {};

  for (const viewport of [
    { name: 'desktop', width: 1114, height: 1046 },
    { name: 'mobile', width: 390, height: 844 }
  ]) {
    const page = await browser.newPage({ viewport });
    page.on('console', message => { if (message.type() === 'error') errors.push(`${viewport.name}: ${message.text()}`); });
    page.on('pageerror', error => errors.push(`${viewport.name}: ${error.message}`));
    await page.goto(url);
    await page.evaluate(() => showView('entry-cust'));
    await page.evaluate(() => window.DashboardResources?.loadRegion());
    await page.waitForFunction(() => !!window.regionDashboardTest);
    await page.click('#view-entry-cust [data-entry-view-mode="editor"]');
    await page.fill('#c-location-country', '中国');
    await page.fill('#c-location-address', '广东省深圳市福田区福华一路1号');
    await page.locator('#c-location-address').dispatchEvent('change');
    await page.waitForFunction(() => document.querySelector('#c-location-badge')?.textContent === '已补齐');
    await page.fill('#c-date', '2026-07-17');
    await page.locator('#c-date').dispatchEvent('change');

    const dateBox = await page.locator('#c-date').boundingBox();
    const yearBox = await page.locator('#c-year').boundingBox();
    results[viewport.name] = await page.evaluate(() => ({
      country: document.querySelector('#c-location-country').value,
      province: document.querySelector('#c-location-province').value,
      city: document.querySelector('#c-location-city').value,
      district: document.querySelector('#c-location-district').value,
      path: document.querySelector('#c-location-path').textContent,
      year: document.querySelector('#c-year').value,
      yearReadonly: document.querySelector('#c-year').readOnly,
      visiblePrimaryLocationInputs: [...document.querySelectorAll('#c-location-country,#c-location-address')].filter(el => el.offsetParent !== null).length,
      advancedClosed: !document.querySelector('.customer-location-adjust').open,
      noHorizontalOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
    }));
    results[viewport.name].dateBeforeYear = viewport.name === 'mobile' ? dateBox.y < yearBox.y : dateBox.x < yearBox.x;
    await page.screenshot({ path: `${out}/customer-autofill-${viewport.name}.png`, fullPage: true });
    await page.close();
  }

  await browser.close();
  console.log(JSON.stringify({ results, errors }, null, 2));
  const failed = Object.values(results).some(result => result.country !== '中国' || result.province !== '广东' || result.city !== '深圳' || result.district !== '福田区' || result.year !== '2026' || !result.yearReadonly || result.visiblePrimaryLocationInputs !== 2 || !result.advancedClosed || !result.dateBeforeYear || !result.noHorizontalOverflow);
  if (errors.length || failed) process.exitCode = 1;
})().catch(error => {
  console.error(error);
  process.exit(1);
});
