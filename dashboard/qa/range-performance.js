const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {performance} = require('node:perf_hooks');

function measure(sourcePath) {
  const context = vm.createContext({window: {}, document: {getElementById() { return null; }},
    localStorage: {getItem() { return null; }}, setTimeout() {}, clearTimeout() {}, console, performance});
  const source = fs.readFileSync(sourcePath, 'utf8');
  vm.runInContext(source.slice(0, source.lastIndexOf('\nload(); bind();')), context);
  vm.runInContext(`
    const records = Array.from({length:3000}, (_,i) => ({
      month: '2026-' + String(i % 12 + 1).padStart(2,'0'),
      date: '2026-' + String(i % 12 + 1).padStart(2,'0') + '-15',
      sign_date: '2026-' + String(i % 12 + 1).padStart(2,'0') + '-15'
    }));
    state.data = {revenues:records, activities:records, leads:records,
      customers:records, exposures:records, ad_delivery_daily:records};
    var scans = 0;
    const original = rangeAnchorMonth;
    rangeAnchorMonth = (...args) => {scans++; return original(...args);};
  `, context);
  const runs = [];
  for (let run = 0; run < 3; run++) {
    runs.push(vm.runInContext(`(() => {
      const started = performance.now();
      for (let i = 0; i < 300; i++) resolvedRangeState({rangeMode:'year'});
      return performance.now() - started;
    })()`, context));
  }
  return {recordsPerCollection: 3000, collections: 6, resolutionsPerRun: 300,
    runsMs: runs.map(value => Number(value.toFixed(3))),
    medianMs: Number([...runs].sort((a,b)=>a-b)[1].toFixed(3)),
    fullDataScans: vm.runInContext('scans', context)};
}

if (!process.argv[2]) throw new Error('Pass the source-before dashboard-app.js path.');
const result = {method: 'Node VM function benchmark with synthetic records; not browser load time',
  before: measure(process.argv[2]), after: measure(path.join(__dirname, '../dashboard-app.js'))};
console.log(JSON.stringify(result, null, 2));
