#!/usr/bin/env node
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('./qa-browser');

const pagePath = path.resolve(__dirname, '..', 'index.html');

async function installRejectedPersist(page, reason) {
  await page.evaluate(message => {
    window.__QA_ORIGINAL_PERSIST = window.persist;
    window.persist = () => new Promise((_, reject) => {
      window.__QA_REJECT_CHANNEL_PERSIST = () => reject(new Error(message));
    });
  }, reason);
}

async function rejectPersist(page) {
  await page.waitForFunction(() => typeof window.__QA_REJECT_CHANNEL_PERSIST === 'function');
  await page.evaluate(() => window.__QA_REJECT_CHANNEL_PERSIST());
}

async function restorePersist(page) {
  await page.evaluate(() => {
    window.persist = window.__QA_ORIGINAL_PERSIST;
    delete window.__QA_ORIGINAL_PERSIST;
    delete window.__QA_REJECT_CHANNEL_PERSIST;
  });
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1117, height: 837 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().includes('QA模拟渠道')) errors.push(message.text());
  });
  await page.addInitScript(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.DASHBOARD_SKIP_NOTION_BOOTSTRAP = true;
    window.confirm = () => true;
  });
  await page.goto(pathToFileURL(pagePath).href, { waitUntil: 'domcontentloaded' });

  await page.evaluate(() => {
    const d = state.data;
    d.channels.tier1 = d.channels.tier1.filter(x => !String(x.id).startsWith('QA-'));
    d.channels.tier2 = d.channels.tier2.filter(x => !String(x.id).startsWith('QA-'));
    d.channels.tier4 = (d.channels.tier4 || []).filter(x => !String(x.id).startsWith('QA-'));
    d.activities = d.activities.filter(x => !String(x.code).startsWith('QA-'));
    d.customers = d.customers.filter(x => !String(x.id).startsWith('QA-'));
    d.leads = (d.leads || []).filter(x => !String(x.id).startsWith('QA-'));
    d.channels.tier1.push({ id: 'QA-T1', name: 'QA一级', order: 999, active: true });
    d.channels.tier2.push(
      { id: 'QA-T2-A', tier1_id: 'QA-T1', name: 'QA二级A', order: 1, active: true, code_prefix: 'QA' },
      { id: 'QA-T2-B', tier1_id: 'QA-T1', name: 'QA二级B', order: 2, active: true, code_prefix: 'QA' },
    );
    const node = (code, tier2, name) => ({ code, tier2_id: tier2, name, year: 2026, date: '2026-08-01', target: 0, leads_actual: 0, valid_customers: 0, opportunities: 0, signed: 0, partners: 0, cost_exhibition: 0, cost_travel: 0, cost_labor: 0 });
    const leaf = (code, parent) => ({ ...node(code, 'QA-T2-A', `${code}活动`), tier3_parent_code: parent });
    d.activities.push(
      node('QA-T3-UP', 'QA-T2-A', 'QA升级三级'),
      leaf('QA-ACT-UP', 'QA-T3-UP'),
      node('QA-T3-MOVE', 'QA-T2-A', 'QA移动三级'),
      leaf('QA-ACT-MOVE', 'QA-T3-MOVE'),
    );
    d.customers.push(
      { id: 'QA-C-UP', name: 'QA升级客户', tier2_id: 'QA-T2-A', activity_codes: ['QA-T3-UP'], product: [], channel_tags: [] },
      { id: 'QA-C-MOVE', name: 'QA移动客户', tier2_id: 'QA-T2-A', activity_codes: ['QA-T3-MOVE'], product: [], channel_tags: [] },
    );
    d.leads.push(
      { id: 'QA-L-UP', company: 'QA升级线索', tier2_id: 'QA-T2-A', activity_code: 'QA-ACT-UP', status: 'new', level: 'B' },
      { id: 'QA-L-MOVE', company: 'QA移动线索', tier2_id: 'QA-T2-A', activity_code: 'QA-ACT-MOVE', status: 'new', level: 'B' },
    );
    state.channelUi = { section: 'hierarchy', q: '', status: 'all', selectedType: 'tier3', selectedId: 'QA-T3-UP', selectedIssueKey: null, collapsed: { 'QA-T1': false }, refOpenKey: null, metricOpenKey: null, t4ParentDraft: null };
    normalizeData();
    showView('channels');
    renderAll();
  });
  await page.waitForSelector('[data-ch-select="tier3"][data-ch-id="QA-T3-UP"].selected');

  await installRejectedPersist(page, 'QA模拟渠道升级保存失败');
  const promotePromise = page.evaluate(() => promoteTier3('QA-T3-UP'));
  await page.waitForFunction(() => typeof window.__QA_REJECT_CHANNEL_PERSIST === 'function');
  assert(await page.locator('#chan-editor').getAttribute('aria-busy') === 'true', '渠道升级保存中未锁定编辑器');
  await rejectPersist(page);
  assert.strictEqual(await promotePromise, false, '渠道升级失败未返回 false');
  await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('QA模拟渠道升级保存失败'));

  const promotionRollback = await page.evaluate(() => {
    const source = state.data.activities.find(x => x.code === 'QA-T3-UP');
    const leaf = state.data.activities.find(x => x.code === 'QA-ACT-UP');
    const customer = state.data.customers.find(x => x.id === 'QA-C-UP');
    const lead = state.data.leads.find(x => x.id === 'QA-L-UP');
    const node = document.querySelector('[data-ch-select="tier3"][data-ch-id="QA-T3-UP"]');
    return {
      addedTier2: state.data.channels.tier2.some(x => x.name === 'QA升级三级' && x.id !== 'QA-T2-A'),
      sourceTier2: source?.tier2_id,
      leafTier2: leaf?.tier2_id,
      customerTier2: customer?.tier2_id,
      leadTier2: lead?.tier2_id,
      selectedType: channelManagerUi().selectedType,
      selectedId: channelManagerUi().selectedId,
      domParent: node?.closest('.channel-tier2-node')?.querySelector('[data-ch-select="tier2"]')?.dataset.chId || '',
      domSelected: node?.classList.contains('selected') || false,
      detailType: document.querySelector('.channel-detail-kicker')?.textContent.trim() || '',
      editorBusy: document.getElementById('chan-editor')?.getAttribute('aria-busy') || '',
      toast: document.getElementById('toast')?.textContent || '',
    };
  });
  assert(!promotionRollback.addedTier2, '升级失败后残留新二级渠道');
  ['sourceTier2', 'leafTier2', 'customerTier2', 'leadTier2', 'domParent'].forEach(key => assert.strictEqual(promotionRollback[key], 'QA-T2-A', `升级失败后 ${key} 未回滚`));
  assert.deepStrictEqual([promotionRollback.selectedType, promotionRollback.selectedId], ['tier3', 'QA-T3-UP'], '升级失败后编辑位置未回滚');
  assert(promotionRollback.domSelected && promotionRollback.detailType === '三级渠道' && !promotionRollback.editorBusy, '升级失败后 DOM 选中位置或忙碌状态未恢复');
  assert(promotionRollback.toast.includes('渠道升级失败') && promotionRollback.toast.includes('QA模拟渠道升级保存失败'), '升级失败没有显示具体原因');

  await restorePersist(page);
  assert.strictEqual(await page.evaluate(() => promoteTier3('QA-T3-UP')), true, '升级操作无法重试');
  const promotionRetry = await page.evaluate(() => {
    const source = state.data.activities.find(x => x.code === 'QA-T3-UP');
    const leaf = state.data.activities.find(x => x.code === 'QA-ACT-UP');
    const customer = state.data.customers.find(x => x.id === 'QA-C-UP');
    const lead = state.data.leads.find(x => x.id === 'QA-L-UP');
    return { newTier2: source?.tier2_id, leafTier2: leaf?.tier2_id, customerTier2: customer?.tier2_id, leadTier2: lead?.tier2_id, selectedType: channelManagerUi().selectedType, selectedId: channelManagerUi().selectedId };
  });
  assert(promotionRetry.newTier2 && promotionRetry.newTier2 !== 'QA-T2-A', '升级重试后未生成新二级');
  ['leafTier2', 'customerTier2', 'leadTier2', 'selectedId'].forEach(key => assert.strictEqual(promotionRetry[key], promotionRetry.newTier2, `升级重试后 ${key} 未同步`));
  assert.strictEqual(promotionRetry.selectedType, 'tier2', '升级重试后未定位新二级');

  await page.evaluate(() => {
    const ui = channelManagerUi();
    ui.selectedType = 'tier3';
    ui.selectedId = 'QA-T3-MOVE';
    ui.collapsed['QA-T1'] = false;
    renderAll();
  });
  await page.waitForSelector('[data-ch-t3-parent="QA-T3-MOVE"]');
  await installRejectedPersist(page, 'QA模拟渠道归属保存失败');
  const parentSelect = page.locator('[data-ch-t3-parent="QA-T3-MOVE"]');
  const movePromise = parentSelect.selectOption('QA-T2-B');
  await page.waitForFunction(() => typeof window.__QA_REJECT_CHANNEL_PERSIST === 'function');
  await rejectPersist(page);
  await movePromise;
  await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('QA模拟渠道归属保存失败'));

  const parentRollback = await page.evaluate(() => {
    const source = state.data.activities.find(x => x.code === 'QA-T3-MOVE');
    const leaf = state.data.activities.find(x => x.code === 'QA-ACT-MOVE');
    const customer = state.data.customers.find(x => x.id === 'QA-C-MOVE');
    const lead = state.data.leads.find(x => x.id === 'QA-L-MOVE');
    const node = document.querySelector('[data-ch-select="tier3"][data-ch-id="QA-T3-MOVE"]');
    return {
      sourceTier2: source?.tier2_id,
      leafTier2: leaf?.tier2_id,
      customerTier2: customer?.tier2_id,
      leadTier2: lead?.tier2_id,
      selectedType: channelManagerUi().selectedType,
      selectedId: channelManagerUi().selectedId,
      domParent: node?.closest('.channel-tier2-node')?.querySelector('[data-ch-select="tier2"]')?.dataset.chId || '',
      parentValue: document.querySelector('[data-ch-t3-parent="QA-T3-MOVE"]')?.value || '',
      toast: document.getElementById('toast')?.textContent || '',
    };
  });
  ['sourceTier2', 'leafTier2', 'customerTier2', 'leadTier2', 'domParent', 'parentValue'].forEach(key => assert.strictEqual(parentRollback[key], 'QA-T2-A', `归属失败后 ${key} 未回滚`));
  assert.deepStrictEqual([parentRollback.selectedType, parentRollback.selectedId], ['tier3', 'QA-T3-MOVE'], '归属失败后编辑位置未回滚');
  assert(parentRollback.toast.includes('三级渠道归属保存失败') && parentRollback.toast.includes('QA模拟渠道归属保存失败'), '归属失败没有显示具体原因');

  await restorePersist(page);
  await page.locator('[data-ch-t3-parent="QA-T3-MOVE"]').selectOption('QA-T2-B');
  await page.waitForFunction(() => state.data.activities.find(x => x.code === 'QA-T3-MOVE')?.tier2_id === 'QA-T2-B');
  const parentRetry = await page.evaluate(() => {
    const node = document.querySelector('[data-ch-select="tier3"][data-ch-id="QA-T3-MOVE"]');
    return {
      sourceTier2: state.data.activities.find(x => x.code === 'QA-T3-MOVE')?.tier2_id,
      leafTier2: state.data.activities.find(x => x.code === 'QA-ACT-MOVE')?.tier2_id,
      customerTier2: state.data.customers.find(x => x.id === 'QA-C-MOVE')?.tier2_id,
      leadTier2: state.data.leads.find(x => x.id === 'QA-L-MOVE')?.tier2_id,
      domParent: node?.closest('.channel-tier2-node')?.querySelector('[data-ch-select="tier2"]')?.dataset.chId || '',
    };
  });
  Object.entries(parentRetry).forEach(([key, value]) => assert.strictEqual(value, 'QA-T2-B', `归属重试后 ${key} 未同步`));

  assert(!errors.length, `页面错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ ok: true, promotionRollback, promotionRetry, parentRollback, parentRetry, errors }, null, 2));
  await browser.close();
})().catch(error => {
  console.error(error.stack || error);
  process.exit(1);
});
