const fs = require('fs');
const path = require('path');
const { resolveQaBrowserExecutable } = require('./qa-browser');

const qaDirectory = __dirname;
const ignoredFiles = new Set(['qa-browser.js', 'qa-browser-guard.js']);
const violations = [];

for (const entry of fs.readdirSync(qaDirectory, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.js') || ignoredFiles.has(entry.name)) continue;

  const filePath = path.join(qaDirectory, entry.name);
  const source = fs.readFileSync(filePath, 'utf8');
  if (/require\(['"]playwright(?:-core)?['"]\)/.test(source)) {
    violations.push(`${entry.name}: imports Playwright directly`);
  }
  if (source.includes('/Applications/Google Chrome.app')) {
    violations.push(`${entry.name}: references the macOS system Chrome app`);
  }
  if (source.includes('chromium.launch') && !/require\(['"]\.\/qa-browser['"]\)/.test(source)) {
    violations.push(`${entry.name}: launches Chromium without qa-browser`);
  }
}

if (violations.length > 0) {
  console.error(violations.join('\n'));
  process.exit(1);
}

console.log(JSON.stringify({
  ok: true,
  executablePath: resolveQaBrowserExecutable(),
  protectedScripts: fs.readdirSync(qaDirectory).filter(name => name.endsWith('.js')).length - ignoredFiles.size,
}, null, 2));
