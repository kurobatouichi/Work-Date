import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DATA_SOURCE_ID = '87ee9b5b-5dac-4d4c-9123-82dca3719734';
const SOURCE_NAME = 'Notion｜IMG市场活动情况';
const ROOT = path.resolve(import.meta.dirname, '..');
const OUTPUT_DIR = path.join(ROOT, 'imports');
const OUTPUT_FILE = path.join(OUTPUT_DIR, 'img-market-events-notion.json');
const SUMMARY_FILE = path.join(OUTPUT_DIR, 'img-market-events-notion-summary.json');
const BOOTSTRAP_FILE = path.join(ROOT, 'notion-event-library-bootstrap.js');
const IMPORT_ID = 'notion-img-market-events-20260713-v1';

function queryPage(cursor = '') {
  const args = ['datasources', 'query', DATA_SOURCE_ID, '--limit', '100', '--json'];
  if (cursor) args.push('--start-cursor', cursor);
  const output = execFileSync('ntn', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  return JSON.parse(output);
}

function allRows() {
  const rows = [];
  let cursor = '';
  do {
    const page = queryPage(cursor);
    rows.push(...(page.results || []));
    cursor = page.has_more ? page.next_cursor : '';
  } while (cursor);
  return rows;
}

function plain(prop) {
  if (!prop) return '';
  if (prop.type === 'title') return (prop.title || []).map(x => x.plain_text || '').join('').trim();
  if (prop.type === 'rich_text') return (prop.rich_text || []).map(x => x.plain_text || '').join('').trim();
  if (prop.type === 'select') return prop.select?.name || '';
  if (prop.type === 'url') return prop.url || '';
  return '';
}

function fileLines(prop) {
  return (prop?.files || []).map(file => {
    const url = file.external?.url || file.file?.url || '';
    return [file.name || 'Notion附件', url].filter(Boolean).join('：');
  }).filter(Boolean);
}

function firstNumber(text) {
  const match = String(text || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

function editionFrom(name) {
  return String(name || '').match(/第[一二三四五六七八九十百零〇\d]+届/)?.[0] || '';
}

function brandFrom(name) {
  const original = String(name || '').trim();
  const cleaned = original
    .replace(/^\s*20\d{2}(?:年|[·\s_-])*/i, '')
    .replace(/第[一二三四五六七八九十百零〇\d]+届/g, '')
    .replace(/^[·\s_-]+|[·\s_-]+$/g, '')
    .trim();
  return cleaned && cleaned !== original && cleaned.length >= 4 ? cleaned : '';
}

function mapRow(page) {
  const p = page.properties || {};
  const name = plain(p['名称']);
  const date = p['时间']?.date || null;
  if (!name) return { skip: '缺少活动名称', page_id: page.id };
  if (!date?.start) return { skip: '缺少活动日期', page_id: page.id, name };

  const city = plain(p['城市']);
  const venue = plain(p['地点']);
  const region = plain(p['区域']);
  const participation = plain(p['参与形式']);
  const feedback = plain(p['反馈结果']);
  const targetAudience = plain(p['重点客户']);
  const leadsText = plain(p['总线索']);
  const leads = firstNumber(leadsText);
  const website = plain(p['网址']);
  const edition = editionFrom(name);
  const year = String(date.start).slice(0, 4);
  const attachments = [`Notion记录：${page.url}`, ...fileLines(p['Files & media'])].join('\n');
  const descriptions = [region ? `区域：${region}` : '', leadsText && leads == null ? `总线索原文：${leadsText}` : ''].filter(Boolean);
  const history = leads == null ? [] : [{ edition: edition || year, area: null, exhibitors: null, visitors: null, our_cost: null, our_leads: leads, our_signed: null, our_revenue: null, source: `${SOURCE_NAME}｜总线索` }];

  return {
    id: `NTN-${String(page.id).replace(/-/g, '')}`,
    source_system: 'notion',
    source_record_id: page.id,
    source_updated_at: page.last_edited_time || '',
    name,
    brand: brandFrom(name),
    start_date: String(date.start).slice(0, 10),
    end_date: String(date.end || date.start).slice(0, 10),
    registration_deadline: '',
    type: plain(p['类型']),
    format: city || venue ? '线下' : '',
    edition,
    cycle: '',
    organizer: '',
    coorganizer: '',
    city,
    venue,
    website,
    register_url: website,
    source: SOURCE_NAME,
    owner: '',
    status: '已收集',
    grade: '',
    recommend: '',
    scores: { match: null, lead: null, brand: null, resource: null, cost: null },
    estimated_budget: null,
    scale: { area: null, exhibitors: null, visitors: null, professional_pct: null, countries: null },
    industries: '',
    audience: targetAudience,
    description: descriptions.join('\n'),
    scale_source: '',
    next_action: participation === '改期' ? 'Notion标记为改期，需确认新日期' : '',
    participation,
    target_leads: null,
    target_signed: null,
    review: feedback,
    attachments,
    channel_codes: [],
    tasks: [],
    schedule: [],
    history,
    updated_at: new Date().toISOString()
  };
}

const rawRows = allRows();
const mapped = rawRows.map(mapRow);
const skipped = mapped.filter(x => x.skip);
const valid = mapped.filter(x => !x.skip);
const seen = new Set();
const duplicates = [];
const events = valid.filter(event => {
  const key = `${event.name.toLowerCase().replace(/[\s（）()·_-]/g, '')}|${event.start_date}`;
  if (seen.has(key)) { duplicates.push({ name: event.name, start_date: event.start_date, source_record_id: event.source_record_id }); return false; }
  seen.add(key);
  return true;
});

const byYear = {};
const byType = {};
for (const event of events) {
  const year = event.start_date.slice(0, 4);
  byYear[year] = (byYear[year] || 0) + 1;
  const type = event.type || '未填写';
  byType[type] = (byType[type] || 0) + 1;
}

const now = new Date().toISOString();
const payload = {
  package_type: 'marketing-event-library',
  version: 'v1',
  merge_mode: 'upsert_fill_empty',
  source: SOURCE_NAME,
  exported_at: now,
  event_library: events
};
const summary = { source: SOURCE_NAME, fetched: rawRows.length, ready: events.length, skipped, exact_duplicates: duplicates, by_year: byYear, by_type: byType, generated_at: now };

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(payload, null, 2)}\n`);
fs.writeFileSync(SUMMARY_FILE, `${JSON.stringify(summary, null, 2)}\n`);
const bootstrap = `(() => {
  'use strict';
  if(window.DASHBOARD_SKIP_NOTION_BOOTSTRAP)return;
  const IMPORT_ID=${JSON.stringify(IMPORT_ID)};
  const SOURCE=${JSON.stringify(SOURCE_NAME)};
  const EVENTS=${JSON.stringify(events)};
  let attempts=0,running=false;
  const bootstrapState=window.DashboardNotionBootstrap={status:'waiting',error:'',retry:()=>run()};
  async function run(){
    if(running)return;
    attempts++;
    const cloudReady=!window.DASHBOARD_CLOUD||(typeof appBound!=='undefined'&&appBound);
    if(!cloudReady||typeof state==='undefined'||!state.data||typeof mergeEventLibrary!=='function'){
      if(attempts<120)setTimeout(run,250);
      return;
    }
    if(state.data.meta?.external_imports?.[IMPORT_ID]){bootstrapState.status='complete';return;}
    const before=JSON.parse(JSON.stringify(state.data));
    state.data.meta=state.data.meta||{};
    state.data.meta.external_imports=state.data.meta.external_imports||{};
    if(!window.DASHBOARD_CLOUD&&typeof createBackupFromData==='function')createBackupFromData(state.data,'Notion活动导入前自动备份',{starred:true});
    const result=mergeEventLibrary(state.data.event_library||[],EVENTS);
    state.data.event_library=result.events;
    state.data.meta.external_imports[IMPORT_ID]={source:SOURCE,imported_at:new Date().toISOString(),source_rows:EVENTS.length,added:result.stats.added,updated:result.stats.updated,unchanged:result.stats.unchanged};
    normalizeData();
    running=true;bootstrapState.status='saving';bootstrapState.error='';
    try{
      await Promise.resolve(typeof persist==='function'?persist('Notion活动导入前自动备份'):null);
    }catch(error){
      const reason=error?.message||String(error||'未知错误');
      state.data=before;
      try{normalizeData();renderAll();}catch(renderError){console.error('Notion活动导入回滚后刷新失败',renderError);}
      bootstrapState.status='error';bootstrapState.error=reason;
      toast(\`Notion活动导入失败：\${reason}，已撤销本次更改\`);
      console.error('Notion活动导入失败，已回滚',error);
      running=false;return;
    }
    running=false;bootstrapState.status='complete';
    renderAll();
    toast(\`Notion活动已整理录入：新增 \${result.stats.added}，补充 \${result.stats.updated}，跳过 \${result.stats.unchanged}\`);
    console.info('Notion activity import complete',state.data.meta.external_imports[IMPORT_ID]);
  }
  run();
})();
`;
fs.writeFileSync(BOOTSTRAP_FILE, bootstrap);
console.log(JSON.stringify({ output: OUTPUT_FILE, summary: SUMMARY_FILE, bootstrap: BOOTSTRAP_FILE, ...summary }, null, 2));
