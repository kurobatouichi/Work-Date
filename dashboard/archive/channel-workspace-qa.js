const { chromium } = require('./qa-browser');

const url = 'file:///Users/tata/WorkBuddy/%E5%B7%A5%E4%BD%9C%E7%A9%BA%E9%97%B4/dashboard/index.html';
const out = '/Users/tata/WorkBuddy/工作空间/dashboard/qa';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const results = {};

  for (const viewport of [
    { name: 'desktop', width: 1396, height: 1046 },
    { name: 'tablet', width: 867, height: 1046 },
    { name: 'mobile', width: 390, height: 844 }
  ]) {
    const page = await browser.newPage({ viewport });
    page.on('console', message => {
      if (message.type() === 'error') errors.push(`${viewport.name}: ${message.text()}`);
    });
    page.on('pageerror', error => errors.push(`${viewport.name}: ${error.message}`));
    await page.goto(url);
    await page.click('button[data-view="channels"]');
    await page.waitForSelector('.channel-hierarchy-pane.active .channel-manager');

    const treeBox = await page.locator('.channel-hierarchy-pane.active .channel-tree-panel').boundingBox();
    const detailBox = await page.locator('.channel-hierarchy-pane.active .channel-detail-panel').boundingBox();
    const docWidth = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    const hierarchyVisible = await page.locator('.channel-hierarchy-pane.active').isVisible();
    const mediaInitiallyVisible = await page.locator('#exp-channel-mgr').isVisible();

    const firstTier2 = page.locator('[data-ch-select="tier2"]').first();
    if (await firstTier2.count()) {
      if (!(await firstTier2.isVisible())) await page.locator('[data-ch-toggle]').first().click();
      await firstTier2.click();
    }
    const tier2DetailSelected = (await page.locator('.channel-detail-kicker').first().textContent()).trim() === '二级渠道';
    const tier2NameInputVisible = await page.locator('[data-ch-t2-name]').isVisible();

    const disclosure = page.locator('.channel-detail-disclosure').first();
    await disclosure.locator('summary').click();
    const disclosureOpened = await disclosure.evaluate(el => el.open);

    await page.click('[data-channel-workspace="media"]');
    await page.waitForSelector('#exp-channel-mgr.active');
    const mediaVisible = await page.locator('#exp-channel-mgr.active').isVisible();
    const hierarchyHidden = !(await page.locator('.channel-hierarchy-pane').isVisible());
    const addTier1Hidden = !(await page.locator('#ch-add-t1').isVisible());
    if (viewport.name === 'tablet') await page.screenshot({ path: `${out}/channel-workspace-media-tablet.png`, fullPage: true });
    await page.click('[data-channel-workspace="hierarchy"]');
    await page.waitForSelector('.channel-hierarchy-pane.active');

    results[viewport.name] = {
      hierarchyVisible,
      mediaInitiallyVisible,
      tier2DetailSelected,
      tier2NameInputVisible,
      disclosureOpened,
      mediaVisible,
      hierarchyHidden,
      addTier1Hidden,
      noHorizontalOverflow: docWidth.scroll <= docWidth.client + 1,
      panelsSideBySide: treeBox && detailBox ? Math.abs(treeBox.y - detailBox.y) < 4 && detailBox.x >= treeBox.x + treeBox.width - 2 : false,
      panelsStacked: treeBox && detailBox ? detailBox.y > treeBox.y + treeBox.height - 4 : false
    };
    await page.screenshot({ path: `${out}/channel-workspace-${viewport.name}.png`, fullPage: true });
    await page.close();
  }

  await browser.close();
  console.log(JSON.stringify({ results, errors }, null, 2));
  if (errors.length) process.exitCode = 1;
  if (!results.desktop.panelsSideBySide || !results.tablet.panelsSideBySide || !results.mobile.panelsStacked) process.exitCode = 1;
  if (Object.values(results).some(result => !result.hierarchyVisible || result.mediaInitiallyVisible || !result.tier2DetailSelected || !result.tier2NameInputVisible || !result.disclosureOpened || !result.mediaVisible || !result.hierarchyHidden || !result.addTier1Hidden || !result.noHorizontalOverflow)) process.exitCode = 1;
})().catch(error => {
  console.error(error);
  process.exit(1);
});
