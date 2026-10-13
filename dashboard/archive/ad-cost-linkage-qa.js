const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('./qa-browser');

const root = path.resolve(__dirname, '..');
const url = process.env.DASHBOARD_URL || pathToFileURL(path.join(root, 'index.html')).href;
const assert = (condition, message) => { if (!condition) throw new Error(message); };

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(`page: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
  await page.addInitScript(() => {
    window.DASHBOARD_SKIP_NOTION_BOOTSTRAP = true;
    localStorage.clear();
    sessionStorage.clear();
  });

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#kpis .kpi', { timeout: 30000 });
    const result = await page.evaluate(() => {
      const T1 = 'QA-AD-COST-T1';
      const T2 = 'QA-AD-COST-T2';
      const PARENT = 'QA-AD-COST-PARENT';
      const CHILD = 'QA-AD-COST-CHILD';
      const CAMPAIGN_PARENT = 'QA-AD-COST-CAMPAIGN-PARENT';
      const CAMPAIGN_CHILD = 'QA-AD-COST-CAMPAIGN-CHILD';
      const CAMPAIGN_BAD = 'QA-AD-COST-CAMPAIGN-BAD';
      const july = { period: 'all', rangeStart: '2026-07', rangeEnd: '2026-07', tier1: 'all', tier2: 'all', tier3: 'all', revenueView: 'all', partnerView: 'revenue', attributionMode: 'primary' };
      const august = { ...july, rangeStart: '2026-08', rangeEnd: '2026-08' };
      const allMonths = { ...july, rangeStart: '', rangeEnd: '' };

      eventToday = () => '2026-07-20';
      persist = () => Promise.resolve();
      state.data.channels.tier1.push({ id: T1, name: 'QA 广告成本一级', order: 999, active: true });
      state.data.channels.tier2.push({ id: T2, tier1_id: T1, name: 'QA 广告成本二级', order: 999, active: true, code_prefix: 'QAC' });
      state.data.activities.push(
        { code: PARENT, name: 'QA 父级投放活动', tier2_id: T2, date: '2026-07-01', year: 2026, active: true, cost_exhibition: 0, cost_travel: 0, cost_labor: 0 },
        { code: CHILD, name: 'QA 子级投放活动', tier2_id: T2, tier3_parent_code: PARENT, date: '2026-07-01', year: 2026, active: true, cost_exhibition: 0, cost_travel: 0, cost_labor: 0 }
      );
      state.data.ad_campaigns.push(
        { id: CAMPAIGN_PARENT, name: 'QA 父级广告项目', activity_code: PARENT, platform: 'QA Ads', start_date: '2026-07-01', end_date: '2026-08-31', budget: 999999, target_valid_leads: 1, status: 'running' },
        { id: CAMPAIGN_CHILD, name: 'QA 子级广告项目', activity_code: CHILD, platform: 'QA Ads', start_date: '2026-07-01', end_date: '2026-08-31', budget: 888888, target_valid_leads: 1, status: 'running' },
        { id: CAMPAIGN_BAD, name: 'QA 未归属广告项目', activity_code: 'QA-AD-COST-MISSING-ACTIVITY', platform: 'QA Ads', start_date: '2026-07-01', end_date: '2026-08-31', budget: 777777, target_valid_leads: 1, status: 'running' }
      );
      state.data.ad_delivery_daily.push(
        { id: 'QA-AD-COST-P-OLD', campaign_id: CAMPAIGN_PARENT, date: '2026-07-10', ad_group: '父级广告组', spend: 1200, impressions: 1, clicks: 1, landing_visits: 1, leads: 1, updated_at: '2026-07-11T00:00:00.000Z' },
        { id: 'QA-AD-COST-P-NEW', campaign_id: CAMPAIGN_PARENT, date: '2026-07-10', ad_group: '父级广告组', spend: 1500, impressions: 2, clicks: 2, landing_visits: 2, leads: 2, updated_at: '2026-07-12T00:00:00.000Z' },
        { id: 'QA-AD-COST-CHILD-JUL', campaign_id: CAMPAIGN_CHILD, date: '2026-07-11', ad_group: '子级广告组', spend: 300, impressions: 1, clicks: 1, landing_visits: 1, leads: 1, updated_at: '2026-07-12T00:00:00.000Z' },
        { id: 'QA-AD-COST-NEGATIVE', campaign_id: CAMPAIGN_PARENT, date: '2026-07-12', ad_group: '负数异常组', spend: -500, impressions: 1, clicks: 1, landing_visits: 1, leads: 0, updated_at: '2026-07-13T00:00:00.000Z' },
        { id: 'QA-AD-COST-P-AUG', campaign_id: CAMPAIGN_PARENT, date: '2026-08-05', ad_group: '父级广告组', spend: 400, impressions: 1, clicks: 1, landing_visits: 1, leads: 1, updated_at: '2026-08-06T00:00:00.000Z' },
        { id: 'QA-AD-COST-MISSING-CAMPAIGN', campaign_id: 'QA-AD-COST-NO-CAMPAIGN', date: '2026-07-15', ad_group: '未归属组', spend: 80, impressions: 1, clicks: 1, landing_visits: 1, leads: 0, updated_at: '2026-07-16T00:00:00.000Z' },
        { id: 'QA-AD-COST-BAD-ACTIVITY', campaign_id: CAMPAIGN_BAD, date: '2026-07-16', ad_group: '未归属组', spend: 70, impressions: 1, clicks: 1, landing_visits: 1, leads: 0, updated_at: '2026-07-17T00:00:00.000Z' }
      );
      state.data.meta.performance_targets = [{
        id: 'QA-AD-COST-TARGET', month: '2026-07', tier1_id: T1, tier2_id: T2, tier3_code: 'all',
        leads_target: 1, valid_target: 1, opportunities_target: 1, signed_target: 1,
        revenue_target: 1, cost_budget: 5000, owner: 'QA'
      }];
      state.data.meta.performance_reviews = [];
      clearAggCache();

      const julySummary = adCostSummary(july);
      const augustSummary = adCostSummary(august);
      const allSummary = adCostSummary(allMonths);
      const julyRows = aggregateByTier2(july);
      const augustRows = aggregateByTier2(august);
      const allRows = aggregateByTier2(allMonths);
      const rowFor = (rows, id) => rows.find(row => row.tier2_id === id) || null;
      const julyRow = rowFor(julyRows, T2);
      const augustRow = rowFor(augustRows, T2);
      const allRow = rowFor(allRows, T2);
      const target = DashboardTargets.collect('2026-07', { tier1: T1, tier2: T2, tier3: 'all' });
      const review = DashboardReviews.collect('2026-07', { tier1: T1, tier2: T2, tier3: 'all' });
      const parentScope = aggregateByTier2({ ...july, tier1: T1, tier2: T2, tier3: PARENT });
      const childScope = aggregateByTier2({ ...july, tier1: T1, tier2: T2, tier3: CHILD });
      const parentActivitySpend = adSpendForActivity(PARENT, july);
      const childActivitySpend = adSpendForActivity(CHILD, july);

      return {
        summary: {
          july: { total: julySummary.total, byTier2: julySummary.byTier2.get(T2) || 0, unassigned: julySummary.unassigned_spend, warnings: julySummary.unassigned_rows.length, unique: julySummary.unique_rows.length },
          august: { total: augustSummary.total, byTier2: augustSummary.byTier2.get(T2) || 0, unassigned: augustSummary.unassigned_spend },
          all: { total: allSummary.total, byTier2: allSummary.byTier2.get(T2) || 0, unassigned: allSummary.unassigned_spend }
        },
        aggregates: {
          july: julyRow && { adSpend: julyRow.cost_ad_spend, total: julyRow.cost_total },
          august: augustRow && { adSpend: augustRow.cost_ad_spend, total: augustRow.cost_total },
          all: allRow && { adSpend: allRow.cost_ad_spend, total: allRow.cost_total }
        },
        activity: {
          parent: parentActivitySpend,
          child: childActivitySpend,
          parentScope: parentScope[0]?.cost_ad_spend || 0,
          childScope: childScope[0]?.cost_ad_spend || 0
        },
        target: { actualCost: target.actual.cost_total, targetCost: target.metrics.find(metric => metric.key === 'cost_total')?.target || 0 },
        review: { actualCost: review.actual.cost_total, targetCost: review.targets.cost_total, reviewTargetId: review.target_id }
      };
    });

    assert(result.summary.july.total === 1800, `7月映射广告消耗错误：${JSON.stringify(result.summary)}`);
    assert(result.summary.july.byTier2 === 1800 && result.summary.july.unassigned === 150, '7月渠道归属或未归属告警金额错误');
    assert(result.summary.july.warnings === 2 && result.summary.july.unique === 6, '日报去重、负数保护或未归属行统计错误');
    assert(result.summary.august.total === 400 && result.summary.all.total === 2200, '日报月份边界或累计范围错误');
    assert(result.summary.all.unassigned === 150, '累计范围未保留未归属告警金额');
    assert(result.aggregates.july?.adSpend === 1800 && result.aggregates.july.total === 1800, '7月成本汇总未接入广告实际消耗');
    assert(result.aggregates.august?.adSpend === 400 && result.aggregates.all?.adSpend === 2200, '成本汇总月份切换错误');
    assert(result.activity.parent === 1800 && result.activity.child === 300, '父子活动直接消耗映射错误');
    assert(result.activity.parentScope === 1800, '父级活动视图没有汇总子级广告项目');
    // This assertion intentionally protects the contract that a child view must exclude parent spend.
    assert(result.activity.childScope === 300, `子级活动视图错误包含父级广告项目：${JSON.stringify(result.activity)}`);
    assert(result.target.actualCost === 1800 && result.target.targetCost === 5000, '经营目标没有读取广告实际消耗或误用项目预算');
    assert(result.review.actualCost === 1800 && result.review.targetCost === 5000 && result.review.reviewTargetId === 'QA-AD-COST-TARGET', '月度复盘快照未与目标成本保持一致');
    assert(!errors.length, `页面运行错误：${errors.join(' | ')}`);
    console.log(JSON.stringify({ ok: true, result, errors }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
