const assert = require('assert');
const fs = require('fs');
const path = require('path');

const VERSION_SELECTOR = '.apple-version-badge';
const VERSION_PATTERN = /^V\d{8}$/;

function assertVersionFormat(value, label = '版本号') {
  const version = String(value || '').trim();
  assert(
    VERSION_PATTERN.test(version),
    `${label}格式错误：${version || '空'}（应为 V + 8 位数字）`,
  );
  return version;
}

function readSourceVersion(htmlPath) {
  const resolved = path.resolve(htmlPath);
  const source = fs.readFileSync(resolved, 'utf8');
  const matches = [...source.matchAll(
    /<[^>]+class=["'][^"']*\bapple-version-badge\b[^"']*["'][^>]*>\s*(V\d{8})\s*<\/[^>]+>/gi,
  )];
  assert.strictEqual(
    matches.length,
    1,
    `${resolved} 应且只能包含一个 ${VERSION_SELECTOR}，实际为 ${matches.length} 个`,
  );
  return assertVersionFormat(matches[0][1], `${resolved} 源码版本号`);
}

function assertVersionMatchesSource(actual, htmlPath, label = '页面版本号') {
  const version = assertVersionFormat(actual, label);
  const expected = readSourceVersion(htmlPath);
  assert.strictEqual(version, expected, `${label} ${version} 与当前源码 ${expected} 不一致`);
  return version;
}

function assertSourcesShareVersion(htmlPaths) {
  assert(Array.isArray(htmlPaths) && htmlPaths.length > 0, '至少需要一个版本源文件');
  const rows = htmlPaths.map(htmlPath => ({ htmlPath: path.resolve(htmlPath), version: readSourceVersion(htmlPath) }));
  const expected = rows[0].version;
  rows.slice(1).forEach(row => {
    assert.strictEqual(row.version, expected, `${row.htmlPath} 版本号 ${row.version} 与主源 ${expected} 不一致`);
  });
  return expected;
}

async function readPageVersion(page, htmlPath) {
  const locator = page.locator(VERSION_SELECTOR);
  const count = await locator.count();
  assert.strictEqual(count, 1, `页面应且只能包含一个 ${VERSION_SELECTOR}，实际为 ${count} 个`);
  return assertVersionMatchesSource(await locator.textContent(), htmlPath);
}

module.exports = {
  VERSION_PATTERN,
  VERSION_SELECTOR,
  assertSourcesShareVersion,
  assertVersionFormat,
  assertVersionMatchesSource,
  readPageVersion,
  readSourceVersion,
};
